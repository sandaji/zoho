"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Truck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MetricCard, MetricGrid, PageShell } from "@/components/ui/page-shell";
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
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";
import { useHasPermission } from "@/hooks/use-permissions";
import { authFetch } from "@/lib/api-client";
import { frontendEnv } from "@/lib/env";
import { formatCurrency } from "@/lib/utils";

const API_URL = frontendEnv.NEXT_PUBLIC_API_URL;
const PAGE_SIZE = 50;

type SalesOrderStatus =
  | "DRAFT"
  | "APPROVED"
  | "DISPATCHED"
  | "COMPLETED"
  | "CANCELLED"
  | "DELIVERED"
  | "DELIVERY_FAILED";

interface SalesOrderRow {
  id: string;
  soNumber: string;
  status: SalesOrderStatus;
  totalAmount: number;
  createdAt: string;
  customer?: { id: string; name: string } | null;
  branch?: { id: string; name: string } | null;
  items?: Array<{ id: string; qtyRequested: number; qtyDispatched: number }>;
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

const STATUS_OPTIONS: Array<{ value: SalesOrderStatus | "ALL"; label: string }> = [
  { value: "ALL", label: "All statuses" },
  { value: "DRAFT", label: "Draft" },
  { value: "APPROVED", label: "Approved" },
  { value: "DISPATCHED", label: "Dispatched" },
  { value: "COMPLETED", label: "Completed" },
  { value: "DELIVERED", label: "Delivered" },
  { value: "DELIVERY_FAILED", label: "Delivery failed" },
  { value: "CANCELLED", label: "Cancelled" },
];

const STATUS_CLASS: Record<SalesOrderStatus, string> = {
  DRAFT: "border border-border bg-muted text-muted-foreground",
  APPROVED: "border border-info-border bg-info-muted text-info-strong",
  DISPATCHED: "border border-success-border bg-success-muted text-success-strong",
  COMPLETED: "border border-success-border bg-success-muted text-success-strong",
  DELIVERED: "border border-success-border bg-success-muted text-success-strong",
  DELIVERY_FAILED: "border border-destructive-border bg-destructive-muted text-destructive-strong",
  CANCELLED: "border border-border bg-muted text-muted-foreground",
};

const flushTableClass =
  "p-0 [&_[data-slot=table-container]]:rounded-none [&_[data-slot=table-container]]:border-0 [&_[data-slot=table-container]]:shadow-none";

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export default function SalesOrdersPage() {
  const { token, isLoading: authLoading } = useAuth();
  const { showToast } = useToast();
  const { hasPermission } = useHasPermission();
  const canCreate = hasPermission("sales.order.create");
  const canDispatch = hasPermission("warehouse.dispatch.create");

  const [orders, setOrders] = useState<SalesOrderRow[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    pages: 0,
  });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<SalesOrderStatus | "ALL">("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const fetchOrders = useCallback(async () => {
    if (!token) {
      if (!authLoading) setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const query = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      if (status !== "ALL") query.set("status", status);
      const response = await authFetch(`${API_URL}/v1/sales/orders?${query}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (!response.ok || !result?.success) {
        throw new Error(result?.error?.message || result?.message || "Could not load sales orders");
      }
      setOrders(Array.isArray(result.data) ? result.data : []);
      setPagination(result.pagination ?? { page, limit: PAGE_SIZE, total: 0, pages: 0 });
    } catch (error) {
      setOrders([]);
      setPagination({ page, limit: PAGE_SIZE, total: 0, pages: 0 });
      showToast("error", error instanceof Error ? error.message : "Could not load sales orders");
    } finally {
      setLoading(false);
    }
  }, [authLoading, page, showToast, status, token]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void fetchOrders();
    }, 0);
    return () => window.clearTimeout(id);
  }, [fetchOrders]);

  const visibleOrders = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return orders;
    return orders.filter((order) =>
      [order.soNumber, order.customer?.name, order.branch?.name].some((value) =>
        value?.toLowerCase().includes(needle),
      ),
    );
  }, [orders, search]);

  const stats = useMemo(() => {
    const pageTotal = visibleOrders.reduce((s, o) => s + Number(o.totalAmount || 0), 0);
    const pendingDispatch = visibleOrders.filter(
      (o) => o.status === "APPROVED" || o.status === "DRAFT",
    ).length;
    const fulfilled = visibleOrders.filter((o) =>
      ["DISPATCHED", "COMPLETED", "DELIVERED"].includes(o.status),
    ).length;
    return { pageTotal, pendingDispatch, fulfilled };
  }, [visibleOrders]);

  function changeStatus(value: string) {
    setPage(1);
    setStatus(value as SalesOrderStatus | "ALL");
  }

  return (
    <PageShell
      icon={ShoppingCart}
      breadcrumb="Sales / Orders"
      title="Sales Orders"
      description="Review customer orders and track warehouse dispatch and delivery fulfillment."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void fetchOrders()} disabled={loading}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {canCreate && (
            <Button asChild size="sm">
              <Link href="/dashboard/sales/orders/new">
                <Plus className="mr-1.5 h-4 w-4" />
                New Sales Order
              </Link>
            </Button>
          )}
        </div>
      }
    >
      <MetricGrid>
        <MetricCard
          title="Total orders"
          value={pagination.total.toLocaleString()}
          detail={status === "ALL" ? "Across all statuses" : `Filtered by ${status.replace(/_/g, " ")}`}
          icon={ShoppingCart}
        />
        <MetricCard
          title="Visible order value"
          value={formatCurrency(stats.pageTotal)}
          detail={`${visibleOrders.length} order${visibleOrders.length === 1 ? "" : "s"} in view`}
          tone="info"
          icon={Package}
        />
        <MetricCard
          title="Open / awaiting dispatch"
          value={String(stats.pendingDispatch)}
          detail="Draft or approved orders"
          tone={stats.pendingDispatch > 0 ? "warn" : "default"}
          icon={Truck}
        />
        <MetricCard
          title="Dispatched &amp; delivered"
          value={String(stats.fulfilled)}
          detail="Fulfilled in current view"
          tone="good"
          icon={CheckCircle2}
        />
      </MetricGrid>

      <Card className="overflow-hidden border-border bg-card shadow-sm">
        <CardHeader className="border-b border-border pb-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative min-w-0 flex-1 md:max-w-md">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search order #, customer, or branch…"
                className="pl-9"
                aria-label="Search sales orders on this page"
              />
            </div>
            <Select value={status} onValueChange={changeStatus}>
              <SelectTrigger className="w-full md:w-52" aria-label="Filter sales orders by status">
                <SelectValue placeholder="Filter by status" />
              </SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Badge variant="outline" className="w-fit bg-muted text-muted-foreground border-border md:ml-auto tabular-nums">
              {pagination.total.toLocaleString()} order{pagination.total === 1 ? "" : "s"}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className={flushTableClass}>
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                <TableHead>Order</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Lines</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <TableRow key={`sk-${idx}`}>
                    <TableCell>
                      <Skeleton className="h-4 w-24" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-36" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-28" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-24" />
                    </TableCell>
                    <TableCell className="text-right">
                      <Skeleton className="ml-auto h-4 w-8" />
                    </TableCell>
                    <TableCell className="text-right">
                      <Skeleton className="ml-auto h-4 w-24" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-5 w-20 rounded-full" />
                    </TableCell>
                    <TableCell className="text-right">
                      <Skeleton className="ml-auto h-8 w-24" />
                    </TableCell>
                  </TableRow>
                ))
              ) : visibleOrders.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-14 text-center">
                    <ShoppingCart className="mx-auto mb-2 h-8 w-8 text-muted-foreground/40" />
                    <p className="font-medium text-foreground">
                      {orders.length ? "No orders on this page match your search" : "No sales orders found"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {orders.length
                        ? "Clear or broaden your search filter to see all loaded orders."
                        : "Create your first sales order to start customer fulfillment."}
                    </p>
                  </TableCell>
                </TableRow>
              ) : (
                visibleOrders.map((order) => {
                  const itemCount = order.items?.length ?? 0;
                  const statusClass = STATUS_CLASS[order.status] ?? STATUS_CLASS.DRAFT;
                  return (
                    <TableRow key={order.id} className="hover:bg-muted/30">
                      <TableCell>
                        <Link
                          href={`/dashboard/sales/orders/${order.id}`}
                          className="font-mono font-semibold text-primary hover:underline"
                        >
                          {order.soNumber}
                        </Link>
                      </TableCell>
                      <TableCell className="font-medium text-foreground">
                        {order.customer?.name ?? "—"}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {order.branch?.name ?? "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDate(order.createdAt)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{itemCount}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatCurrency(order.totalAmount)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={statusClass}>
                          {order.status.replace(/_/g, " ")}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1.5">
                          <Button asChild variant="ghost" size="sm" aria-label={`View ${order.soNumber}`}>
                            <Link href={`/dashboard/sales/orders/${order.id}`}>
                              <Eye className="h-4 w-4" />
                            </Link>
                          </Button>
                          {canDispatch &&
                            order.status !== "CANCELLED" &&
                            order.status !== "COMPLETED" &&
                            order.status !== "DELIVERED" && (
                              <Button asChild variant="outline" size="sm">
                                <Link href={`/dashboard/sales/orders/${order.id}/dispatch`}>
                                  <Truck className="mr-1.5 h-3.5 w-3.5" />
                                  Dispatch
                                </Link>
                              </Button>
                            )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>

          <div className="flex flex-col gap-3 border-t border-border px-4 py-3 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <span className="tabular-nums">
              Page {pagination.page} of {Math.max(pagination.pages, 1)}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1 || loading}
                onClick={() => setPage((current) => current - 1)}
              >
                <ArrowLeft className="mr-1.5 h-4 w-4" /> Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= pagination.pages || loading}
                onClick={() => setPage((current) => current + 1)}
              >
                Next <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </PageShell>
  );
}
