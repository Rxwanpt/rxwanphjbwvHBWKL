import { redirect } from "next/navigation";
import { requirePageAuth } from "@/lib/auth";
import { canViewAllEmployees } from "@/lib/rbac";
import { Employee360Client } from "@/components/employees/employee-360-client";

export const dynamic = "force-dynamic";

export default async function EmployeeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePageAuth();
  const { id } = await params;
  const canList = canViewAllEmployees(user.role);
  if (user.id !== id && !canList) {
    redirect(`/employees/${user.id}`);
  }
  return (
    <Employee360Client
      employeeId={id}
      canBackToList={canList}
      currentUser={{ id: user.id, role: user.role }}
    />
  );
}
