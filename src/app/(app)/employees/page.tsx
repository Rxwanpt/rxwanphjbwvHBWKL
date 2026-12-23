import { requirePageAuth } from "@/lib/auth";
import { canViewAllEmployees } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { EmployeesClient } from "@/components/employees/employees-client";

export const dynamic = "force-dynamic";

export default async function EmployeesPage() {
  const user = await requirePageAuth({ check: canViewAllEmployees });
  const positions = await prisma.position.findMany({ orderBy: { sortOrder: "asc" } });
  return <EmployeesClient actor={user} positions={positions} />;
}
