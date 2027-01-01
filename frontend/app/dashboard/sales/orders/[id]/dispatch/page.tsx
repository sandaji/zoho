"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Package,
  RefreshCw,
  Truck,
  Warehouse as WarehouseIcon,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MetricCard, MetricGrid, PageShell } from "@/components/ui/page-shell";
import { Progress } from "@/components/ui/progress";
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
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";
import { formatCurrency } from "@/lib/utils";
import { frontendEnv } from "@/lib/env";
import { authFetch } from "@/lib/api-client";

const API_URL = frontendEnv.NEXT_PUBLIC_API_URL;

interface SalesOrderItem {
  id: string;
  product: {
    id: string;
    name: string;
    sku: string;
  };
  qtyRequested: number;
  qtyDispatched: number;
  unitPrice: number;
}

interface SalesOrder {
  id: string;
  soNumber: string;
  status: string;
  customer: {
    id: string;
    name: string;
  };
  branch: {
    id: string;
    name: string;
  };
  items: SalesOrderItem[];
  totalAmount: number;
}

interface Warehouse {
  id: string;
  name: string;
  code: string;
}

interface DispatchLineItem {
  soItemId: string;
  qtyToDispatch: number;
}

const ORDER_STATUS_BADGE: Record<string, string> = {
  DRAFT: "bg-muted text-muted-foreground border-border",
  CONFIRMED: "bg-info-muted text-info-strong border-info-border",
  PARTIALLY_DISPATCHED: "bg-warning-muted text-warning-strong border-warning-border",
  DISPATCHED: "bg-success-muted text-success-strong border-success-border",
  INVOICED: "bg-primary/10 text-primary border-primary/25",
  PAID: "bg-success-muted text-success-strong border-success-border",
  CANCELLED: "bg-destructive-muted text-destructive-strong border-destructive-border",
};

const flushTableClass =
  "p-0 [&_[data-slot=table-container]]:rounded-none [&_[data-slot=table-container]]:border-0 [&_[data-slot=table-container]]:shadow-none";

