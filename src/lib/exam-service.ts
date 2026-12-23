import type { Prisma } from "@prisma/client";
import type { QuestionSnapshot } from "./config-types";
import { round2 } from "./utils";
import { writeAuditLog } from "./audit";

export interface CategoryBreakdownItem {
  categoryCode: string;
  categoryName: string;
  total: number;
  correct: number;
  pct: number;
}

export interface ExamConfigSnapshot {
  title: string;
  level: number;
  passScore: number;
  durationMinutes: number;
  showExplanationAfterSubmit: boolean;
  trackTabSwitches: boolean;
}

export async function gradeExamAttempt(
  tx: Prisma.TransactionClient,
  attemptId: string,
  options: { actorId?: string | null; timedOut?: boolean; ipAddress?: string | null } = {}
) {
  const attempt = await tx.examAttempt.findUnique({
    where: { id: attemptId },
    include: {
      answers: { orderBy: { displayOrder: "asc" } },
    },
  });

  if (!attempt) return null;
  if (attempt.status !== "IN_PROGRESS") return attempt;

  const config = attempt.configSnapshotJson as unknown as ExamConfigSnapshot;
  let correctCount = 0;
  const catMap = new Map<string, { categoryCode: string; categoryName: string; total: number; correct: number }>();

  for (const ans of attempt.answers) {
    const snap = ans.questionSnapshotJson as unknown as QuestionSnapshot;
    const isCorrect = Boolean(ans.selectedOption && ans.selectedOption === snap.correctAnswer);
    if (isCorrect) correctCount++;

    await tx.examAttemptAnswer.update({
      where: { id: ans.id },
      data: { isCorrect },
    });

    const cat = catMap.get(snap.categoryCode) ?? {
      categoryCode: snap.categoryCode,
      categoryName: snap.categoryName,
      total: 0,
      correct: 0,
    };
    cat.total += 1;
    if (isCorrect) cat.correct += 1;
    catMap.set(snap.categoryCode, cat);
  }

  const totalQuestions = attempt.answers.length;
  const score = totalQuestions > 0 ? round2((correctCount / totalQuestions) * 100) : 0;
  const passed = score >= (config.passScore ?? 75);
  const categoryBreakdown: CategoryBreakdownItem[] = Array.from(catMap.values()).map((c) => ({
    ...c,
    pct: c.total > 0 ? round2((c.correct / c.total) * 100) : 0,
  }));

  const status = options.timedOut ? "TIMED_OUT" : "SUBMITTED";
  const now = new Date();

  const updated = await tx.examAttempt.update({
    where: { id: attemptId },
    data: {
      status,
      submittedAt: now,
      correctCount,
      totalQuestions,
      score,
      passed,
      categoryBreakdownJson: categoryBreakdown as unknown as Prisma.InputJsonValue,
    },
    include: {
      answers: { orderBy: { displayOrder: "asc" } },
    },
  });

  await writeAuditLog(tx, {
    actorId: options.actorId ?? attempt.userId,
    action: status === "TIMED_OUT" ? "EXAM_AUTO_SUBMIT" : "SUBMIT_EXAM",
    entityType: "ExamAttempt",
    entityId: attemptId,
    after: { score, correctCount, totalQuestions, passed, status, tabSwitchCount: attempt.tabSwitchCount },
    ipAddress: options.ipAddress ?? null,
  });

  return updated;
}
