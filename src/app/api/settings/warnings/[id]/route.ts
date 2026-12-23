import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

const schema = z.object({
  resolved: z.boolean(),
  resolutionNote: z.string().trim().max(1000).optional().nullable(),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth({ roles: ["ADMIN", "DIRECTOR"] });
    const { id } = await context.params;
    const parsed = schema.parse(await request.json());

    const existing = await prisma.dataWarning.findUnique({ where: { id } });
    if (!existing) throw new ApiError("Không tìm thấy cảnh báo.", 404);

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.dataWarning.update({
        where: { id },
        data: {
          resolvedAt: parsed.resolved ? new Date() : null,
          resolvedById: parsed.resolved ? user.id : null,
          resolutionNote: parsed.resolutionNote ?? existing.resolutionNote,
        },
        include: { resolvedBy: { select: { fullName: true, employeeCode: true } } },
      });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: parsed.resolved ? "RESOLVE_WARNING" : "REOPEN_WARNING",
        entityType: "DataWarning",
        entityId: id,
        before: { code: existing.code, resolvedAt: existing.resolvedAt },
        after: { code: existing.code, resolvedAt: next.resolvedAt },
        reason: parsed.resolutionNote ?? null,
        ipAddress: getClientIp(request.headers),
      });
      return next;
    });

    return NextResponse.json({ warning: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
