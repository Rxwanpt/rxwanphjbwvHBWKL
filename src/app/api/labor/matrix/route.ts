import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { NON_SYSTEM_USER_WHERE, handleApiError, requireAuth } from "@/lib/auth";
import { isManagerView } from "@/lib/rbac";
import { getCurrentPeriod, round2 } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireAuth();
    const { searchParams } = new URL(request.url);
    const year = Number(searchParams.get("year") ?? getCurrentPeriod().year);
    const viewAll = isManagerView(user.role);

    const [users, evals] = await Promise.all([
      prisma.user.findMany({
        where: { ...NON_SYSTEM_USER_WHERE, deletedAt: null, status: "ACTIVE", ...(!viewAll ? { id: user.id } : {}) },
        select: { id: true, employeeCode: true, fullName: true, position: { select: { title: true } } },
        orderBy: { fullName: "asc" },
      }),
      prisma.laborEvaluation.findMany({
        where: {
          periodYear: year,
          deletedAt: null,
          ...(!viewAll ? { userId: user.id } : {}),
        },
        select: {
          userId: true,
          periodMonth: true,
          status: true,
          selfFinalScore: true,
          selfRatingCode: true,
          managerFinalScore: true,
          managerRatingCode: true,
        },
      }),
    ]);

    const evMap = new Map<string, (typeof evals)[number]>();
    for (const e of evals) evMap.set(`${e.userId}:${e.periodMonth}`, e);

    const matrix = users.map((u) => {
      const months: Record<number, { score: number; code: string; published: boolean } | null> = {};
      const counts = { TOT: 0, KHA: 0, TRUNG_BINH: 0, YEU: 0 };
      const scores: number[] = [];

      for (let m = 1; m <= 12; m++) {
        const e = evMap.get(`${u.id}:${m}`);
        if (!e) {
          months[m] = null;
          continue;
        }
        const score = e.managerFinalScore ?? e.selfFinalScore;
        const code = e.managerRatingCode ?? e.selfRatingCode ?? "YEU";
        months[m] = { score, code, published: e.status === "PUBLISHED" };
        if (code in counts) counts[code as keyof typeof counts]++;
        scores.push(score);
      }

      return {
        userId: u.id,
        employeeCode: u.employeeCode,
        fullName: u.fullName,
        positionTitle: u.position?.title ?? "—",
        months,
        counts,
        avgScore: scores.length > 0 ? round2(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
      };
    });

    return NextResponse.json({ year, matrix });
  } catch (err) {
    return handleApiError(err);
  }
}
