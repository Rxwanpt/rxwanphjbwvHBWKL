import { NON_SYSTEM_USER_WHERE, requirePageAuth } from "@/lib/auth";
import { getCompanySetting } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import { LaborClient } from "@/components/labor/labor-client";

export const dynamic = "force-dynamic";

export default async function LaborPage() {
  const [user, { company }, employees] = await Promise.all([
    requirePageAuth(),
    getCompanySetting(),
    prisma.user.findMany({
      where: { ...NON_SYSTEM_USER_WHERE, deletedAt: null, status: "ACTIVE" },
      select: { id: true, fullName: true, position: { select: { title: true } } },
      orderBy: { fullName: "asc" },
    }),
  ]);
  return <LaborClient user={user} company={company} employees={employees} />;
}
