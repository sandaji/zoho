"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useAuth } from "@/lib/auth-context";
import { useHasPermission } from "@/hooks/use-permissions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  Plus,
  Package,
  ArrowLeft,
  ArrowRight,
  Loader2,
  Search,
  X,
  Truck as TruckIcon,
  CheckCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  FileCheck,
  ThumbsUp,
  Clock,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useTable, createColumnHelper, type SortingState } from "@tanstack/react-table";
import { DataTableColumnHeader } from "@/components/ui/data-table-column-header";
import { tableFeaturesConfig, type AppTableFeatures } from "@/lib/table/table-features";
import { warehouseService } from "@/lib/warehouse.service";
import {
  RequestStockTransferPayload,
  ApproveStockTransferPayload,
  DispatchStockTransferPayload,
  ReceiveStockTransferPayload,
  fetchUsers,
  fetchTrucks,
  User,
  Truck as TruckType,
} from "@/lib/admin-api";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";

interface TransferItem {
  id?: string;
  productId: string;
  requested_qty: number;
  dispatched_qty?: number;
  received_qty?: number;
  damaged_qty?: number;
  product?: any;
}

interface TransferForm {
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  items: Array<{ productId: string; requested_qty: number }>;
  notes: string;
}

type PendingTransferItem = TransferForm["items"][number];

const pendingItemColumnHelper = createColumnHelper<AppTableFeatures, PendingTransferItem>();

// The list of items staged for a new transfer request, before submission.
// Order is insertion order (meaningful to the user building the request),
// so every column has sorting disabled rather than wiring up SortingState -
// this is a static, ordered preview list, not a sortable dataset.
function buildPendingItemColumns(products: any[], onRemove: (productId: string) => void) {
  return pendingItemColumnHelper.columns([
    pendingItemColumnHelper.accessor((row) => row.productId, {
      id: "product",
      header: "Product",
      enableSorting: false,
      cell: (ctx) => {
        const product = products.find((p) => p.id === ctx.getValue());
        return product?.name;
      },
    }),
    pendingItemColumnHelper.accessor((row) => row.requested_qty, {
      id: "quantity",
      header: () => <div className="text-right">Quantity</div>,
      enableSorting: false,
      cell: (ctx) => <div className="text-right">{ctx.getValue()}</div>,
    }),
    pendingItemColumnHelper.display({
      id: "remove",
      header: "",
      enableSorting: false,
      cell: (ctx) => (
        <div className="text-center">
          <Button variant="ghost" size="sm" onClick={() => onRemove(ctx.row.original.productId)}>
            <X size={16} />
          </Button>
        </div>
      ),
    }),
  ]);
}

// Read-only "Requested vs. Picked" comparison shown in VerifyModal - no
// per-row inputs, so (unlike CompletePickingModal/DispatchModal) this one
// is a straightforward migration candidate.
const verifyItemColumnHelper = createColumnHelper<AppTableFeatures, any>();
const verifyItemColumns = verifyItemColumnHelper.columns([
  verifyItemColumnHelper.accessor((row) => row.product?.name || row.productId, {
    id: "product",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Product" />,
    sortFn: "text",
  }),
  verifyItemColumnHelper.accessor((row) => row.requested_qty, {
    id: "requested",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Requested" className="w-full justify-end" />
    ),
    cell: (ctx) => <div className="text-right text-slate-500">{ctx.getValue()}</div>,
    sortFn: "alphanumeric",
  }),
  // Prisma returns this field as pickedQty (model field; column is picked_qty).
  verifyItemColumnHelper.accessor((row) => row.pickedQty ?? 0, {
    id: "picked",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Picked" className="w-full justify-end" />
    ),
    cell: (ctx) => {
      const short = ctx.getValue() < ctx.row.original.requested_qty;
      return (
        <div className={`text-right font-medium ${short ? "text-amber-600" : "text-slate-700"}`}>
          {ctx.getValue()}
        </div>
      );
    },
    sortFn: "alphanumeric",
  }),
]);

// Read-only Requested/Dispatched/Received/Damaged breakdown shown per
// transfer in the expanded timeline row - no per-row inputs, so this is
// also a straightforward migration candidate.
const timelineItemColumnHelper = createColumnHelper<AppTableFeatures, any>();
const timelineItemColumns = timelineItemColumnHelper.columns([
  timelineItemColumnHelper.accessor((row) => row.product?.name || row.productId, {
    id: "product",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Product" />,
    sortFn: "text",
  }),
  timelineItemColumnHelper.accessor((row) => row.requested_qty, {
    id: "requested",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Requested" className="w-full justify-end" />
    ),
    cell: (ctx) => <div className="text-right">{ctx.getValue()}</div>,
    sortFn: "alphanumeric",
  }),
  timelineItemColumnHelper.accessor((row) => row.dispatched_qty, {
    id: "dispatched",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Dispatched" className="w-full justify-end" />
    ),
    cell: (ctx) => <div className="text-right text-slate-500">{ctx.getValue() ?? "\u2014"}</div>,
    sortFn: "alphanumeric",
  }),
  timelineItemColumnHelper.accessor((row) => row.received_qty, {
    id: "received",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Received" className="w-full justify-end" />
    ),
    cell: (ctx) => <div className="text-right text-slate-500">{ctx.getValue() ?? "\u2014"}</div>,
    sortFn: "alphanumeric",
  }),
  timelineItemColumnHelper.accessor((row) => row.damaged_qty, {
    id: "damaged",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Damaged" className="w-full justify-end" />
    ),
    cell: (ctx) => <div className="text-right text-slate-500">{ctx.getValue() ?? "\u2014"}</div>,
    sortFn: "alphanumeric",
  }),
]);

