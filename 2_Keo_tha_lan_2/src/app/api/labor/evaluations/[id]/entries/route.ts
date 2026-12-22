import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canReviewLaborManager } from "@/lib/rbac";
import { assertPeriodOpen } from "@/lib/audit";
import { calculateLaborStageScore } from "@/lib/formulas";
import type { LaborConfigJson, LaborSubItem } from "@/lib/config-types";

const entryInputSchema = z.object({
  itemCode: z.string().min(1),
  subItemCode: z.string().nullable().optional(),
  deductionPoints: z.number().min(0).max(100),
  occurredAt: z.string().nullable().optional(),
  reason: z.string().max(1000).nullable().optional(),
  evidenceFileId: z.string().nullable().optional(),
});

const putSchema = z.object({
  actorStage: z.enum(["SELF", "MANAGER"]),
  entries: z.array(entryInputSchema).max(200),
});

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth();
    const { id } = await context.params;
    const parsed = putSchema.parse(await request.json());

    const evaluation = await prisma.laborEvaluation.findFirst({ where: { id, deletedAt: null } });
    if (!evaluation) throw new ApiError("Không tìm thấy phiếu bình xét.", 404);
    if (evaluation.status === "PUBLISHED") {
      throw new ApiError("Phiếu đã được công bố và tự khóa, không thể chỉnh sửa.", 400);
    }

    if (parsed.actorStage === "SELF") {
      if (evaluation.userId !== user.id && user.role !== "ADMIN" && user.role !== "DIRECTOR") {
        throw new ApiError("Chỉ chính nhân sự mới được sửa phần tự chấm.", 403);
      }
      if (evaluation.status !== "DRAFT") {
        throw new ApiError("Phiếu đã gửi duyệt, không thể sửa phần tự chấm.", 400);
      }
    } else {
      if (!canReviewLaborManager(user.role)) {
        throw new ApiError("Chỉ Quản đốc / Giám đốc / Admin được thẩm định.", 403);
      }
      if (evaluation.status === "HR_APPROVED" && user.role !== "ADMIN" && user.role !== "DIRECTOR") {
        throw new ApiError("Phiếu đã qua duyệt bước 3 (TCHC), hãy trả lại trước khi sửa.", 400);
      }
    }

    const regItems = await prisma.laborRegulationItem.findMany();
    const regMap = new Map(regItems.map((r) => [r.code, r]));

    // Validate strict rules by inputType
    const singleChoiceSeen = new Set<string>();
    const numericSeen = new Set<string>();
    const repeatableSubSeen = new Set<string>();

    const validatedRows = parsed.entries.map((e) => {
      const reg = regMap.get(e.itemCode);
      if (!reg) throw new ApiError(`Mục quy định ${e.itemCode} không tồn tại.`, 400);
      const options = (reg.optionsJson as LaborSubItem[] | null) ?? [];

      if (reg.inputType === "SINGLE_CHOICE_MUTUALLY_EXCLUSIVE") {
        if (singleChoiceSeen.has(reg.code)) {
          throw new ApiError(`Mục ${reg.order} (${reg.title}) chỉ được chọn 1 mức duy nhất.`, 400);
        }
        singleChoiceSeen.add(reg.code);
        const opt = options.find((o) => o.code === e.subItemCode);
        if (!opt) throw new ApiError(`Lựa chọn không hợp lệ cho mục ${reg.order}.`, 400);
        return {
          reg,
          subItemCode: opt.code,
          subItemDesc: opt.description,
          deductionPoints: opt.deduction_points,
          occurredAt: null as Date | null,
          reason: e.reason?.trim() || null,
          evidenceFileId: null as string | null,
        };
      }

      if (reg.inputType === "NUMERIC_DEDUCTION") {
        if (numericSeen.has(reg.code)) {
          throw new ApiError(`Mục ${reg.order} chỉ được nhập 1 giá trị điểm trừ.`, 400);
        }
        numericSeen.add(reg.code);
        if (e.deductionPoints < 0 || e.deductionPoints > reg.maxPoints) {
          throw new ApiError(`Mục ${reg.order} chỉ được trừ từ 0 đến tối đa ${reg.maxPoints} điểm.`, 400);
        }
        return {
          reg,
          subItemCode: null,
          subItemDesc: null,
          deductionPoints: e.deductionPoints,
          occurredAt: null as Date | null,
          reason: e.reason?.trim() || null,
          evidenceFileId: null as string | null,
        };
      }

      // CHECKLIST_REPEATABLE
      const sub = options.find((o) => o.code === e.subItemCode);
      if (!sub) throw new ApiError(`Lỗi con không hợp lệ cho mục ${reg.order}.`, 400);
      if (!evaluation.allowRepeatSnapshot) {
        if (repeatableSubSeen.has(sub.code)) {
          throw new ApiError(`Cấu hình kỳ này không cho phép trừ lặp lại lỗi "${sub.description}".`, 400);
        }
        repeatableSubSeen.add(sub.code);
      }
      return {
        reg,
        subItemCode: sub.code,
        subItemDesc: sub.description,
        deductionPoints: sub.deduction_points,
        occurredAt: e.occurredAt ? new Date(e.occurredAt) : null,
        reason: e.reason?.trim() || null,
        evidenceFileId: e.evidenceFileId || null,
      };
    });

    const bands = evaluation.ratingBandsSnapshotJson as unknown as LaborConfigJson["rating_bands"];
    const score = calculateLaborStageScore(evaluation.baseScore, validatedRows, bands);

    const updated = await prisma.$transaction(async (tx) => {
      await assertPeriodOpen(tx, evaluation.periodYear, evaluation.periodMonth);

      // Soft-delete previous entries for this stage & unlink evidenceFileId so unique constraint won't clash if reused
      await tx.laborEvaluationEntry.updateMany({
        where: { evaluationId: id, actorStage: parsed.actorStage, deletedAt: null },
        data: { deletedAt: new Date(), evidenceFileId: null },
      });

      const usedEvidence = new Set<string>();
      for (const row of validatedRows) {
        if (row.deductionPoints === 0 && row.reg.inputType === "NUMERIC_DEDUCTION" && !row.reason) {
          continue;
        }
        let evId = row.evidenceFileId;
        if (evId) {
          if (usedEvidence.has(evId)) evId = null;
          else usedEvidence.add(evId);
        }
        await tx.laborEvaluationEntry.create({
          data: {
            evaluationId: id,
            itemCode: row.reg.code,
            subItemCode: row.subItemCode,
            itemTitleSnapshot: row.reg.title,
            subItemDescSnapshot: row.subItemDesc,
            inputTypeSnapshot: row.reg.inputType,
            maxPointsSnapshot: row.reg.maxPoints,
            actorStage: parsed.actorStage,
            deductionPoints: row.deductionPoints,
            occurredAt: row.occurredAt,
            reason: row.reason,
            evidenceFileId: evId,
          },
        });
      }

      return tx.laborEvaluation.update({
        where: { id },
        data:
          parsed.actorStage === "SELF"
            ? {
                selfTotalDeduction: score.totalDeduction,
                selfFinalScore: score.finalScore,
                selfRatingCode: score.ratingCode,
                selfRatingLabel: score.ratingLabel,
              }
            : {
                managerTotalDeduction: score.totalDeduction,
                managerFinalScore: score.finalScore,
                managerRatingCode: score.ratingCode,
                managerRatingLabel: score.ratingLabel,
              },
        include: {
          entries: {
            where: { deletedAt: null },
            orderBy: [{ itemCode: "asc" }, { createdAt: "asc" }],
            include: { evidenceFile: { select: { id: true, filename: true, mimeType: true, sizeBytes: true } } },
          },
        },
      });
    });

    return NextResponse.json({ evaluation: updated, score, savedAt: new Date().toISOString() });
  } catch (err) {
    return handleApiError(err);
  }
}
