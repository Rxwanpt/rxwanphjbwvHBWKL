"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Clock,
  Flag,
  ChevronLeft,
  ChevronRight,
  Send,
  CloudOff,
  CheckCircle2,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { clearOfflineQueue, loadOfflineQueue, saveOfflineQueue } from "@/lib/offline-queue";
import { toast } from "sonner";

interface DisplayedOption {
  displayKey: "A" | "B" | "C" | "D";
  originalKey: "A" | "B" | "C" | "D";
  text: string;
}

interface AttemptAnswer {
  id: string;
  displayOrder: number;
  code: string;
  categoryName: string;
  sectionTitle: string | null;
  question: string;
  options: DisplayedOption[];
  selectedOption: "A" | "B" | "C" | "D" | null;
  isFlagged: boolean;
}

interface AttemptData {
  id: string;
  status: "IN_PROGRESS" | "SUBMITTED" | "TIMED_OUT";
  startedAt: string;
  expiresAt: string;
  tabSwitchCount: number;
  totalQuestions: number;
  config: {
    title: string;
    level: number;
    passScore: number;
    durationMinutes: number;
    trackTabSwitches: boolean;
  };
  answers: AttemptAnswer[];
}

interface QueuedUpdate {
  answerId: string;
  selectedOption?: "A" | "B" | "C" | "D" | null;
  isFlagged?: boolean;
}

function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

