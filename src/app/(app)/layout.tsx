import { requirePageAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { AppShell } from "@/components/layout/app-shell";

export const dynamic = "force-dynamic";

export default async function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageAuth();

  const [company, openWarningsCount] = await Promise.all([
    prisma.companySetting.findUnique({
      where: { id: "default" },
      select: { name: true, department: true },
    }),
    prisma.dataWarning.count({
      where: { status: "NEEDS_ADMIN_REVIEW", resolvedAt: null },
    }),
  ]);

  const headerTitle = company ? company.department : "Xưởng Dịch vụ";

  return (
    <AppShell user={user} companyName={headerTitle} openWarningsCount={openWarningsCount}>
      {children}
    </AppShell>
  );
}
