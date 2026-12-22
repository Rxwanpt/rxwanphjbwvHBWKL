"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus,
  Search,
  Upload,
  Download,
  Pencil,
  Trash2,
  Eye,
  Loader2,
} from "lucide-react";
import type { RbacRole } from "@prisma/client";
import type { SessionUser } from "@/lib/auth";
import { ASSIGNABLE_ROLES, BLOCK_LABELS, ROLE_BADGE_CLASSES, ROLE_LABELS, canManageEmployees, isDirectorOrAdmin } from "@/lib/rbac";
import { cn, formatDate } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { toast } from "sonner";

interface Position {
  code: string;
  title: string;
  block: string;
  defaultRbacRole: RbacRole;
}

interface EmployeeRow {
  id: string;
  employeeCode: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  role: RbacRole;
  positionCode: string | null;
  position: { title: string; block: string } | null;
  block: string | null;
  currentLevel: number | null;
  lastPromotedAt: string | null;
  joinedAt: string | null;
  status: "ACTIVE" | "INACTIVE";
  mustChangePassword: boolean;
  note: string | null;
}

interface ImportResult {
  importedCount: number;
  errorCount: number;
  created: Array<{
    fullName: string;
    phone: string | null;
    email: string | null;
    positionCode: string | null;
  }>;
  errors: Array<{ row: number; fullName: string; reason: string }>;
}

