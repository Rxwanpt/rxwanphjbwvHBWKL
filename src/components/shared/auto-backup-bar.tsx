"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  CheckCircle2,
  Download,
  History,
  Loader2,
  Plus,
  RotateCcw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { toast } from "sonner";

export interface SnapshotItem {
  id: string;
  filename: string;
  schemaVersion?: string;
  checksumSha256: string;
  recordCountsJson?: Record<string, number> | null;
  type: "AUTO_SNAPSHOT" | "MANUAL_EXPORT" | "PRE_RESTORE_AUTO";
  note: string | null;
  createdAt: string;
  hasPayload?: boolean;
}

const SNAPSHOT_META_KEY = "dn_workshop_last_backup_at";

function formatShortTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

export function summarizeSnapshotCounts(counts?: Record<string, number> | null): string {
  if (!counts || typeof counts !== "object") return "Toàn bộ hệ thống";
  const usersRaw = Number(counts.user ?? 0);
  const employees = Math.max(0, usersRaw - 1); // exclude hidden __SYSTEM__ actor
  const kpi = Number(counts.kpiSheet ?? 0);
  const labor = Number(counts.laborEvaluation ?? 0);
  const total = Object.values(counts).reduce((acc, v) => acc + (Number(v) || 0), 0);
  const parts = [`${employees} nhân sự`];
  if (kpi > 0) parts.push(`${kpi} KPI`);
  if (labor > 0) parts.push(`${labor} bình xét`);
  parts.push(`${total} bản ghi`);
  return parts.join(" · ");
}

export function snapshotTypeLabel(type: SnapshotItem["type"]): { label: string; variant: "info" | "warning" | "secondary" } {
  if (type === "PRE_RESTORE_AUTO") return { label: "Dự phòng trước khôi phục", variant: "warning" };
  if (type === "MANUAL_EXPORT") return { label: "Sao lưu thủ công", variant: "info" };
  return { label: "Tự động sao lưu", variant: "secondary" };
}

