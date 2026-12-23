"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Phone,
  Mail,
  Calendar,
  Award,
  Loader2,
  ClipboardCheck,
  TrendingUp,
  Scale,
  FileText,
  CheckCircle2,
  Pencil,
} from "lucide-react";
import {
  ResponsiveContainer,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import type { RbacRole } from "@prisma/client";
import { ASSIGNABLE_ROLES, BLOCK_LABELS, ROLE_BADGE_CLASSES, ROLE_LABELS, getEmployeeEditScope, isDirectorOrAdmin } from "@/lib/rbac";
import { cn, formatDate, formatDateTime } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";

interface Profile360 {
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    phone: string | null;
    email: string | null;
    role: RbacRole;
    positionCode: string | null;
    position: { code: string; title: string; block: string } | null;
    block: string | null;
    currentLevel: number | null;
    lastPromotedAt: string | null;
    joinedAt: string | null;
    status: "ACTIVE" | "INACTIVE";
    note: string | null;
  };
  kpiTrend: Array<{
    id: string;
    periodYear: number;
    periodMonth: number;
    totalScore: number | null;
    ratingCode: string | null;
    ratingLabel: string | null;
  }>;
  examAttempts: Array<{
    id: string;
    attemptNumber: number;
    score: number | null;
    correctCount: number | null;
    totalQuestions: number;
    passed: boolean | null;
    submittedAt: string | null;
    configSnapshotJson: { title?: string; level?: number; passScore?: number };
  }>;
  laborEvaluations: Array<{
    id: string;
    periodYear: number;
    periodMonth: number;
    status: string;
    selfFinalScore: number;
    managerFinalScore: number | null;
    managerRatingLabel: string | null;
    selfRatingLabel: string | null;
  }>;
  promotions: Array<{
    id: string;
    fromLevel: number | null;
    toLevel: number;
    effectiveDate: string;
    note: string | null;
    approvedBy: { fullName: string; employeeCode: string };
  }>;
  latestPractical: {
    id: string;
    title: string;
    avgPracticalScore: number;
    groupScoresJson: Array<{ groupCode: string; groupName: string; avgScore: number; maxScore: number; pct: number }>;
    updatedAt: string;
  } | null;
  skillsByLevel: Array<{ level: number; total: number; achieved: number; inProgress: number; pct: number }>;
  jd: {
    id: string;
    code: string;
    title: string;
    version: number;
    dutiesJson: string[];
    acknowledgedAt: string | null;
  } | null;
}

interface PositionOption {
  code: string;
  title: string;
  block: string;
}

