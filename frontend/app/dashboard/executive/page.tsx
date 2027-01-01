"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  Building2,
  ClipboardCheck,
  Package,
  Receipt,
  RefreshCw,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { KpiCard, RatioBar, SectionCard } from "@/components/dashboard/metrics-primitives";
import {
  dashboardsService,
  ENTITY_LABELS,
  type ExecutiveDash,
} from "@/lib/dashboards.service";
import { cn } from "@/lib/utils";
import { ErrorPanel, StaleNotice } from "@/components/executive/load-state";
import { plural } from "@/lib/plural";

const kes = (n: number) => `KSh ${Math.round(n || 0).toLocaleString("en-KE")}`;
const kesShort = (n: number) => {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(Math.round(n));
};

function OverviewSkeleton() {
  return (
    <div className="animate-pulse space-y-5">
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="h-48 rounded-xl bg-muted lg:col-span-6" />
        <div className="grid grid-cols-2 gap-3 lg:col-span-6">
          <div className="h-[88px] rounded-xl bg-muted" />
          <div className="h-[88px] rounded-xl bg-muted" />
          <div className="h-[88px] rounded-xl bg-muted" />
          <div className="h-[88px] rounded-xl bg-muted" />
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="h-32 rounded-xl bg-muted" />
        <div className="h-32 rounded-xl bg-muted" />
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="h-64 rounded-xl bg-muted lg:col-span-7" />
        <div className="h-64 rounded-xl bg-muted lg:col-span-5" />
      </div>
    </div>
  );
}