export function AutoBackupBar() {
  const pathname = usePathname();
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [open, setOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<SnapshotItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [creatingManual, setCreatingManual] = useState(false);

  const [restoreTarget, setRestoreTarget] = useState<SnapshotItem | null>(null);
  const [fileRestorePending, setFileRestorePending] = useState<{
    filename: string;
    backup: unknown;
    summary: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inFlightRef = useRef(false);
  const mountedRef = useRef(false);

  useEffect(() => {
    try {
      const cached = localStorage.getItem(SNAPSHOT_META_KEY);
      if (cached) setLastSavedAt(cached);
    } catch {
      // ignore storage restrictions
    }
  }, []);

  const persistLastSaved = useCallback((iso: string | null) => {
    if (!iso) return;
    setLastSavedAt(iso);
    try {
      localStorage.setItem(SNAPSHOT_META_KEY, iso);
    } catch {
      // ignore
    }
  }, []);

  const triggerAutoBackup = useCallback(
    async (label = "Tự động sao lưu") => {
      if (inFlightRef.current || (typeof navigator !== "undefined" && !navigator.onLine)) return;
      inFlightRef.current = true;
      setSyncing(true);
      try {
        const res = await fetch("/api/admin/backup/auto", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "AUTO", label }),
        });
        if (res.ok) {
          const json = await res.json();
          if (json.snapshot?.createdAt) {
            persistLastSaved(json.snapshot.createdAt);
          }
          if (json.created) {
            window.dispatchEvent(new CustomEvent("dn-backup-updated"));
          }
        }
      } catch {
        // silent background check
      } finally {
        inFlightRef.current = false;
        setSyncing(false);
      }
    },
    [persistLastSaved]
  );

  const loadSnapshots = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch("/api/admin/backup/snapshots", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setSnapshots(json.snapshots ?? []);
        if (json.lastSavedAt) persistLastSaved(json.lastSavedAt);
      }
    } finally {
      setLoadingList(false);
    }
  }, [persistLastSaved]);

  // Initial baseline check + periodic 3-minute auto-backup + save on tab hide/leave
  useEffect(() => {
    void triggerAutoBackup("Tự động sao lưu");

    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void triggerAutoBackup("Tự động sao lưu định kỳ");
      }
    }, 3 * 60 * 1000);

    const sendLeaveBackup = () => {
      if (typeof navigator !== "undefined" && navigator.onLine && navigator.sendBeacon) {
        const blob = new Blob(
          [JSON.stringify({ mode: "AUTO", label: "Tự động sao lưu khi rời trang" })],
          { type: "application/json" }
        );
        navigator.sendBeacon("/api/admin/backup/auto", blob);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        sendLeaveBackup();
      }
    };

    const onExternalUpdate = () => {
      if (open) void loadSnapshots();
      else {
        void fetch("/api/admin/backup/snapshots", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => {
            if (j?.lastSavedAt) persistLastSaved(j.lastSavedAt);
          })
          .catch(() => {});
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", sendLeaveBackup);
    window.addEventListener("dn-backup-updated", onExternalUpdate);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", sendLeaveBackup);
      window.removeEventListener("dn-backup-updated", onExternalUpdate);
    };
  }, [triggerAutoBackup, loadSnapshots, persistLastSaved, open]);

  // Silent debounced auto-backup check when switching pages (captures edits cleanly)
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    const t = setTimeout(() => {
      void triggerAutoBackup("Tự động sao lưu");
    }, 1500);
    return () => clearTimeout(t);
  }, [pathname, triggerAutoBackup]);

  const handleOpenModal = () => {
    setOpen(true);
    void loadSnapshots();
  };

  const handleCreateManualSnapshot = async () => {
    setCreatingManual(true);
    try {
      const res = await fetch("/api/admin/backup/auto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "MANUAL", label: "Sao lưu thủ công", force: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Tạo mốc sao lưu thất bại");
      if (json.snapshot?.createdAt) persistLastSaved(json.snapshot.createdAt);
      toast.success("Đã tạo mốc sao lưu thành công!");
      await loadSnapshots();
      window.dispatchEvent(new CustomEvent("dn-backup-updated"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi sao lưu");
    } finally {
      setCreatingManual(false);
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
    setOpen(false);
    setTimeout(() => window.location.reload(), 400);
  };

  const handlePickJsonFile = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const obj = JSON.parse(text);
      const res = await fetch("/api/admin/backup/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "DRY_RUN", backup: obj, filename: file.name }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "File sao lưu không hợp lệ");
        return;
      }
      const totals = json.preview?.totals;
      setFileRestorePending({
        filename: file.name,
        backup: obj,
        summary: `Xuất lúc ${formatDateTime(json.exportedAt)} · ${totals?.backup ?? 0} bản ghi (+${totals?.added ?? 0} / -${totals?.removed ?? 0})`,
      });
    } catch {
      toast.error("Không đọc được tệp sao lưu đã chọn.");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleConfirmFileRestore = async () => {
    if (!fileRestorePending) return;
    const res = await fetch("/api/admin/backup/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "EXECUTE",
        backup: fileRestorePending.backup,
        filename: fileRestorePending.filename,
        confirmText: "KHOI PHUC",
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Khôi phục thất bại");
      return;
    }
    toast.success("Đã khôi phục dữ liệu từ tệp sao lưu!");
    setFileRestorePending(null);
    setOpen(false);
    setTimeout(() => window.location.reload(), 400);
  };

  const timeStr = formatShortTime(lastSavedAt);

  return (
    <>
      <button
        type="button"
        onClick={handleOpenModal}
        title="Tự động sao lưu & Khôi phục 7 ngày"
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
      >
        {syncing ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
        ) : (
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
        )}
        <History className="h-3.5 w-3.5 text-slate-500 sm:hidden" />
        <span className="hidden sm:inline">
          {syncing ? "Đang sao lưu..." : timeStr ? `Sao lưu · ${timeStr}` : "Sao lưu & Khôi phục"}
        </span>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" />
              Tự động sao lưu &amp; Khôi phục (7 ngày)
            </DialogTitle>
            <DialogDescription>
              Dữ liệu tự động lưu mỗi khi có thay đổi và giữ dự phòng 7 ngày gần nhất (tối đa 60 mốc).
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <Alert variant="success" className="py-2.5">
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  {lastSavedAt
                    ? `Lần sao lưu gần nhất: ${formatDateTime(lastSavedAt)}`
                    : "Đang theo dõi & tự động sao lưu"}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleCreateManualSnapshot()}
                    disabled={creatingManual}
                    className="h-7 px-2.5 text-xs"
                  >
                    {creatingManual ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                    Tạo mốc ngay
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => {
                      window.location.href = "/api/admin/backup/export";
                      setTimeout(() => void loadSnapshots(), 1200);
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Tải bản sao lưu
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Khôi phục từ tệp
                  </Button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={(e) => void handlePickJsonFile(e.target.files?.[0] ?? null)}
                  />
                </div>
              </AlertDescription>
            </Alert>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-700">
                Các mốc sao lưu gần nhất ({snapshots.length})
              </p>
              <div className="max-h-80 overflow-y-auto rounded-lg border bg-white divide-y">
                {loadingList ? (
                  <div className="flex items-center justify-center py-8 text-xs text-slate-500">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Đang tải các mốc sao lưu...
                  </div>
                ) : snapshots.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    Chưa có mốc sao lưu nào. Bấm &quot;Tạo mốc ngay&quot; để lưu trạng thái hiện tại.
                  </p>
                ) : (
                  snapshots.map((s, idx) => {
                    const meta = snapshotTypeLabel(s.type);
                    return (
                      <div key={s.id} className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-slate-50/70">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span className="mt-0.5 w-5 shrink-0 text-right text-xs tabular-nums text-slate-400">
                            {idx + 1}.
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-semibold text-slate-900">
                                {s.note || meta.label}
                              </span>
                              <Badge variant={meta.variant} className="text-[10px]">
                                {meta.label}
                              </Badge>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                              {formatDateTime(s.createdAt)} · {summarizeSnapshotCounts(s.recordCountsJson)}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {s.hasPayload && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 px-2 text-xs"
                                title="Tải bản sao lưu mốc này"
                                onClick={() => {
                                  window.location.href = `/api/admin/backup/snapshots/${s.id}`;
                                }}
                              >
                                <Download className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 px-2.5 text-xs"
                                onClick={() => setRestoreTarget(s)}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Khôi phục
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        onOpenChange={(v) => !v && setRestoreTarget(null)}
        title="Khôi phục mốc sao lưu?"
        description={
          restoreTarget
            ? `Khôi phục dữ liệu mốc ${formatDateTime(restoreTarget.createdAt)} (${summarizeSnapshotCounts(restoreTarget.recordCountsJson)})? Hệ thống sẽ tự động chụp bản dự phòng trạng thái hiện tại trước khi khôi phục.`
            : ""
        }
        confirmLabel="Xác nhận khôi phục"
        variant="warning"
        onConfirm={handleRestoreSnapshot}
      />

      <ConfirmDialog
        open={Boolean(fileRestorePending)}
        onOpenChange={(v) => !v && setFileRestorePending(null)}
        title={`Khôi phục từ ${fileRestorePending?.filename}?`}
        description={
          fileRestorePending
            ? `${fileRestorePending.summary}. Hệ thống sẽ tự động lưu bản dự phòng trạng thái hiện tại trước khi khôi phục.`
            : ""
        }
        confirmLabel="Xác nhận khôi phục"
        variant="warning"
        onConfirm={handleConfirmFileRestore}
      />
    </>
  );
}
