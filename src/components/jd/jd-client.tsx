"use client";

import { useCallback, useEffect, useState } from "react";
import {
  FileText,
  CheckCircle2,
  Pencil,
  Plus,
  Printer,
  History,
  AlertTriangle,
  Users,
  Loader2,
  ArrowRight,
  BookOpen,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import type { ProcessStepsJson } from "@/lib/config-types";
import { canEditJd } from "@/lib/rbac";
import { formatDateTime } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PrintHeader, PrintSignatureBlock, type CompanyInfo } from "@/components/shared/print-header";
import { toast } from "sonner";

interface JdItem {
  id: string;
  code: string;
  title: string;
  version: number;
  duties: string[];
  processSteps: ProcessStepsJson | null;
  note: string | null;
  updatedAt: string;
  updatedBy: { fullName: string; employeeCode: string } | null;
  myAcknowledgedAt: string | null;
  ackCount: number;
  acks?: Array<{
    version: number;
    acknowledgedAt: string;
    user: { employeeCode: string; fullName: string; positionCode: string | null };
  }>;
  versions: Array<{
    id: string;
    version: number;
    changeReason: string | null;
    createdAt: string;
    changedBy: { fullName: string } | null;
  }>;
}

interface SimpleJdEmployee {
  id: string;
  fullName: string;
  positionCode: string | null;
  position: { title: string } | null;
}

