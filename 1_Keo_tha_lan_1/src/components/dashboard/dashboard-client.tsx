"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  Users,
  Wrench,
  ClipboardCheck,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
  Award,
  ArrowRight,
  FileText,
  Scale,
  CheckCircle2,
  Clock,
  Loader2,
  BarChart3,
  LineChart as LineChartIcon,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
  Cell,
} from "recharts";
import type { SessionUser } from "@/lib/auth";
import { formatPeriodLabel } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { usePeriod } from "@/components/shared/period-context";
import { toast } from "sonner";

interface ManagerDashboard {
  mode: "MANAGER";
  period: { year: number; month: number; status: "OPEN" | "LOCKED" };
  summary: {
    totalEmployees: number;
    totalTechnicians: number;
    openExamSessions: number;
    openWarningsCount: number;
    kpiPassOrExceed: number;
    kpiNeedsImprovement: number;
    kpiFailed: number;
    kpiUnentered: number;
  };
  kpiByDepartment: Array<{ code: string; name: string; avgScore: number; count: number }>;
  kpiTrend12m?: Array<{ label: string; avgScore: number | null; count: number }>;
  lowKpiAlerts: Array<{
    sheetId: string;
    userId: string;
    employeeCode: string;
    fullName: string;
    department: string;
    score: number;
  }>;
  laborCounts: {
    DRAFT: number;
    SELF_SUBMITTED: number;
    MANAGER_REVIEWED: number;
    HR_APPROVED: number;
    PUBLISHED: number;
  };
  laborTotal: number;
  eligibleForPromotion: Array<{
    userId: string;
    employeeCode: string;
    fullName: string;
    currentLevel: number;
    nextLevel: number;
    checklistPct: number;
    passedExam: boolean;
  }>;
  weightWarnings: Array<{ code: string; name: string; sumPct: number }>;
}

interface PersonalDashboard {
  mode: "PERSONAL";
  period: { year: number; month: number };
  pendingExams: Array<{
    id: string;
    title: string;
    level: number;
    durationMinutes: number;
    questionCount: number;
    requiresPin: boolean;
    attemptsUsed: number;
    maxAttempts: number;
    inProgressAttemptId: string | null;
  }>;
  skillProgress: {
    currentLevel: number;
    targetLevel: number;
    total: number;
    achieved: number;
    pct: number;
  } | null;
  latestKpi: {
    id: string;
    periodYear: number;
    periodMonth: number;
    totalScore: number | null;
    ratingLabel: string | null;
    ratingCode: string | null;
    status: string;
  } | null;
  currentLabor: {
    id: string;
    status: string;
    selfFinalScore: number;
    managerFinalScore: number | null;
    managerRatingLabel: string | null;
  } | null;
  unreadJd: { id: string; code: string; title: string; version: number } | null;
}

const LABOR_STATUS_VI: Record<string, string> = {
  DRAFT: "Nháp",
  SELF_SUBMITTED: "B1 · Chờ Quản đốc",
  MANAGER_REVIEWED: "B2 · Chờ TCHC/GĐ",
  HR_APPROVED: "B3 · Chờ công bố",
  PUBLISHED: "B4 · Đã công bố",
};

function getBarColor(score: number): string {
  if (score >= 100) return "#059669";
  if (score >= 95) return "#22206E";
  if (score >= 80) return "#B45309";
  return "#BE123C";
}

