import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { canAccessExams, canManageExams, canViewExamsManagement } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { getClientIp } from "@/lib/utils";
import type { QuestionSnapshot } from "@/lib/config-types";

export const dynamic = "force-dynamic";

const customQuestionSchema = z.object({
  question: z.string().trim().min(3, "Nội dung câu hỏi quá ngắn").max(2000),
  optionA: z.string().trim().min(1, "Thiếu đáp án A").max(1000),
  optionB: z.string().trim().min(1, "Thiếu đáp án B").max(1000),
  optionC: z.string().trim().min(1, "Thiếu đáp án C").max(1000),
  optionD: z.string().trim().min(1, "Thiếu đáp án D").max(1000),
  correctAnswer: z.enum(["A", "B", "C", "D"]),
  explanation: z.string().trim().max(2000).optional().nullable(),
  categoryCode: z.string().trim().max(64).optional().nullable(),
});

const createSessionSchema = z.object({
  title: z.string().trim().min(3, "Tên đợt thi tối thiểu 3 ký tự").max(200),
  level: z.number().int().min(1).max(5),
  durationMinutes: z.number().int().min(5).max(180),
  questionCount: z.number().int().min(1).max(200),
  selectionMode: z.enum(["ALL", "RANDOM"]).default("ALL"),
  passScore: z.number().int().min(1).max(100).default(75),
  shuffleQuestions: z.boolean().default(true),
  shuffleOptions: z.boolean().default(true),
  showExplanationAfterSubmit: z.boolean().default(true),
  trackTabSwitches: z.boolean().default(true),
  accessPin: z.string().trim().max(16).optional().nullable(),
  maxAttempts: z.number().int().min(1).max(10).default(1),
  startsAt: z.string().optional().nullable(),
  endsAt: z.string().optional().nullable(),
  status: z.enum(["DRAFT", "OPEN", "CLOSED"]).default("OPEN"),
  note: z.string().max(1000).optional().nullable(),
  participantIds: z.array(z.string()).default([]),
  sourceFilename: z.string().trim().max(255).optional().nullable(),
  customQuestions: z.array(customQuestionSchema).max(200).optional(),
  saveToBank: z.boolean().optional().default(false),
});

