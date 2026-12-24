"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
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
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  days,
  fetchCashFlowDashboard,
  ksh,
  pct,
  type CashFlowDashboard,
} from "@/app/dashboard/finance/lib/dashboards";
import { DashboardControls, defaultRange, type RangeState } from "./dashboard-controls";
import { AlertsPanel, AXIS_TICK, Delta, StatCard, TOOLTIP_STYLE, WaterfallChart } from "./shared";
import { useDashboardData } from "./use-dashboard-data";

const TARGET_KEY = "finance.cashTarget";

const SECTION_LABEL = {
  operating: "Operating activities",
  investing: "Investing activities",
  financing: "Financing activities",
} as const;

const ratio = (n: number | null) => (n === null ? "—" : n.toFixed(2));

const moneyTone = (n: number) => (n < 0 ? "text-destructive" : n > 0 ? "text-success" : "");

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full" />
        ))}
      </div>
      <Skeleton className="h-[380px] w-full" />
      <Skeleton className="h-[320px] w-full" />
    </div>
  );
}

export default function CashFlowDashboardView() {
  const [range, setRange] = useState<RangeState>(defaultRange);
  const [branchId, setBranchId] = useState("");
  const [auto, setAuto] = useState(true);
  const [target, setTarget] = useState<number | undefined>(undefined);
  const [targetInput, setTargetInput] = useState("");

  // The target is a setting of this person's, kept in the browser.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(TARGET_KEY);
      if (saved) {
        setTargetInput(saved);
        const n = Number(saved);
        if (n > 0) setTarget(n);
      }
    } catch {
      /* storage unavailable: the default target is used */
    }
  }, []);

  const applyTarget = () => {
    const n = Number(targetInput.replace(/,/g, "").trim());
    const value = Number.isFinite(n) && n > 0 ? n : undefined;
    setTarget(value);
    try {
      if (value) window.localStorage.setItem(TARGET_KEY, String(value));
      else window.localStorage.removeItem(TARGET_KEY);
    } catch {
      /* ignore */
    }
  };

  const startMs = range.start.getTime();
  const endMs = range.end.getTime();
  const fetcher = useCallback(
    () =>
      fetchCashFlowDashboard(
        { startDate: new Date(startMs), endDate: new Date(endMs), branchId: branchId || undefined },
        target,
      ),
    [startMs, endMs, branchId, target],
  );
  const { data, loading, refreshing, error, updatedAt, reload } = useDashboardData(fetcher, auto);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6">
      <div>
        <h1 className="text-2xl font-semibold">Cash Flow</h1>
        <p className="text-sm text-muted-foreground">
          How much cash you have, where it came from and where it went, and how long it stays tied up in stock and
          receivables.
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
            <Label htmlFor="cash-target" className="text-xs text-muted-foreground">
              Cash target (KSh)
            </Label>
            <Input
              id="cash-target"
              inputMode="numeric"
              className="h-8 w-[150px]"
              placeholder={data ? Math.round(data.cash.target.value).toLocaleString("en-KE") : "Automatic"}
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              onBlur={applyTarget}
              onKeyDown={(e) => {
                if (e.key === "Enter") applyTarget();
              }}
            />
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
          <CashFlowBody data={data} />
        </div>
      ) : null}
    </div>
  );
}

