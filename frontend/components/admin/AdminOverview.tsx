  "use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DailySummary } from "@/lib/admin-api";
import { formatCurrency } from "@/lib/utils";
import { useRouter } from "next/navigation";
import {
  TrendingUp,
  DollarSign,
  Receipt,
  Tag,
  Package,
  Users,
  Store,
  AlertCircle,
  RefreshCw,
  ArrowUp,
  MoreHorizontal,
  Activity,
  Crown,
} from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/lib/auth-context";
import { useEffect, useState } from "react";
import { fetchDailySummary } from "@/lib/admin-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { GlobalFinancialsWidget } from "./GlobalFinancialsWidget";
import { IBTMonitorWidget } from "./IBTMonitorWidget";
import { GlobalAuditFeed } from "./GlobalAuditFeed";
import { SystemHealthWidget } from "./SystemHealthWidget";
import { useAdminBranch } from "@/lib/AdminBranchContext";

// ── Helpers ──────────────────────────────────────────────────────────────────
const safeNumber = (value: any, defaultValue = 0): number => {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = parseFloat(value);
    return isNaN(parsed) ? defaultValue : parsed;
  }
  return defaultValue;
};
const formatNumber = (value: any) => safeNumber(value).toLocaleString();

// ── CVA: KPI card accent bar ──────────────────────────────────────────────────
const kpiAccent = cva("absolute left-0 top-0 h-full w-1 rounded-l-xl", {
  variants: {
    color: {
      emerald: "bg-primary",
      yellow: "bg-warning",
      teal: "bg-info",
      rose: "bg-destructive",
    },
  },
  defaultVariants: { color: "emerald" },
});

// ── CVA: product status badge ────────────────────────────────────────────────
const productBadge = cva("text-[11px] font-semibold", {
  variants: {
    level: {
      hot: "bg-warning-muted text-warning-strong hover:bg-warning-muted",
      popular: "bg-success-muted text-success-strong hover:bg-success-muted",
      regular: "bg-muted text-muted-foreground hover:bg-muted",
    },
  },
  defaultVariants: { level: "regular" },
});

