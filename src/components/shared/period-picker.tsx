"use client";

import { Lock } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

interface PeriodPickerProps {
  year: number;
  month: number;
  onChange: (year: number, month: number) => void;
  locked?: boolean;
  showLockBadge?: boolean;
  compact?: boolean;
}

export function PeriodPicker({
  year,
  month,
  onChange,
  locked,
  showLockBadge = true,
  compact = false,
}: PeriodPickerProps) {
  const currentYear = new Date().getFullYear();
  const years: number[] = [];
  for (let y = currentYear - 3; y <= currentYear + 1; y++) years.push(y);

  return (
    <div className={compact ? "flex items-center gap-1" : "flex flex-wrap items-center gap-2"}>
      <Select value={String(month)} onValueChange={(v) => onChange(year, Number(v))}>
        <SelectTrigger
          className={compact ? "h-8 w-[68px] bg-white px-2 text-xs font-medium sm:w-[96px] sm:px-2.5" : "w-[116px] bg-white"}
          aria-label="Chọn tháng"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
            <SelectItem key={m} value={String(m)}>
              {compact ? `Thg ${String(m).padStart(2, "0")}` : `Tháng ${String(m).padStart(2, "0")}`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={String(year)} onValueChange={(v) => onChange(Number(v), month)}>
        <SelectTrigger
          className={compact ? "h-8 w-[70px] bg-white px-2 text-xs font-medium" : "w-[96px] bg-white"}
          aria-label="Chọn năm"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {years.map((y) => (
            <SelectItem key={y} value={String(y)}>
              {y}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {showLockBadge && locked !== undefined && (
        locked ? (
          <Badge variant="destructive" className={compact ? "gap-1 px-2 py-0.5 text-xs" : "gap-1 py-1"} title="Kỳ đã khóa">
            <Lock className="h-3 w-3 shrink-0" />
            <span className={compact ? "hidden md:inline" : undefined}>Đã khóa</span>
          </Badge>
        ) : (
          <span
            className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 md:inline-flex"
            title="Kỳ đang mở"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Đang mở
          </span>
        )
      )}
    </div>
  );
}
