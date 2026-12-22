import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, NON_SYSTEM_USER_WHERE, handleApiError, requireAuth } from "@/lib/auth";
import { canAccessBonus } from "@/lib/rbac";
import { assertPeriodOpen, writeAuditLog } from "@/lib/audit";
import { getCompanySetting } from "@/lib/settings";
import { calculateBonusSheet, type ExistingManualAdjustment } from "@/lib/formulas";
import { getClientIp, toNumber } from "@/lib/utils";

const calcSchema = z.object({
  periodYear: z.number().int().min(2020).max(2100),
  periodMonth: z.number().int().min(1).max(12),
  targetRevenue: z.number().min(0),
  actualTotalRevenue: z.number().min(0),
  secondaryRevenue: z.number().min(0).default(0),
  poolRate: z.number().min(0).max(1).optional(),
  note: z.string().max(1000).optional().nullable(),
});

export async function POST(request: Request) {
  try {
    const { user } = await requireAuth({ check: canAccessBonus });
    const parsed = calcSchema.parse(await request.json());

    const settings = await getCompanySetting();
    const cfg = settings.bonusConfig;
    const poolRate = parsed.poolRate ?? cfg.pool_rate;

    const result = await prisma.$transaction(async (tx) => {
      await assertPeriodOpen(tx, parsed.periodYear, parsed.periodMonth);

      const existing = await tx.bonusSheet.findUnique({
        where: { periodYear_periodMonth: { periodYear: parsed.periodYear, periodMonth: parsed.periodMonth } },
        include: { lines: true },
      });
      if (existing?.deletedAt) {
        throw new ApiError("Bảng thưởng tháng này đang nằm trong Thùng rác. Vui lòng nhờ Admin khôi phục.", 409);
      }
      if (existing?.status === "FINALIZED") {
        throw new ApiError("Bảng thưởng đã chốt FINALIZED. Hãy mở lại sang Nháp trước khi tính lại.", 400);
      }

      const [rules, employees, kpiSheets, laborEvals] = await Promise.all([
        tx.bonusAllocationRule.findMany({ where: { isActive: true }, orderBy: [{ revenueType: "asc" }, { sortOrder: "asc" }] }),
        tx.user.findMany({
          where: { ...NON_SYSTEM_USER_WHERE, deletedAt: null, status: "ACTIVE" },
          include: { position: { select: { title: true } } },
          orderBy: { fullName: "asc" },
        }),
        tx.kpiSheet.findMany({
          where: { periodYear: parsed.periodYear, periodMonth: parsed.periodMonth, deletedAt: null },
          select: { userId: true, totalScore: true },
        }),
        tx.laborEvaluation.findMany({
          where: { periodYear: parsed.periodYear, periodMonth: parsed.periodMonth, deletedAt: null },
          select: { userId: true, managerRatingCode: true, selfRatingCode: true, status: true },
        }),
      ]);

      const kpiMap = new Map(kpiSheets.map((k) => [k.userId, k.totalScore]));
      const laborMap = new Map(
        laborEvals.map((l) => [l.userId, l.managerRatingCode ?? (l.status !== "DRAFT" ? l.selfRatingCode : null)])
      );

      const existingAdj = new Map<string, ExistingManualAdjustment>();
      if (existing) {
        for (const l of existing.lines) {
          if (toNumber(l.manualAdjustment) !== 0) {
            existingAdj.set(`${l.revenueType}::${l.ruleCode}::${l.lineKey}`, {
              manualAdjustment: toNumber(l.manualAdjustment),
              adjustmentReason: l.adjustmentReason,
            });
          }
        }
      }

      const calc = calculateBonusSheet({
        targetRevenue: parsed.targetRevenue,
        actualTotalRevenue: parsed.actualTotalRevenue,
        secondaryRevenue: parsed.secondaryRevenue,
        poolRate,
        config: cfg,
        rules: rules.map((r) => ({
          revenueType: r.revenueType,
          code: r.code,
          block: r.block,
          label: r.label,
          rate: r.rate,
          splitMode: r.splitMode,
          positionCode: r.positionCode,
          sortOrder: r.sortOrder,
        })),
        employees: employees.map((e) => ({
          id: e.id,
          fullName: e.fullName,
          positionCode: e.positionCode,
          positionTitle: e.position?.title ?? null,
          role: e.role,
          currentLevel: e.currentLevel,
          kpiScore: kpiMap.get(e.id) ?? null,
          laborGrade: laborMap.get(e.id) ?? null,
        })),
        existingAdjustments: existingAdj,
      });

      const sheetData = {
        targetRevenue: parsed.targetRevenue,
        actualTotalRevenue: parsed.actualTotalRevenue,
        secondaryRevenue: parsed.secondaryRevenue,
        excessRevenue: calc.excessRevenue,
        secondaryExcess: calc.secondaryExcess,
        primaryExcess: calc.primaryExcess,
        poolRate,
        totalPool: calc.totalPool,
        primaryPool: calc.primaryPool,
        secondaryPool: calc.secondaryPool,
        kpiSurplusToFund: calc.kpiSurplusToFund,
        unfilledToFund: calc.unfilledToFund,
        totalDistributed: calc.totalDistributed,
        configSnapshotJson: { config: cfg, rules } as unknown as Prisma.InputJsonValue,
        note: parsed.note !== undefined ? parsed.note || null : existing?.note ?? null,
      };

      const sheet = existing
        ? await tx.bonusSheet.update({ where: { id: existing.id }, data: sheetData })
        : await tx.bonusSheet.create({
            data: {
              periodYear: parsed.periodYear,
              periodMonth: parsed.periodMonth,
              status: "DRAFT",
              ...sheetData,
            },
          });

      // Soft-delete all old lines first, then upsert active ones (never hard delete)
      await tx.bonusAllocationLine.updateMany({
        where: { sheetId: sheet.id, deletedAt: null },
        data: { deletedAt: new Date() },
      });

      for (const l of calc.lines) {
        await tx.bonusAllocationLine.upsert({
          where: {
            sheetId_revenueType_ruleCode_lineKey: {
              sheetId: sheet.id,
              revenueType: l.revenueType,
              ruleCode: l.ruleCode,
              lineKey: l.lineKey,
            },
          },
          update: {
            label: l.label,
            block: l.block,
            splitMode: l.splitMode,
            userId: l.userId,
            employeeNameSnapshot: l.employeeNameSnapshot,
            positionSnapshot: l.positionSnapshot,
            techLevelSnapshot: l.techLevelSnapshot,
            rate: l.rate,
            headcountInGroup: l.headcountInGroup,
            shareWeight: l.shareWeight,
            maxBonus: l.maxBonus,
            kpiScoreSnapshot: l.kpiScoreSnapshot,
            laborGradeSnapshot: l.laborGradeSnapshot,
            kpiFactor: l.kpiFactor,
            afterKpiBonus: l.afterKpiBonus,
            kpiDeductionSurplus: l.kpiDeductionSurplus,
            manualAdjustment: l.manualAdjustment,
            adjustmentReason: l.adjustmentReason,
            finalBonus: l.finalBonus,
            sortOrder: l.sortOrder,
            deletedAt: null,
          },
          create: {
            sheetId: sheet.id,
            revenueType: l.revenueType,
            ruleCode: l.ruleCode,
            lineKey: l.lineKey,
            label: l.label,
            block: l.block,
            splitMode: l.splitMode,
            userId: l.userId,
            employeeNameSnapshot: l.employeeNameSnapshot,
            positionSnapshot: l.positionSnapshot,
            techLevelSnapshot: l.techLevelSnapshot,
            rate: l.rate,
            headcountInGroup: l.headcountInGroup,
            shareWeight: l.shareWeight,
            maxBonus: l.maxBonus,
            kpiScoreSnapshot: l.kpiScoreSnapshot,
            laborGradeSnapshot: l.laborGradeSnapshot,
            kpiFactor: l.kpiFactor,
            afterKpiBonus: l.afterKpiBonus,
            kpiDeductionSurplus: l.kpiDeductionSurplus,
            manualAdjustment: l.manualAdjustment,
            adjustmentReason: l.adjustmentReason,
            finalBonus: l.finalBonus,
            sortOrder: l.sortOrder,
          },
        });
      }

      // Sync YearEndFundLedger auto-entries idempotently (never double count!)
      const periodLabel = `T${String(parsed.periodMonth).padStart(2, "0")}/${parsed.periodYear}`;
      const ledgerDefs: Array<{
        entryType: "BASE_ALLOCATION_PRIMARY" | "BASE_ALLOCATION_SECONDARY" | "KPI_DEDUCTION_SURPLUS";
        amount: number;
        description: string;
      }> = [
        {
          entryType: "BASE_ALLOCATION_PRIMARY",
          amount: calc.baseFundPrimary,
          description: `Trích Quỹ cuối năm từ thưởng Doanh số chính ${periodLabel}`,
        },
        {
          entryType: "BASE_ALLOCATION_SECONDARY",
          amount: calc.baseFundSecondary,
          description: `Trích Quỹ cuối năm từ thưởng Doanh số phụ ${periodLabel}`,
        },
        {
          entryType: "KPI_DEDUCTION_SURPLUS",
          amount: calc.kpiSurplusToFund + calc.unfilledToFund,
          description: `Thưởng dư do giảm trừ KPI${calc.unfilledToFund > 0 ? " & vị trí trống" : ""} ${periodLabel}`,
        },
      ];

      for (const def of ledgerDefs) {
        await tx.yearEndFundLedger.upsert({
          where: { bonusSheetId_entryType: { bonusSheetId: sheet.id, entryType: def.entryType } },
          update: {
            amount: def.amount,
            description: def.description,
            deletedAt: def.amount === 0 ? new Date() : null,
          },
          create: {
            periodYear: parsed.periodYear,
            periodMonth: parsed.periodMonth,
            entryType: def.entryType,
            bonusSheetId: sheet.id,
            amount: def.amount,
            description: def.description,
            createdById: user.id,
            deletedAt: def.amount === 0 ? new Date() : null,
          },
        });
      }

      await writeAuditLog(tx, {
        actorId: user.id,
        action: existing ? "RECALCULATE_BONUS" : "CREATE",
        entityType: "BonusSheet",
        entityId: sheet.id,
        after: {
          period: periodLabel,
          excessRevenue: calc.excessRevenue,
          totalPool: calc.totalPool,
          totalDistributed: calc.totalDistributed,
          kpiSurplusToFund: calc.kpiSurplusToFund,
        },
        ipAddress: getClientIp(request.headers),
      });

      return tx.bonusSheet.findUnique({
        where: { id: sheet.id },
        include: {
          lines: { where: { deletedAt: null }, orderBy: [{ revenueType: "asc" }, { sortOrder: "asc" }] },
        },
      });
    });

    return NextResponse.json({ sheet: result });
  } catch (err) {
    return handleApiError(err);
  }
}
