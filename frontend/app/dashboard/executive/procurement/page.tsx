"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowRight,
  ClipboardList,
  RefreshCw,
  ShoppingBag,
  Truck,
  Wallet,
} from "lucide-react";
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
import { useAuth } from "@/lib/auth-context";
import { purchasingService } from "@/lib/purchasing.service";
import { ErrorPanel, LoadingPanel, StaleNotice } from "@/components/executive/load-state";
import { plural } from "@/lib/plural";

const kes = (n: number) => `KSh ${Math.round(n || 0).toLocaleString("en-KE")}`;
const fmtDate = (d: string) =>
  new Date(d).toLocaleDateString("en-KE", { year: "numeric", month: "short", day: "numeric" });

const PO_BADGE: Record<string, string> = {
  DRAFT: "bg-muted text-muted-foreground border-border",
  SUBMITTED: "bg-warning-muted text-warning-strong border-warning-border",
  ACKNOWLEDGED: "bg-info-muted text-info-strong border-info-border",
  APPROVED: "bg-success-muted text-success-strong border-success-border",
  PARTIALLY_RECEIVED: "bg-info-muted text-info-strong border-info-border",
  RECEIVED: "bg-success-muted text-success-strong border-success-border",
  CLOSED: "bg-muted text-muted-foreground border-border",
  CANCELLED: "bg-destructive-muted text-destructive-strong border-destructive-border",
};

interface OrderRow {
  id: string;
  poNumber: string;
  vendor: { id: string; name: string };
  destinationWarehouse?: { id: string; name: string } | null;
  total: number;
  status: string;
  createdAt: string;
}

export default function ExecutiveProcurementPage() {
  const { token } = useAuth();
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [vendorCount, setVendorCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [ordRes, venRes] = await Promise.allSettled([
        purchasingService.getOrders(token),
        purchasingService.getVendors(token),
      ]);
      if (ordRes.status === "fulfilled") {
        setOrders(ordRes.value.orders ?? []);
        setOrdersLoaded(true);
        setError(null);
      } else {
        const message =
          ordRes.reason instanceof Error ? ordRes.reason.message : "Could not load purchase orders";
        setError(message);
        toast.error(message);
      }
      // The supplier count is shown as "—" when it cannot be loaded, not as 0
      if (venRes.status === "fulfilled") setVendorCount((venRes.value.vendors ?? []).length);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(id);
  }, [load]);

  if (loading && !ordersLoaded) return <LoadingPanel label="Loading procurement overview" />;
  if (!ordersLoaded) {
    return (
      <ErrorPanel
        title="Purchase orders are unavailable"
        message={error}
        onRetry={load}
        loading={loading}
      />
    );
  }

  const openOrders = orders.filter(
    (o) => !["CLOSED", "CANCELLED", "RECEIVED"].includes(o.status),
  );
  const pendingApproval = orders.filter((o) => o.status === "SUBMITTED");
  const openCommitment = openOrders.reduce((s, o) => s + Number(o.total || 0), 0);
  const highValueOrders = orders.filter((o) => Number(o.total || 0) >= 1_000_000);
  // Newest first, whatever order the API returns them in
  const recentOrders = [...orders].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Executive Suite / Procurement
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Procurement Oversight
          </h1>
          <p className="text-sm text-muted-foreground">
            Track open purchase commitments, submitted approvals, suppliers, and high-value orders.
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" asChild>
            <Link href="/dashboard/purchasing/orders">
              Purchase Orders <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button size="sm" variant="outline" onClick={load} disabled={loading}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {error && <StaleNotice />}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Open commitments"
          value={kes(openCommitment)}
          sub={`${plural(openOrders.length, "active PO")}`}
          icon={<Wallet className="h-4 w-4" />}
          tone="info"
        />
        <KpiCard
          label="Awaiting approval"
          value={String(pendingApproval.length)}
          sub={kes(pendingApproval.reduce((s, o) => s + Number(o.total || 0), 0))}
          icon={<ClipboardList className="h-4 w-4" />}
          tone={pendingApproval.length > 0 ? "warn" : "good"}
          href="/dashboard/purchasing/approvals"
        />
        <KpiCard
          label="High-value POs (≥ 1M)"
          value={String(highValueOrders.length)}
          sub="CEO threshold monitor"
          icon={<ShoppingBag className="h-4 w-4" />}
          tone={highValueOrders.length > 0 ? "warn" : "default"}
        />
        <KpiCard
          label="Registered suppliers"
          value={vendorCount === null ? "—" : String(vendorCount)}
          icon={<Truck className="h-4 w-4" />}
          tone="default"
          href="/dashboard/purchasing/vendors"
        />
      </div>

      <SectionCard
        title="Recent purchase orders"
        description="Read-only executive register across all branches"
        badge={orders.length}
        actionHref="/dashboard/purchasing/orders"
        actionLabel="Manage POs"
        contentClassName="p-0"
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>PO Number</TableHead>
              <TableHead>Supplier</TableHead>
              <TableHead>Destination</TableHead>
              <TableHead>Date</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                  No purchase orders found.
                </TableCell>
              </TableRow>
            ) : (
              recentOrders.slice(0, 15).map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="font-mono text-xs font-medium">{o.poNumber}</TableCell>
                  <TableCell className="font-medium">{o.vendor?.name ?? "—"}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {o.destinationWarehouse?.name ?? "—"}
                  </TableCell>
                  <TableCell className="text-sm">{fmtDate(o.createdAt)}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">
                    {kes(o.total)}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={PO_BADGE[o.status] ?? ""}>
                      {o.status.replaceAll("_", " ")}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </SectionCard>
    </div>
  );
}
