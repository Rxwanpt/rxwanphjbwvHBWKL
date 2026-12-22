import crypto from "crypto";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import type { RbacRole, EmployeeStatus } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { prisma } from "./prisma";
import { PeriodLockedError } from "./audit";

export const SESSION_COOKIE_NAME = "dn_session";
export const MUST_CHANGE_PW_COOKIE = "dn_mcp";
export const SYSTEM_ACTOR_CODE = "__SYSTEM__";
export const NON_SYSTEM_USER_WHERE = { employeeCode: { not: SYSTEM_ACTOR_CODE } } as const;

export interface SessionUser {
  id: string;
  employeeCode: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  role: RbacRole;
  positionCode: string | null;
  positionTitle: string | null;
  block: string | null;
  currentLevel: number | null;
  status: EmployeeStatus;
  mustChangePassword: boolean;
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function getSessionTtlMs(): number {
  const hours = Number(process.env.SESSION_TTL_HOURS ?? "24");
  const valid = Number.isFinite(hours) && hours >= 1 && hours <= 720 ? hours : 24;
  return valid * 60 * 60 * 1000;
}

export function shouldUseSecureCookie(): boolean {
  if (process.env.COOKIE_SECURE === "true") return true;
  if (process.env.COOKIE_SECURE === "false") return false;
  return process.env.NODE_ENV === "production";
}

export async function createSession(
  userId: string,
  mustChangePassword: boolean,
  meta?: { userAgent?: string | null; ipAddress?: string | null }
): Promise<{ token: string; sessionId: string; expiresAt: Date }> {
  const token = generateSessionToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + getSessionTtlMs());

  const session = await prisma.session.create({
    data: {
      tokenHash,
      userId,
      expiresAt,
      userAgent: meta?.userAgent?.slice(0, 255) ?? null,
      ipAddress: meta?.ipAddress?.slice(0, 64) ?? null,
    },
  });

  await setSessionCookie(token, expiresAt, mustChangePassword);
  return { token, sessionId: session.id, expiresAt };
}

export async function setSessionCookie(token: string, expiresAt: Date, mustChangePassword: boolean) {
  const cookieStore = await cookies();
  const secure = shouldUseSecureCookie();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    expires: expiresAt,
  });
  if (mustChangePassword) {
    cookieStore.set(MUST_CHANGE_PW_COOKIE, "1", {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/",
      expires: expiresAt,
    });
  } else {
    cookieStore.set(MUST_CHANGE_PW_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/",
      maxAge: 0,
    });
  }
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  const secure = shouldUseSecureCookie();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 0,
  });
  cookieStore.set(MUST_CHANGE_PW_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 0,
  });
}

export async function ensureSystemActor(): Promise<SessionUser> {
  const include = { position: { select: { title: true, block: true } } } as const;
  let sys = await prisma.user.findUnique({
    where: { employeeCode: SYSTEM_ACTOR_CODE },
    include,
  });

  if (!sys) {
    // Migrate legacy default ADMIN01 row in-place so existing audit logs remain intact
    const legacyAdmin = await prisma.user.findUnique({
      where: { employeeCode: "ADMIN01" },
      select: { id: true },
    });
    if (legacyAdmin) {
      sys = await prisma.user.update({
        where: { id: legacyAdmin.id },
        data: {
          employeeCode: SYSTEM_ACTOR_CODE,
          fullName: "Xưởng Dịch vụ Đông Nam",
          phone: null,
          email: null,
          role: "DIRECTOR",
          positionCode: null,
          block: "QUAN_LY",
          status: "ACTIVE",
          deletedAt: null,
          archivedAt: null,
          mustChangePassword: false,
        },
        include,
      });
    } else {
      try {
        const passwordHash = await hashPassword(generateRandomPassword(24));
        sys = await prisma.user.create({
          data: {
            employeeCode: SYSTEM_ACTOR_CODE,
            fullName: "Xưởng Dịch vụ Đông Nam",
            role: "DIRECTOR",
            positionCode: null,
            block: "QUAN_LY",
            status: "ACTIVE",
            mustChangePassword: false,
            passwordHash,
          },
          include,
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          sys = await prisma.user.findUniqueOrThrow({
            where: { employeeCode: SYSTEM_ACTOR_CODE },
            include,
          });
        } else {
          throw err;
        }
      }
    }
  } else if (
    sys.deletedAt !== null ||
    sys.status !== "ACTIVE" ||
    sys.role !== "DIRECTOR" ||
    sys.mustChangePassword
  ) {
    sys = await prisma.user.update({
      where: { id: sys.id },
      data: {
        status: "ACTIVE",
        deletedAt: null,
        archivedAt: null,
        role: "DIRECTOR",
        mustChangePassword: false,
      },
      include,
    });
  }

  return {
    id: sys.id,
    employeeCode: sys.employeeCode,
    fullName: sys.fullName,
    phone: sys.phone,
    email: sys.email,
    role: sys.role,
    positionCode: sys.positionCode,
    positionTitle: sys.position?.title ?? null,
    block: sys.block ?? sys.position?.block ?? null,
    currentLevel: sys.currentLevel,
    status: sys.status,
    mustChangePassword: false,
  };
}

export async function getCurrentSession(): Promise<{ sessionId: string; user: SessionUser } | null> {
  const user = await ensureSystemActor();
  return { sessionId: "direct-access", user };
}

export async function revokeCurrentSession(): Promise<{ sessionId: string; userId: string } | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) {
    await clearSessionCookie();
    return null;
  }
  const tokenHash = hashToken(rawToken);
  const existing = await prisma.session.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true },
  });
  if (existing) {
    await prisma.session.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });
  }
  await clearSessionCookie();
  return existing ? { sessionId: existing.id, userId: existing.userId } : null;
}

