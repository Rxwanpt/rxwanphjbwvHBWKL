"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ClipboardCheck,
  Plus,
  Search,
  Upload,
  Download,
  Pencil,
  Trash2,
  Play,
  Eye,
  Lock,
  Loader2,
  Shuffle,
  CheckCircle2,
  BookOpen,
  AlertTriangle,
  FileUp,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import { canManageExams, canViewExamsManagement } from "@/lib/rbac";
import { formatDateTime } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { CreateExamFromFileDialog } from "./create-exam-from-file-dialog";
import { toast } from "sonner";

interface ExamMeta {
  categories: Array<{ code: string; name: string }>;
  templates: Array<{
    level: number;
    title: string;
    questionCount: number;
    durationMinutes: number;
    passScore: number;
    shuffleQuestions: boolean;
    shuffleOptions: boolean;
    note: string | null;
  }>;
  countsByLevel: Record<number, number>;
}

interface QuestionRow {
  id: string;
  code: string;
  level: number;
  categoryCode: string;
  category: { code: string; name: string };
  sectionTitle: string | null;
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: "A" | "B" | "C" | "D";
  explanation: string | null;
}

interface TechOption {
  id: string;
  employeeCode: string;
  fullName: string;
  currentLevel: number | null;
}

interface ManagerSessionRow {
  id: string;
  title: string;
  level: number;
  durationMinutes: number;
  questionCount: number;
  selectionMode: "ALL" | "RANDOM";
  passScore: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  accessPin: string | null;
  maxAttempts: number;
  status: "DRAFT" | "OPEN" | "CLOSED";
  sourceFilename?: string | null;
  createdAt: string;
  createdBy: { fullName: string };
  _count: { participants: number; attempts: number };
}

interface TechSessionRow {
  id: string;
  title: string;
  level: number;
  durationMinutes: number;
  questionCount: number;
  passScore: number;
  maxAttempts: number;
  status: "DRAFT" | "OPEN" | "CLOSED";
  requiresPin: boolean;
  note: string | null;
  attempts: Array<{
    id: string;
    attemptNumber: number;
    status: "IN_PROGRESS" | "SUBMITTED" | "TIMED_OUT";
    score: number | null;
    correctCount: number | null;
    totalQuestions: number;
    passed: boolean | null;
    submittedAt: string | null;
  }>;
}

const SESSION_STATUS_VI: Record<string, { label: string; variant: "secondary" | "success" | "outline" }> = {
  DRAFT: { label: "Nháp", variant: "secondary" },
  OPEN: { label: "Đang mở", variant: "success" },
  CLOSED: { label: "Đã đóng", variant: "outline" },
};

