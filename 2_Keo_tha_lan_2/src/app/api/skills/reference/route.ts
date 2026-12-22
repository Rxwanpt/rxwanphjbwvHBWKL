import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";
import { getCompanySetting } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAuth();
    const [levels, matrix, criteria, skills, settings] = await Promise.all([
      prisma.competencyLevel.findMany({ orderBy: { level: "asc" } }),
      prisma.competencyMatrixRow.findMany({ orderBy: { order: "asc" } }),
      prisma.practicalRubricCriterion.findMany({ orderBy: { order: "asc" } }),
      prisma.skillItem.findMany({ orderBy: [{ level: "asc" }, { order: "asc" }] }),
      getCompanySetting(),
    ]);

    return NextResponse.json({
      competencyLevels: levels,
      competencyMatrix: matrix,
      rubricCriteria: criteria,
      rubricMeta: settings.practicalRubric,
      skills,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
