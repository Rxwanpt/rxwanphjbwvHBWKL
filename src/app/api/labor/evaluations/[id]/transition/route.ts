import { NextResponse } from "next/server";
import { z } from "zod";
import type { LaborEvalStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canApproveLaborHr, canPublishLabor, canReviewLaborManager } from "@/lib/rbac";
import { assertPeriodOpen, writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

const schema = z.object({
  action: z.enum(["SELF_SUBMIT", "MANAGER_REVIEW", "HR_APPROVE", "PUBLISH", "RETURN"]),
  comment: z.string().trim().max(1000).optional(),
  reason: z.string().trim().max(1000).optional(),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth();
    const { id } = await context.params;
    const parsed = schema.parse(await request.json());

    const ev = await prisma.laborEvaluation.findFirst({ where: { id, deletedAt: null } });
    if (!ev) throw new ApiError("Không tìm thấy phiếu bình xét.", 404);
    if (ev.status === "PUBLISHED") {
      throw new ApiError("Phiếu đã được công bố và tự khóa.", 400);
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      await assertPeriodOpen(tx, ev.periodYear, ev.periodMonth);

      let nextStatus: LaborEvalStatus = ev.status;
      const data: Record<string, unknown> = {};

      if (parsed.action === "SELF_SUBMIT") {
        if (ev.userId !== user.id && user.role !== "ADMIN" && user.role !== "DIRECTOR") throw new ApiError("Không có quyền gửi phiếu tự chấm.", 403);
        if (ev.status !== "DRAFT") throw new ApiError("Phiếu không ở trạng thái nháp.", 400);
        nextStatus = "SELF_SUBMITTED";
        data.status = nextStatus;
        data.selfSubmittedAt = now;
        data.returnedReason = null;
      } else if (parsed.action === "MANAGER_REVIEW") {
        if (!canReviewLaborManager(user.role)) throw new ApiError("Chỉ Quản đốc / Giám đốc / Admin được duyệt bước 2.", 403);
        if (ev.status !== "SELF_SUBMITTED" && ev.status !== "DRAFT") {
          throw new ApiError("Trạng thái phiếu không hợp lệ cho bước 2.", 400);
        }
        // If manager hasn't entered scores yet, inherit self scores
        if (ev.managerFinalScore === null) {
          const selfEntries = await tx.laborEvaluationEntry.findMany({
            where: { evaluationId: id, actorStage: "SELF", deletedAt: null },
          });
          for (const se of selfEntries) {
            await tx.laborEvaluationEntry.create({
              data: {
                evaluationId: id,
                itemCode: se.itemCode,
                subItemCode: se.subItemCode,
                itemTitleSnapshot: se.itemTitleSnapshot,
                subItemDescSnapshot: se.subItemDescSnapshot,
                inputTypeSnapshot: se.inputTypeSnapshot,
                maxPointsSnapshot: se.maxPointsSnapshot,
                actorStage: "MANAGER",
                deductionPoints: se.deductionPoints,
                occurredAt: se.occurredAt,
                reason: se.reason,
              },
            });
          }
          data.managerTotalDeduction = ev.selfTotalDeduction;
          data.managerFinalScore = ev.selfFinalScore;
          data.managerRatingCode = ev.selfRatingCode;
          data.managerRatingLabel = ev.selfRatingLabel;
        }
        nextStatus = "MANAGER_REVIEWED";
        data.status = nextStatus;
        data.managerReviewedById = user.id;
        data.managerReviewedAt = now;
        data.managerComment = parsed.comment || null;
        data.returnedReason = null;
      } else if (parsed.action === "HR_APPROVE") {
        if (!canApproveLaborHr(user.role)) throw new ApiError("Chỉ TCHC / Giám đốc / Admin được duyệt bước 3.", 403);
        if (ev.status !== "MANAGER_REVIEWED") throw new ApiError("Phiếu cần được Quản đốc duyệt bước 2 trước.", 400);
        nextStatus = "HR_APPROVED";
        data.status = nextStatus;
        data.hrApprovedById = user.id;
        data.hrApprovedAt = now;
        data.hrComment = parsed.comment || null;
        data.returnedReason = null;
      } else if (parsed.action === "PUBLISH") {
        if (!canPublishLabor(user.role)) throw new ApiError("Chỉ TCHC / Giám đốc / Admin được công bố bảng tin.", 403);
        if (ev.status !== "HR_APPROVED") throw new ApiError("Phiếu cần được TCHC/GĐ duyệt bước 3 trước.", 400);
        nextStatus = "PUBLISHED";
        data.status = nextStatus;
        data.publishedById = user.id;
        data.publishedAt = now;
      } else if (parsed.action === "RETURN") {
        if (ev.status === "SELF_SUBMITTED" && canReviewLaborManager(user.role)) {
          nextStatus = "DRAFT";
        } else if (ev.status === "MANAGER_REVIEWED" && canApproveLaborHr(user.role)) {
          nextStatus = "SELF_SUBMITTED";
        } else if (ev.status === "HR_APPROVED" && (user.role === "ADMIN" || user.role === "DIRECTOR")) {
          nextStatus = "MANAGER_REVIEWED";
        } else {
          throw new ApiError("Bạn không có quyền trả lại phiếu ở trạng thái hiện tại.", 403);
        }
        data.status = nextStatus;
        data.returnedReason = parsed.reason || null;
        data.returnedById = user.id;
        data.returnedAt = now;
      }

      const next = await tx.laborEvaluation.update({ where: { id }, data });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: parsed.action === "RETURN" ? "REJECT" : parsed.action === "PUBLISH" ? "PUBLISH" : "APPROVE",
        entityType: "LaborEvaluation",
        entityId: id,
        before: { status: ev.status },
        after: { status: nextStatus },
        reason: parsed.reason || parsed.comment || null,
        ipAddress: getClientIp(request.headers),
      });
      return next;
    });

    return NextResponse.json({ evaluation: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
