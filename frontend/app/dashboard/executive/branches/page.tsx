"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowUpRight, Building2, RefreshCw, Trophy } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { KpiCard, SectionCard } from "@/components/dashboard/metrics-primitives";
import { dashboardsService, type ExecutiveDash } from "@/lib/dashboards.service";
import { ErrorPanel, LoadingPanel, StaleNotice } from "@/components/executive/load-state";

const kes = (n: number) => `KSh ${Math.round(n || 0).toLocaleString("en-KE")}`;
const kesShort = (n: number) => {
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(Math.round(n));
};

export default function ExecutiveBranchesPage() {
  const [data, setData] = useState<ExecutiveDash | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await dashboardsService.executive());
      setError(null);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not load branch performance";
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

  if (loading && !data) return <LoadingPanel label="Loading branch performance" />;
  if (!data) {
    return (
      <ErrorPanel
        title="Branch figures are unavailable"
        message={error}
        onRetry={load}
        loading={loading}
      />
    );
  }

  const branches = [...data.branches].sort((a, b) => b.revenue - a.revenue);
  const totalRevenue = branches.reduce((s, b) => s + b.revenue, 0);
  const topBranch = branches[0];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Executive Suite / Branches
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Branch Performance
          </h1>
          <p className="text-sm text-muted-foreground">
            Compare revenue contribution across authorized branches and drill into branch operations.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={load} disabled={loading}>
          <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {error && <StaleNotice />}

      <div className="grid gap-3 sm:grid-cols-3">
        <KpiCard
          label="Active branches reporting"
          value={String(branches.length)}
          icon={<Building2 className="h-4 w-4" />}
          tone="info"
        />
        <KpiCard
          label="Consolidated MTD revenue"
          value={kes(totalRevenue)}
          icon={<Building2 className="h-4 w-4" />}
          tone="good"
        />
        <KpiCard
          label="Top performing branch"
          value={topBranch ? topBranch.name : "—"}
          sub={topBranch ? kes(topBranch.revenue) : "No revenue yet"}
          icon={<Trophy className="h-4 w-4" />}
          tone="warn"
        />
      </div>

      <SectionCard
        title="Revenue comparison (month to date)"
        icon={<Building2 className="h-4 w-4 text-primary" />}
      >
        {branches.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            No branch sales recorded this month yet.
          </p>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={branches}
                layout="vertical"
                margin={{ top: 4, right: 24, left: 12, bottom: 4 }}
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
                  width={130}
                  tick={{ fontSize: 12 }}
                  className="fill-foreground"
                />
                <Tooltip
                  formatter={(val) => [kes(Number(val)), "MTD Revenue"]}
                  contentStyle={{
                    borderRadius: "0.5rem",
                    border: "1px solid var(--border)",
                    backgroundColor: "var(--card)",
                    color: "var(--foreground)",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="revenue" fill="var(--chart-1)" radius={[0, 6, 6, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="Branch ranking"
        description="Click a branch to inspect its operational detail view"
        contentClassName="p-0"
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-14">Rank</TableHead>
              <TableHead>Branch</TableHead>
              <TableHead className="text-right">MTD Revenue</TableHead>
              <TableHead className="text-right">Share of Total</TableHead>
              <TableHead className="text-right">Inspect</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {branches.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                  No branch data available.
                </TableCell>
              </TableRow>
            ) : (
              branches.map((b, i) => {
                const share = totalRevenue > 0 ? Math.round((b.revenue / totalRevenue) * 100) : 0;
                return (
                  <TableRow key={b.branchId}>
                    <TableCell>
                      <Badge variant="secondary" className="font-mono tabular-nums">
                        #{i + 1}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-medium">{b.name}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {kes(b.revenue)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {share}%
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/dashboard/branch/${b.branchId}`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                      >
                        Details <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </SectionCard>
    </div>
  );
}