export function ExamsClient({
  user,
  technicians,
  initialTab = "sessions",
}: {
  user: SessionUser;
  technicians: TechOption[];
  initialTab?: string;
}) {
  const router = useRouter();
  const isMgrView = canViewExamsManagement(user.role);
  const canEdit = canManageExams(user.role);

  const [tab, setTab] = useState(initialTab);
  const [meta, setMeta] = useState<ExamMeta | null>(null);
  const [sessions, setSessions] = useState<ManagerSessionRow[] | TechSessionRow[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);

  // Question bank state
  const [questions, setQuestions] = useState<QuestionRow[]>([]);
  const [loadingQ, setLoadingQ] = useState(false);
  const [qSearch, setQSearch] = useState("");
  const [qLevel, setQLevel] = useState("ALL");
  const [qCategory, setQCategory] = useState("ALL");

  // Question modal
  const [qModalOpen, setQModalOpen] = useState(false);
  const [editingQ, setEditingQ] = useState<QuestionRow | null>(null);
  const [savingQ, setSavingQ] = useState(false);
  const [qForm, setQForm] = useState({
    code: "",
    level: "5",
    categoryCode: "DONG_CO",
    sectionTitle: "",
    question: "",
    optionA: "",
    optionB: "",
    optionC: "",
    optionD: "",
    correctAnswer: "A" as "A" | "B" | "C" | "D",
    explanation: "",
  });
  const [deleteQTarget, setDeleteQTarget] = useState<QuestionRow | null>(null);

  // Import questions
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importRes, setImportRes] = useState<{ importedCount: number; errorCount: number; errors: Array<{ row: string; code: string; reason: string }> } | null>(null);

  // Create session modal
  const [sModalOpen, setSModalOpen] = useState(false);
  const [fileExamOpen, setFileExamOpen] = useState(false);
  const [savingS, setSavingS] = useState(false);
  const [sForm, setSForm] = useState({
    title: "",
    level: "1",
    durationMinutes: 25,
    questionCount: 20,
    selectionMode: "ALL" as "ALL" | "RANDOM",
    passScore: 75,
    shuffleQuestions: true,
    shuffleOptions: true,
    showExplanationAfterSubmit: true,
    trackTabSwitches: true,
    accessPin: "",
    maxAttempts: 1,
    status: "OPEN" as "DRAFT" | "OPEN",
    note: "",
    participantIds: [] as string[],
  });

  // Start exam PIN modal (KTV)
  const [pinModalSession, setPinModalSession] = useState<TechSessionRow | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [starting, setStarting] = useState(false);

  const loadMeta = useCallback(async () => {
    const res = await fetch("/api/exams/meta", { cache: "no-store" });
    if (res.ok) setMeta(await res.json());
  }, []);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const res = await fetch("/api/exams/sessions", { cache: "no-store" });
      const json = await res.json();
      if (res.ok) setSessions(json.sessions ?? []);
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  const loadQuestions = useCallback(async () => {
    if (!isMgrView) return;
    setLoadingQ(true);
    try {
      const params = new URLSearchParams();
      if (qLevel !== "ALL") params.set("level", qLevel);
      if (qCategory !== "ALL") params.set("categoryCode", qCategory);
      if (qSearch.trim()) params.set("q", qSearch.trim());
      const res = await fetch(`/api/exams/questions?${params.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (res.ok) setQuestions(json.questions ?? []);
    } finally {
      setLoadingQ(false);
    }
  }, [isMgrView, qLevel, qCategory, qSearch]);

  useEffect(() => {
    void loadMeta();
    void loadSessions();
  }, [loadMeta, loadSessions]);

  useEffect(() => {
    if (!isMgrView) return;
    const t = setTimeout(() => void loadQuestions(), 200);
    return () => clearTimeout(t);
  }, [isMgrView, loadQuestions]);

  const applyTemplateDefaults = (lvStr: string) => {
    const lv = Number(lvStr);
    const tpl = meta?.templates.find((t) => t.level === lv);
    const avail = meta?.countsByLevel[lv] ?? 0;
    setSForm((prev) => ({
      ...prev,
      level: lvStr,
      title: tpl ? `${tpl.title} — ${new Date().toLocaleDateString("vi-VN")}` : `Đợt thi Bậc ${lv}`,
      durationMinutes: tpl?.durationMinutes ?? 30,
      questionCount: avail || tpl?.questionCount || 20,
      passScore: tpl?.passScore ?? 75,
      shuffleQuestions: true,
      shuffleOptions: true,
    }));
  };

  const openCreateSession = () => {
    const lv = "1";
    const tpl = meta?.templates.find((t) => t.level === 1);
    const avail = meta?.countsByLevel[1] ?? 20;
    setSForm({
      title: tpl ? `${tpl.title} — ${new Date().toLocaleDateString("vi-VN")}` : "Đợt thi Bậc 1",
      level: lv,
      durationMinutes: tpl?.durationMinutes ?? 25,
      questionCount: avail,
      selectionMode: "ALL",
      passScore: tpl?.passScore ?? 75,
      shuffleQuestions: true,
      shuffleOptions: true,
      showExplanationAfterSubmit: true,
      trackTabSwitches: true,
      accessPin: "",
      maxAttempts: 1,
      status: "OPEN",
      note: "",
      participantIds: technicians.map((t) => t.id),
    });
    setSModalOpen(true);
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingS(true);
    try {
      const lv = Number(sForm.level);
      const avail = meta?.countsByLevel[lv] ?? sForm.questionCount;
      const finalCount = sForm.selectionMode === "ALL" ? avail : Math.min(sForm.questionCount, Math.max(1, avail));
      const res = await fetch("/api/exams/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...sForm,
          level: lv,
          questionCount: finalCount,
          accessPin: sForm.accessPin.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể tạo đợt thi");
      toast.success("Đã tạo đợt thi mới.");
      setSModalOpen(false);
      await loadSessions();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi tạo đợt thi");
    } finally {
      setSavingS(false);
    }
  };

  const handleStartExam = async (session: TechSessionRow, pin?: string) => {
    setStarting(true);
    try {
      const res = await fetch(`/api/exams/sessions/${session.id}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể bắt đầu bài thi");
      setPinModalSession(null);
      setPinInput("");
      router.push(`/exams/take/${json.attemptId}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi vào thi");
    } finally {
      setStarting(false);
    }
  };

  const openCreateQ = () => {
    setEditingQ(null);
    const nextIdx = (meta?.countsByLevel[5] ?? 0) + 1;
    setQForm({
      code: `KTV-B5-${String(nextIdx).padStart(2, "0")}`,
      level: "5",
      categoryCode: meta?.categories[0]?.code ?? "DONG_CO",
      sectionTitle: "",
      question: "",
      optionA: "",
      optionB: "",
      optionC: "",
      optionD: "",
      correctAnswer: "A",
      explanation: "",
    });
    setQModalOpen(true);
  };

  const openEditQ = (q: QuestionRow) => {
    setEditingQ(q);
    setQForm({
      code: q.code,
      level: String(q.level),
      categoryCode: q.categoryCode,
      sectionTitle: q.sectionTitle ?? "",
      question: q.question,
      optionA: q.optionA,
      optionB: q.optionB,
      optionC: q.optionC,
      optionD: q.optionD,
      correctAnswer: q.correctAnswer,
      explanation: q.explanation ?? "",
    });
    setQModalOpen(true);
  };

  const handleSaveQ = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingQ(true);
    try {
      const res = await fetch(editingQ ? `/api/exams/questions/${editingQ.id}` : "/api/exams/questions", {
        method: editingQ ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(!editingQ ? { code: qForm.code.trim().toUpperCase() } : {}),
          level: Number(qForm.level),
          categoryCode: qForm.categoryCode,
          sectionTitle: qForm.sectionTitle.trim() || null,
          question: qForm.question.trim(),
          optionA: qForm.optionA.trim(),
          optionB: qForm.optionB.trim(),
          optionC: qForm.optionC.trim(),
          optionD: qForm.optionD.trim(),
          correctAnswer: qForm.correctAnswer,
          explanation: qForm.explanation.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Lưu câu hỏi thất bại");
      toast.success(editingQ ? "Đã cập nhật câu hỏi (không ảnh hưởng bài thi đã nộp)." : "Đã thêm câu hỏi mới.");
      setQModalOpen(false);
      await Promise.all([loadMeta(), loadQuestions()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi lưu");
    } finally {
      setSavingQ(false);
    }
  };

  const handleDeleteQ = async (reason?: string) => {
    if (!deleteQTarget) return;
    const res = await fetch(`/api/exams/questions/${deleteQTarget.id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      toast.error(j.error || "Xóa thất bại");
      return;
    }
    toast.success(`Đã chuyển câu ${deleteQTarget.code} vào Thùng rác.`);
    await Promise.all([loadMeta(), loadQuestions()]);
  };

  const handleImportQ = async () => {
    if (!importFile) return;
    setImporting(true);
    setImportRes(null);
    try {
      const fd = new FormData();
      fd.append("file", importFile);
      const res = await fetch("/api/exams/questions/import", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Nhập file thất bại");
      setImportRes(json);
      if (json.importedCount > 0) {
        toast.success(`Đã import ${json.importedCount} câu hỏi.`);
        await Promise.all([loadMeta(), loadQuestions()]);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi import");
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* TECHNICIAN VIEW */}
      {!isMgrView && (
        <div className="space-y-4">
          {loadingSessions ? (
            <div className="flex items-center justify-center py-12 text-slate-500">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Đang tải...
            </div>
          ) : (sessions as TechSessionRow[]).length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center text-sm text-slate-500">
                Hiện tại bạn chưa được gán vào đợt thi nào.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {(sessions as TechSessionRow[]).map((s) => {
                const inProg = s.attempts.find((a) => a.status === "IN_PROGRESS");
                const canStart = s.status === "OPEN" && (Boolean(inProg) || s.attempts.length < s.maxAttempts);
                return (
                  <Card key={s.id} className="flex flex-col justify-between">
                    <CardHeader>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <CardTitle className="text-base">{s.title}</CardTitle>
                          <CardDescription className="mt-1">
                            Bậc {s.level} • {s.questionCount} câu • {s.durationMinutes} phút • Đạt ≥ {s.passScore}/100
                          </CardDescription>
                        </div>
                        <Badge variant={SESSION_STATUS_VI[s.status]?.variant ?? "secondary"}>
                          {SESSION_STATUS_VI[s.status]?.label ?? s.status}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                        <span>
                          Lượt đã thi: <strong>{s.attempts.length}/{s.maxAttempts}</strong>
                        </span>
                        {s.requiresPin && (
                          <Badge variant="outline" className="gap-1">
                            <Lock className="h-3 w-3" /> Yêu cầu PIN
                          </Badge>
                        )}
                      </div>

                      {s.attempts.length > 0 && (
                        <div className="divide-y rounded-md border bg-slate-50 text-xs">
                          {s.attempts.map((a) => (
                            <div key={a.id} className="flex items-center justify-between px-3 py-2">
                              <span>
                                Lần {a.attemptNumber}:{" "}
                                {a.status === "IN_PROGRESS" ? (
                                  <Badge variant="warning">Đang làm dở</Badge>
                                ) : (
                                  <strong className={a.passed ? "text-emerald-700" : "text-red-700"}>
                                    {a.score?.toFixed(1)}/100 ({a.correctCount}/{a.totalQuestions})
                                  </strong>
                                )}
                              </span>
                              {a.status === "IN_PROGRESS" ? (
                                <Link href={`/exams/take/${a.id}`} className="font-semibold text-primary hover:underline">
                                  Làm tiếp →
                                </Link>
                              ) : (
                                <Link href={`/exams/results/${a.id}`} className="font-medium text-primary hover:underline">
                                  Xem kết quả
                                </Link>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {canStart && (
                        <Button
                          className="w-full"
                          disabled={starting}
                          onClick={() => {
                            if (inProg) {
                              router.push(`/exams/take/${inProg.id}`);
                            } else if (s.requiresPin) {
                              setPinInput("");
                              setPinModalSession(s);
                            } else {
                              void handleStartExam(s);
                            }
                          }}
                        >
                          <Play className="h-4 w-4" />
                          {inProg ? "Vào làm tiếp bài đang dở" : "Bắt đầu làm bài"}
                        </Button>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MANAGER VIEW */}
      {isMgrView && (
        <Tabs value={tab} onValueChange={setTab}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TabsList>
              <TabsTrigger value="sessions">
                <ClipboardCheck className="h-3.5 w-3.5" />
                Đợt thi ({sessions.length})
              </TabsTrigger>
              <TabsTrigger value="bank">
                <BookOpen className="h-3.5 w-3.5" />
                Ngân hàng ({meta ? Object.values(meta.countsByLevel).reduce((a, b) => a + b, 0) : 0})
              </TabsTrigger>
            </TabsList>

            {canEdit && tab === "sessions" && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setFileExamOpen(true)}>
                  <FileUp className="h-3.5 w-3.5" />
                  Tạo đề từ file
                </Button>
                <Button size="sm" onClick={openCreateSession}>
                  <Plus className="h-3.5 w-3.5" />
                  Mở đợt thi
                </Button>
              </div>
            )}
            {canEdit && tab === "bank" && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    window.location.href = "/api/exams/questions/template";
                  }}
                >
                  <Download className="h-3.5 w-3.5" />
                  Excel mẫu
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setImportFile(null);
                    setImportRes(null);
                    setImportOpen(true);
                  }}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Nhập file
                </Button>
                <Button size="sm" onClick={openCreateQ}>
                  <Plus className="h-3.5 w-3.5" />
                  Thêm câu hỏi
                </Button>
              </div>
            )}
          </div>

          <TabsContent value="sessions">
            <Card>
              <CardContent className="p-0">
                {loadingSessions ? (
                  <div className="flex justify-center py-10 text-slate-500">
                    <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Đang tải...
                  </div>
                ) : (sessions as ManagerSessionRow[]).length === 0 ? (
                  <p className="py-10 text-center text-sm text-slate-500">
                    Chưa có đợt thi nào. Bấm &quot;Tạo đề từ file&quot; hoặc &quot;Mở đợt thi&quot; để khởi tạo.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-12 text-center">STT</TableHead>
                        <TableHead>Tên đợt thi</TableHead>
                        <TableHead>Bậc</TableHead>
                        <TableHead>Cấu hình</TableHead>
                        <TableHead>Trộn đề</TableHead>
                        <TableHead>PIN</TableHead>
                        <TableHead>Thí sinh / Bài nộp</TableHead>
                        <TableHead>Trạng thái</TableHead>
                        <TableHead className="text-right">Chi tiết</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(sessions as ManagerSessionRow[]).map((s, idx) => (
                        <TableRow key={s.id}>
                          <TableCell className="text-center text-xs tabular-nums text-slate-500">{idx + 1}</TableCell>
                          <TableCell>
                            <Link href={`/exams/sessions/${s.id}`} className="font-semibold text-primary hover:underline">
                              {s.title}
                            </Link>
                            <p className="text-xs text-slate-500">
                              {formatDateTime(s.createdAt)}
                              {s.sourceFilename && (
                                <span className="ml-1.5 text-slate-600">· Từ tệp: {s.sourceFilename}</span>
                              )}
                            </p>
                          </TableCell>
                          <TableCell>
                            <Badge variant="info">Bậc {s.level}</Badge>
                          </TableCell>
                          <TableCell className="text-xs text-slate-700">
                            {s.questionCount} câu ({s.selectionMode === "ALL" ? "tất cả" : "ngẫu nhiên"}) • {s.durationMinutes}p • Đạt ≥ {s.passScore}
                          </TableCell>
                          <TableCell className="text-xs">
                            <span className="inline-flex items-center gap-1 text-slate-600">
                              <Shuffle className="h-3.5 w-3.5" />
                              {s.shuffleQuestions ? "Câu" : "—"} / {s.shuffleOptions ? "Đáp án" : "—"}
                            </span>
                          </TableCell>
                          <TableCell className="font-mono text-xs">{s.accessPin ?? "Không"}</TableCell>
                          <TableCell className="tabular-nums text-xs">
                            {s._count.participants} thí sinh / {s._count.attempts} lượt
                          </TableCell>
                          <TableCell>
                            <Badge variant={SESSION_STATUS_VI[s.status]?.variant ?? "secondary"}>
                              {SESSION_STATUS_VI[s.status]?.label ?? s.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button variant="ghost" size="sm" asChild>
                              <Link href={`/exams/sessions/${s.id}`}>
                                <Eye className="h-4 w-4" /> Mở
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

          <TabsContent value="bank" className="space-y-3">
            {/* Compact inline level filter pills + flat search/filter toolbar */}
            <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
              {meta && (
                <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border bg-white p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setQLevel("ALL")}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                      qLevel === "ALL" ? "bg-primary text-white" : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    Tất cả
                  </button>
                  {[1, 2, 3, 4, 5].map((lv) => {
                    const cnt = meta.countsByLevel[lv] ?? 0;
                    const active = qLevel === String(lv);
                    return (
                      <button
                        key={lv}
                        type="button"
                        onClick={() => setQLevel(active ? "ALL" : String(lv))}
                        className={`rounded-md px-2.5 py-1 font-medium tabular-nums transition-colors ${
                          active
                            ? "bg-primary text-white"
                            : cnt === 0
                            ? "text-amber-700 hover:bg-amber-50"
                            : "text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        Bậc {lv} ({cnt})
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-1 flex-wrap items-center gap-2 lg:justify-end">
                <div className="relative min-w-[180px] flex-1 lg:max-w-[240px]">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <Input
                    placeholder="Tìm mã, nội dung..."
                    value={qSearch}
                    onChange={(e) => setQSearch(e.target.value)}
                    className="h-8 bg-white pl-8 text-xs"
                  />
                </div>
                <Select value={qCategory} onValueChange={setQCategory}>
                  <SelectTrigger className="h-8 w-40 bg-white text-xs">
                    <SelectValue placeholder="Nhóm hệ thống" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Mọi nhóm</SelectItem>
                    {meta?.categories.map((c) => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Compact answer-distribution bias pill */}
            {!loadingQ &&
              qLevel !== "ALL" &&
              qCategory === "ALL" &&
              !qSearch.trim() &&
              questions.length >= 5 &&
              (() => {
                const counts: Record<"A" | "B" | "C" | "D", number> = { A: 0, B: 0, C: 0, D: 0 };
                for (const q of questions) counts[q.correctAnswer] += 1;
                const entries = (Object.entries(counts) as Array<["A" | "B" | "C" | "D", number]>).sort((a, b) => b[1] - a[1]);
                const top = entries[0];
                if (!top || top[1] / questions.length <= 0.5) return null;
                const pct = Math.round((top[1] / questions.length) * 100);
                return (
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-900">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>
                      Đáp án {top[0]} chiếm {top[1]}/{questions.length} ({pct}%) — đã bật trộn mặc định
                    </span>
                  </div>
                );
              })()}

            {/* Flat single-card question list */}
            <Card>
              <CardContent className="p-0">
                {loadingQ ? (
                  <div className="flex justify-center py-10 text-xs text-slate-500">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Đang tải...
                  </div>
                ) : questions.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-500">Không có câu hỏi nào khớp bộ lọc.</div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {questions.map((q, idx) => (
                      <div key={q.id} className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-slate-50/50">
                        <span className="mt-0.5 w-6 shrink-0 text-center text-xs font-medium tabular-nums text-slate-400">
                          {idx + 1}.
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                            <span className="font-mono font-semibold text-primary">{q.code}</span>
                            <span>·</span>
                            <span>Bậc {q.level}</span>
                            <span>·</span>
                            <span>{q.category.name}</span>
                          </div>
                          <p className="text-[13.5px] font-medium text-slate-900">{q.question}</p>
                          <div className="grid gap-x-4 gap-y-0.5 pt-0.5 text-xs sm:grid-cols-2">
                            {(["A", "B", "C", "D"] as const).map((k) => {
                              const text = q[`option${k}`];
                              const isCorrect = q.correctAnswer === k;
                              return (
                                <div
                                  key={k}
                                  className={`flex items-start gap-1 ${
                                    isCorrect ? "font-semibold text-emerald-700" : "text-slate-600"
                                  }`}
                                >
                                  {isCorrect && <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                                  <span>
                                    {k}. {text}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                          {q.explanation && (
                            <details className="pt-0.5 text-xs text-slate-500">
                              <summary className="cursor-pointer select-none font-medium text-slate-500 hover:text-slate-800">
                                Giải thích
                              </summary>
                              <p className="mt-1 text-slate-600">{q.explanation}</p>
                            </details>
                          )}
                        </div>
                        {canEdit && (
                          <div className="flex shrink-0 items-center">
                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEditQ(q)} title="Sửa">
                              <Pencil className="h-3.5 w-3.5 text-slate-600" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setDeleteQTarget(q)} title="Xóa">
                              <Trash2 className="h-3.5 w-3.5 text-red-600" />
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}

      {/* Create Session Modal */}
      <Dialog open={sModalOpen} onOpenChange={setSModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Mở đợt thi mới</DialogTitle>
            <DialogDescription>Tự động bật trộn câu hỏi và đáp án A/B/C/D.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateSession} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Tên đợt thi *</Label>
                <Input required value={sForm.title} onChange={(e) => setSForm({ ...sForm, title: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Bậc thi *</Label>
                <Select value={sForm.level} onValueChange={applyTemplateDefaults}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[1, 2, 3, 4, 5].map((lv) => (
                      <SelectItem key={lv} value={String(lv)} disabled={(meta?.countsByLevel[lv] ?? 0) === 0}>
                        Bậc {lv} ({meta?.countsByLevel[lv] ?? 0} câu khả dụng)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Chế độ lấy câu hỏi</Label>
                <Select
                  value={sForm.selectionMode}
                  onValueChange={(v) => setSForm({ ...sForm, selectionMode: v as "ALL" | "RANDOM" })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Lấy tất cả ({meta?.countsByLevel[Number(sForm.level)] ?? 0} câu)</SelectItem>
                    <SelectItem value="RANDOM">Bốc ngẫu nhiên</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {sForm.selectionMode === "RANDOM" && (
                <div className="space-y-1.5">
                  <Label>Số câu lấy</Label>
                  <Input
                    type="number"
                    min={1}
                    max={meta?.countsByLevel[Number(sForm.level)] ?? 100}
                    value={sForm.questionCount}
                    onChange={(e) => setSForm({ ...sForm, questionCount: Number(e.target.value) || 1 })}
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <Label>Thời gian làm bài (phút)</Label>
                <Input
                  type="number"
                  min={5}
                  max={180}
                  value={sForm.durationMinutes}
                  onChange={(e) => setSForm({ ...sForm, durationMinutes: Number(e.target.value) || 25 })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Điểm đạt (/100)</Label>
                <Input
                  type="number"
                  min={1}
                  max={100}
                  value={sForm.passScore}
                  onChange={(e) => setSForm({ ...sForm, passScore: Number(e.target.value) || 75 })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Số lượt thi tối đa / người</Label>
                <Input
                  type="number"
                  min={1}
                  max={10}
                  value={sForm.maxAttempts}
                  onChange={(e) => setSForm({ ...sForm, maxAttempts: Number(e.target.value) || 1 })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Mã PIN vào thi (tùy chọn)</Label>
                <Input
                  value={sForm.accessPin}
                  onChange={(e) => setSForm({ ...sForm, accessPin: e.target.value })}
                  placeholder="Để trống nếu không cần PIN"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Trạng thái ban đầu</Label>
                <Select value={sForm.status} onValueChange={(v) => setSForm({ ...sForm, status: v as "DRAFT" | "OPEN" })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="OPEN">Mở ngay (thí sinh thấy ngay)</SelectItem>
                    <SelectItem value="DRAFT">Lưu nháp</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-2.5 rounded-md border bg-slate-50 p-3 sm:grid-cols-2">
              <label className="flex items-center justify-between text-xs font-medium">
                <span>Trộn thứ tự câu hỏi</span>
                <Switch checked={sForm.shuffleQuestions} onCheckedChange={(v) => setSForm({ ...sForm, shuffleQuestions: v })} />
              </label>
              <label className="flex items-center justify-between text-xs font-medium">
                <span>Trộn thứ tự đáp án A/B/C/D</span>
                <Switch checked={sForm.shuffleOptions} onCheckedChange={(v) => setSForm({ ...sForm, shuffleOptions: v })} />
              </label>
              <label className="flex items-center justify-between text-xs font-medium">
                <span>Cho xem giải thích sau nộp</span>
                <Switch
                  checked={sForm.showExplanationAfterSubmit}
                  onCheckedChange={(v) => setSForm({ ...sForm, showExplanationAfterSubmit: v })}
                />
              </label>
              <label className="flex items-center justify-between text-xs font-medium">
                <span>Đếm số lần chuyển tab</span>
                <Switch checked={sForm.trackTabSwitches} onCheckedChange={(v) => setSForm({ ...sForm, trackTabSwitches: v })} />
              </label>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>Chọn thí sinh ({sForm.participantIds.length} đã chọn)</Label>
                <div className="flex gap-2 text-xs">
                  <button
                    type="button"
                    className="text-primary hover:underline"
                    onClick={() => setSForm({ ...sForm, participantIds: technicians.map((t) => t.id) })}
                  >
                    Chọn tất cả
                  </button>
                  <button
                    type="button"
                    className="text-slate-500 hover:underline"
                    onClick={() => setSForm({ ...sForm, participantIds: [] })}
                  >
                    Bỏ chọn
                  </button>
                </div>
              </div>
              {technicians.length === 0 ? (
                <p className="rounded border bg-amber-50 p-2.5 text-xs text-amber-800">
                  Chưa có nhân sự KTV nào trong hệ thống. Bạn có thể tạo đợt thi trước rồi thêm thí sinh sau khi import nhân sự.
                </p>
              ) : (
                <div className="grid max-h-40 gap-1.5 overflow-y-auto rounded-md border p-2.5 sm:grid-cols-2">
                  {technicians.map((t, idx) => {
                    const checked = sForm.participantIds.includes(t.id);
                    return (
                      <label key={t.id} className="flex cursor-pointer items-center gap-2 text-xs">
                        <span className="w-5 shrink-0 text-right tabular-nums text-slate-400">{idx + 1}.</span>
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(v) => {
                            setSForm((prev) => ({
                              ...prev,
                              participantIds: v
                                ? [...prev.participantIds, t.id]
                                : prev.participantIds.filter((id) => id !== t.id),
                            }));
                          }}
                        />
                        <span className="truncate">
                          {t.fullName} {t.currentLevel ? `(B${t.currentLevel})` : ""}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSModalOpen(false)} disabled={savingS}>
                Hủy
              </Button>
              <Button type="submit" disabled={savingS}>
                {savingS && <Loader2 className="h-4 w-4 animate-spin" />}
                Tạo đợt thi
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Question CRUD Modal */}
      <Dialog open={qModalOpen} onOpenChange={setQModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingQ ? `Sửa câu hỏi: ${editingQ.code}` : "Thêm câu hỏi mới"}</DialogTitle>
            {editingQ && <DialogDescription>Không ảnh hưởng điểm các bài thi đã nộp.</DialogDescription>}
          </DialogHeader>
          <form onSubmit={handleSaveQ} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Mã câu hỏi *</Label>
                <Input
                  required
                  disabled={Boolean(editingQ)}
                  value={qForm.code}
                  onChange={(e) => setQForm({ ...qForm, code: e.target.value.toUpperCase() })}
                />
              </div>
              <div className="space-y-1">
                <Label>Bậc (1–5) *</Label>
                <Select value={qForm.level} onValueChange={(v) => setQForm({ ...qForm, level: v })}>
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
              <div className="space-y-1">
                <Label>Đáp án đúng *</Label>
                <Select
                  value={qForm.correctAnswer}
                  onValueChange={(v) => setQForm({ ...qForm, correctAnswer: v as "A" | "B" | "C" | "D" })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["A", "B", "C", "D"].map((k) => (
                      <SelectItem key={k} value={k}>
                        Đáp án {k}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label>Nhóm hệ thống *</Label>
              <Select value={qForm.categoryCode} onValueChange={(v) => setQForm({ ...qForm, categoryCode: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {meta?.categories.map((c) => (
                    <SelectItem key={c.code} value={c.code}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Nội dung câu hỏi *</Label>
              <Textarea required rows={3} value={qForm.question} onChange={(e) => setQForm({ ...qForm, question: e.target.value })} />
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {(["A", "B", "C", "D"] as const).map((k) => (
                <div key={k} className="space-y-1">
                  <Label>Đáp án {k} *</Label>
                  <Input
                    required
                    value={qForm[`option${k}`]}
                    onChange={(e) => setQForm({ ...qForm, [`option${k}`]: e.target.value })}
                  />
                </div>
              ))}
            </div>
            <div className="space-y-1">
              <Label>Giải thích đáp án</Label>
              <Textarea rows={2} value={qForm.explanation} onChange={(e) => setQForm({ ...qForm, explanation: e.target.value })} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setQModalOpen(false)} disabled={savingQ}>
                Hủy
              </Button>
              <Button type="submit" disabled={savingQ}>
                {savingQ && <Loader2 className="h-4 w-4 animate-spin" />}
                Lưu câu hỏi
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Import Questions Modal */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Nhập câu hỏi từ Excel / JSON</DialogTitle>
            <DialogDescription>
              Hỗ trợ{" "}
              <button
                type="button"
                onClick={() => {
                  window.location.href = "/api/exams/questions/template";
                }}
                className="font-medium text-primary underline"
              >
                file Excel mẫu
              </button>{" "}
              để khớp cột.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-3 transition-colors hover:border-slate-300 hover:bg-slate-50">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-slate-600 ring-1 ring-slate-200/80">
                <Upload className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-slate-800">
                  {importFile ? importFile.name : "Bấm để chọn tệp câu hỏi từ máy"}
                </p>
                <p className="text-[11px] text-slate-500">Hỗ trợ tệp Excel mẫu (.xlsx)</p>
              </div>
              <input
                type="file"
                accept=".xlsx,.json"
                className="hidden"
                onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
              />
            </label>
            {importRes && (
              <div className="space-y-2">
                <Alert variant={importRes.errorCount === 0 ? "success" : "warning"}>
                  <AlertDescription>
                    Thành công: <strong>{importRes.importedCount}</strong> • Bỏ qua/lỗi: <strong>{importRes.errorCount}</strong>
                  </AlertDescription>
                </Alert>
                {importRes.errors.length > 0 && (
                  <div className="max-h-40 overflow-y-auto rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800">
                    {importRes.errors.map((e, i) => (
                      <p key={i}>
                        {e.row} ({e.code}): {e.reason}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              Đóng
            </Button>
            <Button onClick={handleImportQ} disabled={!importFile || importing}>
              {importing && <Loader2 className="h-4 w-4 animate-spin" />}
              Import
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* PIN Modal */}
      <Dialog open={Boolean(pinModalSession)} onOpenChange={(v) => !v && setPinModalSession(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Nhập mã PIN vào thi</DialogTitle>
            <DialogDescription>{pinModalSession?.title}</DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="Nhập mã PIN do giám thị cung cấp"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setPinModalSession(null)}>
              Hủy
            </Button>
            <Button
              disabled={starting || !pinInput.trim()}
              onClick={() => pinModalSession && void handleStartExam(pinModalSession, pinInput.trim())}
            >
              {starting && <Loader2 className="h-4 w-4 animate-spin" />}
              Vào thi ngay
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteQTarget)}
        onOpenChange={(v) => !v && setDeleteQTarget(null)}
        title={`Xóa mềm câu hỏi ${deleteQTarget?.code}?`}
        description="Câu hỏi sẽ được đưa vào Thùng rác (có thể khôi phục sau) và không ảnh hưởng bài thi cũ."
        variant="destructive"
        onConfirm={handleDeleteQ}
      />

      <CreateExamFromFileDialog
        open={fileExamOpen}
        onOpenChange={setFileExamOpen}
        technicians={technicians}
        onCreated={async () => {
          await Promise.all([loadSessions(), loadMeta(), loadQuestions()]);
        }}
      />
    </div>
  );
}
