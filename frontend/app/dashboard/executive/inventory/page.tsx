"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Package,
  RefreshCw,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { KpiCard, SectionCard } from "@/components/dashboard/metrics-primitives";
import { dashboardsService, type InventoryDash } from "@/lib/dashboards.service";
import { ErrorPanel, LoadingPanel, StaleNotice } from "@/components/executive/load-state";
import { plural } from "@/lib/plural";

const kes = (n: number) => `KSh ${Math.round(n || 0).toLocaleString("en-KE")}`;

export default function ExecutiveInventoryPage() {
  const [data, setData] = useState<InventoryDash | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await dashboardsService.inventory());
      setError(null);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not load inventory overview";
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

  if (loading && !data) return <LoadingPanel label="Loading inventory overview" />;
  // Without data, "Healthy stock" would be a false all-clear
  if (!data) {
    return (
      <ErrorPanel
        title="Inventory figures are unavailable"
        message={error}
        onRetry={load}
        loading={loading}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Executive Suite / Inventory
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Inventory &amp; Warehouse Intelligence
          </h1>
          <p className="text-sm text-muted-foreground">
            Read-only stock valuation, shortages, warehouse distribution, and 7-day movement summary.
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" asChild>
            <Link href="/dashboard/inventory">
              Open Inventory <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button size="sm" variant="outline" onClick={load} disabled={loading}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {error && <StaleNotice />}

      <div className="grid gap-3 sm:grid-cols-3">
        <KpiCard
          label="Inventory value (cost)"
          value={kes(data?.value.value ?? 0)}
          icon={<Package className="h-4 w-4" />}
          tone="info"
        />
        <KpiCard
          label="Low stock SKUs"
          value={String(data?.value.lowStock ?? 0)}
          sub={(data?.value.lowStock ?? 0) > 0 ? "Reorder review suggested" : "Healthy stock"}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={(data?.value.lowStock ?? 0) > 0 ? "warn" : "good"}
        />
        <KpiCard
          label="Out of stock SKUs"
          value={String(data?.value.outOfStock ?? 0)}
          sub={(data?.value.outOfStock ?? 0) > 0 ? "Immediate attention" : "None depleted"}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={(data?.value.outOfStock ?? 0) > 0 ? "bad" : "good"}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <SectionCard
          title="SKUs needing attention"
          description="Low and out-of-stock warehouse lines"
          badge={data?.needsAttention.length ?? 0}
          icon={<AlertTriangle className="h-4 w-4 text-warning-strong" />}
          className="lg:col-span-7"
          contentClassName="p-0"
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Warehouse</TableHead>
                <TableHead className="text-right">Available</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!data?.needsAttention.length ? (
                <TableRow>
                  <TableCell colSpan={3} className="py-10 text-center text-muted-foreground">
                    All warehouse stock lines are healthy.
                  </TableCell>
                </TableRow>
              ) : (
                data.needsAttention.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <div className="font-medium">{r.product ?? "Unknown product"}</div>
                      <div className="font-mono text-xs text-muted-foreground">{r.sku}</div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{r.warehouse}</TableCell>
                    <TableCell className="text-right">
                      <Badge
                        variant="outline"
                        className={
                          r.status === "out_of_stock"
                            ? "border-destructive-border bg-destructive-muted text-destructive-strong tabular-nums"
                            : "border-warning-border bg-warning-muted text-warning-strong tabular-nums"
                        }
                      >
                        {r.status === "out_of_stock" ? "Out of stock" : `${r.available} left`}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </SectionCard>

        <div className="space-y-4 lg:col-span-5">
          <SectionCard title="Units by warehouse" icon={<Building2 className="h-4 w-4 text-primary" />}>
            {!data?.stockByWarehouse.length ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No warehouse data yet.</p>
            ) : (
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.stockByWarehouse}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" />
                    <XAxis
                      type="number"
                      tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                      axisLine={{ stroke: "var(--border)" }}
                      tickLine={{ stroke: "var(--border)" }}
                    />
                    <YAxis
                      type="category"
                      dataKey="warehouse"
                      width={100}
                      tick={{ fill: "var(--foreground)", fontSize: 11 }}
                      axisLine={{ stroke: "var(--border)" }}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(val) => [`${Number(val).toLocaleString()} units`, "Stock"]}
                      contentStyle={{
                        borderRadius: "0.5rem",
                        border: "1px solid var(--border)",
                        backgroundColor: "var(--card)",
                        color: "var(--foreground)",
                        fontSize: "12px",
                      }}
                    />
                    <Bar dataKey="units" fill="var(--chart-2)" radius={[0, 5, 5, 0]} maxBarSize={24} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </SectionCard>

          <SectionCard title="7-day stock movements">
            {!data?.movementsLast7Days.length ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No movements in the last 7 days.</p>
            ) : (
              <div className="divide-y divide-border/70">
                {data.movementsLast7Days.map((m) => (
                  <div key={m.type} className="flex items-center justify-between py-2 text-sm">
                    <span className="font-medium capitalize">
                      {m.type.replaceAll("_", " ").toLowerCase()}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {plural(Math.abs(m.units), "unit")} · {plural(m.count, "transaction")}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