export default function ExecutiveOverviewPage() {
  const [d, setD] = useState<ExecutiveDash | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setD(await dashboardsService.executive());
      setError(null);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not load executive overview";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void dashboardsService
      .executive()
      .then((res) => {
        if (cancelled) return;
        setD(res);
        setError(null);
      })
      .catch((e) => {
        if (cancelled) return;
        const message = e instanceof Error ? e.message : "Could not load executive overview";
        setError(message);
        toast.error(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!d) {
    // A failed first load used to leave the skeleton up forever, with no way to retry
    return loading ? (
      <OverviewSkeleton />
    ) : (
      <ErrorPanel
        title="The executive overview could not be loaded"
        message={error}
        onRetry={load}
        loading={loading}
      />
    );
  }

  const g = d.sales.growthPct;
  const critical = (d.auditFindings.CRITICAL ?? 0) + (d.auditFindings.HIGH ?? 0);
  const arOverduePct =
    d.receivables.outstanding > 0 ? (d.receivables.overdue / d.receivables.outstanding) * 100 : 0;
  const apOverduePct =
    d.payables.outstanding > 0 ? (d.payables.overdue / d.payables.outstanding) * 100 : 0;
  const branchTotal = d.branches.reduce((s, b) => s + b.revenue, 0);

  return (
    <div className="space-y-6">
      {/* Status strip */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Executive Suite / Overview
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Executive Overview
          </h1>
          <p className="text-sm text-muted-foreground">
            Consolidated organization performance, exceptions, and decisions awaiting your review.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-border bg-card px-3 py-1 text-xs tabular-nums text-muted-foreground shadow-xs">
            Updated{" "}
            {new Date(d.generatedAt).toLocaleTimeString("en-KE", {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
          <Button size="sm" variant="outline" onClick={load} disabled={loading}>
            <RefreshCw className={cn("mr-1.5 h-4 w-4", loading && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>

      {error && <StaleNotice />}

      {/* Row 1: North-Star Hero Band */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="border-primary/25 bg-gradient-to-br from-primary to-primary/85 text-primary-foreground shadow-sm lg:col-span-6">
          <CardContent className="flex h-full flex-col justify-between gap-6 p-6">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-primary-foreground/80">
                  Net sales this month
                </span>
                {g !== null && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                      g >= 0
                        ? "border-success-border bg-success-muted text-success-strong"
                        : "border-destructive-border bg-destructive-muted text-destructive-strong",
                    )}
                  >
                    {g >= 0 ? (
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDownRight className="h-3.5 w-3.5" />
                    )}
                    {Math.abs(g)}% vs last month
                  </span>
                )}
              </div>
              <div className="mt-3 text-4xl font-bold tracking-tight tabular-nums sm:text-5xl">
                {kes(d.sales.monthToDate.total)}
              </div>
              <p className="mt-2 text-xs text-primary-foreground/75">
                {g === null
                  ? "No prior month data to compare"
                  : `Previous period: ${kes(d.sales.previousMonthSamePeriod)} · ${plural(d.sales.monthToDate.count, "invoice")} MTD`}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-primary-foreground/15 pt-4 text-sm">
              <div>
                <span className="text-xs uppercase tracking-wide text-primary-foreground/70">
                  Today&apos;s net sales
                </span>
                <div className="font-semibold tabular-nums">{kes(d.sales.today.total)}</div>
              </div>
              <div className="text-right">
                <span className="text-xs uppercase tracking-wide text-primary-foreground/70">
                  Invoices today
                </span>
                <div className="font-semibold tabular-nums">{d.sales.today.count}</div>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-3 sm:grid-cols-2 lg:col-span-6">
          <KpiCard
            label="Collected MTD"
            value={kes(d.cashflow.collectedThisMonth)}
            sub="Cash inflows recorded"
            icon={<Banknote className="h-4 w-4" />}
            tone="good"
            href="/dashboard/executive/finance"
          />
          <KpiCard
            label="Stock value (cost)"
            value={kes(d.inventory.value)}
            sub={`${d.inventory.lowStock} low · ${d.inventory.outOfStock} out`}
            icon={<Package className="h-4 w-4" />}
            tone={d.inventory.outOfStock > 0 ? "warn" : "default"}
            href="/dashboard/executive/inventory"
          />
          <KpiCard
            label="Expenses pending"
            value={String(d.expenses.pendingCount)}
            sub={kes(d.expenses.pendingAmount)}
            icon={<Receipt className="h-4 w-4" />}
            tone={d.expenses.pendingCount > 0 ? "warn" : "default"}
            href="/dashboard/executive/approvals"
          />
          <KpiCard
            label="High / critical findings"
            value={String(critical)}
            sub={critical > 0 ? "Open audit risks" : "No critical issues"}
            icon={<ShieldAlert className="h-4 w-4" />}
            tone={critical > 0 ? "bad" : "good"}
            href="/dashboard/executive/risks"
          />
        </div>
      </div>

      {/* Row 2: Working Capital Pair */}
      <div className="grid gap-4 md:grid-cols-2">
        <SectionCard
          title="Receivables"
          icon={<Wallet className="h-4 w-4 text-success-strong" />}
          actionHref="/dashboard/finance/aging"
          actionLabel="View aging"
        >
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold tabular-nums">
              {kes(d.receivables.outstanding)}
            </span>
            <Badge
              variant="outline"
              className={
                d.receivables.overdue > 0
                  ? "border-destructive-border bg-destructive-muted text-destructive-strong"
                  : "border-success-border bg-success-muted text-success-strong"
              }
            >
              {d.receivables.overdueCount} overdue
            </Badge>
          </div>
          <RatioBar
            ratio={arOverduePct}
            tone={d.receivables.overdue > 0 ? "bad" : "good"}
            leftLabel={`Overdue: ${kes(d.receivables.overdue)}`}
            rightLabel={`${Math.round(arOverduePct)}% of total`}
          />
        </SectionCard>

        <SectionCard
          title="Payables"
          icon={<Wallet className="h-4 w-4 text-warning-strong" />}
          actionHref="/dashboard/finance/ap"
          actionLabel="View payables"
        >
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold tabular-nums">
              {kes(d.payables.outstanding)}
            </span>
            <Badge
              variant="outline"
              className={
                d.payables.overdue > 0
                  ? "border-destructive-border bg-destructive-muted text-destructive-strong"
                  : "border-success-border bg-success-muted text-success-strong"
              }
            >
              {d.payables.overdueCount} overdue
            </Badge>
          </div>
          <RatioBar
            ratio={apOverduePct}
            tone={d.payables.overdue > 0 ? "warn" : "good"}
            leftLabel={`Overdue: ${kes(d.payables.overdue)}`}
            rightLabel={`${Math.round(apOverduePct)}% of total`}
          />
        </SectionCard>
      </div>

      {/* Row 3: Branch Chart + Approvals Queue */}
      <div className="grid gap-4 lg:grid-cols-12">
        <SectionCard
          title="Revenue by branch"
          description={branchTotal > 0 ? `Consolidated MTD: ${kes(branchTotal)}` : "Month to date"}
          icon={<Building2 className="h-4 w-4 text-primary" />}
          actionHref="/dashboard/executive/branches"
          actionLabel="Compare branches"
          className="lg:col-span-7"
        >
          {d.branches.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">No branch revenue yet.</p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={d.branches}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" />
                  <XAxis
                    type="number"
                    tickFormatter={kesShort}
                    tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                    axisLine={{ stroke: "var(--border)" }}
                    tickLine={{ stroke: "var(--border)" }}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={116}
                    tick={{ fill: "var(--foreground)", fontSize: 12 }}
                    axisLine={{ stroke: "var(--border)" }}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(val) => [kes(Number(val)), "Revenue"]}
                    contentStyle={{
                      borderRadius: "0.5rem",
                      border: "1px solid var(--border)",
                      backgroundColor: "var(--card)",
                      color: "var(--foreground)",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="revenue" fill="var(--chart-1)" radius={[0, 6, 6, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Waiting for approval"
          icon={<ClipboardCheck className="h-4 w-4 text-warning-strong" />}
          badge={d.pendingApprovalCount}
          actionHref="/dashboard/executive/approvals"
          actionLabel="Review queue"
          className="lg:col-span-5"
        >
          {!d.approvals.length ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <ClipboardCheck className="mb-2 h-8 w-8 text-success/60" />
              <p className="text-sm font-medium text-foreground">All caught up</p>
              <p className="text-xs text-muted-foreground">No approvals waiting right now.</p>
            </div>
          ) : (
            <div className="divide-y divide-border/70">
              {d.approvals.map((r) => (
                <Link
                  key={r.entityType}
                  href="/dashboard/approvals"
                  className="group flex items-center justify-between gap-3 py-2.5 text-sm transition-colors hover:text-primary"
                >
                  <span className="truncate font-medium">
                    {ENTITY_LABELS[r.entityType] ?? r.entityType.replaceAll("_", " ")}
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    {r.amount > 0 && (
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {kes(r.amount)}
                      </span>
                    )}
                    <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                      {r.count}
                    </Badge>
                    <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