export function EmployeesClient({ actor, positions }: { actor: SessionUser; positions: Position[] }) {
  const router = useRouter();
  const canEdit = canManageEmployees(actor.role);
  const isAdmin = isDirectorOrAdmin(actor.role);

  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [filterPos, setFilterPos] = useState("ALL");
  const [filterStatus, setFilterStatus] = useState("ALL");
  const [filterBlock, setFilterBlock] = useState("ALL");

  // Form modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<EmployeeRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    fullName: "",
    positionCode: "",
    role: "STAFF" as RbacRole,
    currentLevel: "",
    phone: "",
    email: "",
    joinedAt: "",
    lastPromotedAt: "",
    status: "ACTIVE" as "ACTIVE" | "INACTIVE",
    note: "",
  });

  // Soft delete
  const [deleteTarget, setDeleteTarget] = useState<EmployeeRow | null>(null);

  // Import modal
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (filterPos !== "ALL") params.set("positionCode", filterPos);
      if (filterStatus !== "ALL") params.set("status", filterStatus);
      if (filterBlock !== "ALL") params.set("block", filterBlock);
      const res = await fetch(`/api/employees?${params.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể tải danh sách");
      setEmployees(json.employees ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi tải nhân sự");
    } finally {
      setLoading(false);
    }
  }, [q, filterPos, filterStatus, filterBlock]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 200);
    return () => clearTimeout(t);
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      fullName: "",
      positionCode: "",
      role: "STAFF",
      currentLevel: "",
      phone: "",
      email: "",
      joinedAt: "",
      lastPromotedAt: "",
      status: "ACTIVE",
      note: "",
    });
    setFormOpen(true);
  };

  const openEdit = (emp: EmployeeRow) => {
    setEditing(emp);
    setForm({
      fullName: emp.fullName,
      positionCode: emp.positionCode ?? "",
      role: emp.role === "ADMIN" ? "DIRECTOR" : emp.role,
      currentLevel: emp.currentLevel ? String(emp.currentLevel) : "",
      phone: emp.phone ?? "",
      email: emp.email ?? "",
      joinedAt: emp.joinedAt ? emp.joinedAt.slice(0, 10) : "",
      lastPromotedAt: emp.lastPromotedAt ? emp.lastPromotedAt.slice(0, 10) : "",
      status: emp.status,
      note: emp.note ?? "",
    });
    setFormOpen(true);
  };

  const handlePositionChange = (code: string) => {
    const pos = positions.find((p) => p.code === code);
    setForm((prev) => ({
      ...prev,
      positionCode: code === "NONE" ? "" : code,
      role: pos ? (isAdmin ? pos.defaultRbacRole : pos.defaultRbacRole === "DIRECTOR" ? prev.role : pos.defaultRbacRole) : prev.role,
      currentLevel: pos?.code === "KTV" && !prev.currentLevel ? "1" : pos?.code !== "KTV" ? "" : prev.currentLevel,
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        fullName: form.fullName.trim(),
        positionCode: form.positionCode || null,
        role: form.role,
        currentLevel: form.currentLevel ? Number(form.currentLevel) : null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        joinedAt: form.joinedAt || null,
        lastPromotedAt: form.lastPromotedAt || null,
        status: form.status,
        note: form.note.trim() || null,
      };
      const res = await fetch(editing ? `/api/employees/${editing.id}` : "/api/employees", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Lưu thất bại");
      toast.success(editing ? "Đã cập nhật hồ sơ nhân sự." : "Đã thêm nhân sự mới.");
      setFormOpen(false);
      await load();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi lưu nhân sự");
    } finally {
      setSaving(false);
    }
  };

  const handleSoftDelete = async (reason?: string) => {
    if (!deleteTarget) return;
    const res = await fetch(`/api/employees/${deleteTarget.id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error || "Không thể xóa nhân sự");
      return;
    }
    toast.success(`Đã chuyển ${deleteTarget.fullName} vào Thùng rác.`);
    await load();
  };

  const handleImport = async () => {
    if (!importFile) return;
    setImporting(true);
    setImportResult(null);
    try {
      const fd = new FormData();
      fd.append("file", importFile);
      const res = await fetch("/api/employees/import", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Nhập file thất bại");
      setImportResult(json);
      if (json.importedCount > 0) {
        toast.success(`Đã nhập ${json.importedCount} nhân sự.`);
        await load();
      } else {
        toast.warning("Không có dòng nào được import. Kiểm tra danh sách lỗi bên dưới.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi import");
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Single flat toolbar: filters + actions */}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid flex-1 gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
          <div className="relative lg:w-60">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Tìm họ tên, SĐT, email..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="h-9 bg-white pl-8 text-[13px]"
            />
          </div>
          <Select value={filterPos} onValueChange={setFilterPos}>
            <SelectTrigger className="h-9 bg-white text-[13px] lg:w-44">
              <SelectValue placeholder="Chức danh" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Mọi chức danh</SelectItem>
              {positions.map((p) => (
                <SelectItem key={p.code} value={p.code}>
                  {p.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filterBlock} onValueChange={setFilterBlock}>
            <SelectTrigger className="h-9 bg-white text-[13px] lg:w-36">
              <SelectValue placeholder="Khối" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Mọi khối</SelectItem>
              <SelectItem value="QUAN_LY">Quản lý</SelectItem>
              <SelectItem value="VAN_PHONG">Văn phòng</SelectItem>
              <SelectItem value="KY_THUAT">Kỹ thuật</SelectItem>
            </SelectContent>
          </Select>
          <Select value={filterStatus} onValueChange={setFilterStatus}>
            <SelectTrigger className="h-9 bg-white text-[13px] lg:w-36">
              <SelectValue placeholder="Trạng thái" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Mọi trạng thái</SelectItem>
              <SelectItem value="ACTIVE">Đang làm</SelectItem>
              <SelectItem value="INACTIVE">Tạm ngưng</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {canEdit && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                window.location.href = "/api/employees/template";
              }}
            >
              <Download className="h-3.5 w-3.5" />
              File mẫu
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setImportFile(null);
                setImportResult(null);
                setImportOpen(true);
              }}
            >
              <Upload className="h-3.5 w-3.5" />
              Nhập Excel
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" />
              Thêm nhân sự
            </Button>
          </div>
        )}
      </div>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center justify-center py-10 text-xs text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Đang tải...
            </div>
          ) : employees.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">Không có nhân sự phù hợp.</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 text-center">STT</TableHead>
                  <TableHead>Họ và tên ({employees.length})</TableHead>
                  <TableHead>Chức danh</TableHead>
                  <TableHead>Vai trò</TableHead>
                  <TableHead className="hidden md:table-cell">Liên hệ</TableHead>
                  <TableHead className="hidden xl:table-cell">Ngày vào làm</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead className="w-32 text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {employees.map((emp, idx) => (
                  <TableRow key={emp.id}>
                    <TableCell className="text-center text-xs tabular-nums text-slate-500">{idx + 1}</TableCell>
                    <TableCell>
                      <Link href={`/employees/${emp.id}`} className="font-medium text-slate-900 hover:text-primary hover:underline">
                        {emp.fullName}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-slate-800">{emp.position?.title ?? "—"}</span>
                        {emp.currentLevel && <Badge variant="info">Bậc {emp.currentLevel}</Badge>}
                      </div>
                      {emp.block && (
                        <p className="text-xs text-slate-500">{BLOCK_LABELS[emp.block] ?? emp.block}</p>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className={cn("inline-block rounded border px-1.5 py-0.5 text-xs font-medium", ROLE_BADGE_CLASSES[emp.role])}>
                        {ROLE_LABELS[emp.role]}
                      </span>
                    </TableCell>
                    <TableCell className="hidden text-xs text-slate-600 md:table-cell">
                      {emp.phone || emp.email ? (
                        <>
                          {emp.phone && <p>{emp.phone}</p>}
                          {emp.email && <p className="max-w-[180px] truncate">{emp.email}</p>}
                        </>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="hidden text-xs tabular-nums text-slate-600 xl:table-cell">
                      {formatDate(emp.joinedAt)}
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                        <span className={`h-2 w-2 rounded-full ${emp.status === "ACTIVE" ? "bg-emerald-500" : "bg-slate-400"}`} />
                        {emp.status === "ACTIVE" ? "Đang làm" : "Tạm ngưng"}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center">
                        <Button variant="ghost" size="icon" className="h-8 w-8" asChild title="Hồ sơ 360°">
                          <Link href={`/employees/${emp.id}`}>
                            <Eye className="h-3.5 w-3.5 text-slate-500" />
                          </Link>
                        </Button>
                        {canEdit && (
                          <>
                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEdit(emp)} title="Chỉnh sửa">
                              <Pencil className="h-3.5 w-3.5 text-slate-500" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setDeleteTarget(emp)} title="Đưa vào Thùng rác">
                              <Trash2 className="h-3.5 w-3.5 text-rose-700" />
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Create/Edit Modal */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? `Chỉnh sửa: ${editing.fullName}` : "Thêm nhân sự mới"}</DialogTitle>
            <DialogDescription>
              {editing ? "Cập nhật thông tin hồ sơ nhân sự." : "Nhập thông tin nhân sự để theo dõi tay nghề, KPI và thưởng."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Họ và tên *</Label>
                <Input
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  placeholder="Nguyễn Văn A"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Chức danh</Label>
                <Select value={form.positionCode || "NONE"} onValueChange={handlePositionChange}>
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn chức danh" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">— Không gán chức danh —</SelectItem>
                    {positions.map((p) => (
                      <SelectItem key={p.code} value={p.code}>
                        {p.title} ({p.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Vai trò phân quyền</Label>
                <Select
                  value={form.role}
                  disabled={!isAdmin && Boolean(editing)}
                  onValueChange={(v) => setForm({ ...form, role: v as RbacRole })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ASSIGNABLE_ROLES.map((r) => (
                      <SelectItem key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Bậc tay nghề (KTV 1–5)</Label>
                <Select
                  value={form.currentLevel || "NONE"}
                  onValueChange={(v) => setForm({ ...form, currentLevel: v === "NONE" ? "" : v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Không áp dụng" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">— Không áp dụng —</SelectItem>
                    {[1, 2, 3, 4, 5].map((lv) => (
                      <SelectItem key={lv} value={String(lv)}>
                        Bậc {lv}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Trạng thái</Label>
                <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v as "ACTIVE" | "INACTIVE" })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ACTIVE">Đang hoạt động</SelectItem>
                    <SelectItem value="INACTIVE">Tạm ngưng</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Số điện thoại</Label>
                <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="09..." />
              </div>
              <div className="space-y-1.5">
                <Label>Email (tùy chọn)</Label>
                <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Ngày vào làm</Label>
                <Input type="date" value={form.joinedAt} onChange={(e) => setForm({ ...form, joinedAt: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Ngày nâng bậc gần nhất</Label>
                <Input type="date" value={form.lastPromotedAt} onChange={(e) => setForm({ ...form, lastPromotedAt: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Ghi chú</Label>
              <Textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} rows={2} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>
                Hủy
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {editing ? "Lưu thay đổi" : "Tạo nhân sự"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Import Modal */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Nhập nhân sự từ Excel / CSV</DialogTitle>
            <DialogDescription>
              Dùng{" "}
              <button
                type="button"
                onClick={() => {
                  window.location.href = "/api/employees/template";
                }}
                className="font-medium text-primary underline"
              >
                file Excel mẫu
              </button>{" "}
              để khớp cột. Dòng trùng hoặc lỗi sẽ được bỏ qua.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-3 transition-colors hover:border-slate-300 hover:bg-slate-50">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-slate-600 ring-1 ring-slate-200/80">
                <Upload className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-slate-800">
                  {importFile ? importFile.name : "Bấm để chọn tệp Excel hoặc CSV từ máy"}
                </p>
                <p className="text-[11px] text-slate-500">Hỗ trợ định dạng .xlsx, .csv</p>
              </div>
              <input
                type="file"
                accept=".xlsx,.csv"
                className="hidden"
                onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
                disabled={importing}
              />
            </label>
            {importResult && (
              <div className="space-y-3">
                <Alert variant={importResult.errorCount === 0 ? "success" : "warning"}>
                  <AlertDescription>
                    Thành công: <strong>{importResult.importedCount}</strong> • Bỏ qua/lỗi:{" "}
                    <strong>{importResult.errorCount}</strong>
                  </AlertDescription>
                </Alert>
                {importResult.created.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-slate-700">Danh sách đã nhập ({importResult.created.length}):</p>
                    <div className="max-h-40 overflow-y-auto rounded border text-xs">
                      <table className="w-full">
                        <thead className="bg-slate-50">
                          <tr>
                            <th className="w-10 p-1.5 text-center">STT</th>
                            <th className="p-1.5 text-left">Họ tên</th>
                            <th className="p-1.5 text-left">Chức danh</th>
                            <th className="p-1.5 text-left">SĐT / Email</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {importResult.created.map((c, i) => (
                            <tr key={`${c.fullName}-${i}`}>
                              <td className="p-1.5 text-center tabular-nums text-slate-500">{i + 1}</td>
                              <td className="p-1.5 font-medium">{c.fullName}</td>
                              <td className="p-1.5 text-slate-600">{c.positionCode || "—"}</td>
                              <td className="p-1.5 text-slate-600">{c.phone || c.email || "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
                {importResult.errors.length > 0 && (
                  <div className="max-h-40 overflow-y-auto rounded border border-red-200 bg-red-50/50 p-2 text-xs text-red-800">
                    {importResult.errors.map((err, i) => (
                      <p key={i}>
                        {i + 1}. Dòng {err.row} ({err.fullName}): {err.reason}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportOpen(false)} disabled={importing}>
              Đóng
            </Button>
            <Button onClick={handleImport} disabled={!importFile || importing}>
              {importing && <Loader2 className="h-4 w-4 animate-spin" />}
              Bắt đầu nhập
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title={`Chuyển ${deleteTarget?.fullName} vào Thùng rác?`}
        description="Nhân sự sẽ bị ẩn khỏi danh sách, giữ nguyên lịch sử và có thể khôi phục sau."
        confirmLabel="Chuyển vào Thùng rác"
        variant="destructive"
        onConfirm={handleSoftDelete}
      />
    </div>
  );
}
