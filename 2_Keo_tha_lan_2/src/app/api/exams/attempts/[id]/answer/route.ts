import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { isDirectorOrAdmin } from "@/lib/rbac";

const singleUpdateSchema = z.object({
  answerId: z.string().min(1),
  selectedOption: z.enum(["A", "B", "C", "D"]).nullable().optional(),
  isFlagged: z.boolean().optional(),
});

const bodySchema = z.union([
  singleUpdateSchema,
  z.object({ updates: z.array(singleUpdateSchema).min(1).max(200) }),
]);

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth();
    const { id: attemptId } = await context.params;
    const parsed = bodySchema.parse(await request.json());
    const updates = "updates" in parsed ? parsed.updates : [parsed];

    const attempt = await prisma.examAttempt.findFirst({
      where: { id: attemptId, deletedAt: null },
      select: { id: true, userId: true, status: true, expiresAt: true },
    });
    if (!attempt) throw new ApiError("Không tìm thấy bài thi.", 404);
    if (attempt.userId !== user.id && !isDirectorOrAdmin(user.role)) throw new ApiError("Không có quyền lưu bài thi này.", 403);
    if (attempt.status !== "IN_PROGRESS") {
      throw new ApiError("Bài thi đã được nộp.", 409, "ALREADY_SUBMITTED");
    }
    if (Date.now() > attempt.expiresAt.getTime() + 10000) {
      throw new ApiError("Đã hết thời gian làm bài.", 409, "EXPIRED");
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      for (const u of updates) {
        await tx.examAttemptAnswer.updateMany({
          where: { id: u.answerId, attemptId },
          data: {
            ...(u.selectedOption !== undefined
              ? { selectedOption: u.selectedOption, answeredAt: u.selectedOption ? now : null }
              : {}),
            ...(u.isFlagged !== undefined ? { isFlagged: u.isFlagged } : {}),
          },
        });
      }
    });

    return NextResponse.json({ ok: true, savedAt: now.toISOString(), count: updates.length });
  } catch (err) {
    return handleApiError(err);
  }
}
