import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canEditJd } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";

export const dynamic = "force-dynamic";

const createJdSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/),
  title: z.string().trim().min(2).max(160),
  duties: z.array(z.string().trim().min(1)).min(1, "Cần ít nhất 1 đầu việc."),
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
});

export async function GET() {
  try {
    const { user } = await requireAuth();
    const jds = await prisma.jobDescription.findMany({
      where: { deletedAt: null },
      orderBy: { code: "asc" },
      include: {
        updatedBy: { select: { fullName: true, employeeCode: true } },
        versions: {
          orderBy: { version: "desc" },
          select: { id: true, version: true, changeReason: true, createdAt: true, changedBy: { select: { fullName: true } } },
        },
        acks: {
          select: {
            version: true,
            userId: true,
            acknowledgedAt: true,
            user: { select: { employeeCode: true, fullName: true, positionCode: true } },
          },
          orderBy: { acknowledgedAt: "desc" },
        },
      },
    });

    const isMgr = canEditJd(user.role) || user.role === "HR_ACCOUNTING" || user.role === "FOREMAN";
    const items = jds.map((jd) => {
      const currentAcks = jd.acks.filter((a) => a.version === jd.version);
      const myAck = currentAcks.find((a) => a.userId === user.id);
      return {
        id: jd.id,
        code: jd.code,
        title: jd.title,
        version: jd.version,
        duties: jd.dutiesJson,
        processSteps: jd.processStepsJson,
        note: jd.note,
        updatedAt: jd.updatedAt,
        updatedBy: jd.updatedBy,
        myAcknowledgedAt: myAck?.acknowledgedAt ?? null,
        ackCount: currentAcks.length,
        acks: isMgr ? currentAcks : undefined,
        versions: jd.versions,
      };
    });

    return NextResponse.json({ jobDescriptions: items });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireAuth({ check: canEditJd });
    const body = await request.json();
    const parsed = createJdSchema.parse(body);
    const code = parsed.code.toUpperCase();

    const exists = await prisma.jobDescription.findUnique({ where: { code } });
    if (exists) {
      throw new ApiError(
        exists.deletedAt ? `JD mã ${code} đang nằm trong Thùng rác.` : `JD mã ${code} đã tồn tại.`,
        409
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const jd = await tx.jobDescription.create({
        data: {
          code,
          title: parsed.title,
          version: 1,
          dutiesJson: parsed.duties,
          processStepsJson: parsed.processSteps ?? undefined,
          note: parsed.note ?? null,
          updatedById: user.id,
        },
      });
      await tx.jobDescriptionVersion.create({
        data: {
          jobDescriptionId: jd.id,
          version: 1,
          title: parsed.title,
          dutiesJson: parsed.duties,
          processStepsJson: parsed.processSteps ?? undefined,
          note: parsed.note ?? null,
          changedById: user.id,
          changeReason: "Tạo mới JD",
        },
      });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "CREATE",
        entityType: "JobDescription",
        entityId: jd.id,
        after: { code, title: parsed.title, version: 1 },
        ipAddress: getClientIp(request.headers),
      });
      return jd;
    });

    return NextResponse.json({ jobDescription: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
