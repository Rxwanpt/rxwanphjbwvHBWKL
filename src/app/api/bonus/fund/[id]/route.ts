import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canAccessBonus } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp, toNumber } from "@/lib/utils";

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ check: canAccessBonus });
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const existing = await prisma.yearEndFundLedger.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError("Không tìm thấy bút toán.", 404);
    if (existing.bonusSheetId) {
      throw new ApiError("Bút toán tự động gắn với bảng thưởng tháng — hãy tính lại bảng thưởng thay vì xóa.", 400);
    }

    await prisma.$transaction(async (tx) => {
      await tx.yearEndFundLedger.update({ where: { id }, data: { deletedAt: new Date() } });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "SOFT_DELETE",
        entityType: "YearEndFundLedger",
        entityId: id,
        before: { amount: toNumber(existing.amount), description: existing.description },
        reason: body?.reason ? String(body.reason) : null,
        ipAddress: getClientIp(request.headers),
      });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
