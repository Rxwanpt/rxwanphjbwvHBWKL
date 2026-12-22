import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canEvaluateSkills } from "@/lib/rbac";
import { getCompanySetting } from "@/lib/settings";
import { calculatePracticalGroupScores, getSuggestedLevelBand } from "@/lib/formulas";
import type { PracticalScoreEntry } from "@/lib/config-types";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

const evalSchema = z.object({
  scores: z
    .array(
      z.object({
        order: z.number().int().min(1).max(20),
        rawScore: z.number().int().min(1).max(5),
      })
    )
    .min(1),
  note: z.string().max(1000).optional().nullable(),
  submit: z.boolean().optional(),
});

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user: evaluator } = await requireAuth({ check: canEvaluateSkills });
    const { id: roundId } = await context.params;
    const parsed = evalSchema.parse(await request.json());

    const round = await prisma.practicalAssessmentRound.findFirst({
      where: { id: roundId, deletedAt: null },
    });
    if (!round) throw new ApiError("Không tìm thấy phiếu đánh giá.", 404);
    if (round.status === "APPROVED" || round.status === "REJECTED") {
      throw new ApiError("Phiếu đã được Hội đồng chốt, không thể chấm thêm.", 400);
    }

    const [criteria, settings] = await Promise.all([
      prisma.practicalRubricCriterion.findMany({ orderBy: { order: "asc" } }),
      getCompanySetting(),
    ]);
    const rawMap = new Map(parsed.scores.map((s) => [s.order, s.rawScore]));

    const snapshot: PracticalScoreEntry[] = criteria.map((c) => {
      const raw = rawMap.get(c.order) ?? 1;
      return {
        order: c.order,
        groupCode: c.groupCode,
        groupName: c.groupName,
        name: c.name,
        weight: c.weight,
        maxScore: c.maxScore,
        rawScore: raw,
        weightedScore: raw * c.weight,
      };
    });
    const totalScore = snapshot.reduce((s, x) => s + x.weightedScore, 0);
    const now = new Date();

    const result = await prisma.$transaction(async (tx) => {
      const evaluation = await tx.practicalEvaluation.upsert({
        where: { roundId_evaluatorId: { roundId, evaluatorId: evaluator.id } },
        update: {
          totalScore,
          note: parsed.note !== undefined ? parsed.note || null : undefined,
          scoresSnapshotJson: snapshot as unknown as Prisma.InputJsonValue,
          ...(parsed.submit ? { submittedAt: now } : {}),
          deletedAt: null,
        },
        create: {
          roundId,
          evaluatorId: evaluator.id,
          totalScore,
          note: parsed.note || null,
          scoresSnapshotJson: snapshot as unknown as Prisma.InputJsonValue,
          submittedAt: parsed.submit ? now : null,
        },
      });

      const allEvals = await tx.practicalEvaluation.findMany({
        where: { roundId, deletedAt: null },
        select: { scoresSnapshotJson: true },
      });
      const agg = calculatePracticalGroupScores(
        allEvals.map((e) => ({ scores: e.scoresSnapshotJson as unknown as PracticalScoreEntry[] }))
      );
      const band = getSuggestedLevelBand(agg.avgTotalScore, settings.practicalRubric);

      const updatedRound = await tx.practicalAssessmentRound.update({
        where: { id: roundId },
        data: {
          avgPracticalScore: agg.avgTotalScore,
          groupScoresJson: agg.groupScores as unknown as Prisma.InputJsonValue,
          suggestedBandLabel: band?.label ?? null,
          suggestedLevelsJson: (band?.suggested_levels ?? []) as unknown as Prisma.InputJsonValue,
          ...(parsed.submit && round.status === "DRAFT" ? { status: "IN_REVIEW" } : {}),
        },
      });

      if (parsed.submit) {
        await writeAuditLog(tx, {
          actorId: evaluator.id,
          action: "SUBMIT_PRACTICAL_EVAL",
          entityType: "PracticalEvaluation",
          entityId: evaluation.id,
          after: { roundId, totalScore, avgPracticalScore: agg.avgTotalScore },
          ipAddress: getClientIp(request.headers),
        });
      }

      return { evaluation, round: updatedRound };
    });

    return NextResponse.json({
      evaluation: result.evaluation,
      avgPracticalScore: result.round.avgPracticalScore,
      groupScores: result.round.groupScoresJson,
      suggestedBandLabel: result.round.suggestedBandLabel,
      suggestedLevels: result.round.suggestedLevelsJson,
      savedAt: now.toISOString(),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
