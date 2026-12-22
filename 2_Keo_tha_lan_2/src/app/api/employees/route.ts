import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import type { RbacRole, EmployeeStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  ApiError,
  NON_SYSTEM_USER_WHERE,
  generateRandomPassword,
  handleApiError,
  hashPassword,
  requireAuth,
} from "@/lib/auth";
import { canManageEmployees, canViewAllEmployees, isDirectorOrAdmin } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

export const dynamic = "force-dynamic";

function generateInternalCode(): string {
  return `NV-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

const createEmployeeSchema = z.object({
  employeeCode: z
    .string()
    .trim()
    .max(32)
    .regex(/^[A-Za-z0-9_-]*$/, "Mã nội bộ chỉ gồm chữ, số, dấu gạch ngang hoặc gạch dưới")
    .optional()
    .nullable(),
  fullName: z.string().trim().min(2, "Họ tên tối thiểu 2 ký tự").max(120),
  phone: z.string().trim().max(24).optional().nullable(),
  email: z.string().trim().email("Email không hợp lệ").optional().nullable().or(z.literal("")),
  positionCode: z.string().trim().optional().nullable(),
  role: z.enum(["ADMIN", "DIRECTOR", "HR_ACCOUNTING", "FOREMAN", "STAFF", "TECHNICIAN"]).optional(),
  block: z.string().trim().optional().nullable(),
  currentLevel: z.number().int().min(1).max(5).optional().nullable(),
  lastPromotedAt: z.string().optional().nullable(),
  joinedAt: z.string().optional().nullable(),
  status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE"),
  password: z.string().min(8, "Mật khẩu tối thiểu 8 ký tự").max(128).optional().or(z.literal("")),
  note: z.string().max(1000).optional().nullable(),
});

export async function GET(request: Request) {
  try {
    await requireAuth({ check: canViewAllEmployees });
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim() ?? "";
    const positionCode = searchParams.get("positionCode") ?? "";
    const block = searchParams.get("block") ?? "";
    const role = searchParams.get("role") ?? "";
    const status = searchParams.get("status") ?? "";

    const rawEmployees = await prisma.user.findMany({
      where: {
        ...NON_SYSTEM_USER_WHERE,
        deletedAt: null,
        ...(positionCode ? { positionCode } : {}),
        ...(block ? { block } : {}),
        ...(role ? { role: role as RbacRole } : {}),
        ...(status ? { status: status as EmployeeStatus } : {}),
      },
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        phone: true,
        email: true,
        role: true,
        positionCode: true,
        position: { select: { title: true, block: true, kpiTemplateCode: true } },
        block: true,
        currentLevel: true,
        lastPromotedAt: true,
        joinedAt: true,
        status: true,
        mustChangePassword: true,
        note: true,
        createdAt: true,
      },
      orderBy: [{ status: "asc" }, { fullName: "asc" }],
    });

    const needle = q.toLocaleLowerCase("vi");
    const employees = needle
      ? rawEmployees.filter((emp) =>
          `${emp.employeeCode} ${emp.fullName} ${emp.phone ?? ""} ${emp.email ?? ""}`.toLocaleLowerCase("vi").includes(needle)
        )
      : rawEmployees;

    return NextResponse.json({ employees });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const { user: actor } = await requireAuth({ check: canManageEmployees });
    const body = await request.json();
    const parsed = createEmployeeSchema.parse(body);

    const rawCode = (parsed.employeeCode ?? "").trim().toUpperCase();
    let employeeCode = rawCode || generateInternalCode();
    const phone = parsed.phone ? parsed.phone.replace(/\s+/g, "") || null : null;
    const email = parsed.email ? parsed.email.toLowerCase() || null : null;

    let position = null;
    if (parsed.positionCode) {
      position = await prisma.position.findUnique({ where: { code: parsed.positionCode } });
      if (!position) throw new ApiError("Chức danh không tồn tại.", 400);
    }

    const assignedRole: RbacRole = parsed.role ?? position?.defaultRbacRole ?? "STAFF";
    if (!isDirectorOrAdmin(actor.role) && isDirectorOrAdmin(assignedRole)) {
      throw new ApiError("Chỉ Ban Giám đốc / Quản trị mới được cấp quyền toàn quyền.", 403);
    }

    // Ensure unique internal code
    if (rawCode) {
      const existingByCode = await prisma.user.findUnique({
        where: { employeeCode },
        select: { id: true, deletedAt: true },
      });
      if (existingByCode) {
        throw new ApiError(
          existingByCode.deletedAt
            ? "Tài khoản này đang nằm trong Thùng rác. Vui lòng khôi phục thay vì tạo trùng."
            : "Mã định danh đã tồn tại.",
          409
        );
      }
    } else {
      for (let attempt = 0; attempt < 5; attempt++) {
        const clash = await prisma.user.findUnique({ where: { employeeCode }, select: { id: true } });
        if (!clash) break;
        employeeCode = generateInternalCode();
      }
    }

    const plainPassword = parsed.password && parsed.password.length >= 8 ? parsed.password : generateRandomPassword(10);
    const passwordHash = await hashPassword(plainPassword);

    const created = await prisma.$transaction(async (tx) => {
      const emp = await tx.user.create({
        data: {
          employeeCode,
          fullName: parsed.fullName,
          phone,
          email,
          passwordHash,
          role: assignedRole,
          positionCode: position?.code ?? null,
          block: parsed.block || position?.block || null,
          currentLevel: parsed.currentLevel ?? (assignedRole === "TECHNICIAN" ? 1 : null),
          lastPromotedAt: parsed.lastPromotedAt ? new Date(parsed.lastPromotedAt) : null,
          joinedAt: parsed.joinedAt ? new Date(parsed.joinedAt) : null,
          status: parsed.status,
          mustChangePassword: false,
          note: parsed.note ?? null,
        },
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          phone: true,
          email: true,
          role: true,
          positionCode: true,
          position: { select: { title: true, block: true } },
          block: true,
          currentLevel: true,
          lastPromotedAt: true,
          joinedAt: true,
          status: true,
          mustChangePassword: true,
        },
      });
      await writeAuditLog(tx, {
        actorId: actor.id,
        action: "CREATE",
        entityType: "User",
        entityId: emp.id,
        after: emp,
        ipAddress: getClientIp(request.headers),
      });
      return emp;
    });

    return NextResponse.json({ employee: created, temporaryPassword: plainPassword }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
