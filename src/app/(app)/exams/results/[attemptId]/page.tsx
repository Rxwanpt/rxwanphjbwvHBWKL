import { requirePageAuth } from "@/lib/auth";
import { getCompanySetting } from "@/lib/settings";
import { ExamResultClient } from "@/components/exams/exam-result-client";

export const dynamic = "force-dynamic";

export default async function ExamResultPage({ params }: { params: Promise<{ attemptId: string }> }) {
  await requirePageAuth();
  const [{ attemptId }, { company }] = await Promise.all([params, getCompanySetting()]);
  return <ExamResultClient attemptId={attemptId} company={company} />;
}
