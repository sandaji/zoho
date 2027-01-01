"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowRight,
  Banknote,
  BookOpen,
  FileSpreadsheet,
  Receipt,
  RefreshCw,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { KpiCard, RatioBar, SectionCard } from "@/components/dashboard/metrics-primitives";
import { dashboardsService, type ExecutiveDash } from "@/lib/dashboards.service";
import { ErrorPanel, LoadingPanel, StaleNotice } from "@/components/executive/load-state";
import { plural } from "@/lib/plural";

const kes = (n: number) => `KSh ${Math.round(n || 0).toLocaleString("en-KE")}`;

const FINANCE_DRILLDOWNS = [
  {
    title: "Profit & Loss Statement",
    desc: "Revenue, cost of sales, gross margin, and operating profit.",
    href: "/dashboard/finance/reports/pnl",
    icon: TrendingUp,
  },
  {
    title: "Balance Sheet",
    desc: "Assets, liabilities, and equity snapshot across accounts.",
    href: "/dashboard/finance/reports/balance-sheet",
    icon: FileSpreadsheet,
  },
  {
    title: "Cash Flow Statement",
    desc: "Operating, investing, and financing cash movement.",
    href: "/dashboard/finance/reports/cash-flow",
    icon: Banknote,
  },
  {
    title: "Receivables Aging",
    desc: "Customer balances by how long they have been outstanding.",
    href: "/dashboard/finance/aging",
    icon: Wallet,
  },
  {
    title: "General Ledger",
    desc: "Inspect posted journal headers, lines, and source documents.",
    href: "/dashboard/finance/gl",
    icon: BookOpen,
  },
  {
    title: "Budgets & Controls",
    desc: "Review fiscal year budget allocations and finance settings.",
    href: "/dashboard/finance/settings",
    icon: Receipt,
  },
];

export default function ExecutiveFinancePage() {
  const [data, setData] = useState<ExecutiveDash | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await dashboardsService.executive());
      setError(null);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not load financial summary";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(id);
  }, [load]);

  if (loading && !data) return <LoadingPanel label="Loading financial summary" />;
  if (!data) {
    return (
      <ErrorPanel
        title="Financial figures are unavailable"
        message={error}
        onRetry={load}
        loading={loading}
      />
    );
  }

  const arPct =
    data && data.receivables.outstanding > 0
      ? (data.receivables.overdue / data.receivables.outstanding) * 100
      : 0;
  const apPct =
    data && data.payables.outstanding > 0
      ? (data.payables.overdue / data.payables.outstanding) * 100
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Executive Suite / Finance
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Financial Performance
          </h1>
          <p className="text-sm text-muted-foreground">
            Consolidated revenue, collections, receivables, payables, and drill-downs to the authoritative ledger.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={load} disabled={loading}>
          <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {error && <StaleNotice />}

      {/* Distinction notice per blueprint Section 5 */}
      <div className="rounded-lg border border-info-border bg-info-muted/60 px-4 py-2.5 text-xs text-info-strong">
        <strong>Accounting note:</strong> Invoiced net sales and cash collections are reported separately from the authoritative Finance module—never derived from a single POS total.
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Net sales (MTD)"
          value={kes(data?.sales.monthToDate.total ?? 0)}
          sub={plural(data?.sales.monthToDate.count ?? 0, "invoice")}
          icon={<TrendingUp className="h-4 w-4" />}
          tone={
            data?.sales.growthPct == null
              ? "default"
              : data.sales.growthPct >= 0
                ? "good"
                : "bad"
          }
        />
        <KpiCard
          label="Cash collected (MTD)"
          value={kes(data?.cashflow.collectedThisMonth ?? 0)}
          sub="Recorded inflows"
          icon={<Banknote className="h-4 w-4" />}
          tone="good"
        />
        <KpiCard
          label="Pending expenses"
          value={String(data?.expenses.pendingCount ?? 0)}
          sub={kes(data?.expenses.pendingAmount ?? 0)}
          icon={<Receipt className="h-4 w-4" />}
          tone={(data?.expenses.pendingCount ?? 0) > 0 ? "warn" : "default"}
          href="/dashboard/approvals"
        />
        <KpiCard
          label="Inventory value (cost)"
          value={kes(data?.inventory.value ?? 0)}
          sub="Stock valuation basis"
          icon={<FileSpreadsheet className="h-4 w-4" />}
          tone="info"
          href="/dashboard/executive/inventory"
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <SectionCard
          title="Accounts Receivable"
          description="Customer balances owed to the organization"
          icon={<Wallet className="h-4 w-4 text-success-strong" />}
          actionHref="/dashboard/finance/aging"
          actionLabel="Open aging"
        >
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold tabular-nums">
              {kes(data?.receivables.outstanding ?? 0)}
            </span>
            <Badge
              variant="outline"
              className={
                (data?.receivables.overdue ?? 0) > 0
                  ? "border-destructive-border bg-destructive-muted text-destructive-strong"
                  : "border-success-border bg-success-muted text-success-strong"
              }
            >
              {data?.receivables.overdueCount ?? 0} overdue
            </Badge>
          </div>
          <RatioBar
            ratio={arPct}
            tone={(data?.receivables.overdue ?? 0) > 0 ? "bad" : "good"}
            leftLabel={`Overdue: ${kes(data?.receivables.overdue ?? 0)}`}
            rightLabel={`${Math.round(arPct)}% of total`}
          />
        </SectionCard>

        <SectionCard
          title="Accounts Payable"
          description="Outstanding supplier obligations"
          icon={<Wallet className="h-4 w-4 text-warning-strong" />}
          actionHref="/dashboard/finance/ap"
          actionLabel="Open payables"
        >
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold tabular-nums">
              {kes(data?.payables.outstanding ?? 0)}
            </span>
            <Badge
              variant="outline"
              className={
                (data?.payables.overdue ?? 0) > 0
                  ? "border-destructive-border bg-destructive-muted text-destructive-strong"
                  : "border-success-border bg-success-muted text-success-strong"
              }
            >
              {data?.payables.overdueCount ?? 0} overdue
            </Badge>
          </div>
          <RatioBar
            ratio={apPct}
            tone={(data?.payables.overdue ?? 0) > 0 ? "warn" : "good"}
            leftLabel={`Overdue: ${kes(data?.payables.overdue ?? 0)}`}
            rightLabel={`${Math.round(apPct)}% of total`}
          />
        </SectionCard>
      </div>

      {/* Authoritative Drill-downs */}
      <div>
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Financial Statements &amp; Ledger Drill-Downs
        </h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FINANCE_DRILLDOWNS.map((item) => {
            const Icon = item.icon;
            return (
              <Link key={item.href} href={item.href} className="group">
                <Card className="h-full border-border/80 bg-card shadow-xs transition-all hover:border-primary/40 hover:shadow-sm">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Icon className="h-4 w-4" />
                      </span>
                      <ArrowRight className="h-4 w-4 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                    </div>
                    <CardTitle className="pt-2 text-base">{item.title}</CardTitle>
                    <CardDescription className="text-xs">{item.desc}</CardDescription>
                  </CardHeader>
                  <CardContent />
                </Card>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
