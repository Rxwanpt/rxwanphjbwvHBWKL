import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";
import { getCurrentPeriod } from "@/lib/utils";

export const dynamic = "force-dynamic";

// Public internal bulletin board — PUBLISHED evaluations only, visible to all signed-in staff
export async function GET(request: Request) {
  try {
    await requireAuth();
    const { searchParams } = new URL(request.url);
    const cur = getCurrentPeriod();
    const year = Number(searchParams.get("year") ?? cur.year);
    const month = Number(searchParams.get("month") ?? cur.month);

    const rows = await prisma.laborEvaluation.findMany({
      where: { periodYear: year, periodMonth: month, status: "PUBLISHED", deletedAt: null },
      select: {
        id: true,
        managerFinalScore: true,
        managerRatingCode: true,
        managerRatingLabel: true,
        publishedAt: true,
        user: {
          select: { employeeCode: true, fullName: true, position: { select: { title: true } } },
        },
      },
      orderBy: [{ managerFinalScore: "desc" }, { user: { fullName: "asc" } }],
    });

    return NextResponse.json({ rows, period: { year, month } });
  } catch (err) {
    return handleApiError(err);
  }
}
