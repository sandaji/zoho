"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  Briefcase,
  ClipboardCheck,
  Loader2,
  Package,
  Receipt,
  RefreshCw,
  TrendingUp,
  Trophy,
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { KpiCard, SectionCard } from "@/components/dashboard/metrics-primitives";
import { dashboardsService, type SalesDash } from "@/lib/dashboards.service";
import { crmService, type CrmDashboardData } from "@/lib/crm.service";

const kes = (n: number) => `KSh ${Math.round(n || 0).toLocaleString("en-KE")}`;
const kesShort = (n: number) => {
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(Math.round(n));
};

/** "1 invoice", "2 invoices" */
const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en-KE")} ${count === 1 ? one : many}`;

// Dates come as YYYY-MM-DD. Parsing them as local dates avoids a one-day shift.
const localDate = (iso: string) => new Date(`${iso}T00:00:00`);
const dayShort = (iso: string) =>
  localDate(iso).toLocaleDateString("en-KE", { day: "numeric", month: "short" });
const dayLong = (iso: string) =>
  localDate(iso).toLocaleDateString("en-KE", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

interface RankedItem {
  id: string;
  name: string;
  detail: string;
  value: number;
}

/** A ranked list where each row also shows its share of the top row. */
function RankedList({ items, empty }: { items: RankedItem[]; empty: string }) {
  if (items.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  }
  const top = Math.max(...items.map((item) => item.value), 0);

  return (
    <ol className="divide-y divide-border/70">
      {items.map((item, index) => {
        const share = top > 0 ? Math.max(2, Math.round((item.value / top) * 100)) : 0;
        return (
          <li key={item.id} className="py-2.5 text-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <div className="truncate font-medium">{item.name}</div>
                  <div className="text-xs text-muted-foreground">{item.detail}</div>
                </div>
              </div>
              <span className="shrink-0 font-semibold tabular-nums">{kes(item.value)}</span>
            </div>
            <div className="ml-[34px] mt-1.5 h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div
                className="h-full rounded-full bg-primary/60 transition-[width] duration-500 motion-reduce:transition-none"
                style={{ width: `${share}%` }}
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function ExecutiveSalesPage() {
  const [sales, setSales] = useState<SalesDash | null>(null);
  const [crm, setCrm] = useState<CrmDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, c] = await Promise.allSettled([
        dashboardsService.sales(),
        crmService.dashboard(),
      ]);
      if (s.status === "fulfilled") {
        setSales(s.value);
        setLoadError(null);
      } else {
        const message = s.reason instanceof Error ? s.reason.message : "Could not load sales dashboard";
        setLoadError(message);
        toast.error(message);
      }
      // CRM figures are optional: the page works without them
      if (c.status === "fulfilled") setCrm(c.value);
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

  if (loading && !sales) {
    return (
      <div
        role="status"
        aria-label="Loading sales dashboard"
        className="flex min-h-[40vh] items-center justify-center text-muted-foreground"
      >
        <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
      </div>
    );
  }

  // Without data, say so. Showing KSh 0 everywhere would look like zero sales.
  if (!sales) {
    return (
      <div className="mx-auto flex min-h-[40vh] max-w-md flex-col items-center justify-center gap-3 text-center">
        <AlertCircle className="h-8 w-8 text-destructive" aria-hidden="true" />
        <div>
          <h2 className="text-lg font-semibold">Sales figures are unavailable</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {loadError ?? "Something went wrong while loading the dashboard."}
          </p>
        </div>
        <Button size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Try again
        </Button>
      </div>
    );
  }

  const chartData = sales.daily.map((x) => ({
    label: dayShort(x.date),
    date: x.date,
    total: x.total,
  }));
  const hasSales = chartData.some((point) => point.total !== 0);
  const pendingApprovals = sales.pendingApprovals.reduce((sum, item) => sum + item.count, 0);
  const updatedAt = new Date(sales.generatedAt).toLocaleTimeString("en-KE", {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Executive Suite / Sales &amp; POS
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Sales &amp; POS Intelligence
          </h1>
          <p className="text-sm text-muted-foreground">
            Consolidated sales trend, top performers, CRM pipeline value, and overdue exceptions.
            <span className="ml-1 whitespace-nowrap">Updated {updatedAt}.</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" asChild>
            <Link href="/dashboard/pos/history">
              POS history <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link href="/dashboard/crm/pipeline">
              CRM pipeline <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button size="sm" variant="outline" onClick={load} disabled={loading}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* A failed refresh keeps the last good figures on screen, with a notice */}
      {loadError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-md border border-warning-border bg-warning-muted px-4 py-2.5 text-sm text-warning-strong"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          The last refresh failed, so these figures may be out of date.
        </div>
      )}

      {pendingApprovals > 0 && (
        <Link
          href="/dashboard/executive/approvals"
          className="flex items-center justify-between gap-3 rounded-md border border-border bg-card px-4 py-2.5 text-sm transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 text-primary" aria-hidden="true" />
            {plural(pendingApprovals, "sales item")} waiting for approval
          </span>
          <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        </Link>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Net sales today"
          value={kes(sales.today.total)}
          sub={plural(sales.today.count, "invoice")}
          icon={<TrendingUp className="h-4 w-4" />}
          tone="good"
        />
        <KpiCard
          label="Net sales MTD"
          value={kes(sales.monthToDate.total)}
          sub={plural(sales.monthToDate.count, "invoice")}
          icon={<Banknote className="h-4 w-4" />}
          tone="info"
        />
        <KpiCard
          label="Refunds MTD"
          value={kes(sales.monthToDate.refunds)}
          icon={<Receipt className="h-4 w-4" />}
          tone={sales.monthToDate.refunds > 0 ? "warn" : "default"}
        />
        <KpiCard
          label="Overdue receivables"
          value={kes(sales.overdueReceivables.amount)}
          sub={`${plural(sales.overdueReceivables.count, "overdue invoice")}`}
          icon={<Wallet className="h-4 w-4" />}
          tone={sales.overdueReceivables.amount > 0 ? "bad" : "good"}
          href="/dashboard/finance/aging"
        />
      </div>

      {crm && (
        <div className="grid gap-3 sm:grid-cols-3">
          <KpiCard
            label="Open CRM pipeline"
            value={kes(crm.openValue)}
            sub={`Weighted: ${kes(crm.weightedValue)}`}
            icon={<Briefcase className="h-4 w-4" />}
            tone="info"
            href="/dashboard/crm/pipeline"
          />
          <KpiCard
            label="Deals won this month"
            value={kes(crm.wonThisMonth.value)}
            sub={`${plural(crm.wonThisMonth.count, "deal")} · ${crm.winRate}% win rate`}
            icon={<Trophy className="h-4 w-4" />}
            tone="good"
          />
          <KpiCard
            label="Active leads"
            value={crm.leads.total.toLocaleString("en-KE")}
            sub={`Conversion rate: ${crm.leads.conversionRate}%`}
            icon={<TrendingUp className="h-4 w-4" />}
            tone="default"
          />
        </div>
      )}

      <SectionCard
        title={`Last ${chartData.length || 14} days revenue trend`}
        description="Daily net invoiced sales"
        icon={<TrendingUp className="h-4 w-4 text-primary" />}
      >
        <div
          role="img"
          aria-label={
            hasSales
              ? `Daily net sales over the last ${chartData.length} days. Today: ${kes(sales.today.total)}. Month to date: ${kes(sales.monthToDate.total)}.`
              : "No sales recorded in this period."
          }
          className="relative h-64 w-full"
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
              <defs>
                <linearGradient id="execSalesGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11 }}
                interval="preserveStartEnd"
                minTickGap={24}
                className="fill-muted-foreground"
              />
              <YAxis
                tickFormatter={kesShort}
                tick={{ fontSize: 11 }}
                width={54}
                className="fill-muted-foreground"
              />
              <Tooltip
                labelFormatter={(_, payload) => {
                  const date = payload?.[0]?.payload?.date;
                  return date ? dayLong(date) : "";
                }}
                formatter={(val) => [kes(Number(val)), "Net sales"]}
                contentStyle={{
                  borderRadius: "0.5rem",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--card)",
                  color: "var(--foreground)",
                  fontSize: "12px",
                }}
              />
              <Area
                type="monotone"
                dataKey="total"
                stroke="var(--chart-1)"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#execSalesGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
          {!hasSales && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <p className="rounded-md bg-card/90 px-3 py-1.5 text-sm text-muted-foreground">
                No sales recorded in this period.
              </p>
            </div>
          )}
        </div>
      </SectionCard>

      <div className="grid gap-4 md:grid-cols-2">
        <SectionCard title="Top sellers (month)" icon={<Trophy className="h-4 w-4 text-warning-strong" />}>
          <RankedList
            empty="No seller data yet."
            items={sales.topSellers.map((s) => ({
              id: s.userId,
              name: s.name,
              detail: plural(s.documents, "document"),
              value: s.revenue,
            }))}
          />
        </SectionCard>

        <SectionCard title="Top products (month)" icon={<Package className="h-4 w-4 text-primary" />}>
          <RankedList
            empty="No product sales yet."
            items={sales.topProducts.map((p) => ({
              id: p.productId,
              name: p.name,
              detail: `${plural(p.units, "unit")} sold`,
              value: p.revenue,
            }))}
          />
        </SectionCard>
      </div>
    </div>
  );
}
