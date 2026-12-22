import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { NON_SYSTEM_USER_WHERE, handleApiError, requireAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export interface TrashItem {
  entityType: string;
  id: string;
  label: string;
  detail: string;
  deletedAt: Date;
}

export async function GET() {
  try {
    await requireAuth({ roles: ["ADMIN", "DIRECTOR"] });

    const [users, questions, sessions, attempts, rounds, kpis, labors, bonuses, funds, jds] = await Promise.all([
      prisma.user.findMany({ where: { ...NON_SYSTEM_USER_WHERE, deletedAt: { not: null }, archivedAt: null }, select: { id: true, fullName: true, phone: true, deletedAt: true } }),
      prisma.examQuestion.findMany({ where: { deletedAt: { not: null }, archivedAt: null }, select: { id: true, code: true, question: true, level: true, deletedAt: true } }),
      prisma.examSession.findMany({ where: { deletedAt: { not: null }, archivedAt: null }, select: { id: true, title: true, level: true, deletedAt: true } }),
      prisma.examAttempt.findMany({ where: { deletedAt: { not: null }, archivedAt: null }, select: { id: true, score: true, user: { select: { fullName: true } }, deletedAt: true } }),
      prisma.practicalAssessmentRound.findMany({ where: { deletedAt: { not: null }, archivedAt: null }, select: { id: true, title: true, user: { select: { fullName: true } }, deletedAt: true } }),
      prisma.kpiSheet.findMany({ where: { deletedAt: { not: null }, archivedAt: null }, select: { id: true, periodYear: true, periodMonth: true, templateCode: true, user: { select: { fullName: true } }, deletedAt: true } }),
      prisma.laborEvaluation.findMany({ where: { deletedAt: { not: null }, archivedAt: null }, select: { id: true, periodYear: true, periodMonth: true, user: { select: { fullName: true } }, deletedAt: true } }),
      prisma.bonusSheet.findMany({ where: { deletedAt: { not: null }, archivedAt: null }, select: { id: true, periodYear: true, periodMonth: true, deletedAt: true } }),
      prisma.yearEndFundLedger.findMany({ where: { deletedAt: { not: null }, archivedAt: null, bonusSheetId: null }, select: { id: true, description: true, amount: true, deletedAt: true } }),
      prisma.jobDescription.findMany({ where: { deletedAt: { not: null }, archivedAt: null }, select: { id: true, code: true, title: true, deletedAt: true } }),
    ]);

    const items: TrashItem[] = [
      ...users.map((u) => ({ entityType: "User", id: u.id, label: u.fullName, detail: u.phone ? `Nhân sự · ${u.phone}` : "Nhân sự", deletedAt: u.deletedAt! })),
      ...questions.map((q) => ({ entityType: "ExamQuestion", id: q.id, label: `${q.code} (B${q.level})`, detail: q.question.slice(0, 80), deletedAt: q.deletedAt! })),
      ...sessions.map((s) => ({ entityType: "ExamSession", id: s.id, label: s.title, detail: `Đợt thi Bậc ${s.level}`, deletedAt: s.deletedAt! })),
      ...attempts.map((a) => ({ entityType: "ExamAttempt", id: a.id, label: `Bài thi — ${a.user.fullName}`, detail: `Điểm: ${a.score ?? "—"}`, deletedAt: a.deletedAt! })),
      ...rounds.map((r) => ({ entityType: "PracticalAssessmentRound", id: r.id, label: r.title, detail: `KTV: ${r.user.fullName}`, deletedAt: r.deletedAt! })),
      ...kpis.map((k) => ({ entityType: "KpiSheet", id: k.id, label: `KPI — ${k.user.fullName}`, detail: `T${k.periodMonth}/${k.periodYear} (${k.templateCode})`, deletedAt: k.deletedAt! })),
      ...labors.map((l) => ({ entityType: "LaborEvaluation", id: l.id, label: `Bình xét — ${l.user.fullName}`, detail: `T${l.periodMonth}/${l.periodYear}`, deletedAt: l.deletedAt! })),
      ...bonuses.map((b) => ({ entityType: "BonusSheet", id: b.id, label: `Bảng thưởng T${b.periodMonth}/${b.periodYear}`, detail: "Thưởng doanh số", deletedAt: b.deletedAt! })),
      ...funds.map((f) => ({ entityType: "YearEndFundLedger", id: f.id, label: f.description.slice(0, 60), detail: `Quỹ cuối năm (${f.amount})`, deletedAt: f.deletedAt! })),
      ...jds.map((j) => ({ entityType: "JobDescription", id: j.id, label: `${j.code} — ${j.title}`, detail: "Mô tả công việc", deletedAt: j.deletedAt! })),
    ].sort((a, b) => b.deletedAt.getTime() - a.deletedAt.getTime());

    return NextResponse.json({ items });
  } catch (err) {
    return handleApiError(err);
  }
}
