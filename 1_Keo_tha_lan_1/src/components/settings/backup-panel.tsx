"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  Upload,
  ShieldCheck,
  Loader2,
  Plus,
  RotateCcw,
  FileUp,
  X,
} from "lucide-react";
import { formatDateTime } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import {
  snapshotTypeLabel,
  summarizeSnapshotCounts,
  type SnapshotItem,
} from "@/components/shared/auto-backup-bar";
import { toast } from "sonner";

interface DryRunResult {
  schemaVersion: string;
  exportedAt: string;
  checksumSha256: string;
  preview: {
    totals: { current: number; backup: number; added: number; removed: number };
    diffs: Array<{ table: string; currentCount: number; backupCount: number; added: number; removed: number; retained: number }>;
  };
}

export function BackupPanel({ canRestore }: { canRestore: boolean }) {
  const [snapshots, setSnapshots] = useState<SnapshotItem[]>([]);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [creatingSnap, setCreatingSnap] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<SnapshotItem | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [parsedBackup, setParsedBackup] = useState<unknown>(null);
  const [filename, setFilename] = useState("");
  const [dryRun, setDryRun] = useState<DryRunResult | null>(null);
  const [dryError, setDryError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [fileConfirmOpen, setFileConfirmOpen] = useState(false);

  const loadSnapshots = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/backup/snapshots", { cache: "no-store" });
      if (res.ok) {
        const j = await res.json();
        setSnapshots(j.snapshots ?? []);
        setLastSavedAt(j.lastSavedAt ?? null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshots();
    const onUpdated = () => void loadSnapshots();
    window.addEventListener("dn-backup-updated", onUpdated);
    return () => window.removeEventListener("dn-backup-updated", onUpdated);
  }, [loadSnapshots]);

  const handleCreateManualSnapshot = async () => {
    setCreatingSnap(true);
    try {
      const res = await fetch("/api/admin/backup/auto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "MANUAL", label: "Sao lưu thủ công", force: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Tạo mốc sao lưu thất bại");
      toast.success("Đã tạo mốc sao lưu thành công!");
      await loadSnapshots();
      window.dispatchEvent(new CustomEvent("dn-backup-updated"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi sao lưu");
    } finally {
      setCreatingSnap(false);
    }
  };

  const handleRestoreSnapshot = async () => {
    if (!restoreTarget) return;
    const res = await fetch(`/api/admin/backup/snapshots/${restoreTarget.id}/restore`, { method: "POST" });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Khôi phục thất bại");
      return;
    }
    toast.success(`Đã khôi phục dữ liệu mốc ${formatDateTime(restoreTarget.createdAt)}.`);
    setTimeout(() => window.location.reload(), 400);
  };

  const clearPickedFile = () => {
    setDryRun(null);
    setDryError(null);
    setParsedBackup(null);
    setFilename("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleFileChange = async (file: File | null) => {
    setDryRun(null);
    setDryError(null);
    setParsedBackup(null);
    if (!file) return;
    setFilename(file.name);
    setChecking(true);
    try {
      const text = await file.text();
      const obj = JSON.parse(text);
      setParsedBackup(obj);
      const res = await fetch("/api/admin/backup/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "DRY_RUN", backup: obj, filename: file.name }),
      });
      const json = await res.json();
      if (!res.ok) {
        setDryError(json.error || "Tệp sao lưu không hợp lệ.");
        return;
      }
      setDryRun(json);
    } catch {
      setDryError("Không đọc được tệp sao lưu đã chọn.");
    } finally {
      setChecking(false);
    }
  };

  const handleExecuteFileRestore = async () => {
    if (!parsedBackup || !dryRun) return;
    const res = await fetch("/api/admin/backup/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "EXECUTE",
        backup: parsedBackup,
        filename,
        confirmText: "KHOI PHUC",
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Khôi phục thất bại");
      return;
    }
    toast.success("Khôi phục dữ liệu thành công!");
    setTimeout(() => window.location.reload(), 400);
  };

  return (
    <div className="space-y-4">
      {/* Unified Clean Header & Actions Card */}
      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Tự động sao lưu đang hoạt động
                </h2>
                <Badge variant="secondary" className="text-[11px] font-medium">
                  7 ngày · tối đa 60 mốc
                </Badge>
              </div>
              <p className="text-xs text-slate-500">
                Dữ liệu tự động lưu mỗi khi có thay đổi, định kỳ và khi rời trang.
                {lastSavedAt ? ` Lần gần nhất: ${formatDateTime(lastSavedAt)}.` : ""}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => void handleCreateManualSnapshot()} disabled={creatingSnap}>
                {creatingSnap ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Tạo mốc sao lưu
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  window.location.href = "/api/admin/backup/export";
                  setTimeout(() => {
                    void loadSnapshots();
                    window.dispatchEvent(new CustomEvent("dn-backup-updated"));
                  }, 1500);
                }}
              >
                <Download className="h-3.5 w-3.5" />
                Tải bản sao lưu
              </Button>
              {canRestore && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={checking}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Khôi phục từ tệp
                </Button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
              />
            </div>
          </div>

          {canRestore && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files?.[0] ?? null;
                if (f) void handleFileChange(f);
              }}
              onClick={() => !checking && fileInputRef.current?.click()}
              className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed px-4 py-3 transition-colors ${
                dragOver
                  ? "border-primary bg-[#EEF0FA]/70"
                  : "border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-slate-600 shadow-xs ring-1 ring-slate-200/80">
                  {checking ? <Loader2 className="h-4 w-4 animate-spin text-primary" /> : <FileUp className="h-4 w-4" />}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-slate-800">
                    {checking
                      ? "Đang kiểm tra tệp sao lưu..."
                      : filename
                      ? filename
                      : "Kéo thả tệp sao lưu vào đây hoặc bấm để chọn từ máy"}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Hệ thống tự kiểm tra hợp lệ và tạo bản dự phòng trước khi khôi phục.
                  </p>
                </div>
              </div>
              {filename && !checking && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0 text-slate-400 hover:text-slate-700"
                  onClick={(e) => {
                    e.stopPropagation();
                    clearPickedFile();
                  }}
                  title="Bỏ chọn tệp"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          )}

          {dryError && (
            <Alert variant="destructive">
              <AlertTitle className="text-xs font-semibold">Không thể khôi phục</AlertTitle>
              <AlertDescription className="text-xs">{dryError}</AlertDescription>
            </Alert>
          )}

          {dryRun && (
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-slate-700">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <span>
                    Tệp hợp lệ · Tạo lúc <strong>{formatDateTime(dryRun.exportedAt)}</strong> · Hiện tại{" "}
                    <strong>{dryRun.preview.totals.current}</strong> → Sau khôi phục{" "}
                    <strong>{dryRun.preview.totals.backup}</strong> bản ghi (+{dryRun.preview.totals.added} / -
                    {dryRun.preview.totals.removed})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={clearPickedFile}>
                    Hủy
                  </Button>
                  <Button type="button" size="sm" onClick={() => setFileConfirmOpen(true)}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    Khôi phục bản này
                  </Button>
                </div>
              </div>

              <div className="max-h-44 overflow-y-auto rounded-md border bg-white text-xs">
                <table className="w-full">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="w-10 p-1.5 text-center">STT</th>
                      <th className="p-1.5 text-left">Bảng dữ liệu</th>
                      <th className="p-1.5 text-right">Hiện tại</th>
                      <th className="p-1.5 text-right">Bản sao lưu</th>
                      <th className="p-1.5 text-right">+Thêm</th>
                      <th className="p-1.5 text-right">-Gỡ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {dryRun.preview.diffs
                      .filter((d) => d.currentCount > 0 || d.backupCount > 0)
                      .map((d, idx) => (
                        <tr key={d.table}>
                          <td className="p-1.5 text-center tabular-nums text-slate-500">{idx + 1}</td>
                          <td className="p-1.5 font-mono text-[11px]">{d.table}</td>
                          <td className="p-1.5 text-right tabular-nums">{d.currentCount}</td>
                          <td className="p-1.5 text-right tabular-nums">{d.backupCount}</td>
                          <td className="p-1.5 text-right tabular-nums text-emerald-700">{d.added || "—"}</td>
                          <td className="p-1.5 text-right tabular-nums text-rose-700">{d.removed || "—"}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Snapshot History Table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
          <div>
            <CardTitle className="text-base">Các mốc sao lưu (7 ngày gần nhất)</CardTitle>
            <CardDescription className="text-xs">
              Chọn bất kỳ mốc nào để khôi phục 1 chạm hoặc tải bản sao lưu về máy.
            </CardDescription>
          </div>
          <Badge variant="outline" className="tabular-nums">
            {snapshots.length} mốc
          </Badge>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex justify-center py-6 text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Đang tải...
            </div>
          ) : snapshots.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">Chưa có bản sao lưu nào.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 text-center">STT</TableHead>
                  <TableHead>Thời gian</TableHead>
                  <TableHead>Loại</TableHead>
                  <TableHead>Dữ liệu</TableHead>
                  <TableHead>Ghi chú</TableHead>
                  <TableHead className="text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {snapshots.map((s, idx) => {
                  const meta = snapshotTypeLabel(s.type);
                  return (
                    <TableRow key={s.id}>
                      <TableCell className="text-center text-xs tabular-nums text-slate-500">{idx + 1}</TableCell>
                      <TableCell className="text-xs tabular-nums">{formatDateTime(s.createdAt)}</TableCell>
                      <TableCell>
                        <Badge variant={meta.variant} className="text-xs">
                          {meta.label}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-slate-700">
                        {summarizeSnapshotCounts(s.recordCountsJson)}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">{s.note ?? "—"}</TableCell>
                      <TableCell className="text-right">
                        {canRestore && s.hasPayload && (
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              title="Tải bản sao lưu"
                              onClick={() => {
                                window.location.href = `/api/admin/backup/snapshots/${s.id}`;
                              }}
                            >
                              <Download className="h-3.5 w-3.5" />
                            </Button>
                            <Button size="sm" onClick={() => setRestoreTarget(s)}>
                              <RotateCcw className="h-3.5 w-3.5" />
                              Khôi phục
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        onOpenChange={(v) => !v && setRestoreTarget(null)}
        title="Khôi phục mốc sao lưu?"
        description={
          restoreTarget
            ? `Khôi phục toàn bộ dữ liệu về mốc ${formatDateTime(restoreTarget.createdAt)} (${summarizeSnapshotCounts(restoreTarget.recordCountsJson)})? Hệ thống sẽ tự động tạo bản dự phòng trạng thái hiện tại trước khi khôi phục.`
            : ""
        }
        confirmLabel="Xác nhận khôi phục"
        variant="warning"
        onConfirm={handleRestoreSnapshot}
      />

      <ConfirmDialog
        open={fileConfirmOpen}
        onOpenChange={setFileConfirmOpen}
        title="Khôi phục từ tệp sao lưu?"
        description={`Khôi phục toàn bộ dữ liệu từ "${filename}"? Hệ thống sẽ tự động lưu bản dự phòng trạng thái hiện tại trước khi thực hiện.`}
        confirmLabel="Xác nhận khôi phục"
        variant="warning"
        onConfirm={handleExecuteFileRestore}
      />
    </div>
  );
}
