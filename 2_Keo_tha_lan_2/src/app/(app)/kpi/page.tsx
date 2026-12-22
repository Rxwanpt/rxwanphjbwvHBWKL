import { NON_SYSTEM_USER_WHERE, requirePageAuth } from "@/lib/auth";
import { canViewAllKpi } from "@/lib/rbac";
import { getCompanySetting } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import { KpiClient } from "@/components/kpi/kpi-client";

export const dynamic = "force-dynamic";

export default async function KpiPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; month?: string; sheetId?: string }>;
}) {
  const user = await requirePageAuth();
  const [params, { company }, rawEmployees] = await Promise.all([
    searchParams,
    getCompanySetting(),
    canViewAllKpi(user.role)
      ? prisma.user.findMany({
          where: { ...NON_SYSTEM_USER_WHERE, deletedAt: null, status: "ACTIVE" },
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            positionCode: true,
            position: { select: { kpiTemplateCode: true } },
          },
          orderBy: { fullName: "asc" },
        })
      : Promise.resolve([]),
  ]);

  const employees = rawEmployees.map((e) => ({
    id: e.id,
    employeeCode: e.employeeCode,
    fullName: e.fullName,
    positionCode: e.positionCode,
    kpiTemplateCode: e.position?.kpiTemplateCode ?? null,
  }));

  return (
    <KpiClient
      user={user}
      company={company}
      employees={employees}
      initialYear={params.year ? Number(params.year) : undefined}
      initialMonth={params.month ? Number(params.month) : undefined}
      initialSheetId={params.sheetId}
    />
  );
}
