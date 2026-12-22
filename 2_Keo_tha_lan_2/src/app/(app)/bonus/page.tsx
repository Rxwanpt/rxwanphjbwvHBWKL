import { requirePageAuth } from "@/lib/auth";
import { canAccessBonus } from "@/lib/rbac";
import { getCompanySetting } from "@/lib/settings";
import { BonusClient } from "@/components/bonus/bonus-client";

export const dynamic = "force-dynamic";

export default async function BonusPage() {
  const [user, { company }] = await Promise.all([
    requirePageAuth({ check: canAccessBonus }),
    getCompanySetting(),
  ]);
  return <BonusClient user={user} company={company} />;
}
