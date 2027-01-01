"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  ClipboardList,
  Layers,
  Package,
  PackagePlus,
  RefreshCw,
  Truck,
  Warehouse,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MetricCard, MetricGrid, PageShell } from "@/components/ui/page-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/lib/auth-context";
import { warehouseService } from "@/lib/warehouse.service";

interface WarehouseStats {
  totalUnitsOnHand?: number;
  unitsInTransit?: number;
  pendingGRN?: number;
  stockAlerts?: number;
  outOfStockCount?: number;
}

interface StockMovementRow {
  id: string;
  type: string;
  quantity: number;
  createdAt: string;
  product?: { name?: string; sku?: string } | null;
  warehouse?: { name?: string } | null;
  bin?: { code?: string } | null;
}

const MOVEMENT_BADGES: Record<string, string> = {
  INBOUND: "bg-success-muted text-success-strong border-success-border",
  TRANSFER_IN: "bg-success-muted text-success-strong border-success-border",
  OUTBOUND: "bg-muted text-muted-foreground border-border",
  TRANSFER_OUT: "bg-warning-muted text-warning-strong border-warning-border",
  IN_TRANSIT: "bg-warning-muted text-warning-strong border-warning-border",
  ADJUSTMENT: "bg-info-muted text-info-strong border-info-border",
};

