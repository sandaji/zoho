"use client";

import React, { useEffect, useState, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  Receipt,
  Building2,
  RefreshCw,
  AlertCircle,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useAdminBranch } from "@/lib/AdminBranchContext";
import { fetchGlobalFinancials, GlobalFinancialsData } from "@/lib/admin-global-api";
import { formatCurrency } from "@/lib/utils";
import { cn } from "@/lib/utils";

// ============================================================================
// COMPONENT
// ============================================================================

export function GlobalFinancialsWidget({ refreshKey = 0 }: { refreshKey?: number }) {
  const { token } = useAuth();
  const { selectedBranchId, setSelectedBranchId, branches, permissions } = useAdminBranch();

  const [data, setData] = useState<GlobalFinancialsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState(30);

  // Check permissions
  if (!permissions.canViewFinancials) {
    return (
      <Card className="rounded-xl border border-destructive-border bg-card shadow-sm">
        <CardContent className="py-12 text-center">
          <AlertCircle className="mx-auto mb-3 h-12 w-12 text-destructive" />
          <h3 className="text-base font-semibold text-foreground">Access Denied</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            You don't have permission to view financial data.
          </p>
        </CardContent>
      </Card>
    );
  }

  // Load data
  const loadData = async () => {
    if (!token) return;

    setLoading(true);
    setError(null);

    try {
      const financials = await fetchGlobalFinancials(token, selectedBranchId, period);
      setData(financials);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load financial data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [token, selectedBranchId, period, refreshKey]);

  // Safe data access
  const safeData = data || {
    gross_revenue: 0,
    net_global_revenue: 0,
    total_tax: 0,
    total_discount: 0,
    total_expenses: 0,
    net_profit: 0,
    total_orders: 0,
    internal_transfers: 0,
    branch_breakdown: [],
  };

  // KPI calculations
  const kpis = useMemo(
    () => [
      {
        title: "Net Global Revenue",
        value: formatCurrency(safeData.net_global_revenue),
        subtitle: `${period} days`,
        icon: DollarSign,
        color: safeData.net_global_revenue >= 0 ? "success" : "destructive",
        trend: safeData.net_global_revenue > 0 ? "up" : "down",
      },
      {
        title: "Net Profit",
        value: formatCurrency(safeData.net_profit),
        subtitle: "Revenue less posted expenses",
        icon: TrendingUp,
        color: safeData.net_profit >= 0 ? "success" : "destructive",
        trend: safeData.net_profit > 0 ? "up" : "down",
      },
      {
        title: "Total Orders",
        value: safeData.total_orders.toLocaleString(),
        subtitle: "Across branches",
        icon: Receipt,
        color: "primary",
      },
      {
        title: "Internal Transfers",
        value: safeData.internal_transfers.toString(),
        subtitle: "IBT movements",
        icon: Building2,
        color: "warning",
      },
    ],
    [safeData, period]
  );

  if (loading && !data) {
    return (
      <Card className="rounded-xl border border-border bg-card shadow-sm">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-lg font-bold text-foreground">Global Financials</CardTitle>
            <div className="h-8 w-32 animate-pulse rounded bg-muted" />
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-20 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  if (error && !data) {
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

  return (
    <Card className="rounded-xl border border-border bg-card shadow-sm">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="text-lg font-bold text-foreground">Global Financials</CardTitle>
          <div className="flex items-center gap-3">
            {/* Period selector */}
            <Select value={period.toString()} onValueChange={(v) => setPeriod(parseInt(v))}>
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">7 days</SelectItem>
                <SelectItem value="30">30 days</SelectItem>
                <SelectItem value="90">90 days</SelectItem>
                <SelectItem value="365">1 year</SelectItem>
              </SelectContent>
            </Select>

            {/* Branch selector */}
            <Select value={selectedBranchId} onValueChange={setSelectedBranchId}>
              <SelectTrigger className="w-48">
                <SelectValue placeholder="Select branch" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Branches</SelectItem>
                {branches.map((branch) => (
                  <SelectItem key={branch.id} value={branch.id}>
                    {branch.code} - {branch.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              onClick={loadData}
              variant="outline"
              size="sm"
              disabled={loading}
              className="gap-2 border-border text-primary hover:bg-accent"
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* KPI Grid */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {kpis.map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.title}
                className="relative overflow-hidden rounded-lg border border-border bg-muted/60 p-4"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {kpi.title}
                    </p>
                    <p className="text-2xl font-bold text-foreground mt-1">{kpi.value}</p>
                    <div className="flex items-center gap-1 mt-1">
                      {kpi.trend &&
                        (kpi.trend === "up" ? (
                          <TrendingUp className="h-3 w-3 text-success" />
                        ) : (
                          <TrendingDown className="h-3 w-3 text-destructive" />
                        ))}
                      <span className="text-xs text-muted-foreground">{kpi.subtitle}</span>
                    </div>
                  </div>
                  <div
                    className={cn(
                      "flex h-10 w-10 items-center justify-center rounded-full",
                      kpi.color === "success"
                        ? "bg-success-muted"
                        : kpi.color === "destructive"
                          ? "bg-destructive-muted"
                          : kpi.color === "primary"
                            ? "bg-primary/10"
                            : "bg-warning-muted"
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-5 w-5",
                        kpi.color === "success"
                          ? "text-success-strong"
                          : kpi.color === "destructive"
                            ? "text-destructive"
                            : kpi.color === "primary"
                              ? "text-primary"
                              : "text-warning-strong"
                      )}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Branch Breakdown */}
        {safeData.branch_breakdown.length > 0 && (
          <div>
            <h4 className="text-sm font-semibold text-foreground mb-3">Branch Performance</h4>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {safeData.branch_breakdown.map((branch) => (
                <div
                  key={branch.branch.id}
                  className="rounded-lg border border-border bg-card p-4"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <p className="text-sm font-semibold text-foreground">{branch.branch.code}</p>
                      <p className="text-xs text-muted-foreground">{branch.branch.name}</p>
                    </div>
                    <Badge variant="outline" className="text-xs">
                      {branch.orderCount} orders
                    </Badge>
                  </div>
                  <p className="text-lg font-bold text-foreground">
                    {formatCurrency(branch.revenue)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Tax: {formatCurrency(branch.tax)} • Disc: {formatCurrency(branch.discount)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
