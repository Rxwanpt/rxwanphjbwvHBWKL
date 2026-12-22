"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Calculator,
  AlertTriangle,
  Loader2,
  Pencil,
  Save,
  Plus,
  Trash2,
  Download,
  Printer,
  CheckCircle2,
  PiggyBank,
  Sliders,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import type { BonusConfigJson } from "@/lib/config-types";
import { canEditBonusConfig, isDirectorOrAdmin } from "@/lib/rbac";
import { formatDate, formatPeriodLabel, formatVnd, round2 } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { usePeriod } from "@/components/shared/period-context";
import { PrintHeader, PrintSignatureBlock, type CompanyInfo } from "@/components/shared/print-header";
import { toast } from "sonner";

interface BonusRule {
  id?: string;
  revenueType: "PRIMARY" | "SECONDARY";
  code: string;
  block: string;
  label: string;
  rate: number;
  splitMode: "BY_ROLE" | "BY_TECH_LEVEL_AND_HEADCOUNT" | "FUND";
  positionCode: string | null;
  sortOrder: number;
}

interface BonusLine {
  id: string;
  revenueType: "PRIMARY" | "SECONDARY";
  ruleCode: string;
  lineKey: string;
  label: string;
  block: string;
  splitMode: string;
  userId: string | null;
  employeeNameSnapshot: string | null;
  positionSnapshot: string | null;
  techLevelSnapshot: number | null;
  rate: number;
  headcountInGroup: number;
  maxBonus: string | number;
  kpiScoreSnapshot: number | null;
  laborGradeSnapshot: string | null;
  kpiFactor: number;
  afterKpiBonus: string | number;
  kpiDeductionSurplus: string | number;
  manualAdjustment: string | number;
  adjustmentReason: string | null;
  finalBonus: string | number;
}

interface BonusSheet {
  id: string;
  periodYear: number;
  periodMonth: number;
  status: "DRAFT" | "FINALIZED";
  targetRevenue: string | number;
  actualTotalRevenue: string | number;
  secondaryRevenue: string | number;
  excessRevenue: string | number;
  secondaryExcess: string | number;
  primaryExcess: string | number;
  poolRate: number;
  totalPool: string | number;
  primaryPool: string | number;
  secondaryPool: string | number;
  kpiSurplusToFund: string | number;
  totalDistributed: string | number;
  note: string | null;
  lines: BonusLine[];
}

interface FundEntry {
  id: string;
  periodYear: number;
  periodMonth: number | null;
  entryType: string;
  bonusSheetId: string | null;
  amount: number;
  runningBalance: number;
  description: string;
  createdAt: string;
  createdBy: { fullName: string };
}