export async function GET() {
  try {
    const { user } = await requireAuth({ check: canAccessExams });
    const isMgr = canViewExamsManagement(user.role);

    if (isMgr) {
      const sessions = await prisma.examSession.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        include: {
          createdBy: { select: { fullName: true, employeeCode: true } },
          participants: {
            include: { user: { select: { id: true, employeeCode: true, fullName: true, currentLevel: true } } },
          },
          _count: { select: { participants: true, attempts: true } },
        },
      });
      return NextResponse.json({ sessions });
    }

    // Technician: only assigned sessions (NEVER expose accessPin!)
    const sessions = await prisma.examSession.findMany({
      where: {
        deletedAt: null,
        participants: { some: { userId: user.id } },
        OR: [{ status: "OPEN" }, { attempts: { some: { userId: user.id, deletedAt: null } } }],
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        title: true,
        level: true,
        durationMinutes: true,
        questionCount: true,
        passScore: true,
        maxAttempts: true,
        status: true,
        startsAt: true,
        endsAt: true,
        accessPin: true,
        note: true,
        attempts: {
          where: { userId: user.id, deletedAt: null },
          orderBy: { attemptNumber: "desc" },
          select: {
            id: true,
            attemptNumber: true,
            status: true,
            score: true,
            correctCount: true,
            totalQuestions: true,
            passed: true,
            startedAt: true,
            expiresAt: true,
            submittedAt: true,
          },
        },
      },
    });

    const sanitized = sessions.map(({ accessPin, ...rest }) => ({
      ...rest,
      requiresPin: Boolean(accessPin),
    }));

    return NextResponse.json({ sessions: sanitized });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireAuth({ check: canManageExams });
    const parsed = createSessionSchema.parse(await request.json());

    const hasCustomQuestions = Array.isArray(parsed.customQuestions) && parsed.customQuestions.length > 0;
    let effectiveCount = parsed.questionCount;
    let customSnapshots: QuestionSnapshot[] | null = null;

    if (hasCustomQuestions) {
      const categories = await prisma.examCategory.findMany({ orderBy: { sortOrder: "asc" } });
      const catMap = new Map(categories.map((c) => [c.code.toUpperCase(), c]));
      const fallbackCat = catMap.get("DONG_CO") ?? categories[0] ?? { code: "DONG_CO", name: "Động cơ & Hệ thống nhiên liệu" };

      customSnapshots = parsed.customQuestions!.map((q, idx) => {
        const pickedCat = (q.categoryCode ? catMap.get(q.categoryCode.toUpperCase()) : undefined) ?? fallbackCat;
        return {
          code: `FILE-${String(idx + 1).padStart(2, "0")}`,
          level: parsed.level,
          categoryCode: pickedCat.code,
          categoryName: pickedCat.name,
          sectionTitle: parsed.sourceFilename ?? parsed.title,
          question: q.question,
          options: { A: q.optionA, B: q.optionB, C: q.optionC, D: q.optionD },
          correctAnswer: q.correctAnswer,
          explanation: q.explanation ?? null,
        };
      });
      effectiveCount =
        parsed.selectionMode === "ALL"
          ? customSnapshots.length
          : Math.min(parsed.questionCount, customSnapshots.length);
    } else {
      const availableCount = await prisma.examQuestion.count({
        where: { level: parsed.level, deletedAt: null },
      });
      if (availableCount === 0) {
        throw new ApiError(`Ngân hàng câu hỏi Bậc ${parsed.level} hiện chưa có câu nào. Vui lòng thêm hoặc tải file đề thi.`, 400);
      }
      effectiveCount =
        parsed.selectionMode === "ALL" ? availableCount : Math.min(parsed.questionCount, availableCount);
    }

    const uniqueParticipants = Array.from(new Set(parsed.participantIds));

    const created = await prisma.$transaction(async (tx) => {
      if (hasCustomQuestions && parsed.saveToBank && customSnapshots) {
        const batchTag = crypto.randomBytes(2).toString("hex").toUpperCase();
        for (let i = 0; i < customSnapshots.length; i++) {
          const snap = customSnapshots[i]!;
          await tx.examQuestion.create({
            data: {
              code: `FILE-B${parsed.level}-${batchTag}-${String(i + 1).padStart(2, "0")}`,
              level: parsed.level,
              sourceNumber: i + 1,
              categoryCode: snap.categoryCode,
              sectionTitle: parsed.sourceFilename ?? parsed.title,
              question: snap.question,
              optionA: snap.options.A,
              optionB: snap.options.B,
              optionC: snap.options.C,
              optionD: snap.options.D,
              correctAnswer: snap.correctAnswer,
              explanation: snap.explanation,
            },
          });
        }
      }

      const session = await tx.examSession.create({
        data: {
          title: parsed.title,
          level: parsed.level,
          durationMinutes: parsed.durationMinutes,
          questionCount: effectiveCount,
          selectionMode: parsed.selectionMode,
          passScore: parsed.passScore,
          shuffleQuestions: parsed.shuffleQuestions,
          shuffleOptions: parsed.shuffleOptions,
          showExplanationAfterSubmit: parsed.showExplanationAfterSubmit,
          trackTabSwitches: parsed.trackTabSwitches,
          accessPin: parsed.accessPin ? parsed.accessPin.trim() || null : null,
          maxAttempts: parsed.maxAttempts,
          startsAt: parsed.startsAt ? new Date(parsed.startsAt) : null,
          endsAt: parsed.endsAt ? new Date(parsed.endsAt) : null,
          status: parsed.status,
          note: parsed.note || null,
          sourceFilename: parsed.sourceFilename ?? null,
          customQuestionsJson: customSnapshots
            ? (customSnapshots as unknown as Prisma.InputJsonValue)
            : undefined,
          createdById: user.id,
          participants: {
            create: uniqueParticipants.map((uid) => ({ userId: uid })),
          },
        },
        include: {
          _count: { select: { participants: true, attempts: true } },
        },
      });
      await writeAuditLog(tx, {
        actorId: user.id,
        action: "CREATE",
        entityType: "ExamSession",
        entityId: session.id,
        after: {
          title: session.title,
          level: session.level,
          questionCount: session.questionCount,
          sourceFilename: session.sourceFilename,
          savedToBank: Boolean(hasCustomQuestions && parsed.saveToBank),
          participants: uniqueParticipants.length,
          status: session.status,
        },
        ipAddress: getClientIp(request.headers),
      });
      return session;
    });

    return NextResponse.json({ session: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