export default function SalesOrderDispatchPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const { token } = useAuth();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [salesOrder, setSalesOrder] = useState<SalesOrder | null>(null);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseId, setWarehouseId] = useState("");
  const [notes, setNotes] = useState("");
  const [dispatchQuantities, setDispatchQuantities] = useState<Record<string, number>>({});

  const fetchDispatchData = useCallback(async () => {
    if (!token) return null;
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const [soRes, whRes] = await Promise.all([
      authFetch(`${API_URL}/v1/sales/orders/${id}`, { headers }),
      authFetch(`${API_URL}/v1/warehouses`, { headers }),
    ]);

    if (!soRes.ok) {
      throw new Error("Failed to load sales order");
    }

    const soData = await soRes.json();
    const whData = whRes.ok ? await whRes.json() : { data: [] };

    return {
      order: soData.data as SalesOrder,
      warehouses: (whData.data || []) as Warehouse[],
    };
  }, [id, token]);

  useEffect(() => {
    if (!token) {
      router.push("/auth/login");
      return;
    }

    let cancelled = false;
    void fetchDispatchData()
      .then((res) => {
        if (cancelled || !res) return;
        setSalesOrder(res.order);
        setWarehouses(res.warehouses);
        setLoadError(null);

        const initialQuantities: Record<string, number> = {};
        res.order.items.forEach((item) => {
          initialQuantities[item.id] = 0;
        });
        setDispatchQuantities(initialQuantities);

        if (res.warehouses.length > 0) {
          setWarehouseId((prev) => prev || res.warehouses[0].id);
        }
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("Failed to load data:", error);
        const msg =
          error instanceof Error ? error.message : "Failed to load sales order or warehouses";
        setLoadError(msg);
        showToast("error", "Failed to load sales order or warehouses");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, router, fetchDispatchData, showToast]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await fetchDispatchData();
      if (!res) return;
      setSalesOrder(res.order);
      setWarehouses(res.warehouses);
      setLoadError(null);
      if (res.warehouses.length > 0) {
        setWarehouseId((prev) => prev || res.warehouses[0].id);
      }
      setDispatchQuantities((prev) => {
        const next: Record<string, number> = {};
        res.order.items.forEach((item) => {
          const available = Math.max(0, item.qtyRequested - item.qtyDispatched);
          next[item.id] = Math.min(prev[item.id] ?? 0, available);
        });
        return next;
      });
    } catch (error) {
      showToast(
        "error",
        error instanceof Error ? error.message : "Failed to refresh dispatch data",
      );
    } finally {
      setRefreshing(false);
    }
  };

  if (loading) {
    return (
      <PageShell
        icon={Truck}
        breadcrumb="Sales / Orderrr / Dispatch"
        title="Dispatch Sales Order"
        description="Preparing fulfillment quantities and warehouse inventory sources."
      >
        <MetricGrid>
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl" />
          ))}
        </MetricGrid>
        <div className="grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-80 w-full rounded-xl lg:col-span-2" />
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
      </PageShell>
    );
  }

  if (!salesOrder) {
    return (
      <PageShell
        icon={Truck}
        breadcrumb="Sales / Orders / Dispatch"
        title="Sales Order Not Found"
        description={loadError ?? "We could not load this sales order for dispatch."}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/sales/orders">
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              All Orders
            </Link>
          </Button>
        }
      >
        <Card className="border-border bg-card shadow-sm">
          <CardContent className="flex flex-col items-center justify-center py-14 text-center">
            <AlertCircle className="mb-3 h-10 w-10 text-destructive-strong opacity-80" />
            <h2 className="text-base font-semibold text-foreground">Unable to load order</h2>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              {loadError ?? "The requested sales order may have been removed or you lack access."}
            </p>
            <div className="mt-5 flex gap-2">
              <Button variant="outline" onClick={() => router.back()}>
                Go Back
              </Button>
              <Button onClick={() => void handleRefresh()} disabled={refreshing}>
                {refreshing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Retry
              </Button>
            </div>
          </CardContent>
        </Card>
      </PageShell>
    );
  }

  const totalRequested = salesOrder.items.reduce((sum, item) => sum + item.qtyRequested, 0);
  const totalDispatched = salesOrder.items.reduce((sum, item) => sum + item.qtyDispatched, 0);
  const totalRemaining = Math.max(0, totalRequested - totalDispatched);
  const totalToDispatch = Object.values(dispatchQuantities).reduce((sum, qty) => sum + qty, 0);
  const selectedLines = salesOrder.items.filter((item) => (dispatchQuantities[item.id] ?? 0) > 0).length;
  const dispatchValue = salesOrder.items.reduce(
    (sum, item) => sum + (dispatchQuantities[item.id] ?? 0) * Number(item.unitPrice || 0),
    0,
  );
  const isFullyDispatched = salesOrder.status === "DISPATCHED" || totalRemaining === 0;

  const fillAllRemaining = () => {
    const next: Record<string, number> = {};
    salesOrder.items.forEach((item) => {
      next[item.id] = Math.max(0, item.qtyRequested - item.qtyDispatched);
    });
    setDispatchQuantities(next);
  };

  const clearQuantities = () => {
    const next: Record<string, number> = {};
    salesOrder.items.forEach((item) => {
      next[item.id] = 0;
    });
    setDispatchQuantities(next);
  };

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!warehouseId) {
      showToast("error", "Please select a warehouse");
      return;
    }

    if (totalToDispatch === 0) {
      showToast("error", "Please specify at least one item to dispatch");
      return;
    }

    const items: DispatchLineItem[] = [];
    for (const soItem of salesOrder.items) {
      const qty = dispatchQuantities[soItem.id] || 0;
      if (qty > 0) {
        const availableToDispatch = soItem.qtyRequested - soItem.qtyDispatched;
        if (qty > availableToDispatch) {
          showToast(
            "error",
            `Cannot dispatch ${qty} units of ${soItem.product.name}. Only ${availableToDispatch} units available.`,
          );
          return;
        }
        items.push({
          soItemId: soItem.id,
          qtyToDispatch: qty,
        });
      }
    }

    if (items.length === 0) {
      showToast("error", "Please specify quantities to dispatch");
      return;
    }

    setSubmitting(true);

    try {
      const response = await authFetch(`${API_URL}/v1/sales/orders/${id}/dispatch`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          warehouseId,
          items,
          notes,
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to dispatch goods");
      }

      const result = await response.json();
      showToast("success", `Dispatch note ${result.data.dnNumber} created successfully`);
      router.push(`/dashboard/sales/orders/${id}`);
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "Failed to dispatch goods");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageShell
      icon={Truck}
      breadcrumb={`Sales / Orders / ${salesOrder.soNumber} / Dispatch`}
      title={`Dispatch — ${salesOrder.soNumber}`}
      description={`Customer: ${salesOrder.customer.name} · Branch: ${salesOrder.branch.name}`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant="outline"
            className={
              ORDER_STATUS_BADGE[salesOrder.status] ??
              "bg-muted text-muted-foreground border-border"
            }
          >
            {salesOrder.status.replace(/_/g, " ")}
          </Badge>
          <Button variant="outline" size="sm" onClick={() => void handleRefresh()} disabled={refreshing}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`/dashboard/sales/orders/${salesOrder.id}`}>
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Back to Order
            </Link>
          </Button>
        </div>
      }
    >
      <MetricGrid>
        <MetricCard
          title="Order Total"
          value={formatCurrency(salesOrder.totalAmount)}
          detail={salesOrder.branch.name}
          icon={Package}
        />
        <MetricCard
          title="Requested Qty"
          value={`${totalRequested} units`}
          detail={`${salesOrder.items.length} line item${salesOrder.items.length === 1 ? "" : "s"}`}
          tone="info"
          icon={Package}
        />
        <MetricCard
          title="Remaining to Dispatch"
          value={`${totalRemaining} units`}
          detail={`${totalDispatched} already dispatched`}
          tone={totalRemaining === 0 ? "good" : "warn"}
          icon={Truck}
        />
        <MetricCard
          title="Dispatching Now"
          value={`${totalToDispatch} units`}
          detail={totalToDispatch > 0 ? `Est. value ${formatCurrency(dispatchValue)}` : "Select quantities below"}
          tone={totalToDispatch > 0 ? "info" : "default"}
          icon={CheckCircle2}
        />
      </MetricGrid>

      {/* {isFullyDispatched && (
        <Alert className="border-success-border bg-success-muted text-success-strong">
          <CheckCircle2 className="h-4 w-4 text-success-strong" />
          <AlertTitle>Order fully dispatched</AlertTitle>
          <AlertDescription className="text-success-strong/90">
            All requested quantities on {salesOrder.soNumber} have already been dispatched. Review the dispatch history on the order detail page.
          </AlertDescription>
        </Alert>
      )} */}

      {warehouses.length === 0 && (
        <Alert className="border-warning-border bg-warning-muted text-warning-strong">
          <AlertCircle className="h-4 w-4 text-warning-strong" />
          <AlertTitle>No warehouses available</AlertTitle>
          <AlertDescription className="text-warning-strong/90">
            Create or enable a warehouse before generating a dispatch note.
          </AlertDescription>
        </Alert>
      )}

      <form onSubmit={handleDispatch} className="grid gap-6 lg:grid-cols-3">
        {/* Line Items Table */}
        <Card className="overflow-hidden border-border bg-card shadow-sm lg:col-span-2">
          <CardHeader className="border-b border-border pb-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-base">Items to Dispatch</CardTitle>
                <CardDescription>
                  Specify quantities to pick and ship from inventory against each order line.
                </CardDescription>
              </div>
              {!isFullyDispatched && (
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={fillAllRemaining}>
                    Dispatch All Remaining
                  </Button>
                  {totalToDispatch > 0 && (
                    <Button type="button" variant="ghost" size="sm" onClick={clearQuantities}>
                      Clear
                    </Button>
                  )}
                </div>
              )}
            </div>
          </CardHeader>
          <CardContent className={flushTableClass}>
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableHead>Product</TableHead>
                  <TableHead className="text-right">Requested</TableHead>
                  <TableHead className="text-right">Dispatched</TableHead>
                  <TableHead className="text-right">Available</TableHead>
                  <TableHead className="w-32">Progress</TableHead>
                  <TableHead className="text-right">Dispatch Now</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {salesOrder.items.map((item) => {
                  const availableToDispatch = Math.max(0, item.qtyRequested - item.qtyDispatched);
                  const dispatchingNow = dispatchQuantities[item.id] || 0;
                  const pct =
                    item.qtyRequested > 0
                      ? Math.min(100, Math.round(((item.qtyDispatched + dispatchingNow) / item.qtyRequested) * 100))
                      : 0;

                  return (
                    <TableRow key={item.id}>
                      <TableCell>
                        <div className="font-medium text-foreground">{item.product.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">
                          SKU: {item.product.sku}
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {item.qtyRequested}
                      </TableCell>
                      <TableCell className="text-right font-medium text-muted-foreground tabular-nums">
                        {item.qtyDispatched}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {availableToDispatch === 0 ? (
                          <Badge
                            variant="outline"
                            className="bg-success-muted text-success-strong border-success-border"
                          >
                            Done
                          </Badge>
                        ) : (
                          <span className="font-semibold text-warning-strong">{availableToDispatch}</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
                            <span>{pct}%</span>
                          </div>
                          <Progress value={pct} className="h-1.5" />
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Input
                            type="number"
                            min={0}
                            max={availableToDispatch}
                            value={dispatchingNow}
                            aria-label={`Dispatch quantity for ${item.product.name}`}
                            onChange={(e) => {
                              const raw = parseInt(e.target.value, 10);
                              const safeVal = Number.isNaN(raw) ? 0 : Math.max(0, raw);
                              setDispatchQuantities({
                                ...dispatchQuantities,
                                [item.id]: Math.min(safeVal, availableToDispatch),
                              });
                            }}
                            className="w-20 text-right tabular-nums"
                            disabled={availableToDispatch === 0}
                          />
                          {availableToDispatch > 0 && dispatchingNow < availableToDispatch && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-8 px-2 text-xs text-primary"
                              onClick={() =>
                                setDispatchQuantities({
                                  ...dispatchQuantities,
                                  [item.id]: availableToDispatch,
                                })
                              }
                            >
                              Max
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Warehouse Configuration & Summary Sidebar */}
        <div className="h-fit space-y-6 lg:sticky lg:top-6">
          {!isFullyDispatched && (
            <Card className="border-border bg-card shadow-sm">
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <WarehouseIcon className="h-4 w-4 text-primary" />
                  Dispatch Configuration
                </CardTitle>
                <CardDescription>Select fulfillment warehouse and delivery notes.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 pt-4">
                <div className="space-y-1.5">
                  <Label htmlFor="warehouse">Source Warehouse *</Label>
                  <Select value={warehouseId} onValueChange={setWarehouseId}>
                    <SelectTrigger id="warehouse">
                      <SelectValue placeholder="Select warehouse" />
                    </SelectTrigger>
                    <SelectContent>
                      {warehouses.map((wh) => (
                        <SelectItem key={wh.id} value={wh.id}>
                          {wh.name} ({wh.code})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="notes">Dispatch Notes</Label>
                  <Textarea
                    id="notes"
                    placeholder="Driver details, waybill reference, or special handling instructions..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={4}
                  />
                </div>
              </CardContent>
            </Card>
          )}

          <Card className="border-border bg-card shadow-sm">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">
                {isFullyDispatched ? "Fulfillment Complete" : "Dispatch Summary"}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Lines selected</span>
                <span className="font-medium tabular-nums">
                  {selectedLines} of {salesOrder.items.length}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Units to dispatch</span>
                <span className="font-semibold text-foreground tabular-nums">{totalToDispatch}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Dispatch value (est.)</span>
                <span className="font-medium tabular-nums">{formatCurrency(dispatchValue)}</span>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-3">
                <span className="text-muted-foreground">Sales order total</span>
                <span className="font-bold text-foreground tabular-nums">
                  {formatCurrency(salesOrder.totalAmount)}
                </span>
              </div>

              {isFullyDispatched ? (
                <div className="flex flex-col gap-2 pt-3">
                  <Button asChild className="w-full">
                    <Link href={`/dashboard/sales/orders/${salesOrder.id}`}>
                      View Order &amp; History
                    </Link>
                  </Button>
                  <Button asChild variant="outline" className="w-full">
                    <Link href="/dashboard/sales/orders">All Sales Orders</Link>
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-2 pt-3">
                  <Button
                    type="submit"
                    disabled={submitting || totalToDispatch === 0 || !warehouseId}
                    className="w-full"
                  >
                    {submitting ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Truck className="mr-2 h-4 w-4" />
                    )}
                    Create Dispatch Note
                  </Button>
                  <Button type="button" variant="outline" className="w-full" onClick={() => router.back()}>
                    Cancel
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </form>
    </PageShell>
  );
}
