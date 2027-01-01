// app/dashboard/purchasing/orders/page.tsx
"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useTable, createColumnHelper, type SortingState } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Plus, Search, Eye, Loader2, ClipboardList } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/lib/auth-context";
import { formatCurrency } from "@/lib/utils";
import { purchasingService } from "@/lib/purchasing.service";
import { DataTableColumnHeader } from "@/components/ui/data-table-column-header";
import { tableFeaturesConfig, type AppTableFeatures } from "@/lib/table/table-features";
import { PageShell } from "@/components/ui/page-shell";
import { plural } from "@/lib/plural";
import { toast } from "sonner";

type PurchaseOrderStatus = "DRAFT" | "SUBMITTED" | "ACKNOWLEDGED" | "APPROVED" | "PARTIALLY_RECEIVED" | "RECEIVED" | "CLOSED" | "CANCELLED";

interface DestinationWarehouse {
  id: string;
  name: string;
  code?: string;
}

interface PurchaseOrder {
  id: string;
  poNumber: string;
  vendor: {
    id: string;
    name: string;
  };
  destinationWarehouse?: DestinationWarehouse | null;
  total: number;
  status: PurchaseOrderStatus;
  createdAt: string;
  items: Array<{
    id: string;
    productId: string | null;
    description: string;
    lineType: "STOCKED" | "NON_STOCK";
    quantity: number;
    unitPrice: number;
  }>;
}

const STATUS_COLOR_MAP: Record<PurchaseOrderStatus, string> = {
  DRAFT: "bg-muted text-muted-foreground border border-border",
  SUBMITTED: "bg-info-muted text-info-strong",
  ACKNOWLEDGED: "bg-info-muted text-info-strong border border-info-border",
  APPROVED: "bg-success-muted text-success-strong border border-success-border",
  PARTIALLY_RECEIVED: "bg-warning-muted text-warning-strong border border-warning-border",
  RECEIVED: "bg-success-muted text-success-strong border border-success-border",
  CLOSED: "bg-muted text-foreground border border-border",
  CANCELLED: "bg-destructive-muted text-destructive-strong",
};

const columnHelper = createColumnHelper<AppTableFeatures, PurchaseOrder>();

