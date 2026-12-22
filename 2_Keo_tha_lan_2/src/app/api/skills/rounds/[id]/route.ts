import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canEvaluateSkills } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp, round2 } from "@/lib/utils";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  targetLevel: z.number().int().min(1).max(5).optional(),
  examAttemptId: z.string().nullable().optional(),
  refreshChecklist: z.boolean().optional(),
  status: z.enum(["DRAFT", "IN_REVIEW"]).optional(),
});

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth();
    const { id } = await context.params;
    const isMgr = canEvaluateSkills(user.role) || user.role === "HR_ACCOUNTING";

    const round = await prisma.practicalAssessmentRound.findFirst({
      where: { id, deletedAt: null },
      include: {
        user: { select: { id: true, employeeCode: true, fullName: true, currentLevel: true, joinedAt: true, position: { select: { title: true } } } },
        approvedBy: { select: { fullName: true, employeeCode: true } },
        evaluations: {
          where: { deletedAt: null },
          include: { evaluator: { select: { id: true, fullName: true, employeeCode: true, role: true } } },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    if (!round) throw new ApiError("Không tìm thấy phiếu đánh giá.", 404);
    if (round.userId !== user.id && !isMgr) {
      throw new ApiError("Bạn không có quyền xem phiếu này.", 403);
    }

    // Available graded exam attempts for linking
    const availableAttempts = isMgr
      ? await prisma.examAttempt.findMany({
          where: { userId: round.userId, deletedAt: null, status: { in: ["SUBMITTED", "TIMED_OUT"] } },
          orderBy: { submittedAt: "desc" },
          take: 20,
          select: {
            id: true,
            score: true,
            passed: true,
            correctCount: true,
            totalQuestions: true,
            submittedAt: true,
            configSnapshotJson: true,
          },
        })
      : [];

    return NextResponse.json({ round, availableAttempts });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ check: canEvaluateSkills });
    const { id } = await context.params;
    const parsed = patchSchema.parse(await request.json());

    const existing = await prisma.practicalAssessmentRound.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError("Không tìm thấy phiếu đánh giá.", 404);
    if (existing.status === "APPROVED" || existing.status === "REJECTED") {
      throw new ApiError("Phiếu đã được Hội đồng phê duyệt/từ chối, không thể chỉnh sửa.", 400);
    }

    const updateData: Prisma.PracticalAssessmentRoundUpdateInput = {
      ...(parsed.title ? { title: parsed.title } : {}),
      ...(parsed.targetLevel ? { targetLevel: parsed.targetLevel } : {}),
      ...(parsed.status ? { status: parsed.status } : {}),
    };

    if (parsed.examAttemptId !== undefined) {
      if (parsed.examAttemptId === null || parsed.examAttemptId === "") {
        updateData.examAttempt = { disconnect: true };
        updateData.theoryScoreSnapshot = null;
      } else {
        const attempt = await prisma.examAttempt.findFirst({
          where: { id: parsed.examAttemptId, userId: existing.userId, deletedAt: null, status: { in: ["SUBMITTED", "TIMED_OUT"] } },
        });
        if (!attempt) throw new ApiError("Bài thi liên kết không hợp lệ.", 400);
        updateData.examAttempt = { connect: { id: attempt.id } };
        updateData.theoryScoreSnapshot = attempt.score;
        updateData.theorySnapshotJson = {
          attemptId: attempt.id,
          score: attempt.score,
          correctCount: attempt.correctCount,
          totalQuestions: attempt.totalQuestions,
          passed: attempt.passed,
          submittedAt: attempt.submittedAt,
          config: attempt.configSnapshotJson,
        } as unknown as Prisma.InputJsonValue;
      }
    }

    if (parsed.refreshChecklist || parsed.targetLevel) {
      const lv = parsed.targetLevel ?? existing.targetLevel ?? 1;
      const lvSkills = await prisma.skillItem.findMany({ where: { level: lv } });
      const progress = await prisma.userSkillProgress.findMany({
        where: { userId: existing.userId, skillId: { in: lvSkills.map((s) => s.id) } },
      });
      const pMap = new Map(progress.map((p) => [p.skillId, p.status]));
      const achieved = lvSkills.filter((s) => pMap.get(s.id) === "ACHIEVED").length;
      const inProgress = lvSkills.filter((s) => pMap.get(s.id) === "IN_PROGRESS").length;
      const pct = lvSkills.length > 0 ? round2((achieved / lvSkills.length) * 100) : 0;
      updateData.checklistPctSnapshot = pct;
      updateData.checklistSnapshotJson = {
        level: lv,
        total: lvSkills.length,
        achieved,
        inProgress,
        notMet: lvSkills.length - achieved - inProgress,
        pct,
        capturedAt: new Date().toISOString(),
      };
    }

    const updated = await prisma.practicalAssessmentRound.update({ where: { id }, data: updateData });
    await writeAuditLog(prisma, {
      actorId: user.id,
      action: "UPDATE",
      entityType: "PracticalAssessmentRound",
      entityId: id,
      after: parsed,
      ipAddress: getClientIp(request.headers),
    });

    return NextResponse.json({ round: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ check: canEvaluateSkills });
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const existing = await prisma.practicalAssessmentRound.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError("Không tìm thấy phiếu đánh giá.", 404);
    if (existing.status === "APPROVED" && user.role !== "ADMIN" && user.role !== "DIRECTOR") {
      throw new ApiError("Chỉ Ban Giám đốc / Quản trị mới được xóa mềm phiếu đã phê duyệt.", 403);
    }

    await prisma.$transaction(async (tx) => {
      await tx.practicalAssessmentRound.update({ where: { id }, data: { deletedAt: new Date() } });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "SOFT_DELETE",
        entityType: "PracticalAssessmentRound",
        entityId: id,
        before: { title: existing.title, status: existing.status },
        reason: body?.reason ? String(body.reason) : null,
        ipAddress: getClientIp(request.headers),
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
