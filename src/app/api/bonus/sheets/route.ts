import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";
import { canAccessBonus } from "@/lib/rbac";
import { isPeriodLocked } from "@/lib/audit";
import { getCompanySetting } from "@/lib/settings";
import { getCurrentPeriod } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireAuth({ check: canAccessBonus });
    const { searchParams } = new URL(request.url);
    const cur = getCurrentPeriod();
    const year = Number(searchParams.get("year") ?? cur.year);
    const month = Number(searchParams.get("month") ?? cur.month);

    const [sheet, locked, settings, history, rules] = await Promise.all([
      prisma.bonusSheet.findUnique({
        where: { periodYear_periodMonth: { periodYear: year, periodMonth: month } },
        include: {
          finalizedBy: { select: { fullName: true } },
          lines: {
            where: { deletedAt: null },
            orderBy: [{ revenueType: "asc" }, { sortOrder: "asc" }],
          },
        },
      }),
      isPeriodLocked(prisma, year, month),
      getCompanySetting(),
      prisma.bonusSheet.findMany({
        where: { deletedAt: null },
        orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
        take: 12,
        select: {
          id: true,
          periodYear: true,
          periodMonth: true,
          status: true,
          excessRevenue: true,
          totalPool: true,
          totalDistributed: true,
          kpiSurplusToFund: true,
        },
      }),
      prisma.bonusAllocationRule.findMany({
        where: { isActive: true },
        orderBy: [{ revenueType: "asc" }, { sortOrder: "asc" }],
      }),
    ]);

    return NextResponse.json({
      sheet: sheet && !sheet.deletedAt ? sheet : null,
      inTrash: Boolean(sheet && sheet.deletedAt),
      locked,
      period: { year, month },
      bonusConfig: settings.bonusConfig,
      rules,
      history,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
