import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handleApiError, requireAuth } from "@/lib/auth";
import { canViewGovernance } from "@/lib/rbac";
import { createFullBackup, writeLocalDiskBackup } from "@/lib/backup";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireAuth({ check: canViewGovernance });
    const payload = await createFullBackup();
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const filename = `dongnam-backup-${stamp}.json`;

    await prisma.backupSnapshot.create({
      data: {
        filename,
        schemaVersion: payload.schemaVersion,
        checksumSha256: payload.checksumSha256,
        recordCountsJson: payload.recordCounts,
        type: "MANUAL_EXPORT",
        payloadJson: payload as unknown as Prisma.InputJsonValue,
        note: "Sao lưu thủ công (tải về máy)",
        createdById: user.id,
      },
    });
    await writeLocalDiskBackup(payload);

    await writeAuditLog(prisma, {
      actorId: user.id,
      action: "BACKUP_EXPORT",
      entityType: "System",
      entityId: filename,
      after: { checksumSha256: payload.checksumSha256, recordCounts: payload.recordCounts },
      ipAddress: getClientIp(request.headers),
    });

    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
