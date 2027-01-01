"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  Package,
  RefreshCw,
  Truck,
  UserRound,
  Warehouse,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MetricCard, MetricGrid, PageShell } from "@/components/ui/page-shell";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";
import { useHasPermission } from "@/hooks/use-permissions";
import { authFetch } from "@/lib/api-client";
import { frontendEnv } from "@/lib/env";
import { formatCurrency } from "@/lib/utils";

const API_URL = frontendEnv.NEXT_PUBLIC_API_URL;

type SalesOrderStatus =
  | "DRAFT"
  | "APPROVED"
  | "DISPATCHED"
  | "COMPLETED"
  | "CANCELLED"
  | "DELIVERED"
  | "DELIVERY_FAILED";

interface SalesOrderItem {
  id: string;
  productId: string;
  qtyRequested: number;
  qtyDispatched: number;
  unitPrice: number;
  product: { id: string; name: string; sku: string };
}

interface DispatchNote {
  id: string;
  dnNumber: string;
  dispatchedAt: string;
  items: Array<{ id: string; qtyDispatched: number; productId: string }>;
}

interface SalesOrderDetail {
  id: string;
  soNumber: string;
  status: SalesOrderStatus;
  subtotal: number;
  tax: number;
  totalAmount: number;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
  customer: { id: string; name: string; email?: string | null; phone?: string | null };
  branch: { id: string; name: string; code?: string | null };
  items: SalesOrderItem[];
  dispatchNotes: DispatchNote[];
}

const flushTableClass =
  "p-0 [&_[data-slot=table-container]]:rounded-none [&_[data-slot=table-container]]:border-0 [&_[data-slot=table-container]]:shadow-none";

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function statusClass(status: SalesOrderStatus): string {
  if (["APPROVED", "COMPLETED", "DELIVERED"].includes(status)) {
    return "border border-success-border bg-success-muted text-success-strong";
  }
  if (status === "DISPATCHED") return "border border-info-border bg-info-muted text-info-strong";
  if (status === "DELIVERY_FAILED") {
    return "border border-destructive-border bg-destructive-muted text-destructive-strong";
  }
  return "border border-border bg-muted text-muted-foreground";
}