export async function revokeAllUserSessions(userId: string, exceptSessionId?: string) {
  await prisma.session.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
    },
    data: { revokedAt: new Date() },
  });
}

export interface RequireAuthOptions {
  roles?: RbacRole[];
  check?: (role: RbacRole) => boolean;
  allowMustChangePassword?: boolean;
}

export async function requireAuth(options: RequireAuthOptions = {}): Promise<{
  sessionId: string;
  user: SessionUser;
}> {
  const session = await getCurrentSession();
  if (!session) {
    throw new AuthError("Vui lòng đăng nhập để tiếp tục.", 401);
  }
  if (session.user.mustChangePassword && !options.allowMustChangePassword) {
    throw new AuthError("Bạn phải đổi mật khẩu lần đầu trước khi sử dụng hệ thống.", 403);
  }
  if (options.roles && !options.roles.includes(session.user.role)) {
    throw new AuthError("Bạn không có quyền thực hiện thao tác này.", 403);
  }
  if (options.check && !options.check(session.user.role)) {
    throw new AuthError("Bạn không có quyền thực hiện thao tác này.", 403);
  }
  return session;
}

export async function requirePageAuth(options: RequireAuthOptions = {}): Promise<SessionUser> {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/api/auth/clear-session");
  }
  if (session.user.mustChangePassword && !options.allowMustChangePassword) {
    redirect("/change-password");
  }
  if (options.roles && !options.roles.includes(session.user.role)) {
    redirect("/dashboard?error=forbidden");
  }
  if (options.check && !options.check(session.user.role)) {
    redirect("/dashboard?error=forbidden");
  }
  return session.user;
}

export function handleApiError(err: unknown) {
  if (err instanceof AuthError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof PeriodLockedError) {
    return NextResponse.json({ error: err.message, code: "PERIOD_LOCKED" }, { status: 423 });
  }
  if (err instanceof ApiError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
  }
  if (err instanceof ZodError) {
    const first = err.errors[0];
    return NextResponse.json(
      {
        error: first?.message ?? "Dữ liệu đầu vào không hợp lệ.",
        details: err.errors.map((e) => ({ path: e.path.join("."), message: e.message })),
      },
      { status: 400 }
    );
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(", ") : "trường duy nhất";
      return NextResponse.json(
        { error: `Dữ liệu bị trùng lặp (${target}). Vui lòng kiểm tra lại hoặc khôi phục từ Thùng rác.` },
        { status: 409 }
      );
    }
    if (err.code === "P2025") {
      return NextResponse.json({ error: "Không tìm thấy bản ghi yêu cầu." }, { status: 404 });
    }
    if (err.code === "P2003") {
      return NextResponse.json({ error: "Dữ liệu tham chiếu không tồn tại hoặc đang được liên kết." }, { status: 400 });
    }
  }
  console.error("[API ERROR]", err);
  return NextResponse.json({ error: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại." }, { status: 500 });
}

export function generateRandomPassword(length = 12): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "@#$%&*!";
  const all = upper + lower + digits + symbols;
  const pick = (s: string) => s[crypto.randomInt(0, s.length)]!;
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }
  return chars.join("");
}
