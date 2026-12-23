"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Search, Eye } from "lucide-react";
import { formatDateTime } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  beforeJson: unknown;
  afterJson: unknown;
  reason: string | null;
  ipAddress: string | null;
  createdAt: string;
  actor: { employeeCode: string; fullName: string } | null;
}

const AUDIT_ENTITY_LABELS: Record<string, string> = {
  User: "Nhân sự",
  Session: "Phiên đăng nhập",
  ExamQuestion: "Câu hỏi thi",
  ExamSession: "Đợt thi",
  ExamAttempt: "Bài thi",
  PracticalAssessmentRound: "Phiếu nâng bậc",
  KpiSheet: "Phiếu KPI",
  KpiTemplate: "Bộ KPI mẫu",
  LaborEvaluation: "Bình xét lao động",
  BonusSheet: "Bảng thưởng",
  BonusAllocationLine: "Dòng thưởng",
  YearEndFundLedger: "Sổ Quỹ cuối năm",
  JobDescription: "Mô tả công việc",
  EvaluationPeriod: "Kỳ đánh giá",
  CompanySetting: "Cài đặt hệ thống",
  DataWarning: "Cảnh báo dữ liệu",
  System: "Hệ thống",
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  LOGIN: "Đăng nhập",
  LOGIN_FAILED: "Đăng nhập thất bại",
  LOGOUT: "Đăng xuất",
  CHANGE_PASSWORD: "Đổi mật khẩu",
  RESET_PASSWORD: "Đặt lại mật khẩu",
  CREATE: "Tạo mới",
  UPDATE: "Cập nhật",
  SELF_UPDATE_PROFILE: "Tự cập nhật hồ sơ",
  SOFT_DELETE: "Xóa mềm",
  RESTORE: "Khôi phục",
  ARCHIVE: "Lưu trữ ẩn",
  IMPORT: "Nhập file hàng loạt",
  APPROVE: "Phê duyệt",
  REJECT: "Trả lại / Từ chối",
  PUBLISH: "Công bố",
  SELF_SUBMIT: "Gửi tự chấm",
  LOCK: "Khóa",
  UNLOCK: "Mở khóa",
  LOCK_PERIOD: "Chốt khóa kỳ",
  UNLOCK_PERIOD: "Mở khóa kỳ",
  START_EXAM: "Bắt đầu làm bài",
  SUBMIT_EXAM: "Nộp bài thi",
  EXAM_AUTO_SUBMIT: "Tự động nộp (hết giờ)",
  UPDATE_SKILLS: "Cập nhật kỹ năng",
  SUBMIT_PRACTICAL_EVAL: "Chấm thực hành",
  PROMOTE: "Phê duyệt nâng bậc",
  BULK_CREATE_KPI: "Tạo KPI hàng loạt",
  COPY_KPI_PLAN: "Sao chép kế hoạch KPI",
  BULK_CREATE_LABOR_EVAL: "Tạo bình xét hàng loạt",
  RECALCULATE_BONUS: "Tính lại thưởng",
  FINALIZE_BONUS: "Chốt bảng thưởng",
  REOPEN_BONUS: "Mở lại bảng thưởng",
  BONUS_ADJUSTMENT: "Điều chỉnh thưởng tay",
  JD_ACK: "Xác nhận đọc JD",
  RESOLVE_WARNING: "Đánh dấu xử lý cảnh báo",
  RESOLVE_ALL_DATA_WARNINGS: "Hoàn thiện dữ liệu rà soát",
  REOPEN_WARNING: "Mở lại cảnh báo",
  BACKUP_EXPORT: "Xuất sao lưu",
  BACKUP_SNAPSHOT: "Tạo mốc sao lưu",
  BACKUP_RESTORE: "Khôi phục sao lưu",
};

