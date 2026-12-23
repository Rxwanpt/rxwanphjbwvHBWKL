import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canViewExamsManagement } from "@/lib/rbac";
import { gradeExamAttempt, type ExamConfigSnapshot } from "@/lib/exam-service";
import type { QuestionSnapshot } from "@/lib/config-types";
import { getClientIp } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth();
    const { id } = await context.params;
    const isMgr = canViewExamsManagement(user.role);

    let attempt = await prisma.examAttempt.findFirst({
      where: { id, deletedAt: null },
      include: {
        user: { select: { id: true, employeeCode: true, fullName: true, currentLevel: true } },
        answers: { orderBy: { displayOrder: "asc" } },
      },
    });
    if (!attempt) throw new ApiError("Không tìm thấy bài thi.", 404);
    if (attempt.userId !== user.id && !isMgr) {
      throw new ApiError("Bạn không có quyền xem bài thi của người khác.", 403);
    }

    // Auto-submit on server if timer has elapsed (> 5s grace)
    if (attempt.status === "IN_PROGRESS" && Date.now() > attempt.expiresAt.getTime() + 5000) {
      await prisma.$transaction((tx) =>
        gradeExamAttempt(tx, attempt!.id, {
          actorId: user.id,
          timedOut: true,
          ipAddress: getClientIp(request.headers),
        })
      );
      attempt = await prisma.examAttempt.findFirst({
        where: { id, deletedAt: null },
        include: {
          user: { select: { id: true, employeeCode: true, fullName: true, currentLevel: true } },
          answers: { orderBy: { displayOrder: "asc" } },
        },
      });
      if (!attempt) throw new ApiError("Không tìm thấy bài thi.", 404);
    }

    const config = attempt.configSnapshotJson as unknown as ExamConfigSnapshot;
    const inProgress = attempt.status === "IN_PROGRESS";
    const showExplanation = !inProgress && (Boolean(config.showExplanationAfterSubmit) || isMgr);

    // STRICT ANTI-CHEAT: Never leak correctAnswer, explanation, or isCorrect while IN_PROGRESS!
    const answers = attempt.answers.map((ans) => {
      const snap = ans.questionSnapshotJson as unknown as QuestionSnapshot;
      const optionOrder = ans.optionOrderJson as Array<"A" | "B" | "C" | "D">;
      const displayedOptions = optionOrder.map((origKey, idx) => ({
        displayKey: (["A", "B", "C", "D"] as const)[idx]!,
        originalKey: origKey,
        text: snap.options[origKey],
      }));

      return {
        id: ans.id,
        displayOrder: ans.displayOrder,
        code: snap.code,
        categoryCode: snap.categoryCode,
        categoryName: snap.categoryName,
        sectionTitle: snap.sectionTitle,
        question: snap.question,
        options: displayedOptions,
        selectedOption: ans.selectedOption,
        isFlagged: ans.isFlagged,
        ...(!inProgress
          ? {
              correctAnswer: snap.correctAnswer,
              isCorrect: ans.isCorrect,
              ...(showExplanation ? { explanation: snap.explanation } : {}),
            }
          : {}),
      };
    });

    return NextResponse.json({
      serverNow: new Date().toISOString(),
      attempt: {
        id: attempt.id,
        sessionId: attempt.sessionId,
        user: attempt.user,
        attemptNumber: attempt.attemptNumber,
        status: attempt.status,
        startedAt: attempt.startedAt.toISOString(),
        expiresAt: attempt.expiresAt.toISOString(),
        submittedAt: attempt.submittedAt?.toISOString() ?? null,
        tabSwitchCount: attempt.tabSwitchCount,
        score: inProgress ? null : attempt.score,
        correctCount: inProgress ? null : attempt.correctCount,
        totalQuestions: attempt.totalQuestions,
        passed: inProgress ? null : attempt.passed,
        categoryBreakdown: inProgress ? null : attempt.categoryBreakdownJson,
        config,
        showExplanation,
        answers,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
