import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { isManagerView } from "@/lib/rbac";
import { assertPeriodOpen, isPeriodLocked, writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth();
    const { id } = await context.params;
    const evaluation = await prisma.laborEvaluation.findFirst({
      where: { id, deletedAt: null },
      include: {
        user: { select: { id: true, employeeCode: true, fullName: true, position: { select: { title: true } } } },
        managerReviewedBy: { select: { fullName: true } },
        hrApprovedBy: { select: { fullName: true } },
        publishedBy: { select: { fullName: true } },
        entries: {
          where: { deletedAt: null },
          orderBy: [{ itemCode: "asc" }, { createdAt: "asc" }],
          include: {
            evidenceFile: { select: { id: true, filename: true, mimeType: true, sizeBytes: true } },
          },
        },
      },
    });
    if (!evaluation) throw new ApiError("Không tìm thấy phiếu bình xét.", 404);
    if (evaluation.userId !== user.id && !isManagerView(user.role)) {
      throw new ApiError("Bạn chỉ được xem phiếu bình xét của chính mình.", 403);
    }
    const locked = await isPeriodLocked(prisma, evaluation.periodYear, evaluation.periodMonth);
    return NextResponse.json({ evaluation, locked });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ roles: ["ADMIN", "DIRECTOR", "HR_ACCOUNTING"] });
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const existing = await prisma.laborEvaluation.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError("Không tìm thấy phiếu bình xét.", 404);

    await prisma.$transaction(async (tx) => {
      await assertPeriodOpen(tx, existing.periodYear, existing.periodMonth);
      await tx.laborEvaluation.update({ where: { id }, data: { deletedAt: new Date() } });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "SOFT_DELETE",
        entityType: "LaborEvaluation",
        entityId: id,
        before: { userId: existing.userId, year: existing.periodYear, month: existing.periodMonth, status: existing.status },
        reason: body?.reason ? String(body.reason) : null,
        ipAddress: getClientIp(request.headers),
      });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
