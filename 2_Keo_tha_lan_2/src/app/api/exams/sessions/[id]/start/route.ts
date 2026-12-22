import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, NON_SYSTEM_USER_WHERE, handleApiError, requireAuth } from "@/lib/auth";
import { canAccessExams, isDirectorOrAdmin } from "@/lib/rbac";
import { gradeExamAttempt } from "@/lib/exam-service";
import { writeAuditLog } from "@/lib/audit";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp, shuffleArray } from "@/lib/utils";
import type { QuestionSnapshot } from "@/lib/config-types";

const startSchema = z.object({
  pin: z.string().trim().optional(),
  userId: z.string().trim().optional(),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ check: canAccessExams });
    const { id: sessionId } = await context.params;
    const { pin, userId: requestedUserId } = startSchema.parse(await request.json().catch(() => ({})));

    let targetUserId = user.id;
    if (requestedUserId) {
      if (!isDirectorOrAdmin(user.role) && user.role !== "FOREMAN" && requestedUserId !== user.id) {
        throw new ApiError("Không có quyền mở bài thi cho người khác.", 403);
      }
      const target = await prisma.user.findFirst({
        where: { id: requestedUserId, deletedAt: null, status: "ACTIVE", ...NON_SYSTEM_USER_WHERE },
        select: { id: true },
      });
      if (!target) throw new ApiError("Không tìm thấy thí sinh hợp lệ.", 404);
      targetUserId = target.id;
    }

    checkRateLimit(
      `exam-start:${targetUserId}:${sessionId}`,
      15,
      5 * 60 * 1000,
      Date.now(),
      "Bạn thao tác vào thi quá nhanh. Vui lòng thử lại sau ít phút."
    );

    const session = await prisma.examSession.findFirst({
      where: { id: sessionId, deletedAt: null },
      include: {
        participants: { where: { userId: targetUserId }, select: { id: true } },
      },
    });
    if (!session) throw new ApiError("Không tìm thấy đợt thi.", 404);

    if (!isDirectorOrAdmin(user.role) && user.role !== "FOREMAN" && session.participants.length === 0) {
      throw new ApiError("Bạn không nằm trong danh sách thí sinh của đợt thi này.", 403);
    }

    // Check existing IN_PROGRESS attempt (resume on F5/device switch without re-entering PIN)
    const inProgress = await prisma.examAttempt.findFirst({
      where: { sessionId, userId: targetUserId, status: "IN_PROGRESS", deletedAt: null },
      orderBy: { attemptNumber: "desc" },
    });
    if (inProgress) {
      if (Date.now() <= inProgress.expiresAt.getTime()) {
        return NextResponse.json({ attemptId: inProgress.id, resumed: true });
      }
      // Expired — auto-grade first
      await prisma.$transaction((tx) =>
        gradeExamAttempt(tx, inProgress.id, { actorId: user.id, timedOut: true, ipAddress: getClientIp(request.headers) })
      );
    }

    if (session.status !== "OPEN") {
      throw new ApiError("Đợt thi hiện chưa mở hoặc đã kết thúc.", 400);
    }

    const now = new Date();
    if (session.startsAt && now < session.startsAt) {
      throw new ApiError("Đợt thi chưa đến giờ bắt đầu.", 400);
    }
    if (session.endsAt && now > session.endsAt) {
      throw new ApiError("Đợt thi đã quá hạn tham gia.", 400);
    }

    if (session.accessPin && !isDirectorOrAdmin(user.role) && (pin ?? "") !== session.accessPin) {
      throw new ApiError("Mã PIN vào thi không chính xác.", 400, "INVALID_PIN");
    }

    const attemptCount = await prisma.examAttempt.count({
      where: { sessionId, userId: targetUserId, deletedAt: null },
    });
    if (attemptCount >= session.maxAttempts) {
      throw new ApiError(`Thí sinh đã sử dụng hết ${session.maxAttempts} lượt thi cho đợt này.`, 400);
    }

    const customRaw = Array.isArray(session.customQuestionsJson)
      ? (session.customQuestionsJson as unknown as QuestionSnapshot[])
      : null;

    let selectedEntries: Array<{ questionId: string | null; snap: QuestionSnapshot }> = [];

    if (customRaw && customRaw.length > 0) {
      selectedEntries = customRaw.map((snap) => ({ questionId: null, snap }));
    } else {
      const bank = await prisma.examQuestion.findMany({
        where: { level: session.level, deletedAt: null },
        include: { category: { select: { name: true } } },
        orderBy: [{ sourceNumber: "asc" }, { code: "asc" }],
      });
      if (bank.length === 0) {
        throw new ApiError(`Không có câu hỏi khả dụng cho Bậc ${session.level}.`, 400);
      }
      selectedEntries = bank.map((q) => ({
        questionId: q.id,
        snap: {
          code: q.code,
          level: q.level,
          categoryCode: q.categoryCode,
          categoryName: q.category.name,
          sectionTitle: q.sectionTitle,
          question: q.question,
          options: { A: q.optionA, B: q.optionB, C: q.optionC, D: q.optionD },
          correctAnswer: q.correctAnswer as "A" | "B" | "C" | "D",
          explanation: q.explanation,
        },
      }));
    }

    if (session.selectionMode === "RANDOM" && session.questionCount < selectedEntries.length) {
      selectedEntries = shuffleArray(selectedEntries).slice(0, session.questionCount);
    }
    if (session.shuffleQuestions) {
      selectedEntries = shuffleArray(selectedEntries);
    }

    const startedAt = new Date();
    const expiresAt = new Date(startedAt.getTime() + session.durationMinutes * 60 * 1000);
    const maxAttemptNumRow = await prisma.examAttempt.aggregate({
      where: { sessionId, userId: targetUserId },
      _max: { attemptNumber: true },
    });
    const nextAttemptNumber = (maxAttemptNumRow._max.attemptNumber ?? 0) + 1;

    const attempt = await prisma.$transaction(async (tx) => {
      const created = await tx.examAttempt.create({
        data: {
          sessionId,
          userId: targetUserId,
          attemptNumber: nextAttemptNumber,
          status: "IN_PROGRESS",
          startedAt,
          expiresAt,
          totalQuestions: selectedEntries.length,
          configSnapshotJson: {
            title: session.title,
            level: session.level,
            passScore: session.passScore,
            durationMinutes: session.durationMinutes,
            showExplanationAfterSubmit: session.showExplanationAfterSubmit,
            trackTabSwitches: session.trackTabSwitches,
          },
          answers: {
            create: selectedEntries.map(({ questionId, snap }, idx) => {
              const optionOrder = session.shuffleOptions
                ? shuffleArray(["A", "B", "C", "D"] as const)
                : ["A", "B", "C", "D"];
              return {
                questionId,
                displayOrder: idx + 1,
                optionOrderJson: optionOrder as unknown as Prisma.InputJsonValue,
                questionSnapshotJson: snap as unknown as Prisma.InputJsonValue,
              };
            }),
          },
        },
      });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "START_EXAM",
        entityType: "ExamAttempt",
        entityId: created.id,
        after: { sessionId, attemptNumber: nextAttemptNumber, totalQuestions: selectedEntries.length },
        ipAddress: getClientIp(request.headers),
      });
      return created;
    });

    return NextResponse.json({ attemptId: attempt.id, resumed: false }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
