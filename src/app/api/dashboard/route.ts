import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { NON_SYSTEM_USER_WHERE, handleApiError, requireAuth } from "@/lib/auth";
import { isManagerView } from "@/lib/rbac";
import { getCurrentPeriod, round2 } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireAuth();
    const { searchParams } = new URL(request.url);
    const current = getCurrentPeriod();
    const year = Number(searchParams.get("year") ?? current.year);
    const month = Number(searchParams.get("month") ?? current.month);

    if (isManagerView(user.role)) {
      const [
        totalEmployees,
        activeTechs,
        kpiSheets,
        kpiTemplates,
        laborEvals,
        openWarningsCount,
        openExamSessions,
        skills,
        skillProgress,
        passedAttempts,
        period,
      ] = await Promise.all([
        prisma.user.count({ where: { ...NON_SYSTEM_USER_WHERE, deletedAt: null, status: "ACTIVE" } }),
        prisma.user.findMany({
          where: { ...NON_SYSTEM_USER_WHERE, deletedAt: null, status: "ACTIVE", OR: [{ role: "TECHNICIAN" }, { positionCode: "KTV" }] },
          select: { id: true, employeeCode: true, fullName: true, currentLevel: true, lastPromotedAt: true },
        }),
        prisma.kpiSheet.findMany({
          where: { periodYear: year, periodMonth: month, deletedAt: null },
          include: {
            user: { select: { id: true, employeeCode: true, fullName: true, positionCode: true, position: { select: { title: true } } } },
          },
        }),
        prisma.kpiTemplate.findMany({
          where: { isActive: true },
          include: { indicators: { where: { isActive: true }, select: { weightPct: true } } },
        }),
        prisma.laborEvaluation.findMany({
          where: { periodYear: year, periodMonth: month, deletedAt: null },
          select: { status: true, managerRatingCode: true, managerFinalScore: true },
        }),
        prisma.dataWarning.count({ where: { status: "NEEDS_ADMIN_REVIEW", resolvedAt: null } }),
        prisma.examSession.count({ where: { status: "OPEN", deletedAt: null } }),
        prisma.skillItem.findMany({ select: { id: true, level: true } }),
        prisma.userSkillProgress.findMany({
          where: { status: "ACHIEVED" },
          select: { userId: true, skillId: true },
        }),
        prisma.examAttempt.findMany({
          where: { passed: true, deletedAt: null },
          select: { userId: true, session: { select: { level: true } }, score: true },
        }),
        prisma.evaluationPeriod.findUnique({ where: { year_month: { year, month } } }),
      ]);

      // KPI average by department (templateCode)
      const deptMap = new Map<string, { code: string; name: string; scores: number[] }>();
      for (const s of kpiSheets) {
        if (s.totalScore === null) continue;
        const entry = deptMap.get(s.templateCode) ?? { code: s.templateCode, name: s.templateName, scores: [] };
        entry.scores.push(s.totalScore);
        deptMap.set(s.templateCode, entry);
      }
      const kpiByDepartment = Array.from(deptMap.values()).map((d) => ({
        code: d.code,
        name: d.name,
        avgScore: round2(d.scores.reduce((a, b) => a + b, 0) / d.scores.length),
        count: d.scores.length,
      }));

      let kpiPassOrExceed = 0;
      let kpiNeedsImprovement = 0;
      let kpiFailed = 0;
      let kpiUnentered = 0;
      const lowKpiAlerts: Array<{
        sheetId: string;
        userId: string;
        employeeCode: string;
        fullName: string;
        department: string;
        score: number;
      }> = [];

      for (const s of kpiSheets) {
        if (s.totalScore === null) {
          kpiUnentered++;
        } else if (s.totalScore >= 95) {
          kpiPassOrExceed++;
        } else if (s.totalScore >= 80) {
          kpiNeedsImprovement++;
        } else {
          kpiFailed++;
          lowKpiAlerts.push({
            sheetId: s.id,
            userId: s.user.id,
            employeeCode: s.user.employeeCode,
            fullName: s.user.fullName,
            department: s.templateName,
            score: s.totalScore,
          });
        }
      }

      const laborCounts = {
        DRAFT: 0,
        SELF_SUBMITTED: 0,
        MANAGER_REVIEWED: 0,
        HR_APPROVED: 0,
        PUBLISHED: 0,
      };
      for (const e of laborEvals) {
        laborCounts[e.status] = (laborCounts[e.status] ?? 0) + 1;
      }

      // Technicians eligible for promotion (currentLevel < 5, next-level checklist >= 80% OR passed next-level exam)
      const achievedByUser = new Map<string, Set<string>>();
      for (const p of skillProgress) {
        const set = achievedByUser.get(p.userId) ?? new Set();
        set.add(p.skillId);
        achievedByUser.set(p.userId, set);
      }
      const skillsByLv = new Map<number, string[]>();
      for (const sk of skills) {
        const arr = skillsByLv.get(sk.level) ?? [];
        arr.push(sk.id);
        skillsByLv.set(sk.level, arr);
      }
      const passedByUserLv = new Set(passedAttempts.map((a) => `${a.userId}:${a.session.level}`));

      const eligibleForPromotion = activeTechs
        .map((t) => {
          const cur = t.currentLevel ?? 1;
          if (cur >= 5) return null;
          const next = cur + 1;
          const lvSkills = skillsByLv.get(next) ?? [];
          const achievedSet = achievedByUser.get(t.id) ?? new Set();
          const done = lvSkills.filter((id) => achievedSet.has(id)).length;
          const pct = lvSkills.length > 0 ? Math.round((done / lvSkills.length) * 100) : 0;
          const passedExam = passedByUserLv.has(`${t.id}:${next}`);
          if (pct >= 80 || passedExam) {
            return {
              userId: t.id,
              employeeCode: t.employeeCode,
              fullName: t.fullName,
              currentLevel: cur,
              nextLevel: next,
              checklistPct: pct,
              passedExam,
            };
          }
          return null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const weightWarnings = kpiTemplates
        .map((t) => ({
          code: t.code,
          name: t.positionName,
          sumPct: round2(t.indicators.reduce((s, i) => s + i.weightPct, 0)),
        }))
        .filter((t) => Math.abs(t.sumPct - 100) > 0.01);

      // Trailing 12-month KPI average trend ending at (year, month)
      const trendSlots: Array<{ year: number; month: number; label: string }> = [];
      for (let offset = 11; offset >= 0; offset--) {
        const d = new Date(year, month - 1 - offset, 1);
        trendSlots.push({
          year: d.getFullYear(),
          month: d.getMonth() + 1,
          label: `T${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getFullYear()).slice(-2)}`,
        });
      }
      const trendSheets = await prisma.kpiSheet.findMany({
        where: {
          deletedAt: null,
          totalScore: { not: null },
          OR: trendSlots.map((s) => ({ periodYear: s.year, periodMonth: s.month })),
        },
        select: { periodYear: true, periodMonth: true, totalScore: true },
      });
      const trendMap = new Map<string, number[]>();
      for (const s of trendSheets) {
        if (s.totalScore === null) continue;
        const k = `${s.periodYear}-${s.periodMonth}`;
        const arr = trendMap.get(k) ?? [];
        arr.push(s.totalScore);
        trendMap.set(k, arr);
      }
      const kpiTrend12m = trendSlots.map((slot) => {
        const arr = trendMap.get(`${slot.year}-${slot.month}`) ?? [];
        return {
          label: slot.label,
          avgScore: arr.length > 0 ? round2(arr.reduce((a, b) => a + b, 0) / arr.length) : null,
          count: arr.length,
        };
      });

      return NextResponse.json({
        mode: "MANAGER",
        period: { year, month, status: period?.status ?? "OPEN" },
        summary: {
          totalEmployees,
          totalTechnicians: activeTechs.length,
          openExamSessions,
          openWarningsCount,
          kpiPassOrExceed,
          kpiNeedsImprovement,
          kpiFailed,
          kpiUnentered,
        },
        kpiByDepartment,
        kpiTrend12m,
        lowKpiAlerts: lowKpiAlerts.sort((a, b) => a.score - b.score),
        laborCounts,
        laborTotal: laborEvals.length,
        eligibleForPromotion,
        weightWarnings,
      });
    }

    // Personal dashboard (TECHNICIAN / STAFF)
    const curLevel = user.currentLevel ?? 1;
    const nextLevel = user.role === "TECHNICIAN" && curLevel < 5 ? curLevel + 1 : curLevel;

    const [
      pendingSessions,
      nextLevelSkills,
      achievedSkills,
      latestKpi,
      currentLabor,
      myJd,
    ] = await Promise.all([
      user.role === "TECHNICIAN"
        ? prisma.examSessionParticipant.findMany({
            where: {
              userId: user.id,
              session: { status: "OPEN", deletedAt: null },
            },
            include: {
              session: {
                select: {
                  id: true,
                  title: true,
                  level: true,
                  durationMinutes: true,
                  questionCount: true,
                  maxAttempts: true,
                  accessPin: true,
                  attempts: {
                    where: { userId: user.id, deletedAt: null },
                    select: { id: true, status: true, score: true },
                  },
                },
              },
            },
          })
        : Promise.resolve([]),
      user.role === "TECHNICIAN"
        ? prisma.skillItem.findMany({ where: { level: nextLevel }, select: { id: true } })
        : Promise.resolve([]),
      user.role === "TECHNICIAN"
        ? prisma.userSkillProgress.findMany({
            where: { userId: user.id, status: "ACHIEVED", skill: { level: nextLevel } },
            select: { skillId: true },
          })
        : Promise.resolve([]),
      prisma.kpiSheet.findFirst({
        where: { userId: user.id, deletedAt: null },
        orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
        select: { id: true, periodYear: true, periodMonth: true, totalScore: true, ratingLabel: true, ratingCode: true, status: true },
      }),
      prisma.laborEvaluation.findUnique({
        where: { userId_periodYear_periodMonth: { userId: user.id, periodYear: year, periodMonth: month } },
        select: { id: true, status: true, selfFinalScore: true, managerFinalScore: true, managerRatingLabel: true, deletedAt: true },
      }),
      user.positionCode
        ? prisma.jobDescription.findFirst({
            where: { code: user.positionCode, deletedAt: null },
            select: { id: true, code: true, title: true, version: true },
          })
        : Promise.resolve(null),
    ]);

    const jdAck = myJd
      ? await prisma.jobDescriptionAck.findUnique({
          where: { jobDescriptionId_version_userId: { jobDescriptionId: myJd.id, version: myJd.version, userId: user.id } },
        })
      : null;

    return NextResponse.json({
      mode: "PERSONAL",
      period: { year, month },
      pendingExams: pendingSessions
        .map((p) => ({
          id: p.session.id,
          title: p.session.title,
          level: p.session.level,
          durationMinutes: p.session.durationMinutes,
          questionCount: p.session.questionCount,
          requiresPin: Boolean(p.session.accessPin),
          attemptsUsed: p.session.attempts.length,
          maxAttempts: p.session.maxAttempts,
          inProgressAttemptId: p.session.attempts.find((a) => a.status === "IN_PROGRESS")?.id ?? null,
        }))
        .filter((s) => s.inProgressAttemptId !== null || s.attemptsUsed < s.maxAttempts),
      skillProgress:
        user.role === "TECHNICIAN"
          ? {
              currentLevel: curLevel,
              targetLevel: nextLevel,
              total: nextLevelSkills.length,
              achieved: achievedSkills.length,
              pct: nextLevelSkills.length > 0 ? Math.round((achievedSkills.length / nextLevelSkills.length) * 100) : 0,
            }
          : null,
      latestKpi,
      currentLabor: currentLabor && !currentLabor.deletedAt ? currentLabor : null,
      unreadJd: myJd && !jdAck ? myJd : null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
