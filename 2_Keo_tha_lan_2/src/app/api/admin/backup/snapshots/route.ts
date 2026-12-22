import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";
import { canViewGovernance } from "@/lib/rbac";
import { AUTO_SNAPSHOT_MAX_COUNT, AUTO_SNAPSHOT_RETENTION_DAYS } from "@/lib/backup";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAuth({ check: canViewGovernance });
    const rows = await prisma.backupSnapshot.findMany({
      orderBy: { createdAt: "desc" },
      take: AUTO_SNAPSHOT_MAX_COUNT,
      select: {
        id: true,
        filename: true,
        schemaVersion: true,
        checksumSha256: true,
        recordCountsJson: true,
        type: true,
        note: true,
        createdAt: true,
      },
    });

    const ids = rows.map((r) => r.id);
    const withPayload =
      ids.length > 0
        ? await prisma.backupSnapshot.findMany({
            where: { id: { in: ids }, payloadJson: { not: Prisma.JsonNull } },
            select: { id: true },
          })
        : [];
    const payloadSet = new Set(withPayload.map((r) => r.id));

    const snapshots = rows.map((r) => ({
      ...r,
      hasPayload: payloadSet.has(r.id),
    }));

    return NextResponse.json({
      snapshots,
      lastSavedAt: snapshots[0]?.createdAt ?? null,
      retentionDays: AUTO_SNAPSHOT_RETENTION_DAYS,
      maxAutoSnapshots: AUTO_SNAPSHOT_MAX_COUNT,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
