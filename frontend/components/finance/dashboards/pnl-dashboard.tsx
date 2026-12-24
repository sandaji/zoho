"use client";

import { Fragment, useCallback, useMemo, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  cmpOf,
  compact,
  fetchPnlDashboard,
  ksh,
  pct,
  type PnlDashboard,
  type PnlLine,
} from "@/app/dashboard/finance/lib/dashboards";
import { AccountActivityDialog } from "./account-activity-dialog";
import { DashboardControls, defaultRange, type RangeState } from "./dashboard-controls";
import { AlertsPanel, AXIS_TICK, Delta, StatCard, TOOLTIP_STYLE, WaterfallChart } from "./shared";
import { useDashboardData } from "./use-dashboard-data";

const DIAGNOSIS: Record<PnlDashboard["diagnosis"], string> = {
  revenue: "This is mainly a revenue issue: sales explain most of the movement.",
  cogs: "This is mainly a cost-of-sales issue: the cost of goods sold explains most of the movement.",
  opex: "This is mainly an overhead issue: operating expenses explain most of the movement.",
  mixed: "Several things moved together and none of them dominates.",
  on_track: "Net income is in line with the comparison.",
};

const moneyTone = (n: number) => (n < 0 ? "text-destructive" : "");

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 7 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full" />
        ))}
      </div>
      <Skeleton className="h-[360px] w-full" />
      <Skeleton className="h-[420px] w-full" />
    </div>
  );
}

