import { NON_SYSTEM_USER_WHERE, requirePageAuth } from "@/lib/auth";
import { canAccessExams, canManageExams } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { ExamsClient } from "@/components/exams/exams-client";

export const dynamic = "force-dynamic";

export default async function ExamsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const user = await requirePageAuth({ check: canAccessExams });
  const params = await searchParams;
  const technicians = canManageExams(user.role)
    ? await prisma.user.findMany({
        where: {
          ...NON_SYSTEM_USER_WHERE,
          deletedAt: null,
          status: "ACTIVE",
          OR: [{ role: "TECHNICIAN" }, { positionCode: "KTV" }, { block: "KY_THUAT" }],
        },
        select: { id: true, employeeCode: true, fullName: true, currentLevel: true },
        orderBy: [{ currentLevel: "asc" }, { fullName: "asc" }],
      })
    : [];
  return <ExamsClient user={user} technicians={technicians} initialTab={params.tab || "sessions"} />;
}
