"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Loader2,
  Printer,
  CheckCircle2,
  XCircle,
  RefreshCw,
  AlertTriangle,
  Award,
} from "lucide-react";
import {
  ResponsiveContainer,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  Tooltip,
} from "recharts";
import type { SessionUser } from "@/lib/auth";
import type { PracticalRubricJson, PracticalScoreEntry } from "@/lib/config-types";
import { canApprovePromotion, canEvaluateSkills } from "@/lib/rbac";
import { formatDate, formatDateTime } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { PrintHeader, PrintSignatureBlock, type CompanyInfo } from "@/components/shared/print-header";
import { useAutosave } from "@/hooks/use-autosave";
import { SaveStatusBadge } from "@/components/shared/save-status-badge";
import { toast } from "sonner";

interface RubricCriterion {
  order: number;
  groupCode: string;
  groupName: string;
  groupWeightPct: number;
  name: string;
  description: string;
  weight: number;
  maxScore: number;
}

interface RoundDetail {
  id: string;
  title: string;
  targetLevel: number | null;
  currentLevelSnapshot: number | null;
  examAttemptId: string | null;
  theoryScoreSnapshot: number | null;
  theorySnapshotJson: { correctCount?: number; totalQuestions?: number; passed?: boolean; config?: { title?: string } } | null;
  checklistPctSnapshot: number | null;
  checklistSnapshotJson: { achieved?: number; total?: number; level?: number } | null;
  avgPracticalScore: number | null;
  groupScoresJson: Array<{ groupCode: string; groupName: string; avgScore: number; maxScore: number; pct: number }> | null;
  suggestedBandLabel: string | null;
  suggestedLevelsJson: number[] | null;
  approvedLevel: number | null;
  committeeNote: string | null;
  status: "DRAFT" | "IN_REVIEW" | "APPROVED" | "REJECTED";
  approvedAt: string | null;
  createdAt?: string;
  updatedAt?: string;
  approvedBy: { fullName: string; employeeCode: string } | null;
  user: { id: string; employeeCode: string; fullName: string; currentLevel: number | null; joinedAt: string | null };
  evaluations: Array<{
    id: string;
    evaluatorId: string;
    totalScore: number;
    note: string | null;
    submittedAt: string | null;
    scoresSnapshotJson: PracticalScoreEntry[];
    evaluator: { id: string; fullName: string; employeeCode: string };
  }>;
}

interface AttemptOpt {
  id: string;
  score: number | null;
  passed: boolean | null;
  submittedAt: string | null;
  configSnapshotJson: { title?: string; level?: number };
}