export default function PnlDashboardView() {
  const [range, setRange] = useState<RangeState>(defaultRange);
  const [branchId, setBranchId] = useState("");
  const [auto, setAuto] = useState(true);
  const [threshold, setThreshold] = useState("10");
  const [activityAccount, setActivityAccount] = useState<string | null>(null);

  const startMs = range.start.getTime();
  const endMs = range.end.getTime();
  const thresholdPct = Number(threshold);

  const fetcher = useCallback(
    () =>
      fetchPnlDashboard(
        { startDate: new Date(startMs), endDate: new Date(endMs), branchId: branchId || undefined },
        thresholdPct,
      ),
    [startMs, endMs, branchId, thresholdPct],
  );
  const { data, loading, refreshing, error, updatedAt, reload } = useDashboardData(fetcher, auto);

  const activityQuery = useMemo(
    () => ({ startDate: new Date(startMs), endDate: new Date(endMs), branchId: branchId || undefined }),
    [startMs, endMs, branchId],
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6">
      <div>
        <h1 className="text-2xl font-semibold">Profit &amp; Loss</h1>
        <p className="text-sm text-muted-foreground">
          What the business earned and spent, against budget and the previous period, with the entries behind every
          figure.
        </p>
      </div>

      <DashboardControls
        range={range}
        onRangeChange={setRange}
        branchId={branchId}
        onBranchChange={setBranchId}
        onRefresh={reload}
        refreshing={refreshing || loading}
        autoRefresh={auto}
        onAutoRefreshChange={setAuto}
        updatedAt={updatedAt}
        extra={
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Flag variances over</Label>
            <Select value={threshold} onValueChange={setThreshold}>
              <SelectTrigger className="h-8 w-[110px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["5", "10", "15", "25"].map((v) => (
                  <SelectItem key={v} value={v}>
                    {v}%
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        }
      />

      {error && (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {loading && !data ? (
        <DashboardSkeleton />
      ) : data ? (
        <div className={cn("space-y-6 transition-opacity", loading && "opacity-60")}>
          <PnlBody data={data} onOpenAccount={setActivityAccount} />
        </div>
      ) : null}

      <AccountActivityDialog
        accountId={activityAccount}
        query={activityQuery}
        onClose={() => setActivityAccount(null)}
      />
    </div>
  );
}

// ─── Body ────────────────────────────────────────────────────────────────────

type Compare = "budget" | "prior";

interface Row {
  key: string;
  label: string;
  actual: number;
  /** null when the comparison has no figure for this row */
  base: number | null;
  /** true when a higher figure is good for the business (revenue, profit) */
  better: boolean;
  kind: "section" | "line" | "group" | "total" | "subtotal";
  level: number;
  accountId?: string;
  groupKey?: string;
}

function PnlBody({
  data,
  onOpenAccount,
}: {
  data: PnlDashboard;
  onOpenAccount: (accountId: string) => void;
}) {
  const [chosen, setChosen] = useState<Compare>(data.hasBudget ? "budget" : "prior");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // Budget comparison only exists when the period has an approved budget.
  const compare: Compare = data.hasBudget ? chosen : "prior";
  const baseName = compare === "budget" ? "Budget" : "Previous period";

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const allGroups = data.sections.operatingExpenses.map((g) => g.category);
  const allOpen = allGroups.length > 0 && allGroups.every((g) => expanded.has(g));

  // ── Statement rows for the chosen comparison ──
  const rows = useMemo(() => {
    const out: Row[] = [];
    const baseOf = (l: { previous: number; budget: number | null }) =>
      compare === "budget" ? l.budget : l.previous;
    const tc = data.totals.current;
    const tb = compare === "budget" ? data.totals.budget : data.totals.previous;
    const t = (key: string) => ({ actual: tc[key] ?? 0, base: tb ? (tb[key] ?? 0) : null });
    const line = (l: PnlLine, better: boolean, level = 1): Row => ({
      key: l.accountId,
      label: `${l.code}  ${l.name}`,
      actual: l.amount,
      base: baseOf(l),
      better,
      kind: "line",
      level,
      accountId: l.accountId,
    });
    const section = (key: string, label: string) =>
      out.push({ key, label, actual: 0, base: null, better: true, kind: "section", level: 0 });

    section("s-revenue", "Revenue");
    data.sections.revenue.forEach((l) => out.push(line(l, true)));
    out.push({ key: "t-revenue", label: "Total revenue", ...t("revenue"), better: true, kind: "total", level: 0 });

    section("s-cogs", "Cost of goods sold");
    data.sections.cogs.forEach((l) => out.push(line(l, false)));
    out.push({ key: "t-cogs", label: "Total cost of goods sold", ...t("cogs"), better: false, kind: "total", level: 0 });

    out.push({ key: "st-gp", label: "Gross profit", ...t("grossProfit"), better: true, kind: "subtotal", level: 0 });

    section("s-opex", "Operating expenses");
    data.sections.operatingExpenses.forEach((g) => {
      out.push({
        key: `g-${g.category}`,
        label: g.category,
        actual: g.amount,
        base: baseOf(g),
        better: false,
        kind: "group",
        level: 1,
        groupKey: g.category,
      });
      if (expanded.has(g.category)) g.accounts.forEach((l) => out.push(line(l, false, 2)));
    });
    out.push({ key: "t-opex", label: "Total operating expenses", ...t("opex"), better: false, kind: "total", level: 0 });

    out.push({ key: "st-ebitda", label: "EBITDA", ...t("ebitda"), better: true, kind: "subtotal", level: 0 });

    if (data.sections.belowTheLine.length > 0) {
      data.sections.belowTheLine.forEach((l) => out.push(line(l, false)));
    }
    if (data.sections.otherIncome.length > 0) {
      data.sections.otherIncome.forEach((l) => out.push(line(l, true)));
    }
    out.push({ key: "st-net", label: "Net income", ...t("netIncome"), better: true, kind: "subtotal", level: 0 });
    return out;
  }, [data, compare, expanded]);

  const monthlyData = useMemo(
    () =>
      data.monthly.map((m) => ({
        label: m.label,
        "Cost of goods sold": m.cogs,
        "Operating expenses": m.opex,
        Profit: Math.max(0, m.netIncome),
        Revenue: m.revenue,
        "Net income": m.netIncome,
      })),
    [data.monthly],
  );

  const maxEffect = Math.max(1, ...data.drivers.map((d) => Math.abs(d.effect)));
  const unfavourable = data.netIncomeChange < 0;
  const recon = data.revenueReconciliation;
  const showRecon = Math.abs(recon.difference) >= Math.max(1000, Math.abs(recon.ledgerRevenue) * 0.01);

  return (
    <>
      <AlertsPanel alerts={data.alerts} onSelect={(a) => a.accountId && onOpenAccount(a.accountId)} />

      {/* Comparison choice */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {data.hasBudget
            ? "Compare the figures with:"
            : "There is no approved budget for this period, so figures are compared with the previous period."}
        </p>
        {data.hasBudget && (
          <div className="flex gap-1">
            <Button size="sm" variant={compare === "budget" ? "default" : "outline"} onClick={() => setChosen("budget")}>
              Budget
            </Button>
            <Button size="sm" variant={compare === "prior" ? "default" : "outline"} onClick={() => setChosen("prior")}>
              Previous period
            </Button>
          </div>
        )}
      </div>

      {/* Headline metrics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {data.kpis.map((k) => {
          const c = compare === "budget" && k.vsBudget ? k.vsBudget : k.vsPrevious;
          const baseValue = compare === "budget" && k.budget !== null ? k.budget : k.previous;
          const fmt = (n: number) => (k.unit === "percent" ? pct(n) : ksh(n));
          return (
            <StatCard
              key={k.key}
              title={k.label}
              value={fmt(k.current)}
              tone={(k.key === "netIncome" || k.key === "netMargin") && k.current < 0 ? "danger" : "default"}
              delta={<Delta cmp={c} unit={k.unit === "percent" ? "pts" : "pct"} label={`vs ${baseName.toLowerCase()}`} />}
              hint={`${compare === "budget" && k.budget !== null ? "Budget" : "Previous"} ${fmt(baseValue)}`}
            />
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Bridge */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">From revenue to net income</CardTitle>
            <p className="text-xs text-muted-foreground">
              Shows at a glance whether a thin margin comes from selling less, paying more for goods, or overheads.
            </p>
          </CardHeader>
          <CardContent>
            <WaterfallChart items={data.bridge.map((b) => ({ label: b.label, value: b.value, kind: b.kind }))} />
          </CardContent>
        </Card>

        {/* What changed */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">
              What changed {data.comparisonBasis === "budget" ? "against budget" : "since the previous period"}
            </CardTitle>
            <p className={cn("text-sm font-semibold tabular-nums", unfavourable ? "text-destructive" : "text-success")}>
              Net income is {ksh(Math.abs(data.netIncomeChange))} {unfavourable ? "lower" : "higher"}
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.drivers.map((d) => (
              <div key={d.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span>{d.label}</span>
                  <span className={cn("font-medium tabular-nums", d.effect < 0 ? "text-destructive" : "text-success")}>
                    {d.effect > 0 ? "+" : ""}
                    {ksh(d.effect)}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn("h-full rounded-full", d.effect < 0 ? "bg-destructive" : "bg-success")}
                    style={{ width: `${(Math.abs(d.effect) / maxEffect) * 100}%` }}
                  />
                </div>
              </div>
            ))}
            <p className="pt-1 text-xs text-muted-foreground">{DIAGNOSIS[data.diagnosis]}</p>
          </CardContent>
        </Card>
      </div>

      {/* Monthly trend */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Where each month&apos;s revenue went</CardTitle>
          <p className="text-xs text-muted-foreground">
            Cost of goods, overheads and profit add up to revenue. A line above the bars means a loss.
          </p>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={300}>
            <ComposedChart data={monthlyData} margin={{ top: 8, right: 8, left: 8, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="label" tick={AXIS_TICK} axisLine={{ stroke: "var(--border)" }} tickLine={false} />
              <YAxis
                tick={AXIS_TICK}
                axisLine={{ stroke: "var(--border)" }}
                tickLine={false}
                tickFormatter={(v: number) => compact(v)}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                labelStyle={{ color: "var(--card-foreground)" }}
                formatter={(v: unknown) => ksh(Number(v))}
              />
              <Legend wrapperStyle={{ fontSize: 12, color: "var(--muted-foreground)" }} />
              <Bar dataKey="Cost of goods sold" stackId="rev" fill="var(--warning)" />
              <Bar dataKey="Operating expenses" stackId="rev" fill="var(--destructive)" />
              <Bar dataKey="Profit" stackId="rev" fill="var(--success)" radius={[4, 4, 0, 0]} />
              <Line type="monotone" dataKey="Revenue" stroke="var(--primary)" strokeWidth={2} dot={{ r: 3 }} />
              <Line
                type="monotone"
                dataKey="Net income"
                stroke="var(--foreground)"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                dot={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {/* Statement with variances */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
          <div>
            <CardTitle className="text-base">Profit &amp; loss statement</CardTitle>
            <p className="text-xs text-muted-foreground">
              Compared with {baseName.toLowerCase()}. Green is better for the business, red is worse. Click an account
              to see its entries.
            </p>
          </div>
          {allGroups.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setExpanded(allOpen ? new Set() : new Set(allGroups))}
            >
              {allOpen ? "Collapse expenses" : "Expand expenses"}
            </Button>
          )}
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                <TableHead className="text-right">Actual</TableHead>
                <TableHead className="text-right">{baseName}</TableHead>
                <TableHead className="text-right">Variance</TableHead>
                <TableHead className="text-right">%</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                if (r.kind === "section") {
                  return (
                    <TableRow key={r.key} className="hover:bg-transparent">
                      <TableCell
                        colSpan={5}
                        className="pt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                      >
                        {r.label}
                      </TableCell>
                    </TableRow>
                  );
                }
                const v = r.base === null ? null : cmpOf(r.actual, r.base, r.better);
                const tone =
                  v === null || v.favourable === null
                    ? "text-muted-foreground"
                    : v.favourable
                      ? "text-success"
                      : "text-destructive";
                const bold = r.kind === "total" || r.kind === "subtotal";
                return (
                  <TableRow
                    key={r.key}
                    className={cn(r.kind === "subtotal" && "bg-muted/40", bold && "font-semibold")}
                  >
                    <TableCell style={{ paddingLeft: `${0.5 + r.level * 1.25}rem` }}>
                      {r.kind === "group" && r.groupKey ? (
                        <button
                          type="button"
                          className="flex items-center gap-1 text-left font-medium"
                          onClick={() => toggle(r.groupKey as string)}
                          aria-expanded={expanded.has(r.groupKey)}
                        >
                          {expanded.has(r.groupKey) ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                          {r.label}
                        </button>
                      ) : r.accountId ? (
                        <button
                          type="button"
                          className="text-left hover:text-primary hover:underline"
                          onClick={() => onOpenAccount(r.accountId as string)}
                        >
                          {r.label}
                        </button>
                      ) : (
                        r.label
                      )}
                    </TableCell>
                    <TableCell className={cn("text-right tabular-nums", r.kind !== "line" && moneyTone(r.actual))}>
                      {ksh(r.actual)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {r.base === null ? "—" : ksh(r.base)}
                    </TableCell>
                    <TableCell className={cn("text-right tabular-nums", tone)}>
                      {v === null ? "—" : `${v.change > 0 ? "+" : ""}${ksh(v.change)}`}
                    </TableCell>
                    <TableCell className={cn("text-right tabular-nums", tone)}>
                      {v === null || v.changePct === null ? "—" : `${v.changePct > 0 ? "+" : ""}${v.changePct.toFixed(1)}%`}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Revenue by product category */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Revenue by product category</CardTitle>
          <p className="text-xs text-muted-foreground">
            Sales before VAT, from invoices less approved credit notes.
          </p>
        </CardHeader>
        <CardContent>
          {data.revenueByCategory.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No sales in this period.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Sales</TableHead>
                  <TableHead className="w-[28%]">Share</TableHead>
                  <TableHead className="text-right">Previous</TableHead>
                  <TableHead className="text-right">Change</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.revenueByCategory.map((c) => (
                  <Fragment key={c.category}>
                    <TableRow>
                      <TableCell className="font-medium">{c.category}</TableCell>
                      <TableCell className="text-right tabular-nums">{ksh(c.amount)}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(0, c.share)}%` }} />
                          </div>
                          <span className="w-12 text-right text-xs tabular-nums text-muted-foreground">
                            {c.share.toFixed(1)}%
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{ksh(c.previous)}</TableCell>
                      <TableCell className="text-right">
                        <Delta cmp={c.vsPrevious} />
                      </TableCell>
                    </TableRow>
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          )}
          {showRecon && (
            <p className="mt-3 rounded-md border border-warning-border bg-warning-muted p-2 text-xs">
              Sales documents total {ksh(recon.salesDocuments)} but the ledger shows {ksh(recon.ledgerRevenue)} of
              revenue (a difference of {ksh(recon.difference)}). Voided or unposted sales, or invoices dated on
              different days to their ledger entries, can cause this.
            </p>
          )}
        </CardContent>
      </Card>
    </>
  );
}
