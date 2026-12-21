"use client";

import React, { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Truck,
  Package,
  AlertTriangle,
  Clock,
  CheckCircle,
  RefreshCw,
  AlertCircle,
  ArrowRight,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { fetchIBTMonitor, IBTMonitorData, IBTTransfer } from "@/lib/admin-global-api";
import { useAdminBranch } from "@/lib/AdminBranchContext";
import { formatDistanceToNow } from "date-fns";
import { cn } from "@/lib/utils";

// ============================================================================
// COMPONENT
// ============================================================================

export function IBTMonitorWidget() {
  const { token } = useAuth();
  const { permissions } = useAdminBranch();

  const [data, setData] = useState<IBTMonitorData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Check permissions
  if (!permissions.canViewIBT) {
    return (
      <Card className="rounded-xl border border-destructive-border bg-card shadow-sm">
        <CardContent className="py-12 text-center">
          <AlertCircle className="mx-auto mb-3 h-12 w-12 text-destructive" />
          <h3 className="text-base font-semibold text-foreground">Access Denied</h3>
          <p className="mt-1 text-sm text-muted-foreground">You don't have permission to view IBT data.</p>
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
      const ibtData = await fetchIBTMonitor(token);
      setData(ibtData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load IBT data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [token]);

  // Safe data access
  const safeData = data || {
    summary: { pending_approval: 0, approved: 0, in_transit: 0, partially_received: 0, discrepancy: 0 },
    transfers: [],
  };

  // Status helpers
  const getStatusBadge = (status: IBTTransfer["status"]) => {
    const variants = {
      DRAFT: { variant: "secondary" as const, icon: Clock, label: "Draft" },
      PENDING_APPROVAL: { variant: "secondary" as const, icon: Clock, label: "Pending Approval" },
      APPROVED: { variant: "outline" as const, icon: CheckCircle, label: "Approved" },
      DISPATCHED: { variant: "default" as const, icon: Truck, label: "In Transit" },
      PARTIALLY_RECEIVED: { variant: "outline" as const, icon: Package, label: "Partially Received" },
      RECEIVED: { variant: "default" as const, icon: CheckCircle, label: "Received" },
      CANCELLED: { variant: "destructive" as const, icon: AlertTriangle, label: "Cancelled" },
      DISCREPANCY: { variant: "destructive" as const, icon: AlertTriangle, label: "Discrepancy" },
      PICKING: { variant: "secondary" as const, icon: Package, label: "Picking" },
      VERIFIED: { variant: "outline" as const, icon: CheckCircle, label: "Verified" },
    };

    const config = variants[status] || variants.PENDING_APPROVAL;
    const Icon = config.icon;

    return (
      <Badge variant={config.variant} className="gap-1">
        <Icon className="h-3 w-3" />
        {config.label}
      </Badge>
    );
  };

  if (loading && !data) {
    return (
      <Card className="rounded-xl border border-border bg-card shadow-sm">
        <CardHeader>
          <CardTitle className="text-lg font-bold text-foreground">
            Inter-Branch Transfers
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-16 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
            <div className="h-48 animate-pulse rounded-lg bg-muted" />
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

  const totalActiveTransfers =
    safeData.summary.pending_approval +
    safeData.summary.approved +
    safeData.summary.in_transit +
    safeData.summary.partially_received;

  return (
    <Card className="rounded-xl border border-border bg-card shadow-sm">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="text-lg font-bold text-foreground">
            Inter-Branch Transfers
          </CardTitle>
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
      </CardHeader>

      <CardContent className="space-y-6">
        {/* Summary Cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-warning-border bg-warning-muted p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-warning/20">
                <Clock className="h-5 w-5 text-warning-strong" />
              </div>
              <div>
                <p className="text-2xl font-bold text-warning-strong">{safeData.summary.pending_approval}</p>
                <p className="text-xs text-warning-strong">Pending Approval</p>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-info-border bg-info-muted p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-info/20">
                <Truck className="h-5 w-5 text-info-strong" />
              </div>
              <div>
                <p className="text-2xl font-bold text-info-strong">{safeData.summary.in_transit}</p>
                <p className="text-xs text-info-strong">In Transit</p>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-secondary p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-secondary">
                <Package className="h-5 w-5 text-secondary-foreground" />
              </div>
              <div>
                <p className="text-2xl font-bold text-secondary-foreground">
                  {safeData.summary.partially_received}
                </p>
                <p className="text-xs text-secondary-foreground">Partially Received</p>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-destructive-border bg-destructive-muted p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-destructive/15">
                <AlertTriangle className="h-5 w-5 text-destructive-strong" />
              </div>
              <div>
                <p className="text-2xl font-bold text-destructive-strong">{safeData.summary.discrepancy}</p>
                <p className="text-xs text-destructive-strong">Discrepancies</p>
              </div>
            </div>
          </div>
        </div>

        {/* Active Transfers Table */}
        {totalActiveTransfers > 0 && (
          <div>
            <h4 className="text-sm font-semibold text-foreground mb-3">
              Active Transfers ({totalActiveTransfers})
            </h4>
            <div className="rounded-lg border border-border overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="border-border bg-muted">
                    <TableHead>Transfer</TableHead>
                    <TableHead>From → To</TableHead>
                    <TableHead>Items</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Created</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {safeData.transfers
                    .filter((t) =>
                      ["PENDING_APPROVAL", "APPROVED", "DISPATCHED", "PARTIALLY_RECEIVED", "DISCREPANCY"].includes(
                        t.status
                      )
                    )
                    .slice(0, 10)
                    .map((transfer) => (
                      <TableRow
                        key={transfer.id}
                        className="border-border/70"
                      >
                        <TableCell>
                          <div>
                            <p className="text-sm font-semibold text-foreground">
                              #{transfer.document_id}
                            </p>
                            <p className="text-xs text-muted-foreground">by {transfer.createdBy.name}</p>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <div className="text-xs">
                              <span className="font-medium text-foreground">
                                {transfer.sourceWarehouse.branch.code}
                              </span>
                              <span className="text-muted-foreground"> → </span>
                              <span className="font-medium text-foreground">
                                {transfer.destinationWarehouse.branch.code}
                              </span>
                            </div>
                            <ArrowRight className="h-3 w-3 text-muted-foreground" />
                          </div>
                          <div className="text-xs text-muted-foreground mt-1">
                            {transfer.sourceWarehouse.name} → {transfer.destinationWarehouse.name}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="text-sm text-foreground">
                            {transfer.items.length} item{transfer.items.length !== 1 ? "s" : ""}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {transfer.items
                              .slice(0, 2)
                              .map((item) => item.product.name)
                              .join(", ")}
                            {transfer.items.length > 2 && ` +${transfer.items.length - 2} more`}
                          </div>
                        </TableCell>
                        <TableCell>{getStatusBadge(transfer.status)}</TableCell>
                        <TableCell>
                          <div className="text-xs text-muted-foreground">
                            {formatDistanceToNow(new Date(transfer.createdAt), { addSuffix: true })}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        {totalActiveTransfers === 0 && (
          <div className="py-12 text-center">
            <Truck className="mx-auto mb-3 h-12 w-12 text-muted-foreground" />
            <h3 className="text-base font-semibold text-foreground">No Active Transfers</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              All inter-branch transfers are currently completed.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
