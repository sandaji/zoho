"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Loader2,
  RefreshCw,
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
import {
  WF_STATUS_COLORS,
  workflowService,
  type WfInboxItem,
  type WfInstance,
} from "@/lib/workflow.service";

const kes = (n?: number | null) =>
  n != null ? `KSh ${Math.round(n).toLocaleString("en-KE")}` : "—";
const fmtDate = (d: string) =>
  new Date(d).toLocaleDateString("en-KE", { year: "numeric", month: "short", day: "numeric" });

export default function ExecutiveApprovalsPage() {
  const [inbox, setInbox] = useState<WfInboxItem[]>([]);
  const [pendingAll, setPendingAll] = useState<WfInstance[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [inb, all] = await Promise.allSettled([
        workflowService.inbox(),
        workflowService.all({ status: "PENDING" }),
      ]);
      if (inb.status === "fulfilled") setInbox(inb.value);
      if (all.status === "fulfilled") setPendingAll(all.value.data ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load approvals");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && inbox.length === 0 && pendingAll.length === 0) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  const assignedAmount = inbox.reduce((s, item) => s + Number(item.instance.amount ?? 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Executive Approvals Center</h2>
          <p className="text-sm text-muted-foreground">
            Review decisions assigned to you and monitor organization-wide pending workflow requests.
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" asChild>
            <Link href="/dashboard/approvals">
              Open Full Approvals Inbox <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button size="sm" variant="outline" onClick={load} disabled={loading}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      <div className="rounded-lg border border-info-border bg-info-muted/60 px-4 py-2.5 text-xs text-info-strong">
        <strong>Separation of duties:</strong> Executive approval authorizes a request in the audit trail—the responsible department still executes the downstream operational action.
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <KpiCard
          label="Assigned to me"
          value={String(inbox.length)}
          sub={assignedAmount > 0 ? kes(assignedAmount) : "No monetary items"}
          icon={<ClipboardCheck className="h-4 w-4" />}
          tone={inbox.length > 0 ? "warn" : "good"}
          href="/dashboard/approvals"
        />
        <KpiCard
          label="Pending org-wide"
          value={String(pendingAll.length)}
          icon={<Clock className="h-4 w-4" />}
          tone="info"
        />
        <KpiCard
          label="Decision status"
          value={inbox.length === 0 ? "Clear" : "Action needed"}
          sub={inbox.length === 0 ? "Nothing waiting on you" : `${inbox.length} waiting for review`}
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone={inbox.length === 0 ? "good" : "warn"}
        />
      </div>

      <SectionCard
        title="Assigned to you"
        description="Requests requiring your executive decision"
        badge={inbox.length}
        actionHref="/dashboard/approvals"
        actionLabel="Act in Inbox"
        contentClassName="p-0"
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Reference</TableHead>
              <TableHead>Request</TableHead>
              <TableHead>Stage</TableHead>
              <TableHead>Requested By</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {inbox.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                  No approvals currently assigned to you.
                </TableCell>
              </TableRow>
            ) : (
              inbox.map(({ step, instance }) => (
                <TableRow key={step.id}>
                  <TableCell className="font-mono text-xs">{instance.instanceNumber}</TableCell>
                  <TableCell>
                    <div className="font-medium">{instance.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {instance.entityType.replaceAll("_", " ")} · {fmtDate(instance.createdAt)}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm">{step.name}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {instance.requestedBy?.name || instance.requestedBy?.email || "—"}
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">
                    {kes(instance.amount)}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={WF_STATUS_COLORS[step.status] ?? ""}>
                      {step.status}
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
