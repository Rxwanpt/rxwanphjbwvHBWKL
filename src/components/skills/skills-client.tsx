"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckSquare,
  Grid,
  ClipboardList,
  Plus,
  Loader2,
  AlertTriangle,
  Eye,
  ChevronLeft,
  ChevronRight,
  Layers,
  Table2,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import type { PracticalRubricJson } from "@/lib/config-types";
import { canEvaluateSkills } from "@/lib/rbac";
import { formatDate } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAutosave } from "@/hooks/use-autosave";
import { SaveStatusBadge } from "@/components/shared/save-status-badge";
import { toast } from "sonner";

interface SkillRef {
  competencyLevels: Array<{ level: number; title: string; experienceRange: string }>;
  competencyMatrix: Array<{ order: number; criterion: string; descriptionsByLevel: Record<string, string> }>;
  rubricCriteria: Array<{
    order: number;
    groupCode: string;
    groupName: string;
    groupWeightPct: number;
    name: string;
    description: string;
    weight: number;
    maxScore: number;
  }>;
  rubricMeta: PracticalRubricJson;
  skills: Array<{
    id: string;
    code: string;
    level: number;
    order: number;
    group: string;
    description: string;
    needsReview: boolean;
    cleanNote: string | null;
  }>;
}

interface ProgressRecord {
  skillId: string;
  status: "NOT_MET" | "IN_PROGRESS" | "ACHIEVED";
  note: string | null;
  assessedAt: string | null;
  assessedBy?: { fullName: string } | null;
}

interface RoundRow {
  id: string;
  title: string;
  targetLevel: number | null;
  currentLevelSnapshot: number | null;
  theoryScoreSnapshot: number | null;
  checklistPctSnapshot: number | null;
  avgPracticalScore: number | null;
  suggestedBandLabel: string | null;
  approvedLevel: number | null;
  status: "DRAFT" | "IN_REVIEW" | "APPROVED" | "REJECTED";
  createdAt: string;
  user: { id: string; employeeCode: string; fullName: string; currentLevel: number | null };
  evaluations: Array<{ id: string; totalScore: number; evaluator: { fullName: string } }>;
}

const ROUND_STATUS_VI: Record<string, { label: string; variant: "secondary" | "warning" | "success" | "destructive" }> = {
  DRAFT: { label: "Nháp", variant: "secondary" },
  IN_REVIEW: { label: "Chờ Hội đồng", variant: "warning" },
  APPROVED: { label: "Đã phê duyệt", variant: "success" },
  REJECTED: { label: "Không duyệt", variant: "destructive" },
};

function splitClauses(text?: string): string[] {
  if (!text) return [];
  return text
    .split(/;\s*/)
    .map((s) => s.trim().replace(/\.$/, ""))
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1));
}

