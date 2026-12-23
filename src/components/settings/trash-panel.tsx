"use client";

import { useCallback, useEffect, useState } from "react";
import { RotateCcw, Archive, Loader2, Trash2 } from "lucide-react";
import { formatDateTime } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";

interface TrashItem {
  entityType: string;
  id: string;
  label: string;
  detail: string;
  deletedAt: string;
}

const ENTITY_LABELS: Record<string, string> = {
  User: "Nhân sự",
  ExamQuestion: "Câu hỏi",
  ExamSession: "Đợt thi",
  ExamAttempt: "Bài thi",
  PracticalAssessmentRound: "Phiếu nâng bậc",
  KpiSheet: "Phiếu KPI",
  LaborEvaluation: "Bình xét lao động",
  BonusSheet: "Bảng thưởng",
  YearEndFundLedger: "Quỹ cuối năm",
  JobDescription: "Mô tả công việc",
};

export function TrashPanel() {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/trash", { cache: "no-store" });
      if (res.ok) {
        const j = await res.json();
        setItems(j.items ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (item: TrashItem, mode: "RESTORE" | "ARCHIVE") => {
    const res = await fetch("/api/admin/trash/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entityType: item.entityType, id: item.id, mode }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Thao tác thất bại");
      return;
    }
    toast.success(mode === "RESTORE" ? `Đã khôi phục: ${item.label}` : `Đã lưu trữ ẩn: ${item.label}`);
    await load();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Trash2 className="h-5 w-5 text-slate-600" />
          Thùng rác — Xóa mềm ({items.length})
        </CardTitle>
        <CardDescription>Các mục đã xóa được giữ tại đây để khôi phục hoặc lưu trữ ẩn.</CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {loading ? (
          <div className="flex justify-center py-8 text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Đang tải...
          </div>
        ) : items.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">Thùng rác hiện đang trống.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12 text-center">STT</TableHead>
                <TableHead>Loại</TableHead>
                <TableHead>Tên / Nội dung</TableHead>
                <TableHead>Chi tiết</TableHead>
                <TableHead>Xóa lúc</TableHead>
                <TableHead className="text-right">Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item, idx) => (
                <TableRow key={`${item.entityType}-${item.id}`}>
                  <TableCell className="text-center text-xs tabular-nums text-slate-500">{idx + 1}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-xs">
                      {ENTITY_LABELS[item.entityType] ?? item.entityType}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm font-semibold">{item.label}</TableCell>
                  <TableCell className="text-xs text-slate-600">{item.detail}</TableCell>
                  <TableCell className="text-xs tabular-nums text-slate-500">{formatDateTime(item.deletedAt)}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex gap-1.5">
                      <Button size="sm" variant="success" onClick={() => void act(item, "RESTORE")}>
                        <RotateCcw className="h-3.5 w-3.5" /> Khôi phục
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => void act(item, "ARCHIVE")} title="Lưu trữ ẩn, không xóa cứng">
                        <Archive className="h-3.5 w-3.5" /> Lưu trữ
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
