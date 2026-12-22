import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canEvaluateSkills } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp, round2 } from "@/lib/utils";

export const dynamic = "force-dynamic";

const createRoundSchema = z.object({
  title: z.string().trim().min(3, "Tên đợt đánh giá tối thiểu 3 ký tự").max(200),
  userId: z.string().min(1),
  targetLevel: z.number().int().min(1).max(5),
  examAttemptId: z.string().optional().nullable(),
});

export async function GET(request: Request) {
  try {
    const { user } = await requireAuth();
    const { searchParams } = new URL(request.url);
    const userIdFilter = searchParams.get("userId");
    const isMgr = canEvaluateSkills(user.role) || user.role === "HR_ACCOUNTING";

    const rounds = await prisma.practicalAssessmentRound.findMany({
      where: {
        deletedAt: null,
        ...(!isMgr ? { userId: user.id } : userIdFilter ? { userId: userIdFilter } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, employeeCode: true, fullName: true, currentLevel: true, position: { select: { title: true } } } },
        approvedBy: { select: { fullName: true, employeeCode: true } },
        evaluations: {
          where: { deletedAt: null },
          select: {
            id: true,
            evaluatorId: true,
            totalScore: true,
            submittedAt: true,
            evaluator: { select: { fullName: true, employeeCode: true } },
          },
        },
      },
    });

    return NextResponse.json({ rounds });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const { user: actor } = await requireAuth({ check: canEvaluateSkills });
    const parsed = createRoundSchema.parse(await request.json());

    const subject = await prisma.user.findFirst({ where: { id: parsed.userId, deletedAt: null } });
    if (!subject) throw new ApiError("Không tìm thấy KTV.", 404);

    let theoryScoreSnapshot: number | null = null;
    let theorySnapshotJson: Prisma.InputJsonValue | undefined = undefined;
    if (parsed.examAttemptId) {
      const attempt = await prisma.examAttempt.findFirst({
        where: { id: parsed.examAttemptId, userId: parsed.userId, deletedAt: null, status: { in: ["SUBMITTED", "TIMED_OUT"] } },
      });
      if (!attempt) throw new ApiError("Bài thi liên kết không hợp lệ.", 400);
      theoryScoreSnapshot = attempt.score;
      theorySnapshotJson = {
        attemptId: attempt.id,
        score: attempt.score,
        correctCount: attempt.correctCount,
        totalQuestions: attempt.totalQuestions,
        passed: attempt.passed,
        submittedAt: attempt.submittedAt,
        config: attempt.configSnapshotJson,
      } as unknown as Prisma.InputJsonValue;
    }

    // Snapshot checklist progress for targetLevel
    const lvSkills = await prisma.skillItem.findMany({ where: { level: parsed.targetLevel }, orderBy: { order: "asc" } });
    const progress = await prisma.userSkillProgress.findMany({
      where: { userId: parsed.userId, skillId: { in: lvSkills.map((s) => s.id) } },
    });
    const pMap = new Map(progress.map((p) => [p.skillId, p.status]));
    const achieved = lvSkills.filter((s) => pMap.get(s.id) === "ACHIEVED").length;
    const inProgress = lvSkills.filter((s) => pMap.get(s.id) === "IN_PROGRESS").length;
    const checklistPctSnapshot = lvSkills.length > 0 ? round2((achieved / lvSkills.length) * 100) : 0;

    const created = await prisma.$transaction(async (tx) => {
      const round = await tx.practicalAssessmentRound.create({
        data: {
          title: parsed.title,
          userId: parsed.userId,
          targetLevel: parsed.targetLevel,
          currentLevelSnapshot: subject.currentLevel,
          examAttemptId: parsed.examAttemptId || null,
          theoryScoreSnapshot,
          theorySnapshotJson,
          checklistPctSnapshot,
          checklistSnapshotJson: {
            level: parsed.targetLevel,
            total: lvSkills.length,
            achieved,
            inProgress,
            notMet: lvSkills.length - achieved - inProgress,
            pct: checklistPctSnapshot,
            capturedAt: new Date().toISOString(),
          },
          status: "DRAFT",
        },
      });
      await writeAuditLog(tx, {
        actorId: actor.id,
        action: "CREATE",
        entityType: "PracticalAssessmentRound",
        entityId: round.id,
        after: { title: round.title, userId: parsed.userId, targetLevel: parsed.targetLevel },
        ipAddress: getClientIp(request.headers),
      });
      return round;
    });

    return NextResponse.json({ round: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
