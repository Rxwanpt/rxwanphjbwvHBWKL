"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Lock, Unlock, Trash2, Eye, Play } from "lucide-react";
import { formatDateTime } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { toast } from "sonner";

interface SessionDetail {
  id: string;
  title: string;
  level: number;
  durationMinutes: number;
  questionCount: number;
  selectionMode: string;
  passScore: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  showExplanationAfterSubmit: boolean;
  trackTabSwitches: boolean;
  accessPin: string | null;
  maxAttempts: number;
  status: "DRAFT" | "OPEN" | "CLOSED";
  sourceFilename?: string | null;
  participants: Array<{ userId: string; user: { id: string; employeeCode: string; fullName: string; currentLevel: number | null } }>;
  attempts: Array<{
    id: string;
    attemptNumber: number;
    status: string;
    score: number | null;
    correctCount: number | null;
    totalQuestions: number;
    passed: boolean | null;
    tabSwitchCount: number;
    submittedAt: string | null;
    user: { id: string; employeeCode: string; fullName: string };
  }>;
}

export function ExamSessionDetailClient({
  sessionId,
  canEdit,
  isAdmin,
  allUsers,
}: {
  sessionId: string;
  canEdit: boolean;
  isAdmin: boolean;
  allUsers: Array<{ id: string; employeeCode: string; fullName: string; currentLevel: number | null }>;
}) {
  const router = useRouter();
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [savingParts, setSavingParts] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/exams/sessions/${sessionId}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể tải đợt thi");
      setSession(json.session);
      setSelectedIds((json.session as SessionDetail).participants.map((p) => p.userId));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const changeStatus = async (status: "OPEN" | "CLOSED") => {
    const res = await fetch(`/api/exams/sessions/${sessionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      toast.error("Cập nhật trạng thái thất bại");
      return;
    }
    toast.success(status === "OPEN" ? "Đã mở đợt thi." : "Đã đóng đợt thi.");
    await load();
  };

  const saveParticipants = async () => {
    setSavingParts(true);
    try {
      const res = await fetch(`/api/exams/sessions/${sessionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ participantIds: selectedIds }),
      });
      if (!res.ok) throw new Error("Lưu danh sách thất bại");
      toast.success("Đã cập nhật danh sách thí sinh.");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setSavingParts(false);
    }
  };

  const handleDelete = async (reason?: string) => {
    const res = await fetch(`/api/exams/sessions/${sessionId}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    if (res.ok) {
      toast.success("Đã chuyển đợt thi vào Thùng rác.");
      router.push("/exams");
    }
  };

  const handleStartExam = async (candidateUserId?: string) => {
    const res = await fetch(`/api/exams/sessions/${sessionId}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(candidateUserId ? { userId: candidateUserId } : {}),
    });
    const json = await res.json();
    if (res.ok) router.push(`/exams/take/${json.attemptId}`);
    else toast.error(json.error || "Không thể bắt đầu bài thi");
  };

  if (loading || !session) {
    return (
      <div className="flex min-h-[260px] items-center justify-center text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Đang tải...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/exams">
            <ArrowLeft className="h-4 w-4" /> Danh sách đợt thi
          </Link>
        </Button>
        <div className="flex flex-wrap gap-2">
          {isAdmin && session.status === "OPEN" && (
            <Button variant="outline" size="sm" onClick={() => void handleStartExam()}>
              <Play className="h-3.5 w-3.5" /> Làm thử đề
            </Button>
          )}
          {canEdit && (
            <>
              {session.status !== "OPEN" ? (
                <Button size="sm" variant="success" onClick={() => void changeStatus("OPEN")}>
                  <Unlock className="h-3.5 w-3.5" /> Mở đợt thi
                </Button>
              ) : (
                <Button size="sm" variant="warning" onClick={() => void changeStatus("CLOSED")}>
                  <Lock className="h-3.5 w-3.5" /> Đóng đợt thi
                </Button>
              )}
              <Button size="sm" variant="destructive" onClick={() => setDeleteOpen(true)}>
                <Trash2 className="h-3.5 w-3.5" /> Xóa mềm
              </Button>
            </>
          )}
        </div>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-lg">{session.title}</CardTitle>
            <Badge variant="info">Bậc {session.level}</Badge>
            <Badge variant={session.status === "OPEN" ? "success" : session.status === "CLOSED" ? "warning" : "secondary"}>
              {({ DRAFT: "Nháp", OPEN: "Đang mở", CLOSED: "Đã đóng" } as Record<string, string>)[session.status] ?? session.status}
            </Badge>
            {session.sourceFilename && (
              <Badge variant="outline">Từ tệp: {session.sourceFilename}</Badge>
            )}
          </div>
          <CardDescription>
            {session.questionCount} câu ({session.selectionMode === "RANDOM" ? "Ngẫu nhiên" : "Tất cả"}) • {session.durationMinutes} phút • Đạt ≥ {session.passScore}/100 •
            Tối đa {session.maxAttempts} lượt • PIN: <strong className="font-mono">{session.accessPin ?? "Không"}</strong>
          </CardDescription>
        </CardHeader>
      </Card>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader>
            <CardTitle className="text-base">Kết quả thí sinh ({session.attempts.length} lượt)</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {session.attempts.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">Chưa có thí sinh nào vào thi.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12 text-center">STT</TableHead>
                    <TableHead>Thí sinh</TableHead>
                    <TableHead>Lần</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead>Đúng</TableHead>
                    <TableHead>Điểm</TableHead>
                    <TableHead>Chuyển tab</TableHead>
                    <TableHead>Nộp lúc</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {session.attempts.map((a, idx) => (
                    <TableRow key={a.id}>
                      <TableCell className="text-center text-xs tabular-nums text-slate-500">{idx + 1}</TableCell>
                      <TableCell>
                        <p className="font-medium text-slate-900">{a.user.fullName}</p>
                      </TableCell>
                      <TableCell>{a.attemptNumber}</TableCell>
                      <TableCell>
                        <Badge variant={a.status === "IN_PROGRESS" ? "warning" : a.passed ? "success" : "destructive"}>
                          {a.status === "IN_PROGRESS" ? "Đang làm" : a.passed ? "Đạt" : "Chưa đạt"}
                        </Badge>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {a.correctCount ?? "—"}/{a.totalQuestions}
                      </TableCell>
                      <TableCell className="font-bold tabular-nums">{a.score !== null ? a.score.toFixed(1) : "—"}</TableCell>
                      <TableCell className="tabular-nums">{a.tabSwitchCount}</TableCell>
                      <TableCell className="text-xs text-slate-500">{formatDateTime(a.submittedAt)}</TableCell>
                      <TableCell>
                        {a.status !== "IN_PROGRESS" && (
                          <Button variant="ghost" size="sm" asChild>
                            <Link href={`/exams/results/${a.id}`}>
                              <Eye className="h-4 w-4" />
                            </Link>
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

        <Card className="lg:col-span-4">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Danh sách thí sinh ({selectedIds.length})</CardTitle>
            {canEdit && (
              <Button size="sm" onClick={saveParticipants} disabled={savingParts}>
                {savingParts && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Lưu
              </Button>
            )}
          </CardHeader>
          <CardContent className="max-h-96 space-y-2 overflow-y-auto">
            {allUsers.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">Chưa có nhân sự nào trong hệ thống.</p>
            ) : (
              allUsers.map((u, idx) => (
                <div key={u.id} className="flex items-center justify-between gap-2 text-xs">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                    <Checkbox
                      disabled={!canEdit}
                      checked={selectedIds.includes(u.id)}
                      onCheckedChange={(v) =>
                        setSelectedIds((prev) => (v ? [...prev, u.id] : prev.filter((id) => id !== u.id)))
                      }
                    />
                    <span className="w-5 shrink-0 text-right tabular-nums text-slate-400">{idx + 1}.</span>
                    <span className="truncate">
                      {u.fullName} {u.currentLevel ? `(B${u.currentLevel})` : ""}
                    </span>
                  </label>
                  {session.status === "OPEN" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-6 shrink-0 px-2 text-[11px]"
                      onClick={() => void handleStartExam(u.id)}
                    >
                      <Play className="h-3 w-3" /> Vào thi
                    </Button>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Chuyển đợt thi vào Thùng rác?"
        variant="destructive"
        onConfirm={handleDelete}
      />
    </div>
  );
}
