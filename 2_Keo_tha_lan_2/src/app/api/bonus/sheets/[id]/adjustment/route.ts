import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canAccessBonus } from "@/lib/rbac";
import { assertPeriodOpen, writeAuditLog } from "@/lib/audit";
import { getClientIp, roundVnd, toNumber } from "@/lib/utils";

const schema = z
  .object({
    lineId: z.string().min(1),
    manualAdjustment: z.number(),
    adjustmentReason: z.string().trim().max(500),
  })
  .refine((d) => d.manualAdjustment === 0 || d.adjustmentReason.length >= 3, {
    message: "Bắt buộc nhập lý do (tối thiểu 3 ký tự) khi điều chỉnh tay (+/-).",
    path: ["adjustmentReason"],
  });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ check: canAccessBonus });
    const { id: sheetId } = await context.params;
    const parsed = schema.parse(await request.json());

    const sheet = await prisma.bonusSheet.findFirst({ where: { id: sheetId, deletedAt: null } });
    if (!sheet) throw new ApiError("Không tìm thấy bảng thưởng.", 404);
    if (sheet.status === "FINALIZED") throw new ApiError("Bảng thưởng đã chốt FINALIZED.", 400);

    const line = await prisma.bonusAllocationLine.findFirst({
      where: { id: parsed.lineId, sheetId, deletedAt: null },
    });
    if (!line) throw new ApiError("Không tìm thấy dòng phân bổ.", 404);

    const adj = roundVnd(parsed.manualAdjustment);
    const nextFinal = Math.max(0, roundVnd(toNumber(line.afterKpiBonus) + adj));

    await prisma.$transaction(async (tx) => {
      await assertPeriodOpen(tx, sheet.periodYear, sheet.periodMonth);
      await tx.bonusAllocationLine.update({
        where: { id: line.id },
        data: {
          manualAdjustment: adj,
          adjustmentReason: adj === 0 ? null : parsed.adjustmentReason,
          finalBonus: nextFinal,
        },
      });
      const allLines = await tx.bonusAllocationLine.findMany({
        where: { sheetId, deletedAt: null, splitMode: { not: "FUND" }, userId: { not: null } },
        select: { finalBonus: true },
      });
      const totalDistributed = allLines.reduce((s, x) => s + toNumber(x.finalBonus), 0);
      await tx.bonusSheet.update({ where: { id: sheetId }, data: { totalDistributed } });

      await writeAuditLog(tx, {
        actorId: user.id,
        action: "BONUS_ADJUSTMENT",
        entityType: "BonusAllocationLine",
        entityId: line.id,
        before: {
          employee: line.employeeNameSnapshot,
          manualAdjustment: toNumber(line.manualAdjustment),
          finalBonus: toNumber(line.finalBonus),
        },
        after: {
          employee: line.employeeNameSnapshot,
          manualAdjustment: adj,
          finalBonus: nextFinal,
        },
        reason: parsed.adjustmentReason || "Xóa điều chỉnh tay",
        ipAddress: getClientIp(request.headers),
      });
    });

    return NextResponse.json({ ok: true, finalBonus: nextFinal });
  } catch (err) {
    return handleApiError(err);
  }
}
