import { requirePageAuth } from "@/lib/auth";
import { ExamTakeClient } from "@/components/exams/exam-take-client";

export const dynamic = "force-dynamic";

export default async function ExamTakePage({ params }: { params: Promise<{ attemptId: string }> }) {
  await requirePageAuth();
  const { attemptId } = await params;
  return <ExamTakeClient attemptId={attemptId} />;
}