export function Employee360Client({
  employeeId,
  canBackToList,
  currentUser,
}: {
  employeeId: string;
  canBackToList: boolean;
  currentUser: { id: string; role: RbacRole };
}) {
  const router = useRouter();
  const [data, setData] = useState<Profile360 | null>(null);
  const [loading, setLoading] = useState(true);
  const [positions, setPositions] = useState<PositionOption[]>([]);

  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    fullName: "",
    phone: "",
    email: "",
    positionCode: "NONE",
    block: "NONE",
    currentLevel: "NONE",
    joinedAt: "",
    lastPromotedAt: "",
    role: "STAFF" as RbacRole,
    status: "ACTIVE" as "ACTIVE" | "INACTIVE",
    note: "",
  });

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/employees/${employeeId}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể tải hồ sơ");
      setData(json);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi tải hồ sơ");
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const toDateInput = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

  if (loading) {
    return (
      <div className="flex min-h-[300px] items-center justify-center text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
        Đang tải hồ sơ 360°...
      </div>
    );
  }
  if (!data) return <p className="text-sm text-rose-700">Không tìm thấy hồ sơ nhân sự.</p>;

  const { employee } = data;
  const isSelf = currentUser.id === employee.id;
  const editScope = getEmployeeEditScope(currentUser, { id: employee.id, role: employee.role });
  const canEdit = editScope !== "NONE";
  const canFullEdit = editScope === "FULL";
  const canEditRole = isDirectorOrAdmin(currentUser.role);

  const openEditModal = () => {
    setForm({
      fullName: employee.fullName,
      phone: employee.phone ?? "",
      email: employee.email ?? "",
      positionCode: employee.positionCode ?? "NONE",
      block: employee.block ?? "NONE",
      currentLevel: employee.currentLevel ? String(employee.currentLevel) : "NONE",
      joinedAt: toDateInput(employee.joinedAt),
      lastPromotedAt: toDateInput(employee.lastPromotedAt),
      role: employee.role === "ADMIN" ? "DIRECTOR" : employee.role,
      status: employee.status,
      note: employee.note ?? "",
    });
    setEditOpen(true);
    if (canFullEdit && positions.length === 0) {
      void fetch("/api/positions", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (j?.positions) setPositions(j.positions);
        })
        .catch(() => {});
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = form.fullName.trim();
    if (trimmedName.length < 2) {
      toast.error("Họ và tên cần ít nhất 2 ký tự.");
      return;
    }
    setSaving(true);
    try {
      const basePayload = {
        fullName: trimmedName,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        note: form.note.trim() || null,
      };
      const payload = canFullEdit
        ? {
            ...basePayload,
            positionCode: form.positionCode === "NONE" ? null : form.positionCode,
            block: form.block === "NONE" ? null : form.block,
            currentLevel: form.currentLevel === "NONE" ? null : Number(form.currentLevel),
            joinedAt: form.joinedAt || null,
            lastPromotedAt: form.lastPromotedAt || null,
            ...(!isSelf ? { status: form.status } : {}),
            ...(canEditRole ? { role: form.role } : {}),
          }
        : basePayload;

      const res = await fetch(`/api/employees/${employee.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể cập nhật hồ sơ");

      toast.success("Đã cập nhật hồ sơ.");
      setEditOpen(false);
      await loadProfile();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi cập nhật hồ sơ");
    } finally {
      setSaving(false);
    }
  };
  const kpiChartData = data.kpiTrend.map((k) => ({
    label: `T${String(k.periodMonth).padStart(2, "0")}/${String(k.periodYear).slice(-2)}`,
    score: k.totalScore,
  }));

  const radarData = (data.latestPractical?.groupScoresJson ?? []).map((g) => ({
    subject: `${g.groupCode}. ${g.groupName.length > 20 ? g.groupName.slice(0, 20) + "…" : g.groupName}`,
    pct: g.pct,
    fullMark: 100,
  }));

  return (
    <div className="space-y-4">
      {canBackToList && !isSelf && (
        <div>
          <Button variant="ghost" size="sm" asChild>
            <Link href="/employees">
              <ArrowLeft className="h-4 w-4" />
              Danh sách nhân sự
            </Link>
          </Button>
        </div>
      )}

      {/* Header Profile Card */}
      <Card>
        <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold text-slate-900">{employee.fullName}</h2>
              {employee.currentLevel && <Badge variant="info">KTV Bậc {employee.currentLevel}</Badge>}
              <Badge variant={employee.status === "ACTIVE" ? "success" : "secondary"}>
                {employee.status === "ACTIVE" ? "Đang làm việc" : "Tạm ngưng"}
              </Badge>
            </div>
            <p className="text-sm text-slate-600">
              {employee.position?.title ?? "Chưa gán chức danh"}
              {employee.block ? ` · ${BLOCK_LABELS[employee.block] ?? employee.block}` : ""}
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 pt-0.5 text-xs text-slate-500">
              {employee.phone && (
                <span className="inline-flex items-center gap-1">
                  <Phone className="h-3.5 w-3.5" /> {employee.phone}
                </span>
              )}
              {employee.email && (
                <span className="inline-flex items-center gap-1">
                  <Mail className="h-3.5 w-3.5" /> {employee.email}
                </span>
              )}
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" /> Vào làm: {formatDate(employee.joinedAt)}
              </span>
              {employee.lastPromotedAt && (
                <span className="inline-flex items-center gap-1">
                  <Award className="h-3.5 w-3.5" /> Nâng bậc gần nhất: {formatDate(employee.lastPromotedAt)}
                </span>
              )}
            </div>
            {employee.note && <p className="pt-1 text-xs text-slate-600">{employee.note}</p>}
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <span className={cn("rounded-full border px-3 py-1 text-xs font-medium", ROLE_BADGE_CLASSES[employee.role])}>
              {ROLE_LABELS[employee.role]}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && (
                <Button variant="outline" size="sm" onClick={openEditModal}>
                  <Pencil className="h-3.5 w-3.5" />
                  Chỉnh sửa
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Award className="h-4 w-4 text-[#22206E]" />
              Radar năng lực thực hành (4 nhóm)
            </CardTitle>
            <CardDescription>
              {data.latestPractical
                ? `${data.latestPractical.title} — ${data.latestPractical.avgPracticalScore.toFixed(1)}/100đ (${formatDate(data.latestPractical.updatedAt)})`
                : "Chưa có phiếu chấm thực hành"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {radarData.length === 0 ? (
              <div className="flex h-56 items-center justify-center rounded-lg bg-slate-50/80 text-xs text-slate-500">
                Chưa có dữ liệu chấm thực hành.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData}>
                    <PolarGrid />
                    <PolarAngleAxis dataKey="subject" tick={{ fontSize: 11 }} />
                    <PolarRadiusAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
                    <Radar name="% Đạt" dataKey="pct" stroke="#22206E" fill="#22206E" fillOpacity={0.22} />
                    <Tooltip formatter={(v: number) => [`${v}%`, "Tỷ lệ đạt"]} />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <TrendingUp className="h-4 w-4 text-primary" />
              Xu hướng KPI 12 tháng gần nhất
            </CardTitle>
            <CardDescription>Mốc Đạt 95% — Vượt 100% — Trần 120%</CardDescription>
          </CardHeader>
          <CardContent>
            {kpiChartData.length === 0 ? (
              <div className="flex h-56 items-center justify-center rounded-lg bg-slate-50/80 text-xs text-slate-500">
                Chưa có lịch sử KPI.
              </div>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={kpiChartData} margin={{ top: 10, right: 16, left: -10, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eceff3" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#475569" }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 120]} tick={{ fontSize: 11, fill: "#64748b" }} unit="%" axisLine={false} tickLine={false} />
                    <Tooltip formatter={(v: number) => [`${v}%`, "KPI tổng"]} />
                    <ReferenceLine y={80} stroke="#BE123C" strokeDasharray="3 3" strokeOpacity={0.55} />
                    <ReferenceLine y={95} stroke="#22206E" strokeDasharray="3 3" strokeOpacity={0.55} />
                    <Line type="monotone" dataKey="score" stroke="#22206E" strokeWidth={2} dot={{ r: 3.5, fill: "#22206E", strokeWidth: 0 }} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Skill progress bars */}
      {(employee.role === "TECHNICIAN" || employee.positionCode === "KTV") && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tiến độ Checklist 51 kỹ năng theo bậc</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-5">
            {data.skillsByLevel.map((s) => (
              <div key={s.level} className="rounded-md border bg-slate-50 p-3">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>Bậc {s.level}</span>
                  <span className="tabular-nums text-primary">{s.pct}%</span>
                </div>
                <Progress value={s.pct} className="my-2" />
                <p className="text-xs text-slate-500">
                  {s.achieved}/{s.total} đạt {s.inProgress > 0 ? `• ${s.inProgress} đang rèn` : ""}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Detail Tabs */}
      <Tabs defaultValue="exams">
        <TabsList>
          <TabsTrigger value="exams">
            <ClipboardCheck className="h-4 w-4" />
            Lịch sử thi ({data.examAttempts.length})
          </TabsTrigger>
          <TabsTrigger value="labor">
            <Scale className="h-4 w-4" />
            Xếp loại lao động ({data.laborEvaluations.length})
          </TabsTrigger>
          <TabsTrigger value="promotions">
            <Award className="h-4 w-4" />
            Lịch sử nâng bậc ({data.promotions.length})
          </TabsTrigger>
          <TabsTrigger value="jd">
            <FileText className="h-4 w-4" />
            Mô tả công việc (JD)
          </TabsTrigger>
        </TabsList>

        <TabsContent value="exams">
          <Card>
            <CardContent className="p-0">
              {data.examAttempts.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">Chưa có bài thi nào.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12 text-center">STT</TableHead>
                      <TableHead>Đợt thi</TableHead>
                      <TableHead>Bậc</TableHead>
                      <TableHead>Lần</TableHead>
                      <TableHead>Đúng / Tổng</TableHead>
                      <TableHead>Điểm</TableHead>
                      <TableHead>Kết quả</TableHead>
                      <TableHead>Ngày nộp</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.examAttempts.map((a, idx) => (
                      <TableRow key={a.id}>
                        <TableCell className="text-center text-xs tabular-nums text-slate-500">{idx + 1}</TableCell>
                        <TableCell className="font-medium">
                          <Link href={`/exams/results/${a.id}`} className="text-primary hover:underline">
                            {a.configSnapshotJson?.title ?? "Bài thi"}
                          </Link>
                        </TableCell>
                        <TableCell>Bậc {a.configSnapshotJson?.level ?? "—"}</TableCell>
                        <TableCell>{a.attemptNumber}</TableCell>
                        <TableCell className="tabular-nums">
                          {a.correctCount ?? 0}/{a.totalQuestions}
                        </TableCell>
                        <TableCell className="font-semibold tabular-nums">{a.score?.toFixed(1) ?? "—"}</TableCell>
                        <TableCell>
                          <Badge variant={a.passed ? "success" : "destructive"}>{a.passed ? "Đạt" : "Chưa đạt"}</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-slate-500">{formatDateTime(a.submittedAt)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="labor">
          <Card>
            <CardContent className="p-0">
              {data.laborEvaluations.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">Chưa có phiếu bình xét.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12 text-center">STT</TableHead>
                      <TableHead>Kỳ</TableHead>
                      <TableHead>Tự chấm</TableHead>
                      <TableHead>Quản lý thẩm định</TableHead>
                      <TableHead>Xếp loại</TableHead>
                      <TableHead>Trạng thái</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.laborEvaluations.map((l, idx) => (
                      <TableRow key={l.id}>
                        <TableCell className="text-center text-xs tabular-nums text-slate-500">{idx + 1}</TableCell>
                        <TableCell className="font-medium">
                          Tháng {String(l.periodMonth).padStart(2, "0")}/{l.periodYear}
                        </TableCell>
                        <TableCell className="tabular-nums">{l.selfFinalScore.toFixed(1)}đ</TableCell>
                        <TableCell className="tabular-nums">
                          {l.managerFinalScore !== null ? `${l.managerFinalScore.toFixed(1)}đ` : "—"}
                        </TableCell>
                        <TableCell>{l.managerRatingLabel ?? l.selfRatingLabel ?? "—"}</TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              l.status === "PUBLISHED"
                                ? "success"
                                : l.status === "MANAGER_REVIEWED"
                                ? "warning"
                                : l.status === "SELF_SUBMITTED" || l.status === "HR_APPROVED"
                                ? "info"
                                : "secondary"
                            }
                          >
                            {({
                              DRAFT: "Nháp",
                              SELF_SUBMITTED: "Đã tự chấm",
                              MANAGER_REVIEWED: "Quản đốc đã duyệt",
                              HR_APPROVED: "TCHC đã duyệt",
                              PUBLISHED: "Đã công bố",
                            } as Record<string, string>)[l.status] ?? l.status}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="promotions">
          <Card>
            <CardContent className="p-0">
              {data.promotions.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">Chưa có lịch sử nâng bậc.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12 text-center">STT</TableHead>
                      <TableHead>Ngày hiệu lực</TableHead>
                      <TableHead>Chuyển bậc</TableHead>
                      <TableHead>Người phê duyệt</TableHead>
                      <TableHead>Ghi chú</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.promotions.map((p, idx) => (
                      <TableRow key={p.id}>
                        <TableCell className="text-center text-xs tabular-nums text-slate-500">{idx + 1}</TableCell>
                        <TableCell className="tabular-nums">{formatDate(p.effectiveDate)}</TableCell>
                        <TableCell>
                          <Badge variant="info">
                            {p.fromLevel ? `Bậc ${p.fromLevel}` : "Mới"} → Bậc {p.toLevel}
                          </Badge>
                        </TableCell>
                        <TableCell>{p.approvedBy.fullName}</TableCell>
                        <TableCell className="text-xs text-slate-600">{p.note ?? "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="jd">
          <Card>
            <CardContent className="p-5">
              {!data.jd ? (
                <p className="text-sm text-slate-500">Chức danh này chưa có bản Mô tả công việc riêng.</p>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-slate-900">
                        {data.jd.title} (v{data.jd.version})
                      </h3>
                      {data.jd.acknowledgedAt && (
                        <p className="flex items-center gap-1 text-xs text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Đã xác nhận lúc {formatDateTime(data.jd.acknowledgedAt)}
                        </p>
                      )}
                    </div>
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/jd?code=${data.jd.code}`}>Xem / In JD đầy đủ</Link>
                    </Button>
                  </div>
                  <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
                    {data.jd.dutiesJson.map((d, idx) => (
                      <li key={idx}>{d}</li>
                    ))}
                  </ol>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Edit Profile Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Chỉnh sửa: {employee.fullName}</DialogTitle>
            <DialogDescription>Cập nhật thông tin hồ sơ nhân sự.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveProfile} className="space-y-3.5">
            <div className="space-y-1">
              <Label className="text-xs">Họ và tên *</Label>
              <Input
                required
                minLength={2}
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                disabled={saving}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs">Số điện thoại</Label>
                <Input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="VD: 098..."
                  disabled={saving}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Email</Label>
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="ten@congty.vn"
                  disabled={saving}
                />
              </div>
            </div>

            {canFullEdit && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-xs">Chức danh</Label>
                    <Select
                      value={form.positionCode}
                      onValueChange={(v) => {
                        const pos = positions.find((p) => p.code === v);
                        setForm({
                          ...form,
                          positionCode: v,
                          block: pos?.block ?? (v === "NONE" ? form.block : form.block),
                        });
                      }}
                      disabled={saving}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Chọn chức danh" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="NONE">Chưa gán</SelectItem>
                        {positions.map((p) => (
                          <SelectItem key={p.code} value={p.code}>
                            {p.title}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Khối</Label>
                    <Select value={form.block} onValueChange={(v) => setForm({ ...form, block: v })} disabled={saving}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="NONE">Chưa gán</SelectItem>
                        <SelectItem value="QUAN_LY">Khối Quản lý</SelectItem>
                        <SelectItem value="VAN_PHONG">Khối Văn phòng</SelectItem>
                        <SelectItem value="KY_THUAT">Khối Kỹ thuật</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Bậc tay nghề KTV</Label>
                    <Select
                      value={form.currentLevel}
                      onValueChange={(v) => setForm({ ...form, currentLevel: v })}
                      disabled={saving}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="NONE">Không áp dụng</SelectItem>
                        {[1, 2, 3, 4, 5].map((lv) => (
                          <SelectItem key={lv} value={String(lv)}>
                            Bậc {lv}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Ngày vào làm</Label>
                    <Input
                      type="date"
                      value={form.joinedAt}
                      onChange={(e) => setForm({ ...form, joinedAt: e.target.value })}
                      disabled={saving}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Nâng bậc gần nhất</Label>
                    <Input
                      type="date"
                      value={form.lastPromotedAt}
                      onChange={(e) => setForm({ ...form, lastPromotedAt: e.target.value })}
                      disabled={saving}
                    />
                  </div>
                </div>

                {(canEditRole || !isSelf) && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {canEditRole && (
                      <div className="space-y-1">
                        <Label className="text-xs">Vai trò phân quyền</Label>
                        <Select
                          value={form.role}
                          onValueChange={(v) => setForm({ ...form, role: v as RbacRole })}
                          disabled={saving}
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
                    )}
                    {!isSelf && (
                      <div className="space-y-1">
                        <Label className="text-xs">Trạng thái</Label>
                        <Select
                          value={form.status}
                          onValueChange={(v) => setForm({ ...form, status: v as "ACTIVE" | "INACTIVE" })}
                          disabled={saving}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ACTIVE">Đang làm việc</SelectItem>
                            <SelectItem value="INACTIVE">Tạm ngưng</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            <div className="space-y-1">
              <Label className="text-xs">Ghi chú</Label>
              <Textarea
                rows={2}
                maxLength={1000}
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
                placeholder="Tùy chọn..."
                disabled={saving}
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditOpen(false)} disabled={saving}>
                Hủy
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Lưu thay đổi
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
