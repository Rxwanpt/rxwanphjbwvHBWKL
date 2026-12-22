"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Plus,
  Copy,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Download,
  Printer,
  Trash2,
  Send,
  Layers,
  Save,
  ArrowLeft,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import type { KpiConfigJson } from "@/lib/config-types";
import { canConfigureKpi, canManageKpiSheets, canViewAllKpi } from "@/lib/rbac";
import { calculateKpiItem, calculateKpiSheetSummary } from "@/lib/formulas";
import { formatPeriodLabel, round2 } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePeriod, usePeriodGuard } from "@/components/shared/period-context";
import { SaveStatusBadge } from "@/components/shared/save-status-badge";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { PrintHeader, PrintSignatureBlock, type CompanyInfo } from "@/components/shared/print-header";
import { useAutosave } from "@/hooks/use-autosave";
import { toast } from "sonner";

interface KpiIndicator {
  id?: string;
  code: string;
  order: number;
  group: string;
  name: string;
  unit: string;
  weightPct: number;
  direction: "HIGHER_IS_BETTER" | "LOWER_IS_BETTER";
  unitNote: string | null;
}

interface KpiTemplate {
  id: string;
  code: string;
  positionName: string;
  weightSumPct: number;
  hasWeightWarning: boolean;
  indicators: KpiIndicator[];
}

interface KpiSheetSummaryRow {
  id: string;
  periodYear: number;
  periodMonth: number;
  templateCode: string;
  templateName: string;
  status: "DRAFT" | "SUBMITTED" | "APPROVED";
  totalScore: number | null;
  ratingCode: string | null;
  ratingLabel: string | null;
  weightSumPct: number;
  enteredWeightPct: number;
  user: { id: string; employeeCode: string; fullName: string; position: { title: string } | null };
}

interface KpiSheetItem {
  id: string;
  indicatorCode: string;
  order: number;
  group: string;
  name: string;
  unit: string;
  weightPct: number;
  direction: "HIGHER_IS_BETTER" | "LOWER_IS_BETTER";
  unitNote: string | null;
  targetValue: number | null;
  actualValue: number | null;
  achievementPct: number | null;
  cappedScorePct: number | null;
  ratingCode: string | null;
  rootCauseNote: string | null;
  actionNote: string | null;
}

interface KpiSheetDetail extends KpiSheetSummaryRow {
  configSnapshotJson: KpiConfigJson;
  approvedBy: { fullName: string } | null;
  items: KpiSheetItem[];
}

function ratingBadge(code: string | null, label: string | null) {
  switch (code) {
    case "VUOT":
      return <Badge variant="success">{label ?? "Vượt"}</Badge>;
    case "DAT":
      return <Badge variant="info">{label ?? "Đạt"}</Badge>;
    case "CAN_CAI_THIEN":
      return <Badge variant="warning">{label ?? "Cần cải thiện"}</Badge>;
    case "KHONG_DAT":
      return <Badge variant="destructive">{label ?? "Không đạt"}</Badge>;
    default:
      return <Badge variant="secondary">{label ?? "Chưa nhập"}</Badge>;
  }
}

