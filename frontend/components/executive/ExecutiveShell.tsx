"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Building2,
  ClipboardCheck,
  Crown,
  FileBarChart2,
  LayoutDashboard,
  Loader2,
  LogOut,
  Package,
  RefreshCw,
  ShieldAlert,
  ShoppingBag,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { dashboardsService, type ExecutiveDash } from "@/lib/dashboards.service";
import { Button } from "../ui/button";
import { cn } from "@/lib/utils";

const EXEC_NAV = [
  { label: "Overview", href: "/dashboard/executive", icon: LayoutDashboard, exact: true },
  { label: "Finance", href: "/dashboard/executive/finance", icon: Wallet },
  { label: "Branches", href: "/dashboard/executive/branches", icon: Building2 },
  { label: "Sales & POS", href: "/dashboard/executive/sales", icon: TrendingUp },
  { label: "Inventory", href: "/dashboard/executive/inventory", icon: Package },
  { label: "Procurement", href: "/dashboard/executive/procurement", icon: ShoppingBag },
  { label: "Approvals", href: "/dashboard/executive/approvals", icon: ClipboardCheck },
  { label: "Risk & Audit", href: "/dashboard/executive/risks", icon: ShieldAlert },
  { label: "Workforce", href: "/dashboard/executive/workforce", icon: Users },
  { label: "Reports", href: "/dashboard/executive/reports", icon: FileBarChart2 },
];

const money = (value: number) =>
  new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency: "KES",
    maximumFractionDigits: 0,
  }).format(value);

const count = (value: number) => new Intl.NumberFormat("en-KE").format(value);

function ShellStat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-card px-3.5 py-2.5">
      <div className="truncate text-xs font-medium text-muted-foreground">
        {label}
      </div>
      <div className="mt-0.5 truncate text-sm font-semibold tabular-nums text-foreground">{value}</div>
      {detail && <div className="mt-0.5 truncate text-xs text-muted-foreground">{detail}</div>}
    </div>
  );
}

export function ExecutiveShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [data, setData] = useState<ExecutiveDash | null>(null);
  const [loading, setLoading] = useState(false);

  const inExecutiveArea = pathname?.startsWith("/dashboard/executive") ?? false;

  const signOut = () => {
    logout();
    router.replace("/auth/login");
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await dashboardsService.executive());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load executive summary");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (inExecutiveArea) return;
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [inExecutiveArea, load]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6 lg:px-8">
          <Link
            href="/dashboard/executive"
            className="flex min-w-0 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Executive home"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Crown className="h-4.5 w-4.5" strokeWidth={1.8} />
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-sm font-semibold tracking-wide text-foreground">
                SWIFT
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                Executive Office
              </span>
            </span>
          </Link>

          <div className="ml-auto flex items-center gap-3 sm:gap-4">
            <div className="hidden text-right sm:block">
              <div className="max-w-48 truncate text-sm font-medium text-foreground">
                {user?.name ?? "Executive"}
              </div>
              <div className="text-xs text-muted-foreground">
                Chief Executive Officer
              </div>
            </div>
            {!inExecutiveArea && (
              <Button size="sm" variant="outline" onClick={load} disabled={loading}>
                {loading ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-1.5 h-4 w-4" />
                )}
                Refresh
              </Button>
            )}
            <button
              type="button"
              onClick={signOut}
              className="flex h-9 items-center gap-2 rounded-lg border border-border bg-background px-3 text-xs font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>

        {inExecutiveArea && (
          <nav
            aria-label="Executive navigation"
            className="mx-auto flex max-w-7xl gap-1 overflow-x-auto border-t border-border/70 px-4 py-2 sm:px-6 lg:px-8"
          >
            {EXEC_NAV.map((item) => {
              const Icon = item.icon;
              const active = item.exact
                ? pathname === item.href
                : pathname?.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-lg border-b-2 px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-primary bg-accent text-accent-foreground"
                      : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        )}
      </header>

      {!inExecutiveArea && data && (
        <section className="border-b border-border bg-card/60">
          <div className="mx-auto grid max-w-7xl grid-cols-2 gap-3 px-4 py-4 sm:px-6 lg:grid-cols-6 lg:px-8">
            <ShellStat
              label="Sales (MTD)"
              value={money(data.sales.monthToDate.total)}
              detail={
                data.sales.growthPct == null
                  ? "No prior period"
                  : `${data.sales.growthPct >= 0 ? "+" : "−"}${Math.abs(data.sales.growthPct)}% vs last month`
              }
            />
            <ShellStat
              label="Sales today"
              value={money(data.sales.today.total)}
              detail={`${count(data.sales.today.count)} invoices`}
            />
            <ShellStat
              label="Collected this month"
              value={money(data.cashflow.collectedThisMonth)}
              detail="Customer payments"
            />
            <ShellStat
              label="Receivables overdue"
              value={money(data.receivables.overdue)}
              detail={`${count(data.receivables.overdueCount)} overdue`}
            />
            <ShellStat
              label="Open approvals"
              value={count(data.pendingApprovalCount)}
              detail={`${money(data.expenses.pendingAmount)} pending`}
            />
            <ShellStat
              label="Stock alerts"
              value={count(data.inventory.lowStock + data.inventory.outOfStock)}
              detail={`${money(data.inventory.value)} on hand`}
            />
          </div>
        </section>
      )}
      <div className="min-h-[calc(100vh-4rem)]">{children}</div>
    </div>
  );
}