export default function WarehouseDashboard() {
  const { token } = useAuth();
  const [stats, setStats] = useState<WarehouseStats | null>(null);
  const [movements, setMovements] = useState<StockMovementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchWarehouseData = useCallback(async () => {
    if (!token) return null;
    const [statsRes, movementsRes] = await Promise.all([
      warehouseService.getWarehouseStats(undefined, token),
      warehouseService.getStockMovements({ page: 1, limit: 10 }, token),
    ]);
    return {
      stats: (statsRes.data ?? null) as WarehouseStats | null,
      movements: (movementsRes.data ?? []) as StockMovementRow[],
    };
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    void fetchWarehouseData()
      .then((res) => {
        if (cancelled || !res) return;
        setStats(res.stats);
        setMovements(res.movements);
      })
      .catch((error) => {
        if (!cancelled) {
          toast.error("Failed to load warehouse data");
          console.error(error);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, fetchWarehouseData]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await fetchWarehouseData();
      if (!res) return;
      setStats(res.stats);
      setMovements(res.movements);
    } catch (error) {
      toast.error("Failed to load warehouse data");
      console.error(error);
    } finally {
      setRefreshing(false);
    }
  };

  if (loading) {
    return (
      <PageShell
        icon={Warehouse}
        breadcrumb="Operations / Warehouse"
        title="Warehouse Management"
        description="Monitor multi-branch inventory, inbound receipts, bin allocations, and stock movements."
      >
        <MetricGrid>
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl" />
          ))}
        </MetricGrid>
        <Skeleton className="h-72 w-full rounded-xl" />
      </PageShell>
    );
  }

  const unitsInTransit = stats?.unitsInTransit || 0;
  const pendingGrn = stats?.pendingGRN || 0;
  const stockAlerts = stats?.stockAlerts || stats?.outOfStockCount || 0;

  return (
    <PageShell
      icon={Warehouse}
      breadcrumb="Operations / Warehouse"
      title="Warehouse Management"
      description="Monitor multi-branch inventory, inbound receipts, bin allocations, and stock movements."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
          >
            <RefreshCw className={`mr-1.5 h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button asChild size="sm">
            <Link href="/dashboard/inventory/stock-transfer">
              <ArrowRightLeft className="mr-1.5 h-4 w-4" />
              Manage Transfers
            </Link>
          </Button>
        </div>
      }
    >
      <MetricGrid>
        <MetricCard
          title="Total Units on Hand"
          value={Number(stats?.totalUnitsOnHand || 0).toLocaleString()}
          detail="Available in active bins"
          tone="good"
          icon={Package}
        />
        <MetricCard
          title="Units In-Transit"
          value={Number(unitsInTransit).toLocaleString()}
          detail="Pending arrival"
          tone={unitsInTransit > 0 ? "warn" : "default"}
          icon={Truck}
        />
        <MetricCard
          title="Pending GRN"
          value={Number(pendingGrn).toLocaleString()}
          detail="Awaiting put-away"
          tone={pendingGrn > 0 ? "info" : "default"}
          icon={ClipboardList}
        />
        <MetricCard
          title="Stock Alerts (OOS)"
          value={Number(stockAlerts).toLocaleString()}
          detail="Critical discrepancies / OOS"
          tone={stockAlerts > 0 ? "bad" : "good"}
          icon={AlertTriangle}
        />
      </MetricGrid>

      <Card className="border-border bg-card shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-3">
          <div>
            <CardTitle className="text-base">Recent Stock Movements</CardTitle>
            <CardDescription>Latest warehouse inbound, outbound, and transfer events.</CardDescription>
          </div>
          <Button asChild variant="ghost" size="sm" className="text-primary">
            <Link href="/dashboard/inventory">
              View Ledger <ArrowRight className="ml-1.5 h-4 w-4" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="pt-4">
          {movements.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-muted/20 py-10 text-center text-sm text-muted-foreground">
              <Package className="mx-auto mb-2 h-7 w-7 opacity-40" />
              No recent stock movements recorded.
            </div>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {movements.map((movement) => (
                <div
                  key={movement.id}
                  className="flex flex-col gap-3 p-4 transition-colors hover:bg-muted/30 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3 sm:items-center">
                    <Badge
                      variant="outline"
                      className={
                        MOVEMENT_BADGES[movement.type] ??
                        "bg-muted text-muted-foreground border-border"
                      }
                    >
                      {movement.type.replace(/_/g, " ")}
                    </Badge>
                    <div>
                      <p className="font-medium text-foreground">
                        {movement.product?.name ?? "Unknown product"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {movement.warehouse?.name ?? "—"} · SKU: {movement.product?.sku ?? "—"}
                        {movement.bin?.code ? ` · Bin: ${movement.bin.code}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="text-left sm:text-right">
                    <p className="font-semibold tabular-nums text-foreground">
                      {movement.quantity > 0 ? `+${movement.quantity}` : movement.quantity} units
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(movement.createdAt).toLocaleString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Link href="/dashboard/warehouse/receipts" className="group">
          <Card className="h-full border-border bg-card shadow-sm transition-all hover:border-primary/40 hover:shadow-md">
            <CardContent className="pt-6">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <PackagePlus className="h-5 w-5" />
              </div>
              <h3 className="mb-1 text-base font-semibold text-foreground group-hover:text-primary">
                Receive Goods (GRN)
              </h3>
              <p className="text-sm text-muted-foreground">
                Process incoming supplier deliveries to warehouse staging.
              </p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/dashboard/inventory/stock-transfer" className="group">
          <Card className="h-full border-border bg-card shadow-sm transition-all hover:border-primary/40 hover:shadow-md">
            <CardContent className="pt-6">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-warning-muted text-warning-strong">
                <ArrowRightLeft className="h-5 w-5" />
              </div>
              <h3 className="mb-1 text-base font-semibold text-foreground group-hover:text-primary">
                Transfer Stock
              </h3>
              <p className="text-sm text-muted-foreground">
                Initiate inter-branch or zone inventory transfers.
              </p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/dashboard/warehouse/bins" className="group">
          <Card className="h-full border-border bg-card shadow-sm transition-all hover:border-primary/40 hover:shadow-md">
            <CardContent className="pt-6">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-info-muted text-info-strong">
                <Layers className="h-5 w-5" />
              </div>
              <h3 className="mb-1 text-base font-semibold text-foreground group-hover:text-primary">
                Bin Management &amp; Put-away
              </h3>
              <p className="text-sm text-muted-foreground">
                Move received items from inbound staging to final storage bins.
              </p>
            </CardContent>
          </Card>
        </Link>
      </div>
    </PageShell>
  );
}