export function BonusClient({ user, company }: { user: SessionUser; company: CompanyInfo }) {
  const { year, month, setLocked: setPeriodLocked } = usePeriod();
  const canEditRules = canEditBonusConfig(user.role);
  const canReopen = isDirectorOrAdmin(user.role);

  const [locked, setLocked] = useState(false);
  const [sheet, setSheet] = useState<BonusSheet | null>(null);
  const [config, setConfig] = useState<BonusConfigJson | null>(null);
  const [loading, setLoading] = useState(true);
  const [calculating, setCalculating] = useState(false);

  const [inputs, setInputs] = useState({
    targetRevenue: "",
    actualTotalRevenue: "",
    secondaryRevenue: "0",
    poolRatePct: "15",
    note: "",
  });

  // Manual adjustment modal
  const [adjLine, setAdjLine] = useState<BonusLine | null>(null);
  const [adjAmount, setAdjAmount] = useState("0");
  const [adjReason, setAdjReason] = useState("");

  // Rules tab
  const [primaryRules, setPrimaryRules] = useState<Array<BonusRule & { ratePct: number }>>([]);
  const [secondaryRules, setSecondaryRules] = useState<Array<BonusRule & { ratePct: number }>>([]);
  const [savingRules, setSavingRules] = useState(false);

  // Fund tab
  const [fundYear, setFundYear] = useState<string>(String(year));
  const [fund, setFund] = useState<{ totalIn: number; totalOut: number; balance: number; entries: FundEntry[] }>({
    totalIn: 0,
    totalOut: 0,
    balance: 0,
    entries: [],
  });
  const [fundModalOpen, setFundModalOpen] = useState(false);
  const [fundForm, setFundForm] = useState({ entryType: "EXPENSE_OUT" as "MANUAL_IN" | "EXPENSE_OUT", amount: "", description: "" });

  const loadSheet = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/bonus/sheets?year=${year}&month=${month}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Lỗi tải bảng thưởng");
      setSheet(json.sheet);
      const isLocked = Boolean(json.locked);
      setLocked(isLocked);
      setPeriodLocked(isLocked);
      setConfig(json.bonusConfig);
      if (json.sheet) {
        setInputs({
          targetRevenue: String(Math.round(Number(json.sheet.targetRevenue))),
          actualTotalRevenue: String(Math.round(Number(json.sheet.actualTotalRevenue))),
          secondaryRevenue: String(Math.round(Number(json.sheet.secondaryRevenue))),
          poolRatePct: String(round2(json.sheet.poolRate * 100)),
          note: json.sheet.note ?? "",
        });
      } else {
        setInputs((prev) => ({
          ...prev,
          poolRatePct: String(round2((json.bonusConfig?.pool_rate ?? 0.15) * 100)),
        }));
      }
      const allRules: BonusRule[] = json.rules ?? [];
      setPrimaryRules(allRules.filter((r) => r.revenueType === "PRIMARY").map((r) => ({ ...r, ratePct: round2(r.rate * 100) })));
      setSecondaryRules(allRules.filter((r) => r.revenueType === "SECONDARY").map((r) => ({ ...r, ratePct: round2(r.rate * 100) })));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setLoading(false);
    }
  }, [year, month, setPeriodLocked]);

  const loadFund = useCallback(async () => {
    const res = await fetch(`/api/bonus/fund?year=${fundYear}`, { cache: "no-store" });
    if (res.ok) setFund(await res.json());
  }, [fundYear]);

  useEffect(() => {
    void loadSheet();
  }, [loadSheet]);

  useEffect(() => {
    void loadFund();
  }, [loadFund]);

  const handleCalculate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCalculating(true);
    try {
      const res = await fetch("/api/bonus/sheets/calculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          periodYear: year,
          periodMonth: month,
          targetRevenue: Number(inputs.targetRevenue) || 0,
          actualTotalRevenue: Number(inputs.actualTotalRevenue) || 0,
          secondaryRevenue: Number(inputs.secondaryRevenue) || 0,
          poolRate: (Number(inputs.poolRatePct) || 15) / 100,
          note: inputs.note,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Tính thưởng thất bại");
      setSheet(json.sheet);
      toast.success("Đã tính & lưu bảng thưởng tháng (đã đồng bộ Sổ Quỹ cuối năm).");
      await loadFund();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setCalculating(false);
    }
  };

  const handleSaveAdjustment = async () => {
    if (!sheet || !adjLine) return;
    const res = await fetch(`/api/bonus/sheets/${sheet.id}/adjustment`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lineId: adjLine.id,
        manualAdjustment: Number(adjAmount) || 0,
        adjustmentReason: adjReason.trim(),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Lưu điều chỉnh thất bại");
      return;
    }
    toast.success("Đã cập nhật điều chỉnh tay.");
    setAdjLine(null);
    await loadSheet();
  };

  const handleFinalize = async (status: "FINALIZED" | "DRAFT") => {
    if (!sheet) return;
    const res = await fetch(`/api/bonus/sheets/${sheet.id}/finalize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Thao tác thất bại");
      return;
    }
    toast.success(status === "FINALIZED" ? "Đã chốt bảng thưởng!" : "Đã mở lại sang Nháp.");
    await loadSheet();
  };

  const saveRuleTable = async (revenueType: "PRIMARY" | "SECONDARY") => {
    const list = revenueType === "PRIMARY" ? primaryRules : secondaryRules;
    const sum = round2(list.reduce((s, r) => s + (Number(r.ratePct) || 0), 0));
    if (Math.abs(sum - 100) > 0.01) {
      toast.error(`Tổng tỷ lệ phải bằng đúng 100% (hiện ${sum}%).`);
      return;
    }
    setSavingRules(true);
    try {
      const res = await fetch("/api/bonus/rules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          revenueType,
          rules: list.map((r, i) => ({
            code: r.code.trim().toUpperCase(),
            block: r.block,
            label: r.label,
            ratePct: Number(r.ratePct) || 0,
            splitMode: r.splitMode,
            positionCode: r.positionCode || null,
            sortOrder: i + 1,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Lưu thất bại");
      toast.success(`Đã lưu bảng tỷ lệ ${revenueType === "PRIMARY" ? "Doanh số chính" : "Doanh số phụ"}.`);
      await loadSheet();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setSavingRules(false);
    }
  };

  const handleAddFund = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/bonus/fund", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        periodYear: year,
        periodMonth: month,
        entryType: fundForm.entryType,
        amount: Number(fundForm.amount) || 0,
        description: fundForm.description.trim(),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Thêm bút toán thất bại");
      return;
    }
    toast.success("Đã ghi nhận vào Sổ Quỹ cuối năm.");
    setFundModalOpen(false);
    setFundForm({ entryType: "EXPENSE_OUT", amount: "", description: "" });
    await loadFund();
  };

  const renderLinesTable = (title: string, lines: BonusLine[]) => (
    <Card className="print-break-inside-avoid">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12 text-center">STT</TableHead>
              <TableHead>Vai trò / Hạng mục</TableHead>
              <TableHead>Nhân sự</TableHead>
              <TableHead className="text-right">Tỷ lệ</TableHead>
              <TableHead className="text-right">Thưởng tối đa</TableHead>
              <TableHead className="text-center">KPI / Hệ số</TableHead>
              <TableHead className="text-right">Sau giảm trừ</TableHead>
              <TableHead className="text-right">Dư → Quỹ</TableHead>
              <TableHead className="text-right">Điều chỉnh tay</TableHead>
              <TableHead className="text-right">Thực nhận</TableHead>
              <TableHead className="no-print w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((l, idx) => (
              <TableRow key={l.id} className={l.splitMode === "FUND" ? "bg-emerald-50/40" : !l.userId ? "bg-amber-50/40" : ""}>
                <TableCell className="text-center text-xs tabular-nums text-slate-500">{idx + 1}</TableCell>
                <TableCell className="text-xs font-medium">{l.label}</TableCell>
                <TableCell className="text-xs">
                  {l.userId ? (
                    <>
                      <strong>{l.employeeNameSnapshot}</strong>
                      {l.techLevelSnapshot ? ` (B${l.techLevelSnapshot})` : ""}
                    </>
                  ) : (
                    <span className="italic text-slate-500">{l.employeeNameSnapshot}</span>
                  )}
                </TableCell>
                <TableCell className="text-right text-xs tabular-nums">{round2(l.rate * 100)}%</TableCell>
                <TableCell className="text-right text-xs tabular-nums">{formatVnd(l.maxBonus, false)}</TableCell>
                <TableCell className="text-center text-xs tabular-nums">
                  {l.splitMode === "FUND" || !l.userId
                    ? "—"
                    : l.kpiScoreSnapshot !== null
                    ? `${l.kpiScoreSnapshot.toFixed(1)}% (×${l.kpiFactor})`
                    : `Chưa có KPI (×${l.kpiFactor})`}
                </TableCell>
                <TableCell className="text-right text-xs tabular-nums">{formatVnd(l.afterKpiBonus, false)}</TableCell>
                <TableCell className="text-right text-xs tabular-nums text-emerald-700">
                  {Number(l.kpiDeductionSurplus) > 0 ? formatVnd(l.kpiDeductionSurplus, false) : "—"}
                </TableCell>
                <TableCell className="text-right text-xs tabular-nums">
                  {Number(l.manualAdjustment) !== 0 ? (
                    <span title={l.adjustmentReason ?? ""} className="font-semibold text-amber-700">
                      {Number(l.manualAdjustment) > 0 ? "+" : ""}
                      {formatVnd(l.manualAdjustment, false)}
                    </span>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell className="text-right text-xs font-bold tabular-nums text-primary">
                  {formatVnd(l.finalBonus, false)}
                </TableCell>
                <TableCell className="no-print">
                  {l.userId && sheet?.status === "DRAFT" && !locked && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        setAdjLine(l);
                        setAdjAmount(String(Math.round(Number(l.manualAdjustment))));
                        setAdjReason(l.adjustmentReason ?? "");
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );

  const renderRuleEditor = (
    revenueType: "PRIMARY" | "SECONDARY",
    list: Array<BonusRule & { ratePct: number }>,
    setter: React.Dispatch<React.SetStateAction<Array<BonusRule & { ratePct: number }>>>
  ) => {
    const sum = round2(list.reduce((s, r) => s + (Number(r.ratePct) || 0), 0));
    const ok = Math.abs(sum - 100) <= 0.01;
    return (
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">
              {revenueType === "PRIMARY" ? "Doanh số chính (không gồm xe tai nạn)" : "Doanh số phụ (xe tai nạn)"}
            </CardTitle>
            <CardDescription>
              Tổng tỷ lệ:{" "}
              <strong className={ok ? "text-emerald-700" : "text-red-700"}>{sum}%</strong> (bắt buộc đúng 100%)
            </CardDescription>
          </div>
          {canEditRules && (
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setter([
                    ...list,
                    {
                      revenueType,
                      code: `ROLE_${list.length + 1}`,
                      block: "VAN_PHONG",
                      label: "Vai trò mới (VD: CVDV)",
                      rate: 0,
                      ratePct: 0,
                      splitMode: "BY_ROLE",
                      positionCode: null,
                      sortOrder: list.length + 1,
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" /> Thêm dòng
              </Button>
              <Button size="sm" disabled={!ok || savingRules} onClick={() => void saveRuleTable(revenueType)}>
                <Save className="h-3.5 w-3.5" /> Lưu bảng
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12 text-center">STT</TableHead>
                <TableHead>Mã</TableHead>
                <TableHead>Tên hiển thị</TableHead>
                <TableHead>Khối</TableHead>
                <TableHead>Kiểu chia</TableHead>
                <TableHead className="w-24">Tỷ lệ (%)</TableHead>
                {canEditRules && <TableHead className="w-10" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((r, i) => (
                <TableRow key={r.id ?? `new-${i}`}>
                  <TableCell className="text-center text-xs tabular-nums text-slate-500">{i + 1}</TableCell>
                  <TableCell>
                    <Input
                      disabled={!canEditRules}
                      value={r.code}
                      onChange={(e) => {
                        const arr = [...list];
                        arr[i] = { ...r, code: e.target.value.toUpperCase() };
                        setter(arr);
                      }}
                      className="h-8 w-28 font-mono text-xs"
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      disabled={!canEditRules}
                      value={r.label}
                      onChange={(e) => {
                        const arr = [...list];
                        arr[i] = { ...r, label: e.target.value };
                        setter(arr);
                      }}
                      className="h-8 text-xs"
                    />
                  </TableCell>
                  <TableCell>
                    <Select
                      disabled={!canEditRules}
                      value={r.block}
                      onValueChange={(v) => {
                        const arr = [...list];
                        arr[i] = { ...r, block: v };
                        setter(arr);
                      }}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="QUAN_LY">Quản lý</SelectItem>
                        <SelectItem value="VAN_PHONG">Văn phòng</SelectItem>
                        <SelectItem value="KY_THUAT">Kỹ thuật</SelectItem>
                        <SelectItem value="QUY_CUOI_NAM">Quỹ cuối năm</SelectItem>
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <Select
                      disabled={!canEditRules}
                      value={r.splitMode}
                      onValueChange={(v) => {
                        const arr = [...list];
                        arr[i] = { ...r, splitMode: v as BonusRule["splitMode"] };
                        setter(arr);
                      }}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="BY_ROLE">Theo chức danh</SelectItem>
                        <SelectItem value="BY_TECH_LEVEL_AND_HEADCOUNT">KTV theo bậc &amp; quân số</SelectItem>
                        <SelectItem value="FUND">Quỹ cuối năm</SelectItem>
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      step="0.5"
                      disabled={!canEditRules}
                      value={r.ratePct}
                      onChange={(e) => {
                        const arr = [...list];
                        arr[i] = { ...r, ratePct: Number(e.target.value) || 0 };
                        setter(arr);
                      }}
                      className="h-8 text-xs tabular-nums"
                    />
                  </TableCell>
                  {canEditRules && (
                    <TableCell>
                      <Button variant="ghost" size="icon" onClick={() => setter(list.filter((_, idx) => idx !== i))}>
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
  };

  return (
    <div className="space-y-3">
      <Tabs defaultValue="calc">
        <div className="no-print flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="calc">
              <Calculator className="h-3.5 w-3.5" /> Bảng tính
            </TabsTrigger>
            <TabsTrigger value="rules">
              <Sliders className="h-3.5 w-3.5" /> Tỷ lệ chia
            </TabsTrigger>
            <TabsTrigger value="fund">
              <PiggyBank className="h-3.5 w-3.5" /> Sổ quỹ · {formatVnd(fund.balance)}
            </TabsTrigger>
          </TabsList>

          {config && config.discrepancy_warnings.length > 0 && (
            <details className="group relative">
              <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                {config.discrepancy_warnings.length} lưu ý gốc
              </summary>
              <div className="absolute right-0 top-8 z-20 w-80 max-w-[90vw] rounded-lg border border-amber-200 bg-white p-3 text-xs leading-relaxed text-slate-700 shadow-lg sm:w-96">
                <ul className="list-disc space-y-1 pl-4">
                  {config.discrepancy_warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            </details>
          )}
        </div>

        <TabsContent value="calc" className="space-y-3">
          <Card className="no-print">
            <CardContent className="space-y-3 p-4">
              <form onSubmit={handleCalculate} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="space-y-1">
                  <Label className="text-xs">Doanh số chỉ tiêu</Label>
                  <Input
                    type="number"
                    min={0}
                    required
                    disabled={locked || sheet?.status === "FINALIZED"}
                    value={inputs.targetRevenue}
                    onChange={(e) => setInputs({ ...inputs, targetRevenue: e.target.value })}
                    placeholder="VD: 1000000000"
                    className="tabular-nums"
                  />
                  {Number(inputs.targetRevenue) > 0 && (
                    <p className="text-xs tabular-nums text-slate-500">{formatVnd(Number(inputs.targetRevenue))}</p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Doanh số thực tế tổng</Label>
                  <Input
                    type="number"
                    min={0}
                    required
                    disabled={locked || sheet?.status === "FINALIZED"}
                    value={inputs.actualTotalRevenue}
                    onChange={(e) => setInputs({ ...inputs, actualTotalRevenue: e.target.value })}
                    className="tabular-nums"
                  />
                  {Number(inputs.actualTotalRevenue) > 0 && (
                    <p className="text-xs tabular-nums text-slate-500">{formatVnd(Number(inputs.actualTotalRevenue))}</p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Doanh số phụ (xe tai nạn)</Label>
                  <Input
                    type="number"
                    min={0}
                    disabled={locked || sheet?.status === "FINALIZED"}
                    value={inputs.secondaryRevenue}
                    onChange={(e) => setInputs({ ...inputs, secondaryRevenue: e.target.value })}
                    className="tabular-nums"
                  />
                  {Number(inputs.secondaryRevenue) > 0 && (
                    <p className="text-xs tabular-nums text-slate-500">{formatVnd(Number(inputs.secondaryRevenue))}</p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Tỷ lệ trích quỹ (%)</Label>
                  <Input
                    type="number"
                    step="0.5"
                    min={0}
                    max={100}
                    disabled={locked || sheet?.status === "FINALIZED"}
                    value={inputs.poolRatePct}
                    onChange={(e) => setInputs({ ...inputs, poolRatePct: e.target.value })}
                    className="tabular-nums"
                  />
                </div>
                <div className="flex items-start lg:pt-[22px]">
                  <Button type="submit" className="w-full" disabled={calculating || locked || sheet?.status === "FINALIZED"}>
                    {calculating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calculator className="h-4 w-4" />}
                    {sheet ? "Tính lại" : "Tính thưởng"}
                  </Button>
                </div>
              </form>
              {(() => {
                const t = Math.max(0, Number(inputs.targetRevenue) || 0);
                const a = Math.max(0, Number(inputs.actualTotalRevenue) || 0);
                const r = Math.max(0, Math.min(100, Number(inputs.poolRatePct) || 0)) / 100;
                if (t === 0 && a === 0) return null;
                const excess = Math.max(0, a - t);
                const pool = Math.round(excess * r);
                return (
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-md border bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    <span>
                      Dự kiến vượt chỉ tiêu: <strong className="tabular-nums text-slate-900">{formatVnd(excess)}</strong>
                    </span>
                    <span>
                      Tổng quỹ ({round2(r * 100)}%): <strong className="tabular-nums text-primary">{formatVnd(pool)}</strong>
                    </span>
                  </div>
                );
              })()}
            </CardContent>
          </Card>

          {loading ? (
            <div className="flex justify-center py-10 text-slate-500">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Đang tải...
            </div>
          ) : sheet ? (
            <div className="space-y-4">
              <PrintHeader
                company={company}
                title={`BẢNG TÍNH THƯỞNG VƯỢT DOANH SỐ — ${formatPeriodLabel(year, month)}`}
                subtitle={`Tỷ lệ trích quỹ: ${round2(sheet.poolRate * 100)}% | Đơn vị tính: VNĐ`}
              />

              <div className="no-print flex flex-wrap items-center justify-between gap-2">
                <Badge variant={sheet.status === "FINALIZED" ? "success" : "secondary"} className="py-1">
                  {sheet.status === "FINALIZED" ? "Đã chốt" : "Bản nháp"}
                </Badge>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      window.location.href = `/api/bonus/export?year=${year}&month=${month}`;
                    }}
                  >
                    <Download className="h-3.5 w-3.5" /> Xuất Excel
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => window.print()}>
                    <Printer className="h-3.5 w-3.5" /> In PDF
                  </Button>
                  {!locked && sheet.status === "DRAFT" && (
                    <Button size="sm" variant="success" onClick={() => void handleFinalize("FINALIZED")}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Chốt bảng thưởng
                    </Button>
                  )}
                  {!locked && sheet.status === "FINALIZED" && canReopen && (
                    <Button size="sm" variant="warning" onClick={() => void handleFinalize("DRAFT")}>
                      Mở lại Nháp
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 divide-y rounded-lg border bg-white lg:grid-cols-4 lg:divide-x lg:divide-y-0">
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500">Vượt chỉ tiêu</p>
                  <p className="mt-0.5 text-base font-bold tabular-nums text-slate-900">{formatVnd(sheet.excessRevenue)}</p>
                </div>
                <div className="border-l px-4 py-3 lg:border-l-0">
                  <p className="text-xs text-slate-500">Tổng quỹ ({round2(sheet.poolRate * 100)}%)</p>
                  <p className="mt-0.5 text-base font-bold tabular-nums text-primary">{formatVnd(sheet.totalPool)}</p>
                  <p className="text-xs tabular-nums text-slate-500">
                    Chính {formatVnd(sheet.primaryPool)} · Phụ {formatVnd(sheet.secondaryPool)}
                  </p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500">Thực chi</p>
                  <p className="mt-0.5 text-base font-bold tabular-nums text-slate-900">{formatVnd(sheet.totalDistributed)}</p>
                </div>
                <div className="border-l px-4 py-3 lg:border-l-0">
                  <p className="text-xs text-slate-500">Dư KPI → Quỹ</p>
                  <p className="mt-0.5 text-base font-bold tabular-nums text-emerald-700">{formatVnd(sheet.kpiSurplusToFund)}</p>
                </div>
              </div>

              {renderLinesTable(
                `1. Phân bổ Doanh số chính (${formatVnd(sheet.primaryPool)})`,
                sheet.lines.filter((l) => l.revenueType === "PRIMARY")
              )}
              {renderLinesTable(
                `2. Phân bổ Doanh số phụ — xe tai nạn (${formatVnd(sheet.secondaryPool)})`,
                sheet.lines.filter((l) => l.revenueType === "SECONDARY")
              )}

              <PrintSignatureBlock
                roles={[
                  { title: "Kế toán – Quỹ" },
                  { title: "Phòng TCHC" },
                  { title: "Giám đốc Dịch vụ" },
                  { title: "P. Tổng Giám đốc" },
                ]}
              />
            </div>
          ) : (
            <Card>
              <CardContent className="py-12 text-center text-sm text-slate-500">
                Nhập số liệu doanh số ở trên và bấm &quot;Tính thưởng&quot; để lập bảng thưởng {formatPeriodLabel(year, month)}.
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="rules" className="space-y-4">
          {renderRuleEditor("PRIMARY", primaryRules, setPrimaryRules)}
          {renderRuleEditor("SECONDARY", secondaryRules, setSecondaryRules)}
        </TabsContent>

        <TabsContent value="fund" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Select value={fundYear} onValueChange={setFundYear}>
              <SelectTrigger className="w-36 bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Tất cả năm</SelectItem>
                {[year - 2, year - 1, year, year + 1].map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    Năm {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button size="sm" onClick={() => setFundModalOpen(true)}>
              <Plus className="h-4 w-4" /> Ghi nhận thu / chi quỹ
            </Button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500">Tổng trích vào / dư KPI</p>
                <p className="text-xl font-bold tabular-nums text-emerald-700">{formatVnd(fund.totalIn)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500">Tổng đã chi động viên / thưởng</p>
                <p className="text-xl font-bold tabular-nums text-red-700">{formatVnd(fund.totalOut)}</p>
              </CardContent>
            </Card>
            <Card className="border-primary/30 bg-primary/5">
              <CardContent className="p-4">
                <p className="text-xs font-semibold text-primary">Số dư Quỹ hiện tại</p>
                <p className="text-xl font-extrabold tabular-nums text-primary">{formatVnd(fund.balance)}</p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="p-0">
              {fund.entries.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">Chưa có bút toán nào trong Sổ Quỹ.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12 text-center">STT</TableHead>
                      <TableHead>Ngày / Kỳ</TableHead>
                      <TableHead>Loại</TableHead>
                      <TableHead>Diễn giải</TableHead>
                      <TableHead className="text-right">Số tiền</TableHead>
                      <TableHead className="text-right">Số dư lũy kế</TableHead>
                      <TableHead>Người tạo</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {fund.entries.map((e, idx) => (
                      <TableRow key={e.id}>
                        <TableCell className="text-center text-xs tabular-nums text-slate-500">{idx + 1}</TableCell>
                        <TableCell className="text-xs tabular-nums">
                          {formatDate(e.createdAt)}
                          {e.periodMonth ? ` (T${e.periodMonth}/${e.periodYear})` : ""}
                        </TableCell>
                        <TableCell>
                          <Badge variant={e.amount >= 0 ? "success" : "destructive"} className="text-xs">
                            {({
                              BASE_ALLOCATION_PRIMARY: "Trích quỹ DS chính",
                              BASE_ALLOCATION_SECONDARY: "Trích quỹ DS phụ",
                              KPI_DEDUCTION_SURPLUS: "Dư KPI → Quỹ",
                              MANUAL_IN: "Thu bổ sung",
                              EXPENSE_OUT: "Chi khen thưởng",
                            } as Record<string, string>)[e.entryType] ?? e.entryType}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">{e.description}</TableCell>
                        <TableCell className={`text-right text-xs font-bold tabular-nums ${e.amount >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                          {e.amount >= 0 ? "+" : ""}
                          {formatVnd(e.amount)}
                        </TableCell>
                        <TableCell className="text-right text-xs font-semibold tabular-nums">
                          {formatVnd(e.runningBalance)}
                        </TableCell>
                        <TableCell className="text-xs text-slate-500">{e.createdBy.fullName}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Manual adjustment modal */}
      <Dialog open={Boolean(adjLine)} onOpenChange={(v) => !v && setAdjLine(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Điều chỉnh tay (+/-) — {adjLine?.employeeNameSnapshot}</DialogTitle>
            <DialogDescription>Nhập lý do cụ thể cho khoản điều chỉnh.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Số tiền điều chỉnh (VNĐ, âm để trừ, dương để cộng)</Label>
              <Input type="number" value={adjAmount} onChange={(e) => setAdjAmount(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Lý do điều chỉnh *</Label>
              <Textarea rows={3} value={adjReason} onChange={(e) => setAdjReason(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdjLine(null)}>
              Hủy
            </Button>
            <Button onClick={() => void handleSaveAdjustment()}>Lưu điều chỉnh</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Fund manual entry modal */}
      <Dialog open={fundModalOpen} onOpenChange={setFundModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Ghi nhận thu / chi Quỹ cuối năm</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddFund} className="space-y-3">
            <div className="space-y-1">
              <Label>Loại bút toán</Label>
              <Select
                value={fundForm.entryType}
                onValueChange={(v) => setFundForm({ ...fundForm, entryType: v as "MANUAL_IN" | "EXPENSE_OUT" })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="EXPENSE_OUT">Chi khen thưởng / động viên (-)</SelectItem>
                  <SelectItem value="MANUAL_IN">Thu bổ sung vào quỹ (+)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Số tiền (VNĐ) *</Label>
              <Input
                type="number"
                min={1}
                required
                value={fundForm.amount}
                onChange={(e) => setFundForm({ ...fundForm, amount: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Nội dung chi/thu *</Label>
              <Textarea
                required
                rows={3}
                value={fundForm.description}
                onChange={(e) => setFundForm({ ...fundForm, description: e.target.value })}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFundModalOpen(false)}>
                Hủy
              </Button>
              <Button type="submit">Lưu bút toán</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
