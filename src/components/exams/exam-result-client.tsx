"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, XCircle, Loader2, AlertTriangle, Printer } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell } from "recharts";
import { formatDateTime } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PrintHeader, type CompanyInfo } from "@/components/shared/print-header";
import { toast } from "sonner";

interface ResultData {
  id: string;
  user: { employeeCode: string; fullName: string; currentLevel: number | null };
  attemptNumber: number;
  status: string;
  startedAt: string;
  submittedAt: string | null;
  tabSwitchCount: number;
  score: number;
  correctCount: number;
  totalQuestions: number;
  passed: boolean;
  showExplanation: boolean;
  config: { title: string; level: number; passScore: number; durationMinutes: number };
  categoryBreakdown: Array<{ categoryCode: string; categoryName: string; total: number; correct: number; pct: number }>;
  answers: Array<{
    id: string;
    displayOrder: number;
    code: string;
    categoryName: string;
    question: string;
    options: Array<{ displayKey: string; originalKey: string; text: string }>;
    selectedOption: string | null;
    correctAnswer: string;
    isCorrect: boolean;
    explanation?: string | null;
  }>;
}

export function ExamResultClient({ attemptId, company }: { attemptId: string; company: CompanyInfo }) {
  const [data, setData] = useState<ResultData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/exams/attempts/${attemptId}`, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Không thể tải kết quả");
        setData(json.attempt);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Lỗi tải kết quả");
      } finally {
        setLoading(false);
      }
    })();
  }, [attemptId]);

  if (loading) {
    return (
      <div className="flex min-h-[300px] items-center justify-center text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Đang tải kết quả...
      </div>
    );
  }
  if (!data) return <p className="text-sm text-red-600">Không tìm thấy kết quả bài thi.</p>;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="no-print flex items-center justify-between">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/exams">
            <ArrowLeft className="h-4 w-4" /> Quay lại danh sách thi
          </Link>
        </Button>
        <Button variant="outline" size="sm" onClick={() => window.print()}>
          <Printer className="h-4 w-4" /> In PDF kết quả
        </Button>
      </div>

      <PrintHeader
        company={company}
        title="KẾT QUẢ BÀI THI TRẮC NGHIỆM TAY NGHỀ"
        subtitle={`${data.config.title} — Thí sinh: ${data.user.fullName}`}
      />

      {/* Score Banner */}
      <Card className={data.passed ? "border-emerald-300 bg-emerald-50/40" : "border-red-300 bg-red-50/40"}>
        <CardContent className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              {data.passed ? (
                <CheckCircle2 className="h-7 w-7 text-emerald-600" />
              ) : (
                <XCircle className="h-7 w-7 text-red-600" />
              )}
              <h1 className="text-xl font-bold text-slate-900">
                {data.passed ? "ĐẠT YÊU CẦU" : "CHƯA ĐẠT YÊU CẦU"}
              </h1>
              {data.status === "TIMED_OUT" && <Badge variant="warning">Tự nộp do hết giờ</Badge>}
            </div>
            <p className="mt-1 text-sm font-medium text-slate-800">{data.config.title}</p>
            <p className="text-xs text-slate-600">
              Thí sinh: <strong>{data.user.fullName}</strong> · Lần {data.attemptNumber} · Nộp lúc{" "}
              {formatDateTime(data.submittedAt)}
            </p>
            {data.tabSwitchCount > 0 && (
              <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-amber-800">
                <AlertTriangle className="h-3.5 w-3.5" /> Số lần chuyển tab ghi nhận: {data.tabSwitchCount}
              </p>
            )}
          </div>
          <div className="text-left sm:text-right">
            <p className={`text-4xl font-extrabold tabular-nums ${data.passed ? "text-emerald-700" : "text-red-700"}`}>
              {data.score.toFixed(1)}
              <span className="text-lg font-normal text-slate-500">/100</span>
            </p>
            <p className="text-xs text-slate-600">
              Đúng <strong>{data.correctCount}/{data.totalQuestions}</strong> câu • Chuẩn đạt ≥ {data.config.passScore}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Category Breakdown */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Tỷ lệ đúng theo nhóm hệ thống</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data.categoryBreakdown ?? []}
                layout="vertical"
                margin={{ top: 5, right: 30, left: 20, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="categoryName" width={190} tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v: number) => [`${v}%`, "Tỷ lệ đúng"]} />
                <Bar dataKey="pct" radius={[0, 6, 6, 0]} maxBarSize={26}>
                  {(data.categoryBreakdown ?? []).map((c) => (
                    <Cell key={c.categoryCode} fill={c.pct >= 75 ? "#10b981" : c.pct >= 50 ? "#f59e0b" : "#dc2626"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      {/* Detailed Answers */}
      <div className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">Chi tiết bài làm</h2>
        {data.answers.map((a) => (
          <Card key={a.id} className={a.isCorrect ? "border-emerald-200" : "border-red-200"}>
            <CardContent className="space-y-2 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Badge variant={a.isCorrect ? "success" : "destructive"}>Câu {a.displayOrder}</Badge>
                  <Badge variant="outline" className="font-mono text-xs">
                    {a.code}
                  </Badge>
                  <Badge variant="secondary">{a.categoryName}</Badge>
                </div>
                <span className={`text-xs font-semibold ${a.isCorrect ? "text-emerald-700" : "text-red-700"}`}>
                  {a.isCorrect ? "Chính xác" : a.selectedOption ? "Sai" : "Bỏ trống"}
                </span>
              </div>
              <p className="text-sm font-semibold text-slate-900">{a.question}</p>
              <div className="grid gap-1.5 text-xs sm:grid-cols-2">
                {a.options.map((opt) => {
                  const isCorrectOpt = opt.originalKey === a.correctAnswer;
                  const isPicked = opt.originalKey === a.selectedOption;
                  return (
                    <div
                      key={opt.displayKey}
                      className={`rounded border px-2.5 py-1.5 ${
                        isCorrectOpt
                          ? "border-emerald-400 bg-emerald-50 font-medium text-emerald-900"
                          : isPicked
                          ? "border-red-400 bg-red-50 text-red-900"
                          : "border-slate-100 bg-slate-50/70 text-slate-700"
                      }`}
                    >
                      <strong>{opt.displayKey}.</strong> {opt.text}
                      {isCorrectOpt && <span className="ml-1.5 font-bold text-emerald-700">(Đáp án đúng)</span>}
                      {isPicked && !isCorrectOpt && <span className="ml-1.5 font-bold text-red-700">(Đã chọn)</span>}
                    </div>
                  );
                })}
              </div>
              {data.showExplanation && a.explanation && (
                <p className="rounded bg-blue-50/60 px-3 py-2 text-xs text-slate-700">
                  <strong>Giải thích:</strong> {a.explanation}
                </p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