export default function AdminOverview() {
  const { token } = useAuth();
  const { permissions, selectedBranchId } = useAdminBranch();
  // Bumped by the Refresh button so the Global Financials widget reloads too.
  const [refreshKey, setRefreshKey] = useState(0);
  const router = useRouter();
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const loadData = async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchDailySummary(token, selectedBranchId);
      setSummary(data);
      setLastUpdated(new Date());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [token, selectedBranchId]);

  const handleRefresh = () => {
    setRefreshKey((k) => k + 1);
    loadData();
  };

  if (loading && !summary) return <LoadingSkeleton />;

  if (error && !summary) {
    return (
      <Card className="rounded-xl border border-destructive-border bg-card shadow-sm">
        <CardContent className="py-12 text-center">
          <AlertCircle className="mx-auto mb-3 h-12 w-12 text-destructive" />
          <h3 className="text-base font-semibold text-foreground">Failed to Load Data</h3>
          <p className="mt-1 text-sm text-muted-foreground">{error}</p>
          <Button
            onClick={loadData}
            variant="outline"
            className="mt-4 border-border text-primary"
          >
            <RefreshCw className="mr-2 h-4 w-4" /> Try Again
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!summary) return null;

  // ── Safe data ─────────────────────────────────────────────────────────────
  const safe = {
    total_sales: safeNumber(summary.total_sales),
    total_revenue: safeNumber(summary.total_revenue),
    total_tax: safeNumber(summary.total_tax),
    total_discount: safeNumber(summary.total_discount),
    top_products: (Array.isArray(summary.top_products) ? summary.top_products : []).map((p) => ({
      productId: p?.productId || "unknown",
      name: p?.name || "Unknown Product",
      quantity: safeNumber(p?.quantity),
    })),
  };

  const kpis = [
    {
      title: "Gross Sales Today",
      value: formatCurrency(safe.total_revenue),
      subtitle: "Before credit notes",
      icon: DollarSign,
      color: "emerald" as const,
    },
    {
      title: "Transaction Count",
      value: formatNumber(safe.total_sales),
      subtitle: "Sales orders",
      icon: Receipt,
      color: "yellow" as const,
    },
    {
      title: "Tax Collected",
      value: formatCurrency(safe.total_tax),
      subtitle: "VAT & levies",
      icon: TrendingUp,
      color: "teal" as const,
    },
    {
      title: "Discounts Given",
      value: formatCurrency(safe.total_discount),
      subtitle: "Total deductions",
      icon: Tag,
      color: "rose" as const,
    },
  ];

  const totalProductsSold = safe.top_products.reduce((a, p) => a + p.quantity, 0);
  const avgOrderValue =
    safe.total_sales > 0
      ? formatCurrency(safe.total_revenue / safe.total_sales)
      : formatCurrency(0);

  return (
    <div className="space-y-6 pb-6">
      {/* ── Command header ───────────────────────────────────────────────── */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-warning">
            <Crown className="h-5 w-5 text-warning-foreground" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">Administration Command Center</h2>
            {lastUpdated && (
              <p className="text-xs text-muted-foreground">
                Last synced: {lastUpdated.toLocaleTimeString()}
              </p>
            )}
          </div>
        </div>
        <Button
          onClick={handleRefresh}
          variant="outline"
          size="sm"
          disabled={loading}
          className="gap-2 border-border text-primary hover:bg-accent"
        >
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          {loading ? "Refreshing…" : "Refresh"}
        </Button>
      </div>

      {/* ── Today's Performance ──────────────────────────────────────────── */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card
              key={kpi.title}
              className="relative overflow-hidden rounded-xl border border-border bg-card shadow-sm transition-shadow hover:shadow-md"
            >
              <span className={cn(kpiAccent({ color: kpi.color }))} />
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 pl-5">
                <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {kpi.title}
                </CardTitle>
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10">
                  <Icon className="h-4 w-4 text-primary" />
                </div>
              </CardHeader>
              <CardContent className="pl-5">
                <p className="text-2xl font-bold text-foreground">{kpi.value}</p>
                <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                  <ArrowUp className="h-3 w-3 text-primary" />
                  {kpi.subtitle}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* ── Global Financials Widget ────────────────────────────────────── */}
      {permissions.canViewFinancials && <GlobalFinancialsWidget refreshKey={refreshKey} />}

      {/* ── Multi-Branch Widgets Grid ───────────────────────────────────── */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* IBT Monitor */}
        {permissions.canViewIBT && <IBTMonitorWidget />}

        {/* System Health */}
        {permissions.canViewSystemHealth && <SystemHealthWidget />}
      </div>
      {/* ── Today's Top Products ────────────────────────────────────────── */}
      <Card className="rounded-xl border border-border bg-card shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <CardTitle className="text-sm text-foreground">Today's Top Products</CardTitle>
          <Badge className="bg-primary/10 text-primary hover:bg-primary/10">
            {safe.top_products.length} products
          </Badge>
        </CardHeader>
        <CardContent>
          {safe.top_products.length === 0 ? (
            <div className="py-10 text-center">
              <Package className="mx-auto mb-2 h-10 w-10 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">No sales data available</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="border-border">
                  <TableHead>Product</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-right">Units Sold</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {safe.top_products.slice(0, 8).map((product, index) => {
                  const qty = product.quantity;
                  const level = qty > 20 ? "hot" : qty > 10 ? "popular" : "regular";
                  const statusLabel = qty > 20 ? "Hot" : qty > 10 ? "Popular" : "Regular";

                  return (
                    <TableRow
                      key={product.productId}
                      className="group border-border/70"
                    >
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary/10 text-[11px] font-bold text-primary">
                            #{index + 1}
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-foreground">{product.name}</p>
                            <p className="text-[10px] text-muted-foreground">
                              ID: {product.productId.slice(0, 8)}…
                            </p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge className={cn(productBadge({ level }))}>{statusLabel}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <span className="text-sm font-bold text-foreground">
                          {formatNumber(qty)}
                        </span>
                        <span className="ml-1 text-[10px] text-muted-foreground">units</span>
                      </TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 w-6 p-0 opacity-0 group-hover:opacity-100"
                            >
                              <MoreHorizontal className="h-3.5 w-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onClick={() =>
                                router.push(
                                  `/dashboard/products?search=${encodeURIComponent(product.name)}`
                                )
                              }
                            >
                              View Product
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* ── Global Audit Feed ───────────────────────────────────────────── */}
      {permissions.canViewAuditFeed && <GlobalAuditFeed />}

    </div>
  );
}

// ── Loading skeleton ──────────────────────────────────────────────────────────
function LoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 animate-pulse rounded-full bg-muted" />
          <div className="space-y-1.5">
            <div className="h-4 w-36 animate-pulse rounded bg-muted" />
            <div className="h-3 w-24 animate-pulse rounded bg-muted" />
          </div>
        </div>
        <div className="h-8 w-24 animate-pulse rounded-lg bg-muted" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="h-64 animate-pulse rounded-xl bg-muted" />
        <div className="h-64 animate-pulse rounded-xl bg-muted lg:col-span-2" />
      </div>
    </div>
  );
}