function DetailSkeleton() {
  return (
    <PageShell
      icon={Package}
      breadcrumb="Sales / Orders / Detail"
      title="Sales Order"
      description="Loading order items, fulfillment progress, and dispatch notes…"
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

function SalesOrderDetailContent() {
  const params = useParams<{ id: string }>();
  const orderId = params.id;
  const router = useRouter();
  const { token, isLoading: authLoading } = useAuth();
  const { showToast } = useToast();
  const { hasPermission } = useHasPermission();
  const canDispatch = hasPermission("warehouse.dispatch.create");

  const [order, setOrder] = useState<SalesOrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadOrder = useCallback(async () => {
    if (!token) {
      if (!authLoading) setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const response = await authFetch(`${API_URL}/v1/sales/orders/${orderId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (!response.ok || !result?.success || !result.data) {
        throw new Error(
          result?.error?.message || result?.message || "Could not load this sales order",
        );
      }
      setOrder(result.data);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not load this sales order";
      setOrder(null);
      setLoadError(message);
      showToast("error", message);
    } finally {
      setLoading(false);
    }
  }, [authLoading, orderId, showToast, token]);

  useEffect(() => {
    if (!token && !authLoading) {
      router.replace("/auth/login");
      return;
    }
    const timer = window.setTimeout(() => {
      void loadOrder();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [authLoading, loadOrder, router, token]);

  const dispatchableQuantity = useMemo(
    () =>
      order?.items.reduce(
        (sum, item) => sum + Math.max(0, item.qtyRequested - item.qtyDispatched),
        0,
      ) ?? 0,
    [order],
  );

  if (loading && !order) {
    return <DetailSkeleton />;
  }

  if (!order) {
    return (
      <PageShell
        icon={Package}
        breadcrumb="Sales / Orders / Unavailable"
        title="Sales order unavailable"
        description={loadError || "The order could not be found or you do not have access to it."}
        actions={
          <Button variant="outline" size="sm" onClick={() => router.push("/dashboard/sales/orders")}>
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Sales Orders
          </Button>
        }
      >
        <Card className="border-border bg-card shadow-sm">
          <CardContent className="flex flex-col items-center justify-center py-14 text-center">
            <AlertCircle className="mb-3 h-10 w-10 text-destructive-strong opacity-80" />
            <h2 className="text-base font-semibold text-foreground">Unable to open sales order</h2>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              {loadError || "Verify the order link or return to the orders list."}
            </p>
            <div className="mt-5 flex gap-2">
              <Button variant="outline" onClick={() => router.push("/dashboard/sales/orders")}>
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Sales Orders
              </Button>
              <Button onClick={() => void loadOrder()}>
                <RefreshCw className="mr-1.5 h-4 w-4" />
                Try again
              </Button>
            </div>
          </CardContent>
        </Card>
      </PageShell>
    );
  }

  const canStartDispatch = canDispatch && dispatchableQuantity > 0 && order.status !== "CANCELLED";
  const totalRequested = order.items.reduce((sum, item) => sum + item.qtyRequested, 0);
  const totalDispatched = order.items.reduce((sum, item) => sum + item.qtyDispatched, 0);
  const fulfillmentPct =
    totalRequested > 0 ? Math.min(100, Math.round((totalDispatched / totalRequested) * 100)) : 0;
  const rawLinesTotal = order.items.reduce(
    (sum, item) => sum + Number(item.unitPrice) * item.qtyRequested,
    0,
  );
  // Older orders stored ex-VAT unit prices (sum of lines matches subtotal); scale them for VAT-inclusive display.
  const isLegacyExVat =
    Number(order.tax) > 0 &&
    Number(order.subtotal) > 0 &&
    Math.abs(rawLinesTotal - Number(order.subtotal)) < 0.05 &&
    Math.abs(Number(order.totalAmount) - (Number(order.subtotal) + Number(order.tax))) < 0.05;
  const vatFactor = isLegacyExVat ? 1 + Number(order.tax) / Number(order.subtotal) : 1;

  return (
    <PageShell
      icon={Package}
      breadcrumb="Sales / Orders"
      title={order.soNumber}
      description={order.customer?.name ?? undefined}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className={statusClass(order.status)}>
            {order.status.replace(/_/g, " ")}
          </Badge>
          <Button variant="outline" size="sm" onClick={() => void loadOrder()} disabled={loading}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/sales/orders">
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Sales Orders
            </Link>
          </Button>
          {canStartDispatch && (
            <Button asChild size="sm">
              <Link href={`/dashboard/sales/orders/${order.id}/dispatch`}>
                <Truck className="mr-1.5 h-4 w-4" />
                Dispatch goods
              </Link>
            </Button>
          )}
        </div>
      }
    >
      <MetricGrid>
        <MetricCard
          title="Order total"
          value={formatCurrency(order.totalAmount)}
          detail={
            Number(order.tax) > 0
              ? `${order.items.length} line item${order.items.length === 1 ? "" : "s"} (incl. ${formatCurrency(order.tax)} VAT)`
              : `${order.items.length} line item${order.items.length === 1 ? "" : "s"}`
          }
          icon={Package}
        />
        <MetricCard
          title="Units dispatched"
          value={`${totalDispatched} / ${totalRequested}`}
          detail={`${fulfillmentPct}% fulfilled`}
          tone={fulfillmentPct === 100 ? "good" : "info"}
          icon={CheckCircle2}
        />
        <MetricCard
          title="Remaining units"
          value={`${dispatchableQuantity} units`}
          detail={dispatchableQuantity === 0 ? "Nothing left to pick" : "Available to dispatch"}
          tone={dispatchableQuantity === 0 ? "good" : "warn"}
          icon={Truck}
        />
        <MetricCard
          title="Dispatch notes"
          value={String(order.dispatchNotes?.length ?? 0)}
          detail="Warehouse shipments recorded"
          icon={Warehouse}
        />
      </MetricGrid>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="overflow-hidden border-border bg-card shadow-sm lg:col-span-2">
          <CardHeader className="border-b border-border pb-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-base">Order items</CardTitle>
                <CardDescription>Ordered quantities and warehouse dispatch progress</CardDescription>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="tabular-nums font-medium">{fulfillmentPct}% dispatched</span>
                <div className="w-24">
                  <Progress value={fulfillmentPct} className="h-1.5" />
                </div>
              </div>
            </div>
          </CardHeader>
          <CardContent className={flushTableClass}>
            <Table numbered>
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableHead>Product</TableHead>
                  <TableHead className="text-right">Ordered</TableHead>
                  <TableHead className="text-right">Dispatched</TableHead>
                  <TableHead className="text-right">Remaining</TableHead>
                  <TableHead className="text-right">Unit price</TableHead>
                  <TableHead className="text-right">Line total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {order.items.map((item) => {
                  const remaining = Math.max(0, item.qtyRequested - item.qtyDispatched);
                  return (
                    <TableRow key={item.id}>
                      <TableCell>
                        <div className="font-medium text-foreground">
                          {item.product?.name ?? "Unknown product"}
                        </div>
                        <div className="font-mono text-xs text-muted-foreground">
                          {item.product?.sku ?? "—"}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{item.qtyRequested}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {item.qtyDispatched}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {remaining === 0 ? (
                          <Badge
                            variant="outline"
                            className="bg-success-muted text-success-strong border-success-border"
                          >
                            Done
                          </Badge>
                        ) : (
                          <span className="font-semibold text-warning-strong">{remaining}</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatCurrency(Number(item.unitPrice) * vatFactor)}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatCurrency(Number(item.unitPrice) * item.qtyRequested * vatFactor)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card className="h-fit border-border bg-card shadow-sm lg:sticky lg:top-6">
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="text-base">Order information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            <div className="flex gap-3">
              <UserRound className="mt-0.5 h-4 w-4 text-muted-foreground" />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Customer</p>
                {order.customer?.id ? (
                  <Link
                    href={`/dashboard/crm/customers/${order.customer.id}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {order.customer.name}
                  </Link>
                ) : (
                  <p className="font-medium">{order.customer?.name ?? "—"}</p>
                )}
                {order.customer?.phone && (
                  <p className="text-xs text-muted-foreground">{order.customer.phone}</p>
                )}
              </div>
            </div>
            <div className="flex gap-3">
              <Warehouse className="mt-0.5 h-4 w-4 text-muted-foreground" />
              <div>
                <p className="text-xs text-muted-foreground">Branch</p>
                <p className="font-medium">{order.branch?.name ?? "—"}</p>
              </div>
            </div>
            <div className="flex gap-3">
              <CalendarDays className="mt-0.5 h-4 w-4 text-muted-foreground" />
              <div>
                <p className="text-xs text-muted-foreground">Created</p>
                <p className="font-medium">{formatDate(order.createdAt)}</p>
              </div>
            </div>
            {order.notes && (
              <div className="border-t border-border pt-4">
                <p className="text-xs text-muted-foreground">Notes</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">{order.notes}</p>
              </div>
            )}
            <div className="border-t border-border pt-4 text-sm">
              <div className="flex justify-between py-1">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="tabular-nums">{formatCurrency(order.subtotal)}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-muted-foreground">Tax</span>
                <span className="tabular-nums">{formatCurrency(order.tax)}</span>
              </div>
              <div className="mt-2 flex justify-between border-t border-border pt-3 font-semibold">
                <span>Total</span>
                <span className="tabular-nums text-primary">{formatCurrency(order.totalAmount)}</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="border-border bg-card shadow-sm">
        <CardHeader className="border-b border-border pb-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Dispatch history</CardTitle>
              <CardDescription>Dispatch notes recorded against this order</CardDescription>
            </div>
            <Badge variant="outline" className="bg-muted text-muted-foreground border-border tabular-nums">
              {order.dispatchNotes?.length ?? 0}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {!order.dispatchNotes?.length ? (
            <div className="rounded-lg border border-dashed border-border bg-muted/20 p-8 text-center text-sm text-muted-foreground">
              <Truck className="mx-auto mb-2 h-7 w-7 opacity-40" />
              No goods have been dispatched yet.
            </div>
          ) : (
            <div className="space-y-3">
              {[...order.dispatchNotes]
                .sort(
                  (a, b) =>
                    new Date(b.dispatchedAt).getTime() - new Date(a.dispatchedAt).getTime(),
                )
                .map((note) => (
                  <div
                    key={note.id}
                    className="flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-3">
                      <Truck className="mt-0.5 h-4 w-4 text-primary" />
                      <div>
                        <p className="font-mono font-semibold text-foreground">{note.dnNumber}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatDate(note.dispatchedAt)}
                        </p>
                      </div>
                    </div>
                    <Badge variant="secondary" className="w-fit font-mono text-xs tabular-nums">
                      {(note.items ?? []).length} line{(note.items ?? []).length === 1 ? "" : "s"} ·{" "}
                      {(note.items ?? []).reduce((sum, item) => sum + item.qtyDispatched, 0)} units
                    </Badge>
                  </div>
                ))}
            </div>
          )}
        </CardContent>
      </Card>
    </PageShell>
  );
}

export default function SalesOrderDetailPage() {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <SalesOrderDetailContent />
    </Suspense>
  );
}