function CashFlowBody({ data }: { data: CashFlowDashboard }) {
  const [trendView, setTrendView] = useState<"flows" | "operating">("flows");
  const c = data.cash;
  const f = data.cashFlow;
  const liq = data.liquidity;
  const ccc = data.cashConversionCycle;
  const gm = data.grossMargin;

  const targetPct = c.target.value > 0 ? Math.min(100, Math.max(0, (c.onHand / c.target.value) * 100)) : 100;
  const hasMovement = data.waterfall.some((w) => w.kind === "delta");

  const waterfallItems = useMemo(
    () => data.waterfall.map((w) => ({ label: w.label, value: w.value, kind: w.kind })),
    [data.waterfall],
  );

  const flowsData = useMemo(
    () =>
      data.monthly.map((m) => ({
        label: m.label,
        "Cash in": m.inflow,
        "Cash out": m.outflow,
        "Closing cash": m.closing,
      })),
    [data.monthly],
  );
  const operatingData = useMemo(
    () =>
      data.monthly.map((m) => ({
        label: m.label,
        "Operating cash flow": m.operating,
        "Free cash flow": m.freeCashFlow,
      })),
    [data.monthly],
  );

  const sections = (["operating", "investing", "financing"] as const).map((s) => {
    const rows = data.categories.filter((cat) => cat.section === s);
    return {
      key: s,
      rows,
      net: rows.reduce((sum, r) => sum + r.net, 0),
      previous: rows.reduce((sum, r) => sum + r.previous, 0),
    };
  });

  const cccRows = [
    {
      label: "Days inventory outstanding",
      short: "DIO",
      hint: "How long stock sits before it is sold",
      value: ccc.dio,
      previous: ccc.previous.dio,
      missing: "No cost of goods sold in this period",
    },
    {
      label: "Days sales outstanding",
      short: "DSO",
      hint: "How long customers take to pay on credit",
      value: ccc.dso,
      previous: ccc.previous.dso,
      missing: "No credit sales in this period",
    },
    {
      label: "Days payables outstanding",
      short: "DPO",
      hint: "How long you take to pay suppliers",
      value: ccc.dpo,
      previous: ccc.previous.dpo,
      missing: "No supplier bills in this period",
    },
  ];

  return (
    <>
      <AlertsPanel alerts={data.alerts} />

      {/* Headline cash figures */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Cash on hand"
          value={ksh(c.onHand)}
          tone={c.belowTarget ? "danger" : "default"}
          delta={<Delta cmp={cmpOf(c.onHand, c.opening, true)} label="since the start" />}
          hint={
            c.runwayMonths !== null
              ? `About ${c.runwayMonths.toFixed(1)} months of cash at the recent burn`
              : undefined
          }
        >
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full", c.belowTarget ? "bg-destructive" : "bg-success")}
              style={{ width: `${targetPct}%` }}
            />
          </div>
          <p className="text-[11px] text-muted-foreground">
            Target {ksh(c.target.value)} · {c.target.basis}
          </p>
        </StatCard>

        <StatCard
          title="Operating cash flow"
          value={ksh(f.operating)}
          tone={f.operating < 0 ? "danger" : "default"}
          delta={<Delta cmp={cmpOf(f.operating, f.previous.operating, true)} label="vs previous period" />}
          hint="Cash generated by running the business"
        />

        <StatCard
          title="Free cash flow"
          value={ksh(f.freeCashFlow)}
          tone={f.freeCashFlow < 0 ? "danger" : "default"}
          delta={<Delta cmp={cmpOf(f.freeCashFlow, f.previous.freeCashFlow, true)} label="vs previous period" />}
          hint={`Operating cash flow less ${ksh(f.capex)} of capital spending`}
        />

        <StatCard
          title="Net change in cash"
          value={ksh(f.net)}
          tone={f.net < 0 ? "warning" : "default"}
          delta={<Delta cmp={cmpOf(f.net, f.previous.net, true)} label="vs previous period" />}
          hint={`${ksh(f.inflow)} in, ${ksh(f.outflow)} out`}
        />
      </div>

      {/* Efficiency and liquidity */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Cash conversion cycle"
          value={days(ccc.ccc)}
          delta={
            ccc.ccc !== null && ccc.previous.ccc !== null ? (
              <Delta cmp={cmpOf(ccc.ccc, ccc.previous.ccc, false)} unit="days" label="vs previous period" />
            ) : undefined
          }
          hint={
            ccc.ccc === null
              ? "Needs stock, credit sales and supplier bills in the period"
              : "Days inventory + days receivable − days payable. Lower is better"
          }
        />

        <StatCard
          title="Gross profit margin"
          value={pct(gm.margin)}
          delta={
            gm.revenue > 0 ? (
              <Delta cmp={cmpOf(gm.margin, gm.previousMargin, true)} unit="pts" label="vs previous period" />
            ) : undefined
          }
          hint={`${ksh(gm.grossProfit)} on ${ksh(gm.revenue)} of sales`}
        />

        <StatCard
          title="Quick ratio"
          value={ratio(liq.quickRatio)}
          tone={liq.quickRatio !== null && liq.quickRatio < 1 ? "warning" : "default"}
          delta={
            liq.quickRatio !== null && liq.previousQuickRatio !== null ? (
              <Delta cmp={cmpOf(liq.quickRatio, liq.previousQuickRatio, true)} unit="ratio" label="vs period start" />
            ) : undefined
          }
          hint="(Cash + receivables) ÷ current liabilities. Above 1 covers short-term needs"
        />

        <StatCard
          title="Working capital ratio"
          value={ratio(liq.workingCapitalRatio)}
          tone={liq.workingCapitalRatio !== null && liq.workingCapitalRatio < 1 ? "warning" : "default"}
          delta={
            liq.workingCapitalRatio !== null && liq.previousWorkingCapitalRatio !== null ? (
              <Delta
                cmp={cmpOf(liq.workingCapitalRatio, liq.previousWorkingCapitalRatio, true)}
                unit="ratio"
                label="vs period start"
              />
            ) : undefined
          }
          hint={`Working capital ${ksh(liq.workingCapital)}`}
        />
      </div>

      {/* Waterfall */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">From opening to closing cash</CardTitle>
          <p className="text-xs text-muted-foreground">
            Every movement in your cash, bank and M-Pesa accounts, grouped by what it was for.
          </p>
        </CardHeader>
        <CardContent>
          {hasMovement ? (
            <WaterfallChart items={waterfallItems} />
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No cash moved in this period. Cash on hand is {ksh(c.onHand)}.
            </p>
          )}
          {!f.reconciles && (
            <p className="mt-2 rounded-md border border-warning-border bg-warning-muted p-2 text-xs">
              The movements shown do not add up to the change in cash balances. Check for entries dated outside the
              period.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Trend */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <div>
            <CardTitle className="text-base">Month by month</CardTitle>
            <p className="text-xs text-muted-foreground">
              {trendView === "flows"
                ? "Cash in and out, with the cash balance at each month end"
                : "Cash from operations, and what is left after capital spending"}
            </p>
          </div>
          <div className="flex gap-1">
            <Button size="sm" variant={trendView === "flows" ? "default" : "outline"} onClick={() => setTrendView("flows")}>
              In &amp; out
            </Button>
            <Button
              size="sm"
              variant={trendView === "operating" ? "default" : "outline"}
              onClick={() => setTrendView("operating")}
            >
              Operating vs free
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={300}>
            {trendView === "flows" ? (
              <ComposedChart data={flowsData} margin={{ top: 8, right: 8, left: 8, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="label" tick={AXIS_TICK} axisLine={{ stroke: "var(--border)" }} tickLine={false} />
                <YAxis
                  yAxisId="left"
                  tick={AXIS_TICK}
                  axisLine={{ stroke: "var(--border)" }}
                  tickLine={false}
                  tickFormatter={(v: number) => compact(v)}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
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
                <Bar yAxisId="left" dataKey="Cash in" fill="var(--success)" radius={[4, 4, 0, 0]} />
                <Bar yAxisId="left" dataKey="Cash out" fill="var(--destructive)" radius={[4, 4, 0, 0]} />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="Closing cash"
                  stroke="var(--primary)"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              </ComposedChart>
            ) : (
              <ComposedChart data={operatingData} margin={{ top: 8, right: 8, left: 8, bottom: 5 }}>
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
                <Bar dataKey="Operating cash flow" fill="var(--primary)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Free cash flow" fill="var(--success)" radius={[4, 4, 0, 0]} />
              </ComposedChart>
            )}
          </ResponsiveContainer>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Cash conversion cycle */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Where cash is tied up</CardTitle>
            <p className="text-xs text-muted-foreground">
              Cash conversion cycle = days inventory + days receivable − days payable. The lower it is, the less you
              rely on credit to fund trading.
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            {cccRows.map((r) => (
              <div key={r.short} className="flex items-center justify-between gap-3 border-b pb-2 last:border-0">
                <div>
                  <p className="text-sm font-medium">
                    {r.label} <span className="text-xs text-muted-foreground">({r.short})</span>
                  </p>
                  <p className="text-xs text-muted-foreground">{r.value === null ? r.missing : r.hint}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold tabular-nums">{days(r.value)}</p>
                  <p className="text-[11px] text-muted-foreground">Before: {days(r.previous)}</p>
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between pt-1">
              <p className="text-sm font-semibold">Cash conversion cycle</p>
              <p className="text-sm font-semibold tabular-nums">{days(ccc.ccc)}</p>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Worked out from {ksh(ccc.inputs.cogs)} cost of goods sold, {ksh(ccc.inputs.creditSales)} billed on credit
              and {ksh(ccc.inputs.purchases)} of supplier bills over {ccc.inputs.days} days.
            </p>
          </CardContent>
        </Card>

        {/* Cash by account */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Cash by account</CardTitle>
            <p className="text-xs text-muted-foreground">Balances at the end of the period, from the ledger.</p>
          </CardHeader>
          <CardContent>
            {c.byAccount.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No cash, bank or M-Pesa accounts have a balance.
              </p>
            ) : (
              <div className="space-y-2">
                {c.byAccount.map((a) => (
                  <div key={a.accountId} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-xs text-muted-foreground">{a.code}</span> {a.name}
                    </span>
                    <span className={cn("shrink-0 font-medium tabular-nums", moneyTone(a.balance))}>
                      {ksh(a.balance)}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between border-t pt-2 text-sm font-semibold">
                  <span>Total</span>
                  <span className="tabular-nums">{ksh(c.onHand)}</span>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Cash flow statement */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Cash flow by activity</CardTitle>
          <p className="text-xs text-muted-foreground">
            Money in is positive, money out is negative. Compared with the period of equal length just before.
          </p>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Activity</TableHead>
                <TableHead className="text-right">This period</TableHead>
                <TableHead className="text-right">Previous</TableHead>
                <TableHead className="text-right">Change</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow className="bg-muted/40">
                <TableCell className="font-medium">Opening cash</TableCell>
                <TableCell className="text-right tabular-nums">{ksh(c.opening)}</TableCell>
                <TableCell />
                <TableCell />
              </TableRow>
              {sections.map((s) =>
                s.rows.length === 0 ? null : (
                  <Fragment key={s.key}>
                    <TableRow>
                      <TableCell colSpan={4} className="pt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {SECTION_LABEL[s.key]}
                      </TableCell>
                    </TableRow>
                    {s.rows.map((r) => (
                      <TableRow key={r.key}>
                        <TableCell className="pl-6">{r.label}</TableCell>
                        <TableCell className={cn("text-right tabular-nums", moneyTone(r.net))}>{ksh(r.net)}</TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">{ksh(r.previous)}</TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">
                          {ksh(r.net - r.previous)}
                        </TableCell>
                      </TableRow>
                    ))}
                    <TableRow className="font-medium">
                      <TableCell>Net cash from {s.key} activities</TableCell>
                      <TableCell className={cn("text-right tabular-nums", moneyTone(s.net))}>{ksh(s.net)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{ksh(s.previous)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {ksh(s.net - s.previous)}
                      </TableCell>
                    </TableRow>
                  </Fragment>
                ),
              )}
              <TableRow className="bg-muted/40 font-semibold">
                <TableCell>Net change in cash</TableCell>
                <TableCell className={cn("text-right tabular-nums", moneyTone(f.net))}>{ksh(f.net)}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{ksh(f.previous.net)}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {ksh(f.net - f.previous.net)}
                </TableCell>
              </TableRow>
              <TableRow className="bg-muted/40 font-semibold">
                <TableCell>Closing cash</TableCell>
                <TableCell className="text-right tabular-nums">{ksh(c.onHand)}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{ksh(c.previousClosing)}</TableCell>
                <TableCell />
              </TableRow>
              <TableRow>
                <TableCell className="text-muted-foreground">Free cash flow (operating less capital spending)</TableCell>
                <TableCell className={cn("text-right tabular-nums", moneyTone(f.freeCashFlow))}>
                  {ksh(f.freeCashFlow)}
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {ksh(f.previous.freeCashFlow)}
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {ksh(f.freeCashFlow - f.previous.freeCashFlow)}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
