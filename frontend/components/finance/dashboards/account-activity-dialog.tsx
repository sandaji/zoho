"use client";

import { useEffect, useState } from "react";
import { format } from "date-fns";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  fetchAccountActivity,
  ksh,
  type AccountActivity,
  type DashboardQuery,
} from "@/app/dashboard/finance/lib/dashboards";

/** The journal lines behind one account's figure, for the period on the dashboard. */
export function AccountActivityDialog({
  accountId,
  query,
  onClose,
}: {
  accountId: string | null;
  query: DashboardQuery;
  onClose: () => void;
}) {
  const [data, setData] = useState<AccountActivity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const startMs = query.startDate.getTime();
  const endMs = query.endDate.getTime();
  const branchId = query.branchId;

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);
    fetchAccountActivity(
      { startDate: new Date(startMs), endDate: new Date(endMs), branchId },
      accountId,
    )
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.data) setData(res.data);
        else setError(res.error?.message ?? "Could not load the entries");
      })
      .catch(() => {
        if (!cancelled) setError("Could not load the entries");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, startMs, endMs, branchId]);

  return (
    <Dialog open={!!accountId} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-hidden sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {data ? `${data.account.code} · ${data.account.name}` : "Account entries"}
          </DialogTitle>
          <DialogDescription>
            {format(query.startDate, "d MMM yyyy")} to {format(query.endDate, "d MMM yyyy")}
            {data &&
              ` · ${data.totals.count} line${data.totals.count === 1 ? "" : "s"} · debits ${ksh(data.totals.debit)}, credits ${ksh(data.totals.credit)}`}
          </DialogDescription>
        </DialogHeader>

        {loading && <Skeleton className="h-48 w-full" />}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {data && data.lines.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">No entries in this period.</p>
        )}
        {data && data.lines.length > 0 && (
          <div className="max-h-[55vh] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Entry</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Debit</TableHead>
                  <TableHead className="text-right">Credit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.lines.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="whitespace-nowrap text-xs">{format(new Date(l.date), "d MMM yyyy")}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs font-mono">{l.entryNo}</TableCell>
                    <TableCell className="max-w-[280px] truncate text-xs" title={l.description}>
                      {l.description}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{l.debit ? ksh(l.debit) : ""}</TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{l.credit ? ksh(l.credit) : ""}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {data.truncated && (
              <p className="pt-2 text-center text-xs text-muted-foreground">
                Showing the latest {data.lines.length} of {data.totals.count} lines. Narrow the period to see the rest.
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
