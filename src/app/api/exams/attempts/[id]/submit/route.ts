import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { gradeExamAttempt } from "@/lib/exam-service";
import { getClientIp } from "@/lib/utils";

const submitSchema = z.object({
  timedOut: z.boolean().optional(),
  pendingUpdates: z
    .array(
      z.object({
        answerId: z.string().min(1),
        selectedOption: z.enum(["A", "B", "C", "D"]).nullable().optional(),
        isFlagged: z.boolean().optional(),
      })
    )
    .optional(),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth();
    const { id } = await context.params;
    const parsed = submitSchema.parse(await request.json().catch(() => ({})));

    const existing = await prisma.examAttempt.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, userId: true, status: true, expiresAt: true },
    });
    if (!existing) throw new ApiError("Không tìm thấy bài thi.", 404);
    if (existing.userId !== user.id && user.role !== "ADMIN" && user.role !== "DIRECTOR" && user.role !== "FOREMAN") {
      throw new ApiError("Không có quyền nộp bài thi này.", 403);
    }

    const graded = await prisma.$transaction(async (tx) => {
      if (existing.status === "IN_PROGRESS" && parsed.pendingUpdates && parsed.pendingUpdates.length > 0) {
        const now = new Date();
        for (const u of parsed.pendingUpdates) {
          await tx.examAttemptAnswer.updateMany({
            where: { id: u.answerId, attemptId: id },
            data: {
              ...(u.selectedOption !== undefined
                ? { selectedOption: u.selectedOption, answeredAt: u.selectedOption ? now : null }
                : {}),
              ...(u.isFlagged !== undefined ? { isFlagged: u.isFlagged } : {}),
            },
          });
        }
      }
      const isTimedOut = Boolean(parsed.timedOut) || Date.now() > existing.expiresAt.getTime() + 10000;
      return gradeExamAttempt(tx, id, {
        actorId: user.id,
        timedOut: isTimedOut,
        ipAddress: getClientIp(request.headers),
      });
    });

    if (!graded) throw new ApiError("Không thể chấm bài thi.", 500);
    return NextResponse.json({
      id: graded.id,
      status: graded.status,
      score: graded.score,
      correctCount: graded.correctCount,
      totalQuestions: graded.totalQuestions,
      passed: graded.passed,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
