import { NON_SYSTEM_USER_WHERE, requirePageAuth } from "@/lib/auth";
import { canManageExams, canViewExamsManagement } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { ExamSessionDetailClient } from "@/components/exams/exam-session-detail-client";

export const dynamic = "force-dynamic";

export default async function ExamSessionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageAuth({ check: canViewExamsManagement });
  const { id } = await params;
  const allUsers = await prisma.user.findMany({
    where: { ...NON_SYSTEM_USER_WHERE, deletedAt: null, status: "ACTIVE" },
    select: { id: true, employeeCode: true, fullName: true, currentLevel: true },
    orderBy: { fullName: "asc" },
  });
  return (
    <ExamSessionDetailClient
      sessionId={id}
      canEdit={canManageExams(user.role)}
      isAdmin={user.role === "ADMIN" || user.role === "DIRECTOR"}
      allUsers={allUsers}
    />
  );
}
