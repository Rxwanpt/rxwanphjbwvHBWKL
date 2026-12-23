"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Plus,
  Loader2,
  ArrowLeft,
  Send,
  CheckCircle2,
  RotateCcw,
  Megaphone,
  CalendarRange,
  Trash2,
  Paperclip,
  Copy,
  AlertTriangle,
  Download,
  Printer,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import type { LaborConfigJson, LaborSubItem } from "@/lib/config-types";
import { canApproveLaborHr, canPublishLabor, canReviewLaborManager, isManagerView } from "@/lib/rbac";
import { calculateLaborStageScore } from "@/lib/formulas";
import { formatDate, formatPeriodLabel } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePeriod, usePeriodGuard } from "@/components/shared/period-context";
import { SaveStatusBadge } from "@/components/shared/save-status-badge";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { PrintHeader, PrintSignatureBlock, type CompanyInfo } from "@/components/shared/print-header";
import { useAutosave } from "@/hooks/use-autosave";
import { toast } from "sonner";

interface RegItem {
  code: string;
  order: number;
  title: string;
  maxPoints: number;
  inputType: "CHECKLIST_REPEATABLE" | "SINGLE_CHOICE_MUTUALLY_EXCLUSIVE" | "NUMERIC_DEDUCTION";
  optionsJson: LaborSubItem[] | null;
}

interface EntryDraft {
  itemCode: string;
  subItemCode: string | null;
  deductionPoints: number;
  occurredAt: string | null;
  reason: string | null;
  evidenceFileId: string | null;
  evidenceFilename?: string | null;
}

interface EvalRow {
  id: string;
  userId: string;
  periodYear: number;
  periodMonth: number;
  status: "DRAFT" | "SELF_SUBMITTED" | "MANAGER_REVIEWED" | "HR_APPROVED" | "PUBLISHED";
  baseScore: number;
  allowRepeatSnapshot: boolean;
  ratingBandsSnapshotJson: LaborConfigJson["rating_bands"];
  selfTotalDeduction: number;
  selfFinalScore: number;
  selfRatingLabel: string | null;
  managerTotalDeduction: number | null;
  managerFinalScore: number | null;
  managerRatingLabel: string | null;
  returnedReason: string | null;
  user: { id: string; employeeCode: string; fullName: string; position: { title: string } | null };
  entries?: Array<{
    itemCode: string;
    subItemCode: string | null;
    actorStage: "SELF" | "MANAGER";
    deductionPoints: number;
    occurredAt: string | null;
    reason: string | null;
    evidenceFileId: string | null;
    evidenceFile: { id: string; filename: string } | null;
  }>;
}

interface BoardRow {
  id: string;
  managerFinalScore: number;
  managerRatingCode: string;
  managerRatingLabel: string;
  publishedAt: string;
  user: { employeeCode: string; fullName: string; position: { title: string } | null };
}

interface MatrixRow {
  userId: string;
  employeeCode: string;
  fullName: string;
  positionTitle: string;
  months: Record<number, { score: number; code: string; published: boolean } | null>;
  counts: { TOT: number; KHA: number; TRUNG_BINH: number; YEU: number };
  avgScore: number | null;
}

const STATUS_BADGE: Record<string, { label: string; variant: "secondary" | "info" | "warning" | "success" }> = {
  DRAFT: { label: "Nháp", variant: "secondary" },
  SELF_SUBMITTED: { label: "B1 · Tự chấm", variant: "info" },
  MANAGER_REVIEWED: { label: "B2 · Quản đốc", variant: "warning" },
  HR_APPROVED: { label: "B3 · TCHC/GĐ", variant: "info" },
  PUBLISHED: { label: "B4 · Công bố", variant: "success" },
};

function gradeColor(code: string | null | undefined) {
  if (code === "TOT") return "bg-emerald-100 text-emerald-800 border-emerald-200";
  if (code === "KHA") return "bg-blue-100 text-blue-800 border-blue-200";
  if (code === "TRUNG_BINH") return "bg-amber-100 text-amber-800 border-amber-200";
  return "bg-red-100 text-red-800 border-red-200";
}

interface SimpleEmployee {
  id: string;
  fullName: string;
  position: { title: string } | null;
}

