import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canEditJd } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

const updateJdSchema = z.object({
  title: z.string().trim().min(2).max(160),
  duties: z.array(z.string().trim().min(1)).min(1),
  processSteps: z
    .object({
      title: z.string().trim().min(1),
      steps: z.array(
        z.object({
          step: z.number().int().min(1),
          title: z.string().trim().min(1),
          description: z.string().trim().min(1),
        })
      ),
    })
    .optional()
    .nullable(),
  note: z.string().trim().max(1000).optional().nullable(),
  changeReason: z.string().trim().min(2, "Vui lòng nhập lý do cập nhật phiên bản mới.").max(500),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ check: canEditJd });
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateJdSchema.parse(body);

    const existing = await prisma.jobDescription.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError("Không tìm thấy mô tả công việc.", 404);

    const nextVersion = existing.version + 1;
    const updated = await prisma.$transaction(async (tx) => {
      const jd = await tx.jobDescription.update({
        where: { id },
        data: {
          title: parsed.title,
          version: nextVersion,
          dutiesJson: parsed.duties,
          processStepsJson: parsed.processSteps === null ? Prisma.JsonNull : parsed.processSteps ?? undefined,
          note: parsed.note ?? null,
          updatedById: user.id,
        },
      });
      await tx.jobDescriptionVersion.create({
        data: {
          jobDescriptionId: id,
          version: nextVersion,
          title: parsed.title,
          dutiesJson: parsed.duties,
          processStepsJson: parsed.processSteps === null ? Prisma.JsonNull : parsed.processSteps ?? undefined,
          note: parsed.note ?? null,
          changedById: user.id,
          changeReason: parsed.changeReason,
        },
      });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "UPDATE",
        entityType: "JobDescription",
        entityId: id,
        before: { version: existing.version, title: existing.title },
        after: { version: nextVersion, title: parsed.title },
        reason: parsed.changeReason,
        ipAddress: getClientIp(request.headers),
      });
      return jd;
    });

    return NextResponse.json({ jobDescription: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ roles: ["ADMIN", "DIRECTOR"] });
    const { id } = await context.params;
    const existing = await prisma.jobDescription.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError("Không tìm thấy mô tả công việc.", 404);

    await prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.jobDescription.update({ where: { id }, data: { deletedAt: now } });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "SOFT_DELETE",
        entityType: "JobDescription",
        entityId: id,
        before: { code: existing.code, title: existing.title },
        ipAddress: getClientIp(request.headers),
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
