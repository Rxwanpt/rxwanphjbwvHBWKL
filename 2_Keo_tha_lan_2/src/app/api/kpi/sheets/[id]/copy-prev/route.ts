import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canManageKpiSheets } from "@/lib/rbac";
import { assertPeriodOpen, writeAuditLog } from "@/lib/audit";
import { calculateKpiItem, calculateKpiSheetSummary } from "@/lib/formulas";
import type { KpiConfigJson } from "@/lib/config-types";
import { getClientIp, getPreviousPeriod } from "@/lib/utils";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth();
    const { id } = await context.params;

    const sheet = await prisma.kpiSheet.findFirst({
      where: { id, deletedAt: null },
      include: { items: true },
    });
    if (!sheet) throw new ApiError("Không tìm thấy phiếu KPI.", 404);
    const config = sheet.configSnapshotJson as unknown as KpiConfigJson;
    if (!canManageKpiSheets(user.role) && !(user.id === sheet.userId && user.role === "STAFF" && config.staff_can_self_draft && sheet.status === "DRAFT")) {
      throw new ApiError("Không có quyền thao tác.", 403);
    }

    const prevPeriod = getPreviousPeriod(sheet.periodYear, sheet.periodMonth);
    const prev = await prisma.kpiSheet.findUnique({
      where: {
        userId_periodYear_periodMonth: {
          userId: sheet.userId,
          periodYear: prevPeriod.year,
          periodMonth: prevPeriod.month,
        },
      },
      include: { items: true },
    });
    if (!prev || prev.deletedAt) {
      throw new ApiError(`Không tìm thấy phiếu KPI tháng ${String(prevPeriod.month).padStart(2, "0")}/${prevPeriod.year}.`, 404);
    }

    const prevMap = new Map(prev.items.map((i) => [i.indicatorCode, i.targetValue]));
    const updated = await prisma.$transaction(async (tx) => {
      await assertPeriodOpen(tx, sheet.periodYear, sheet.periodMonth);
      let copied = 0;
      for (const item of sheet.items) {
        const tv = prevMap.get(item.indicatorCode);
        if (tv === undefined || tv === null) continue;
        const calc = calculateKpiItem(item.direction, tv, item.actualValue, config);
        await tx.kpiSheetItem.update({
          where: { id: item.id },
          data: {
            targetValue: tv,
            achievementPct: calc.achievementPct,
            cappedScorePct: calc.cappedScorePct,
            ratingCode: calc.ratingCode,
          },
        });
        copied++;
      }
      const freshItems = await tx.kpiSheetItem.findMany({ where: { sheetId: id } });
      const summary = calculateKpiSheetSummary(freshItems, config);
      const next = await tx.kpiSheet.update({
        where: { id },
        data: {
          totalScore: summary.totalScore,
          ratingCode: summary.ratingCode,
          ratingLabel: summary.ratingLabel,
          enteredWeightPct: summary.enteredWeightPct,
        },
        include: { items: { orderBy: { order: "asc" } }, user: { select: { id: true, employeeCode: true, fullName: true, role: true, position: { select: { title: true } } } } },
      });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "COPY_KPI_PLAN",
        entityType: "KpiSheet",
        entityId: id,
        after: { copiedIndicators: copied, from: prevPeriod },
        ipAddress: getClientIp(request.headers),
      });
      return { sheet: next, copied };
    });

    return NextResponse.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