export function KpiClient({
  user,
  company,
  employees,
  initialYear,
  initialMonth,
  initialSheetId,
}: {
  user: SessionUser;
  company: CompanyInfo;
  employees: Array<{ id: string; employeeCode: string; fullName: string; positionCode: string | null; kpiTemplateCode: string | null }>;
  initialYear?: number;
  initialMonth?: number;
  initialSheetId?: string;
}) {
  const { year, month, setPeriod, setLocked: setPeriodLocked } = usePeriod();
  const canCfg = canConfigureKpi(user.role);
  const canMgr = canManageKpiSheets(user.role);
  const viewAll = canViewAllKpi(user.role);

  const [tab, setTab] = useState("sheets");
  const [filterTpl, setFilterTpl] = useState("ALL");
  const [sheets, setSheets] = useState<KpiSheetSummaryRow[]>([]);
  const [locked, setLocked] = useState(false);
  const [kpiConfig, setKpiConfig] = useState<KpiConfigJson | null>(null);
  const [loading, setLoading] = useState(true);

  // Active sheet editor
  const [activeSheet, setActiveSheet] = useState<KpiSheetDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<KpiSheetSummaryRow | null>(null);
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});

  // Create modals
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkCopyPrev, setBulkCopyPrev] = useState(true);
  const [singleOpen, setSingleOpen] = useState(false);
  const [singleForm, setSingleForm] = useState({
    userId: viewAll ? employees[0]?.id ?? "" : user.id,
    templateCode: user.positionCode ?? "CVDV",
    copyFromPrevious: true,
  });
  const [creating, setCreating] = useState(false);

  // Templates tab
  const [templates, setTemplates] = useState<KpiTemplate[]>([]);
  const [editingTpl, setEditingTpl] = useState<KpiTemplate | null>(null);
  const [savingTpl, setSavingTpl] = useState(false);
  const [newTplOpen, setNewTplOpen] = useState(false);
  const [newTplForm, setNewTplForm] = useState({ code: "", positionName: "" });

  const loadSheets = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ year: String(year), month: String(month) });
      if (filterTpl !== "ALL") params.set("templateCode", filterTpl);
      const res = await fetch(`/api/kpi/sheets?${params.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Lỗi tải KPI");
      setSheets(json.sheets ?? []);
      const isLocked = Boolean(json.locked);
      setLocked(isLocked);
      setPeriodLocked(isLocked);
      setKpiConfig(json.kpiConfig ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setLoading(false);
    }
  }, [year, month, filterTpl, setPeriodLocked]);

  const loadTemplates = useCallback(async () => {
    const res = await fetch("/api/kpi/templates", { cache: "no-store" });
    if (res.ok) {
      const json = await res.json();
      const list: KpiTemplate[] = json.templates ?? [];
      setTemplates(list);
      setEditingTpl((prev) => (prev ? list.find((t) => t.id === prev.id) ?? list[0] ?? null : list[0] ?? null));
    }
  }, []);

  const openSheet = useCallback(async (id: string) => {
    setLoadingDetail(true);
    setExpandedNotes({});
    try {
      const res = await fetch(`/api/kpi/sheets/${id}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể mở phiếu");
      setActiveSheet(json.sheet);
      const isLocked = Boolean(json.locked);
      setLocked(isLocked);
      setPeriodLocked(isLocked);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setLoadingDetail(false);
    }
  }, [setPeriodLocked]);

  useEffect(() => {
    void loadSheets();
  }, [loadSheets]);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  const initializedRef = useRef(false);
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    void (async () => {
      if (initialYear && initialMonth) {
        await setPeriod(initialYear, initialMonth);
      }
      if (initialSheetId) {
        await openSheet(initialSheetId);
      }
    })();
  }, [initialYear, initialMonth, initialSheetId, setPeriod, openSheet]);

  const canEditActive =
    Boolean(activeSheet) &&
    !locked &&
    (canMgr ||
      (user.role === "STAFF" &&
        user.id === activeSheet!.user.id &&
        activeSheet!.status === "DRAFT" &&
        Boolean(activeSheet!.configSnapshotJson.staff_can_self_draft)));

  const autosave = useAutosave<{ sheetId: string; items: KpiSheetItem[] }>({
    delayMs: 800,
    enabled: canEditActive,
    onSave: async ({ sheetId, items }) => {
      const res = await fetch(`/api/kpi/sheets/${sheetId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: items.map((i) => ({
            id: i.id,
            targetValue: i.targetValue,
            actualValue: i.actualValue,
            rootCauseNote: i.rootCauseNote,
            actionNote: i.actionNote,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Lưu nháp KPI thất bại");
      setSheets((prev) =>
        prev.map((s) =>
          s.id === sheetId
            ? {
                ...s,
                totalScore: json.sheet.totalScore,
                ratingCode: json.sheet.ratingCode,
                ratingLabel: json.sheet.ratingLabel,
                enteredWeightPct: json.sheet.enteredWeightPct,
              }
            : s
        )
      );
    },
  });

  usePeriodGuard(async () => {
    await autosave.flush();
    setActiveSheet(null);
    setExpandedNotes({});
  });

  const updateItemField = (itemId: string, patch: Partial<KpiSheetItem>) => {
    if (!activeSheet || !canEditActive) return;
    const cfg = activeSheet.configSnapshotJson;
    const nextItems = activeSheet.items.map((item) => {
      if (item.id !== itemId) return item;
      const merged = { ...item, ...patch };
      const calc = calculateKpiItem(merged.direction, merged.targetValue, merged.actualValue, cfg);
      return {
        ...merged,
        achievementPct: calc.achievementPct,
        cappedScorePct: calc.cappedScorePct,
        ratingCode: calc.ratingCode,
      };
    });
    const summary = calculateKpiSheetSummary(nextItems, cfg);
    setActiveSheet({
      ...activeSheet,
      items: nextItems,
      totalScore: summary.totalScore,
      ratingCode: summary.ratingCode,
      ratingLabel: summary.ratingLabel,
      enteredWeightPct: summary.enteredWeightPct,
    });
    autosave.schedule({ sheetId: activeSheet.id, items: nextItems });
  };

  const changeSheetStatus = async (status: "DRAFT" | "SUBMITTED" | "APPROVED") => {
    if (!activeSheet) return;
    await autosave.flush();
    const res = await fetch(`/api/kpi/sheets/${activeSheet.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Cập nhật trạng thái thất bại");
      return;
    }
    setActiveSheet(json.sheet);
    autosave.markSaved();
    toast.success(status === "APPROVED" ? "Đã phê duyệt phiếu KPI!" : status === "SUBMITTED" ? "Đã gửi duyệt phiếu KPI." : "Đã mở lại nháp.");
    await loadSheets();
  };

  const handleCopyPrev = async () => {
    if (!activeSheet) return;
    const res = await fetch(`/api/kpi/sheets/${activeSheet.id}/copy-prev`, { method: "POST" });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Không sao chép được");
      return;
    }
    setActiveSheet(json.sheet);
    toast.success(`Đã sao chép ${json.copied} chỉ tiêu kế hoạch từ tháng trước.`);
    await loadSheets();
  };

  const handleBulkCreate = async () => {
    setCreating(true);
    try {
      const res = await fetch("/api/kpi/sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bulk: true, periodYear: year, periodMonth: month, copyFromPrevious: bulkCopyPrev }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Tạo hàng loạt thất bại");
      toast.success(`Đã tạo ${json.createdCount} phiếu KPI (đã có: ${json.skippedExisting}, chưa gắn mẫu: ${json.skippedNoTemplate}).`);
      if (json.skippedInTrash?.length) {
        toast.warning(`Có ${json.skippedInTrash.length} phiếu đang trong Thùng rác: ${json.skippedInTrash.join(", ")}`);
      }
      setBulkOpen(false);
      await loadSheets();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setCreating(false);
    }
  };

  const handleSingleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch("/api/kpi/sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bulk: false,
          userId: singleForm.userId,
          templateCode: singleForm.templateCode,
          periodYear: year,
          periodMonth: month,
          copyFromPrevious: singleForm.copyFromPrevious,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Tạo phiếu thất bại");
      toast.success("Đã tạo phiếu KPI.");
      setSingleOpen(false);
      await loadSheets();
      void openSheet(json.sheet.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteSheet = async (reason?: string) => {
    if (!deleteTarget) return;
    const res = await fetch(`/api/kpi/sheets/${deleteTarget.id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      toast.error(j.error || "Xóa thất bại");
      return;
    }
    toast.success("Đã chuyển phiếu KPI vào Thùng rác.");
    if (activeSheet?.id === deleteTarget.id) setActiveSheet(null);
    await loadSheets();
  };

  const handleSaveTemplate = async () => {
    if (!editingTpl) return;
    setSavingTpl(true);
    try {
      const res = await fetch(`/api/kpi/templates/${editingTpl.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          positionName: editingTpl.positionName,
          indicators: editingTpl.indicators.map((ind, idx) => ({
            ...ind,
            order: idx + 1,
            weightPct: Number(ind.weightPct) || 0,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Lưu bộ KPI thất bại");
      toast.success(`Đã lưu bộ KPI ${editingTpl.code} (chỉ áp dụng cho phiếu tạo mới).`);
      await loadTemplates();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setSavingTpl(false);
    }
  };

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/kpi/templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: newTplForm.code.trim().toUpperCase(), positionName: newTplForm.positionName.trim() }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Tạo bộ KPI thất bại");
      return;
    }
    toast.success(`Đã tạo bộ KPI ${json.template.code}.`);
    setNewTplOpen(false);
    setNewTplForm({ code: "", positionName: "" });
    await loadTemplates();
  };

  const parseNumInput = (v: string): number | null => {
    if (v.trim() === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const canSelfCreate = user.role === "STAFF" && Boolean(kpiConfig?.staff_can_self_draft);

  return (
    <div className="space-y-3">
      <Tabs value={tab} onValueChange={setTab}>
        <div className="no-print flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="sheets">Phiếu KPI ({sheets.length})</TabsTrigger>
            <TabsTrigger value="templates">
              <Layers className="h-3.5 w-3.5" />
              Bộ mẫu ({templates.length})
            </TabsTrigger>
          </TabsList>

          {tab === "sheets" && !activeSheet && (
            <div className="flex flex-wrap items-center gap-2">
              {viewAll && (
                <Select value={filterTpl} onValueChange={setFilterTpl}>
                  <SelectTrigger className="h-8 w-40 bg-white text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Mọi bộ KPI</SelectItem>
                    {templates.map((t) => (
                      <SelectItem key={t.code} value={t.code}>
                        {t.positionName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {viewAll && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={sheets.length === 0}
                  title={sheets.length === 0 ? "Chưa có phiếu KPI để xuất" : "Xuất Excel tháng"}
                  onClick={() => {
                    window.location.href = `/api/kpi/export?year=${year}&month=${month}`;
                  }}
                >
                  <Download className="h-3.5 w-3.5" />
                  Xuất Excel
                </Button>
              )}
              {(canMgr || user.role === "HR_ACCOUNTING") && !locked && (
                <Button variant="outline" size="sm" onClick={() => setBulkOpen(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  Tạo hàng loạt
                </Button>
              )}
              {(canMgr || canSelfCreate) && !locked && (
                <Button
                  size="sm"
                  onClick={() => {
                    const firstEmp = viewAll ? employees[0] : undefined;
                    setSingleForm({
                      userId: viewAll ? firstEmp?.id ?? "" : user.id,
                      templateCode:
                        (viewAll ? firstEmp?.kpiTemplateCode : user.positionCode) ??
                        templates[0]?.code ??
                        "CVDV",
                      copyFromPrevious: true,
                    });
                    setSingleOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Phiếu lẻ
                </Button>
              )}
            </div>
          )}
        </div>

        <TabsContent value="sheets" className="space-y-3">
          {!activeSheet && (
            <Card>
              <CardContent className="p-0">
                  {loading ? (
                    <div className="flex justify-center py-10 text-slate-500">
                      <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Đang tải...
                    </div>
                  ) : sheets.length === 0 ? (
                    <div className="py-12 text-center text-sm text-slate-500">
                      Chưa có phiếu KPI nào trong {formatPeriodLabel(year, month)}.
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-12 text-center">STT</TableHead>
                          <TableHead>Họ và tên</TableHead>
                          <TableHead>Bộ KPI</TableHead>
                          <TableHead>Tổng trọng số</TableHead>
                          <TableHead>Điểm KPI tổng</TableHead>
                          <TableHead>Xếp loại</TableHead>
                          <TableHead>Trạng thái</TableHead>
                          <TableHead className="w-24 text-right">Thao tác</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sheets.map((s, idx) => (
                          <TableRow key={s.id} className="cursor-pointer" onClick={() => void openSheet(s.id)}>
                            <TableCell className="text-center text-xs tabular-nums text-slate-500">{idx + 1}</TableCell>
                            <TableCell>
                              <p className="font-medium text-slate-900">{s.user.fullName}</p>
                            </TableCell>
                            <TableCell className="text-xs text-slate-700">{s.templateName}</TableCell>
                            <TableCell className="text-xs tabular-nums">
                              {s.weightSumPct}%
                              {Math.abs(s.weightSumPct - 100) > 0.01 && (
                                <Badge variant="warning" className="ml-1.5 text-xs">
                                  ≠100%
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-sm font-bold tabular-nums text-primary">
                              {s.totalScore !== null ? `${s.totalScore.toFixed(1)}%` : "Chưa nhập"}
                            </TableCell>
                            <TableCell>{ratingBadge(s.ratingCode, s.ratingLabel)}</TableCell>
                            <TableCell>
                              <Badge
                                variant={s.status === "APPROVED" ? "success" : s.status === "SUBMITTED" ? "info" : "secondary"}
                              >
                                {s.status === "APPROVED" ? "Đã duyệt" : s.status === "SUBMITTED" ? "Chờ duyệt" : "Nháp"}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center gap-1">
                                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-primary" onClick={() => void openSheet(s.id)}>
                                  Mở
                                </Button>
                                {canMgr && !locked && (
                                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setDeleteTarget(s)} title="Xóa">
                                    <Trash2 className="h-3.5 w-3.5 text-rose-700" />
                                  </Button>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
              </CardContent>
            </Card>
          )}

          {loadingDetail && (
            <div className="flex justify-center py-12 text-slate-500">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Đang mở phiếu KPI...
            </div>
          )}

          {activeSheet && !loadingDetail && (
            <div className="space-y-4">
              <div className="no-print flex flex-wrap items-center justify-between gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    await autosave.flush();
                    setActiveSheet(null);
                  }}
                >
                  <ArrowLeft className="h-4 w-4" /> Danh sách phiếu
                </Button>
                <div className="flex flex-wrap items-center gap-2">
                  <SaveStatusBadge
                    status={autosave.status}
                    lastSavedAt={autosave.lastSavedAt}
                    errorMessage={autosave.errorMessage}
                    onRetry={() => void autosave.flush()}
                  />
                  {canEditActive && (
                    <Button variant="outline" size="sm" onClick={() => void handleCopyPrev()}>
                      <Copy className="h-3.5 w-3.5" /> Chép tháng trước
                    </Button>
                  )}
                  <Button variant="outline" size="sm" onClick={() => window.print()}>
                    <Printer className="h-3.5 w-3.5" /> In PDF
                  </Button>
                  {canEditActive && activeSheet.status === "DRAFT" && (
                    <Button variant="default" size="sm" onClick={() => void changeSheetStatus("SUBMITTED")}>
                      <Send className="h-3.5 w-3.5" /> Gửi duyệt
                    </Button>
                  )}
                  {canMgr && !locked && activeSheet.status !== "APPROVED" && (
                    <Button variant="success" size="sm" onClick={() => void changeSheetStatus("APPROVED")}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Duyệt
                    </Button>
                  )}
                </div>
              </div>

              <PrintHeader
                company={company}
                title={`PHIẾU ĐÁNH GIÁ KPI — ${formatPeriodLabel(activeSheet.periodYear, activeSheet.periodMonth)}`}
                subtitle={`${activeSheet.user.fullName} — ${activeSheet.templateName}`}
              />

              <Card>
                <CardHeader className="flex flex-col gap-3 border-b bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle className="text-lg">{activeSheet.user.fullName}</CardTitle>
                    <CardDescription>
                      {activeSheet.templateName} • {formatPeriodLabel(activeSheet.periodYear, activeSheet.periodMonth)} •
                      Trần điểm {activeSheet.configSnapshotJson.max_score_cap_pct}% • Đã nhập trọng số{" "}
                      {activeSheet.enteredWeightPct}/{activeSheet.weightSumPct}%
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <p className="text-xs uppercase text-slate-500">Điểm KPI tổng</p>
                      <p className="text-2xl font-extrabold tabular-nums text-primary">
                        {activeSheet.totalScore !== null ? `${activeSheet.totalScore.toFixed(1)}%` : "Chưa nhập"}
                      </p>
                    </div>
                    {ratingBadge(activeSheet.ratingCode, activeSheet.ratingLabel)}
                  </div>
                </CardHeader>

                {Math.abs(activeSheet.weightSumPct - 100) > 0.01 && (
                  <Alert variant="warning" className="mx-4 mb-0 mt-3 py-2">
                    <AlertDescription className="flex items-center gap-2 text-xs">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Tổng trọng số {activeSheet.weightSumPct}% (chưa đủ 100%) — điểm tự chuẩn hóa theo tỷ trọng đã nhập.
                    </AlertDescription>
                  </Alert>
                )}

                <CardContent className="p-0 pt-2">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-12 text-center">STT</TableHead>
                        <TableHead className="min-w-[220px]">Chỉ tiêu KPI</TableHead>
                        <TableHead className="w-20">ĐVT</TableHead>
                        <TableHead className="w-20 text-right">Trọng số</TableHead>
                        <TableHead className="w-32">Kế hoạch</TableHead>
                        <TableHead className="w-32">Thực tế</TableHead>
                        <TableHead className="w-20 text-right">% Đạt</TableHead>
                        <TableHead className="w-20 text-right">Điểm</TableHead>
                        <TableHead className="w-28">Xếp loại</TableHead>
                        <TableHead className="min-w-[160px]">Ghi chú</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {activeSheet.items.map((item, rowIdx) => {
                        const isMoney = item.unit.toLowerCase().includes("đồng");
                        const needsNote =
                          item.ratingCode === "KHONG_DAT" ||
                          item.ratingCode === "CAN_CAI_THIEN" ||
                          Boolean(item.rootCauseNote?.trim()) ||
                          Boolean(item.actionNote?.trim()) ||
                          Boolean(expandedNotes[item.id]);
                        const moveDown = (col: "target" | "actual") => (e: React.KeyboardEvent<HTMLInputElement>) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            const next = document.querySelector<HTMLInputElement>(
                              `input[data-kpi-col="${col}"][data-kpi-row="${rowIdx + 1}"]`
                            );
                            next?.focus();
                            next?.select();
                          }
                        };
                        return (
                        <TableRow
                          key={item.id}
                          className={
                            item.ratingCode === "KHONG_DAT"
                              ? "bg-red-50/35"
                              : item.ratingCode === "CAN_CAI_THIEN"
                              ? "bg-amber-50/35"
                              : undefined
                          }
                        >
                          <TableCell className="text-center text-xs tabular-nums text-slate-500">{item.order}</TableCell>
                          <TableCell>
                            <div className="flex items-start gap-1.5">
                              <span
                                title={item.direction === "HIGHER_IS_BETTER" ? "Càng cao càng tốt" : "Càng thấp càng tốt"}
                                className={`mt-0.5 inline-flex h-4 w-4 shrink-0 cursor-help items-center justify-center rounded text-[11px] font-bold ${
                                  item.direction === "HIGHER_IS_BETTER"
                                    ? "bg-emerald-100 text-emerald-700"
                                    : "bg-sky-100 text-sky-700"
                                }`}
                              >
                                {item.direction === "HIGHER_IS_BETTER" ? "↑" : "↓"}
                              </span>
                              <div className="min-w-0">
                                <p className="text-[13px] font-medium text-slate-900">{item.name}</p>
                                <p className="text-xs text-slate-500">
                                  {item.group}
                                  {item.unitNote && (
                                    <span title={item.unitNote} className="ml-1.5 cursor-help text-amber-600">
                                      (i)
                                    </span>
                                  )}
                                </p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="text-xs text-slate-600">{item.unit}</TableCell>
                          <TableCell className="text-right text-xs font-semibold tabular-nums">{item.weightPct}%</TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              step="any"
                              data-kpi-col="target"
                              data-kpi-row={rowIdx}
                              onKeyDown={moveDown("target")}
                              disabled={!canEditActive}
                              value={item.targetValue === null ? "" : item.targetValue}
                              onChange={(e) => updateItemField(item.id, { targetValue: parseNumInput(e.target.value) })}
                              className="h-8 text-right text-xs tabular-nums"
                              placeholder="—"
                            />
                            {isMoney && item.targetValue !== null && (
                              <p className="mt-0.5 text-right text-[11px] tabular-nums text-slate-500">
                                {item.targetValue.toLocaleString("vi-VN")}
                              </p>
                            )}
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              step="any"
                              data-kpi-col="actual"
                              data-kpi-row={rowIdx}
                              onKeyDown={moveDown("actual")}
                              disabled={!canEditActive}
                              value={item.actualValue === null ? "" : item.actualValue}
                              onChange={(e) => updateItemField(item.id, { actualValue: parseNumInput(e.target.value) })}
                              className="h-8 text-right text-xs tabular-nums"
                              placeholder="—"
                            />
                            {isMoney && item.actualValue !== null && (
                              <p className="mt-0.5 text-right text-[11px] tabular-nums text-slate-500">
                                {item.actualValue.toLocaleString("vi-VN")}
                              </p>
                            )}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums text-slate-700">
                            {item.achievementPct !== null ? `${item.achievementPct.toFixed(1)}%` : "—"}
                          </TableCell>
                          <TableCell className="text-right text-xs font-bold tabular-nums text-primary">
                            {item.cappedScorePct !== null ? `${item.cappedScorePct.toFixed(1)}%` : "—"}
                          </TableCell>
                          <TableCell>
                            {ratingBadge(
                              item.ratingCode,
                              activeSheet.configSnapshotJson.rating_bands.find((b) => b.code === item.ratingCode)?.label ?? null
                            )}
                          </TableCell>
                          <TableCell>
                            {needsNote ? (
                              <div className="space-y-1">
                                <Input
                                  disabled={!canEditActive}
                                  value={item.rootCauseNote ?? ""}
                                  onChange={(e) => updateItemField(item.id, { rootCauseNote: e.target.value })}
                                  placeholder="Nguyên nhân..."
                                  className="h-7 text-xs"
                                />
                                <Input
                                  disabled={!canEditActive}
                                  value={item.actionNote ?? ""}
                                  onChange={(e) => updateItemField(item.id, { actionNote: e.target.value })}
                                  placeholder="Hành động khắc phục..."
                                  className="h-7 text-xs"
                                />
                              </div>
                            ) : canEditActive ? (
                              <button
                                type="button"
                                onClick={() => setExpandedNotes((prev) => ({ ...prev, [item.id]: true }))}
                                className="no-print text-xs text-slate-500 hover:text-primary"
                              >
                                + Ghi chú
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              <PrintSignatureBlock
                roles={[
                  { title: "Nhân sự được đánh giá" },
                  { title: "Quản đốc / Trưởng bộ phận" },
                  { title: "Giám đốc Dịch vụ" },
                ]}
              />
            </div>
          )}
        </TabsContent>

        {/* TEMPLATES TAB */}
        <TabsContent value="templates" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {templates.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setEditingTpl(JSON.parse(JSON.stringify(t)) as KpiTemplate)}
                  className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold ${
                    editingTpl?.id === t.id ? "border-primary bg-primary text-white" : "bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {t.code} ({t.weightSumPct}%)
                  {t.hasWeightWarning && <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />}
                </button>
              ))}
            </div>
            {canCfg && (
              <Button size="sm" onClick={() => setNewTplOpen(true)}>
                <Plus className="h-4 w-4" /> Thêm bộ KPI mới
              </Button>
            )}
          </div>

          {editingTpl && (() => {
            const sum = round2(editingTpl.indicators.reduce((s, i) => s + (Number(i.weightPct) || 0), 0));
            const mismatch = Math.abs(sum - 100) > 0.01;
            return (
              <Card>
                <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>
                      Bộ KPI: {editingTpl.positionName} ({editingTpl.code})
                    </CardTitle>
                    <CardDescription>
                      Tổng trọng số:{" "}
                      <strong className={mismatch ? "text-amber-700" : "text-emerald-700"}>{sum}%</strong>
                      {mismatch ? " (khác 100% — cảnh báo)" : " (chuẩn 100%)"}
                    </CardDescription>
                  </div>
                  {canCfg && (
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setEditingTpl({
                            ...editingTpl,
                            indicators: [
                              ...editingTpl.indicators,
                              {
                                code: `KPI-${editingTpl.code}-${String(editingTpl.indicators.length + 1).padStart(2, "0")}`,
                                order: editingTpl.indicators.length + 1,
                                group: "Chung",
                                name: "Chỉ tiêu mới",
                                unit: "%",
                                weightPct: 0,
                                direction: "HIGHER_IS_BETTER",
                                unitNote: null,
                              },
                            ],
                          })
                        }
                      >
                        <Plus className="h-3.5 w-3.5" /> Thêm chỉ tiêu
                      </Button>
                      <Button size="sm" onClick={handleSaveTemplate} disabled={savingTpl}>
                        {savingTpl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                        Lưu bộ KPI
                      </Button>
                    </div>
                  )}
                </CardHeader>
                {mismatch && (
                  <Alert variant="warning" className="mx-5 mb-3 py-2">
                    <AlertDescription className="flex items-center gap-2 text-xs">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Tổng trọng số hiện là <strong>{sum}%</strong> (nên điều chỉnh về 100%).
                    </AlertDescription>
                  </Alert>
                )}
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-12 text-center">STT</TableHead>
                        <TableHead>Mã</TableHead>
                        <TableHead>Nhóm</TableHead>
                        <TableHead>Tên chỉ tiêu</TableHead>
                        <TableHead className="w-24">ĐVT</TableHead>
                        <TableHead className="w-24">Trọng số (%)</TableHead>
                        <TableHead className="w-44">Hướng</TableHead>
                        {canCfg && <TableHead className="w-12" />}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {editingTpl.indicators.map((ind, idx) => (
                        <TableRow key={ind.id ?? `new-${idx}`}>
                          <TableCell className="text-center text-xs tabular-nums text-slate-500">{idx + 1}</TableCell>
                          <TableCell>
                            <Input
                              disabled={!canCfg}
                              value={ind.code}
                              onChange={(e) => {
                                const arr = [...editingTpl.indicators];
                                arr[idx] = { ...ind, code: e.target.value.toUpperCase() };
                                setEditingTpl({ ...editingTpl, indicators: arr });
                              }}
                              className="h-8 w-32 font-mono text-xs"
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              disabled={!canCfg}
                              value={ind.group}
                              onChange={(e) => {
                                const arr = [...editingTpl.indicators];
                                arr[idx] = { ...ind, group: e.target.value };
                                setEditingTpl({ ...editingTpl, indicators: arr });
                              }}
                              className="h-8 text-xs"
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              disabled={!canCfg}
                              value={ind.name}
                              onChange={(e) => {
                                const arr = [...editingTpl.indicators];
                                arr[idx] = { ...ind, name: e.target.value };
                                setEditingTpl({ ...editingTpl, indicators: arr });
                              }}
                              className="h-8 text-xs"
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              disabled={!canCfg}
                              value={ind.unit}
                              onChange={(e) => {
                                const arr = [...editingTpl.indicators];
                                arr[idx] = { ...ind, unit: e.target.value };
                                setEditingTpl({ ...editingTpl, indicators: arr });
                              }}
                              className="h-8 text-xs"
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              step="0.5"
                              disabled={!canCfg}
                              value={ind.weightPct}
                              onChange={(e) => {
                                const arr = [...editingTpl.indicators];
                                arr[idx] = { ...ind, weightPct: Number(e.target.value) || 0 };
                                setEditingTpl({ ...editingTpl, indicators: arr });
                              }}
                              className="h-8 text-xs tabular-nums"
                            />
                          </TableCell>
                          <TableCell>
                            <Select
                              disabled={!canCfg}
                              value={ind.direction}
                              onValueChange={(v) => {
                                const arr = [...editingTpl.indicators];
                                arr[idx] = { ...ind, direction: v as "HIGHER_IS_BETTER" | "LOWER_IS_BETTER" };
                                setEditingTpl({ ...editingTpl, indicators: arr });
                              }}
                            >
                              <SelectTrigger className="h-8 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="HIGHER_IS_BETTER">↑ Càng cao càng tốt</SelectItem>
                                <SelectItem value="LOWER_IS_BETTER">↓ Càng thấp càng tốt</SelectItem>
                              </SelectContent>
                            </Select>
                          </TableCell>
                          {canCfg && (
                            <TableCell>
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() =>
                                  setEditingTpl({
                                    ...editingTpl,
                                    indicators: editingTpl.indicators.filter((_, i) => i !== idx),
                                  })
                                }
                              >
                                <Trash2 className="h-3.5 w-3.5 text-red-600" />
                              </Button>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            );
          })()}
        </TabsContent>
      </Tabs>

      {/* Bulk Create Modal */}
      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Tạo phiếu KPI hàng loạt — {formatPeriodLabel(year, month)}</DialogTitle>
            <DialogDescription>
              Tạo phiếu cho nhân sự có chức danh gắn bộ KPI mẫu; bỏ qua người đã có.
            </DialogDescription>
          </DialogHeader>
          <label className="flex items-center justify-between rounded border bg-slate-50 p-3 text-sm">
            <span>Sao chép cột Kế hoạch từ tháng trước</span>
            <Switch checked={bulkCopyPrev} onCheckedChange={setBulkCopyPrev} />
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkOpen(false)} disabled={creating}>
              Hủy
            </Button>
            <Button onClick={handleBulkCreate} disabled={creating}>
              {creating && <Loader2 className="h-4 w-4 animate-spin" />}
              Tạo hàng loạt
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Single Create Modal */}
      <Dialog open={singleOpen} onOpenChange={setSingleOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Tạo phiếu KPI — {formatPeriodLabel(year, month)}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSingleCreate} className="space-y-3">
            {viewAll && (
              <div className="space-y-1.5">
                <Label>Nhân sự *</Label>
                <Select
                  value={singleForm.userId}
                  onValueChange={(v) => {
                    const emp = employees.find((e) => e.id === v);
                    setSingleForm({
                      ...singleForm,
                      userId: v,
                      templateCode: emp?.kpiTemplateCode ?? singleForm.templateCode,
                    });
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn nhân sự" />
                  </SelectTrigger>
                  <SelectContent>
                    {employees.map((e, idx) => (
                      <SelectItem key={e.id} value={e.id}>
                        {idx + 1}. {e.fullName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Bộ KPI mẫu *</Label>
              <Select
                value={singleForm.templateCode}
                onValueChange={(v) => setSingleForm({ ...singleForm, templateCode: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {templates.map((t) => (
                    <SelectItem key={t.code} value={t.code}>
                      {t.positionName} ({t.code} — {t.weightSumPct}%)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="flex items-center justify-between rounded border bg-slate-50 p-3 text-xs">
              <span>Sao chép Kế hoạch từ tháng trước</span>
              <Switch
                checked={singleForm.copyFromPrevious}
                onCheckedChange={(v) => setSingleForm({ ...singleForm, copyFromPrevious: v })}
              />
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSingleOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" disabled={creating || !singleForm.userId}>
                {creating && <Loader2 className="h-4 w-4 animate-spin" />}
                Tạo phiếu
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* New Template Modal */}
      <Dialog open={newTplOpen} onOpenChange={setNewTplOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Thêm bộ KPI mẫu mới</DialogTitle>
            <DialogDescription>VD: CSKH, KTQ (Kế toán – Quỹ)...</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateTemplate} className="space-y-3">
            <div className="space-y-1">
              <Label>Mã bộ KPI *</Label>
              <Input
                required
                value={newTplForm.code}
                onChange={(e) => setNewTplForm({ ...newTplForm, code: e.target.value.toUpperCase() })}
                placeholder="VD: CSKH"
              />
            </div>
            <div className="space-y-1">
              <Label>Tên chức danh / bộ phận *</Label>
              <Input
                required
                value={newTplForm.positionName}
                onChange={(e) => setNewTplForm({ ...newTplForm, positionName: e.target.value })}
                placeholder="VD: Chăm sóc khách hàng"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNewTplOpen(false)}>
                Hủy
              </Button>
              <Button type="submit">Tạo</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title="Chuyển phiếu KPI vào Thùng rác?"
        variant="destructive"
        onConfirm={handleDeleteSheet}
      />
    </div>
  );
}