export function SkillsClient({
  user,
  technicians,
  initialTab = "matrix",
}: {
  user: SessionUser;
  technicians: Array<{ id: string; employeeCode: string; fullName: string; currentLevel: number | null }>;
  initialTab?: string;
}) {
  const router = useRouter();
  const canEval = canEvaluateSkills(user.role);
  const canSelectOther = canEval || user.role === "HR_ACCOUNTING";

  const [ref, setRef] = useState<SkillRef | null>(null);
  const [loadingRef, setLoadingRef] = useState(true);

  // Matrix view mode: focus (by level) | table (all 5 levels)
  const [matrixMode, setMatrixMode] = useState<"focus" | "table">("focus");
  const [focusLevel, setFocusLevel] = useState<number>(user.currentLevel ?? 1);

  const normalizedInitialTab = initialTab === "promotion" ? "rounds" : initialTab;
  const [activeTab, setActiveTab] = useState(normalizedInitialTab);
  useEffect(() => {
    setActiveTab(initialTab === "promotion" ? "rounds" : initialTab);
  }, [initialTab]);

  // Checklist
  const [selectedUserId, setSelectedUserId] = useState<string>(
    canSelectOther ? technicians[0]?.id ?? "" : user.id
  );
  const [selectedLevel, setSelectedLevel] = useState<string>("1");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "NOT_MET" | "IN_PROGRESS" | "ACHIEVED">("ALL");
  const [progressMap, setProgressMap] = useState<Record<string, ProgressRecord>>({});
  const [loadingProg, setLoadingProg] = useState(false);
  const dirtyUpdatesRef = useRef<Map<string, { skillId: string; status: "NOT_MET" | "IN_PROGRESS" | "ACHIEVED"; note: string }>>(new Map());
  const progressMapRef = useRef(progressMap);
  progressMapRef.current = progressMap;

  // Rounds
  const [rounds, setRounds] = useState<RoundRow[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newRound, setNewRound] = useState(() => ({
    title: `Đợt đánh giá tay nghề ${new Date().getFullYear()}`,
    userId: technicians[0]?.id ?? "",
    targetLevel: "2",
  }));

  const autosave = useAutosave<{
    userId: string;
    updates: Array<{ skillId: string; status: "NOT_MET" | "IN_PROGRESS" | "ACHIEVED"; note: string }>;
  }>({
    delayMs: 800,
    enabled: canEval && Boolean(selectedUserId),
    onSave: async ({ userId: targetUserId, updates }) => {
      const res = await fetch("/api/skills/progress", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: targetUserId, updates }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "Lưu checklist thất bại");
      }
      if (targetUserId === selectedUserId) {
        dirtyUpdatesRef.current.clear();
      }
    },
  });

  const loadRef = useCallback(async () => {
    setLoadingRef(true);
    try {
      const res = await fetch("/api/skills/reference", { cache: "no-store" });
      if (res.ok) setRef(await res.json());
    } finally {
      setLoadingRef(false);
    }
  }, []);

  const loadProgress = useCallback(async (uid: string) => {
    if (!uid) return;
    setLoadingProg(true);
    try {
      const res = await fetch(`/api/skills/progress?userId=${uid}`, { cache: "no-store" });
      const json = await res.json();
      if (res.ok) {
        const map: Record<string, ProgressRecord> = {};
        for (const p of (json.progress ?? []) as ProgressRecord[]) map[p.skillId] = p;
        setProgressMap(map);
        dirtyUpdatesRef.current.clear();
      }
    } finally {
      setLoadingProg(false);
    }
  }, []);

  const loadRounds = useCallback(async () => {
    const res = await fetch("/api/skills/rounds", { cache: "no-store" });
    if (res.ok) {
      const json = await res.json();
      setRounds(json.rounds ?? []);
    }
  }, []);

  useEffect(() => {
    void loadRef();
    void loadRounds();
  }, [loadRef, loadRounds]);

  useEffect(() => {
    void loadProgress(selectedUserId);
  }, [selectedUserId, loadProgress]);

  const handleSelectUser = async (uid: string) => {
    if (uid === selectedUserId) return;
    await autosave.flush();
    dirtyUpdatesRef.current.clear();
    setSelectedUserId(uid);
  };

  const updateSkill = (skillId: string, patch: Partial<{ status: "NOT_MET" | "IN_PROGRESS" | "ACHIEVED"; note: string }>) => {
    if (!canEval || !selectedUserId) return;
    const cur = progressMapRef.current[skillId] ?? { skillId, status: "NOT_MET" as const, note: "", assessedAt: null };
    const next: ProgressRecord = {
      ...cur,
      status: patch.status ?? cur.status,
      note: patch.note !== undefined ? patch.note : cur.note ?? "",
    };
    setProgressMap((prev) => ({ ...prev, [skillId]: next }));
    dirtyUpdatesRef.current.set(skillId, { skillId, status: next.status, note: next.note ?? "" });
    autosave.schedule({ userId: selectedUserId, updates: Array.from(dirtyUpdatesRef.current.values()) });
  };

  const levelStats = useMemo(() => {
    if (!ref) return [];
    return [1, 2, 3, 4, 5].map((lv) => {
      const items = ref.skills.filter((s) => s.level === lv);
      const achieved = items.filter((s) => progressMap[s.id]?.status === "ACHIEVED").length;
      const inProgress = items.filter((s) => progressMap[s.id]?.status === "IN_PROGRESS").length;
      return {
        level: lv,
        total: items.length,
        achieved,
        inProgress,
        pct: items.length > 0 ? Math.round((achieved / items.length) * 100) : 0,
      };
    });
  }, [ref, progressMap]);

  const handleCreateRound = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRound.userId) {
      toast.error("Vui lòng chọn KTV.");
      return;
    }
    setCreating(true);
    try {
      const res = await fetch("/api/skills/rounds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newRound.title.trim(),
          userId: newRound.userId,
          targetLevel: Number(newRound.targetLevel),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Tạo phiếu thất bại");
      toast.success("Đã tạo phiếu đánh giá thực hành & xét nâng bậc.");
      setCreateOpen(false);
      router.push(`/skills/rounds/${json.round.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setCreating(false);
    }
  };

  if (loadingRef || !ref) {
    return (
      <div className="flex min-h-[280px] items-center justify-center text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Đang tải dữ liệu khung năng lực...
      </div>
    );
  }

  const levelSkills = ref.skills.filter((s) => s.level === Number(selectedLevel));
  const filteredLevelSkills =
    statusFilter === "ALL"
      ? levelSkills
      : levelSkills.filter((s) => (progressMap[s.id]?.status ?? "NOT_MET") === statusFilter);

  return (
    <div className="space-y-3">
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="matrix">
              <Grid className="h-3.5 w-3.5" />
              Khung năng lực
            </TabsTrigger>
            <TabsTrigger value="checklist">
              <CheckSquare className="h-3.5 w-3.5" />
              Checklist ({ref.skills.length})
            </TabsTrigger>
            <TabsTrigger value="rounds">
              <ClipboardList className="h-3.5 w-3.5" />
              Xét nâng bậc ({rounds.length})
            </TabsTrigger>
          </TabsList>
          <div className="flex flex-wrap items-center gap-2">
            {activeTab === "matrix" && (
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setMatrixMode("focus")}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                    matrixMode === "focus" ? "bg-[#22206E] text-white" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  Theo bậc
                </button>
                <button
                  type="button"
                  onClick={() => setMatrixMode("table")}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                    matrixMode === "table" ? "bg-[#22206E] text-white" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Table2 className="h-3.5 w-3.5" />
                  Bảng 5 bậc
                </button>
              </div>
            )}
            {canEval && (
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                Tạo phiếu xét
              </Button>
            )}
          </div>
        </div>

        {/* TAB 1: MATRIX */}
        <TabsContent value="matrix" className="space-y-3.5">
          {matrixMode === "focus" && (() => {
            const activeLv =
              ref.competencyLevels.find((l) => l.level === focusLevel) ?? ref.competencyLevels[0];
            const lvSkillCount = activeLv
              ? ref.skills.filter((s) => s.level === activeLv.level).length
              : 0;
            return (
              <>
                {/* 5-Level Selector Cards */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                  {ref.competencyLevels.map((lv) => {
                    const active = lv.level === activeLv?.level;
                    return (
                      <button
                        key={lv.level}
                        type="button"
                        onClick={() => setFocusLevel(lv.level)}
                        className={`flex flex-col rounded-xl border p-3 text-left transition-all ${
                          active
                            ? "border-[#22206E] bg-[#EEF0FA]/70 ring-1 ring-[#22206E]/20"
                            : "border-slate-200/90 bg-white hover:border-slate-300 hover:bg-slate-50/70"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              active
                                ? "bg-[#22206E] text-white"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            Bậc {lv.level}
                          </span>
                          <span className="text-[11px] tabular-nums text-slate-400">
                            {ref.skills.filter((s) => s.level === lv.level).length} KN
                          </span>
                        </div>
                        <p className={`mt-2 text-[13px] font-semibold leading-snug ${active ? "text-[#1E1B6B]" : "text-slate-900"}`}>
                          {lv.title}
                        </p>
                        <p className="mt-0.5 text-[11.5px] text-slate-500">{lv.experienceRange}</p>
                      </button>
                    );
                  })}
                </div>

                {/* Focused Level Detail Card */}
                {activeLv && (
                  <Card>
                    <CardHeader className="flex flex-col gap-2 border-b border-slate-100 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex rounded-md bg-[#22206E] px-2.5 py-1 text-xs font-semibold text-white">
                          Bậc {activeLv.level}
                        </span>
                        <CardTitle className="text-[15px]">{activeLv.title}</CardTitle>
                        <Badge variant="secondary" className="text-xs font-normal">
                          {activeLv.experienceRange}
                        </Badge>
                        <Badge variant="outline" className="text-xs font-normal">
                          {lvSkillCount} kỹ năng checklist
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={activeLv.level <= 1}
                          onClick={() => setFocusLevel((p) => Math.max(1, p - 1))}
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                          Bậc trước
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={activeLv.level >= 5}
                          onClick={() => setFocusLevel((p) => Math.min(5, p + 1))}
                        >
                          Bậc sau
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="divide-y divide-slate-100 p-0">
                      {ref.competencyMatrix.map((row) => {
                        const clauses = splitClauses(row.descriptionsByLevel[String(activeLv.level)]);
                        return (
                          <div
                            key={row.order}
                            className="grid gap-3 px-5 py-4 transition-colors hover:bg-slate-50/60 md:grid-cols-12 md:items-start"
                          >
                            <div className="flex items-start gap-3 md:col-span-4">
                              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EEF0FA] text-xs font-bold tabular-nums text-[#22206E]">
                                {row.order}
                              </span>
                              <p className="text-sm font-semibold leading-snug text-slate-900">
                                {row.criterion}
                              </p>
                            </div>
                            <ul className="space-y-1.5 pl-9 md:col-span-8 md:pl-0">
                              {clauses.map((clause, i) => (
                                <li
                                  key={i}
                                  className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-slate-700"
                                >
                                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#22206E]/60" />
                                  <span>{clause}.</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        );
                      })}
                    </CardContent>
                  </Card>
                )}
              </>
            );
          })()}

          {matrixMode === "table" && (
            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow className="divide-x divide-slate-100">
                      <TableHead className="sticky left-0 z-10 w-12 bg-slate-50 text-center">STT</TableHead>
                      <TableHead className="sticky left-12 z-10 min-w-[180px] bg-slate-50 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)]">
                        Tiêu chí
                      </TableHead>
                      {ref.competencyLevels.map((lv) => (
                        <TableHead key={lv.level} className="min-w-[240px] py-3">
                          <div className="flex items-center gap-1.5">
                            <span className="inline-flex rounded bg-[#EEF0FA] px-1.5 py-0.5 text-[11px] font-semibold text-[#22206E]">
                              Bậc {lv.level}
                            </span>
                            <span className="text-xs font-semibold text-slate-900">{lv.title}</span>
                          </div>
                          <p className="mt-0.5 text-[11px] font-normal text-slate-500">{lv.experienceRange}</p>
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ref.competencyMatrix.map((row) => (
                      <TableRow key={row.order} className="divide-x divide-slate-100 even:bg-slate-50/40">
                        <TableCell className="sticky left-0 z-10 bg-white align-top pt-3.5 text-center text-xs tabular-nums text-slate-500">
                          {row.order}
                        </TableCell>
                        <TableCell className="sticky left-12 z-10 bg-white align-top pt-3.5 text-[13px] font-semibold text-slate-900 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)]">
                          {row.criterion}
                        </TableCell>
                        {ref.competencyLevels.map((lv) => {
                          const clauses = splitClauses(row.descriptionsByLevel[String(lv.level)]);
                          return (
                            <TableCell key={lv.level} className="align-top py-3.5">
                              <ul className="space-y-1.5">
                                {clauses.map((c, i) => (
                                  <li key={i} className="flex items-start gap-2 text-[12.5px] leading-relaxed text-slate-700">
                                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                                    <span>{c}.</span>
                                  </li>
                                ))}
                              </ul>
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* TAB 2: CHECKLIST 51 SKILLS */}
        <TabsContent value="checklist" className="space-y-4">
          {canSelectOther && technicians.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center text-sm text-slate-600">
                <p>Chưa có kỹ thuật viên nào.</p>
                <Button size="sm" asChild>
                  <Link href="/employees">Thêm kỹ thuật viên</Link>
                </Button>
              </CardContent>
            </Card>
          ) : (
            <>
          <div className="flex flex-col gap-3 rounded-lg border bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              {canSelectOther ? (
                <div className="flex items-center gap-2">
                  <Label className="text-xs">KTV:</Label>
                  <Select value={selectedUserId} onValueChange={(v) => void handleSelectUser(v)}>
                    <SelectTrigger className="w-64">
                      <SelectValue placeholder="Chọn KTV" />
                    </SelectTrigger>
                    <SelectContent>
                      {technicians.map((t, idx) => (
                        <SelectItem key={t.id} value={t.id}>
                          {idx + 1}. {t.fullName} {t.currentLevel ? `(B${t.currentLevel})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <p className="text-sm font-semibold text-slate-800">
                  {user.fullName} {user.currentLevel ? `(Bậc ${user.currentLevel})` : ""}
                </p>
              )}
              <div className="inline-flex rounded-md border bg-slate-50 p-0.5 text-xs">
                {(
                  [
                    { v: "ALL", label: "Tất cả" },
                    { v: "NOT_MET", label: "Chưa đạt" },
                    { v: "IN_PROGRESS", label: "Đang rèn" },
                    { v: "ACHIEVED", label: "Đã đạt" },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.v}
                    type="button"
                    onClick={() => setStatusFilter(f.v)}
                    className={`rounded px-2.5 py-1 font-medium transition-colors ${
                      statusFilter === f.v ? "bg-white text-primary shadow-sm" : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            <SaveStatusBadge
              status={autosave.status}
              lastSavedAt={autosave.lastSavedAt}
              errorMessage={autosave.errorMessage}
              onRetry={() => void autosave.flush()}
            />
          </div>

          {/* 5 level progress selector cards */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {levelStats.map((st) => (
              <button
                key={st.level}
                type="button"
                onClick={() => setSelectedLevel(String(st.level))}
                className={`rounded-lg border p-3 text-left transition-all ${
                  selectedLevel === String(st.level)
                    ? "border-primary bg-primary/5 ring-2 ring-primary/30"
                    : "bg-white hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>Bậc {st.level}</span>
                  <span className="tabular-nums text-primary">{st.pct}%</span>
                </div>
                <Progress value={st.pct} className="my-2" />
                <p className="text-xs text-slate-500">
                  {st.achieved}/{st.total} đạt
                </p>
              </button>
            ))}
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">
                Bậc {selectedLevel} ({filteredLevelSkills.length}/{levelSkills.length} mục)
              </CardTitle>
            </CardHeader>
            <CardContent className="divide-y p-0">
              {loadingProg ? (
                <div className="flex justify-center py-8 text-slate-500">
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Đang tải...
                </div>
              ) : filteredLevelSkills.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">Không có kỹ năng ở trạng thái này.</p>
              ) : (
                filteredLevelSkills.map((sk, idx) => {
                  const rec = progressMap[sk.id] ?? { skillId: sk.id, status: "NOT_MET" as const, note: "", assessedAt: null };
                  return (
                    <div key={sk.id} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold tabular-nums text-slate-400">{idx + 1}.</span>
                          <Badge variant="outline" className="font-mono text-xs">
                            {sk.code}
                          </Badge>
                          <Badge variant="secondary" className="text-xs">
                            {sk.group}
                          </Badge>
                          {sk.needsReview && sk.cleanNote && (
                            <span title={sk.cleanNote} className="inline-flex cursor-help items-center text-amber-600">
                              <AlertTriangle className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-slate-800">{sk.description}</p>
                        {rec.assessedAt && (
                          <p className="text-xs text-slate-500">
                            Cập nhật: {formatDate(rec.assessedAt)}
                            {rec.assessedBy ? ` bởi ${rec.assessedBy.fullName}` : ""}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <div className="inline-flex rounded-md border bg-slate-50 p-0.5 text-xs">
                          {(
                            [
                              { v: "NOT_MET", label: "Chưa đạt", cls: "bg-red-600 text-white" },
                              { v: "IN_PROGRESS", label: "Đang rèn", cls: "bg-[#22206E] text-white" },
                              { v: "ACHIEVED", label: "Đã đạt", cls: "bg-emerald-600 text-white" },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.v}
                              type="button"
                              disabled={!canEval}
                              onClick={() => updateSkill(sk.id, { status: opt.v })}
                              className={`rounded px-2.5 py-1.5 font-medium transition-colors disabled:cursor-default ${
                                rec.status === opt.v ? opt.cls : "text-slate-600 hover:bg-white"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        <Input
                          disabled={!canEval}
                          value={rec.note ?? ""}
                          onChange={(e) => updateSkill(sk.id, { note: e.target.value })}
                          placeholder="Ghi chú..."
                          className="h-8 w-full text-xs sm:w-44"
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
            </>
          )}
        </TabsContent>

        {/* TAB 3: PRACTICAL ROUNDS & PROMOTION */}
        <TabsContent value="rounds" className="space-y-4">
          <div className="grid gap-3 md:grid-cols-5">
            {ref.rubricMeta.level_conversion_bands.map((b, i) => (
              <div key={i} className="rounded-md border bg-white p-3 text-center">
                <p className="font-mono text-sm font-bold text-primary">
                  {b.min_score}–{b.max_score}đ
                </p>
                <p className="text-xs font-medium text-slate-800">{b.label}</p>
                {b.requires_committee_choice && (
                  <p className="mt-0.5 text-xs text-amber-700">Hội đồng chọn rõ B1/B2</p>
                )}
              </div>
            ))}
          </div>

          <Card>
            <CardContent className="p-0">
              {rounds.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  Chưa có phiếu chấm thực hành / xét nâng bậc nào.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12 text-center">STT</TableHead>
                      <TableHead>Đợt đánh giá</TableHead>
                      <TableHead>KTV</TableHead>
                      <TableHead>Mục tiêu</TableHead>
                      <TableHead>Lý thuyết</TableHead>
                      <TableHead>Checklist</TableHead>
                      <TableHead>Thực hành (TB)</TableHead>
                      <TableHead>Giám khảo</TableHead>
                      <TableHead>Trạng thái</TableHead>
                      <TableHead className="text-right">Mở</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rounds.map((r, idx) => (
                      <TableRow key={r.id}>
                        <TableCell className="text-center text-xs tabular-nums text-slate-500">{idx + 1}</TableCell>
                        <TableCell>
                          <Link href={`/skills/rounds/${r.id}`} className="font-semibold text-primary hover:underline">
                            {r.title}
                          </Link>
                          <p className="text-xs text-slate-500">{formatDate(r.createdAt)}</p>
                        </TableCell>
                        <TableCell>
                          <p className="font-medium text-slate-900">{r.user.fullName}</p>
                        </TableCell>
                        <TableCell className="text-xs">
                          B{r.currentLevelSnapshot ?? "—"} → <strong>B{r.targetLevel ?? "—"}</strong>
                        </TableCell>
                        <TableCell className="tabular-nums text-xs">
                          {r.theoryScoreSnapshot !== null ? `${r.theoryScoreSnapshot.toFixed(1)}đ` : "—"}
                        </TableCell>
                        <TableCell className="tabular-nums text-xs">
                          {r.checklistPctSnapshot !== null ? `${r.checklistPctSnapshot.toFixed(0)}%` : "—"}
                        </TableCell>
                        <TableCell className="font-bold tabular-nums">
                          {r.avgPracticalScore !== null ? `${r.avgPracticalScore.toFixed(1)}/100` : "—"}
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">{r.evaluations.length} phiếu</TableCell>
                        <TableCell>
                          <Badge variant={ROUND_STATUS_VI[r.status]?.variant ?? "secondary"}>
                            {ROUND_STATUS_VI[r.status]?.label ?? r.status}
                            {r.approvedLevel ? ` (B${r.approvedLevel})` : ""}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button variant="ghost" size="sm" asChild>
                            <Link href={`/skills/rounds/${r.id}`}>
                              <Eye className="h-4 w-4" />
                            </Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Create Round Modal */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Tạo phiếu xét nâng bậc</DialogTitle>
            <DialogDescription>Tự động lưu % checklist hiện tại của KTV.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateRound} className="space-y-3">
            <div className="space-y-1.5">
              <Label>Tên đợt đánh giá *</Label>
              <Input
                required
                value={newRound.title}
                onChange={(e) => setNewRound({ ...newRound, title: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Chọn KTV *</Label>
              <Select
                value={newRound.userId}
                onValueChange={(v) => {
                  const t = technicians.find((x) => x.id === v);
                  const nextLv = Math.min(5, (t?.currentLevel ?? 1) + 1);
                  setNewRound({ ...newRound, userId: v, targetLevel: String(nextLv) });
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Chọn KTV" />
                </SelectTrigger>
                <SelectContent>
                  {technicians.map((t, idx) => (
                    <SelectItem key={t.id} value={t.id}>
                      {idx + 1}. {t.fullName} {t.currentLevel ? `(hiện B${t.currentLevel})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Bậc mục tiêu xét duyệt *</Label>
              <Select value={newRound.targetLevel} onValueChange={(v) => setNewRound({ ...newRound, targetLevel: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 5].map((lv) => (
                    <SelectItem key={lv} value={String(lv)}>
                      Bậc {lv}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" disabled={creating}>
                {creating && <Loader2 className="h-4 w-4 animate-spin" />}
                Tạo &amp; Chấm ngay
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