export function DashboardClient({ user, forbidden }: { user: SessionUser; forbidden?: boolean }) {
  const { year, month, setLocked } = usePeriod();
  const [data, setData] = useState<ManagerDashboard | PersonalDashboard | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    async (y: number, m: number) => {
      setLoading(true);
      try {
        const res = await fetch(`/api/dashboard?year=${y}&month=${m}`, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Lỗi tải dữ liệu");
        setData(json);
        setLocked(json.mode === "MANAGER" ? json.period?.status === "LOCKED" : undefined);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Không thể tải tổng quan");
      } finally {
        setLoading(false);
      }
    },
    [setLocked]
  );

  useEffect(() => {
    void load(year, month);
  }, [year, month, load]);

  if (loading && !data) {
    return (
      <div className="flex min-h-[260px] items-center justify-center text-sm text-slate-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Đang tải tổng quan...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {forbidden && (
        <Alert variant="destructive" className="py-2.5">
          <AlertTitle className="text-sm">Không đủ quyền truy cập</AlertTitle>
          <AlertDescription className="text-xs">Trang này không thuộc phạm vi vai trò của bạn.</AlertDescription>
        </Alert>
      )}

      {data?.mode === "MANAGER" && (() => {
        const hasDeptKpi = data.kpiByDepartment.length > 0;
        const hasTrend = (data.kpiTrend12m ?? []).some((d) => d.avgScore !== null);
        const needsImprove = data.summary.kpiNeedsImprovement + data.summary.kpiFailed;

        return (
          <>
            {(data.summary.openWarningsCount > 0 || data.weightWarnings.length > 0) &&
              (user.role === "ADMIN" || user.role === "DIRECTOR") && (
                <Link
                  href="/settings?tab=warnings"
                  className="flex items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-950 transition-colors hover:bg-amber-50"
                >
                  <span className="flex items-center gap-2 truncate font-medium">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                    <span className="truncate">
                      {data.summary.openWarningsCount} mục dữ liệu gốc cần rà soát
                      {data.weightWarnings.length > 0 &&
                        ` · KPI ≠ 100%: ${data.weightWarnings.map((w) => `${w.code} ${w.sumPct}%`).join(", ")}`}
                    </span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-amber-900">
                    Rà soát <ArrowRight className="h-3 w-3" />
                  </span>
                </Link>
              )}

            {data.summary.totalEmployees === 0 && (user.role === "ADMIN" || user.role === "DIRECTOR" || user.role === "HR_ACCOUNTING") && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-indigo-200/70 bg-[#EEF0FA]/70 px-4 py-2.5 text-xs text-slate-700">
                <span className="font-semibold text-[#1E1B6B]">Bắt đầu nhanh:</span>
                <Link href="/employees" className="font-medium text-slate-800 hover:text-[#22206E] hover:underline">
                  1. Thêm nhân sự
                </Link>
                <span className="text-slate-400">→</span>
                <Link href="/kpi" className="font-medium text-slate-800 hover:text-[#22206E] hover:underline">
                  2. Tạo KPI tháng
                </Link>
                <span className="text-slate-400">→</span>
                <Link href="/labor" className="font-medium text-slate-800 hover:text-[#22206E] hover:underline">
                  3. Bình xét &amp; thi tay nghề
                </Link>
              </div>
            )}

            {/* 4 KPI Summary Cards */}
            <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
              <Link href="/employees" className="group block">
                <Card className="h-full transition-colors group-hover:border-slate-300">
                  <CardContent className="flex items-start justify-between p-4">
                    <div>
                      <p className="text-xs font-medium text-slate-500">Nhân sự</p>
                      <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">
                        {data.summary.totalEmployees}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">{data.summary.totalTechnicians} kỹ thuật viên</p>
                    </div>
                    <span className="rounded-lg bg-slate-100 p-2 text-slate-600">
                      <Users className="h-4 w-4" />
                    </span>
                  </CardContent>
                </Card>
              </Link>

              <Link href="/kpi" className="group block">
                <Card className="h-full transition-colors group-hover:border-emerald-300/80">
                  <CardContent className="flex items-start justify-between p-4">
                    <div>
                      <p className="text-xs font-medium text-slate-500">KPI Đạt / Vượt</p>
                      <p className="mt-1.5 text-2xl font-bold tabular-nums text-emerald-700">
                        {data.summary.kpiPassOrExceed}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">Ngưỡng ≥ 95%</p>
                    </div>
                    <span className="rounded-lg bg-emerald-50 p-2 text-emerald-700">
                      <TrendingUp className="h-4 w-4" />
                    </span>
                  </CardContent>
                </Card>
              </Link>

              <Link href="/kpi" className="group block">
                <Card className="h-full transition-colors group-hover:border-rose-300/80">
                  <CardContent className="flex items-start justify-between p-4">
                    <div>
                      <p className="text-xs font-medium text-slate-500">KPI Cần cải thiện</p>
                      <p
                        className={`mt-1.5 text-2xl font-bold tabular-nums ${
                          needsImprove > 0 ? "text-rose-700" : "text-slate-900"
                        }`}
                      >
                        {needsImprove}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {data.summary.kpiFailed} dưới 80% · {data.summary.kpiUnentered} chưa nhập
                      </p>
                    </div>
                    <span className="rounded-lg bg-rose-50 p-2 text-rose-700">
                      <TrendingDown className="h-4 w-4" />
                    </span>
                  </CardContent>
                </Card>
              </Link>

              <Link href="/exams" className="group block">
                <Card className="h-full transition-colors group-hover:border-indigo-300/80">
                  <CardContent className="flex items-start justify-between p-4">
                    <div>
                      <p className="text-xs font-medium text-slate-500">Đợt thi đang mở</p>
                      <p className="mt-1.5 text-2xl font-bold tabular-nums text-[#22206E]">
                        {data.summary.openExamSessions}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {data.eligibleForPromotion.length} KTV đủ xét bậc
                      </p>
                    </div>
                    <span className="rounded-lg bg-[#EEF0FA] p-2 text-[#22206E]">
                      <ClipboardCheck className="h-4 w-4" />
                    </span>
                  </CardContent>
                </Card>
              </Link>
            </div>

            {/* 2 KPI Charts — always visible */}
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                  <CardTitle>KPI trung bình theo bộ phận</CardTitle>
                  <Link href="/kpi" className="text-xs font-medium text-primary hover:underline">
                    Xem KPI
                  </Link>
                </CardHeader>
                <CardContent>
                  {!hasDeptKpi ? (
                    <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-lg bg-slate-50/80 text-center">
                      <BarChart3 className="h-6 w-6 text-slate-300" />
                      <p className="text-xs text-slate-500">
                        Chưa có phiếu KPI nhập điểm {formatPeriodLabel(year, month)}.
                      </p>
                      <Button variant="outline" size="sm" asChild>
                        <Link href="/kpi">Tạo phiếu KPI hàng loạt</Link>
                      </Button>
                    </div>
                  ) : (
                    <div className="h-56 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data.kpiByDepartment} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#eceff3" vertical={false} />
                          <XAxis dataKey="code" tick={{ fontSize: 12, fill: "#475569" }} axisLine={false} tickLine={false} />
                          <YAxis domain={[0, 120]} tick={{ fontSize: 11, fill: "#64748b" }} unit="%" axisLine={false} tickLine={false} />
                          <Tooltip
                            formatter={(val: number) => [`${val.toFixed(1)}%`, "Điểm TB"]}
                            labelFormatter={(label) => {
                              const found = data.kpiByDepartment.find((d) => d.code === label);
                              return found ? `${found.name} (${found.count} phiếu)` : label;
                            }}
                          />
                          <ReferenceLine y={80} stroke="#BE123C" strokeDasharray="3 3" strokeOpacity={0.55} />
                          <ReferenceLine y={95} stroke="#22206E" strokeDasharray="3 3" strokeOpacity={0.55} />
                          <ReferenceLine y={100} stroke="#059669" strokeDasharray="3 3" strokeOpacity={0.55} />
                          <Bar dataKey="avgScore" radius={[5, 5, 0, 0]} maxBarSize={44}>
                            {data.kpiByDepartment.map((entry) => (
                              <Cell key={entry.code} fill={getBarColor(entry.avgScore)} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                  <CardTitle>Xu hướng KPI 12 tháng</CardTitle>
                  <span className="text-xs text-slate-400">Đến T{String(month).padStart(2, "0")}/{year}</span>
                </CardHeader>
                <CardContent>
                  {!hasTrend ? (
                    <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-lg bg-slate-50/80 text-center">
                      <LineChartIcon className="h-6 w-6 text-slate-300" />
                      <p className="text-xs text-slate-500">Chưa có dữ liệu KPI trong 12 tháng gần nhất.</p>
                    </div>
                  ) : (
                    <div className="h-56 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={data.kpiTrend12m} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#eceff3" vertical={false} />
                          <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#475569" }} axisLine={false} tickLine={false} />
                          <YAxis domain={[0, 120]} tick={{ fontSize: 11, fill: "#64748b" }} unit="%" axisLine={false} tickLine={false} />
                          <Tooltip
                            formatter={(val: number, _name: string, props: { payload?: { count?: number } }) => [
                              `${val.toFixed(1)}% (${props.payload?.count ?? 0} phiếu)`,
                              "KPI TB xưởng",
                            ]}
                          />
                          <ReferenceLine y={80} stroke="#BE123C" strokeDasharray="3 3" strokeOpacity={0.55} />
                          <ReferenceLine y={95} stroke="#22206E" strokeDasharray="3 3" strokeOpacity={0.55} />
                          <ReferenceLine y={100} stroke="#059669" strokeDasharray="3 3" strokeOpacity={0.55} />
                          <Line
                            type="monotone"
                            dataKey="avgScore"
                            stroke="#22206E"
                            strokeWidth={2}
                            dot={{ r: 3.5, fill: "#22206E", strokeWidth: 0 }}
                            activeDot={{ r: 5 }}
                            connectNulls
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* 3 Operational Cards — always visible */}
            <div className="grid gap-4 lg:grid-cols-3">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2.5">
                  <CardTitle>Tiến độ bình xét ({data.laborTotal})</CardTitle>
                  <Link href="/labor" className="text-xs font-medium text-primary hover:underline">
                    Mở
                  </Link>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {[
                    { key: "DRAFT", label: "Nháp", color: "bg-slate-400" },
                    { key: "SELF_SUBMITTED", label: "B1 · Đã tự chấm", color: "bg-indigo-300" },
                    { key: "MANAGER_REVIEWED", label: "B2 · Quản đốc duyệt", color: "bg-indigo-500" },
                    { key: "HR_APPROVED", label: "B3 · TCHC/GĐ duyệt", color: "bg-[#22206E]" },
                    { key: "PUBLISHED", label: "B4 · Đã công bố", color: "bg-emerald-600" },
                  ].map((step) => {
                    const count = data.laborCounts[step.key as keyof typeof data.laborCounts] ?? 0;
                    const pct = data.laborTotal > 0 ? Math.round((count / data.laborTotal) * 100) : 0;
                    return (
                      <div key={step.key} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-slate-600">{step.label}</span>
                          <span className="tabular-nums font-medium text-slate-800">
                            {count} <span className="font-normal text-slate-400">({pct}%)</span>
                          </span>
                        </div>
                        <Progress value={pct} indicatorClassName={step.color} />
                      </div>
                    );
                  })}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2.5">
                  <CardTitle className="flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-700" />
                    Nhân sự KPI dưới 80%
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {data.lowKpiAlerts.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-400">Không có nhân sự KPI dưới 80%.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {data.lowKpiAlerts.map((item, idx) => (
                        <Link
                          key={item.sheetId}
                          href={`/kpi?sheetId=${item.sheetId}&year=${year}&month=${month}`}
                          className="flex items-center justify-between gap-2 py-2 text-[13px] transition-colors hover:bg-slate-50"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="w-5 shrink-0 text-center text-xs tabular-nums text-slate-400">{idx + 1}.</span>
                            <div className="min-w-0">
                              <p className="truncate font-medium text-slate-900">{item.fullName}</p>
                              <p className="text-xs text-slate-500">{item.department}</p>
                            </div>
                          </div>
                          <Badge variant="destructive" className="shrink-0 tabular-nums">
                            {item.score.toFixed(1)}%
                          </Badge>
                        </Link>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2.5">
                  <CardTitle className="flex items-center gap-1.5">
                    <Award className="h-3.5 w-3.5 text-[#22206E]" />
                    KTV đủ điều kiện nâng bậc
                  </CardTitle>
                  <Link href="/skills?tab=promotion" className="text-xs font-medium text-primary hover:underline">
                    Xét bậc
                  </Link>
                </CardHeader>
                <CardContent>
                  {data.eligibleForPromotion.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-400">Chưa có KTV đủ điều kiện.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {data.eligibleForPromotion.map((k, idx) => (
                        <Link
                          key={k.userId}
                          href={`/employees/${k.userId}`}
                          className="flex items-center justify-between gap-2 py-2 text-[13px] transition-colors hover:bg-slate-50"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="w-5 shrink-0 text-center text-xs tabular-nums text-slate-400">{idx + 1}.</span>
                            <div className="min-w-0">
                              <p className="truncate font-medium text-slate-900">{k.fullName}</p>
                              <p className="text-xs text-slate-500">
                                Bậc {k.currentLevel} → Bậc {k.nextLevel}
                              </p>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {k.passedExam && <Badge variant="success">Đậu LT</Badge>}
                            <Badge variant="info" className="tabular-nums">
                              {k.checklistPct}%
                            </Badge>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        );
      })()}

      {data?.mode === "PERSONAL" && (
        <div className="space-y-4">
          {data.unreadJd && (
            <Link
              href={`/jd?code=${data.unreadJd.code}`}
              className="flex items-center justify-between gap-2 rounded-xl border border-indigo-200/80 bg-[#EEF0FA]/80 px-4 py-2.5 text-xs text-[#1E1B6B] hover:bg-[#EEF0FA]"
            >
              <span className="flex items-center gap-2 font-medium">
                <FileText className="h-3.5 w-3.5 shrink-0" />
                Cần xác nhận mô tả công việc: {data.unreadJd.title} (v{data.unreadJd.version})
              </span>
              <span className="font-semibold">Xem →</span>
            </Link>
          )}

          <div className="grid gap-3.5 sm:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="flex items-center gap-1.5">
                  <TrendingUp className="h-4 w-4 text-[#22206E]" /> KPI tháng gần nhất
                </CardTitle>
                <Link href="/kpi" className="text-xs font-medium text-primary hover:underline">
                  Chi tiết
                </Link>
              </CardHeader>
              <CardContent>
                {data.latestKpi ? (
                  <div className="flex items-end justify-between">
                    <div>
                      <p className="text-2xl font-bold tabular-nums text-slate-900">
                        {data.latestKpi.totalScore !== null ? `${data.latestKpi.totalScore.toFixed(1)}%` : "Chưa nhập"}
                      </p>
                      <p className="text-xs text-slate-500">
                        {formatPeriodLabel(data.latestKpi.periodYear, data.latestKpi.periodMonth)}
                      </p>
                    </div>
                    <Badge
                      variant={
                        data.latestKpi.ratingCode === "VUOT"
                          ? "success"
                          : data.latestKpi.ratingCode === "DAT"
                          ? "info"
                          : data.latestKpi.ratingCode === "CAN_CAI_THIEN"
                          ? "warning"
                          : data.latestKpi.ratingCode === "KHONG_DAT"
                          ? "destructive"
                          : "secondary"
                      }
                    >
                      {data.latestKpi.ratingLabel ?? "Chưa nhập"}
                    </Badge>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Chưa có phiếu KPI cá nhân.</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="flex items-center gap-1.5">
                  <Scale className="h-4 w-4 text-[#22206E]" /> Bình xét {formatPeriodLabel(year, month)}
                </CardTitle>
                <Link href="/labor" className="text-xs font-medium text-primary hover:underline">
                  Mở phiếu
                </Link>
              </CardHeader>
              <CardContent>
                {data.currentLabor ? (
                  <div className="space-y-1">
                    <p className="text-2xl font-bold tabular-nums text-slate-900">
                      {(data.currentLabor.managerFinalScore ?? data.currentLabor.selfFinalScore).toFixed(1)} / 100đ
                    </p>
                    <p className="flex items-center gap-1.5 text-xs text-slate-600">
                      {data.currentLabor.status === "PUBLISHED" ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Clock className="h-3.5 w-3.5 text-slate-400" />
                      )}
                      {LABOR_STATUS_VI[data.currentLabor.status] ?? data.currentLabor.status}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Chưa tạo phiếu tháng này.</p>
                )}
              </CardContent>
            </Card>

            {data.skillProgress && (
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="flex items-center gap-1.5">
                    <Wrench className="h-4 w-4 text-[#22206E]" /> Kỹ năng Bậc {data.skillProgress.targetLevel}
                  </CardTitle>
                  <Link href="/skills?tab=checklist" className="text-xs font-medium text-primary hover:underline">
                    Checklist
                  </Link>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl font-bold tabular-nums text-[#22206E]">{data.skillProgress.pct}%</span>
                    <span className="text-xs text-slate-500">
                      {data.skillProgress.achieved}/{data.skillProgress.total} kỹ năng đạt
                    </span>
                  </div>
                  <Progress value={data.skillProgress.pct} />
                </CardContent>
              </Card>
            )}

            {user.role === "TECHNICIAN" && (
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="flex items-center gap-1.5">
                    <ClipboardCheck className="h-4 w-4 text-[#22206E]" /> Đợt thi chờ làm
                  </CardTitle>
                  <Link href="/exams" className="text-xs font-medium text-primary hover:underline">
                    Xem tất cả
                  </Link>
                </CardHeader>
                <CardContent>
                  {data.pendingExams.length === 0 ? (
                    <p className="text-xs text-slate-500">Hiện không có bài thi nào.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {data.pendingExams.map((ex) => (
                        <div key={ex.id} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium text-slate-900">{ex.title}</p>
                            <p className="text-xs text-slate-500">
                              Bậc {ex.level} · {ex.questionCount} câu · {ex.durationMinutes}p
                            </p>
                          </div>
                          <Button size="sm" asChild>
                            <Link href={ex.inProgressAttemptId ? `/exams/take/${ex.inProgressAttemptId}` : `/exams`}>
                              {ex.inProgressAttemptId ? "Làm tiếp" : "Vào thi"}
                            </Link>
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