export function ExamTakeClient({ attemptId }: { attemptId: string }) {
  const router = useRouter();
  const queueKey = `dn_exam_queue_${attemptId}`;

  const [attempt, setAttempt] = useState<AttemptData | null>(null);
  const [answers, setAnswers] = useState<AttemptAnswer[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [syncState, setSyncState] = useState<"synced" | "saving" | "offline">("synced");
  const [tabSwitches, setTabSwitches] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);

  const skewMsRef = useRef(0);
  const expiresMsRef = useRef(0);
  const autoSubmittedRef = useRef(false);
  const queueRef = useRef<Map<string, QueuedUpdate>>(new Map());
  const flushingRef = useRef(false);

  const persistQueue = useCallback(() => {
    const arr = Array.from(queueRef.current.values());
    if (arr.length === 0) void clearOfflineQueue(queueKey);
    else void saveOfflineQueue(queueKey, arr);
  }, [queueKey]);

  const flushQueue = useCallback(async () => {
    if (flushingRef.current || queueRef.current.size === 0) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSyncState("offline");
      return;
    }
    const batch = Array.from(queueRef.current.values());
    queueRef.current.clear();
    persistQueue();
    flushingRef.current = true;
    setSyncState("saving");
    try {
      const res = await fetch(`/api/exams/attempts/${attemptId}/answer`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updates: batch }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        if (j.code === "EXPIRED" || j.code === "ALREADY_SUBMITTED") {
          void clearOfflineQueue(queueKey);
          router.replace(`/exams/results/${attemptId}`);
          return;
        }
        throw new Error(j.error || "Sync failed");
      }
      setSyncState(queueRef.current.size > 0 ? "saving" : "synced");
    } catch {
      // Restore unsent updates without overwriting newer changes
      for (const item of batch) {
        if (!queueRef.current.has(item.answerId)) {
          queueRef.current.set(item.answerId, item);
        }
      }
      persistQueue();
      setSyncState("offline");
    } finally {
      flushingRef.current = false;
      if (queueRef.current.size > 0 && navigator.onLine) {
        setTimeout(() => void flushQueue(), 1500);
      }
    }
  }, [attemptId, persistQueue, queueKey, router]);

  const enqueueUpdate = useCallback(
    (update: QueuedUpdate) => {
      const prev = queueRef.current.get(update.answerId) ?? { answerId: update.answerId };
      queueRef.current.set(update.answerId, { ...prev, ...update });
      persistQueue();
      void flushQueue();
    },
    [flushQueue, persistQueue]
  );

  // Load attempt from server & merge any local offline queue
  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/exams/attempts/${attemptId}`, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Không thể tải bài thi");
        const att: AttemptData = json.attempt;
        if (att.status !== "IN_PROGRESS") {
          await clearOfflineQueue(queueKey);
          router.replace(`/exams/results/${attemptId}`);
          return;
        }

        const serverNowMs = new Date(json.serverNow).getTime();
        skewMsRef.current = serverNowMs - Date.now();
        expiresMsRef.current = new Date(att.expiresAt).getTime();
        setRemainingSec(Math.max(0, Math.ceil((expiresMsRef.current - serverNowMs) / 1000)));
        setTabSwitches(att.tabSwitchCount);

        // Merge any offline queued answers (IndexedDB with localStorage fallback)
        let merged = att.answers;
        try {
          const pending = await loadOfflineQueue<QueuedUpdate[]>(queueKey);
          if (pending && Array.isArray(pending) && pending.length > 0) {
            for (const p of pending) queueRef.current.set(p.answerId, p);
            merged = att.answers.map((a) => {
              const p = queueRef.current.get(a.id);
              return p
                ? {
                    ...a,
                    selectedOption: p.selectedOption !== undefined ? p.selectedOption : a.selectedOption,
                    isFlagged: p.isFlagged !== undefined ? p.isFlagged : a.isFlagged,
                  }
                : a;
            });
          }
        } catch {
          // ignore
        }

        setAttempt(att);
        setAnswers(merged);
        if (queueRef.current.size > 0) void flushQueue();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Lỗi tải bài thi");
        router.push("/exams");
      } finally {
        setLoading(false);
      }
    })();
  }, [attemptId, flushQueue, queueKey, router]);

  const handleSubmit = useCallback(
    async (timedOut = false) => {
      if (submitting) return;
      setSubmitting(true);
      try {
        const pendingUpdates = Array.from(queueRef.current.values());
        const res = await fetch(`/api/exams/attempts/${attemptId}/submit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ timedOut, pendingUpdates }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Không thể nộp bài");
        queueRef.current.clear();
        await clearOfflineQueue(queueKey);
        toast.success(timedOut ? "Hết giờ — hệ thống đã tự động nộp bài." : "Đã nộp bài thành công!");
        router.replace(`/exams/results/${attemptId}`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Lỗi nộp bài, hãy thử lại!");
        setSubmitting(false);
      }
    },
    [attemptId, queueKey, router, submitting]
  );

  // Server-synced countdown timer
  useEffect(() => {
    if (!attempt || attempt.status !== "IN_PROGRESS") return;
    const interval = setInterval(() => {
      const approxServerNow = Date.now() + skewMsRef.current;
      const left = Math.ceil((expiresMsRef.current - approxServerNow) / 1000);
      setRemainingSec(Math.max(0, left));
      if (left <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void handleSubmit(true);
      }
    }, 500);
    return () => clearInterval(interval);
  }, [attempt, handleSubmit]);

  // Online / periodic sync + beforeunload
  useEffect(() => {
    const onOnline = () => void flushQueue();
    const onOffline = () => {
      if (queueRef.current.size > 0) setSyncState("offline");
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (queueRef.current.size > 0) {
        e.preventDefault();
        e.returnValue = "Có đáp án chưa đồng bộ lên máy chủ.";
      }
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("beforeunload", onBeforeUnload);
    const periodic = setInterval(() => {
      if (queueRef.current.size > 0 && navigator.onLine) void flushQueue();
    }, 5000);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("beforeunload", onBeforeUnload);
      clearInterval(periodic);
    };
  }, [flushQueue]);

  // Track tab switches
  useEffect(() => {
    if (!attempt?.config.trackTabSwitches) return;
    const onVisChange = () => {
      if (document.hidden && !autoSubmittedRef.current) {
        setTabSwitches((c) => c + 1);
        void fetch(`/api/exams/attempts/${attemptId}/tab-switch`, { method: "POST" }).catch(() => {});
        toast.warning("Hệ thống đã ghi nhận bạn rời khỏi tab làm bài!");
      }
    };
    document.addEventListener("visibilitychange", onVisChange);
    return () => document.removeEventListener("visibilitychange", onVisChange);
  }, [attempt?.config.trackTabSwitches, attemptId]);

  if (loading || !attempt) {
    return (
      <div className="flex min-h-[360px] items-center justify-center text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
        Đang chuẩn bị đề thi...
      </div>
    );
  }

  const current = answers[currentIdx];
  if (!current) {
    return (
      <div className="flex min-h-[300px] flex-col items-center justify-center gap-2 text-center text-sm text-slate-600">
        <p>Bài thi không có câu hỏi nào.</p>
      </div>
    );
  }
  const answeredCount = answers.filter((a) => a.selectedOption !== null).length;
  const flaggedCount = answers.filter((a) => a.isFlagged).length;
  const unansweredCount = answers.length - answeredCount;
  const lowTime = remainingSec <= 180;

  const selectOption = (origKey: "A" | "B" | "C" | "D") => {
    setAnswers((prev) => prev.map((a, i) => (i === currentIdx ? { ...a, selectedOption: origKey } : a)));
    enqueueUpdate({ answerId: current.id, selectedOption: origKey });
  };

  const toggleFlag = () => {
    const next = !current.isFlagged;
    setAnswers((prev) => prev.map((a, i) => (i === currentIdx ? { ...a, isFlagged: next } : a)));
    enqueueUpdate({ answerId: current.id, isFlagged: next });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Sticky Exam Bar */}
      <div className="sticky top-14 z-20 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white px-4 py-2.5 shadow-md">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-slate-900">{attempt.config.title}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>
              Đã làm: <strong className="text-slate-900">{answeredCount}/{answers.length}</strong>
            </span>
            {syncState === "synced" && (
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" /> Đã đồng bộ
              </span>
            )}
            {syncState === "saving" && (
              <span className="inline-flex items-center gap-1 text-blue-700">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Đang lưu...
              </span>
            )}
            {syncState === "offline" && (
              <span className="inline-flex items-center gap-1 text-amber-700">
                <CloudOff className="h-3.5 w-3.5" /> Mất mạng – chờ đồng bộ ({queueRef.current.size})
              </span>
            )}
            {attempt.config.trackTabSwitches && tabSwitches > 0 && (
              <Badge variant="warning" className="gap-1">
                <AlertTriangle className="h-3 w-3" /> Chuyển tab: {tabSwitches}
              </Badge>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <div
            className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 font-mono text-base font-bold tabular-nums ${
              lowTime ? "animate-pulse border-red-300 bg-red-50 text-red-700" : "border-slate-200 bg-slate-50 text-primary"
            }`}
          >
            <Clock className="h-4 w-4" />
            {formatCountdown(remainingSec)}
          </div>
          <Button variant="success" size="sm" onClick={() => setConfirmOpen(true)} disabled={submitting}>
            <Send className="h-4 w-4" />
            Nộp bài
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Question Card */}
        <Card className="lg:col-span-8">
          <CardContent className="space-y-5 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="default">
                  Câu {current.displayOrder} / {answers.length}
                </Badge>
                <Badge variant="secondary">{current.categoryName}</Badge>
              </div>
              <Button
                type="button"
                variant={current.isFlagged ? "warning" : "outline"}
                size="sm"
                onClick={toggleFlag}
              >
                <Flag className="h-3.5 w-3.5" />
                {current.isFlagged ? "Đã gắn cờ" : "Gắn cờ xem lại"}
              </Button>
            </div>

            {current.sectionTitle && (
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{current.sectionTitle}</p>
            )}

            <p className="text-base font-semibold leading-relaxed text-slate-900">{current.question}</p>

            <div className="space-y-2.5">
              {current.options.map((opt) => {
                const selected = current.selectedOption === opt.originalKey;
                return (
                  <button
                    key={opt.displayKey}
                    type="button"
                    onClick={() => selectOption(opt.originalKey)}
                    className={`flex w-full items-start gap-3 rounded-lg border-2 p-3.5 text-left text-sm transition-all ${
                      selected
                        ? "border-primary bg-primary/5 font-medium text-slate-900 shadow-sm"
                        : "border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                        selected ? "bg-primary text-white" : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {opt.displayKey}
                    </span>
                    <span className="pt-0.5 leading-relaxed">{opt.text}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between border-t pt-4">
              <Button
                type="button"
                variant="outline"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              >
                <ChevronLeft className="h-4 w-4" />
                Câu trước
              </Button>
              {currentIdx < answers.length - 1 ? (
                <Button type="button" onClick={() => setCurrentIdx((i) => Math.min(answers.length - 1, i + 1))}>
                  Câu tiếp
                  <ChevronRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button type="button" variant="success" onClick={() => setConfirmOpen(true)}>
                  <Send className="h-4 w-4" />
                  Nộp bài
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Question Navigator Grid */}
        <Card className="h-fit lg:sticky lg:top-32 lg:col-span-4">
          <CardContent className="space-y-3 p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Bảng câu hỏi</p>
            <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8 lg:grid-cols-5">
              {answers.map((a, idx) => {
                const isCur = idx === currentIdx;
                const isDone = a.selectedOption !== null;
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    className={`relative flex h-9 items-center justify-center rounded-md border text-xs font-semibold transition-all ${
                      isCur ? "ring-2 ring-primary ring-offset-1" : ""
                    } ${
                      a.isFlagged
                        ? "border-amber-400 bg-amber-100 text-amber-900"
                        : isDone
                        ? "border-emerald-500 bg-emerald-600 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {a.displayOrder}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-3 border-t pt-2.5 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded bg-emerald-600" /> Đã làm ({answeredCount})
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded border bg-white" /> Chưa làm ({unansweredCount})
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded border border-amber-400 bg-amber-100" /> Gắn cờ ({flaggedCount})
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Confirm Submit Dialog */}
      <Dialog open={confirmOpen} onOpenChange={(v) => !submitting && setConfirmOpen(v)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Xác nhận nộp bài thi?</DialogTitle>
            <DialogDescription>
              Sau khi nộp bài bạn không thể thay đổi đáp án.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5 rounded-md border bg-slate-50 p-3 text-sm">
            <p>
              Đã trả lời: <strong>{answeredCount} / {answers.length}</strong> câu
            </p>
            {unansweredCount > 0 && (
              <p className="font-medium text-amber-700">Còn {unansweredCount} câu chưa chọn đáp án!</p>
            )}
            {flaggedCount > 0 && <p className="text-slate-600">Đang gắn cờ xem lại: {flaggedCount} câu</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={submitting}>
              Kiểm tra lại
            </Button>
            <Button variant="success" onClick={() => void handleSubmit(false)} disabled={submitting}>
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Xác nhận nộp bài
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