export function AuditLogPanel() {
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [q, setQ] = useState("");
  const [entityType, setEntityType] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<AuditRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (q.trim()) params.set("q", q.trim());
      if (entityType !== "ALL") params.set("entityType", entityType);
      const res = await fetch(`/api/admin/audit-logs?${params.toString()}`, { cache: "no-store" });
      if (res.ok) {
        const j = await res.json();
        setLogs(j.logs ?? []);
        setTotal(j.total ?? 0);
        setTotalPages(j.totalPages ?? 1);
      }
    } finally {
      setLoading(false);
    }
  }, [page, q, entityType]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 200);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Nhật ký thao tác ({total} bản ghi)</CardTitle>
        <CardDescription>Chỉ ghi thêm, không cho phép sửa hoặc xóa.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Tìm tên, ID đối tượng, lý do..."
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              className="pl-9"
            />
          </div>
          <Select
            value={entityType}
            onValueChange={(v) => {
              setEntityType(v);
              setPage(1);
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Tất cả đối tượng</SelectItem>
              {[
                "User",
                "Session",
                "ExamQuestion",
                "ExamSession",
                "ExamAttempt",
                "PracticalAssessmentRound",
                "KpiSheet",
                "KpiTemplate",
                "LaborEvaluation",
                "BonusSheet",
                "BonusAllocationLine",
                "YearEndFundLedger",
                "JobDescription",
                "EvaluationPeriod",
                "CompanySetting",
                "DataWarning",
                "System",
              ].map((t) => (
                <SelectItem key={t} value={t}>
                  {AUDIT_ENTITY_LABELS[t] ?? t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {loading ? (
          <div className="flex justify-center py-8 text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Đang tải...
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12 text-center">STT</TableHead>
                <TableHead>Thời gian</TableHead>
                <TableHead>Người thực hiện</TableHead>
                <TableHead>Hành động</TableHead>
                <TableHead>Đối tượng</TableHead>
                <TableHead>Lý do</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {logs.map((l, idx) => (
                <TableRow key={l.id}>
                  <TableCell className="text-center text-xs tabular-nums text-slate-500">
                    {(page - 1) * 40 + idx + 1}
                  </TableCell>
                  <TableCell className="text-xs tabular-nums text-slate-600">{formatDateTime(l.createdAt)}</TableCell>
                  <TableCell className="text-xs">
                    {l.actor ? l.actor.fullName : "Hệ thống"}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        l.action.includes("DELETE") || l.action.includes("LOCK_PERIOD") || l.action.includes("FAILED")
                          ? "destructive"
                          : l.action.includes("UNLOCK") || l.action.includes("REJECT") || l.action.includes("RESET")
                          ? "warning"
                          : l.action.includes("APPROVE") || l.action.includes("RESTORE") || l.action.includes("PUBLISH")
                          ? "success"
                          : "secondary"
                      }
                      className="text-xs"
                      title={l.action}
                    >
                      {AUDIT_ACTION_LABELS[l.action] ?? l.action}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs" title={l.entityType}>
                    {AUDIT_ENTITY_LABELS[l.entityType] ?? l.entityType}{" "}
                    <span className="font-mono text-slate-500">#{l.entityId.slice(0, 12)}</span>
                  </TableCell>
                  <TableCell className="max-w-[220px] truncate text-xs text-slate-600">{l.reason ?? "—"}</TableCell>
                  <TableCell>
                    <Button variant="ghost" size="icon" onClick={() => setSelected(l)}>
                      <Eye className="h-3.5 w-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
          <span>
            Trang {page} / {Math.max(1, totalPages)}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Trước
            </Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
              Sau
            </Button>
          </div>
        </div>

        <Dialog open={Boolean(selected)} onOpenChange={(v) => !v && setSelected(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>
                Chi tiết nhật ký — {selected ? AUDIT_ACTION_LABELS[selected.action] ?? selected.action : ""} (
                {selected ? AUDIT_ENTITY_LABELS[selected.entityType] ?? selected.entityType : ""})
              </DialogTitle>
            </DialogHeader>
            {selected && (
              <div className="space-y-3 text-xs">
                <p>
                  <strong>Thời gian:</strong> {formatDateTime(selected.createdAt)} | <strong>IP:</strong>{" "}
                  {selected.ipAddress ?? "—"}
                </p>
                {selected.reason && (
                  <p>
                    <strong>Lý do:</strong> {selected.reason}
                  </p>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="mb-1 font-semibold text-slate-700">Trước khi sửa</p>
                    <pre className="max-h-60 overflow-auto rounded border bg-slate-50 p-2 text-xs">
                      {JSON.stringify(selected.beforeJson ?? null, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <p className="mb-1 font-semibold text-slate-700">Sau khi sửa</p>
                    <pre className="max-h-60 overflow-auto rounded border bg-slate-50 p-2 text-xs">
                      {JSON.stringify(selected.afterJson ?? null, null, 2)}
                    </pre>
                  </div>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
