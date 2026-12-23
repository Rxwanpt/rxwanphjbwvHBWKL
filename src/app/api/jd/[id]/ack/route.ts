import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, NON_SYSTEM_USER_WHERE, SYSTEM_ACTOR_CODE, handleApiError, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

const ackSchema = z.object({
  userId: z.string().trim().optional(),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth();
    const { id } = await context.params;
    const { userId: requestedUserId } = ackSchema.parse(await request.json().catch(() => ({})));

    const targetUserId = requestedUserId || (user.employeeCode !== SYSTEM_ACTOR_CODE ? user.id : "");
    if (!targetUserId) {
      throw new ApiError("Vui lòng chọn nhân sự xác nhận đã đọc JD.", 400);
    }

    const targetUser = await prisma.user.findFirst({
      where: { id: targetUserId, deletedAt: null, status: "ACTIVE", ...NON_SYSTEM_USER_WHERE },
      select: { id: true, fullName: true },
    });
    if (!targetUser) throw new ApiError("Không tìm thấy nhân sự hợp lệ.", 404);

    const jd = await prisma.jobDescription.findFirst({ where: { id, deletedAt: null } });
    if (!jd) throw new ApiError("Không tìm thấy mô tả công việc.", 404);

    const ack = await prisma.jobDescriptionAck.upsert({
      where: {
        jobDescriptionId_version_userId: {
          jobDescriptionId: jd.id,
          version: jd.version,
          userId: targetUser.id,
        },
      },
      update: {},
      create: {
        jobDescriptionId: jd.id,
        version: jd.version,
        userId: targetUser.id,
      },
    });

    await writeAuditLog(prisma, {
      actorId: user.id,
      action: "JD_ACK",
      entityType: "JobDescription",
      entityId: jd.id,
      after: { code: jd.code, version: jd.version, userName: targetUser.fullName, acknowledgedAt: ack.acknowledgedAt },
      ipAddress: getClientIp(request.headers),
    });

    return NextResponse.json({ acknowledgedAt: ack.acknowledgedAt, userName: targetUser.fullName });
  } catch (err) {
    return handleApiError(err);
  }
}
