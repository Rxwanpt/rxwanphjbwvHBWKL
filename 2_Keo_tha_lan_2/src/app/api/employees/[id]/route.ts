import { NextResponse } from "next/server";
import { z } from "zod";
import type { RbacRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, NON_SYSTEM_USER_WHERE, handleApiError, requireAuth, revokeAllUserSessions } from "@/lib/auth";
import { canManageEmployees, canViewAllEmployees, getEmployeeEditScope, isDirectorOrAdmin } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

export const dynamic = "force-dynamic";

const updateEmployeeSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(24).optional().nullable(),
  email: z.string().trim().email("Email không hợp lệ").optional().nullable().or(z.literal("")),
  positionCode: z.string().trim().optional().nullable(),
  role: z.enum(["ADMIN", "DIRECTOR", "HR_ACCOUNTING", "FOREMAN", "STAFF", "TECHNICIAN"]).optional(),
  block: z.string().trim().optional().nullable(),
  currentLevel: z.number().int().min(1).max(5).optional().nullable(),
  lastPromotedAt: z.string().optional().nullable(),
  joinedAt: z.string().optional().nullable(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  note: z.string().max(1000).optional().nullable(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user: actor } = await requireAuth();
    const { id } = await context.params;

    if (actor.id !== id && !canViewAllEmployees(actor.role)) {
      throw new ApiError("Bạn chỉ được xem hồ sơ của chính mình.", 403);
    }

    const employee = await prisma.user.findFirst({
      where: { id, deletedAt: null, ...NON_SYSTEM_USER_WHERE },
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        phone: true,
        email: true,
        role: true,
        positionCode: true,
        position: { select: { code: true, title: true, block: true, kpiTemplateCode: true } },
        block: true,
        currentLevel: true,
        lastPromotedAt: true,
        joinedAt: true,
        status: true,
        mustChangePassword: true,
        note: true,
        createdAt: true,
      },
    });
    if (!employee) throw new ApiError("Không tìm thấy nhân sự.", 404);

    const [
      kpiSheets,
      examAttempts,
      laborEvaluations,
      promotions,
      latestPractical,
      skills,
      skillProgress,
      jd,
    ] = await Promise.all([
      prisma.kpiSheet.findMany({
        where: { userId: id, deletedAt: null },
        orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
        take: 12,
        select: {
          id: true,
          periodYear: true,
          periodMonth: true,
          templateCode: true,
          totalScore: true,
          ratingCode: true,
          ratingLabel: true,
          status: true,
        },
      }),
      prisma.examAttempt.findMany({
        where: { userId: id, deletedAt: null, status: { in: ["SUBMITTED", "TIMED_OUT"] } },
        orderBy: { submittedAt: "desc" },
        take: 20,
        select: {
          id: true,
          attemptNumber: true,
          status: true,
          score: true,
          correctCount: true,
          totalQuestions: true,
          passed: true,
          tabSwitchCount: true,
          submittedAt: true,
          configSnapshotJson: true,
          categoryBreakdownJson: true,
        },
      }),
      prisma.laborEvaluation.findMany({
        where: { userId: id, deletedAt: null },
        orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
        take: 12,
        select: {
          id: true,
          periodYear: true,
          periodMonth: true,
          status: true,
          selfFinalScore: true,
          selfRatingLabel: true,
          managerFinalScore: true,
          managerRatingLabel: true,
        },
      }),
      prisma.promotionHistory.findMany({
        where: { userId: id },
        orderBy: { effectiveDate: "desc" },
        include: {
          approvedBy: { select: { fullName: true, employeeCode: true } },
        },
      }),
      prisma.practicalAssessmentRound.findFirst({
        where: { userId: id, deletedAt: null, avgPracticalScore: { not: null } },
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          title: true,
          avgPracticalScore: true,
          groupScoresJson: true,
          status: true,
          approvedLevel: true,
          updatedAt: true,
        },
      }),
      prisma.skillItem.findMany({ select: { id: true, level: true } }),
      prisma.userSkillProgress.findMany({
        where: { userId: id },
        select: { skillId: true, status: true },
      }),
      employee.positionCode
        ? prisma.jobDescription.findFirst({
            where: { code: employee.positionCode, deletedAt: null },
            select: { id: true, code: true, title: true, version: true, dutiesJson: true, processStepsJson: true, note: true },
          })
        : Promise.resolve(null),
    ]);

    const progressMap = new Map(skillProgress.map((p) => [p.skillId, p.status]));
    const skillsByLevel = [1, 2, 3, 4, 5].map((lv) => {
      const lvSkills = skills.filter((s) => s.level === lv);
      const achieved = lvSkills.filter((s) => progressMap.get(s.id) === "ACHIEVED").length;
      const inProgress = lvSkills.filter((s) => progressMap.get(s.id) === "IN_PROGRESS").length;
      const total = lvSkills.length;
      return {
        level: lv,
        total,
        achieved,
        inProgress,
        pct: total > 0 ? Math.round((achieved / total) * 100) : 0,
      };
    });

    const jdAck = jd
      ? await prisma.jobDescriptionAck.findUnique({
          where: { jobDescriptionId_version_userId: { jobDescriptionId: jd.id, version: jd.version, userId: id } },
          select: { acknowledgedAt: true },
        })
      : null;

    return NextResponse.json({
      employee,
      kpiTrend: [...kpiSheets].reverse(),
      examAttempts,
      laborEvaluations,
      promotions,
      latestPractical,
      skillsByLevel,
      jd: jd ? { ...jd, acknowledgedAt: jdAck?.acknowledgedAt ?? null } : null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const RESTRICTED_SELF_FIELDS = [
  "positionCode",
  "role",
  "block",
  "currentLevel",
  "lastPromotedAt",
  "joinedAt",
  "status",
] as const;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user: actor } = await requireAuth();
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateEmployeeSchema.parse(body);

    const existing = await prisma.user.findFirst({ where: { id, deletedAt: null, ...NON_SYSTEM_USER_WHERE } });
    if (!existing) throw new ApiError("Không tìm thấy nhân sự.", 404);

    const actorIsTop = isDirectorOrAdmin(actor.role);
    const editScope = getEmployeeEditScope({ id: actor.id, role: actor.role }, { id: existing.id, role: existing.role });
    if (editScope === "NONE") {
      throw new ApiError("Bạn không có quyền chỉnh sửa hồ sơ này.", 403);
    }

    if (editScope === "SELF_ONLY") {
      const hasRestricted = RESTRICTED_SELF_FIELDS.some((field) => parsed[field] !== undefined);
      if (hasRestricted) {
        throw new ApiError("Bạn chỉ được cập nhật họ tên, SĐT, email và ghi chú cá nhân.", 403);
      }
    } else if (!actorIsTop) {
      if (parsed.role && (isDirectorOrAdmin(parsed.role) || parsed.role !== existing.role)) {
        throw new ApiError("Chỉ Ban Giám đốc mới được thay đổi vai trò phân quyền.", 403);
      }
    }

    let position = null;
    if (parsed.positionCode !== undefined && parsed.positionCode !== null && parsed.positionCode !== "") {
      position = await prisma.position.findUnique({ where: { code: parsed.positionCode } });
      if (!position) throw new ApiError("Chức danh không tồn tại.", 400);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.user.update({
        where: { id },
        data: {
          ...(parsed.fullName !== undefined ? { fullName: parsed.fullName } : {}),
          ...(parsed.phone !== undefined ? { phone: parsed.phone ? parsed.phone.replace(/\s+/g, "") || null : null } : {}),
          ...(parsed.email !== undefined ? { email: parsed.email ? parsed.email.toLowerCase() || null : null } : {}),
          ...(parsed.positionCode !== undefined ? { positionCode: position?.code ?? null } : {}),
          ...(parsed.role !== undefined ? { role: parsed.role as RbacRole } : {}),
          ...(parsed.block !== undefined ? { block: parsed.block || position?.block || null } : position ? { block: position.block } : {}),
          ...(parsed.currentLevel !== undefined ? { currentLevel: parsed.currentLevel } : {}),
          ...(parsed.lastPromotedAt !== undefined ? { lastPromotedAt: parsed.lastPromotedAt ? new Date(parsed.lastPromotedAt) : null } : {}),
          ...(parsed.joinedAt !== undefined ? { joinedAt: parsed.joinedAt ? new Date(parsed.joinedAt) : null } : {}),
          ...(parsed.status !== undefined ? { status: parsed.status } : {}),
          ...(parsed.note !== undefined ? { note: parsed.note } : {}),
        },
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          phone: true,
          email: true,
          role: true,
          positionCode: true,
          block: true,
          currentLevel: true,
          lastPromotedAt: true,
          joinedAt: true,
          status: true,
          note: true,
        },
      });
      await writeAuditLog(tx, {
        actorId: actor.id,
        action: editScope === "SELF_ONLY" ? "SELF_UPDATE_PROFILE" : "UPDATE",
        entityType: "User",
        entityId: id,
        before: existing,
        after: next,
        ipAddress: getClientIp(request.headers),
      });
      return next;
    });

    if (parsed.status === "INACTIVE" || (parsed.role && parsed.role !== existing.role)) {
      await revokeAllUserSessions(id);
    }

    return NextResponse.json({ employee: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user: actor } = await requireAuth({ check: canManageEmployees });
    const { id } = await context.params;

    let reason: string | null = null;
    try {
      const body = await request.json();
      if (body?.reason) reason = String(body.reason).trim();
    } catch {
      // optional body
    }

    const existing = await prisma.user.findFirst({ where: { id, deletedAt: null, ...NON_SYSTEM_USER_WHERE } });
    if (!existing) throw new ApiError("Không tìm thấy nhân sự.", 404);

    if (isDirectorOrAdmin(existing.role) && !isDirectorOrAdmin(actor.role)) {
      throw new ApiError("Chỉ Ban Giám đốc mới được xóa nhân sự cấp quản trị.", 403);
    }

    await prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.user.update({
        where: { id },
        data: { deletedAt: now, status: "INACTIVE" },
      });
      await writeAuditLog(tx, {
        actorId: actor.id,
        action: "SOFT_DELETE",
        entityType: "User",
        entityId: id,
        before: { employeeCode: existing.employeeCode, fullName: existing.fullName, status: existing.status },
        after: { deletedAt: now, status: "INACTIVE" },
        reason,
        ipAddress: getClientIp(request.headers),
      });
    });

    await revokeAllUserSessions(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
