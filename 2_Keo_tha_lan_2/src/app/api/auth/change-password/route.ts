import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  ApiError,
  createSession,
  handleApiError,
  hashPassword,
  requireAuth,
  revokeAllUserSessions,
  verifyPassword,
} from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/utils";

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Vui lòng nhập mật khẩu hiện tại."),
    newPassword: z.string().min(8, "Mật khẩu mới phải có ít nhất 8 ký tự.").max(128),
    confirmPassword: z.string().min(1, "Vui lòng xác nhận mật khẩu mới."),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "Mật khẩu xác nhận không khớp.",
    path: ["confirmPassword"],
  })
  .refine((d) => d.newPassword !== d.currentPassword, {
    message: "Mật khẩu mới không được trùng mật khẩu hiện tại.",
    path: ["newPassword"],
  });

export async function POST(request: Request) {
  try {
    const { user } = await requireAuth({ allowMustChangePassword: true });
    const ipAddress = getClientIp(request.headers) || "local";
    checkRateLimit(`chpw:${ipAddress}:${user.id}`, 10, 5 * 60 * 1000);
    const body = await request.json();
    const { currentPassword, newPassword } = changePasswordSchema.parse(body);

    const dbUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, passwordHash: true, mustChangePassword: true },
    });
    if (!dbUser) {
      throw new ApiError("Không tìm thấy tài khoản.", 404);
    }

    const valid = await verifyPassword(currentPassword, dbUser.passwordHash);
    if (!valid) {
      throw new ApiError("Mật khẩu hiện tại không đúng.", 400);
    }

    const newHash = await hashPassword(newPassword);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash: newHash, mustChangePassword: false },
      });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "CHANGE_PASSWORD",
        entityType: "User",
        entityId: user.id,
        before: { mustChangePassword: dbUser.mustChangePassword },
        after: { mustChangePassword: false },
        ipAddress: getClientIp(request.headers),
      });
    });

    // Revoke all old sessions & issue fresh session cookie without mustChangePassword flag
    await revokeAllUserSessions(user.id);
    await createSession(user.id, false, {
      userAgent: request.headers.get("user-agent"),
      ipAddress: getClientIp(request.headers),
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
