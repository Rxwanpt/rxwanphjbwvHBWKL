import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canAccessBonus, isDirectorOrAdmin } from "@/lib/rbac";
import { assertPeriodOpen, writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

const schema = z.object({
  status: z.enum(["DRAFT", "FINALIZED"]),
  reason: z.string().trim().max(500).optional(),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ check: canAccessBonus });
    const { id } = await context.params;
    const parsed = schema.parse(await request.json());

    if (parsed.status === "DRAFT" && !isDirectorOrAdmin(user.role)) {
      throw new ApiError("Chỉ ADMIN / Giám đốc mới được mở lại bảng thưởng đã chốt.", 403);
    }

    const existing = await prisma.bonusSheet.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError("Không tìm thấy bảng thưởng.", 404);

    await prisma.$transaction(async (tx) => {
      await assertPeriodOpen(tx, existing.periodYear, existing.periodMonth);
      await tx.bonusSheet.update({
        where: { id },
        data: {
          status: parsed.status,
          ...(parsed.status === "FINALIZED" ? { finalizedById: user.id, finalizedAt: new Date() } : {}),
        },
      });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: parsed.status === "FINALIZED" ? "FINALIZE_BONUS" : "REOPEN_BONUS",
        entityType: "BonusSheet",
        entityId: id,
        before: { status: existing.status },
        after: { status: parsed.status },
        reason: parsed.reason || null,
        ipAddress: getClientIp(request.headers),
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
