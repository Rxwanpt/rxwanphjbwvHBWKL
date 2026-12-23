import { NextResponse } from "next/server";
import { handleApiError, revokeCurrentSession } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { getClientIp } from "@/lib/utils";

export async function POST(request: Request) {
  try {
    const revoked = await revokeCurrentSession();
    if (revoked) {
      await writeAuditLog(prisma, {
        actorId: revoked.userId,
        action: "LOGOUT",
        entityType: "Session",
        entityId: revoked.sessionId,
        ipAddress: getClientIp(request.headers),
      });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
