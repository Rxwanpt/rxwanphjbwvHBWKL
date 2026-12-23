import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, NON_SYSTEM_USER_WHERE, handleApiError, requireAuth } from "@/lib/auth";
import { canManageKpiSheets, canViewAllKpi } from "@/lib/rbac";
import { assertPeriodOpen, isPeriodLocked, writeAuditLog } from "@/lib/audit";
import { getCompanySetting } from "@/lib/settings";
import { getClientIp, getCurrentPeriod, getPreviousPeriod, round2 } from "@/lib/utils";

export const dynamic = "force-dynamic";

const createSingleSchema = z.object({
  bulk: z.literal(false).optional(),
  userId: z.string().min(1),
  periodYear: z.number().int().min(2020).max(2100),
  periodMonth: z.number().int().min(1).max(12),
  templateCode: z.string().min(1),
  copyFromPrevious: z.boolean().default(false),
});

const createBulkSchema = z.object({
  bulk: z.literal(true),
  periodYear: z.number().int().min(2020).max(2100),
  periodMonth: z.number().int().min(1).max(12),
  copyFromPrevious: z.boolean().default(false),
});

const createSchema = z.union([createBulkSchema, createSingleSchema]);

export async function GET(request: Request) {
  try {
    const { user } = await requireAuth();
    const { searchParams } = new URL(request.url);
    const cur = getCurrentPeriod();
    const year = Number(searchParams.get("year") ?? cur.year);
    const month = Number(searchParams.get("month") ?? cur.month);
    const templateCode = searchParams.get("templateCode");
    const viewAll = canViewAllKpi(user.role);

    const [sheets, locked, settings] = await Promise.all([
      prisma.kpiSheet.findMany({
        where: {
          periodYear: year,
          periodMonth: month,
          deletedAt: null,
          ...(!viewAll ? { userId: user.id } : {}),
          ...(templateCode && templateCode !== "ALL" ? { templateCode } : {}),
        },
        include: {
          user: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              role: true,
              positionCode: true,
              position: { select: { title: true } },
            },
          },
          _count: { select: { items: true } },
        },
        orderBy: [{ templateCode: "asc" }, { user: { fullName: "asc" } }],
      }),
      isPeriodLocked(prisma, year, month),
      getCompanySetting(),
    ]);

    return NextResponse.json({
      sheets,
      locked,
      period: { year, month },
      kpiConfig: settings.kpiConfig,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const { user: actor } = await requireAuth();
    const parsed = createSchema.parse(await request.json());
    const settings = await getCompanySetting();
    const prevPeriod = getPreviousPeriod(parsed.periodYear, parsed.periodMonth);

    if (parsed.bulk) {
      if (!canManageKpiSheets(actor.role) && actor.role !== "HR_ACCOUNTING") {
        throw new ApiError("Bạn không có quyền tạo phiếu KPI hàng loạt.", 403);
      }

      const result = await prisma.$transaction(async (tx) => {
        await assertPeriodOpen(tx, parsed.periodYear, parsed.periodMonth);
        const [employees, templates, existingSheets] = await Promise.all([
          tx.user.findMany({
            where: { ...NON_SYSTEM_USER_WHERE, deletedAt: null, status: "ACTIVE", positionCode: { not: null } },
            include: { position: true },
          }),
          tx.kpiTemplate.findMany({
            where: { isActive: true },
            include: { indicators: { where: { isActive: true }, orderBy: { order: "asc" } } },
          }),
          tx.kpiSheet.findMany({
            where: { periodYear: parsed.periodYear, periodMonth: parsed.periodMonth },
            select: { userId: true, deletedAt: true },
          }),
        ]);

        const tplMap = new Map(templates.map((t) => [t.code, t]));
        const existingMap = new Map(existingSheets.map((s) => [s.userId, s]));

        let createdCount = 0;
        let skippedExisting = 0;
        let skippedNoTemplate = 0;
        const skippedInTrash: string[] = [];

        for (const emp of employees) {
          const tplCode = emp.position?.kpiTemplateCode;
          const tpl = tplCode ? tplMap.get(tplCode) : undefined;
          if (!tpl || tpl.indicators.length === 0) {
            skippedNoTemplate++;
            continue;
          }
          const ex = existingMap.get(emp.id);
          if (ex) {
            if (ex.deletedAt) skippedInTrash.push(emp.fullName);
            else skippedExisting++;
            continue;
          }

          let prevTargets = new Map<string, number>();
          if (parsed.copyFromPrevious) {
            const prev = await tx.kpiSheet.findUnique({
              where: {
                userId_periodYear_periodMonth: {
                  userId: emp.id,
                  periodYear: prevPeriod.year,
                  periodMonth: prevPeriod.month,
                },
              },
              include: { items: { select: { indicatorCode: true, targetValue: true } } },
            });
            if (prev && !prev.deletedAt) {
              prevTargets = new Map(
                prev.items
                  .filter((i) => i.targetValue !== null)
                  .map((i) => [i.indicatorCode, i.targetValue!])
              );
            }
          }

          const weightSumPct = round2(tpl.indicators.reduce((s, i) => s + i.weightPct, 0));
          await tx.kpiSheet.create({
            data: {
              userId: emp.id,
              periodYear: parsed.periodYear,
              periodMonth: parsed.periodMonth,
              templateCode: tpl.code,
              templateName: tpl.positionName,
              status: "DRAFT",
              weightSumPct,
              enteredWeightPct: 0,
              ratingCode: "CHUA_NHAP",
              ratingLabel: "Chưa nhập",
              configSnapshotJson: settings.kpiConfig as unknown as Prisma.InputJsonValue,
              items: {
                create: tpl.indicators.map((ind) => ({
                  indicatorCode: ind.code,
                  order: ind.order,
                  group: ind.group,
                  name: ind.name,
                  unit: ind.unit,
                  weightPct: ind.weightPct,
                  direction: ind.direction,
                  unitNote: ind.unitNote,
                  targetValue: prevTargets.get(ind.code) ?? null,
                  ratingCode: "CHUA_NHAP",
                })),
              },
            },
          });
          createdCount++;
        }

        await writeAuditLog(tx, {
          actorId: actor.id,
          action: "BULK_CREATE_KPI",
          entityType: "KpiSheet",
          entityId: `${parsed.periodYear}-${parsed.periodMonth}`,
          after: { createdCount, skippedExisting, skippedNoTemplate, skippedInTrashCount: skippedInTrash.length },
          ipAddress: getClientIp(request.headers),
        });

        return { createdCount, skippedExisting, skippedNoTemplate, skippedInTrash };
      });

      return NextResponse.json(result, { status: 201 });
    }

    // Single creation
    const isSelfStaff =
      actor.role === "STAFF" && actor.id === parsed.userId && settings.kpiConfig.staff_can_self_draft;
    if (!canManageKpiSheets(actor.role) && !isSelfStaff) {
      throw new ApiError("Bạn không có quyền tạo phiếu KPI này.", 403);
    }

    const created = await prisma.$transaction(async (tx) => {
      await assertPeriodOpen(tx, parsed.periodYear, parsed.periodMonth);

      const existing = await tx.kpiSheet.findUnique({
        where: {
          userId_periodYear_periodMonth: {
            userId: parsed.userId,
            periodYear: parsed.periodYear,
            periodMonth: parsed.periodMonth,
          },
        },
      });
      if (existing) {
        if (existing.deletedAt) {
          throw new ApiError(
            "Phiếu KPI của nhân sự này trong tháng đã nằm trong Thùng rác. Vui lòng khôi phục thay vì tạo trùng.",
            409
          );
        }
        throw new ApiError("Nhân sự này đã có phiếu KPI trong tháng.", 409);
      }

      const tpl = await tx.kpiTemplate.findUnique({
        where: { code: parsed.templateCode },
        include: { indicators: { where: { isActive: true }, orderBy: { order: "asc" } } },
      });
      if (!tpl || tpl.indicators.length === 0) {
        throw new ApiError("Bộ KPI mẫu không tồn tại hoặc chưa có chỉ tiêu.", 400);
      }

      let prevTargets = new Map<string, number>();
      if (parsed.copyFromPrevious) {
        const prev = await tx.kpiSheet.findUnique({
          where: {
            userId_periodYear_periodMonth: {
              userId: parsed.userId,
              periodYear: prevPeriod.year,
              periodMonth: prevPeriod.month,
            },
          },
          include: { items: { select: { indicatorCode: true, targetValue: true } } },
        });
        if (prev && !prev.deletedAt) {
          prevTargets = new Map(
            prev.items.filter((i) => i.targetValue !== null).map((i) => [i.indicatorCode, i.targetValue!])
          );
        }
      }

      const weightSumPct = round2(tpl.indicators.reduce((s, i) => s + i.weightPct, 0));
      const sheet = await tx.kpiSheet.create({
        data: {
          userId: parsed.userId,
          periodYear: parsed.periodYear,
          periodMonth: parsed.periodMonth,
          templateCode: tpl.code,
          templateName: tpl.positionName,
          status: "DRAFT",
          weightSumPct,
          enteredWeightPct: 0,
          ratingCode: "CHUA_NHAP",
          ratingLabel: "Chưa nhập",
          configSnapshotJson: settings.kpiConfig as unknown as Prisma.InputJsonValue,
          items: {
            create: tpl.indicators.map((ind) => ({
              indicatorCode: ind.code,
              order: ind.order,
              group: ind.group,
              name: ind.name,
              unit: ind.unit,
              weightPct: ind.weightPct,
              direction: ind.direction,
              unitNote: ind.unitNote,
              targetValue: prevTargets.get(ind.code) ?? null,
              ratingCode: "CHUA_NHAP",
            })),
          },
        },
      });
      await writeAuditLog(tx, {
        actorId: actor.id,
        action: "CREATE",
        entityType: "KpiSheet",
        entityId: sheet.id,
        after: { userId: parsed.userId, year: parsed.periodYear, month: parsed.periodMonth, templateCode: tpl.code },
        ipAddress: getClientIp(request.headers),
      });
      return sheet;
    });

    return NextResponse.json({ sheet: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
