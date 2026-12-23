import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";
import { canAccessExams } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAuth({ check: canAccessExams });
    const [categories, templates, grouped, overlapRaw] = await Promise.all([
      prisma.examCategory.findMany({ orderBy: { sortOrder: "asc" } }),
      prisma.examTemplate.findMany({ orderBy: { level: "asc" } }),
      prisma.examQuestion.groupBy({
        by: ["level"],
        where: { deletedAt: null },
        _count: true,
      }),
      prisma.examQuestion.groupBy({
        by: ["overlapGroup"],
        where: { deletedAt: null, overlapGroup: { not: null } },
        _count: true,
      }),
    ]);

    const countsByLevel: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const g of grouped) countsByLevel[g.level] = g._count;

    const overlapGroups = overlapRaw
      .filter((o) => o.overlapGroup)
      .map((o) => ({ code: o.overlapGroup!, count: o._count }))
      .sort((a, b) => a.code.localeCompare(b.code));

    return NextResponse.json({ categories, templates, countsByLevel, overlapGroups });
  } catch (err) {
    return handleApiError(err);
  }
}
