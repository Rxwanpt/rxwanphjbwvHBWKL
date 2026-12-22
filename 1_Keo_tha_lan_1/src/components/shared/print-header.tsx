import { formatDate } from "@/lib/utils";

export interface CompanyInfo {
  name: string;
  department: string;
  address: string;
  website: string;
  phone: string;
}

export function PrintHeader({
  company,
  title,
  subtitle,
  alwaysVisible = false,
}: {
  company: CompanyInfo;
  title: string;
  subtitle?: string;
  alwaysVisible?: boolean;
}) {
  return (
    <div className={alwaysVisible ? "mb-5 border-b-2 border-slate-800 pb-3" : "print-only mb-5 border-b-2 border-slate-800 pb-3"}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/company-logo.jpeg"
            alt={company.name}
            className="h-11 w-auto shrink-0 object-contain"
          />
          <div>
            <p className="text-sm font-bold uppercase tracking-wide text-slate-900">{company.name}</p>
            <p className="text-xs font-semibold text-slate-700">{company.department}</p>
            <p className="text-[11px] text-slate-600">{company.address}</p>
            <p className="text-[11px] text-slate-600">
              Điện thoại: {company.phone} | Website: {company.website}
            </p>
          </div>
        </div>
        <div className="text-right text-[11px] text-slate-600">
          <p className="font-semibold uppercase text-slate-800">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</p>
          <p className="font-medium">Độc lập – Tự do – Hạnh phúc</p>
          <p className="mt-1 italic" suppressHydrationWarning>Ngày in: {formatDate(new Date())}</p>
        </div>
      </div>
      <div className="mt-4 text-center">
        <h1 className="text-lg font-bold uppercase text-slate-900">{title}</h1>
        {subtitle && <p className="mt-0.5 text-xs text-slate-700">{subtitle}</p>}
      </div>
    </div>
  );
}

export function PrintSignatureBlock({
  roles,
  alwaysVisible = false,
}: {
  roles: Array<{ title: string; subtitle?: string }>;
  alwaysVisible?: boolean;
}) {
  return (
    <div
      className={
        alwaysVisible
          ? "print-break-inside-avoid mt-8 grid gap-4 text-center"
          : "print-only print-break-inside-avoid mt-8 grid gap-4 text-center"
      }
      style={{ gridTemplateColumns: `repeat(${roles.length}, minmax(0, 1fr))` }}
    >
      {roles.map((r, i) => (
        <div key={i} className="flex flex-col items-center">
          <p className="text-xs font-bold uppercase text-slate-900">{r.title}</p>
          <p className="text-[10px] italic text-slate-600">{r.subtitle ?? "(Ký, ghi rõ họ tên)"}</p>
          <div className="h-20" />
          <div className="w-36 border-t border-dotted border-slate-400" />
        </div>
      ))}
    </div>
  );
}
