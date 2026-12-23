"use client";

import { CheckCircle2, CloudOff, Loader2, AlertCircle, Clock } from "lucide-react";
import type { SaveStatus } from "@/hooks/use-autosave";
import { formatTime } from "@/lib/utils";

interface SaveStatusBadgeProps {
  status: SaveStatus;
  lastSavedAt: Date | null;
  errorMessage?: string | null;
  onRetry?: () => void;
}

export function SaveStatusBadge({ status, lastSavedAt, errorMessage, onRetry }: SaveStatusBadgeProps) {
  if (status === "idle") return null;

  if (status === "dirty") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600">
        <Clock className="h-3.5 w-3.5" />
        Chờ lưu nháp...
      </span>
    );
  }
  if (status === "saving") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Đang lưu...
      </span>
    );
  }
  if (status === "saved") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Đã lưu lúc {formatTime(lastSavedAt)}
      </span>
    );
  }
  if (status === "offline") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
        <CloudOff className="h-3.5 w-3.5" />
        Mất kết nối – chờ đồng bộ
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onRetry}
      title={errorMessage ?? "Lỗi lưu nháp"}
      className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
    >
      <AlertCircle className="h-3.5 w-3.5" />
      Lỗi lưu — bấm thử lại
    </button>
  );
}
