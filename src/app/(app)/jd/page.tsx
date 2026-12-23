import { NON_SYSTEM_USER_WHERE, requirePageAuth } from "@/lib/auth";
import { getCompanySetting } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import { JdClient } from "@/components/jd/jd-client";

export const dynamic = "force-dynamic";

export default async function JdPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const user = await requirePageAuth();
  const [{ company }, params, employees] = await Promise.all([
    getCompanySetting(),
    searchParams,
    prisma.user.findMany({
      where: { ...NON_SYSTEM_USER_WHERE, deletedAt: null, status: "ACTIVE" },
      select: { id: true, fullName: true, positionCode: true, position: { select: { title: true } } },
      orderBy: { fullName: "asc" },
    }),
  ]);
  return <JdClient user={user} company={company} initialCode={params.code} employees={employees} />;
}
