import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createSession, handleApiError, verifyPassword, ApiError } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/utils";

const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Vui lòng nhập SĐT hoặc Email."),
  password: z.string().min(1, "Vui lòng nhập mật khẩu."),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { identifier, password } = loginSchema.parse(body);
    const ipAddress = getClientIp(request.headers);
    const userAgent = request.headers.get("user-agent");

    const normalized = identifier.trim();
    const ipKey = ipAddress || "local";
    checkRateLimit(`login:ip:${ipKey}`, 40, 5 * 60 * 1000);
    checkRateLimit(
      `login:acct:${ipKey}:${normalized.toLowerCase()}`,
      15,
      5 * 60 * 1000,
      Date.now(),
      "Bạn đã thử đăng nhập quá nhiều lần. Vui lòng đợi 5 phút rồi thử lại."
    );
    const normalizedPhone = normalized.replace(/\s+/g, "");
    const normalizedLower = normalized.toLowerCase();
    const candidates = await prisma.user.findMany({
      where: {
        deletedAt: null,
        OR: [
          { employeeCode: normalized },
          { employeeCode: normalized.toUpperCase() },
          { phone: normalizedPhone },
          { email: normalizedLower },
          { email: normalized },
        ],
      },
      include: {
        position: { select: { title: true, block: true } },
      },
    });
    const user =
      candidates.find(
        (u) =>
          u.employeeCode.toLowerCase() === normalizedLower ||
          (u.phone && u.phone.replace(/\s+/g, "") === normalizedPhone) ||
          (u.email && u.email.toLowerCase() === normalizedLower)
      ) ?? null;

    if (!user) {
      await writeAuditLog(prisma, {
        actorId: null,
        action: "LOGIN_FAILED",
        entityType: "User",
        entityId: normalized,
        reason: "Không tìm thấy tài khoản",
        ipAddress,
      });
      throw new ApiError("Thông tin đăng nhập hoặc mật khẩu không chính xác.", 401);
    }

    if (user.status !== "ACTIVE") {
      await writeAuditLog(prisma, {
        actorId: user.id,
        action: "LOGIN_FAILED",
        entityType: "User",
        entityId: user.id,
        reason: "Tài khoản đang bị tạm khóa (INACTIVE)",
        ipAddress,
      });
      throw new ApiError("Tài khoản đã bị tạm khóa. Vui lòng liên hệ Phòng TCHC / Admin.", 403);
    }

    const ok = await verifyPassword(password, user.passwordHash);
    if (!ok) {
      await writeAuditLog(prisma, {
        actorId: user.id,
        action: "LOGIN_FAILED",
        entityType: "User",
        entityId: user.id,
        reason: "Sai mật khẩu",
        ipAddress,
      });
      throw new ApiError("Thông tin đăng nhập hoặc mật khẩu không chính xác.", 401);
    }

    const session = await createSession(user.id, user.mustChangePassword, {
      userAgent,
      ipAddress,
    });

    await writeAuditLog(prisma, {
      actorId: user.id,
      action: "LOGIN",
      entityType: "Session",
      entityId: session.sessionId,
      ipAddress,
    });

    return NextResponse.json({
      user: {
        id: user.id,
        employeeCode: user.employeeCode,
        fullName: user.fullName,
        role: user.role,
        positionCode: user.positionCode,
        positionTitle: user.position?.title ?? null,
        currentLevel: user.currentLevel,
        mustChangePassword: user.mustChangePassword,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
