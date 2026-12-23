import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canManageKpiSheets, canViewAllKpi } from "@/lib/rbac";
import { assertPeriodOpen, isPeriodLocked, writeAuditLog } from "@/lib/audit";
import { calculateKpiItem, calculateKpiSheetSummary } from "@/lib/formulas";
import type { KpiConfigJson } from "@/lib/config-types";
import { getClientIp } from "@/lib/utils";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1),
        targetValue: z.number().nullable().optional(),
        actualValue: z.number().nullable().optional(),
        rootCauseNote: z.string().max(1000).nullable().optional(),
        actionNote: z.string().max(1000).nullable().optional(),
      })
    )
    .optional(),
  status: z.enum(["DRAFT", "SUBMITTED", "APPROVED"]).optional(),
  note: z.string().max(1000).nullable().optional(),
});

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth();
    const { id } = await context.params;
    const sheet = await prisma.kpiSheet.findFirst({
      where: { id, deletedAt: null },
      include: {
        user: { select: { id: true, employeeCode: true, fullName: true, role: true, position: { select: { title: true } } } },
        approvedBy: { select: { fullName: true, employeeCode: true } },
        items: { orderBy: { order: "asc" } },
      },
    });
    if (!sheet) throw new ApiError("Không tìm thấy phiếu KPI.", 404);
    if (sheet.userId !== user.id && !canViewAllKpi(user.role)) {
      throw new ApiError("Bạn chỉ được xem phiếu KPI của chính mình.", 403);
    }
    const locked = await isPeriodLocked(prisma, sheet.periodYear, sheet.periodMonth);
    return NextResponse.json({ sheet, locked });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user: actor } = await requireAuth();
    const { id } = await context.params;
    const parsed = patchSchema.parse(await request.json());

    const sheet = await prisma.kpiSheet.findFirst({
      where: { id, deletedAt: null },
      include: { items: { orderBy: { order: "asc" } }, user: { select: { role: true } } },
    });
    if (!sheet) throw new ApiError("Không tìm thấy phiếu KPI.", 404);

    const config = sheet.configSnapshotJson as unknown as KpiConfigJson;
    const isMgr = canManageKpiSheets(actor.role);
    const isSelfStaffDraft =
      actor.role === "STAFF" &&
      actor.id === sheet.userId &&
      sheet.status === "DRAFT" &&
      Boolean(config.staff_can_self_draft);

    if (!isMgr && !isSelfStaffDraft) {
      throw new ApiError("Bạn không có quyền chỉnh sửa phiếu KPI này.", 403);
    }
    if (!isMgr && parsed.status === "APPROVED") {
      throw new ApiError("Bạn không có quyền phê duyệt phiếu KPI.", 403);
    }

    const updated = await prisma.$transaction(async (tx) => {
      await assertPeriodOpen(tx, sheet.periodYear, sheet.periodMonth);

      const itemMap = new Map(sheet.items.map((i) => [i.id, i]));
      if (parsed.items && parsed.items.length > 0) {
        for (const u of parsed.items) {
          const cur = itemMap.get(u.id);
          if (!cur) continue;
          const nextTarget = u.targetValue !== undefined ? u.targetValue : cur.targetValue;
          const nextActual = u.actualValue !== undefined ? u.actualValue : cur.actualValue;
          const calc = calculateKpiItem(cur.direction, nextTarget, nextActual, config);
          await tx.kpiSheetItem.update({
            where: { id: u.id },
            data: {
              targetValue: nextTarget,
              actualValue: nextActual,
              achievementPct: calc.achievementPct,
              cappedScorePct: calc.cappedScorePct,
              ratingCode: calc.ratingCode,
              ...(u.rootCauseNote !== undefined ? { rootCauseNote: u.rootCauseNote } : {}),
              ...(u.actionNote !== undefined ? { actionNote: u.actionNote } : {}),
            },
          });
        }
      }

      const freshItems = await tx.kpiSheetItem.findMany({ where: { sheetId: id }, orderBy: { order: "asc" } });
      const summary = calculateKpiSheetSummary(freshItems, config);

      const nextStatus = parsed.status ?? sheet.status;
      const next = await tx.kpiSheet.update({
        where: { id },
        data: {
          status: nextStatus,
          totalScore: summary.totalScore,
          ratingCode: summary.ratingCode,
          ratingLabel: summary.ratingLabel,
          weightSumPct: summary.weightSumPct,
          enteredWeightPct: summary.enteredWeightPct,
          ...(parsed.note !== undefined ? { note: parsed.note } : {}),
          ...(nextStatus === "APPROVED" && sheet.status !== "APPROVED"
            ? { approvedById: actor.id, approvedAt: new Date() }
            : {}),
        },
        include: {
          user: { select: { id: true, employeeCode: true, fullName: true, role: true, position: { select: { title: true } } } },
          approvedBy: { select: { fullName: true, employeeCode: true } },
          items: { orderBy: { order: "asc" } },
        },
      });

      if (parsed.status && parsed.status !== sheet.status) {
        await writeAuditLog(tx, {
          actorId: actor.id,
          action: parsed.status === "APPROVED" ? "APPROVE" : "UPDATE",
          entityType: "KpiSheet",
          entityId: id,
          before: { status: sheet.status, totalScore: sheet.totalScore },
          after: { status: next.status, totalScore: next.totalScore },
          ipAddress: getClientIp(request.headers),
        });
      }

      return next;
    });

    return NextResponse.json({ sheet: updated, savedAt: new Date().toISOString() });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ check: canManageKpiSheets });
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const existing = await prisma.kpiSheet.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError("Không tìm thấy phiếu KPI.", 404);

    await prisma.$transaction(async (tx) => {
      await assertPeriodOpen(tx, existing.periodYear, existing.periodMonth);
      await tx.kpiSheet.update({ where: { id }, data: { deletedAt: new Date() } });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "SOFT_DELETE",
        entityType: "KpiSheet",
        entityId: id,
        before: { userId: existing.userId, year: existing.periodYear, month: existing.periodMonth, totalScore: existing.totalScore },
        reason: body?.reason ? String(body.reason) : null,
        ipAddress: getClientIp(request.headers),
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
