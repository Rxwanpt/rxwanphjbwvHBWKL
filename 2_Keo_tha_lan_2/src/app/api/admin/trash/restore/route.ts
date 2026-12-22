import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { assertPeriodOpen, writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

const schema = z.object({
  entityType: z.enum([
    "User",
    "ExamQuestion",
    "ExamSession",
    "ExamAttempt",
    "PracticalAssessmentRound",
    "KpiSheet",
    "LaborEvaluation",
    "BonusSheet",
    "YearEndFundLedger",
    "JobDescription",
  ]),
  id: z.string().min(1),
  mode: z.enum(["RESTORE", "ARCHIVE"]).default("RESTORE"),
  reason: z.string().trim().max(500).optional(),
});

export async function POST(request: Request) {
  try {
    const { user } = await requireAuth({ roles: ["ADMIN", "DIRECTOR"] });
    const parsed = schema.parse(await request.json());
    const data = parsed.mode === "RESTORE" ? { deletedAt: null, archivedAt: null } : { archivedAt: new Date() };

    await prisma.$transaction(async (tx) => {
      switch (parsed.entityType) {
        case "User":
          await tx.user.update({ where: { id: parsed.id }, data });
          break;
        case "ExamQuestion":
          await tx.examQuestion.update({ where: { id: parsed.id }, data });
          break;
        case "ExamSession":
          await tx.examSession.update({ where: { id: parsed.id }, data });
          break;
        case "ExamAttempt":
          await tx.examAttempt.update({ where: { id: parsed.id }, data });
          break;
        case "PracticalAssessmentRound":
          await tx.practicalAssessmentRound.update({ where: { id: parsed.id }, data });
          break;
        case "KpiSheet": {
          const row = await tx.kpiSheet.findUnique({ where: { id: parsed.id } });
          if (!row) throw new ApiError("Không tìm thấy phiếu KPI.", 404);
          if (parsed.mode === "RESTORE") await assertPeriodOpen(tx, row.periodYear, row.periodMonth);
          await tx.kpiSheet.update({ where: { id: parsed.id }, data });
          break;
        }
        case "LaborEvaluation": {
          const row = await tx.laborEvaluation.findUnique({ where: { id: parsed.id } });
          if (!row) throw new ApiError("Không tìm thấy phiếu bình xét.", 404);
          if (parsed.mode === "RESTORE") await assertPeriodOpen(tx, row.periodYear, row.periodMonth);
          await tx.laborEvaluation.update({ where: { id: parsed.id }, data });
          break;
        }
        case "BonusSheet": {
          const row = await tx.bonusSheet.findUnique({ where: { id: parsed.id } });
          if (!row) throw new ApiError("Không tìm thấy bảng thưởng.", 404);
          if (parsed.mode === "RESTORE") await assertPeriodOpen(tx, row.periodYear, row.periodMonth);
          await tx.bonusSheet.update({ where: { id: parsed.id }, data });
          break;
        }
        case "YearEndFundLedger":
          await tx.yearEndFundLedger.update({ where: { id: parsed.id }, data });
          break;
        case "JobDescription":
          await tx.jobDescription.update({ where: { id: parsed.id }, data });
          break;
      }

      await writeAuditLog(tx, {
        actorId: user.id,
        action: parsed.mode === "RESTORE" ? "RESTORE" : "ARCHIVE",
        entityType: parsed.entityType,
        entityId: parsed.id,
        reason: parsed.reason || null,
        ipAddress: getClientIp(request.headers),
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
