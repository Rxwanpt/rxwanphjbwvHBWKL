import Link from "next/link";
import { Users, TrendingUp, Scale, Coins, ChevronDown } from "lucide-react";
import type { KpiConfigJson, LaborConfigJson, PracticalRubricJson, UserGuideJson } from "@/lib/config-types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export function GuideSection({
  userGuide,
  kpiConfig,
  laborConfig,
  practicalRubric,
}: {
  userGuide: UserGuideJson;
  kpiConfig: KpiConfigJson;
  laborConfig: LaborConfigJson;
  practicalRubric: PracticalRubricJson;
}) {
  const cycle = [
    { step: 1, title: "Nhân sự", desc: "Cập nhật chức danh, bậc KTV.", href: "/employees", icon: Users },
    { step: 2, title: "KPI tháng", desc: "Tạo phiếu, chép kế hoạch, nhập thực tế.", href: "/kpi", icon: TrendingUp },
    { step: 3, title: "Bình xét", desc: "Tự chấm → QĐ → TCHC → Công bố.", href: "/labor", icon: Scale },
    { step: 4, title: "Thưởng & khóa", desc: "Tính thưởng, xuất Excel, khóa kỳ.", href: "/bonus", icon: Coins },
  ];

  return (
    <div className="max-w-4xl space-y-4">
      <div className="grid divide-y rounded-lg border bg-white sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        {cycle.map((c) => {
          const Icon = c.icon;
          return (
            <Link key={c.step} href={c.href} className="group block p-3.5 transition-colors hover:bg-slate-50/80">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">
                  {c.step}
                </span>
                <Icon className="h-4 w-4 text-slate-400 group-hover:text-primary" />
              </div>
              <p className="text-[13px] font-semibold text-slate-900">{c.title}</p>
              <p className="mt-0.5 text-xs text-slate-500">{c.desc}</p>
            </Link>
          );
        })}
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>KPI (trần {kpiConfig.max_score_cap_pct}%)</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5">
            {kpiConfig.rating_bands.map((b) => {
              const range =
                b.max_pct_exclusive === null
                  ? `≥ ${b.min_pct}%`
                  : b.min_pct === 0
                  ? `< ${b.max_pct_exclusive}%`
                  : `${b.min_pct}–${b.max_pct_exclusive - 1}%`;
              const variant =
                b.code === "VUOT"
                  ? "success"
                  : b.code === "DAT"
                  ? "info"
                  : b.code === "CAN_CAI_THIEN"
                  ? "warning"
                  : "destructive";
              return (
                <Badge key={b.code} variant={variant}>
                  {range} {b.label}
                </Badge>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle>Bình xét ({laborConfig.base_score}đ)</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5">
            {laborConfig.rating_bands.map((b) => {
              const variant =
                b.code === "TOT"
                  ? "success"
                  : b.code === "KHA"
                  ? "info"
                  : b.code === "TRUNG_BINH"
                  ? "warning"
                  : "destructive";
              return (
                <Badge key={b.code} variant={variant}>
                  {b.min_score}–{b.max_score}đ {b.label.replace(/^Loại\s+/i, "")}
                </Badge>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle>Thực hành ({practicalRubric.max_total_score}đ)</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5">
            {practicalRubric.level_conversion_bands.map((b, i) => {
              const variant =
                i === 0 ? "destructive" : i === 1 ? "secondary" : i === 2 ? "info" : i === 3 ? "warning" : "success";
              return (
                <Badge key={i} variant={variant}>
                  {b.min_score}–{b.max_score}đ {b.label}
                </Badge>
              );
            })}
          </CardContent>
        </Card>
      </div>

      <details className="rounded-lg border bg-white px-4 py-3 text-[13px]">
        <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-slate-800">
          <span>Quy ước KPI gốc &amp; khuyến nghị</span>
          <ChevronDown className="h-4 w-4 text-slate-400" />
        </summary>
        <div className="mt-3 space-y-2 border-t pt-3 text-xs leading-relaxed text-slate-600">
          <ol className="list-decimal space-y-1 pl-5">
            {userGuide.steps.map((step, idx) => (
              <li key={idx}>{step}</li>
            ))}
          </ol>
          <p>
            <strong className="text-slate-800">KPI ngược:</strong> {userGuide.reverse_kpi_note}
          </p>
          <p>
            <strong className="text-slate-800">Khuyến nghị:</strong> {userGuide.recommendation}
          </p>
        </div>
      </details>
    </div>
  );
}
