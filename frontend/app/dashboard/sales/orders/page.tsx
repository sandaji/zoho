"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Eye, Loader2, Plus, RefreshCw, Search, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
  "DRAFT" | "APPROVED" | "DISPATCHED" | "COMPLETED" | "CANCELLED" | "DELIVERED" | "DELIVERY_FAILED";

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
  APPROVED: "border border-success-border bg-success-muted text-success-strong",
  DISPATCHED: "border border-info-border bg-info-muted text-info-strong",
  COMPLETED: "border border-success-border bg-success-muted text-success-strong",
  DELIVERED: "border border-success-border bg-success-muted text-success-strong",
  DELIVERY_FAILED: "border border-destructive-border bg-destructive-muted text-destructive-strong",
  CANCELLED: "border border-border bg-muted text-muted-foreground",
};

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
    void fetchOrders();
  }, [fetchOrders]);

  const visibleOrders = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return orders;
    return orders.filter((order) =>
      [order.soNumber, order.customer?.name, order.branch?.name].some((value) =>
        value?.toLowerCase().includes(needle)
      )
    );
  }, [orders, search]);

  function changeStatus(value: string) {
    setPage(1);
    setStatus(value as SalesOrderStatus | "ALL");
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-muted-foreground">Sales management</p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Sales Orders
          </h1>
          <p className="mt-1 text-muted-foreground">
            Review customer orders and follow their warehouse dispatch progress.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void fetchOrders()} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {canCreate && (
            <Link href="/dashboard/sales/orders/new">
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                New Sales Order
              </Button>
            </Link>
          )}
        </div>
      </div>

      <section className="rounded-xl border border-border bg-card shadow-sm">
        <div className="flex flex-col gap-3 border-b border-border p-4 md:flex-row md:items-center">
          <div className="relative min-w-0 flex-1 md:max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search this page by order, customer, or branch"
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
          <span className="text-sm text-muted-foreground md:ml-auto">
            {pagination.total.toLocaleString()} order{pagination.total === 1 ? "" : "s"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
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
                <TableRow>
                  <TableCell colSpan={8} className="h-36 text-center">
                    <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
                    <span className="sr-only">Loading sales orders</span>
                  </TableCell>
                </TableRow>
              ) : visibleOrders.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-36 text-center text-muted-foreground">
                    {orders.length
                      ? "No orders on this page match your search."
                      : "No sales orders found."}
                  </TableCell>
                </TableRow>
              ) : (
                visibleOrders.map((order) => {
                  const itemCount = order.items?.length ?? 0;
                  const statusClass = STATUS_CLASS[order.status] ?? STATUS_CLASS.DRAFT;
                  return (
                    <TableRow key={order.id}>
                      <TableCell>
                        <Link
                          href={`/dashboard/sales/orders/${order.id}`}
                          className="font-semibold text-primary hover:underline"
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
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {formatDate(order.createdAt)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{itemCount}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatCurrency(order.totalAmount)}
                      </TableCell>
                      <TableCell>
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass}`}
                        >
                          {order.status.replace(/_/g, " ")}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Link href={`/dashboard/sales/orders/${order.id}`}>
                            <Button variant="ghost" size="sm" aria-label={`View ${order.soNumber}`}>
                              <Eye className="h-4 w-4" />
                            </Button>
                          </Link>
                          {canDispatch &&
                            order.status !== "CANCELLED" &&
                            order.status !== "COMPLETED" &&
                            order.status !== "DELIVERED" && (
                              <Link href={`/dashboard/sales/orders/${order.id}/dispatch`}>
                                <Button variant="outline" size="sm">
                                  <Truck className="mr-1.5 h-4 w-4" />
                                  Dispatch
                                </Button>
                              </Link>
                            )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        <div className="flex flex-col gap-3 border-t border-border px-4 py-3 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>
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
      </section>
    </div>
  );
}