export default function TransfersPage() {
  const { token } = useAuth();
  const { hasPermission } = useHasPermission();
  const [transfers, setTransfers] = useState<any[]>([]);
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [trucks, setTrucks] = useState<TruckType[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed load must not read as "No transfer orders found"
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showNewTransfer, setShowNewTransfer] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [analytics, setAnalytics] = useState<any | null>(null);

  const [expandedRow, setExpandedRow] = useState<string | null>(null);

  // State for modals
  const [activeTransfer, setActiveTransfer] = useState<any | null>(null);
  const [activeIssue, setActiveIssue] = useState<any | null>(null);
  const [showApproveModal, setShowApproveModal] = useState(false);
  const [showStartPickingModal, setShowStartPickingModal] = useState(false);
  const [showCompletePickingModal, setShowCompletePickingModal] = useState(false);
  const [showVerifyModal, setShowVerifyModal] = useState(false);
  const [showDispatchModal, setShowDispatchModal] = useState(false);
  const [showReceiveModal, setShowReceiveModal] = useState(false);
  const [showRaiseIssueModal, setShowRaiseIssueModal] = useState(false);
  const [showResolveIssueModal, setShowResolveIssueModal] = useState(false);

  const [transferForm, setTransferForm] = useState<TransferForm>({
    sourceWarehouseId: "",
    destinationWarehouseId: "",
    items: [],
    notes: "",
  });

  const [itemSearch, setItemSearch] = useState("");
  const [selectedProduct, setSelectedProduct] = useState<any>(null);
  const [itemQuantity, setItemQuantity] = useState(1);

  useEffect(() => {
    if (token) {
      loadData();
    }
  }, [hasPermission, statusFilter, token]);

  // Arriving from the inventory page: ?new=1 opens the request form, and
  // ?productId=<id> also stages that product once the product list has loaded.
  const handledDeepLink = useRef(false);
  useEffect(() => {
    if (handledDeepLink.current || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const productId = params.get("productId");
    if (params.get("new") !== "1" && !productId) {
      handledDeepLink.current = true;
      return;
    }
    if (productId && products.length === 0) return; // wait for products to load
    handledDeepLink.current = true;
    if (productId) {
      const product = products.find((p: any) => p.id === productId);
      if (product) {
        setTransferForm((current) => ({
          ...current,
          items: [{ productId, requested_qty: 1 }],
        }));
      }
    }
    setShowNewTransfer(true);
  }, [products]);

  const loadData = async () => {
    try {
      setLoading(true);
      const params: any = { page: 1, limit: 50 };
      if (statusFilter !== "all") params.status = statusFilter;

      const [transfersRes, warehousesRes, productsRes, usersRes, trucksRes, analyticsRes] =
        await Promise.all([
          warehouseService.getTransfers(params, token!),
          warehouseService.getWarehouses(token!),
          warehouseService.getProducts(token!),
          hasPermission("admin.user.view")
            ? fetchUsers(token!, { includeDrivers: true }).catch(() => [])
            : Promise.resolve([]),
          fetchTrucks(token!).catch(() => []),
          warehouseService.getTransferAnalytics(token!).catch(() => null),
        ]);

      setTransfers(transfersRes.data || []);
      setWarehouses(warehousesRes.data || []);
      setProducts(productsRes.data?.products || productsRes.data || []);
      setUsers(usersRes || []);
      setTrucks(trucksRes || []);
      setAnalytics(analyticsRes?.data || null);
      setLoadError(null);
    } catch (error) {
      const message = "Failed to load transfers. The backend might be unavailable.";
      setLoadError(error instanceof Error && error.message ? error.message : message);
      toast.error(message);
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const closeNewTransfer = () => {
    setShowNewTransfer(false);
    if (typeof window !== "undefined") {
      window.history.replaceState({}, "", window.location.pathname);
    }
  };

  const handleRequestTransfer = async (saveAsDraft = false) => {
    try {
      if (!transferForm.sourceWarehouseId || !transferForm.destinationWarehouseId) {
        toast.error("Please select source and destination warehouses");
        return;
      }
      if (transferForm.items.length === 0) {
        toast.error("Please add at least one item");
        return;
      }

      setSubmitting(true);
      await warehouseService.requestTransfer({ ...transferForm, saveAsDraft }, token!);
      toast.success(saveAsDraft ? "Transfer saved as draft" : "Transfer request submitted for approval");
      closeNewTransfer();
      setTransferForm({ sourceWarehouseId: "", destinationWarehouseId: "", items: [], notes: "" });
      await loadData();
    } catch (error: any) {
      toast.error(error.message || "Failed to create transfer request");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitDraft = async (transferId: string) => {
    try {
      setSubmitting(true);
      await warehouseService.submitTransferDraft(transferId, token!);
      toast.success("Draft submitted for approval");
      await loadData();
    } catch (error: any) {
      toast.error(error.message || "Failed to submit draft");
    } finally {
      setSubmitting(false);
    }
  };

  const openModal = (
    transfer: any,
    modal:
      | "approve"
      | "start_picking"
      | "complete_picking"
      | "verify"
      | "dispatch"
      | "receive"
      | "raise_issue"
      | "resolve_issue",
    issue?: any
  ) => {
    setActiveTransfer(transfer);
    if (issue) setActiveIssue(issue);
    if (modal === "approve") setShowApproveModal(true);
    if (modal === "start_picking") setShowStartPickingModal(true);
    if (modal === "complete_picking") setShowCompletePickingModal(true);
    if (modal === "verify") setShowVerifyModal(true);
    if (modal === "dispatch") setShowDispatchModal(true);
    if (modal === "receive") setShowReceiveModal(true);
    if (modal === "raise_issue") setShowRaiseIssueModal(true);
    if (modal === "resolve_issue") setShowResolveIssueModal(true);
  };

  const addItemToTransfer = () => {
    if (!selectedProduct || itemQuantity <= 0) {
      toast.error("Please select a product and quantity");
      return;
    }

    const exists = transferForm.items.find((i) => i.productId === selectedProduct.id);
    if (exists) {
      toast.error("Product already added");
      return;
    }

    setTransferForm({
      ...transferForm,
      items: [
        ...transferForm.items,
        { productId: selectedProduct.id, requested_qty: itemQuantity },
      ],
    });

    setSelectedProduct(null);
    setItemQuantity(1);
    setItemSearch("");
  };

  const removeItem = (productId: string) => {
    setTransferForm({
      ...transferForm,
      items: transferForm.items.filter((i) => i.productId !== productId),
    });
  };

  const getStatusBadge = (status: string) => {
    const badges: Record<string, { classes: string; icon: any }> = {
      DRAFT: {
        classes: "bg-muted text-muted-foreground",
        icon: <Loader2 size={14} className="mr-1 inline" />,
      },
      PENDING_APPROVAL: {
        classes: "bg-yellow-100 text-yellow-800",
        icon: <Loader2 size={14} className="mr-1 inline" />,
      },
      APPROVED: {
        classes: "bg-blue-100 text-blue-800",
        icon: <ThumbsUp size={14} className="mr-1 inline" />,
      },
      PICKING: {
        classes: "bg-indigo-100 text-indigo-800 border border-indigo-200",
        icon: <Package size={14} className="mr-1 inline" />,
      },
      VERIFIED: {
        classes: "bg-teal-100 text-teal-800 border border-teal-200",
        icon: <FileCheck size={14} className="mr-1 inline" />,
      },
      DISPATCHED: {
        classes: "bg-cyan-100 text-cyan-800 border border-cyan-200",
        icon: <TruckIcon size={14} className="mr-1 inline" />,
      },
      PARTIALLY_RECEIVED: {
        classes: "bg-purple-100 text-purple-800",
        icon: <Package size={14} className="mr-1 inline" />,
      },
      RECEIVED: {
        classes: "bg-emerald-100 text-emerald-800 border border-emerald-200",
        icon: <CheckCircle size={14} className="mr-1 inline" />,
      },
      CANCELLED: {
        classes: "bg-red-100 text-red-800",
        icon: <X size={14} className="mr-1 inline" />,
      },
      DISCREPANCY: {
        classes: "bg-red-100 text-red-800",
        icon: <AlertTriangle size={14} className="mr-1 inline" />,
      },
    };
    const badge = badges[status] || badges["DRAFT"];

    return (
      <span
        className={`px-2.5 py-1 rounded-full text-xs font-semibold flex items-center shadow-sm w-fit ${badge.classes}`}
      >
        {badge.icon}
        {status.replace("_", " ")}
      </span>
    );
  };

  // Maps an action code (from the backend's availableActions, computed in
  // modules/inventory/transfer-actions.ts from status + the user's actual
  // permissions) to the modal it opens. The frontend never decides *whether*
  // an action is legal — only what UI to show once the backend says it is.
  const ACTION_TO_MODAL: Record<
    string,
    | "approve"
    | "start_picking"
    | "complete_picking"
    | "verify"
    | "dispatch"
    | "receive"
    | "raise_issue"
    | "resolve_issue"
  > = {
    approve: "approve",
    start_picking: "start_picking",
    complete_picking: "complete_picking",
    verify: "verify",
    dispatch: "dispatch",
    receive: "receive",
    raise_issue: "raise_issue",
    resolve_issue: "resolve_issue",
  };

  const filteredProducts = products.filter(
    (p) =>
      p.name?.toLowerCase().includes(itemSearch.toLowerCase()) ||
      p.sku?.toLowerCase().includes(itemSearch.toLowerCase())
  );

  const pendingItemColumns = useMemo(
    () => buildPendingItemColumns(products, removeItem),
    [products]
  );
  const pendingItemsTable = useTable({
    features: tableFeaturesConfig,
    data: transferForm.items,
    columns: pendingItemColumns,
  });

  if (loading) {
    return (
      <div className="p-6 bg-background min-h-screen">
        <div className="animate-pulse flex items-center justify-center py-12">
          <Badge variant="outline">
            <Spinner data-icon="inline-start" />
            Loading...
          </Badge>
        </div>
      </div>
    );
  }

  if (showNewTransfer) {
    return (
      <div className="min-h-[calc(100dvh-6rem)] bg-background">
        <section className="flex min-h-[calc(100dvh-6rem)] w-full flex-col">
          <header className="border-b border-border bg-card px-4 py-4 sm:px-6">
            <Button variant="ghost" className="mb-3 -ml-3" onClick={closeNewTransfer}>
              <ArrowLeft className="mr-2 h-4 w-4" /> Back to transfers
            </Button>
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-emerald-500/10 p-3 text-emerald-600">
                <TruckIcon className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-foreground sm:text-3xl">New stock transfer</h1>
                <p className="mt-1 text-sm text-muted-foreground">Choose the warehouses and items to move.</p>
              </div>
            </div>
          </header>

          <div className="flex-1 space-y-5 p-4 sm:space-y-6 sm:p-6">
            <section className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-6">
              <div className="mb-4">
                <h2 className="font-semibold text-foreground">Transfer route</h2>
                <p className="text-sm text-muted-foreground">Select a source and a different destination warehouse.</p>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6">
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">Source warehouse</label>
                  <select
                    value={transferForm.sourceWarehouseId}
                    onChange={(e) => {
                      const sourceWarehouseId = e.target.value;
                      setTransferForm((current) => ({
                        ...current,
                        sourceWarehouseId,
                        destinationWarehouseId: current.destinationWarehouseId === sourceWarehouseId
                          ? ""
                          : current.destinationWarehouseId,
                      }));
                    }}
                    className="w-full rounded-lg border border-border bg-background px-3 py-3 text-foreground outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="">Select source warehouse</option>
                    {warehouses.map((wh) => <option key={wh.id} value={wh.id}>{wh.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">Destination warehouse</label>
                  <select
                    value={transferForm.destinationWarehouseId}
                    onChange={(e) => setTransferForm({ ...transferForm, destinationWarehouseId: e.target.value })}
                    className="w-full rounded-lg border border-border bg-background px-3 py-3 text-foreground outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="">Select destination warehouse</option>
                    {warehouses.filter((wh) => wh.id !== transferForm.sourceWarehouseId)
                      .map((wh) => <option key={wh.id} value={wh.id}>{wh.name}</option>)}
                  </select>
                </div>
              </div>
            </section>

            <section className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-6">
              <div className="mb-4">
                <h2 className="font-semibold text-foreground">Items to transfer</h2>
                <p className="text-sm text-muted-foreground">Search by product name or SKU, then add a quantity.</p>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-3 sm:grid-cols-[minmax(0,1fr)_6rem_auto]">
                <div className="group relative min-w-0">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                  <Input
                    placeholder="Search product name or SKU..."
                    value={itemSearch}
                    onChange={(e) => { setItemSearch(e.target.value); setSelectedProduct(null); }}
                    className="h-12 border-border bg-background pl-10 text-foreground placeholder:text-muted-foreground"
                  />
                  {itemSearch && !selectedProduct && filteredProducts.length > 0 && (
                    <div className="absolute z-20 mt-2 max-h-64 w-full overflow-auto rounded-xl border border-border bg-popover py-2 text-popover-foreground shadow-xl">
                      {filteredProducts.slice(0, 10).map((product) => (
                        <button
                          type="button"
                          key={product.id}
                          onClick={() => { setSelectedProduct(product); setItemSearch(product.name); }}
                          className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-accent"
                        >
                          <span>
                            <span className="block text-sm font-medium text-foreground">{product.name}</span>
                            <span className="mt-0.5 block font-mono text-xs text-muted-foreground">{product.sku}</span>
                          </span>
                          <span className="text-xs text-muted-foreground">Select</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <Input
                  type="number"
                  min="1"
                  aria-label="Quantity"
                  value={itemQuantity}
                  onChange={(e) => setItemQuantity(parseInt(e.target.value, 10) || 1)}
                  className="h-12 border-border bg-background font-semibold text-foreground"
                />
                <Button
                  onClick={addItemToTransfer}
                  disabled={!selectedProduct}
                  className="col-span-2 h-12 sm:col-span-1"
                >
                  <Plus className="mr-2 h-4 w-4" /> Add item
                </Button>
              </div>
              {transferForm.items.length > 0 ? (
                <div className="mt-5 overflow-hidden rounded-lg border border-border">
                  <Table>
                    <TableHeader className="bg-muted/60">
                      {pendingItemsTable.getHeaderGroups().map((headerGroup) => (
                        <TableRow key={headerGroup.id}>
                          {headerGroup.headers.map((header) => (
                            <TableHead key={header.id} className="text-muted-foreground">
                              {header.isPlaceholder ? null : <pendingItemsTable.FlexRender header={header} />}
                            </TableHead>
                          ))}
                        </TableRow>
                      ))}
                    </TableHeader>
                    <TableBody>
                      {pendingItemsTable.getPrePaginatedRowModel().rows.map((row) => (
                        <TableRow key={row.id}>
                          {row.getVisibleCells().map((cell) => (
                            <TableCell key={cell.id}><pendingItemsTable.FlexRender cell={cell} /></TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <div className="mt-5 rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                  No items added yet. Search for a product above to get started.
                </div>
              )}
            </section>

            <section className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-6">
              <label className="mb-2 block text-sm font-medium text-foreground">Notes <span className="font-normal text-muted-foreground">(optional)</span></label>
              <Input
                placeholder="Add a note for the receiving warehouse"
                value={transferForm.notes}
                onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })}
                className="border-border bg-background text-foreground"
              />
            </section>
          </div>

          <footer className="sticky bottom-0 flex flex-col gap-3 border-t border-border bg-card/95 px-4 py-4 backdrop-blur sm:flex-row sm:justify-end sm:px-6">
            <Button variant="outline" onClick={() => handleRequestTransfer(true)} disabled={submitting || !transferForm.sourceWarehouseId || !transferForm.destinationWarehouseId || transferForm.items.length === 0}>
              Save as draft
            </Button>
            <Button onClick={() => handleRequestTransfer(false)} disabled={submitting || !transferForm.sourceWarehouseId || !transferForm.destinationWarehouseId || transferForm.items.length === 0}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Submit for approval
            </Button>
          </footer>
        </section>
      </div>
    );
  }

  return (
    <div className="min-h-screen space-y-5 bg-background p-4 sm:space-y-6 sm:p-6">
      <div className="flex flex-col gap-4 rounded-xl border border-border/50 bg-card p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <h1 className="text-2xl font-bold text-foreground sm:text-3xl">Stock Transfers</h1>
          <p className="mt-1 text-muted-foreground">
            Manage physical and in-transit inventory movements
          </p>
        </div>
        <Button className="w-full sm:w-auto" onClick={() => setShowNewTransfer(true)}>
          <Plus size={20} className="mr-2" />
          New Transfer Request
        </Button>
      </div>

      {/* Transfer Analytics & KPI Dashboard Cards */}
      {analytics && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Card className="flex flex-col justify-between border-border/50 bg-card p-4 shadow-sm">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  Avg. Cycle Time
                </p>
                <p className="text-2xl font-bold text-slate-900 mt-1">
                  {analytics.avgCycleTimeHours}{" "}
                  <span className="text-xs font-medium text-slate-500">hrs</span>
                </p>
              </div>
              <div className="p-2 bg-emerald-50 rounded-lg text-emerald-600">
                <Clock size={20} />
              </div>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">Request → Received speed</p>
          </Card>

          <Card className="flex flex-col justify-between border-border/50 bg-card p-4 shadow-sm">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  Discrepancy Rate
                </p>
                <p className="text-2xl font-bold text-slate-900 mt-1">
                  {analytics.discrepancyRatePercent}%
                </p>
              </div>
              <div className="p-2 bg-amber-50 rounded-lg text-amber-600">
                <AlertTriangle size={20} />
              </div>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">
              {analytics.discrepancyTransfersCount} transfers flagged
            </p>
          </Card>

          <Card className="flex flex-col justify-between border-border/50 bg-card p-4 shadow-sm">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  Dispatch Split
                </p>
                <p className="text-lg font-bold text-slate-900 mt-1">
                  {analytics.dispatchModeSplit?.truck || 0}{" "}
                  <span className="text-xs font-medium text-slate-500">truck</span>
                  <span className="mx-2 font-normal text-slate-400">|</span>
                  {analytics.dispatchModeSplit?.rider || 0}{" "}
                  <span className="text-xs font-medium text-slate-500">rider</span>
                </p>
              </div>
              <div className="p-2 bg-cyan-50 rounded-lg text-cyan-600">
                <TruckIcon size={20} />
              </div>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">Truck vs. Rider dispatches</p>
          </Card>

          <Card
            className={`flex flex-col justify-between border p-4 shadow-sm ${
              analytics.pendingApprovals?.agingCount > 0
                ? "border-warning-border/60 bg-warning-muted/50"
                : "border-border/50 bg-card"
            }`}
          >
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  Pending Approvals
                </p>
                <p className="text-2xl font-bold text-slate-900 mt-1">
                  {analytics.pendingApprovals?.total || 0}
                  {analytics.pendingApprovals?.agingCount > 0 && (
                    <span className="text-xs text-amber-700 ml-2 font-semibold">
                      ({analytics.pendingApprovals.agingCount} &gt; 24h)
                    </span>
                  )}
                </p>
              </div>
              <div className="p-2 bg-purple-50 rounded-lg text-purple-600">
                <FileCheck size={20} />
              </div>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">Awaiting branch manager sign-off</p>
          </Card>
        </div>
      )}

      {/* Filters */}
      <Card className="border-border/50 bg-card shadow-sm">
        <CardContent className="pt-6 pb-6">
          <div className="flex flex-wrap gap-2">
            {[
              { label: "All", value: "all" },
              { label: "Pending Approval", value: "PENDING_APPROVAL" },
              { label: "Approved", value: "APPROVED" },
              { label: "Picking", value: "PICKING" },
              { label: "Verified", value: "VERIFIED" },
              { label: "Dispatched", value: "DISPATCHED" },
              { label: "Received", value: "RECEIVED" },
              { label: "Discrepancy", value: "DISCREPANCY" },
            ].map((status) => (
              <Button
                key={status.value}
                variant={statusFilter === status.value ? "default" : "outline"}
                size="sm"
                onClick={() => setStatusFilter(status.value)}
                className={
                  statusFilter === status.value
                    ? ""
                    : "border-border/70 text-muted-foreground hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
                }
              >
                {status.label}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="overflow-hidden border-border/50 bg-card shadow-sm">
        <CardHeader className="border-b border-border/50 bg-muted/35 pb-4">
          <CardTitle className="text-lg text-foreground">Transfer Orders Ledger</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y divide-border">
            {transfers.length === 0 && loadError ? (
              <div role="alert" className="flex flex-col items-center gap-3 py-16 text-center">
                <p className="text-sm font-medium text-destructive-strong">
                  Stock transfers could not be loaded.
                </p>
                <p className="text-xs text-slate-500">{loadError}</p>
                <Button type="button" size="sm" variant="outline" onClick={loadData}>
                  Try again
                </Button>
              </div>
            ) : transfers.length === 0 ? (
              <div className="text-center py-16 text-slate-500">
                <TruckIcon size={48} className="mx-auto mb-4 opacity-20 text-emerald-600" />
                <p className="font-medium text-slate-600">No transfer orders found</p>
                <p className="text-sm mt-1">Adjust your filters or create a new order.</p>
              </div>
            ) : (
              transfers.map((transfer) => {
                const isExpanded = expandedRow === transfer.id;
                const actions: Array<{ action: string; label: string }> =
                  transfer.availableActions || [];
                return (
                  <div key={transfer.id} className="transition-colors hover:bg-muted/30">
                    <div className="p-4 sm:p-5">
                      <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-12 md:items-center md:gap-4">
                        <div className="min-w-0 md:col-span-3">
                          <button
                            aria-expanded={isExpanded}
                            onClick={() => setExpandedRow(isExpanded ? null : transfer.id)}
                            className="flex items-center gap-1.5 font-bold text-foreground transition-colors hover:text-primary"
                          >
                            {isExpanded ? (
                              <ChevronUp size={16} className="shrink-0" />
                            ) : (
                              <ChevronDown size={16} className="shrink-0" />
                            )}
                            {transfer.documentId}
                          </button>
                          <p className="mt-1 pl-[22px] font-mono text-xs text-muted-foreground">
                            {new Date(transfer.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <div className="flex min-w-0 items-center gap-3 sm:gap-4 md:col-span-4 md:justify-center md:px-4">
                          <div className="min-w-0 flex-1 truncate md:text-right">
                            <p className="truncate font-semibold text-foreground">
                              {transfer.sourceWarehouse?.name}
                            </p>
                          </div>
                          <ArrowRight size={18} className="shrink-0 text-muted-foreground" />
                          <div className="min-w-0 flex-1 truncate">
                            <p className="truncate font-semibold text-foreground">
                              {transfer.destinationWarehouse?.name}
                            </p>
                          </div>
                        </div>
                        <div className="md:col-span-2">{getStatusBadge(transfer.status)}</div>
                        <div className="flex flex-wrap justify-start gap-2 md:col-span-3 md:justify-end">
                          {actions.map((a) => (
                            <Button
                              key={a.action}
                              size="sm"
                              disabled={submitting && a.action === "submit_draft"}
                              onClick={() => a.action === "submit_draft"
                                ? handleSubmitDraft(transfer.id)
                                : openModal(transfer, ACTION_TO_MODAL[a.action] || "approve")}
                            >
                              {submitting && a.action === "submit_draft" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                              {a.label}
                            </Button>
                          ))}
                        </div>
                      </div>
                    </div>
                    {isExpanded && <TransferTimeline transfer={transfer} />}
                  </div>
                );
              })
            )}
          </div>
        </CardContent>
      </Card>

      {/* Modals for each stage */}
      {activeTransfer && (
        <>
          <ApproveModal
            isOpen={showApproveModal}
            onClose={() => setShowApproveModal(false)}
            transfer={activeTransfer}
            onSuccess={loadData}
          />
          <StartPickingModal
            isOpen={showStartPickingModal}
            onClose={() => setShowStartPickingModal(false)}
            transfer={activeTransfer}
            onSuccess={loadData}
          />
          <CompletePickingModal
            isOpen={showCompletePickingModal}
            onClose={() => setShowCompletePickingModal(false)}
            transfer={activeTransfer}
            onSuccess={loadData}
          />
          <VerifyModal
            isOpen={showVerifyModal}
            onClose={() => setShowVerifyModal(false)}
            transfer={activeTransfer}
            onSuccess={loadData}
          />
          <DispatchModal
            isOpen={showDispatchModal}
            onClose={() => setShowDispatchModal(false)}
            transfer={activeTransfer}
            onSuccess={loadData}
            users={users}
            trucks={trucks}
          />
          <ReceiveModal
            isOpen={showReceiveModal}
            onClose={() => setShowReceiveModal(false)}
            transfer={activeTransfer}
            onSuccess={loadData}
          />
          <RaiseIssueModal
            isOpen={showRaiseIssueModal}
            onClose={() => setShowRaiseIssueModal(false)}
            transfer={activeTransfer}
            onSuccess={loadData}
          />
          <ResolveIssueModal
            isOpen={showResolveIssueModal}
            onClose={() => setShowResolveIssueModal(false)}
            transfer={activeTransfer}
            issue={activeIssue}
            onSuccess={loadData}
          />
        </>
      )}

      {/* New Transfer Modal */}
      <Dialog open={showNewTransfer} onOpenChange={setShowNewTransfer}>
        <DialogContent className="flex max-h-[90dvh] w-[calc(100vw-2rem)] max-w-3xl flex-col overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b border-border bg-card px-6 py-4">
            <DialogTitle className="flex items-center gap-2 text-xl text-foreground">
              <TruckIcon className="text-emerald-600" /> Request New Stock Transfer
            </DialogTitle>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overflow-x-hidden bg-background px-6 py-4">
            <div className="grid grid-cols-1 gap-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:grid-cols-2 sm:gap-6 sm:p-5">
              <div>
                <label className="mb-2 block text-sm font-semibold text-foreground">
                  Source Warehouse
                </label>
                <select
                  value={transferForm.sourceWarehouseId}
                  onChange={(e) => {
                    const sourceWarehouseId = e.target.value;
                    setTransferForm((current) => ({
                      ...current,
                      sourceWarehouseId,
                      destinationWarehouseId:
                        current.destinationWarehouseId === sourceWarehouseId
                          ? ""
                          : current.destinationWarehouseId,
                    }));
                  }}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-foreground outline-none transition-all focus:bg-card focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">Select origin location...</option>
                  {warehouses.map((wh) => (
                    <option key={wh.id} value={wh.id}>
                      {wh.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-2 block text-sm font-semibold text-foreground">
                  Destination Warehouse
                </label>
                <select
                  value={transferForm.destinationWarehouseId}
                  onChange={(e) =>
                    setTransferForm({ ...transferForm, destinationWarehouseId: e.target.value })
                  }
                  className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-foreground outline-none transition-all focus:bg-card focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">Select target location...</option>
                  {warehouses
                    .filter((wh) => wh.id !== transferForm.sourceWarehouseId)
                    .map((wh) => (
                      <option key={wh.id} value={wh.id}>
                        {wh.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5">
              <label className="mb-2 block text-sm font-semibold text-foreground">
                Transfer Items
              </label>
              <div className="mb-4 grid grid-cols-[minmax(0,1fr)_5rem] gap-3 sm:grid-cols-[minmax(0,1fr)_5rem_auto]">
                <div className="group relative min-w-0">
                  <Search
                    className="absolute left-3 top-1/2 transform -translate-y-1/2 text-slate-400 group-hover:text-emerald-500 transition-colors"
                    size={18}
                  />
                  <Input
                    placeholder="Search product name or SKU..."
                    value={itemSearch}
                    onChange={(e) => {
                      setItemSearch(e.target.value);
                      setSelectedProduct(null);
                    }}
                    className="h-11 min-w-0 border-border bg-background pl-10 text-foreground placeholder:text-muted-foreground focus-visible:ring-emerald-500"
                  />
                  {itemSearch && filteredProducts.length > 0 && (
                    <div className="absolute z-50 mt-2 max-h-60 w-full overflow-auto rounded-xl border border-border bg-popover py-2 text-popover-foreground shadow-xl">
                      {filteredProducts.slice(0, 10).map((product) => (
                        <div
                          key={product.id}
                          onClick={() => {
                            setSelectedProduct(product);
                            setItemSearch(product.name);
                          }}
                          className="flex cursor-pointer items-center justify-between px-4 py-2 transition-colors hover:bg-accent"
                        >
                          <div>
                            <p className="text-sm font-medium text-foreground">{product.name}</p>
                            <p className="mt-0.5 font-mono text-xs text-muted-foreground">{product.sku}</p>
                          </div>
                          <span className="rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                            Select
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <Input
                  type="number"
                  min="1"
                  value={itemQuantity}
                  onChange={(e) => setItemQuantity(parseInt(e.target.value) || 1)}
                  className="h-11 w-20 border-border bg-background font-semibold text-foreground focus-visible:ring-emerald-500"
                />
                <Button
                  onClick={addItemToTransfer}
                  disabled={!selectedProduct}
                  className="col-span-2 h-11 border border-emerald-200 bg-emerald-100 text-emerald-700 shadow-none hover:bg-emerald-200 hover:text-emerald-800 sm:col-span-1"
                >
                  <Plus size={18} className="mr-1" /> Add
                </Button>
              </div>
              {transferForm.items.length > 0 && (
                <div className="mt-4 overflow-hidden rounded-lg border border-border shadow-sm">
                  <Table>
                    <TableHeader className="bg-muted/60">
                      {pendingItemsTable.getHeaderGroups().map((headerGroup) => (
                          <TableRow key={headerGroup.id} className="border-border">
                          {headerGroup.headers.map((header) => (
                              <TableHead key={header.id} className="font-medium text-muted-foreground">
                              {header.isPlaceholder ? null : (
                                <pendingItemsTable.FlexRender header={header} />
                              )}
                            </TableHead>
                          ))}
                        </TableRow>
                      ))}
                    </TableHeader>
                    <TableBody>
                      {pendingItemsTable.getPrePaginatedRowModel().rows.map((row) => (
                        <TableRow
                          key={row.id}
                          className="border-border bg-card hover:bg-muted/40"
                        >
                          {row.getVisibleCells().map((cell) => (
                            <TableCell key={cell.id}>
                              <pendingItemsTable.FlexRender cell={cell} />
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5">
              <label className="mb-2 block text-sm font-semibold text-foreground">Notes</label>
              <Input
                placeholder="Optional notes for this transfer"
                value={transferForm.notes}
                onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })}
              />
            </div>
          </div>
          <div className="flex shrink-0 gap-3 border-t border-border bg-card px-6 py-4">
            <Button
              variant="outline"
              onClick={() => setShowNewTransfer(false)}
              className="flex-1"
            >
              Cancel
            </Button>
            <Button
              onClick={() => handleRequestTransfer(false)}
              disabled={submitting || transferForm.items.length === 0}
              className="flex-1 bg-emerald-600 text-white shadow-md shadow-emerald-950/10 hover:bg-emerald-700"
            >
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Request Transfer
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Modal Components
function ApproveModal({ isOpen, onClose, transfer, onSuccess }: any) {
  const { token } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [notes, setNotes] = useState("");

  const handleSubmit = async () => {
    try {
      setSubmitting(true);
      const result = await warehouseService.approveTransfer(transfer.id, { notes }, token!);
      if ((result as any)?.warning) {
        toast.warning((result as any).warning);
      }
      toast.success("Transfer approved");
      onSuccess();
      onClose();
    } catch (error: any) {
      toast.error(error.message || "Failed to approve transfer");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Approve Transfer {transfer.documentId}</DialogTitle>
        </DialogHeader>
        <div className="py-4">
          <p>
            Are you sure you want to approve this transfer? This will reserve the stock at the
            source warehouse.
          </p>
          <Input
            className="mt-4"
            placeholder="Optional notes..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Approve
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function StartPickingModal({ isOpen, onClose, transfer, onSuccess }: any) {
  const { token } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [notes, setNotes] = useState("");

  const handleSubmit = async () => {
    try {
      setSubmitting(true);
      await warehouseService.startPicking(transfer.id, { notes }, token!);
      toast.success("Picking started");
      onSuccess();
      onClose();
    } catch (error: any) {
      toast.error(error.message || "Failed to start picking");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Start Picking {transfer.documentId}</DialogTitle>
        </DialogHeader>
        <div className="py-4">
          <p className="text-sm text-slate-600">
            This claims the pick task for this transfer. Nothing leaves the warehouse yet — you'll
            record what was actually pulled once picking is done.
          </p>
          <Input
            className="mt-4"
            placeholder="Optional notes..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Start Picking
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CompletePickingModal({ isOpen, onClose, transfer, onSuccess }: any) {
  const { token } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState<any>({ items: [], notes: "" });

  useEffect(() => {
    if (transfer) {
      setForm({
        items: transfer.items.map((i: any) => ({
          productId: i.productId,
          productName: i.product?.name || i.productId,
          requested_qty: i.requested_qty,
          picked_qty: i.pickedQty ?? i.requested_qty,
        })),
        notes: "",
      });
    }
  }, [transfer]);

  const handleQtyChange = (productId: string, value: number) => {
    setForm((prev: any) => ({
      ...prev,
      items: prev.items.map((i: any) =>
        i.productId === productId
          ? { ...i, picked_qty: Math.max(0, Math.min(value, i.requested_qty)) }
          : i
      ),
    }));
  };

  const hasShortPick = form.items.some((i: any) => i.picked_qty < i.requested_qty);

  const handleSubmit = async () => {
    try {
      setSubmitting(true);
      await warehouseService.completePicking(
        transfer.id,
        {
          items: form.items.map((i: any) => ({ productId: i.productId, picked_qty: i.picked_qty })),
          notes: form.notes,
        },
        token!
      );
      toast.success("Picking completed — ready for verification");
      onSuccess();
      onClose();
    } catch (error: any) {
      toast.error(error.message || "Failed to complete picking");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Complete Picking — {transfer.documentId}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">
              Picked Quantities{" "}
              {hasShortPick && (
                <span className="text-amber-600 font-normal">
                  (short pick — verifier will see this)
                </span>
              )}
            </label>
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              {/* Excluded from the shadcn/TanStack table migration: "Picked" is an
                                editable Input bound directly to this row's array index/productId
                                (same editable field-array pattern as CartTable.tsx /
                                DocumentItemTable.tsx), so it stays a raw <table>. */}
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                  <tr>
                    <th className="px-4 py-2 font-medium">Product</th>
                    <th className="px-4 py-2 font-medium text-right">Requested</th>
                    <th className="px-4 py-2 font-medium text-right w-28">Picked</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {form.items.map((item: any) => (
                    <tr key={item.productId} className="bg-white">
                      <td className="px-4 py-2">{item.productName}</td>
                      <td className="px-4 py-2 text-right text-slate-500">{item.requested_qty}</td>
                      <td className="px-4 py-2 text-right">
                        <Input
                          type="number"
                          min={0}
                          max={item.requested_qty}
                          value={item.picked_qty}
                          onChange={(e) =>
                            handleQtyChange(item.productId, parseInt(e.target.value) || 0)
                          }
                          className="h-8 text-right"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <Input
            placeholder="Optional notes..."
            value={form.notes}
            onChange={(e) => setForm((p: any) => ({ ...p, notes: e.target.value }))}
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Mark Ready for Verification
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function VerifyModal({ isOpen, onClose, transfer, onSuccess }: any) {
  const { token } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [notes, setNotes] = useState("");
  const [sorting, setSorting] = useState<SortingState>([]);

  const verifyTable = useTable({
    features: tableFeaturesConfig,
    data: transfer.items || [],
    columns: verifyItemColumns,
    onSortingChange: setSorting,
    state: { sorting },
  });

  const handleSubmit = async () => {
    try {
      setSubmitting(true);
      const result = await warehouseService.verifyTransfer(transfer.id, { notes }, token!);
      if ((result as any)?.warning) {
        toast.warning((result as any).warning);
      }
      toast.success("Transfer verified — ready to dispatch");
      onSuccess();
      onClose();
    } catch (error: any) {
      toast.error(error.message || "Failed to verify transfer");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Verify Picked Items — {transfer.documentId}</DialogTitle>
        </DialogHeader>
        <div className="py-2">
          <p className="text-sm text-slate-600 mb-3">
            Confirm the picked quantities below match what's physically staged before this moves on
            to dispatch.
          </p>
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <Table>
              <TableHeader>
                {verifyTable.getHeaderGroups().map((headerGroup) => (
                  <TableRow key={headerGroup.id} className="bg-slate-50 border-slate-200">
                    {headerGroup.headers.map((header) => (
                      <TableHead key={header.id} className="text-slate-600 font-medium">
                        {header.isPlaceholder ? null : <verifyTable.FlexRender header={header} />}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {verifyTable.getPrePaginatedRowModel().rows.map((row) => (
                  <TableRow key={row.id} className="bg-white border-slate-100">
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id}>
                        <verifyTable.FlexRender cell={cell} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Input
            className="mt-4"
            placeholder="Optional notes..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Verify
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DispatchModal({ isOpen, onClose, transfer, onSuccess, users, trucks }: any) {
  const { token } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState<any>({
    items: [],
    dispatchMode: "TRUCK",
    driverId: "",
    truckId: "",
    vehicleRegistration: "",
  });

  useEffect(() => {
    if (transfer) {
      setForm({
        items: transfer.items.map((i: any) => ({
          productId: i.productId,
          productName: i.product?.name || i.productId,
          requested_qty: i.requested_qty,
          dispatched_qty: i.requested_qty,
        })),
        dispatchMode: "TRUCK",
        driverId: "",
        truckId: "",
        vehicleRegistration: "",
      });
    }
  }, [transfer]);

  const handleItemQtyChange = (productId: string, value: number) => {
    setForm((prev: any) => ({
      ...prev,
      items: prev.items.map((i: any) =>
        i.productId === productId
          ? { ...i, dispatched_qty: Math.max(0, Math.min(value, i.requested_qty)) }
          : i
      ),
    }));
  };

  const handleTruckSelect = (truckId: string) => {
    const truck = (trucks || []).find((t: any) => t.id === truckId);
    setForm((prev: any) => ({
      ...prev,
      truckId,
      vehicleRegistration: truck ? truck.registration : prev.vehicleRegistration,
    }));
  };

  const handleSubmit = async () => {
    if (!form.driverId) {
      toast.error("Please select a driver");
      return;
    }
    if (!form.truckId && !form.vehicleRegistration) {
      toast.error(
        form.dispatchMode === "RIDER"
          ? "Please enter the rider's vehicle registration"
          : "Please select a truck or enter a vehicle registration"
      );
      return;
    }
    if (form.items.every((i: any) => i.dispatched_qty <= 0)) {
      toast.error("At least one item must have a dispatched quantity greater than zero");
      return;
    }
    try {
      setSubmitting(true);
      const payload: DispatchStockTransferPayload = {
        items: form.items
          .filter((i: any) => i.dispatched_qty > 0)
          .map((i: any) => ({ productId: i.productId, dispatched_qty: i.dispatched_qty })),
        dispatchMode: form.dispatchMode,
        driverId: form.driverId,
        truckId: form.dispatchMode === "TRUCK" ? form.truckId || undefined : undefined,
        vehicleRegistration: form.vehicleRegistration || undefined,
      };
      await warehouseService.dispatchTransfer(transfer.id, payload, token!);
      toast.success("Transfer dispatched");
      onSuccess();
      onClose();
    } catch (error: any) {
      toast.error(error.message || "Failed to dispatch transfer");
    } finally {
      setSubmitting(false);
    }
  };

  const isPartial = form.items.some((i: any) => i.dispatched_qty < i.requested_qty);

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Dispatch Transfer {transfer.documentId}</DialogTitle>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Dispatch mode toggle */}
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">Dispatch Mode</label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setForm((p: any) => ({ ...p, dispatchMode: "TRUCK", truckId: "" }))}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg border text-sm font-medium transition-colors ${form.dispatchMode === "TRUCK" ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}
              >
                <TruckIcon size={16} /> Truck
              </button>
              <button
                type="button"
                onClick={() =>
                  setForm((p: any) => ({
                    ...p,
                    dispatchMode: "RIDER",
                    truckId: "",
                    vehicleRegistration: "",
                  }))
                }
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg border text-sm font-medium transition-colors ${form.dispatchMode === "RIDER" ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}
              >
                <Package size={16} /> Rider
              </button>
            </div>
          </div>

          {/* Driver select */}
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">Driver</label>
            <select
              value={form.driverId}
              onChange={(e) => setForm((p: any) => ({ ...p, driverId: e.target.value }))}
              className="w-full px-3 py-2.5 border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
            >
              <option value="">Select driver...</option>
              {(users || [])
                .filter((u: any) => u.isActive !== false)
                .map((u: any) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
            </select>
          </div>

          {/* Truck select (TRUCK mode only) */}
          {form.dispatchMode === "TRUCK" && (
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">Truck</label>
              <select
                value={form.truckId}
                onChange={(e) => handleTruckSelect(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
              >
                <option value="">Select truck (or enter registration below)...</option>
                {(trucks || [])
                  .filter((t: any) => t.isActive !== false)
                  .map((t: any) => (
                    <option key={t.id} value={t.id}>
                      {t.registration} — {t.model}
                    </option>
                  ))}
              </select>
            </div>
          )}

          {/* Vehicle registration */}
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">
              Vehicle Registration{" "}
              {form.dispatchMode === "RIDER" && <span className="text-red-500">*</span>}
            </label>
            <Input
              placeholder={
                form.dispatchMode === "RIDER"
                  ? "e.g. KMEA 123B (motorbike plate)"
                  : "Auto-filled from selected truck, or enter manually"
              }
              value={form.vehicleRegistration}
              onChange={(e) => setForm((p: any) => ({ ...p, vehicleRegistration: e.target.value }))}
            />
          </div>

          {/* Items with editable dispatched quantity */}
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">
              Items to Dispatch{" "}
              {isPartial && <span className="text-amber-600 font-normal">(partial dispatch)</span>}
            </label>
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              {/* Excluded from the shadcn/TanStack table migration: "Dispatching" is
                                an editable Input bound directly to this row's array index/productId
                                (same editable field-array pattern as CartTable.tsx /
                                DocumentItemTable.tsx), so it stays a raw <table>. */}
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                  <tr>
                    <th className="px-4 py-2 font-medium">Product</th>
                    <th className="px-4 py-2 font-medium text-right">Requested</th>
                    <th className="px-4 py-2 font-medium text-right w-28">Dispatching</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {form.items.map((item: any) => (
                    <tr key={item.productId} className="bg-white">
                      <td className="px-4 py-2">{item.productName}</td>
                      <td className="px-4 py-2 text-right text-slate-500">{item.requested_qty}</td>
                      <td className="px-4 py-2 text-right">
                        <Input
                          type="number"
                          min={0}
                          max={item.requested_qty}
                          value={item.dispatched_qty}
                          onChange={(e) =>
                            handleItemQtyChange(item.productId, parseInt(e.target.value) || 0)
                          }
                          className="h-8 text-right"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Dispatch
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ReceiveModal({ isOpen, onClose, transfer, onSuccess }: any) {
  const { token } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState<any>({ items: [], notes: "" });

  useEffect(() => {
    if (transfer) {
      setForm({
        items: transfer.items.map((i: any) => ({
          productId: i.productId,
          productName: i.product?.name || i.productId,
          sku: i.product?.sku,
          dispatched_qty: i.dispatched_qty,
          received_qty: i.dispatched_qty,
          damaged_qty: 0,
        })),
        notes: "",
      });
    }
  }, [transfer]);

  const handleItemChange = (
    productId: string,
    field: "received_qty" | "damaged_qty",
    value: number
  ) => {
    setForm((prev: any) => ({
      ...prev,
      items: prev.items.map((i: any) => (i.productId === productId ? { ...i, [field]: value } : i)),
    }));
  };

  // Negative or fractional quantities cannot be received
  const badQty = form.items.some(
    (i: any) =>
      !Number.isInteger(i.received_qty) ||
      !Number.isInteger(i.damaged_qty) ||
      i.received_qty < 0 ||
      i.damaged_qty < 0,
  );
  // Received plus damaged should add up to what was sent; if not, it becomes a discrepancy
  const mismatch = form.items.some(
    (i: any) =>
      i.dispatched_qty != null && i.received_qty + i.damaged_qty !== i.dispatched_qty,
  );

  const handleSubmit = async () => {
    if (badQty) return;
    try {
      setSubmitting(true);
      await warehouseService.receiveTransfer(
        transfer.id,
        {
          items: form.items.map((i: any) => ({
            productId: i.productId,
            received_qty: i.received_qty,
            damaged_qty: i.damaged_qty,
          })),
          notes: form.notes,
        },
        token!
      );
      toast.success("Transfer received");
      onSuccess();
      onClose();
    } catch (error: any) {
      toast.error(error.message || "Failed to receive transfer");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Receive Transfer {transfer.documentId}</DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-3 gap-2 px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
          <span>Product</span>
          <span>Received</span>
          <span>Damaged</span>
        </div>
        <div>
          {form.items.map((item: any) => (
            <div key={item.productId} className="grid grid-cols-3 gap-2 items-center">
              <div>
                <p className="text-sm font-medium text-slate-900">{item.productName}</p>
                <p className="text-xs text-slate-500">
                  {item.sku ? `${item.sku} · ` : ""}Dispatched: {item.dispatched_qty ?? "—"}
                </p>
              </div>
              <Input
                type="number"
                min={0}
                aria-label={`${item.productName} received`}
                value={item.received_qty}
                onChange={(e) => handleItemChange(item.productId, "received_qty", +e.target.value)}
              />
              <Input
                type="number"
                min={0}
                aria-label={`${item.productName} damaged`}
                value={item.damaged_qty}
                onChange={(e) => handleItemChange(item.productId, "damaged_qty", +e.target.value)}
              />
            </div>
          ))}
        </div>
        {badQty && (
          <p role="alert" className="text-sm text-destructive">
            Quantities must be whole numbers, zero or more.
          </p>
        )}
        {!badQty && mismatch && (
          <p className="text-sm text-warning-strong">
            Received plus damaged does not match what was dispatched, so this transfer will be
            flagged as a discrepancy.
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={submitting || badQty}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Receive
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Roadmap/timeline view for a single transfer — who requested it, who
// approved it, how/by whom it was dispatched, and who received it. All of
// this data already exists on the transfer object returned by the backend
// (createdBy, approvedBy, driver/truck/dispatchMode/vehicleRegistration,
// receivedBy) — this just renders it instead of leaving it invisible.
function TransferTimeline({ transfer }: { transfer: any }) {
  const { token } = useAuth();
  const [showAuditLogs, setShowAuditLogs] = useState(false);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([]);

  const timelineTable = useTable({
    features: tableFeaturesConfig,
    data: transfer.items || [],
    columns: timelineItemColumns,
    onSortingChange: setSorting,
    state: { sorting },
  });

  const loadAuditLogs = async () => {
    if (!showAuditLogs && auditLogs.length === 0) {
      try {
        setLoadingLogs(true);
        const data = await warehouseService.getTransferAuditLogs(transfer.id, token!);
        setAuditLogs(data || []);
      } catch (error) {
        toast.error("Failed to load audit logs");
      } finally {
        setLoadingLogs(false);
      }
    }
    setShowAuditLogs(!showAuditLogs);
  };
  const steps = [
    {
      key: "requested",
      label: "Requested",
      done: true,
      actor: transfer.createdBy?.name,
      at: transfer.createdAt,
      detail: null as string | null,
    },
    {
      key: "approved",
      label: "Approved",
      done: !!transfer.approvedAt,
      actor: transfer.approvedBy?.name,
      at: transfer.approvedAt,
      detail: null as string | null,
    },
    {
      key: "picking",
      label: transfer.pickingCompletedAt ? "Picked" : "Picking",
      done: !!transfer.pickingCompletedAt,
      actor: transfer.pickedBy?.name,
      at: transfer.pickingCompletedAt,
      detail: null as string | null,
    },
    {
      key: "verified",
      label: "Verified",
      done: !!transfer.verifiedAt,
      actor: transfer.verifiedBy?.name,
      at: transfer.verifiedAt,
      detail: null as string | null,
    },
    {
      key: "dispatched",
      label: "Dispatched",
      done: !!transfer.dispatchedAt,
      actor: transfer.driver?.name,
      at: transfer.dispatchedAt,
      detail: transfer.dispatchedAt
        ? `${transfer.dispatchMode === "RIDER" ? "Rider" : "Truck"}${transfer.vehicleRegistration ? ` • ${transfer.vehicleRegistration}` : ""}${transfer.truck?.model ? ` (${transfer.truck.model})` : ""}`
        : null,
    },
    {
      key: "received",
      label: transfer.status === "PARTIALLY_RECEIVED" ? "Partially Received" : "Received",
      done: !!transfer.receivedAt,
      actor: transfer.receivedBy?.name,
      at: transfer.receivedAt,
      detail:
        transfer.status === "DISCREPANCY"
          ? "Discrepancy flagged — dispatched vs. received quantities didn't match"
          : null,
    },
  ];

  return (
    <div className="px-5 pb-5 pt-1 bg-slate-50/70 border-t border-slate-100">
      <div className="mb-5 mt-4 grid grid-cols-2 gap-4 md:grid-cols-6">
        {steps.map((step, idx) => (
          <div key={step.key} className="relative">
            <div className="flex items-center gap-2 mb-1">
              <div
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${step.done ? "bg-emerald-500" : "bg-slate-300"}`}
              />
              <p
                className={`text-xs font-semibold ${step.done ? "text-slate-800" : "text-slate-400"}`}
              >
                {step.label}
              </p>
            </div>
            {step.done ? (
              <div className="pl-[18px]">
                {step.actor && <p className="text-sm text-slate-700">{step.actor}</p>}
                {step.at && (
                  <p className="text-xs text-slate-500 font-mono">
                    {new Date(step.at).toLocaleString()}
                  </p>
                )}
                {step.detail && <p className="text-xs text-slate-500 mt-0.5">{step.detail}</p>}
              </div>
            ) : (
              <p className="pl-[18px] text-xs text-slate-400">Pending</p>
            )}
            {idx < steps.length - 1 && (
              <div className="hidden md:block absolute top-1 left-full w-4 h-px bg-slate-200 -translate-x-2" />
            )}
          </div>
        ))}
      </div>

      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <Table>
          <TableHeader>
            {timelineTable.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="bg-slate-50 border-slate-200">
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id} className="text-slate-600 font-medium">
                    {header.isPlaceholder ? null : <timelineTable.FlexRender header={header} />}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {timelineTable.getPrePaginatedRowModel().rows.map((row) => (
              <TableRow key={row.id} className="bg-white border-slate-100">
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id}>
                    <timelineTable.FlexRender cell={cell} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="flex justify-between items-center mt-3">
        {transfer.notes ? (
          <p className="text-xs text-slate-500">
            <span className="font-semibold">Notes:</span> {transfer.notes}
          </p>
        ) : (
          <div />
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={loadAuditLogs}
          className="text-xs text-slate-600 hover:text-emerald-700 hover:bg-emerald-50"
        >
          {showAuditLogs ? "Hide Compliance Audit Trail" : "View Compliance Audit Trail"}
        </Button>
      </div>

      {showAuditLogs && (
        <div className="mt-3 bg-slate-900 text-slate-100 rounded-lg p-4 font-mono text-xs space-y-2">
          <p className="font-bold text-emerald-400 uppercase tracking-wider mb-2">
            System audit log
          </p>
          {loadingLogs ? (
            <div className="flex items-center gap-2 text-slate-400">
              <Loader2 className="animate-spin" size={14} /> Loading audit trail...
            </div>
          ) : auditLogs.length === 0 ? (
            <p className="text-slate-400">No audit log entries recorded for this transfer yet.</p>
          ) : (
            auditLogs.map((log: any) => (
              <div key={log.id} className="border-b border-slate-800 pb-2 last:border-0 last:pb-0">
                <div className="flex justify-between text-slate-400">
                  <span className="text-emerald-400 font-semibold">
                    {log.changes?.event || log.action}
                  </span>
                  <span>{new Date(log.timestamp).toLocaleString()}</span>
                </div>
                <p className="text-slate-300 mt-0.5">
                  User: {log.user?.name || log.userId || "System"}
                </p>
                {log.changes && (
                  <pre className="text-[11px] text-slate-400 bg-slate-950 p-2 rounded mt-1 overflow-x-auto">
                    {JSON.stringify(log.changes, null, 2)}
                  </pre>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Transfer Issues section */}
      {transfer.issues && transfer.issues.length > 0 && (
        <div className="mt-4 bg-amber-50/60 border border-amber-200 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-amber-900 uppercase tracking-wider flex items-center gap-1.5">
              <AlertTriangle size={14} className="text-amber-600" />
              Transfer Issues & Disputes ({transfer.issues.length})
            </h4>
          </div>
          <div className="divide-y divide-amber-200/60">
            {transfer.issues.map((issue: any) => (
              <div
                key={issue.id}
                className="pt-2.5 pb-2.5 first:pt-0 last:pb-0 flex flex-col md:flex-row justify-between items-start md:items-center gap-2"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold uppercase ${
                        issue.status === "OPEN"
                          ? "bg-red-100 text-red-800 border border-red-200"
                          : issue.status === "RESOLVED"
                            ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                            : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {issue.status}
                    </span>
                    <span className="font-semibold text-xs text-slate-800 capitalize">
                      {issue.category.replace(/_/g, " ")}
                    </span>
                    {issue.raisedBy?.name && (
                      <span className="text-xs text-slate-500">
                        • Raised by {issue.raisedBy.name}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-700 mt-1">{issue.description}</p>
                  {issue.resolution && (
                    <div className="mt-1.5 pl-2 border-l-2 border-emerald-400 text-xs text-slate-600">
                      <span className="font-semibold text-emerald-800">Resolution:</span>{" "}
                      {issue.resolution}
                      {issue.resolvedBy?.name && (
                        <span className="text-slate-500"> (by {issue.resolvedBy.name})</span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function RaiseIssueModal({ isOpen, onClose, transfer, onSuccess }: any) {
  const { token } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [category, setCategory] = useState<
    "quantity_variance" | "damage" | "lost_in_transit" | "wrong_item" | "other"
  >("quantity_variance");
  const [description, setDescription] = useState("");

  const handleSubmit = async () => {
    if (!description.trim()) {
      toast.error("Please provide a description of the issue");
      return;
    }
    try {
      setSubmitting(true);
      await warehouseService.raiseIssue(transfer.id, { category, description }, token!);
      toast.success("Transfer issue raised successfully");
      onSuccess();
      onClose();
      setDescription("");
    } catch (error: any) {
      toast.error(error.message || "Failed to raise issue");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-700">
            <AlertTriangle size={20} /> Raise Transfer Dispute / Issue — {transfer?.documentId}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-3">
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1.5">
              Issue Category
            </label>
            <select
              value={category}
              onChange={(e: any) => setCategory(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:ring-2 focus:ring-emerald-500 outline-none text-sm"
            >
              <option value="quantity_variance">Quantity Variance (Missing Units)</option>
              <option value="damage">Damaged Stock</option>
              <option value="lost_in_transit">Lost in Transit</option>
              <option value="wrong_item">Wrong Item Delivered</option>
              <option value="other">Other Issue</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1.5">
              Detailed Description
            </label>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain the discrepancy or physical damage found..."
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:ring-2 focus:ring-emerald-500 outline-none text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={submitting}
            className="bg-amber-600 hover:bg-amber-700 text-white"
          >
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Submit Issue
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ResolveIssueModal({ isOpen, onClose, transfer, issue, onSuccess }: any) {
  const { token } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<"RESOLVED" | "DISMISSED">("RESOLVED");
  const [resolution, setResolution] = useState("");

  const handleSubmit = async () => {
    const targetIssueId = issue?.id || transfer?.issues?.[0]?.id;
    if (!targetIssueId) {
      toast.error("No issue selected for resolution");
      return;
    }
    if (!resolution.trim()) {
      toast.error("Please provide resolution notes");
      return;
    }
    try {
      setSubmitting(true);
      await warehouseService.resolveIssue(targetIssueId, { status, resolution }, token!);
      toast.success(`Issue marked as ${status.toLowerCase()}`);
      onSuccess();
      onClose();
      setResolution("");
    } catch (error: any) {
      toast.error(error.message || "Failed to resolve issue");
    } finally {
      setSubmitting(false);
    }
  };

  const targetIssue = issue || transfer?.issues?.[0];

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-emerald-700">
            <CheckCircle size={20} /> Resolve Transfer Issue — {transfer?.documentId}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-3">
          {targetIssue && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900 space-y-1">
              <p className="font-semibold">Issue ({targetIssue.category.replace(/_/g, " ")})</p>
              <p>{targetIssue.description}</p>
              {targetIssue.raisedBy && (
                <p className="text-amber-700">Raised by: {targetIssue.raisedBy.name}</p>
              )}
            </div>
          )}
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1.5">Action</label>
            <select
              value={status}
              onChange={(e: any) => setStatus(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:ring-2 focus:ring-emerald-500 outline-none text-sm"
            >
              <option value="RESOLVED">Resolve (Restock/Adjustment Accepted)</option>
              <option value="DISMISSED">Dismiss (False Alarm / Dispute Rejected)</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1.5">
              Resolution Notes
            </label>
            <textarea
              rows={3}
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
              placeholder="Detail how this issue was resolved or investigated..."
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:ring-2 focus:ring-emerald-500 outline-none text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={submitting}
            className="bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Confirm Resolution
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
