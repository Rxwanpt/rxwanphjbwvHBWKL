"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  Users,
  ClipboardCheck,
  Award,
  TrendingUp,
  Scale,
  Coins,
  Settings,
  Menu,
  X,
  CloudOff,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import { NAV_ITEMS } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { PeriodPicker } from "@/components/shared/period-picker";
import { PeriodProvider, usePeriod } from "@/components/shared/period-context";
import { AutoBackupBar } from "@/components/shared/auto-backup-bar";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  LayoutDashboard,
  Users,
  ClipboardCheck,
  Award,
  TrendingUp,
  Scale,
  Coins,
  Settings,
};

const GROUP_LABELS: Record<string, string | null> = {
  main: null,
  workshop: "Tay nghề",
  performance: "Hiệu suất & Thưởng",
  system: "Hệ thống",
};

const PERIOD_ROUTES = ["/dashboard", "/kpi", "/labor", "/bonus"];

interface AppShellProps {
  user: SessionUser;
  companyName?: string;
  openWarningsCount: number;
  children: React.ReactNode;
}

export function AppShell(props: AppShellProps) {
  return (
    <PeriodProvider>
      <AppShellInner {...props} />
    </PeriodProvider>
  );
}

function AppShellInner({ user, openWarningsCount, children }: AppShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const { year, month, locked, setLocked, setPeriod } = usePeriod();

  useEffect(() => {
    setIsOffline(!navigator.onLine);
    const onOffline = () => setIsOffline(true);
    const onOnline = () => setIsOffline(false);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  useEffect(() => {
    setLocked(undefined);
  }, [pathname, setLocked]);

  const showPeriodPicker = PERIOD_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));

  const visibleItems = NAV_ITEMS.filter((item) => item.visible(user.role));
  const groups = ["main", "workshop", "performance", "system"] as const;
  const mobileBottomItems = visibleItems.filter((i) => i.mobilePrimary).slice(0, 4);
  const currentNav = visibleItems.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
  const headerTitle = pathname.startsWith("/jd")
    ? "Mô tả công việc"
    : (currentNav?.label ?? "Ô tô Đông Nam");

  const renderNavLinks = (onNavigate?: () => void) => (
    <nav className="flex-1 overflow-y-auto px-3 py-4">
      {groups.map((g, gIdx) => {
        const items = visibleItems.filter((i) => i.group === g);
        if (items.length === 0) return null;
        const label = GROUP_LABELS[g];
        return (
          <div key={g} className={cn("space-y-0.5", gIdx > 0 && "mt-4")}>
            {label && (
              <p className="px-2.5 pb-1 text-[11px] font-medium text-slate-400">{label}</p>
            )}
            {items.map((item) => {
              const Icon = ICONS[item.icon] ?? LayoutDashboard;
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const showWarnBadge = item.href === "/settings" && openWarningsCount > 0;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13.5px] transition-colors",
                    active
                      ? "bg-[#EEF0FA] font-semibold text-[#1E1B6B]"
                      : "font-medium text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
                  )}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className={cn("h-4 w-4 shrink-0", active ? "text-[#22206E]" : "text-slate-400")} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {showWarnBadge && (
                    <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-amber-800 ring-1 ring-inset ring-amber-200/80">
                      {openWarningsCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop Sidebar — clean minimal navigation */}
      <aside className="no-print hidden w-60 shrink-0 flex-col border-r border-slate-200/85 bg-white lg:sticky lg:top-0 lg:flex lg:h-screen">
        {renderNavLinks()}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px]" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 flex w-64 max-w-[82vw] flex-col border-r border-slate-200 bg-white shadow-xl">
            <div className="flex h-12 items-center justify-between border-b border-slate-100 px-4">
              <span className="text-sm font-semibold text-slate-800">Danh mục</span>
              <button onClick={() => setMobileOpen(false)} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavLinks(() => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-slate-200/80 bg-white/90 px-3 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Mở menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="truncate text-[15px] font-semibold text-slate-900 sm:text-base">{headerTitle}</h1>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isOffline && (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700"
                title="Mất kết nối mạng"
              >
                <CloudOff className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden md:inline">Mất mạng</span>
              </span>
            )}
            {showPeriodPicker && (
              <PeriodPicker
                year={year}
                month={month}
                locked={locked}
                compact
                onChange={(y, m) => {
                  void setPeriod(y, m);
                }}
              />
            )}
            <AutoBackupBar />
          </div>
        </header>

        {/* Page Content */}
        <main className="mx-auto w-full max-w-[1380px] flex-1 px-4 py-5 pb-20 lg:px-6 lg:py-5 lg:pb-8">{children}</main>

        {/* Mobile Bottom Nav */}
        <nav className="no-print fixed bottom-0 left-0 right-0 z-30 flex h-14 items-center justify-around border-t border-slate-200 bg-white/95 backdrop-blur lg:hidden">
          {mobileBottomItems.map((item) => {
            const Icon = ICONS[item.icon] ?? LayoutDashboard;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium",
                  active ? "text-[#22206E]" : "text-slate-500"
                )}
              >
                <Icon className="h-4 w-4" />
                <span>{item.shortLabel ?? item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium text-slate-500"
          >
            <Menu className="h-4 w-4" />
            <span>Thêm</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
