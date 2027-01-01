"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { useHasPermission } from "@/hooks/use-permissions";
import { getApiUrl } from "@/lib/api-config";
import { getAuthHeadersWithToken } from "@/lib/api-utils";
import { Plus, Search, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTable, createColumnHelper, type SortingState } from "@tanstack/react-table";
import { DataTableColumnHeader } from "@/components/ui/data-table-column-header";
import { tableFeaturesConfig, type AppTableFeatures } from "@/lib/table/table-features";
import { cn } from "@/lib/utils";
import { authFetch } from "@/lib/api-client";
import { PageShell } from "@/components/ui/page-shell";
import { plural } from "@/lib/plural";

type StatusFilter = "all" | "overdue" | "unpaid";

const isOverdue = (ar: { status: string; due_date: string }) =>
  ar.status !== "paid" && new Date() > new Date(ar.due_date);

const ksh = (n: number) => `KSh ${(n || 0).toLocaleString("en-KE")}`;

export default function ReceivablesPage() {
  const { token } = useAuth();
  const { toast } = useToast();
  const { hasAnyPermission } = useHasPermission();
  const [receivables, setReceivables] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed load must not read as "no open receivables, all up to date"
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [highlightInvoiceId, setHighlightInvoiceId] = useState<string | null>(null);
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});
  const searchParams = useSearchParams();
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  // Payment Modal State
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [selectedAR, setSelectedAR] = useState<any>(null);
  const [paymentData, setPaymentData] = useState({
    amount: 0,
    paymentMethod: "bank_transfer",
    referenceNo: "",
    notes: "",
  });

  // Header "Record Payment": pick which open invoice the payment is for,
  // then continue in the same payment dialog the row button uses.
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");

  const fetchReceivables = useCallback(async () => {
    if (!token) return;
    try {
      setLoading(true);
      const headers = getAuthHeadersWithToken(token);
      const res = await authFetch(getApiUrl("/v1/finance/ar/list"), { headers });
      const data = await res.json();
      if (data.status !== "success") {
        const message = data.message || "Failed to load receivables";
        setLoadError(message);
        toast(message, "error");
        return;
      }

      setReceivables(data.data);
      setLoadError(null);

      // Deep links from a sale or payment: scroll to and highlight the invoice
      const invoiceNo = searchParams?.get("invoiceNo");
      const paymentId = searchParams?.get("paymentId");
      let matchedReceivableId: string | null = null;

      if (paymentId) {
        try {
          const paymentLookup = await authFetch(
            getApiUrl(`/v1/finance/ar/payment/${paymentId}`),
            { headers },
          );
          const paymentLookupData = await paymentLookup.json();
          if (paymentLookupData.status === "success") {
            matchedReceivableId = paymentLookupData.data.receivableId;
          }
        } catch (fetchError) {
          console.warn("Unable to resolve paymentId for highlighting:", fetchError);
        }
      }

      if (!matchedReceivableId && invoiceNo) {
        const matched = data.data.find((ar: any) => ar.invoice_no === invoiceNo);
        if (matched) matchedReceivableId = matched.id;
      }

      if (matchedReceivableId) {
        setHighlightInvoiceId(matchedReceivableId);
        setTimeout(() => {
          const el = rowRefs.current[matchedReceivableId!];
          if (el && typeof el.scrollIntoView === "function") {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        }, 200);
      }
    } catch (error) {
      console.error("Error fetching receivables:", error);
      setLoadError("Could not reach the server. Check your connection and try again.");
      toast("Failed to load receivables", "error");
    } finally {
      setLoading(false);
    }
    // toast is left out on purpose: if its identity changed on each render the
    // page would reload in a loop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, searchParams]);

  useEffect(() => {
    fetchReceivables();
  }, [fetchReceivables]);

  const getStatusBadge = (status: string, dueDate: string) => {
    switch (status) {
      case "paid":
        return (
          <Badge className="border-success-border bg-success-muted text-success-strong">Paid</Badge>
        );
      case "partial":
        return <Badge className="border-info-border bg-info-muted text-info">Partial</Badge>;
      case "outstanding":
        return isOverdue({ status, due_date: dueDate }) ? (
          <Badge className="border-destructive-border bg-destructive-muted text-destructive-strong">
            Overdue
          </Badge>
        ) : (
          <Badge className="border-warning-border bg-warning-muted text-warning-strong">
            Outstanding
          </Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const handleOpenPayment = (ar: any) => {
    setSelectedAR(ar);
    setPaymentData({
      amount: ar.balance,
      paymentMethod: "bank_transfer",
      referenceNo: "",
      notes: "",
    });
    setIsPaymentModalOpen(true);
  };

  // Amount must be positive and no more than what is still owed
  const amountInvalid =
    !(paymentData.amount > 0) || paymentData.amount > (selectedAR?.balance ?? 0);

  const handleRecordPayment = async () => {
    // The guard stops a double click from recording the payment twice
    if (!selectedAR || !token || submitting || amountInvalid) return;
    setSubmitting(true);
    try {
      const res = await authFetch(getApiUrl("/v1/finance/ar/payment"), {
        method: "POST",
        headers: getAuthHeadersWithToken(token),
        body: JSON.stringify({
          receivableId: selectedAR.id,
          ...paymentData,
        }),
      });
      const data = await res.json();
      if (data.status === "success") {
        toast("Payment recorded successfully", "success");
        setIsPaymentModalOpen(false);
        fetchReceivables();
      } else {
        toast(data.message || "Failed to record payment", "error");
      }
    } catch {
      toast("Network error — please try again", "error");
    } finally {
      setSubmitting(false);
    }
  };

  // With no data and an error, the figures below show "—" instead of zeros
  const unavailable = Boolean(loadError) && receivables.length === 0;

  const matches = (ar: any, query: string) => {
    const q = query.toLowerCase();
    return (
      ar.invoice_no?.toLowerCase().includes(q) || ar.customer_name?.toLowerCase().includes(q)
    );
  };

  const openReceivables = receivables.filter(
    (ar) => ar.status !== "paid" && ar.balance > 0 && matches(ar, pickerQuery),
  );

  const filteredReceivables = receivables.filter((ar) => {
    if (!matches(ar, searchQuery)) return false;
    if (statusFilter === "overdue") return isOverdue(ar);
    if (statusFilter === "unpaid") return ar.status !== "paid";
    return true;
  });

  const unpaid = receivables.filter((ar) => ar.status !== "paid");
  const totalReceivable = unpaid.reduce((sum, ar) => sum + (ar.balance || 0), 0);
  const overdue = receivables.filter(isOverdue);
  const overdueAmount = overdue.reduce((sum, ar) => sum + (ar.balance || 0), 0);
  const paidShare =
    receivables.length > 0
      ? Math.round(
          (receivables.filter((ar) => ar.status === "paid").length / receivables.length) * 100,
        )
      : null;

  const canViewAging = hasAnyPermission(["finance.report.aging"]);

  const [sorting, setSorting] = useState<SortingState>([]);
  const columnHelper = useMemo(() => createColumnHelper<AppTableFeatures, any>(), []);

  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor((row) => row.customer_name, {
          id: "customer",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Customer" />,
          cell: (ctx) => (
            <div className="flex flex-col">
              <span className="text-sm font-semibold text-foreground">{ctx.getValue()}</span>
              <span className="text-xs text-muted-foreground">
                {ctx.row.original.customer_email || "No email"}
              </span>
            </div>
          ),
          sortFn: "text",
        }),
        columnHelper.accessor((row) => row.invoice_no, {
          id: "invoiceNo",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Invoice No" />,
          cell: (ctx) => (
            <span className="rounded-md bg-muted px-2 py-1 font-mono text-xs font-medium text-muted-foreground">
              {ctx.getValue()}
            </span>
          ),
          sortFn: "text",
        }),
        columnHelper.accessor((row) => new Date(row.invoice_date).getTime(), {
          id: "invoiceDate",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Invoice Date" />,
          cell: (ctx) => (
            <span className="text-xs text-muted-foreground">
              {format(new Date(ctx.row.original.invoice_date), "dd MMM yyyy")}
            </span>
          ),
          sortFn: "alphanumeric",
        }),
        columnHelper.accessor((row) => new Date(row.due_date).getTime(), {
          id: "dueDate",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Due Date" />,
          cell: (ctx) => {
            const ar = ctx.row.original;
            return (
              <span
                className={cn(
                  "text-xs",
                  isOverdue(ar) ? "font-medium text-destructive-strong" : "text-muted-foreground",
                )}
              >
                {format(new Date(ar.due_date), "dd MMM yyyy")}
              </span>
            );
          },
          sortFn: "alphanumeric",
        }),
        columnHelper.accessor((row) => row.total_amount, {
          id: "amount",
          header: ({ column }) => (
            <DataTableColumnHeader column={column} title="Amount" className="w-full justify-end" />
          ),
          cell: (ctx) => (
            <div className="text-right text-sm tabular-nums text-foreground">
              {ksh(ctx.getValue())}
            </div>
          ),
          sortFn: "alphanumeric",
        }),
        columnHelper.accessor((row) => row.balance, {
          id: "balance",
          header: ({ column }) => (
            <DataTableColumnHeader column={column} title="Balance" className="w-full justify-end" />
          ),
          cell: (ctx) => (
            <div className="text-right text-sm font-semibold tabular-nums text-foreground">
              {ksh(ctx.getValue())}
            </div>
          ),
          sortFn: "alphanumeric",
        }),
        columnHelper.accessor((row) => row.status, {
          id: "status",
          header: ({ column }) => (
            <DataTableColumnHeader
              column={column}
              title="Status"
              className="w-full justify-center"
            />
          ),
          cell: (ctx) => (
            <div className="text-center">
              {getStatusBadge(ctx.getValue(), ctx.row.original.due_date)}
            </div>
          ),
          sortFn: "text",
        }),
        columnHelper.display({
          id: "action",
          header: () => <div className="pr-6 text-right">Action</div>,
          enableSorting: false,
          cell: (ctx) => {
            const ar = ctx.row.original;
            return (
              <div className="pr-6 text-right">
                {ar.status !== "paid" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Record payment for invoice ${ar.invoice_no}`}
                    onClick={() => handleOpenPayment(ar)}
                  >
                    Receive
                  </Button>
                ) : (
                  <span className="text-sm text-muted-foreground">—</span>
                )}
              </div>
            );
          },
        }),
      ]),
    [columnHelper],
  );

  // getRowId keeps TanStack's row.id equal to the AR's own id, so the
  // scroll-to-highlighted-row ref logic (rowRefs) and highlight matching
  // below keep working exactly as before, independent of sort order.
  const table = useTable({
    features: tableFeaturesConfig,
    data: filteredReceivables,
    columns,
    getRowId: (row: any) => row.id,
    onSortingChange: setSorting,
    state: { sorting },
  });

  // No pagination is wanted here, so rows are read via getPrePaginatedRowModel()
  // rather than getRowModel() — see the note in lib/table/table-features.ts.
  const rows = table.getPrePaginatedRowModel().rows;

  return (
    <PageShell
      icon={TrendingUp}
      breadcrumb="Finance / Accounts Receivable"
      title="Accounts Receivable"
      description="Track and manage customer invoices and expected payments."
      actions={
        <div className="flex items-center gap-2">
          {canViewAging && (
            <Button variant="outline" asChild>
              <Link href="/dashboard/finance/aging">Aging Report</Link>
            </Button>
          )}
          <Button
            type="button"
            onClick={() => {
              setPickerQuery("");
              setIsPickerOpen(true);
            }}
          >
            <Plus className="mr-2 h-4 w-4" />
            Record Payment
          </Button>
        </div>
      }
    >
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="border-border bg-card shadow-xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Total Outstanding
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tabular-nums text-foreground">
              {loading ? (
                <Skeleton className="h-7 w-28" />
              ) : unavailable ? (
                "—"
              ) : (
                ksh(totalReceivable)
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {unavailable ? "Could not load invoices" : plural(unpaid.length, "open invoice")}
            </p>
          </CardContent>
        </Card>

        <Card className="border-destructive-border bg-destructive-muted/40 shadow-xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-destructive-strong">Overdue</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tabular-nums text-destructive-strong">
              {loading ? <Skeleton className="h-7 w-12" /> : unavailable ? "—" : overdue.length}
            </div>
            <p className="mt-1 text-xs text-destructive-strong">
              {loading || unavailable ? "—" : `${ksh(overdueAmount)} to chase`}
            </p>
          </CardContent>
        </Card>

        <Card className="border-border bg-card shadow-xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Invoices Paid
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tabular-nums text-foreground">
              {loading ? (
                <Skeleton className="h-7 w-16" />
              ) : unavailable || paidShare === null ? (
                "—"
              ) : (
                `${paidShare}%`
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Share of invoices, not of value</p>
          </CardContent>
        </Card>
      </div>

      {/* Invoices Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="flex flex-col items-start justify-between gap-4 border-b border-border p-4 sm:flex-row sm:items-center">
          <div className="relative w-full md:w-96">
            <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search invoices or customers..."
              aria-label="Search invoices or customers"
              className="h-10 pl-11"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div
            className="flex w-full flex-wrap items-center gap-2 sm:w-auto"
            role="group"
            aria-label="Filter invoices by status"
          >
            {(["all", "overdue", "unpaid"] as const).map((s) => (
              <Button
                key={s}
                type="button"
                variant="secondary"
                size="sm"
                aria-pressed={statusFilter === s}
                className={cn(
                  statusFilter === s
                    ? "bg-primary text-primary-foreground hover:bg-primary/90"
                    : "bg-muted text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                )}
                onClick={() => setStatusFilter(s)}
              >
                {s.charAt(0).toUpperCase() + s.slice(1)}
              </Button>
            ))}
          </div>
        </div>

        <Table>
          <TableHeader className="bg-muted/50">
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="border-none hover:bg-transparent">
                {headerGroup.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    className={cn(
                      "text-xs font-medium text-muted-foreground",
                      header.column.id === "customer" && "pl-6",
                      ["amount", "balance"].includes(header.column.id) && "text-right",
                      header.column.id === "status" && "text-center",
                      header.column.id === "action" && "pr-6 text-right",
                    )}
                  >
                    {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i} className="border-border">
                  <TableCell className="pl-6">
                    <Skeleton className="h-4 w-32" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-20" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-24" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-24" />
                  </TableCell>
                  <TableCell className="text-right">
                    <Skeleton className="ml-auto h-4 w-20" />
                  </TableCell>
                  <TableCell className="text-right">
                    <Skeleton className="ml-auto h-4 w-20" />
                  </TableCell>
                  <TableCell className="text-center">
                    <Skeleton className="mx-auto h-5 w-16 rounded-full" />
                  </TableCell>
                  <TableCell className="pr-6 text-right">
                    <Skeleton className="ml-auto h-8 w-16" />
                  </TableCell>
                </TableRow>
              ))
            ) : unavailable ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-48 border-none py-10 text-center">
                  <div role="alert" className="flex flex-col items-center justify-center gap-3">
                    <p className="text-sm font-medium text-destructive-strong">
                      Customer invoices could not be loaded.
                    </p>
                    <p className="text-xs text-muted-foreground">{loadError}</p>
                    <Button type="button" size="sm" variant="outline" onClick={fetchReceivables}>
                      Try again
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-48 border-none py-10 text-center">
                  <div className="flex flex-col items-center justify-center space-y-2">
                    <p className="text-sm font-medium text-foreground">No invoices found.</p>
                    <p className="text-xs text-muted-foreground">
                      {receivables.length === 0
                        ? "There are no customer invoices to display."
                        : "Nothing matches the current search or filter."}
                    </p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow
                  key={row.id}
                  ref={(el) => {
                    rowRefs.current[row.id] = el;
                  }}
                  className={cn(
                    "border-border transition-colors hover:bg-muted/30",
                    highlightInvoiceId === row.id && "bg-warning-muted ring-2 ring-warning-border",
                  )}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell
                      key={cell.id}
                      className={cn(
                        "py-4",
                        cell.column.id === "customer" && "pl-6",
                        cell.column.id === "action" && "pr-6",
                      )}
                    >
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Invoice picker for the header button */}
      <Dialog open={isPickerOpen} onOpenChange={setIsPickerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Customer Payment</DialogTitle>
            <DialogDescription>Choose the invoice the customer is paying.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                placeholder="Search invoice or customer..."
                aria-label="Search invoice or customer"
                className="pl-9"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
              />
            </div>
            <div className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border">
              {openReceivables.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                  No open invoices match.
                </p>
              ) : (
                openReceivables.map((ar) => (
                  <button
                    key={ar.id}
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => {
                      setIsPickerOpen(false);
                      handleOpenPayment(ar);
                    }}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {ar.customer_name}
                      </p>
                      <p className="font-mono text-xs text-muted-foreground">{ar.invoice_no}</p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                      {ksh(ar.balance)}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Payment Modal */}
      <Dialog open={isPaymentModalOpen} onOpenChange={setIsPaymentModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Customer Payment</DialogTitle>
            <DialogDescription>
              {selectedAR &&
                `Recording payment for invoice ${selectedAR.invoice_no} (${selectedAR.customer_name})`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="ar-payment-amount">Payment Amount (KSh)</Label>
              <Input
                id="ar-payment-amount"
                type="number"
                value={paymentData.amount}
                onChange={(e) => setPaymentData({ ...paymentData, amount: Number(e.target.value) })}
              />
              <p
                className={cn(
                  "text-xs",
                  amountInvalid ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {amountInvalid ? "Enter an amount above 0 and no more than the balance. " : ""}
                Remaining balance: {ksh(selectedAR?.balance)}
              </p>
            </div>
            <div className="space-y-2">
              <Label>Payment Method</Label>
              <Select
                value={paymentData.paymentMethod}
                onValueChange={(v) => setPaymentData({ ...paymentData, paymentMethod: v })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select Method" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                  <SelectItem value="mpesa">M-Pesa</SelectItem>
                  <SelectItem value="cheque">Cheque</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ar-payment-ref">Reference Number</Label>
              <Input
                id="ar-payment-ref"
                placeholder="e.g. TRN12345678"
                value={paymentData.referenceNo}
                onChange={(e) => setPaymentData({ ...paymentData, referenceNo: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ar-payment-notes">Notes</Label>
              <Input
                id="ar-payment-notes"
                placeholder="Optional payment notes"
                value={paymentData.notes}
                onChange={(e) => setPaymentData({ ...paymentData, notes: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setIsPaymentModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleRecordPayment} disabled={submitting || amountInvalid}>
              {submitting ? "Submitting..." : "Submit Payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
