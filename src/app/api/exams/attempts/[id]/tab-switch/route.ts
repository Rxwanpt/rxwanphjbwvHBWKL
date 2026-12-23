import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError, requireAuth } from "@/lib/auth";
import { isDirectorOrAdmin } from "@/lib/rbac";
import type { ExamConfigSnapshot } from "@/lib/exam-service";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth();
    const { id } = await context.params;
    const attempt = await prisma.examAttempt.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, userId: true, status: true, configSnapshotJson: true },
    });
    if (!attempt) throw new ApiError("Không tìm thấy bài thi.", 404);
    if (attempt.userId !== user.id && !isDirectorOrAdmin(user.role)) throw new ApiError("Forbidden", 403);
    const config = attempt.configSnapshotJson as unknown as ExamConfigSnapshot;
    if (attempt.status !== "IN_PROGRESS" || !config.trackTabSwitches) {
      return NextResponse.json({ ok: true });
    }
    const updated = await prisma.examAttempt.update({
      where: { id },
      data: { tabSwitchCount: { increment: 1 } },
      select: { tabSwitchCount: true },
    });
    return NextResponse.json({ tabSwitchCount: updated.tabSwitchCount });
  } catch (err) {
    return handleApiError(err);
  }
}