export function RoundDetailClient({
  roundId,
  user,
  company,
  criteria,
  rubricMeta,
}: {
  roundId: string;
  user: SessionUser;
  company: CompanyInfo;
  criteria: RubricCriterion[];
  rubricMeta: PracticalRubricJson;
}) {
  const canEval = canEvaluateSkills(user.role);
  const canApprove = canApprovePromotion(user.role);

  const [round, setRound] = useState<RoundDetail | null>(null);
  const [attempts, setAttempts] = useState<AttemptOpt[]>([]);
  const [loading, setLoading] = useState(true);

  const [myScores, setMyScores] = useState<Record<number, number>>({});
  const [myNote, setMyNote] = useState("");
  const [approvedLevel, setApprovedLevel] = useState("");
  const [committeeNote, setCommitteeNote] = useState("");
  const [deciding, setDeciding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/skills/rounds/${roundId}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể tải phiếu");
      const r: RoundDetail = json.round;
      setRound(r);
      setAttempts(json.availableAttempts ?? []);

      const mine = r.evaluations.find((e) => e.evaluatorId === user.id);
      const map: Record<number, number> = {};
      if (mine) {
        for (const s of mine.scoresSnapshotJson) map[s.order] = s.rawScore;
        setMyNote(mine.note ?? "");
      } else {
        for (const c of criteria) map[c.order] = 3; // default Khá (3/5) when starting
        setMyNote("");
      }
      setMyScores(map);
      setApprovedLevel(
        r.approvedLevel
          ? String(r.approvedLevel)
          : r.suggestedLevelsJson && r.suggestedLevelsJson.length === 1
          ? String(r.suggestedLevelsJson[0])
          : ""
      );
      setCommitteeNote(r.committeeNote ?? "");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setLoading(false);
    }
  }, [roundId, user.id, criteria]);

  useEffect(() => {
    void load();
  }, [load]);

  const isLocked = round?.status === "APPROVED" || round?.status === "REJECTED";

  const saveScorecard = async (payload: { scores: Record<number, number>; note: string; submit?: boolean }) => {
    const res = await fetch(`/api/skills/rounds/${roundId}/evaluate`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scores: criteria.map((c) => ({ order: c.order, rawScore: payload.scores[c.order] ?? 3 })),
        note: payload.note,
        submit: payload.submit ?? false,
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || "Lưu phiếu chấm thất bại");
    setRound((prev) =>
      prev
        ? {
            ...prev,
            avgPracticalScore: json.avgPracticalScore,
            groupScoresJson: json.groupScores,
            suggestedBandLabel: json.suggestedBandLabel,
            suggestedLevelsJson: json.suggestedLevels,
          }
        : prev
    );
  };

  const autosave = useAutosave<{ scores: Record<number, number>; note: string }>({
    delayMs: 800,
    enabled: canEval && !isLocked,
    onSave: async (p) => saveScorecard(p),
  });

  const handleScoreChange = (order: number, val: number) => {
    if (!canEval || isLocked) return;
    const next = { ...myScores, [order]: val };
    setMyScores(next);
    autosave.schedule({ scores: next, note: myNote });
  };

  const handleSubmitEval = async () => {
    try {
      autosave.markSaved();
      await saveScorecard({ scores: myScores, note: myNote, submit: true });
      autosave.markSaved();
      toast.success("Đã chốt phiếu chấm thực hành.");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi");
    }
  };

  const handleLinkAttempt = async (attemptId: string) => {
    const res = await fetch(`/api/skills/rounds/${roundId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ examAttemptId: attemptId === "NONE" ? null : attemptId }),
    });
    if (res.ok) {
      toast.success("Đã cập nhật điểm lý thuyết.");
      await load();
    }
  };

  const handleRefreshChecklist = async () => {
    const res = await fetch(`/api/skills/rounds/${roundId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshChecklist: true }),
    });
    if (res.ok) {
      toast.success("Đã làm mới % checklist kỹ năng.");
      await load();
    }
  };

  const handleDecision = async (decision: "APPROVE" | "REJECT") => {
    if (decision === "APPROVE" && !approvedLevel) {
      toast.error("Vui lòng chọn rõ bậc tay nghề chính thức được công nhận.");
      return;
    }
    if (committeeNote.trim().length < 2) {
      toast.error("Vui lòng nhập nhận xét của Hội đồng.");
      return;
    }
    setDeciding(true);
    try {
      const res = await fetch(`/api/skills/rounds/${roundId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          approvedLevel: decision === "APPROVE" ? Number(approvedLevel) : undefined,
          committeeNote: committeeNote.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Phê duyệt thất bại");
      toast.success(
        decision === "APPROVE"
          ? `Đã phê duyệt nâng bậc KTV lên Bậc ${approvedLevel}!`
          : "Đã ghi nhận kết quả không duyệt."
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setDeciding(false);
    }
  };

  if (loading || !round) {
    return (
      <div className="flex min-h-[300px] items-center justify-center text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Đang tải biên bản...
      </div>
    );
  }

  const myTotal = criteria.reduce((s, c) => s + (myScores[c.order] ?? 3) * c.weight, 0);
  const radarData = (round.groupScoresJson ?? []).map((g) => ({
    subject: `${g.groupCode}. ${g.groupName.slice(0, 18)}`,
    pct: g.pct,
    fullMark: 100,
  }));
  const isAmbiguousBand = (round.suggestedLevelsJson?.length ?? 0) > 1;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/skills?tab=rounds">
            <ArrowLeft className="h-4 w-4" /> Danh sách phiếu đánh giá
          </Link>
        </Button>
        <Button variant="outline" size="sm" onClick={() => window.print()}>
          <Printer className="h-4 w-4" /> In PDF biên bản
        </Button>
      </div>

      <PrintHeader
        company={company}
        title="BIÊN BẢN ĐÁNH GIÁ TAY NGHỀ & XÉT NÂNG BẬC KỸ THUẬT VIÊN"
        subtitle={`${round.title}${round.approvedAt || round.updatedAt || round.createdAt ? ` — Ngày lập: ${formatDate(round.approvedAt ?? round.updatedAt ?? round.createdAt ?? null)}` : ""}`}
      />

      {/* Subject & Summary */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-lg">{round.user.fullName}</CardTitle>
              <CardDescription>
                {round.title} • Bậc khi tạo: Bậc {round.currentLevelSnapshot ?? "—"} • Mục tiêu: Bậc{" "}
                {round.targetLevel ?? "—"}
              </CardDescription>
            </div>
            <Badge
              variant={
                round.status === "APPROVED"
                  ? "success"
                  : round.status === "REJECTED"
                  ? "destructive"
                  : round.status === "IN_REVIEW"
                  ? "warning"
                  : "secondary"
              }
              className="py-1 text-xs"
            >
              {round.status === "APPROVED"
                ? `Đã duyệt — Bậc ${round.approvedLevel}`
                : round.status === "REJECTED"
                ? "Không duyệt"
                : round.status === "IN_REVIEW"
                ? "Chờ Hội đồng duyệt"
                : "Đang chấm"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          {/* Theory snapshot */}
          <div className="rounded-lg border bg-slate-50 p-3.5">
            <p className="text-xs font-semibold text-slate-600">1. Điểm thi lý thuyết</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-primary">
              {round.theoryScoreSnapshot !== null ? `${round.theoryScoreSnapshot.toFixed(1)}/100` : "Chưa gắn"}
            </p>
            {round.theorySnapshotJson && (
              <p className="text-xs text-slate-500">
                {round.theorySnapshotJson.config?.title} ({round.theorySnapshotJson.correctCount}/
                {round.theorySnapshotJson.totalQuestions} câu)
              </p>
            )}
            {canEval && !isLocked && (
              <div className="no-print mt-2">
                <Select value={round.examAttemptId ?? "NONE"} onValueChange={handleLinkAttempt}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Chọn bài thi gắn vào..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">— Không gắn bài thi —</SelectItem>
                    {attempts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        B{a.configSnapshotJson?.level} — {a.score?.toFixed(1)}đ ({formatDate(a.submittedAt)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          {/* Checklist snapshot */}
          <div className="rounded-lg border bg-slate-50 p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-600">2. Checklist kỹ năng</p>
              {canEval && !isLocked && (
                <button
                  type="button"
                  onClick={handleRefreshChecklist}
                  className="no-print text-slate-500 hover:text-primary"
                  title="Cập nhật lại % checklist"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <p className="mt-1 text-2xl font-bold tabular-nums text-primary">
              {round.checklistPctSnapshot !== null ? `${round.checklistPctSnapshot.toFixed(0)}%` : "—"}
            </p>
            {round.checklistSnapshotJson && (
              <p className="text-xs text-slate-500">
                Bậc {round.checklistSnapshotJson.level}: {round.checklistSnapshotJson.achieved}/
                {round.checklistSnapshotJson.total} kỹ năng đạt
              </p>
            )}
          </div>

          {/* Practical Avg */}
          <div className="rounded-lg border bg-blue-50/60 p-3.5">
            <p className="text-xs font-semibold text-blue-900">3. Thực hành trung bình ({round.evaluations.length} giám khảo)</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-blue-800">
              {round.avgPracticalScore !== null ? `${round.avgPracticalScore.toFixed(1)}/100` : "Chưa chấm"}
            </p>
            <p className="text-xs font-medium text-blue-700">
              Gợi ý: {round.suggestedBandLabel ?? "—"}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Radar & Multi-evaluator summary */}
      {round.evaluations.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-6">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Biểu đồ 4 nhóm năng lực thực hành</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData}>
                    <PolarGrid />
                    <PolarAngleAxis dataKey="subject" tick={{ fontSize: 10 }} />
                    <PolarRadiusAxis domain={[0, 100]} tick={{ fontSize: 9 }} />
                    <Radar dataKey="pct" stroke="#22206E" fill="#22206E" fillOpacity={0.22} />
                    <Tooltip formatter={(v: number) => [`${v}%`, "Đạt"]} />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
          <Card className="lg:col-span-6">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Điểm từng giám khảo ({round.evaluations.length})</CardTitle>
            </CardHeader>
            <CardContent className="divide-y text-sm">
              {round.evaluations.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <p className="font-medium text-slate-900">{ev.evaluator.fullName}</p>
                    <p className="text-xs text-slate-500">
                      {ev.submittedAt ? `Đã chốt ${formatDateTime(ev.submittedAt)}` : "Nháp"}
                      {ev.note ? ` • ${ev.note}` : ""}
                    </p>
                  </div>
                  <span className="text-lg font-bold tabular-nums text-primary">{ev.totalScore}/100</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Evaluator Rubric Form */}
      {canEval && (
        <Card className="print-break-inside-avoid">
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">Phiếu chấm thực hành của bạn (thang 1–5, tối đa 100đ)</CardTitle>
              <CardDescription>
                {rubricMeta.rating_scale.map((r) => `${r.score}: ${r.label}`).join(" | ")}
              </CardDescription>
            </div>
            <div className="no-print flex items-center gap-2">
              <SaveStatusBadge
                status={autosave.status}
                lastSavedAt={autosave.lastSavedAt}
                errorMessage={autosave.errorMessage}
                onRetry={() => void autosave.flush()}
              />
              <Badge variant="default" className="py-1 text-sm tabular-nums">
                Tổng: {myTotal}/100đ
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {criteria.map((c) => {
              const raw = myScores[c.order] ?? 3;
              return (
                <div key={c.order} className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="text-xs">
                        Nhóm {c.groupCode} ({c.groupWeightPct}%)
                      </Badge>
                      <span className="text-sm font-semibold text-slate-900">
                        {c.order}. {c.name}
                      </span>
                      <span className="text-xs text-slate-500">×{c.weight} (max {c.maxScore}đ)</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">{c.description}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="flex gap-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          disabled={isLocked}
                          onClick={() => handleScoreChange(c.order, n)}
                          className={`h-8 w-8 rounded-md border text-xs font-bold transition-colors disabled:opacity-60 ${
                            raw === n
                              ? "border-primary bg-primary text-white"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                    <span className="w-14 text-right font-mono text-sm font-bold text-primary">
                      {raw * c.weight}/{c.maxScore}
                    </span>
                  </div>
                </div>
              );
            })}
            <div className="space-y-1.5 pt-2">
              <Label className="text-xs">Nhận xét giám khảo</Label>
              <Textarea
                disabled={isLocked}
                value={myNote}
                onChange={(e) => {
                  setMyNote(e.target.value);
                  autosave.schedule({ scores: myScores, note: e.target.value });
                }}
                rows={2}
                placeholder="Ghi nhận điểm mạnh, điểm cần khắc phục..."
              />
            </div>
            {!isLocked && (
              <div className="no-print flex justify-end pt-2">
                <Button onClick={handleSubmitEval}>
                  <CheckCircle2 className="h-4 w-4" />
                  Chốt phiếu chấm của tôi ({myTotal}/100đ)
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Committee Decision */}
      <Card className="print-break-inside-avoid border-primary/30">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Award className="h-5 w-5 text-amber-600" />
            Quyết định của Hội đồng xét nâng bậc
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {isAmbiguousBand && !isLocked && (
            <Alert variant="warning">
              <AlertDescription className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Điểm thực hành rơi vào khung <strong>50–64đ (gộp Bậc 1–2)</strong>. Hội đồng vui lòng chọn rõ{" "}
                  <strong>Bậc 1</strong> hoặc <strong>Bậc 2</strong> chính thức được công nhận.
                </span>
              </AlertDescription>
            </Alert>
          )}

          {isLocked ? (
            <div className="rounded-md border bg-slate-50 p-4 text-sm space-y-1">
              <p>
                Kết quả:{" "}
                <strong className={round.status === "APPROVED" ? "text-emerald-700" : "text-red-700"}>
                  {round.status === "APPROVED" ? `Công nhận KTV Bậc ${round.approvedLevel}` : "Chưa đạt / Không duyệt"}
                </strong>
              </p>
              <p>Nhận xét: {round.committeeNote}</p>
              <p className="text-xs text-slate-500">
                Người duyệt: {round.approvedBy?.fullName ?? "—"} • Lúc {formatDateTime(round.approvedAt)}
              </p>
            </div>
          ) : canApprove ? (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Bậc tay nghề chính thức được công nhận *</Label>
                  <Select value={approvedLevel} onValueChange={setApprovedLevel}>
                    <SelectTrigger>
                      <SelectValue placeholder="Chọn rõ bậc 1–5..." />
                    </SelectTrigger>
                    <SelectContent>
                      {[1, 2, 3, 4, 5].map((lv) => (
                        <SelectItem key={lv} value={String(lv)}>
                          Bậc {lv}{" "}
                          {round.suggestedLevelsJson?.includes(lv) ? "(Theo khung gợi ý)" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Nhận xét của Hội đồng *</Label>
                <Textarea
                  rows={3}
                  value={committeeNote}
                  onChange={(e) => setCommitteeNote(e.target.value)}
                  placeholder="Ghi rõ cơ sở công nhận bậc tay nghề hoặc yêu cầu đào tạo lại..."
                />
              </div>
              <div className="no-print flex flex-wrap justify-end gap-2">
                <Button variant="destructive" disabled={deciding} onClick={() => void handleDecision("REJECT")}>
                  <XCircle className="h-4 w-4" /> Không duyệt
                </Button>
                <Button variant="success" disabled={deciding} onClick={() => void handleDecision("APPROVE")}>
                  {deciding ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Phê duyệt &amp; Cập nhật bậc KTV
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">Đang chờ Ban Giám đốc / ADMIN phê duyệt chính thức.</p>
          )}
        </CardContent>
      </Card>

      <PrintSignatureBlock
        roles={[
          { title: "Kỹ thuật viên" },
          { title: "Quản đốc / Giám khảo" },
          { title: "Phòng TCHC" },
          { title: "Giám đốc Dịch vụ / P.TGĐ" },
        ]}
      />
    </div>
  );
}
