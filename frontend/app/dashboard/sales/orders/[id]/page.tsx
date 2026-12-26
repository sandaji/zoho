"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarDays,
  Loader2,
  RefreshCw,
  Truck,
  UserRound,
  Warehouse,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
  "DRAFT" | "APPROVED" | "DISPATCHED" | "COMPLETED" | "CANCELLED" | "DELIVERED" | "DELIVERY_FAILED";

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
  if (status === "DELIVERY_FAILED")
    return "border border-destructive-border bg-destructive-muted text-destructive-strong";
  return "border border-border bg-muted text-muted-foreground";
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
          result?.error?.message || result?.message || "Could not load this sales order"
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
    void loadOrder();
  }, [authLoading, loadOrder, router, token]);

  const dispatchableQuantity = useMemo(
    () =>
      order?.items.reduce(
        (sum, item) => sum + Math.max(0, item.qtyRequested - item.qtyDispatched),
        0
      ) ?? 0,
    [order]
  );

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <span className="sr-only">Loading sales order</span>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center">
        <h1 className="text-2xl font-bold text-foreground">Sales order unavailable</h1>
        <p className="mt-2 text-muted-foreground">
          {loadError || "The order could not be found or you do not have access to it."}
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <Button variant="outline" onClick={() => router.push("/dashboard/sales/orders")}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Sales Orders
          </Button>
          <Button onClick={() => void loadOrder()}>
            <RefreshCw className="mr-2 h-4 w-4" /> Try again
          </Button>
        </div>
      </div>
    );
  }

  const canStartDispatch = canDispatch && dispatchableQuantity > 0 && order.status !== "CANCELLED";
  const totalRequested = order.items.reduce((sum, item) => sum + item.qtyRequested, 0);
  const totalDispatched = order.items.reduce((sum, item) => sum + item.qtyDispatched, 0);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link
            href="/dashboard/sales/orders"
            className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Sales Orders
          </Link>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {order.soNumber}
            </h1>
            <span
              className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${statusClass(order.status)}`}
            >
              {order.status.replace(/_/g, " ")}
            </span>
          </div>
          <p className="mt-1 text-muted-foreground">Sales order details and fulfillment progress</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => void loadOrder()} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
          {canStartDispatch && (
            <Link href={`/dashboard/sales/orders/${order.id}/dispatch`}>
              <Button>
                <Truck className="mr-2 h-4 w-4" /> Dispatch goods
              </Button>
            </Link>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Order total</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-foreground">
              {formatCurrency(order.totalAmount)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Units dispatched</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-foreground">
              {totalDispatched}{" "}
              <span className="text-base font-medium text-muted-foreground">
                of {totalRequested}
              </span>
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Dispatch notes</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-foreground">
              {order.dispatchNotes?.length ?? 0}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Order items</CardTitle>
            <CardDescription>Ordered quantities and warehouse dispatch progress</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <Table numbered>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead>SKU</TableHead>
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
                        <TableCell className="font-medium">
                          {item.product?.name ?? "Unknown product"}
                        </TableCell>
                        <TableCell className="font-mono text-muted-foreground">
                          {item.product?.sku ?? "—"}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {item.qtyRequested}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {item.qtyDispatched}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{remaining}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatCurrency(item.unitPrice)}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {formatCurrency(item.unitPrice * item.qtyRequested)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Order information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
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
                  <p className="text-sm text-muted-foreground">{order.customer.phone}</p>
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
                <span>{formatCurrency(order.subtotal)}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-muted-foreground">Tax</span>
                <span>{formatCurrency(order.tax)}</span>
              </div>
              <div className="mt-2 flex justify-between border-t border-border pt-3 font-semibold">
                <span>Total</span>
                <span>{formatCurrency(order.totalAmount)}</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Dispatch history</CardTitle>
          <CardDescription>Dispatch notes recorded against this order</CardDescription>
        </CardHeader>
        <CardContent>
          {!order.dispatchNotes?.length ? (
            <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              No goods have been dispatched yet.
            </p>
          ) : (
            <div className="space-y-3">
              {[...order.dispatchNotes]
                .sort(
                  (a, b) => new Date(b.dispatchedAt).getTime() - new Date(a.dispatchedAt).getTime()
                )
                .map((note) => (
                  <div
                    key={note.id}
                    className="flex flex-col gap-2 rounded-lg border border-border p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-3">
                      <Truck className="mt-0.5 h-4 w-4 text-primary" />
                      <div>
                        <p className="font-semibold text-foreground">{note.dnNumber}</p>
                        <p className="text-sm text-muted-foreground">
                          {formatDate(note.dispatchedAt)}
                        </p>
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {(note.items ?? []).length} line{(note.items ?? []).length === 1 ? "" : "s"} ·{" "}
                      {(note.items ?? []).reduce((sum, item) => sum + item.qtyDispatched, 0)} units
                    </p>
                  </div>
                ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function DetailFallback() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
      <span className="sr-only">Loading sales order</span>
    </div>
  );
}

export default function SalesOrderDetailPage() {
  return (
    <Suspense fallback={<DetailFallback />}>
      <SalesOrderDetailContent />
    </Suspense>
  );
}
