import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  ApiError,
  generateRandomPassword,
  handleApiError,
  hashPassword,
  requireAuth,
  revokeAllUserSessions,
} from "@/lib/auth";
import { canManageEmployees } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

const schema = z.object({
  newPassword: z.string().min(8).max(128).optional().or(z.literal("")),
  reason: z.string().trim().max(500).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user: actor } = await requireAuth({ check: canManageEmployees });
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const parsed = schema.parse(body);

    const target = await prisma.user.findFirst({ where: { id, deletedAt: null } });
    if (!target) throw new ApiError("Không tìm thấy nhân sự.", 404);

    if (actor.role !== "ADMIN" && actor.role !== "DIRECTOR" && (target.role === "ADMIN" || target.role === "DIRECTOR")) {
      throw new ApiError("Chỉ Ban Giám đốc / Quản trị mới được đặt lại mật khẩu tài khoản cấp quản trị.", 403);
    }

    const tempPassword = parsed.newPassword && parsed.newPassword.length >= 8 ? parsed.newPassword : generateRandomPassword(10);
    const passwordHash = await hashPassword(tempPassword);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { passwordHash, mustChangePassword: true },
      });
      await writeAuditLog(tx, {
        actorId: actor.id,
        action: "RESET_PASSWORD",
        entityType: "User",
        entityId: id,
        after: { employeeCode: target.employeeCode, mustChangePassword: true },
        reason: parsed.reason || "Reset mật khẩu bởi quản trị/nhân sự",
        ipAddress: getClientIp(request.headers),
      });
    });

    await revokeAllUserSessions(id);
    return NextResponse.json({
      temporaryPassword: tempPassword,
      fullName: target.fullName,
      phone: target.phone,
      email: target.email,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
