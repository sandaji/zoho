"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Search,
  Smartphone,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PageShell } from "@/components/ui/page-shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useHasPermission } from "@/hooks/use-permissions";
import { mpesaService, MPESA_STATUS_COLORS, type MpesaRequest } from "@/lib/mpesa.service";

const err = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const when = (d?: string | null) => (d ? new Date(d).toLocaleString() : "—");
const kes = (n: number) => `KSh ${Math.round(n).toLocaleString()}`;

export default function MpesaPage() {
  const { hasPermission } = useHasPermission();
  const canInitiate = hasPermission("sales.mpesa.initiate");
  const [rows, setRows] = useState<MpesaRequest[]>([]);
  const [status, setStatus] = useState("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  // A failed load must not read as "No M-Pesa requests."
  const [loadError, setLoadError] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await mpesaService.list({
        status: status === "ALL" ? undefined : status,
        search: search.trim() || undefined,
      });
      setRows(data);
      setLoadError(null);
    } catch (e) {
      const message = err(e);
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [status, search]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    mpesaService
      .status()
      .then((s) => setConfigured(s.configured))
      .catch(() => setConfigured(null));
  }, []);

  return (
    <PageShell
      icon={Smartphone}
      breadcrumb="Sales"
      title="M-Pesa payments"
      description="Send STK prompts and use confirmed payment codes at the till."
      actions={
        canInitiate ? (
          <Button size="sm" disabled={configured === false} onClick={() => setAsking(true)}>
            <Smartphone className="mr-1.5 h-4 w-4" />
            Request payment
          </Button>
        ) : undefined
      }
    >
      {configured === false && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning-strong"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            M-Pesa is not set up on the server yet. An administrator needs to add the Daraja settings.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-40" aria-label="Filter by status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All statuses</SelectItem>
            {["PENDING", "SUCCESS", "FAILED", "CANCELLED", "TIMEOUT"].map((s) => (
              <SelectItem key={s} value={s}>
                {s.charAt(0) + s.slice(1).toLowerCase()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="relative w-full max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            className="pl-9"
            placeholder="Phone, M-Pesa code or reference…"
            aria-label="Search M-Pesa requests"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Button size="sm" variant="outline" onClick={load} disabled={loading}>
          <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      <Card className="overflow-hidden border-border bg-card shadow-sm">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                <TableHead>When</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead>M-Pesa code</TableHead>
                <TableHead>Used on sale</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
                  </TableCell>
                </TableRow>
              )}
              {!loading && loadError && rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center">
                    <div role="alert" className="flex flex-col items-center gap-3">
                      <p className="text-sm font-medium text-destructive-strong">
                        M-Pesa requests could not be loaded.
                      </p>
                      <p className="text-xs text-muted-foreground">{loadError}</p>
                      <Button type="button" size="sm" variant="outline" onClick={load}>
                        Try again
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              )}
              {!loading && !loadError && rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                    No M-Pesa requests.
                  </TableCell>
                </TableRow>
              )}
              {!loading &&
                rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap text-sm">{when(r.createdAt)}</TableCell>
                    <TableCell className="whitespace-nowrap">{r.phone}</TableCell>
                    <TableCell className="text-right tabular-nums">{kes(r.amount)}</TableCell>
                    <TableCell>{r.accountReference}</TableCell>
                    <TableCell className="font-mono text-sm">{r.receiptNumber ?? "—"}</TableCell>
                    <TableCell>{r.salesDocumentId ? "Yes" : "—"}</TableCell>
                    <TableCell>
                      <Badge
                        className={MPESA_STATUS_COLORS[r.status]}
                        title={r.resultDesc ?? undefined}
                      >
                        {r.status}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <RequestDialog open={asking} onClose={() => setAsking(false)} onDone={load} />
    </PageShell>
  );
}

function RequestDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [f, setF] = useState({ phone: "", amount: "", reference: "" });
  const [busy, setBusy] = useState(false);
  const [req, setReq] = useState<MpesaRequest | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  useEffect(() => {
    if (!open) {
      stop();
      setReq(null);
    }
  }, [open]);

  const follow = (id: string) => {
    stop();
    let ticks = 0;
    timer.current = setInterval(async () => {
      ticks += 1;
      try {
        const r = await mpesaService.get(id);
        setReq(r);
        if (r.status !== "PENDING") {
          stop();
          onDone();
        } else if (ticks === 20) {
          // 60s without a callback: ask Safaricom directly
          const q = await mpesaService.query(id);
          setReq(q);
          if (q.status !== "PENDING") {
            stop();
            onDone();
          }
        }
      } catch {
        /* keep trying */
      }
    }, 3000);
  };

  const send = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await mpesaService.request({
        phone: f.phone,
        amount: Number(f.amount),
        reference: f.reference || undefined,
      });
      setReq(r);
      follow(r.id);
      onDone();
    } catch (e) {
      toast.error(err(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Request M-Pesa payment</DialogTitle>
          <DialogDescription>
            The customer gets a prompt on their phone and enters their M-Pesa PIN.
          </DialogDescription>
        </DialogHeader>
        {!req ? (
          <div className="grid gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="mpesa-phone">Customer phone</Label>
              <Input
                id="mpesa-phone"
                placeholder="0712 345 678"
                value={f.phone}
                onChange={(e) => setF((x) => ({ ...x, phone: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mpesa-amount">Amount (KSh)</Label>
              <Input
                id="mpesa-amount"
                type="number"
                min={1}
                value={f.amount}
                onChange={(e) => setF((x) => ({ ...x, amount: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mpesa-ref">Reference (optional, up to 12 characters)</Label>
              <Input
                id="mpesa-ref"
                maxLength={12}
                placeholder="e.g. INV-1042"
                value={f.reference}
                onChange={(e) => setF((x) => ({ ...x, reference: e.target.value }))}
              />
            </div>
            <Button
              disabled={busy || !f.phone.trim() || !(Number(f.amount) >= 1)}
              onClick={send}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Send prompt
            </Button>
          </div>
        ) : (
          <div className="space-y-3 text-center">
            {req.status === "PENDING" && (
              <>
                <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
                <p className="text-sm">
                  Waiting for {req.phone} to approve {kes(req.amount)}…
                </p>
              </>
            )}
            {req.status === "SUCCESS" && (
              <>
                <CheckCircle2 className="mx-auto h-10 w-10 text-success-strong" />
                <p className="font-medium">Paid {kes(req.paidAmount ?? req.amount)}</p>
                <p className="text-sm text-muted-foreground">M-Pesa code</p>
                <p className="font-mono text-2xl font-semibold">
                  {req.receiptNumber ?? "arriving…"}
                </p>
                <p className="text-xs text-muted-foreground">
                  Use this code as the payment reference at the till.
                </p>
              </>
            )}
            {["FAILED", "CANCELLED", "TIMEOUT"].includes(req.status) && (
              <>
                <XCircle className="mx-auto h-10 w-10 text-destructive-strong" />
                <p className="font-medium">
                  {req.status === "CANCELLED"
                    ? "The customer cancelled"
                    : req.status === "TIMEOUT"
                      ? "No response from the customer"
                      : "Payment failed"}
                </p>
                {req.resultDesc && (
                  <p className="text-sm text-muted-foreground">{req.resultDesc}</p>
                )}
              </>
            )}
            {req.status !== "PENDING" && (
              <Button
                variant="outline"
                onClick={() => {
                  setReq(null);
                  setF({ phone: "", amount: "", reference: "" });
                }}
              >
                New request
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
