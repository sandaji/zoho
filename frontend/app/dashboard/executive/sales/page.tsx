"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowRight,
  Banknote,
  Briefcase,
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

export default function ExecutiveSalesPage() {
  const [sales, setSales] = useState<SalesDash | null>(null);
  const [crm, setCrm] = useState<CrmDashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, c] = await Promise.allSettled([
        dashboardsService.sales(),
        crmService.dashboard(),
      ]);
      if (s.status === "fulfilled") setSales(s.value);
      else toast.error("Could not load sales dashboard");
      if (c.status === "fulfilled") setCrm(c.value);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !sales) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  const chartData = (sales?.daily ?? []).map((x) => ({
    label: x.date.slice(5),
    date: x.date,
    total: x.total,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Sales &amp; POS Intelligence</h2>
          <p className="text-sm text-muted-foreground">
            Consolidated sales trend, top performers, CRM pipeline value, and overdue exceptions.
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

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Net sales today"
          value={kes(sales?.today.total ?? 0)}
          sub={`${sales?.today.count ?? 0} invoices`}
          icon={<TrendingUp className="h-4 w-4" />}
          tone="good"
        />
        <KpiCard
          label="Net sales MTD"
          value={kes(sales?.monthToDate.total ?? 0)}
          sub={`${sales?.monthToDate.count ?? 0} invoices`}
          icon={<Banknote className="h-4 w-4" />}
          tone="info"
        />
        <KpiCard
          label="Refunds MTD"
          value={kes(sales?.monthToDate.refunds ?? 0)}
          icon={<Receipt className="h-4 w-4" />}
          tone={(sales?.monthToDate.refunds ?? 0) > 0 ? "warn" : "default"}
        />
        <KpiCard
          label="Overdue receivables"
          value={kes(sales?.overdueReceivables.amount ?? 0)}
          sub={`${sales?.overdueReceivables.count ?? 0} overdue invoices`}
          icon={<Wallet className="h-4 w-4" />}
          tone={(sales?.overdueReceivables.amount ?? 0) > 0 ? "bad" : "good"}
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
            sub={`${crm.wonThisMonth.count} deals · ${crm.winRate}% win rate`}
            icon={<Trophy className="h-4 w-4" />}
            tone="good"
          />
          <KpiCard
            label="Active leads"
            value={String(crm.leads.total)}
            sub={`Conversion rate: ${crm.leads.conversionRate}%`}
            icon={<TrendingUp className="h-4 w-4" />}
            tone="default"
          />
        </div>
      )}

      <SectionCard
        title="Last 14 days revenue trend"
        description="Daily net invoiced sales"
        icon={<TrendingUp className="h-4 w-4 text-primary" />}
      >
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
              <defs>
                <linearGradient id="execSalesGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} className="fill-muted-foreground" />
              <YAxis
                tickFormatter={kesShort}
                tick={{ fontSize: 11 }}
                width={54}
                className="fill-muted-foreground"
              />
              <Tooltip
                labelFormatter={(_, payload) => payload?.[0]?.payload?.date ?? ""}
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
        </div>
      </SectionCard>

      <div className="grid gap-4 md:grid-cols-2">
        <SectionCard title="Top sellers (month)" icon={<Trophy className="h-4 w-4 text-warning-strong" />}>
          {!sales?.topSellers.length ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No seller data yet.</p>
          ) : (
            <div className="divide-y divide-border/70">
              {sales.topSellers.map((s, i) => (
                <div key={s.userId} className="flex items-center justify-between py-2.5 text-sm">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                      {i + 1}
                    </span>
                    <div>
                      <div className="font-medium">{s.name}</div>
                      <div className="text-xs text-muted-foreground">{s.documents} documents</div>
                    </div>
                  </div>
                  <span className="font-semibold tabular-nums">{kes(s.revenue)}</span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard title="Top products (month)" icon={<Package className="h-4 w-4 text-primary" />}>
          {!sales?.topProducts.length ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No product sales yet.</p>
          ) : (
            <div className="divide-y divide-border/70">
              {sales.topProducts.map((p, i) => (
                <div key={p.productId} className="flex items-center justify-between py-2.5 text-sm">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                      {i + 1}
                    </span>
                    <div>
                      <div className="font-medium">{p.name}</div>
                      <div className="text-xs text-muted-foreground">{p.units} units sold</div>
                    </div>
                  </div>
                  <span className="font-semibold tabular-nums">{kes(p.revenue)}</span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
