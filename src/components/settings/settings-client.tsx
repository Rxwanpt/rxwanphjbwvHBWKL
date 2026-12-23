"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Building2,
  Lock,
  Trash2,
  DatabaseBackup,
  Loader2,
  Save,
  RotateCcw,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import type { ParsedCompanySetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";

interface WarningRow {
  id: string;
  code: string;
  severity: string;
  status: string;
  module: string;
  message: string;
  resolvedAt: string | null;
  resolvedBy: { fullName: string; employeeCode: string } | null;
  resolutionNote: string | null;
}

const WARNING_STATUS_VI: Record<string, { label: string; variant: "warning" | "info" | "success" | "secondary" }> = {
  NEEDS_ADMIN_REVIEW: { label: "Cần rà soát", variant: "warning" },
  AUTO_DEFAULTED: { label: "Đã mặc định tự động", variant: "info" },
  AUTO_FIXED: { label: "Đã chuẩn hóa tự động", variant: "success" },
  EXCLUDED_BY_DESIGN: { label: "Loại trừ có chủ đích", variant: "secondary" },
};

export function SettingsClient({
  user,
  initialSettings,
  initialTab = "company",
  periodsSlot,
  trashSlot,
  backupSlot,
}: {
  user: SessionUser;
  initialSettings: ParsedCompanySetting;
  initialTab?: string;
  periodsSlot?: React.ReactNode;
  trashSlot?: React.ReactNode;
  backupSlot?: React.ReactNode;
}) {
  const [tab, setTab] = useState(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [settings, setSettings] = useState(initialSettings);
  const [saving, setSaving] = useState(false);

  const [warnings, setWarnings] = useState<WarningRow[]>([]);
  const [loadingWarnings, setLoadingWarnings] = useState(true);
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});
  const [warnFilter, setWarnFilter] = useState<"OPEN" | "ALL">("OPEN");

  const loadWarnings = useCallback(async () => {
    setLoadingWarnings(true);
    try {
      const res = await fetch("/api/settings/warnings", { cache: "no-store" });
      const json = await res.json();
      if (res.ok) {
        const list: WarningRow[] = json.warnings ?? [];
        setWarnings(list);
        const nm: Record<string, string> = {};
        for (const w of list) nm[w.id] = w.resolutionNote ?? "";
        setNotesMap(nm);
      }
    } finally {
      setLoadingWarnings(false);
    }
  }, []);

  useEffect(() => {
    void loadWarnings();
  }, [loadWarnings]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/settings/company", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kpiConfig: settings.kpiConfig,
          laborConfig: settings.laborConfig,
          bonusConfig: settings.bonusConfig,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Lưu thất bại");
      setSettings(json);
      toast.success("Đã lưu cấu hình hệ thống.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi lưu cấu hình");
    } finally {
      setSaving(false);
    }
  };

  const toggleWarning = async (w: WarningRow, resolved: boolean) => {
    try {
      const res = await fetch(`/api/settings/warnings/${w.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolved, resolutionNote: notesMap[w.id] ?? "" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Cập nhật thất bại");
      setWarnings((prev) => prev.map((x) => (x.id === w.id ? json.warning : x)));
      toast.success(resolved ? `Đã đánh dấu xử lý: ${w.code}` : `Đã mở lại cảnh báo: ${w.code}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi cập nhật");
    }
  };

  const unresolvedCount = warnings.filter((w) => w.status === "NEEDS_ADMIN_REVIEW" && !w.resolvedAt).length;

  return (
    <div className="space-y-3">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="company">
            <Building2 className="h-3.5 w-3.5" />
            Chính sách
          </TabsTrigger>
          <TabsTrigger value="warnings">
            <AlertTriangle className="h-3.5 w-3.5" />
            Cảnh báo
            {unresolvedCount > 0 && (
              <span className="ml-1 rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200/80">{unresolvedCount}</span>
            )}
          </TabsTrigger>
          <TabsTrigger value="periods">
            <Lock className="h-3.5 w-3.5" />
            Khóa kỳ
          </TabsTrigger>
          {(user.role === "ADMIN" || user.role === "DIRECTOR") && (
            <TabsTrigger value="trash">
              <Trash2 className="h-3.5 w-3.5" />
              Thùng rác
            </TabsTrigger>
          )}
          <TabsTrigger value="backup">
            <DatabaseBackup className="h-3.5 w-3.5" />
            Sao lưu
          </TabsTrigger>
        </TabsList>

        <TabsContent value="company">
          <form onSubmit={handleSaveSettings} className="space-y-3">
            <div className="grid gap-4 lg:grid-cols-3">
              {/* KPI Config */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle>KPI</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1.5">
                    <Label>Trần điểm KPI mỗi chỉ tiêu (%)</Label>
                    <Input
                      type="number"
                      min={50}
                      max={200}
                      value={settings.kpiConfig.max_score_cap_pct}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          kpiConfig: { ...settings.kpiConfig, max_score_cap_pct: Number(e.target.value) || 120 },
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Mục tiêu = 0 (càng thấp càng tốt)</Label>
                    <Select
                      value={settings.kpiConfig.zero_target_lower_is_better_rule.mode}
                      onValueChange={(v) =>
                        setSettings({
                          ...settings,
                          kpiConfig: {
                            ...settings.kpiConfig,
                            zero_target_lower_is_better_rule: {
                              ...settings.kpiConfig.zero_target_lower_is_better_rule,
                              mode: v as "PENALTY_PER_INCIDENT" | "ZERO_ON_ANY",
                            },
                          },
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="PENALTY_PER_INCIDENT">Trừ % mỗi lần vi phạm</SelectItem>
                        <SelectItem value="ZERO_ON_ANY">Có vi phạm → 0%</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {settings.kpiConfig.zero_target_lower_is_better_rule.mode === "PENALTY_PER_INCIDENT" && (
                    <div className="space-y-1.5">
                      <Label>Mức trừ mỗi lần (%)</Label>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={settings.kpiConfig.zero_target_lower_is_better_rule.penalty_pct_per_unit}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            kpiConfig: {
                              ...settings.kpiConfig,
                              zero_target_lower_is_better_rule: {
                                ...settings.kpiConfig.zero_target_lower_is_better_rule,
                                penalty_pct_per_unit: Number(e.target.value) || 0,
                              },
                            },
                          })
                        }
                      />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label>KPI ngược: Kế hoạch &gt; 0, Thực tế = 0</Label>
                    <Select
                      value={settings.kpiConfig.lower_is_better_zero_actual_mode}
                      onValueChange={(v) =>
                        setSettings({
                          ...settings,
                          kpiConfig: { ...settings.kpiConfig, lower_is_better_zero_actual_mode: v as "100" | "CAP" },
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="100">Đạt 100%</SelectItem>
                        <SelectItem value="CAP">Đạt mức trần ({settings.kpiConfig.max_score_cap_pct}%)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <Label className="text-xs">Cho phép nhân viên tự nhập nháp KPI</Label>
                    <Switch
                      checked={settings.kpiConfig.staff_can_self_draft}
                      onCheckedChange={(v) =>
                        setSettings({ ...settings, kpiConfig: { ...settings.kpiConfig, staff_can_self_draft: v } })
                      }
                    />
                  </div>
                </CardContent>
              </Card>

              {/* Labor Config */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle>Bình xét lao động</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <Label className="text-xs font-semibold">Cho phép trừ lặp nhiều lần/tháng</Label>
                      <p className="text-xs text-slate-600">Áp dụng cho Mục 1 và Mục 11 (danh sách lỗi có thể lặp)</p>
                    </div>
                    <Switch
                      checked={settings.laborConfig.allow_repeat_deductions}
                      onCheckedChange={(v) =>
                        setSettings({
                          ...settings,
                          laborConfig: { ...settings.laborConfig, allow_repeat_deductions: v },
                        })
                      }
                    />
                  </div>
                  <div className="rounded-md border bg-slate-50 p-3 text-xs text-slate-600 space-y-1">
                    <p className="font-semibold text-slate-800">Ngưỡng xếp loại chuẩn:</p>
                    {settings.laborConfig.rating_bands.map((b) => (
                      <p key={b.code}>
                        {b.label}: {b.min_score}–{b.max_score} điểm
                      </p>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {/* Bonus Config */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle>Thưởng doanh số</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1.5">
                    <Label>Tỷ lệ trích quỹ thưởng (%)</Label>
                    <Input
                      type="number"
                      step="0.5"
                      min={0}
                      max={100}
                      value={Math.round(settings.bonusConfig.pool_rate * 10000) / 100}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          bonusConfig: { ...settings.bonusConfig, pool_rate: (Number(e.target.value) || 0) / 100 },
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Cách tính vượt DS phụ (xe tai nạn)</Label>
                    <Select
                      value={settings.bonusConfig.secondary_mode}
                      onValueChange={(v) =>
                        setSettings({
                          ...settings,
                          bonusConfig: { ...settings.bonusConfig, secondary_mode: v as "CAPPED_BY_EXCESS" | "INDEPENDENT" },
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="CAPPED_BY_EXCESS">Không vượt tổng doanh số vượt chỉ tiêu</SelectItem>
                        <SelectItem value="INDEPENDENT">Tính độc lập ngoài DS chính</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Chế độ giảm trừ thưởng tối đa</Label>
                    <Select
                      value={settings.bonusConfig.kpi_deduction_mode}
                      onValueChange={(v) =>
                        setSettings({
                          ...settings,
                          bonusConfig: {
                            ...settings.bonusConfig,
                            kpi_deduction_mode: v as "PROPORTIONAL_CAP_100" | "BY_LABOR_GRADE",
                          },
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="PROPORTIONAL_CAP_100">Theo tỷ lệ KPI (tối đa 100%)</SelectItem>
                        <SelectItem value="BY_LABOR_GRADE">Theo bậc xếp loại lao động</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Cách chia quỹ KTV</Label>
                    <Select
                      value={settings.bonusConfig.tech_split_mode}
                      onValueChange={(v) =>
                        setSettings({
                          ...settings,
                          bonusConfig: {
                            ...settings.bonusConfig,
                            tech_split_mode: v as "LEVEL_GTE_3_HARD" | "BY_LEVEL_WEIGHTS",
                          },
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="LEVEL_GTE_3_HARD">2 nhóm (tay nghề cứng ≥ bậc mốc)</SelectItem>
                        <SelectItem value="BY_LEVEL_WEIGHTS">Theo hệ số từng bậc 1–5</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {settings.bonusConfig.tech_split_mode === "LEVEL_GTE_3_HARD" && (
                    <div className="space-y-1.5">
                      <Label>Ranh giới KTV tay nghề cứng (≥ bậc)</Label>
                      <Select
                        value={String(settings.bonusConfig.tech_hard_min_level)}
                        onValueChange={(v) =>
                          setSettings({
                            ...settings,
                            bonusConfig: { ...settings.bonusConfig, tech_hard_min_level: Number(v) },
                          })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {[2, 3, 4, 5].map((lv) => (
                            <SelectItem key={lv} value={String(lv)}>
                              Bậc ≥ {lv}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-1">
                    <Label className="text-xs">Cộng thưởng dư KPI vào Quỹ cuối năm</Label>
                    <Switch
                      checked={settings.bonusConfig.year_end_carryover}
                      onCheckedChange={(v) =>
                        setSettings({ ...settings, bonusConfig: { ...settings.bonusConfig, year_end_carryover: v } })
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <Label className="text-xs">Chuyển phần vị trí trống vào Quỹ cuối năm</Label>
                    <Switch
                      checked={settings.bonusConfig.route_unfilled_to_fund}
                      onCheckedChange={(v) =>
                        setSettings({ ...settings, bonusConfig: { ...settings.bonusConfig, route_unfilled_to_fund: v } })
                      }
                    />
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Lưu toàn bộ cấu hình
              </Button>
            </div>
          </form>
        </TabsContent>

        <TabsContent value="warnings">
          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Cảnh báo dữ liệu gốc ({unresolvedCount}/{warnings.length})</CardTitle>
              </div>
              <div className="inline-flex rounded-md border bg-slate-50 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setWarnFilter("OPEN")}
                  className={`rounded px-2.5 py-1 font-medium ${warnFilter === "OPEN" ? "bg-white text-primary shadow-sm" : "text-slate-600"}`}
                >
                  Chưa xử lý ({warnings.filter((w) => !w.resolvedAt).length})
                </button>
                <button
                  type="button"
                  onClick={() => setWarnFilter("ALL")}
                  className={`rounded px-2.5 py-1 font-medium ${warnFilter === "ALL" ? "bg-white text-primary shadow-sm" : "text-slate-600"}`}
                >
                  Tất cả ({warnings.length})
                </button>
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {loadingWarnings ? (
                <div className="flex items-center justify-center py-8 text-slate-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Đang tải...
                </div>
              ) : warnings.filter((w) => (warnFilter === "OPEN" ? !w.resolvedAt : true)).length === 0 ? (
                <p className="py-8 text-center text-sm text-emerald-700">Tất cả cảnh báo đã được xử lý.</p>
              ) : (
                warnings
                  .filter((w) => (warnFilter === "OPEN" ? !w.resolvedAt : true))
                  .map((w, idx) => {
                  const st = WARNING_STATUS_VI[w.status] ?? { label: w.status, variant: "secondary" as const };
                  const isResolved = Boolean(w.resolvedAt);
                  return (
                    <div
                      key={w.id}
                      className={`rounded-lg border p-3.5 ${
                        isResolved ? "border-emerald-200 bg-emerald-50/30" : w.severity === "WARNING" ? "border-amber-200 bg-amber-50/30" : "bg-white"
                      }`}
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-semibold tabular-nums text-slate-400">{idx + 1}.</span>
                            <span className="font-mono text-xs font-bold text-slate-800">{w.code}</span>
                            <Badge variant={st.variant}>{st.label}</Badge>
                            {isResolved && (
                              <Badge variant="success">
                                <CheckCircle2 className="h-3 w-3" /> Đã xử lý
                              </Badge>
                            )}
                          </div>
                          <p className="text-sm text-slate-800">{w.message}</p>
                          {isResolved && (
                            <p className="text-xs text-emerald-700">
                              {formatDateTime(w.resolvedAt)}
                              {w.resolvedBy ? ` · ${w.resolvedBy.fullName}` : ""}
                            </p>
                          )}
                        </div>
                        <div className="shrink-0">
                          {isResolved ? (
                            <Button variant="outline" size="sm" onClick={() => toggleWarning(w, false)}>
                              <RotateCcw className="h-3.5 w-3.5" />
                              Mở lại
                            </Button>
                          ) : (
                            <Button size="sm" variant="success" onClick={() => toggleWarning(w, true)}>
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Đã xử lý
                            </Button>
                          )}
                        </div>
                      </div>
                      <div className="mt-2">
                        <Input
                          value={notesMap[w.id] ?? ""}
                          onChange={(e) => setNotesMap((prev) => ({ ...prev, [w.id]: e.target.value }))}
                          placeholder="Ghi chú hướng xử lý (tùy chọn)..."
                          className="h-8 bg-white text-xs"
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="periods">
          {periodsSlot ?? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-slate-600">Chưa có dữ liệu.</CardContent>
            </Card>
          )}
        </TabsContent>
        {(user.role === "ADMIN" || user.role === "DIRECTOR") && (
          <TabsContent value="trash">
            {trashSlot ?? (
              <Card>
                <CardContent className="py-10 text-center text-sm text-slate-600">Chưa có dữ liệu.</CardContent>
              </Card>
            )}
          </TabsContent>
        )}
        <TabsContent value="backup">
          {backupSlot ?? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-slate-600">Chưa có dữ liệu.</CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
