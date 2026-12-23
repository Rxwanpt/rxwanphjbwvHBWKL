import { requirePageAuth } from "@/lib/auth";
import { getCompanySetting } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import { RoundDetailClient } from "@/components/skills/round-detail-client";

export const dynamic = "force-dynamic";

export default async function RoundDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageAuth();
  const [{ id }, settings, criteria] = await Promise.all([
    params,
    getCompanySetting(),
    prisma.practicalRubricCriterion.findMany({ orderBy: { order: "asc" } }),
  ]);
  return (
    <RoundDetailClient
      roundId={id}
      user={user}
      company={settings.company}
      criteria={criteria}
      rubricMeta={settings.practicalRubric}
    />
  );
}