const columns = columnHelper.columns([
  columnHelper.accessor((row) => row.poNumber, {
    id: "poNumber",
    header: ({ column }) => <DataTableColumnHeader column={column} title="PO Number" />,
    cell: (ctx) => (
      <Link
        href={`/dashboard/purchasing/orders/${ctx.row.original.id}`}
        className="font-medium text-primary hover:underline"
      >
        {ctx.getValue()}
      </Link>
    ),
    sortFn: "text",
  }),
  columnHelper.accessor((row) => row.vendor.name, {
    id: "vendor",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Vendor" />,
    cell: (ctx) => <span className="text-foreground">{ctx.getValue()}</span>,
    sortFn: "text",
  }),
  columnHelper.accessor((row) => row.destinationWarehouse?.name || "-", {
    id: "destination",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Destination" />,
    cell: (ctx) => <span className="text-foreground">{ctx.getValue()}</span>,
    sortFn: "text",
  }),
  columnHelper.accessor((row) => new Date(row.createdAt).getTime(), {
    id: "createdAt",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Date" />,
    cell: (ctx) => (
      <span className="text-muted-foreground">
        {new Date(ctx.row.original.createdAt).toLocaleDateString()}
      </span>
    ),
    sortFn: "alphanumeric",
  }),
  columnHelper.accessor((row) => row.items?.length || 0, {
    id: "items",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Items" />,
    cell: (ctx) => (
      <span className="text-muted-foreground">{plural(ctx.getValue(), "item")}</span>
    ),
    sortFn: "alphanumeric",
  }),
  columnHelper.accessor((row) => row.total, {
    id: "total",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Total" />,
    cell: (ctx) => (
      <span className="font-semibold text-foreground">
        {formatCurrency(ctx.getValue())}
      </span>
    ),
    sortFn: "alphanumeric",
  }),
  columnHelper.accessor((row) => row.status, {
    id: "status",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
    cell: (ctx) => {
      const status = ctx.getValue();
      return (
        <span
          className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold ${STATUS_COLOR_MAP[status]}`}
        >
          {status.replace(/_/g, " ")}
        </span>
      );
    },
    sortFn: "text",
  }),
  columnHelper.display({
    id: "actions",
    header: () => <div className="text-right">Actions</div>,
    enableSorting: false,
    cell: (ctx) => (
      <div className="text-right">
        <Button variant="ghost" size="sm" className="hover:text-primary" asChild>
          <Link href={`/dashboard/purchasing/orders/${ctx.row.original.id}`}>
            <Eye className="w-4 h-4" />
            <span className="sr-only">View purchase order</span>
          </Link>
        </Button>
      </div>
    ),
  }),
]);

export default function PurchaseOrdersPage() {
  const { token } = useAuth();
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed load must not read as "No purchase orders found"
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<PurchaseOrderStatus | "ALL">("ALL");
  const [sorting, setSorting] = useState<SortingState>([]);

  useEffect(() => {
    if (token) {
      fetchOrders();
    }
  }, [token]);

  const fetchOrders = async () => {
    if (!token) return;

    try {
      setLoading(true);
      const data = await purchasingService.getOrders(token);
      setOrders(data.orders || []);
      setLoadError(null);
    } catch (error) {
      console.error("Failed to fetch purchase orders:", error);
      // Keep any orders already on screen instead of blanking the list
      const message = error instanceof Error ? error.message : "Failed to load purchase orders";
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const filteredOrders = useMemo(
    () =>
      orders.filter((order) => {
        const matchesSearch =
          order.poNumber.toLowerCase().includes(search.toLowerCase()) ||
          order.vendor.name.toLowerCase().includes(search.toLowerCase()) ||
          (order.destinationWarehouse?.name ?? "").toLowerCase().includes(search.toLowerCase());

        const matchesStatus = statusFilter === "ALL" || order.status === statusFilter;

        return matchesSearch && matchesStatus;
      }),
    [orders, search, statusFilter]
  );

  // No pagination is wanted here, so rows are read via
  // getPrePaginationRowModel() rather than getRowModel() — see the note in
  // lib/table/table-features.ts on why getRowModel() would silently
  // truncate to the first 10 rows otherwise.
  const table = useTable({
    features: tableFeaturesConfig,
    data: filteredOrders,
    columns,
    onSortingChange: setSorting,
    state: { sorting },
  });

  const rows = table.getPrePaginatedRowModel().rows;

  return (
    <PageShell
      icon={ClipboardList}
      breadcrumb="Purchasing / Orders"
      title="Purchase Orders"
      description="Create and track vendor orders."
      actions={
        <Button asChild>
          <Link href="/dashboard/purchasing/orders/new">
            <Plus className="w-4 h-4 mr-2" />
            Create Purchase Order
          </Link>
        </Button>
      }
    >

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="flex flex-col items-stretch gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search by PO number, vendor, or warehouse..."
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as PurchaseOrderStatus | "ALL")}>
            <SelectTrigger className="w-full sm:w-48">
              <SelectValue placeholder="Filter by Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Statuses</SelectItem>
              <SelectItem value="DRAFT">Draft</SelectItem>
              <SelectItem value="SUBMITTED">Submitted</SelectItem>
              <SelectItem value="ACKNOWLEDGED">Acknowledged</SelectItem>
              <SelectItem value="APPROVED">Approved</SelectItem>
              <SelectItem value="PARTIALLY_RECEIVED">Partially Received</SelectItem>
              <SelectItem value="RECEIVED">Received</SelectItem>
              <SelectItem value="CLOSED">Closed</SelectItem>
              <SelectItem value="CANCELLED">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center">
                  <div className="flex justify-center items-center">
                    <Loader2 className="h-6 w-6 animate-spin text-primary" />
                  </div>
                </TableCell>
              </TableRow>
            ) : loadError && orders.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-32 text-center">
                  <div role="alert" className="flex flex-col items-center gap-3">
                    <p className="text-sm font-medium text-destructive-strong">
                      Purchase orders could not be loaded.
                    </p>
                    <p className="text-xs text-muted-foreground">{loadError}</p>
                    <Button type="button" size="sm" variant="outline" onClick={fetchOrders}>
                      Try again
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center text-muted-foreground">
                  No purchase orders found.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </PageShell>
  );
}
