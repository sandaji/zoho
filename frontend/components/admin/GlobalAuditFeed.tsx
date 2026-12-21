"use client";

import React, { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Shield,
  User,
  Package,
  DollarSign,
  Settings,
  RefreshCw,
  AlertCircle,
  Eye,
  Plus,
  Trash2,
  Edit,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { fetchAuditLogs, AuditLogsResponse } from "@/lib/admin-global-api";
import { useAdminBranch } from "@/lib/AdminBranchContext";
import { formatDistanceToNow } from "date-fns";
import { cn } from "@/lib/utils";

// ============================================================================
// COMPONENT
// ============================================================================

export function GlobalAuditFeed() {
  const { token } = useAuth();
  const { permissions } = useAdminBranch();

  const [data, setData] = useState<AuditLogsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Check permissions
  if (!permissions.canViewAuditFeed) {
    return (
      <Card className="rounded-xl border border-destructive-border bg-card shadow-sm">
        <CardContent className="py-12 text-center">
          <AlertCircle className="mx-auto mb-3 h-12 w-12 text-destructive" />
          <h3 className="text-base font-semibold text-foreground">Access Denied</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            You don't have permission to view audit logs.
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
      // Fetch high-value actions: voids, large purchases, price changes, etc.
      const auditData = await fetchAuditLogs(token, {
        limit: 20,
        highValue: true,
      });
      setData(auditData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load audit data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [token]);

  // Safe data access
  const safeData = data || { logs: [], total: 0, page: 1, limit: 20 };

  // Action type helpers
  const getActionIcon = (action: string) => {
    const icons = {
      CREATE: Plus,
      UPDATE: Edit,
      DELETE: Trash2,
      VOID: Trash2,
      APPROVE: Shield,
      REJECT: AlertCircle,
    };
    return icons[action as keyof typeof icons] || Settings;
  };

  const getActionColor = (action: string) => {
    const colors = {
      CREATE: "text-primary bg-primary/10",
      UPDATE: "text-info-strong bg-info-muted",
      DELETE: "text-destructive-strong bg-destructive-muted",
      VOID: "text-destructive-strong bg-destructive-muted",
      APPROVE: "text-success-strong bg-success-muted",
      REJECT: "text-warning-strong bg-warning-muted",
    };
    return colors[action as keyof typeof colors] || "text-muted-foreground bg-muted";
  };

  const getEntityIcon = (entityType: string) => {
    const icons = {
      User: User,
      Product: Package,
      Sale: DollarSign,
      Purchase: DollarSign,
      Inventory: Package,
      Branch: Shield,
      Role: Shield,
      Permission: Shield,
    };
    return icons[entityType as keyof typeof icons] || Settings;
  };

  // Filter for high-value actions
  const highValueActions = ["VOID", "DELETE", "APPROVE", "REJECT"];
  const filteredLogs = safeData.logs.filter(
    (log) =>
      highValueActions.includes(log.action) ||
      (log.entityType === "Sale" && log.action === "CREATE" && log.changes?.total > 1000) ||
      (log.entityType === "Product" && log.action === "UPDATE" && log.changes?.unit_price)
  );

  if (loading && !data) {
    return (
      <Card className="rounded-xl border border-border bg-card shadow-sm">
        <CardHeader>
          <CardTitle className="text-lg font-bold text-foreground">Global Audit Feed</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-16 animate-pulse rounded-lg bg-muted" />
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
          <CardTitle className="text-lg font-bold text-foreground">Global Audit Feed</CardTitle>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-xs">
              {filteredLogs.length} high-value actions
            </Badge>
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

      <CardContent>
        <ScrollArea className="h-96">
          {filteredLogs.length === 0 ? (
            <div className="py-12 text-center">
              <Shield className="mx-auto mb-3 h-12 w-12 text-muted-foreground" />
              <h3 className="text-base font-semibold text-foreground">No High-Value Actions</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                No significant audit events in the recent period.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredLogs.map((log) => {
                const ActionIcon = getActionIcon(log.action);
                const EntityIcon = getEntityIcon(log.entityType);

                return (
                  <div
                    key={log.id}
                    className="flex items-start gap-3 rounded-lg border border-border bg-muted/50 p-3 transition-colors hover:bg-accent/70"
                  >
                    {/* Action Badge */}
                    <div
                      className={cn(
                        "flex h-8 w-8 items-center justify-center rounded-full",
                        getActionColor(log.action)
                      )}
                    >
                      <ActionIcon className="h-4 w-4" />
                    </div>

                    {/* Content */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <EntityIcon className="h-4 w-4 text-primary" />
                        <span className="text-sm font-semibold text-foreground">
                          {log.entityType} {log.action.toLowerCase()}
                        </span>
                        <Badge variant="outline" className="text-xs">
                          #{log.entityId.slice(-8)}
                        </Badge>
                      </div>

                      <p className="text-sm text-foreground mb-2">
                        {log.user ? (
                          <>
                            by <span className="font-medium">{log.user.name}</span>
                            {log.user.email !== log.user.name && (
                              <span className="text-muted-foreground"> ({log.user.email})</span>
                            )}
                          </>
                        ) : (
                          "by system"
                        )}
                      </p>

                      {/* Changes summary for high-value updates */}
                      {log.changes && Object.keys(log.changes).length > 0 && (
                        <div className="text-xs text-muted-foreground bg-card rounded px-2 py-1 border border-border">
                          {Object.entries(log.changes)
                            .slice(0, 3)
                            .map(([key, value]) => (
                              <span key={key} className="mr-2">
                                {key}:{" "}
                                {typeof value === "object" ? JSON.stringify(value) : String(value)}
                              </span>
                            ))}
                          {Object.keys(log.changes).length > 3 && (
                            <span className="text-muted-foreground">
                              +{Object.keys(log.changes).length - 3} more
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Timestamp */}
                    <div className="text-xs text-muted-foreground whitespace-nowrap">
                      {formatDistanceToNow(new Date(log.timestamp), { addSuffix: true })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </ScrollArea>
      </CardContent>
    </Card>
  );
}
