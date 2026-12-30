"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { getApiUrl } from "@/lib/api-config";
import { getAuthHeadersWithToken } from "@/lib/api-utils";
import {
  Plus,
  Search,
  TrendingDown,
} from "lucide-react";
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

export default function PayablesPage() {
  const { token } = useAuth();
  const { toast } = useToast();
  const [payables, setPayables] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed load must not read as "no bills" or "nothing owed"
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "outstanding" | "partial" | "paid">("all");

  // Payment Modal State
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [selectedAP, setSelectedAP] = useState<any>(null);
  const [paymentData, setPaymentData] = useState({
    amount: 0,
    paymentMethod: "bank_transfer",
    referenceNo: "",
    notes: "",
  });

  // Header "Record Payment": pick which open bill is being paid, then continue
  // in the same payment dialog the row menu uses.
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");

  const fetchPayables = useCallback(async () => {
    if (!token) return;
    try {
      setLoading(true);
      const headers = getAuthHeadersWithToken(token);
      const res = await authFetch(getApiUrl("/v1/finance/ap/list"), { headers });
      const data = await res.json();
      if (data.status === "success") {
        setPayables(data.data);
        setLoadError(null);
      } else {
        const message = data.message || "Failed to load payables";
        setLoadError(message);
        toast(message, "error");
      }
    } catch (error) {
      console.error("Error fetching payables:", error);
      setLoadError("Could not reach the server. Check your connection and try again.");
      toast("Failed to load payables", "error");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchPayables();
  }, [fetchPayables]);

  const getStatusBadge = (status: string, dueDate: string) => {
    const isOverdue = new Date() > new Date(dueDate);
    switch (status) {
      case "paid":
        return (
          <Badge className="border-success-border bg-success-muted text-success-strong">Paid</Badge>
        );
      case "partial":
        return (
          <Badge className="border-info-border bg-info-muted text-info">Partial</Badge>
        );
      case "outstanding":
        return isOverdue ? (
          <Badge className="border-destructive-border bg-destructive-muted text-destructive-strong">Overdue</Badge>
        ) : (
          <Badge className="border-warning-border bg-warning-muted text-warning-strong">Outstanding</Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const handleOpenPayment = (ap: any) => {
    setSelectedAP(ap);
    setPaymentData({
      amount: ap.balance,
      paymentMethod: "bank_transfer",
      referenceNo: "",
      notes: "",
    });
    setIsPaymentModalOpen(true);
  };

  // Amount must be positive and no more than what is still owed
  const amountInvalid =
    !(paymentData.amount > 0) || paymentData.amount > (selectedAP?.balance ?? 0);

  const handleRecordPayment = async () => {
    // The guard stops a double click from recording the payment twice
    if (!selectedAP || !token || submitting || amountInvalid) return;
    setSubmitting(true);
    try {
      const res = await authFetch(getApiUrl("/v1/finance/ap/payment"), {
        method: "POST",
        headers: getAuthHeadersWithToken(token),
        body: JSON.stringify({
          payableId: selectedAP.id,
          ...paymentData,
        }),
      });
      const data = await res.json();
      if (data.status === "success") {
        toast("Payment recorded successfully", "success");
        setIsPaymentModalOpen(false);
        fetchPayables();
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
  const unavailable = Boolean(loadError) && payables.length === 0;

  const openPayables = payables.filter(
    (ap) =>
      ap.status !== "paid" &&
      (ap.balance || 0) > 0 &&
      (ap.bill_no?.toLowerCase().includes(pickerQuery.toLowerCase()) ||
        ap.vendor_name?.toLowerCase().includes(pickerQuery.toLowerCase())),
  );

  const filteredPayables = payables.filter((ap) => {
    const matchesSearch =
      ap.bill_no?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      ap.vendor_name?.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === "all" || ap.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const totalPayable = payables
    .filter((ap) => ap.status !== "paid")
    .reduce((sum, ap) => sum + (ap.balance || 0), 0);

  const overdueCount = payables.filter(
    (ap) => ap.status !== "paid" && new Date() > new Date(ap.due_date)
  ).length;

  const overdueAmount = payables
    .filter((ap) => ap.status !== "paid" && new Date() > new Date(ap.due_date))
    .reduce((sum, ap) => sum + (ap.balance || 0), 0);

  const partialCount = payables.filter((ap) => ap.status === "partial").length;

  const columnHelper = useMemo(() => createColumnHelper<AppTableFeatures, any>(), []);
  const [sorting, setSorting] = useState<SortingState>([]);

  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor((row) => row.vendor_name, {
          id: "vendor",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Vendor Name" />,
          cell: (ctx) => (
            <div className="flex flex-col">
              <span className="text-sm font-semibold text-foreground">{ctx.getValue()}</span>
              <span className="text-xs text-muted-foreground">
                {ctx.row.original.vendor_email || "N/A"}
              </span>
            </div>
          ),
          sortFn: "text",
        }),
        columnHelper.accessor((row) => row.bill_no, {
          id: "billNo",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Bill Reference" />,
          cell: (ctx) => (
            <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">
              {ctx.getValue()}
            </span>
          ),
          sortFn: "text",
        }),
        columnHelper.accessor((row) => new Date(row.bill_date).getTime(), {
          id: "billDate",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Bill Date" />,
          cell: (ctx) => (
            <span className="text-xs text-muted-foreground">
              {format(new Date(ctx.row.original.bill_date), "MMM dd, yyyy")}
            </span>
          ),
          sortFn: "alphanumeric",
        }),
        columnHelper.accessor((row) => new Date(row.due_date).getTime(), {
          id: "dueDate",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Due Date" />,
          cell: (ctx) => {
            const ap = ctx.row.original;
            return (
              <div className="text-xs font-medium text-muted-foreground">
                {format(new Date(ap.due_date), "MMM dd, yyyy")}
              </div>
            );
          },
          sortFn: "alphanumeric",
        }),
        columnHelper.accessor((row) => row.total_amount, {
          id: "total",
          header: ({ column }) => (
            <DataTableColumnHeader column={column} title="Total" className="w-full justify-end" />
          ),
          cell: (ctx) => (
            <div className="text-right text-xs font-semibold text-foreground">
              KSh {ctx.getValue()?.toLocaleString()}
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
              KSh {ctx.getValue()?.toLocaleString()}
            </div>
          ),
          sortFn: "alphanumeric",
        }),
        columnHelper.accessor((row) => row.status, {
          id: "status",
          header: ({ column }) => (
            <DataTableColumnHeader column={column} title="Status" className="w-full justify-center" />
          ),
          cell: (ctx) => (
            <div className="text-center">{getStatusBadge(ctx.getValue(), ctx.row.original.due_date)}</div>
          ),
          sortFn: "text",
        }),
        columnHelper.display({
          id: "action",
          header: () => <div className="text-right pr-6">Action</div>,
          enableSorting: false,
          cell: (ctx) => {
            const ap = ctx.row.original;
            return (
              <div className="text-right pr-6">
                {ap.status !== "paid" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Record payment for bill ${ap.bill_no}`}
                    onClick={() => handleOpenPayment(ap)}
                  >
                    Pay
                  </Button>
                ) : (
                  <span className="text-sm text-muted-foreground">—</span>
                )}
              </div>
            );
          },
        }),
      ]),
    [columnHelper]
  );

  const table = useTable({
    features: tableFeaturesConfig,
    data: filteredPayables,
    columns,
    onSortingChange: setSorting,
    state: { sorting },
  });

  // No pagination is wanted here, so rows are read via getPrePaginatedRowModel()
  // rather than getRowModel() — see the note in lib/table/table-features.ts.
  const rows = table.getPrePaginatedRowModel().rows;

  return (
    <PageShell
      icon={TrendingDown}
      breadcrumb="Finance / Accounts Payable"
      title="Accounts Payable"
      description="Manage vendor bills and payment status."
      actions={
          <Button
            type="button"
            onClick={() => {
              setPickerQuery("");
              setIsPickerOpen(true);
            }}
          >
            <Plus className="w-4 h-4 mr-2" />
            Record Payment
          </Button>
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
                `KSh ${totalPayable.toLocaleString()}`
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {unavailable
                ? "Could not load bills"
                : plural(payables.filter((p) => p.status !== "paid").length, "active bill")}
            </p>
          </CardContent>
        </Card>

        <Card className="border-destructive-border bg-destructive-muted/40 shadow-xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-destructive-strong">
              Overdue Bills
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tabular-nums text-destructive-strong">
              {loading ? <Skeleton className="h-7 w-12" /> : unavailable ? "—" : overdueCount}
            </div>
            <p className="mt-1 text-xs text-destructive-strong">
              {loading || unavailable ? "—" : `KSh ${overdueAmount.toLocaleString()} at risk`}
            </p>
          </CardContent>
        </Card>

        <Card className="border-warning-border bg-warning-muted/40 shadow-xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-warning-strong">
              Partially Paid
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tabular-nums text-warning-strong">
              {loading ? <Skeleton className="h-7 w-12" /> : unavailable ? "—" : partialCount}
            </div>
            <p className="mt-1 text-xs text-warning-strong">Awaiting balance</p>
          </CardContent>
        </Card>
      </div>

      {/* Bills Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="flex flex-col items-start justify-between gap-4 border-b border-border p-4 sm:flex-row sm:items-center">
          <div className="relative w-full md:w-96">
            <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by vendor or bill number..."
              className="h-10 rounded-md border-border bg-background pl-11 focus-visible:ring-1 focus-visible:ring-ring"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto" role="group" aria-label="Filter bills by status">
            {(["all", "outstanding", "partial", "paid"] as const).map((s) => (
              <Button
                key={s}
                type="button"
                variant="secondary"
                size="sm"
                aria-pressed={statusFilter === s}
                className={cn(
                  "capitalize",
                  statusFilter === s
                    ? "bg-primary text-primary-foreground hover:bg-primary/90"
                    : "bg-muted text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                )}
                onClick={() => setStatusFilter(s)}
              >
                {s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1)}
              </Button>
            ))}
          </div>
        </div>

        <Table>
          <TableHeader className="bg-muted/50">
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="hover:bg-transparent border-none">
                {headerGroup.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    className={cn(
                      "text-muted-foreground font-medium text-xs",
                      header.column.id === "vendor" && "pl-6",
                      ["total", "balance"].includes(header.column.id) && "text-right",
                      header.column.id === "status" && "text-center",
                      header.column.id === "action" && "text-right pr-6"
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
                    <Skeleton className="h-4 w-20 ml-auto" />
                  </TableCell>
                  <TableCell className="text-right">
                    <Skeleton className="h-4 w-20 ml-auto" />
                  </TableCell>
                  <TableCell className="text-center">
                    <Skeleton className="h-5 w-16 mx-auto rounded-full" />
                  </TableCell>
                  <TableCell className="text-right pr-6">
                    <Skeleton className="h-8 w-8 rounded-full ml-auto" />
                  </TableCell>
                </TableRow>
              ))
            ) : unavailable ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-48 border-none py-10 text-center">
                  <div role="alert" className="flex flex-col items-center justify-center gap-3">
                    <p className="text-sm font-medium text-destructive-strong">
                      Vendor bills could not be loaded.
                    </p>
                    <p className="text-xs text-muted-foreground">{loadError}</p>
                    <Button type="button" size="sm" variant="outline" onClick={fetchPayables}>
                      Try again
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="h-48 text-center py-10 border-none"
                >
                  <div className="flex flex-col items-center justify-center space-y-3">
                    <p className="text-sm font-medium text-foreground">No bills found.</p>
                    <p className="text-xs text-muted-foreground">
                      {statusFilter !== "all"
                        ? `No bills with status "${statusFilter}"`
                        : "There are no vendor bills to display."}
                    </p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow
                  key={row.id}
                  className="border-border transition-colors hover:bg-muted/30"
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell
                      key={cell.id}
                      className={cn(
                        "py-4",
                        cell.column.id === "vendor" && "pl-6",
                        cell.column.id === "action" && "pr-6"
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

      {/* Bill picker for the header button */}
      <Dialog open={isPickerOpen} onOpenChange={setIsPickerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Vendor Payment</DialogTitle>
            <DialogDescription>Choose the bill you are paying.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                placeholder="Search vendor or bill number..."
                className="pl-9"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
              />
            </div>
            <div className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border">
              {openPayables.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                  No open bills match.
                </p>
              ) : (
                openPayables.map((ap) => (
                  <button
                    key={ap.id}
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => {
                      setIsPickerOpen(false);
                      handleOpenPayment(ap);
                    }}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {ap.vendor_name}
                      </p>
                      <p className="font-mono text-xs text-muted-foreground">{ap.bill_no}</p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                      KSh {(ap.balance || 0).toLocaleString()}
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
            <DialogTitle>Record Vendor Payment</DialogTitle>
            <DialogDescription>
              {selectedAP &&
                `Recording payment for bill ${selectedAP.bill_no} (${selectedAP.vendor_name})`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Payment Amount (KSh)</Label>
              <Input
                type="number"
                value={paymentData.amount}
                onChange={(e) =>
                  setPaymentData({
                    ...paymentData,
                    amount: Number(e.target.value),
                  })
                }
              />
              <p
                className={cn(
                  "text-xs",
                  amountInvalid ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {amountInvalid ? "Enter an amount above 0 and no more than the balance. " : ""}
                Remaining balance: KSh {selectedAP?.balance?.toLocaleString()}
              </p>
            </div>
            <div className="space-y-2">
              <Label>Payment Method</Label>
              <Select
                value={paymentData.paymentMethod}
                onValueChange={(v) =>
                  setPaymentData({ ...paymentData, paymentMethod: v })
                }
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
              <Label>Reference Number</Label>
              <Input
                placeholder="e.g. TRN12345678"
                value={paymentData.referenceNo}
                onChange={(e) =>
                  setPaymentData({
                    ...paymentData,
                    referenceNo: e.target.value,
                  })
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Notes</Label>
              <Input
                placeholder="Optional payment notes"
                value={paymentData.notes}
                onChange={(e) =>
                  setPaymentData({ ...paymentData, notes: e.target.value })
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setIsPaymentModalOpen(false)}
            >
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
