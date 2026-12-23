import { requirePageAuth } from "@/lib/auth";
import { DashboardClient } from "@/components/dashboard/dashboard-client";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await requirePageAuth();
  const params = await searchParams;
  return <DashboardClient user={user} forbidden={params.error === "forbidden"} />;
}
