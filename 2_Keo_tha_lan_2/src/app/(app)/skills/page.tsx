import { NON_SYSTEM_USER_WHERE, requirePageAuth } from "@/lib/auth";
import { canEvaluateSkills } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { SkillsClient } from "@/components/skills/skills-client";

export const dynamic = "force-dynamic";

export default async function SkillsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requirePageAuth();
  const params = await searchParams;
  const canList = canEvaluateSkills(user.role) || user.role === "HR_ACCOUNTING";
  const technicians = canList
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
  return <SkillsClient user={user} technicians={technicians} initialTab={params.tab || "matrix"} />;
}
