"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  FileUp,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Download,
  RefreshCw,
} from "lucide-react";
import type { AnswerKey, ParsedExamQuestion } from "@/lib/exam-file-parser";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";

interface TechItem {
  id: string;
  fullName: string;
  currentLevel: number | null;
}

const FORMAT_LABELS: Record<string, string> = {
  DOCX: "Word",
  XLSX: "Excel",
  CSV: "CSV",
  TXT: "Văn bản",
};

const SAMPLE_TXT_CONTENT = `Câu 1: Nhiệm vụ chính của dầu bôi trơn trong động cơ ô tô là gì?
A. Tăng công suất đánh lửa của bugi
B. Giảm ma sát, làm mát, làm sạch và làm kín các chi tiết chuyển động
C. Nạp điện cho bình ắc-quy 12V
D. Điều chỉnh áp suất lốp xe
Đáp án: B
Giải thích: Dầu động cơ tạo màng bôi trơn giảm mài mòn, hỗ trợ tản nhiệt và làm sạch muội than.

Câu 2: Trước khi nâng xe bằng cầu nâng hai trụ, kỹ thuật viên cần kiểm tra điều gì đầu tiên?
A. Đặt tay cầu đúng điểm kê tiêu chuẩn của khung gầm và thử nâng cách mặt đất 15–20 cm kiểm tra thăng bằng
B. Bật điều hòa trong khoang lái
C. Xả toàn bộ nước làm mát
D. Mở nắp ca-pô hết cỡ
Đáp án: A
Giải thích: Luôn đặt đệm cao su đúng điểm tựa khung gầm và thử độ cân bằng trước khi nâng cao.
`;

