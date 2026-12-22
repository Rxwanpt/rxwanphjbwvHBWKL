import { requirePageAuth } from "@/lib/auth";
import { canRestoreBackup, canViewGovernance } from "@/lib/rbac";
import { getCompanySetting } from "@/lib/settings";
import { SettingsClient } from "@/components/settings/settings-client";
import { PeriodsPanel } from "@/components/settings/periods-panel";
import { TrashPanel } from "@/components/settings/trash-panel";
import { BackupPanel } from "@/components/settings/backup-panel";

export const dynamic = "force-dynamic";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const user = await requirePageAuth({ check: canViewGovernance });
  const [settings, params] = await Promise.all([getCompanySetting(), searchParams]);
  const initialTab = params.tab && params.tab !== "audit" ? params.tab : "company";
  return (
    <SettingsClient
      user={user}
      initialSettings={settings}
      initialTab={initialTab}
      periodsSlot={<PeriodsPanel />}
      trashSlot={canRestoreBackup(user.role) ? <TrashPanel /> : undefined}
      backupSlot={<BackupPanel canRestore={canRestoreBackup(user.role)} />}
    />
  );
}
