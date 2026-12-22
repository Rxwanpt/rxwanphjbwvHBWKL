"use client";

import { useCallback, useEffect, useState } from "react";
import { Lock, Unlock, Loader2 } from "lucide-react";
import { formatDateTime, formatPeriodLabel, getCurrentPeriod } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { toast } from "sonner";

interface PeriodRow {
  id: string;
  year: number;
  month: number;
  status: "OPEN" | "LOCKED";
  lockedAt: string | null;
  lockedBy: { fullName: string; employeeCode: string } | null;
  unlockedAt: string | null;
  unlockedBy: { fullName: string; employeeCode: string } | null;
  unlockReason: string | null;
}

export function PeriodsPanel() {
  const cur = getCurrentPeriod();
  const [periods, setPeriods] = useState<PeriodRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [pickYear, setPickYear] = useState(cur.year);
  const [pickMonth, setPickMonth] = useState(cur.month);
  const [dialogState, setDialogState] = useState<{ year: number; month: number; action: "LOCK" | "UNLOCK" } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/periods", { cache: "no-store" });
      if (res.ok) {
        const j = await res.json();
        setPeriods(j.periods ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAction = async (reason?: string) => {
    if (!dialogState) return;
    const res = await fetch("/api/admin/periods", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...dialogState, reason }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Thao tác thất bại");
      return;
    }
    toast.success(
      dialogState.action === "LOCK"
        ? `Đã chốt khóa kỳ ${formatPeriodLabel(dialogState.year, dialogState.month)}.`
        : `Đã mở khóa tạm thời kỳ ${formatPeriodLabel(dialogState.year, dialogState.month)}.`
    );
    await load();
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Chốt sổ &amp; Khóa kỳ đánh giá</CardTitle>
          <CardDescription>
            Kỳ đã khóa sẽ chỉ đọc toàn bộ KPI, bình xét và thưởng tháng đó. Mở khóa bắt buộc nhập lý do.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Select value={String(pickMonth)} onValueChange={(v) => setPickMonth(Number(v))}>
            <SelectTrigger className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <SelectItem key={m} value={String(m)}>
                  Tháng {String(m).padStart(2, "0")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={String(pickYear)} onValueChange={(v) => setPickYear(Number(v))}>
            <SelectTrigger className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[cur.year - 2, cur.year - 1, cur.year, cur.year + 1].map((y) => (
                <SelectItem key={y} value={String(y)}>
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="destructive" size="sm" onClick={() => setDialogState({ year: pickYear, month: pickMonth, action: "LOCK" })}>
            <Lock className="h-4 w-4" /> Chốt &amp; Khóa kỳ này
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Lịch sử chốt / mở khóa kỳ</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex justify-center py-8 text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Đang tải...
            </div>
          ) : periods.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">Chưa có kỳ nào được chốt khóa.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 text-center">STT</TableHead>
                  <TableHead>Kỳ</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead>Chốt bởi / Lúc</TableHead>
                  <TableHead>Mở khóa gần nhất / Lý do</TableHead>
                  <TableHead className="text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {periods.map((p, idx) => (
                  <TableRow key={p.id}>
                    <TableCell className="text-center text-xs tabular-nums text-slate-500">{idx + 1}</TableCell>
                    <TableCell className="font-semibold">{formatPeriodLabel(p.year, p.month)}</TableCell>
                    <TableCell>
                      {p.status === "LOCKED" ? (
                        <Badge variant="destructive">
                          <Lock className="h-3 w-3" /> Đã khóa
                        </Badge>
                      ) : (
                        <Badge variant="success">
                          <Unlock className="h-3 w-3" /> Đang mở
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {p.lockedAt ? `${p.lockedBy?.fullName ?? ""} • ${formatDateTime(p.lockedAt)}` : "—"}
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {p.unlockedAt ? (
                        <div>
                          <p>
                            {p.unlockedBy?.fullName ?? ""} • {formatDateTime(p.unlockedAt)}
                          </p>
                          {p.unlockReason && <p className="italic text-amber-800">Lý do: {p.unlockReason}</p>}
                        </div>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {p.status === "LOCKED" ? (
                        <Button
                          variant="warning"
                          size="sm"
                          onClick={() => setDialogState({ year: p.year, month: p.month, action: "UNLOCK" })}
                        >
                          <Unlock className="h-3.5 w-3.5" /> Mở khóa
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setDialogState({ year: p.year, month: p.month, action: "LOCK" })}
                        >
                          <Lock className="h-3.5 w-3.5" /> Khóa lại
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(dialogState)}
        onOpenChange={(v) => !v && setDialogState(null)}
        title={
          dialogState?.action === "LOCK"
            ? `Chốt khóa kỳ ${dialogState ? formatPeriodLabel(dialogState.year, dialogState.month) : ""}?`
            : `Mở khóa tạm thời kỳ ${dialogState ? formatPeriodLabel(dialogState.year, dialogState.month) : ""}?`
        }
        description={
          dialogState?.action === "LOCK"
            ? "Toàn bộ KPI, bình xét điểm trừ và bảng thưởng trong kỳ sẽ chuyển sang chỉ đọc."
            : "Mở khóa để cho phép chỉnh sửa lại dữ liệu của kỳ này."
        }
        confirmLabel={dialogState?.action === "LOCK" ? "Chốt khóa" : "Mở khóa tạm thời"}
        variant={dialogState?.action === "LOCK" ? "destructive" : "warning"}
        onConfirm={handleAction}
      />
    </div>
  );
}