export function LaborClient({
  user,
  company,
  employees = [],
}: {
  user: SessionUser;
  company: CompanyInfo;
  employees?: SimpleEmployee[];
}) {
  const { year, month, setLocked: setPeriodLocked } = usePeriod();
  const isMgr = isManagerView(user.role);
  const canRevMgr = canReviewLaborManager(user.role);
  const canAppHr = canApproveLaborHr(user.role);
  const canPub = canPublishLabor(user.role);

  const [tab, setTab] = useState("sheets");
  const [locked, setLocked] = useState(false);

  const [regItems, setRegItems] = useState<RegItem[]>([]);
  const [regConfig, setRegConfig] = useState<LaborConfigJson | null>(null);
  const [evals, setEvals] = useState<EvalRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeEval, setActiveEval] = useState<EvalRow | null>(null);
  const [selfEntries, setSelfEntries] = useState<EntryDraft[]>([]);
  const [mgrEntries, setMgrEntries] = useState<EntryDraft[]>([]);
  const [returnOpen, setReturnOpen] = useState(false);
  const [onlyDeducted, setOnlyDeducted] = useState(false);
  const [singleModalOpen, setSingleModalOpen] = useState(false);
  const [singleUserId, setSingleUserId] = useState<string>(employees[0]?.id ?? "");

  // Public board & 12-month matrix
  const [board, setBoard] = useState<BoardRow[]>([]);
  const [matrixYear, setMatrixYear] = useState(year);
  const [matrix, setMatrix] = useState<MatrixRow[]>([]);

  useEffect(() => {
    (async () => {
      const res = await fetch("/api/labor/regulation", { cache: "no-store" });
      if (res.ok) {
        const j = await res.json();
        setRegItems(j.items ?? []);
        setRegConfig(j.config ?? null);
      }
    })();
  }, []);

  const loadEvals = useCallback(async () => {
    setLoading(true);
    try {
      const [r1, r2] = await Promise.all([
        fetch(`/api/labor/evaluations?year=${year}&month=${month}`, { cache: "no-store" }),
        fetch(`/api/labor/board?year=${year}&month=${month}`, { cache: "no-store" }),
      ]);
      if (r1.ok) {
        const j = await r1.json();
        setEvals(j.evaluations ?? []);
        const isLocked = Boolean(j.locked);
        setLocked(isLocked);
        setPeriodLocked(isLocked);
      }
      if (r2.ok) {
        const j = await r2.json();
        setBoard(j.rows ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [year, month, setPeriodLocked]);

  const loadMatrix = useCallback(async () => {
    const res = await fetch(`/api/labor/matrix?year=${matrixYear}`, { cache: "no-store" });
    if (res.ok) {
      const j = await res.json();
      setMatrix(j.matrix ?? []);
    }
  }, [matrixYear]);

  useEffect(() => {
    void loadEvals();
  }, [loadEvals]);

  useEffect(() => {
    void loadMatrix();
  }, [loadMatrix]);

  const openEval = async (id: string) => {
    const res = await fetch(`/api/labor/evaluations/${id}`, { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Không mở được phiếu");
      return;
    }
    const ev: EvalRow = json.evaluation;
    setActiveEval(ev);
    const isLocked = Boolean(json.locked);
    setLocked(isLocked);
    setPeriodLocked(isLocked);
    const mapDraft = (stage: "SELF" | "MANAGER"): EntryDraft[] =>
      (ev.entries ?? [])
        .filter((e) => e.actorStage === stage)
        .map((e) => ({
          itemCode: e.itemCode,
          subItemCode: e.subItemCode,
          deductionPoints: e.deductionPoints,
          occurredAt: e.occurredAt ? e.occurredAt.slice(0, 10) : null,
          reason: e.reason,
          evidenceFileId: e.evidenceFileId,
          evidenceFilename: e.evidenceFile?.filename ?? null,
        }));
    setSelfEntries(mapDraft("SELF"));
    setMgrEntries(mapDraft("MANAGER"));
  };

  const canEditSelf =
    Boolean(activeEval) &&
    !locked &&
    activeEval!.status === "DRAFT" &&
    (activeEval!.userId === user.id || user.role === "ADMIN" || user.role === "DIRECTOR");

  const canEditMgr =
    Boolean(activeEval) &&
    !locked &&
    canRevMgr &&
    activeEval!.status !== "PUBLISHED" &&
    (activeEval!.status !== "HR_APPROVED" || user.role === "ADMIN" || user.role === "DIRECTOR");

  const saveStage = async (evalId: string, actorStage: "SELF" | "MANAGER", entries: EntryDraft[]) => {
    const res = await fetch(`/api/labor/evaluations/${evalId}/entries`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        actorStage,
        entries: entries.map((e) => ({
          itemCode: e.itemCode,
          subItemCode: e.subItemCode,
          deductionPoints: e.deductionPoints,
          occurredAt: e.occurredAt,
          reason: e.reason,
          evidenceFileId: e.evidenceFileId,
        })),
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || "Lưu nháp thất bại");
  };

  const selfAutosave = useAutosave<{ evalId: string; entries: EntryDraft[] }>({
    delayMs: 800,
    enabled: canEditSelf,
    onSave: async ({ evalId, entries }) => saveStage(evalId, "SELF", entries),
  });

  const mgrAutosave = useAutosave<{ evalId: string; entries: EntryDraft[] }>({
    delayMs: 800,
    enabled: canEditMgr,
    onSave: async ({ evalId, entries }) => saveStage(evalId, "MANAGER", entries),
  });

  usePeriodGuard(async () => {
    await Promise.all([selfAutosave.flush(), mgrAutosave.flush()]);
    setActiveEval(null);
    setOnlyDeducted(false);
  });

  const updateStageEntries = (stage: "SELF" | "MANAGER", next: EntryDraft[]) => {
    if (!activeEval) return;
    if (stage === "SELF") {
      setSelfEntries(next);
      selfAutosave.schedule({ evalId: activeEval.id, entries: next });
    } else {
      setMgrEntries(next);
      mgrAutosave.schedule({ evalId: activeEval.id, entries: next });
    }
  };

  const handleUploadEvidence = async (stage: "SELF" | "MANAGER", idx: number, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/labor/evidence", { method: "POST", body: fd });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Tải chứng từ thất bại");
      return;
    }
    const list = stage === "SELF" ? [...selfEntries] : [...mgrEntries];
    const target = list[idx];
    if (!target) return;
    list[idx] = { ...target, evidenceFileId: json.file.id, evidenceFilename: json.file.filename };
    updateStageEntries(stage, list);
    toast.success(`Đã đính kèm ${json.file.filename}`);
  };

  const handleTransition = async (
    action: "SELF_SUBMIT" | "MANAGER_REVIEW" | "HR_APPROVE" | "PUBLISH" | "RETURN",
    reason?: string
  ) => {
    if (!activeEval) return;
    await Promise.all([selfAutosave.flush(), mgrAutosave.flush()]);
    const res = await fetch(`/api/labor/evaluations/${activeEval.id}/transition`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, reason }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Chuyển bước thất bại");
      return;
    }
    toast.success(
      action === "RETURN"
        ? "Đã trả lại phiếu yêu cầu sửa."
        : action === "PUBLISH"
        ? "Đã công bố phiếu lên Bảng tin nội bộ!"
        : "Đã chuyển bước duyệt thành công."
    );
    await loadEvals();
    await openEval(activeEval.id);
    await loadMatrix();
  };

  const handleCreateOwnOrBulk = async (bulk: boolean, targetUserId?: string) => {
    const res = await fetch("/api/labor/evaluations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bulk,
        ...(!bulk && targetUserId ? { userId: targetUserId } : {}),
        periodYear: year,
        periodMonth: month,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Không thể tạo phiếu");
      return;
    }
    if (bulk) {
      toast.success(`Đã tạo ${json.createdCount} phiếu (bỏ qua ${json.skipped} đã có).`);
      await loadEvals();
    } else {
      toast.success("Đã mở phiếu bình xét.");
      setSingleModalOpen(false);
      await loadEvals();
      await openEval(json.evaluation.id);
    }
  };

  const bands = activeEval?.ratingBandsSnapshotJson ?? regConfig?.rating_bands ?? [];
  const baseScore = activeEval?.baseScore ?? 100;
  const selfScore = calculateLaborStageScore(baseScore, selfEntries, bands);
  const mgrScore = calculateLaborStageScore(baseScore, mgrEntries, bands);

  const renderStageColumn = (item: RegItem, stage: "SELF" | "MANAGER", editable: boolean) => {
    const entries = stage === "SELF" ? selfEntries : mgrEntries;
    const itemEntries = entries
      .map((e, globalIdx) => ({ e, globalIdx }))
      .filter((x) => x.e.itemCode === item.code);

    if (item.inputType === "SINGLE_CHOICE_MUTUALLY_EXCLUSIVE") {
      const options = item.optionsJson ?? [];
      const selected = itemEntries[0]?.e.subItemCode ?? options[0]?.code ?? "";
      return (
        <RadioGroup
          disabled={!editable}
          value={selected}
          onValueChange={(val) => {
            const opt = options.find((o) => o.code === val);
            if (!opt) return;
            const others = entries.filter((e) => e.itemCode !== item.code);
            updateStageEntries(stage, [
              ...others,
              {
                itemCode: item.code,
                subItemCode: opt.code,
                deductionPoints: opt.deduction_points,
                occurredAt: null,
                reason: null,
                evidenceFileId: null,
              },
            ]);
          }}
          className="space-y-1.5"
        >
          {options.map((opt) => (
            <label key={opt.code} className="flex cursor-pointer items-start gap-2 rounded border bg-slate-50/70 p-2 text-xs">
              <RadioGroupItem value={opt.code} className="mt-0.5" />
              <span className="flex-1">
                {opt.description}{" "}
                {opt.deduction_points === 0 ? (
                  <strong className="text-emerald-700">(Không trừ)</strong>
                ) : (
                  <strong className="text-red-700">(-{opt.deduction_points}đ)</strong>
                )}
              </span>
            </label>
          ))}
        </RadioGroup>
      );
    }

    if (item.inputType === "NUMERIC_DEDUCTION") {
      const curEntry = itemEntries[0];
      const val = curEntry?.e.deductionPoints ?? 0;
      const note = curEntry?.e.reason ?? "";
      return (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Input
              type="number"
              min={0}
              max={item.maxPoints}
              step={0.5}
              disabled={!editable}
              value={val}
              onChange={(e) => {
                let n = Number(e.target.value);
                if (!Number.isFinite(n) || n < 0) n = 0;
                if (n > item.maxPoints) {
                  n = item.maxPoints;
                  toast.warning(`Mục ${item.order} tối đa trừ ${item.maxPoints}đ.`);
                }
                const others = entries.filter((x) => x.itemCode !== item.code);
                updateStageEntries(stage, [
                  ...others,
                  {
                    itemCode: item.code,
                    subItemCode: null,
                    deductionPoints: n,
                    occurredAt: null,
                    reason: note,
                    evidenceFileId: null,
                  },
                ]);
              }}
              className="h-8 w-24 text-xs font-semibold tabular-nums"
            />
            <span className="text-xs text-slate-500">/ tối đa {item.maxPoints}đ</span>
          </div>
          <Input
            disabled={!editable}
            value={note}
            onChange={(e) => {
              const others = entries.filter((x) => x.itemCode !== item.code);
              updateStageEntries(stage, [
                ...others,
                {
                  itemCode: item.code,
                  subItemCode: null,
                  deductionPoints: val,
                  occurredAt: null,
                  reason: e.target.value,
                  evidenceFileId: null,
                },
              ]);
            }}
            placeholder="Ghi chú/lý do trừ..."
            className="h-7 text-xs"
          />
        </div>
      );
    }

    // CHECKLIST_REPEATABLE
    const subItems = item.optionsJson ?? [];
    const allowRepeat = activeEval?.allowRepeatSnapshot ?? true;
    const subtotal = itemEntries.reduce((s, x) => s + x.e.deductionPoints, 0);

    return (
      <div className="space-y-2">
        {editable && (
          <Select
            value=""
            onValueChange={(code) => {
              const sub = subItems.find((s) => s.code === code);
              if (!sub) return;
              if (!allowRepeat && itemEntries.some((x) => x.e.subItemCode === sub.code)) {
                toast.warning("Kỳ này không bật trừ lặp lỗi giống nhau.");
                return;
              }
              updateStageEntries(stage, [
                ...entries,
                {
                  itemCode: item.code,
                  subItemCode: sub.code,
                  deductionPoints: sub.deduction_points,
                  occurredAt: new Date().toISOString().slice(0, 10),
                  reason: "",
                  evidenceFileId: null,
                },
              ]);
            }}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue placeholder="+ Thêm lỗi vi phạm..." />
            </SelectTrigger>
            <SelectContent className="max-w-[380px]">
              {subItems.map((s) => (
                <SelectItem key={s.code} value={s.code} className="whitespace-normal leading-snug">
                  (-{s.deduction_points}đ) {s.description}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {itemEntries.length === 0 ? (
          <p className="text-xs italic text-slate-500">Không có lỗi vi phạm (0đ).</p>
        ) : (
          <div className="space-y-1.5">
            {itemEntries.map(({ e, globalIdx }) => {
              const sub = subItems.find((s) => s.code === e.subItemCode);
              return (
                <div key={globalIdx} className="space-y-1 rounded border border-red-200 bg-red-50/40 p-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium text-slate-800">
                      <span className="font-bold text-red-700">-{e.deductionPoints}đ:</span> {sub?.description ?? e.subItemCode}
                    </p>
                    {editable && (
                      <button
                        type="button"
                        onClick={() => updateStageEntries(stage, entries.filter((_, i) => i !== globalIdx))}
                        className="text-red-500 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="grid gap-1 sm:grid-cols-2">
                    <Input
                      type="date"
                      disabled={!editable}
                      value={e.occurredAt ?? ""}
                      onChange={(ev) => {
                        const list = [...entries];
                        list[globalIdx] = { ...e, occurredAt: ev.target.value || null };
                        updateStageEntries(stage, list);
                      }}
                      className="h-7 text-xs"
                    />
                    <Input
                      disabled={!editable}
                      value={e.reason ?? ""}
                      onChange={(ev) => {
                        const list = [...entries];
                        list[globalIdx] = { ...e, reason: ev.target.value };
                        updateStageEntries(stage, list);
                      }}
                      placeholder="Lý do / diễn giải..."
                      className="h-7 text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    {e.evidenceFileId && (
                      <button
                        type="button"
                        onClick={() => window.open(`/api/labor/evidence/${e.evidenceFileId}`, "_blank")}
                        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                      >
                        <Paperclip className="h-3 w-3" /> {e.evidenceFilename ?? "Xem chứng từ"}
                      </button>
                    )}
                    {editable && (
                      <label className="no-print cursor-pointer text-xs text-slate-600 hover:text-primary">
                        <span>{e.evidenceFileId ? "Đổi ảnh" : "+ Đính kèm ảnh/PDF"}</span>
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          onChange={(ev) => {
                            const f = ev.target.files?.[0];
                            if (f) void handleUploadEvidence(stage, globalIdx, f);
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>
              );
            })}
            <p className="text-right text-xs font-semibold text-red-700">
              Tổng trừ mục {item.order}: -{subtotal}đ {subtotal > item.maxPoints ? `(vượt khung ${item.maxPoints}đ do trừ lặp)` : ""}
            </p>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <Tabs value={tab} onValueChange={setTab}>
        <div className="no-print flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="sheets">Phiếu ({evals.length})</TabsTrigger>
            <TabsTrigger value="board">
              <Megaphone className="h-3.5 w-3.5" /> Bảng tin ({board.length})
            </TabsTrigger>
            <TabsTrigger value="matrix">
              <CalendarRange className="h-3.5 w-3.5" /> 12 tháng
            </TabsTrigger>
          </TabsList>

          {tab === "sheets" && !activeEval && !locked && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (employees.length === 0) {
                    toast.error("Chưa có nhân sự nào. Vui lòng thêm nhân sự trước.");
                    return;
                  }
                  setSingleUserId((prev) => prev || employees[0]?.id || "");
                  setSingleModalOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Tạo 1 phiếu
              </Button>
              {isMgr && (
                <Button size="sm" onClick={() => void handleCreateOwnOrBulk(true)}>
                  <Plus className="h-3.5 w-3.5" /> Tạo toàn xưởng
                </Button>
              )}
            </div>
          )}
        </div>

        <TabsContent value="sheets" className="space-y-3">
          {!activeEval ? (
            <Card>
              <CardContent className="p-0">
                {loading ? (
                  <div className="flex justify-center py-10 text-xs text-slate-500">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Đang tải...
                  </div>
                ) : evals.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-500">
                    Chưa có phiếu bình xét {formatPeriodLabel(year, month)}.
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-12 text-center">STT</TableHead>
                        <TableHead>Họ và tên</TableHead>
                        <TableHead>Tự chấm</TableHead>
                        <TableHead>Thẩm định</TableHead>
                        <TableHead>Xếp loại</TableHead>
                        <TableHead>Trạng thái</TableHead>
                        <TableHead className="w-16 text-right" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {evals.map((e, idx) => (
                        <TableRow key={e.id} className="cursor-pointer" onClick={() => void openEval(e.id)}>
                          <TableCell className="text-center text-xs tabular-nums text-slate-500">{idx + 1}</TableCell>
                          <TableCell>
                            <p className="font-medium text-slate-900">{e.user.fullName}</p>
                            {e.user.position?.title && (
                              <p className="text-xs text-slate-500">{e.user.position.title}</p>
                            )}
                          </TableCell>
                          <TableCell className="tabular-nums font-medium">{e.selfFinalScore.toFixed(1)}đ</TableCell>
                          <TableCell className="tabular-nums font-bold text-primary">
                            {e.managerFinalScore !== null ? `${e.managerFinalScore.toFixed(1)}đ` : "—"}
                          </TableCell>
                          <TableCell className="text-xs">{e.managerRatingLabel ?? e.selfRatingLabel ?? "—"}</TableCell>
                          <TableCell>
                            <Badge variant={STATUS_BADGE[e.status]?.variant ?? "secondary"}>
                              {STATUS_BADGE[e.status]?.label ?? e.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <span className="text-xs font-medium text-primary">Mở</span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              <div className="no-print flex flex-wrap items-center justify-between gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    await Promise.all([selfAutosave.flush(), mgrAutosave.flush()]);
                    setActiveEval(null);
                    await loadEvals();
                  }}
                >
                  <ArrowLeft className="h-4 w-4" /> Danh sách phiếu
                </Button>
                <div className="flex flex-wrap items-center gap-2">
                  <SaveStatusBadge
                    status={selfAutosave.status !== "idle" ? selfAutosave.status : mgrAutosave.status}
                    lastSavedAt={selfAutosave.lastSavedAt ?? mgrAutosave.lastSavedAt}
                    onRetry={() => {
                      void selfAutosave.flush();
                      void mgrAutosave.flush();
                    }}
                  />
                  <Button variant="outline" size="sm" onClick={() => window.print()}>
                    <Printer className="h-3.5 w-3.5" /> In PDF
                  </Button>
                  {canEditSelf && (
                    <Button size="sm" onClick={() => void handleTransition("SELF_SUBMIT")}>
                      <Send className="h-3.5 w-3.5" /> Gửi Quản đốc (B1)
                    </Button>
                  )}
                  {canEditMgr && (
                    <Button variant="outline" size="sm" onClick={() => updateStageEntries("MANAGER", [...selfEntries])}>
                      <Copy className="h-3.5 w-3.5" /> Chép từ tự chấm
                    </Button>
                  )}
                  {canRevMgr && !locked && (activeEval.status === "SELF_SUBMITTED" || activeEval.status === "DRAFT") && (
                    <Button size="sm" variant="warning" onClick={() => void handleTransition("MANAGER_REVIEW")}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Duyệt bước 2 (Quản đốc)
                    </Button>
                  )}
                  {canAppHr && !locked && activeEval.status === "MANAGER_REVIEWED" && (
                    <Button size="sm" onClick={() => void handleTransition("HR_APPROVE")}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Duyệt bước 3 (TCHC/GĐ)
                    </Button>
                  )}
                  {canPub && !locked && activeEval.status === "HR_APPROVED" && (
                    <Button size="sm" variant="success" onClick={() => void handleTransition("PUBLISH")}>
                      <Megaphone className="h-3.5 w-3.5" /> Công bố bảng tin (B4)
                    </Button>
                  )}
                  {!locked &&
                    ((activeEval.status === "SELF_SUBMITTED" && canRevMgr) ||
                      (activeEval.status === "MANAGER_REVIEWED" && canAppHr) ||
                      (activeEval.status === "HR_APPROVED" && (user.role === "ADMIN" || user.role === "DIRECTOR"))) && (
                      <Button size="sm" variant="destructive" onClick={() => setReturnOpen(true)}>
                        <RotateCcw className="h-3.5 w-3.5" /> Trả lại
                      </Button>
                    )}
                </div>
              </div>

              <PrintHeader
                company={company}
                title={`PHIẾU BÌNH XÉT XẾP LOẠI LAO ĐỘNG — ${formatPeriodLabel(activeEval.periodYear, activeEval.periodMonth)}`}
                subtitle={`${activeEval.user.fullName}${activeEval.user.position?.title ? ` — ${activeEval.user.position.title}` : ""}`}
              />

              {activeEval.returnedReason && (
                <Alert variant="destructive">
                  <AlertTitle className="flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4" /> Phiếu vừa bị trả lại yêu cầu sửa
                  </AlertTitle>
                  <AlertDescription>{activeEval.returnedReason}</AlertDescription>
                </Alert>
              )}

              {/* 4-step workflow bar */}
              {(() => {
                const steps = [
                  { key: "SELF_SUBMITTED", label: "1. Tự chấm" },
                  { key: "MANAGER_REVIEWED", label: "2. Quản đốc" },
                  { key: "HR_APPROVED", label: "3. TCHC / GĐ" },
                  { key: "PUBLISHED", label: "4. Công bố" },
                ];
                const order = ["DRAFT", "SELF_SUBMITTED", "MANAGER_REVIEWED", "HR_APPROVED", "PUBLISHED"];
                const curIdx = order.indexOf(activeEval.status);
                return (
                  <div className="no-print grid grid-cols-4 gap-1.5">
                    {steps.map((st, idx) => {
                      const done = curIdx >= idx + 1;
                      const current = curIdx === idx;
                      return (
                        <div
                          key={st.key}
                          className={`rounded-md border px-2.5 py-1.5 text-center text-xs font-medium ${
                            done
                              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                              : current
                              ? "border-primary/40 bg-primary/5 font-semibold text-primary"
                              : "bg-white text-slate-500"
                          }`}
                        >
                          {done ? "✓ " : ""}
                          {st.label}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Sticky Score Header */}
              <div className="sticky top-14 z-10 grid gap-3 bg-background/95 py-1 backdrop-blur-sm sm:grid-cols-2">
                <Card className="border-sky-200 bg-sky-50/80">
                  <CardContent className="flex items-center justify-between p-3.5">
                    <div>
                      <p className="text-xs font-semibold text-sky-900">Cá nhân tự chấm</p>
                      <p className="text-xs text-slate-600">
                        100 − {selfScore.totalDeduction}đ = <strong>{selfScore.finalScore}đ</strong>
                      </p>
                    </div>
                    <Badge variant="info" className="py-1 text-sm tabular-nums">
                      {selfScore.finalScore}đ · {selfScore.ratingLabel.replace(/^Loại\s+/i, "")}
                    </Badge>
                  </CardContent>
                </Card>
                <Card className="border-primary/30 bg-white">
                  <CardContent className="flex items-center justify-between p-3.5">
                    <div>
                      <p className="text-xs font-semibold text-primary">Quản lý thẩm định</p>
                      <p className="text-xs text-slate-600">
                        100 − {mgrScore.totalDeduction}đ = <strong>{mgrScore.finalScore}đ</strong>
                      </p>
                    </div>
                    <Badge variant="default" className="py-1 text-sm tabular-nums">
                      {mgrScore.finalScore}đ · {mgrScore.ratingLabel.replace(/^Loại\s+/i, "")}
                    </Badge>
                  </CardContent>
                </Card>
              </div>

              <div className="no-print flex items-center justify-between text-xs text-slate-600">
                <span className="font-medium text-slate-800">{activeEval.user.fullName}</span>
                <button
                  type="button"
                  onClick={() => setOnlyDeducted((v) => !v)}
                  className={`rounded-md border px-2.5 py-1 font-medium transition-colors ${
                    onlyDeducted ? "border-red-300 bg-red-50 text-red-700" : "bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {onlyDeducted ? "Đang lọc: chỉ mục trừ điểm" : "Chỉ xem mục trừ điểm"}
                </button>
              </div>

              {/* 11 Items Side-by-Side */}
              <div className="space-y-3">
                {regItems
                  .filter((item) => {
                    if (!onlyDeducted) return true;
                    const sHas = selfEntries.some((e) => e.itemCode === item.code && e.deductionPoints > 0);
                    const mHas = mgrEntries.some((e) => e.itemCode === item.code && e.deductionPoints > 0);
                    return sHas || mHas;
                  })
                  .map((item) => (
                  <Card key={item.code} className="print-break-inside-avoid">
                    <CardHeader className="border-b bg-slate-50/70 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <CardTitle className="text-sm">
                          {item.order}. {item.title}
                        </CardTitle>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="outline" className="text-xs">
                            Tối đa {item.maxPoints}đ
                          </Badge>
                          <Badge variant="secondary" className="text-xs">
                            {item.inputType === "SINGLE_CHOICE_MUTUALLY_EXCLUSIVE"
                              ? "Chọn 1 mức"
                              : item.inputType === "NUMERIC_DEDUCTION"
                              ? "Nhập điểm trừ"
                              : activeEval.allowRepeatSnapshot
                              ? "Checklist (cho lặp)"
                              : "Checklist (1 lần/lỗi)"}
                          </Badge>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="grid gap-4 p-4 lg:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label className="text-xs font-bold uppercase text-sky-800">Cá nhân tự chấm</Label>
                        {renderStageColumn(item, "SELF", canEditSelf)}
                      </div>
                      <div className="space-y-1.5 border-t pt-3 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
                        <Label className="text-xs font-bold uppercase text-primary">Quản lý thẩm định</Label>
                        {renderStageColumn(item, "MANAGER", canEditMgr)}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <PrintSignatureBlock
                roles={[
                  { title: "Cá nhân tự chấm" },
                  { title: "Quản đốc / TP Dịch vụ" },
                  { title: "Phòng TCHC" },
                  { title: "Ban Giám đốc" },
                ]}
              />
            </div>
          )}
        </TabsContent>

        {/* PUBLIC BOARD */}
        <TabsContent value="board">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2">
                <Megaphone className="h-5 w-5 text-emerald-600" />
                Bảng tin xếp loại — {formatPeriodLabel(year, month)}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {board.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">Chưa có phiếu nào được công bố trong kỳ này.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12 text-center">STT</TableHead>
                      <TableHead>Họ và tên</TableHead>
                      <TableHead>Chức danh</TableHead>
                      <TableHead>Điểm chốt</TableHead>
                      <TableHead>Xếp loại</TableHead>
                      <TableHead>Ngày công bố</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {board.map((r, i) => (
                      <TableRow key={r.id}>
                        <TableCell className="text-center text-xs tabular-nums text-slate-500">{i + 1}</TableCell>
                        <TableCell className="font-semibold">{r.user.fullName}</TableCell>
                        <TableCell className="text-xs text-slate-600">{r.user.position?.title ?? "—"}</TableCell>
                        <TableCell className="font-bold tabular-nums text-primary">{r.managerFinalScore}đ</TableCell>
                        <TableCell>
                          <span className={`inline-block rounded border px-2 py-0.5 text-xs font-semibold ${gradeColor(r.managerRatingCode)}`}>
                            {r.managerRatingLabel}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-slate-500">{formatDate(r.publishedAt)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 12-MONTH MATRIX */}
        <TabsContent value="matrix" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <Select value={String(matrixYear)} onValueChange={(v) => setMatrixYear(Number(v))}>
              <SelectTrigger className="w-32 bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[year - 2, year - 1, year, year + 1].map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    Năm {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {isMgr && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  window.location.href = `/api/labor/export?year=${matrixYear}`;
                }}
              >
                <Download className="h-4 w-4" /> Xuất Excel 12 tháng
              </Button>
            )}
          </div>
          <Card>
            <CardContent className="p-0">
              {matrix.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">Chưa có dữ liệu năm {matrixYear}.</p>
              ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="sticky left-0 z-10 w-12 bg-slate-50 text-center">STT</TableHead>
                    <TableHead className="sticky left-12 z-10 min-w-[160px] bg-slate-50">Họ và tên</TableHead>
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <TableHead key={m} className="text-center text-xs">
                        T{m}
                      </TableHead>
                    ))}
                    <TableHead className="text-center">T/K/TB/Y</TableHead>
                    <TableHead className="text-center">TB năm</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {matrix.map((row, idx) => (
                    <TableRow key={row.userId}>
                      <TableCell className="sticky left-0 z-10 bg-white text-center text-xs tabular-nums text-slate-500">
                        {idx + 1}
                      </TableCell>
                      <TableCell className="sticky left-12 z-10 bg-white">
                        <p className="text-xs font-semibold text-slate-900">{row.fullName}</p>
                        {row.positionTitle && <p className="text-[11px] text-slate-500">{row.positionTitle}</p>}
                      </TableCell>
                      {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
                        const cell = row.months[m];
                        return (
                          <TableCell key={m} className="p-1 text-center">
                            {cell ? (
                              <span
                                className={`inline-block rounded border px-1.5 py-0.5 text-xs font-bold tabular-nums ${gradeColor(cell.code)}`}
                                title={cell.published ? "Đã công bố" : "Chưa công bố"}
                              >
                                {cell.score}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-300">—</span>
                            )}
                          </TableCell>
                        );
                      })}
                      <TableCell className="text-center font-mono text-xs">
                        {row.counts.TOT}/{row.counts.KHA}/{row.counts.TRUNG_BINH}/{row.counts.YEU}
                      </TableCell>
                      <TableCell className="text-center font-bold tabular-nums text-primary">
                        {row.avgScore !== null ? row.avgScore.toFixed(1) : "—"}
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

      <Dialog open={singleModalOpen} onOpenChange={setSingleModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Tạo phiếu bình xét ({formatPeriodLabel(year, month)})</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Chọn nhân sự</Label>
              <Select value={singleUserId} onValueChange={setSingleUserId}>
                <SelectTrigger>
                  <SelectValue placeholder="Chọn nhân sự..." />
                </SelectTrigger>
                <SelectContent>
                  {employees.map((emp, idx) => (
                    <SelectItem key={emp.id} value={emp.id}>
                      {idx + 1}. {emp.fullName}
                      {emp.position?.title ? ` — ${emp.position.title}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSingleModalOpen(false)}>
              Hủy
            </Button>
            <Button disabled={!singleUserId} onClick={() => void handleCreateOwnOrBulk(false, singleUserId)}>
              Mở phiếu
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={returnOpen}
        onOpenChange={setReturnOpen}
        title="Trả lại phiếu yêu cầu chỉnh sửa?"
        description="Phiếu sẽ quay lại bước trước đó để cập nhật."
        variant="destructive"
        onConfirm={() => handleTransition("RETURN")}
      />
    </div>
  );
}