export function JdClient({
  user,
  company,
  initialCode,
  initialTab = "jd",
  guideSlot,
  employees = [],
}: {
  user: SessionUser;
  company: CompanyInfo;
  initialCode?: string;
  initialTab?: string;
  guideSlot?: React.ReactNode;
  employees?: SimpleJdEmployee[];
}) {
  const canEdit = canEditJd(user.role);
  const [tab, setTab] = useState(initialTab === "guide" ? "guide" : "jd");
  useEffect(() => {
    setTab(initialTab === "guide" ? "guide" : "jd");
  }, [initialTab]);
  const [jds, setJds] = useState<JdItem[]>([]);
  const [selectedCode, setSelectedCode] = useState<string>(initialCode || user.positionCode || "");
  const [loading, setLoading] = useState(true);
  const [acking, setAcking] = useState(false);
  const [ackUserId, setAckUserId] = useState<string>(employees[0]?.id ?? "");

  const [editOpen, setEditOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    code: "",
    title: "",
    dutiesText: "",
    note: "",
    changeReason: "",
  });

  const [historyOpen, setHistoryOpen] = useState(false);
  const [acksOpen, setAcksOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/jd", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Lỗi tải JD");
      const list: JdItem[] = json.jobDescriptions ?? [];
      setJds(list);
      setSelectedCode((prev) => {
        if (prev && list.some((x) => x.code === prev)) return prev;
        if (user.positionCode && list.some((x) => x.code === user.positionCode)) return user.positionCode;
        return list[0]?.code ?? "";
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể tải JD");
    } finally {
      setLoading(false);
    }
  }, [user.positionCode]);

  useEffect(() => {
    void load();
  }, [load]);

  const current = jds.find((x) => x.code === selectedCode) ?? null;

  const handleAck = async () => {
    if (!current || !ackUserId) return;
    setAcking(true);
    try {
      const res = await fetch(`/api/jd/${current.id}/ack`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: ackUserId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể xác nhận");
      toast.success(`Đã ghi nhận ${json.userName ?? "nhân sự"} xác nhận đọc & nắm rõ JD!`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi xác nhận");
    } finally {
      setAcking(false);
    }
  };

  const openCreate = () => {
    setIsCreating(true);
    setForm({ code: "", title: "", dutiesText: "", note: "", changeReason: "" });
    setEditOpen(true);
  };

  const openEdit = () => {
    if (!current) return;
    setIsCreating(false);
    setForm({
      code: current.code,
      title: current.title,
      dutiesText: current.duties.join("\n"),
      note: current.note ?? "",
      changeReason: "",
    });
    setEditOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const duties = form.dutiesText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (duties.length === 0) {
      toast.error("Cần ít nhất 1 đầu việc (mỗi dòng 1 ý).");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(isCreating ? "/api/jd" : `/api/jd/${current!.id}`, {
        method: isCreating ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(isCreating ? { code: form.code.trim().toUpperCase() } : { changeReason: form.changeReason.trim() }),
          title: form.title.trim(),
          duties,
          ...(!isCreating && current?.processSteps ? { processSteps: current.processSteps } : {}),
          note: form.note.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Lưu thất bại");
      toast.success(isCreating ? "Đã tạo JD mới." : `Đã phát hành phiên bản v${(current?.version ?? 1) + 1}.`);
      setEditOpen(false);
      if (isCreating) setSelectedCode(form.code.trim().toUpperCase());
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi lưu JD");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[260px] items-center justify-center text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
        Đang tải mô tả công việc...
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <Tabs value={tab} onValueChange={setTab}>
        <div className="no-print flex flex-wrap items-center justify-between gap-2">
          {guideSlot ? (
            <TabsList>
              <TabsTrigger value="jd">
                <FileText className="h-3.5 w-3.5" />
                Mô tả công việc ({jds.length})
              </TabsTrigger>
              <TabsTrigger value="guide">
                <BookOpen className="h-3.5 w-3.5" />
                Hướng dẫn
              </TabsTrigger>
            </TabsList>
          ) : (
            <p className="text-xs font-medium text-slate-500">{jds.length} chức danh chuẩn</p>
          )}

          {tab === "jd" && (
            <div className="flex flex-wrap gap-2">
              {current && (
                <Button variant="outline" size="sm" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" />
                  In PDF
                </Button>
              )}
              {canEdit && (
                <Button size="sm" onClick={openCreate}>
                  <Plus className="h-3.5 w-3.5" />
                  Thêm JD
                </Button>
              )}
            </div>
          )}
        </div>

        <TabsContent value="jd">
          <div className="grid gap-4 lg:grid-cols-12">
            {/* JD Selector List */}
            <Card className="no-print lg:sticky lg:top-16 lg:col-span-3 lg:self-start">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Danh mục chức danh</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 p-2">
            {jds.map((jd, idx) => {
              const active = jd.code === selectedCode;
              const isMine = jd.code === user.positionCode;
              return (
                <button
                  key={jd.id}
                  type="button"
                  onClick={() => setSelectedCode(jd.code)}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-3 py-2.5 text-left text-sm transition-colors ${
                    active ? "bg-primary text-white shadow-sm" : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      <span className={`mr-1.5 text-xs tabular-nums ${active ? "text-slate-200" : "text-slate-400"}`}>
                        {idx + 1}.
                      </span>
                      {jd.title}
                    </p>
                    <p className={`text-xs ${active ? "text-slate-200" : "text-slate-500"}`}>
                      {jd.code} • v{jd.version}
                      {isMine ? " • Của bạn" : ""}
                    </p>
                  </div>
                  {jd.myAcknowledgedAt && (
                    <CheckCircle2 className={`h-4 w-4 shrink-0 ${active ? "text-emerald-300" : "text-emerald-600"}`} />
                  )}
                </button>
              );
            })}
          </CardContent>
        </Card>

        {/* JD Content */}
        <div className="lg:col-span-9">
          {!current ? (
            <Card>
              <CardContent className="py-12 text-center text-sm text-slate-500">Chọn một chức danh để xem JD.</CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader className="no-print border-b bg-slate-50/70">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-lg">{current.title}</CardTitle>
                      <Badge variant="outline" className="font-mono">
                        {current.code}
                      </Badge>
                      <Badge variant="info">Phiên bản v{current.version}</Badge>
                    </div>
                    <CardDescription className="mt-1">
                      Cập nhật: {formatDateTime(current.updatedAt)}
                      {current.updatedBy ? ` bởi ${current.updatedBy.fullName}` : ""}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" onClick={() => setHistoryOpen(true)}>
                      <History className="h-3.5 w-3.5" />
                      Lịch sử ({current.versions.length})
                    </Button>
                    {current.acks !== undefined && (
                      <Button variant="outline" size="sm" onClick={() => setAcksOpen(true)}>
                        <Users className="h-3.5 w-3.5" />
                        Đã xác nhận ({current.ackCount})
                      </Button>
                    )}
                    {canEdit && (
                      <Button size="sm" onClick={openEdit}>
                        <Pencil className="h-3.5 w-3.5" />
                        Sửa / Tạo bản mới
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-6 p-6">
                <PrintHeader
                  company={company}
                  title={`BẢN MÔ TẢ CÔNG VIỆC — ${current.title}`}
                  subtitle={`Mã chức danh: ${current.code} | Phiên bản: v${current.version}`}
                />

                {current.note && (
                  <Alert variant="warning">
                    <AlertDescription className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <span>{current.note}</span>
                    </AlertDescription>
                  </Alert>
                )}

                {/* Visual 6-step Hyundai process stepper for CVDV */}
                {current.processSteps && current.processSteps.steps.length > 0 && (
                  <div className="space-y-3 rounded-xl border border-indigo-200/70 bg-[#F4F5FB] p-4">
                    <h3 className="text-sm font-bold uppercase tracking-wide text-primary">
                      {current.processSteps.title}
                    </h3>
                    <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                      {current.processSteps.steps.map((st, idx) => (
                        <div key={st.step} className="relative rounded-lg border bg-white p-3.5 shadow-sm">
                          <div className="mb-2 flex items-center justify-between">
                            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">
                              {st.step}
                            </span>
                            {idx < current.processSteps!.steps.length - 1 && (idx + 1) % 3 !== 0 && (
                              <ArrowRight className="hidden h-4 w-4 text-slate-300 lg:block" />
                            )}
                          </div>
                          <p className="text-sm font-semibold text-slate-900">{st.title}</p>
                          <p className="mt-1 text-xs leading-relaxed text-slate-600">{st.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Duties list */}
                <div className="space-y-2.5">
                  <h3 className="text-sm font-bold uppercase tracking-wide text-slate-800">
                    Nhiệm vụ &amp; Trách nhiệm chính
                  </h3>
                  <ol className="space-y-2">
                    {current.duties.map((duty, i) => (
                      <li key={i} className="flex items-start gap-3 rounded-md border border-slate-100 bg-slate-50/50 p-3 text-sm leading-relaxed text-slate-800">
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-200 text-xs font-bold text-slate-700">
                          {i + 1}
                        </span>
                        <span>{duty}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                {/* Ack Bar */}
                <div className="no-print flex flex-col gap-3 rounded-lg border bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                  {employees.length === 0 ? (
                    <p className="text-sm text-slate-600">
                      Thêm nhân sự để ghi nhận xác nhận đã đọc phiên bản <strong>v{current.version}</strong>.
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-1 flex-wrap items-center gap-2">
                        <span className="text-sm text-slate-700">Ghi nhận đã đọc v{current.version}:</span>
                        <Select value={ackUserId} onValueChange={setAckUserId}>
                          <SelectTrigger className="h-9 w-64 bg-white text-xs">
                            <SelectValue placeholder="Chọn nhân sự..." />
                          </SelectTrigger>
                          <SelectContent>
                            {employees.map((emp, idx) => (
                              <SelectItem key={emp.id} value={emp.id}>
                                {idx + 1}. {emp.fullName}
                                {emp.position?.title ? ` — ${emp.position.title}` : ""}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <Button onClick={handleAck} disabled={acking || !ackUserId} variant="success" className="shrink-0">
                        {acking ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                        Xác nhận đã đọc
                      </Button>
                    </>
                  )}
                </div>

                <PrintSignatureBlock
                  roles={[
                    { title: "Nhân sự tiếp nhận" },
                    { title: "Trưởng phòng Dịch vụ" },
                    { title: "Phòng TCHC / Ban Giám đốc" },
                  ]}
                />
              </CardContent>
            </Card>
          )}
        </div>
      </div>
        </TabsContent>

        {guideSlot && <TabsContent value="guide">{guideSlot}</TabsContent>}
      </Tabs>

      {/* Create/Edit Modal */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{isCreating ? "Thêm mô tả công việc" : `Cập nhật ${current?.code} (tạo v${(current?.version ?? 1) + 1})`}</DialogTitle>
            {!isCreating && <DialogDescription>Lưu sẽ tạo phiên bản mới và giữ nguyên lịch sử cũ.</DialogDescription>}
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Mã chức danh *</Label>
                <Input
                  required
                  disabled={!isCreating}
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                  placeholder="VD: KTQ"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Tên chức danh *</Label>
                <Input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Danh sách nhiệm vụ (mỗi dòng 1 đầu việc) *</Label>
              <Textarea
                required
                rows={10}
                value={form.dutiesText}
                onChange={(e) => setForm({ ...form, dutiesText: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Ghi chú (tùy chọn)</Label>
              <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </div>
            {!isCreating && (
              <div className="space-y-1.5">
                <Label>Lý do cập nhật phiên bản mới *</Label>
                <Input
                  required
                  value={form.changeReason}
                  onChange={(e) => setForm({ ...form, changeReason: e.target.value })}
                  placeholder="VD: Bổ sung nội dung thứ 3 mục gọi sau sửa chữa"
                />
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditOpen(false)} disabled={saving}>
                Hủy
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {isCreating ? "Tạo JD" : "Lưu & Phát hành bản mới"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Version History */}
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Lịch sử phiên bản — {current?.title}</DialogTitle>
          </DialogHeader>
          <div className="divide-y text-sm">
            {current?.versions.map((v) => (
              <div key={v.id} className="py-2.5">
                <div className="flex items-center justify-between">
                  <Badge variant="outline">v{v.version}</Badge>
                  <span className="text-xs text-slate-500">{formatDateTime(v.createdAt)}</span>
                </div>
                <p className="mt-1 text-slate-800">{v.changeReason ?? "Cập nhật"}</p>
                {v.changedBy && <p className="text-xs text-slate-500">Bởi: {v.changedBy.fullName}</p>}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Ack List */}
      <Dialog open={acksOpen} onOpenChange={setAcksOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Danh sách đã xác nhận (v{current?.version})</DialogTitle>
          </DialogHeader>
          {!current?.acks || current.acks.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">Chưa có nhân sự nào xác nhận phiên bản này.</p>
          ) : (
            <div className="divide-y text-sm">
              {current.acks.map((a, i) => (
                <div key={i} className="flex items-center justify-between py-2">
                  <div className="flex items-center gap-2">
                    <span className="w-5 text-center text-xs tabular-nums text-slate-400">{i + 1}.</span>
                    <div>
                      <p className="font-medium text-slate-900">{a.user.fullName}</p>
                      {a.user.positionCode && <p className="text-xs text-slate-500">{a.user.positionCode}</p>}
                    </div>
                  </div>
                  <span className="text-xs tabular-nums text-emerald-700">{formatDateTime(a.acknowledgedAt)}</span>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