export function CreateExamFromFileDialog({
  open,
  onOpenChange,
  technicians,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  technicians: TechItem[];
  onCreated: () => Promise<void> | void;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [filename, setFilename] = useState("");
  const [format, setFormat] = useState<string>("");
  const [questions, setQuestions] = useState<ParsedExamQuestion[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [level, setLevel] = useState("1");
  const [durationMinutes, setDurationMinutes] = useState(25);
  const [passScore, setPassScore] = useState(75);
  const [maxAttempts, setMaxAttempts] = useState(1);
  const [accessPin, setAccessPin] = useState("");
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [showExplanationAfterSubmit, setShowExplanationAfterSubmit] = useState(true);
  const [saveToBank, setSaveToBank] = useState(false);
  const [participantIds, setParticipantIds] = useState<string[]>([]);

  useEffect(() => {
    if (open) {
      setFilename("");
      setFormat("");
      setQuestions([]);
      setWarnings([]);
      setParseError(null);
      setTitle("");
      setLevel("1");
      setDurationMinutes(25);
      setPassScore(75);
      setMaxAttempts(1);
      setAccessPin("");
      setShuffleQuestions(true);
      setShuffleOptions(true);
      setShowExplanationAfterSubmit(true);
      setSaveToBank(false);
      setParticipantIds(technicians.map((t) => t.id));
      if (fileRef.current) fileRef.current.value = "";
    }
  }, [open, technicians]);

  const handleOpenChange = (next: boolean) => {
    onOpenChange(next);
  };

  const handlePickFile = async (file: File | null) => {
    if (!file) return;
    setParsing(true);
    setParseError(null);
    setWarnings([]);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/exams/parse-file", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) {
        setParseError(json.error || "Không đọc được tệp đề thi.");
        setQuestions([]);
        return;
      }
      const list: ParsedExamQuestion[] = json.questions ?? [];
      setFilename(json.filename ?? file.name);
      setFormat(json.format ?? "");
      setQuestions(list);
      setWarnings(json.warnings ?? []);
      setTitle(json.suggestedTitle || file.name.replace(/\.[^.]+$/, ""));
      if (list.length > 0) {
        setDurationMinutes(Math.min(120, Math.max(10, Math.ceil(list.length * 1.5))));
        toast.success(`Đã nhận diện ${list.length} câu hỏi từ tệp.`);
      } else {
        setParseError("Không nhận diện được câu hỏi hợp lệ nào trong tệp.");
      }
    } catch {
      setParseError("Lỗi đọc tệp đề thi. Vui lòng thử lại.");
    } finally {
      setParsing(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const downloadSampleTxt = () => {
    const blob = new Blob(["\uFEFF" + SAMPLE_TXT_CONTENT], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mau-de-thi-trac-nghiem.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const setQuestionAnswer = (idx: number, key: AnswerKey) => {
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, correctAnswer: key } : q)));
  };

  const removeQuestion = (idx: number) => {
    setQuestions((prev) => prev.filter((_, i) => i !== idx).map((q, i) => ({ ...q, index: i + 1 })));
  };

  const missingAnswerCount = questions.filter((q) => !q.correctAnswer).length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (questions.length === 0) {
      toast.error("Vui lòng chọn tệp đề thi có ít nhất 1 câu hỏi.");
      return;
    }
    if (missingAnswerCount > 0) {
      toast.error(`Còn ${missingAnswerCount} câu chưa chọn đáp án đúng. Vui lòng bấm A/B/C/D ở danh sách bên dưới.`);
      return;
    }
    if (title.trim().length < 3) {
      toast.error("Tên đợt thi tối thiểu 3 ký tự.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/exams/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          level: Number(level),
          durationMinutes: Number(durationMinutes),
          questionCount: questions.length,
          selectionMode: "ALL",
          passScore: Number(passScore),
          shuffleQuestions,
          shuffleOptions,
          showExplanationAfterSubmit,
          trackTabSwitches: true,
          accessPin: accessPin.trim() || null,
          maxAttempts: Number(maxAttempts),
          status: "OPEN",
          participantIds,
          sourceFilename: filename,
          saveToBank,
          customQuestions: questions.map((q) => ({
            question: q.question,
            optionA: q.optionA,
            optionB: q.optionB,
            optionC: q.optionC,
            optionD: q.optionD,
            correctAnswer: q.correctAnswer!,
            explanation: q.explanation,
            categoryCode: q.categoryCode,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể tạo đợt thi từ tệp");
      toast.success(`Đã mở đợt thi "${title.trim()}" (${questions.length} câu)!`);
      onOpenChange(false);
      await onCreated();
      if (json.session?.id) {
        router.push(`/exams/sessions/${json.session.id}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lỗi tạo đợt thi");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Tạo đề thi cho KTV từ tệp có sẵn</DialogTitle>
          <DialogDescription>
            Tải lên tệp đề thi Word (.docx), Excel (.xlsx), CSV hoặc văn bản (.txt) — hệ thống tự đọc câu hỏi, đáp án và mở ngay đợt thi.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* File Dropzone */}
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
              if (f) void handlePickFile(f);
            }}
            onClick={() => !parsing && fileRef.current?.click()}
            className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-3.5 transition-colors ${
              dragOver
                ? "border-primary bg-[#EEF0FA]/70"
                : "border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-50"
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-primary shadow-xs ring-1 ring-slate-200/80">
                {parsing ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-900">
                  {parsing
                    ? "Đang đọc và tách câu hỏi từ tệp..."
                    : filename
                    ? `${filename} (${questions.length} câu hỏi)`
                    : "Kéo thả tệp đề thi vào đây hoặc bấm để chọn từ máy"}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Hỗ trợ Word (.docx), Excel (.xlsx), CSV (.csv), văn bản (.txt) — tự nhận đáp án in đậm, gạch chân, bôi màu hoặc dòng &quot;Đáp án: ...&quot;
                </p>
              </div>
            </div>
            {filename && !parsing && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={(e) => {
                  e.stopPropagation();
                  fileRef.current?.click();
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Đổi tệp
              </Button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept=".docx,.xlsx,.csv,.txt"
              className="hidden"
              onChange={(e) => void handlePickFile(e.target.files?.[0] ?? null)}
            />
          </div>

          {/* Sample templates strip */}
          {questions.length === 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>Chưa có mẫu chuẩn?</span>
              <button
                type="button"
                onClick={() => {
                  window.location.href = "/api/exams/questions/template";
                }}
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                <Download className="h-3 w-3" /> Tải tệp Excel mẫu
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={downloadSampleTxt}
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                <Download className="h-3 w-3" /> Tải mẫu văn bản (.txt)
              </button>
            </div>
          )}

          {parseError && (
            <Alert variant="destructive">
              <AlertDescription className="text-xs">{parseError}</AlertDescription>
            </Alert>
          )}

          {warnings.length > 0 && (
            <Alert variant="warning">
              <AlertDescription className="space-y-0.5 text-xs">
                {warnings.map((w, i) => (
                  <p key={i}>
                    {i + 1}. {w}
                  </p>
                ))}
              </AlertDescription>
            </Alert>
          )}

          {questions.length > 0 && (
            <>
              {/* Status summary */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="info">{FORMAT_LABELS[format] ?? format}</Badge>
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Đã đọc {questions.length} câu hỏi
                  </span>
                  {missingAnswerCount > 0 && (
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Còn {missingAnswerCount} câu chưa có đáp án — bấm chọn A/B/C/D bên dưới
                    </span>
                  )}
                </div>
              </div>

              {/* Exam Config */}
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-xs">Tên đợt thi *</Label>
                  <Input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="VD: Kiểm tra điện thân xe tháng 12"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Bậc áp dụng</Label>
                  <Select value={level} onValueChange={setLevel}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[1, 2, 3, 4, 5].map((lv) => (
                        <SelectItem key={lv} value={String(lv)}>
                          Bậc {lv}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Thời gian (phút)</Label>
                  <Input
                    type="number"
                    min={5}
                    max={180}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value) || 20)}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Điểm đạt (/100)</Label>
                  <Input
                    type="number"
                    min={1}
                    max={100}
                    value={passScore}
                    onChange={(e) => setPassScore(Number(e.target.value) || 75)}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Số lượt thi tối đa</Label>
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    value={maxAttempts}
                    onChange={(e) => setMaxAttempts(Number(e.target.value) || 1)}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-xs">Mã PIN vào thi (tùy chọn)</Label>
                  <Input
                    value={accessPin}
                    onChange={(e) => setAccessPin(e.target.value)}
                    placeholder="Để trống nếu không cần PIN"
                  />
                </div>
              </div>

              <div className="grid gap-2.5 rounded-lg border bg-slate-50/70 p-3 text-xs sm:grid-cols-2">
                <label className="flex items-center justify-between gap-2">
                  <span>Trộn thứ tự câu hỏi</span>
                  <Switch checked={shuffleQuestions} onCheckedChange={setShuffleQuestions} />
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span>Trộn thứ tự đáp án A/B/C/D</span>
                  <Switch checked={shuffleOptions} onCheckedChange={setShuffleOptions} />
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span>Hiện giải thích sau khi nộp</span>
                  <Switch checked={showExplanationAfterSubmit} onCheckedChange={setShowExplanationAfterSubmit} />
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span>Lưu thêm vào Ngân hàng câu hỏi</span>
                  <Switch checked={saveToBank} onCheckedChange={setSaveToBank} />
                </label>
              </div>

              {/* Participants */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs">Thí sinh tham gia ({participantIds.length}/{technicians.length})</Label>
                  {technicians.length > 0 && (
                    <div className="flex gap-2 text-xs">
                      <button
                        type="button"
                        className="text-primary hover:underline"
                        onClick={() => setParticipantIds(technicians.map((t) => t.id))}
                      >
                        Chọn tất cả
                      </button>
                      <button
                        type="button"
                        className="text-slate-500 hover:underline"
                        onClick={() => setParticipantIds([])}
                      >
                        Bỏ chọn
                      </button>
                    </div>
                  )}
                </div>
                {technicians.length === 0 ? (
                  <p className="rounded-md border bg-slate-50 p-2.5 text-xs text-slate-500">
                    Chưa có KTV nào trong danh sách nhân sự. Bạn vẫn có thể tạo đợt thi ngay và thêm KTV sau.
                  </p>
                ) : (
                  <div className="grid max-h-28 gap-1.5 overflow-y-auto rounded-md border p-2.5 sm:grid-cols-2">
                    {technicians.map((t, idx) => (
                      <label key={t.id} className="flex cursor-pointer items-center gap-2 text-xs">
                        <span className="w-5 shrink-0 text-right tabular-nums text-slate-400">{idx + 1}.</span>
                        <Checkbox
                          checked={participantIds.includes(t.id)}
                          onCheckedChange={(v) =>
                            setParticipantIds((prev) =>
                              v ? [...prev, t.id] : prev.filter((id) => id !== t.id)
                            )
                          }
                        />
                        <span className="truncate">
                          {t.fullName} {t.currentLevel ? `(B${t.currentLevel})` : ""}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {/* Preview Questions */}
              <div className="space-y-1.5">
                <Label className="text-xs">
                  Xem trước câu hỏi ({questions.length} câu — bấm vào phương án để chọn/đổi đáp án đúng)
                </Label>
                <div className="max-h-72 space-y-2 overflow-y-auto rounded-lg border bg-slate-50/40 p-2.5">
                  {questions.map((q, idx) => {
                    const opts: Array<{ key: AnswerKey; text: string }> = [
                      { key: "A", text: q.optionA },
                      { key: "B", text: q.optionB },
                      { key: "C", text: q.optionC },
                      { key: "D", text: q.optionD },
                    ];
                    return (
                      <div
                        key={idx}
                        className={`rounded-lg border bg-white p-3 text-xs ${
                          !q.correctAnswer ? "border-rose-300 ring-1 ring-rose-100" : "border-slate-200/85"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-semibold text-slate-900">
                            <span className="mr-1.5 tabular-nums text-primary">{idx + 1}.</span>
                            {q.question}
                          </p>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 shrink-0 text-slate-400 hover:text-rose-700"
                            onClick={() => removeQuestion(idx)}
                            title="Bỏ câu này"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                        <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                          {opts.map((o) => {
                            const isAns = q.correctAnswer === o.key;
                            return (
                              <button
                                key={o.key}
                                type="button"
                                onClick={() => setQuestionAnswer(idx, o.key)}
                                className={`flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-left transition-colors ${
                                  isAns
                                    ? "border-emerald-400 bg-emerald-50 font-medium text-emerald-900"
                                    : "border-slate-200/80 bg-slate-50/60 text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                                }`}
                              >
                                <span
                                  className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px] font-bold ${
                                    isAns ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-700"
                                  }`}
                                >
                                  {o.key}
                                </span>
                                <span className="leading-snug">{o.text}</span>
                              </button>
                            );
                          })}
                        </div>
                        {q.explanation && (
                          <p className="mt-1.5 text-[11px] text-slate-500">
                            <strong>Giải thích:</strong> {q.explanation}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Hủy
            </Button>
            <Button type="submit" disabled={saving || parsing || questions.length === 0 || missingAnswerCount > 0}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Tạo &amp; Mở đợt thi ({questions.length} câu)
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
