import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canApprovePromotion } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

const approveSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  approvedLevel: z.number().int().min(1).max(5).optional(),
  committeeNote: z.string().trim().min(2, "Vui lòng nhập nhận xét của Hội đồng.").max(2000),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user: approver } = await requireAuth({ check: canApprovePromotion });
    const { id } = await context.params;
    const parsed = approveSchema.parse(await request.json());

    const round = await prisma.practicalAssessmentRound.findFirst({
      where: { id, deletedAt: null },
      include: { user: { select: { id: true, currentLevel: true, employeeCode: true } } },
    });
    if (!round) throw new ApiError("Không tìm thấy phiếu đánh giá.", 404);
    if (round.status === "APPROVED" || round.status === "REJECTED") {
      throw new ApiError("Phiếu đã được xử lý trước đó.", 400);
    }

    if (parsed.decision === "APPROVE" && !parsed.approvedLevel) {
      throw new ApiError("Vui lòng chọn rõ bậc tay nghề chính thức được công nhận (1–5).", 400);
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      if (parsed.decision === "REJECT") {
        const next = await tx.practicalAssessmentRound.update({
          where: { id },
          data: {
            status: "REJECTED",
            committeeNote: parsed.committeeNote,
            approvedById: approver.id,
            approvedAt: now,
          },
        });
        await writeAuditLog(tx, {
          actorId: approver.id,
          action: "REJECT",
          entityType: "PracticalAssessmentRound",
          entityId: id,
          after: { status: "REJECTED" },
          reason: parsed.committeeNote,
          ipAddress: getClientIp(request.headers),
        });
        return next;
      }

      const toLevel = parsed.approvedLevel!;
      const next = await tx.practicalAssessmentRound.update({
        where: { id },
        data: {
          status: "APPROVED",
          approvedLevel: toLevel,
          committeeNote: parsed.committeeNote,
          approvedById: approver.id,
          approvedAt: now,
        },
      });

      await tx.user.update({
        where: { id: round.userId },
        data: { currentLevel: toLevel, lastPromotedAt: now },
      });

      await tx.promotionHistory.create({
        data: {
          userId: round.userId,
          fromLevel: round.user.currentLevel,
          toLevel,
          roundId: round.id,
          effectiveDate: now,
          approvedById: approver.id,
          note: parsed.committeeNote,
        },
      });

      await writeAuditLog(tx, {
        actorId: approver.id,
        action: "PROMOTE",
        entityType: "User",
        entityId: round.userId,
        before: { employeeCode: round.user.employeeCode, currentLevel: round.user.currentLevel },
        after: { employeeCode: round.user.employeeCode, currentLevel: toLevel, roundId: round.id },
        reason: parsed.committeeNote,
        ipAddress: getClientIp(request.headers),
      });

      return next;
    });

    return NextResponse.json({ round: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
