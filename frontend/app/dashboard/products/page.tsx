"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertCircle,
  AlertTriangle,
  Boxes,
  Building2,
  Download,
  Package,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Upload,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MetricCard, MetricGrid, PageShell } from "@/components/ui/page-shell";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useHasPermission } from "@/hooks/use-permissions";
import { useInventory } from "@/hooks/use-inventory";
import { deleteProduct, restoreProduct, type Product } from "@/lib/api/inventory.api";
import { AddProductDialog } from "../inventory/components/add-product-dialog";
import { AdjustStockModal } from "../inventory/components/adjust-stock-modal";
import { CategoryManagementDialog } from "../inventory/components/category-management-dialog";
import { ImportProductsDialog } from "../inventory/components/import-products-dialog";
import { InventoryTable } from "../inventory/components/inventory-table";

type StockLevelStatus = "in_stock" | "low_stock" | "out_of_stock";

interface TableProductRow {
  id: string;
  itemCode: string;
  name: string;
  category: string;
  currentStock: number;
  minStock: number;
  maxStock: number;
  unit: string;
  costPrice: number;
  sellingPrice: number;
  lastRestocked: string;
  status: StockLevelStatus;
  branch: string;
  _raw: Product;
}

export default function ProductsPage() {
  const {
    products,
    pagination,
    isLoading,
    error,
    filters,
    categories,
    branches,
    setSearch,
    setCategory,
    setBranch,
    setStatus,
    setStockedHere,
    setShowInactive,
    setSort,
    goToPage,
    refresh,
    exportData,
  } = useInventory();

  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [stockAdjustProduct, setStockAdjustProduct] = useState<TableProductRow | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<TableProductRow | null>(null);
  const [isCategoryDialogOpen, setIsCategoryDialogOpen] = useState(false);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);
  const { hasPermission } = useHasPermission();
  const canManageProducts = hasPermission("inventory.product.manage");
  const canAdjustStock = hasPermission("inventory.stock.adjust");

  const confirmDeactivate = async () => {
    if (!deactivateTarget) return;
    const item = deactivateTarget;
    setDeactivateTarget(null);
    try {
      await deleteProduct(item.id);
      toast.success(`${item.name} deactivated`);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not deactivate the product");
    }
  };

  const handleRestore = async (item: { id: string; name: string }) => {
    try {
      await restoreProduct(item.id);
      toast.success(`${item.name} restored`);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not restore the product");
    }
  };

  const getBranchInventoryData = (product: Product) => {
    if (filters.branchId && product.branchInventory) {
      const branchInv = product.branchInventory.find((bi) => bi.branchId === filters.branchId);
      if (branchInv) {
        const branchStatus: StockLevelStatus =
          branchInv.quantity === 0
            ? "out_of_stock"
            : branchInv.quantity <= (branchInv.reorder_level ?? 0)
              ? "low_stock"
              : "in_stock";
        return {
          quantity: branchInv.quantity,
          reorder_level: branchInv.reorder_level,
          reorder_quantity: (branchInv.reorder_level ?? 0) + (branchInv.reorder_quantity ?? 0),
          branch: branchInv.branch?.name || "Unassigned",
          status: branchStatus,
        };
      }
      return {
        quantity: 0,
        reorder_level: 10,
        reorder_quantity: 20,
        branch: "No Inventory",
        status: "out_of_stock" as StockLevelStatus,
      };
    }

    if (product.branchInventory && product.branchInventory.length > 0) {
      const totalQty = product.branchInventory.reduce((sum, bi) => sum + (bi.quantity || 0), 0);
      const anyBranchLow = product.branchInventory.some(
        (bi) => (bi.quantity || 0) <= (bi.reorder_level ?? 0),
      );
      const totalReorder = product.branchInventory.reduce(
        (sum, bi) => sum + (bi.reorder_level ?? 0),
        0,
      );
      const totalTarget = product.branchInventory.reduce(
        (sum, bi) => sum + (bi.reorder_level ?? 0) + (bi.reorder_quantity ?? 0),
        0,
      );
      const status: StockLevelStatus =
        totalQty === 0 ? "out_of_stock" : anyBranchLow ? "low_stock" : "in_stock";
      return {
        quantity: totalQty,
        reorder_level: totalReorder,
        reorder_quantity: totalTarget,
        branch: "All Branches",
        status,
      };
    }

    return {
      quantity: 0,
      reorder_level: 10,
      reorder_quantity: 20,
      branch: "Unassigned",
      status: "out_of_stock" as StockLevelStatus,
    };
  };

  const transformedProducts: TableProductRow[] = products.map((product) => {
    const branchInv = getBranchInventoryData(product);
    return {
      id: product.id,
      itemCode: product.sku,
      name: product.name,
      category: product.category || "Uncategorized",
      currentStock: branchInv.quantity,
      minStock: branchInv.reorder_level,
      maxStock: branchInv.reorder_quantity,
      unit: product.unit_of_measurement,
      costPrice: product.cost_price,
      sellingPrice: product.unit_price,
      status: branchInv.status,
      lastRestocked: product.updatedAt,
      branch: branchInv.branch,
      _raw: product,
    };
  });

  const viewStats = useMemo(() => {
    const lowStock = transformedProducts.filter((p) => p.status === "low_stock").length;
    const outOfStock = transformedProducts.filter((p) => p.status === "out_of_stock").length;
    return { lowStock, outOfStock };
  }, [transformedProducts]);

  return (
    <PageShell
      icon={Package}
      breadcrumb="Inventory / Catalogue"
      title="Product Catalogue"
      description="Manage master SKUs, category hierarchies, pricing, and branch inventory levels."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={refresh} disabled={isLoading}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={exportData}>
            <Download className="mr-1.5 h-4 w-4" />
            Export
          </Button>
          {canManageProducts && (
            <>
              <Button variant="outline" size="sm" onClick={() => setIsImportDialogOpen(true)}>
                <Upload className="mr-1.5 h-4 w-4" />
                Import
              </Button>
              <Button variant="outline" size="sm" onClick={() => setIsCategoryDialogOpen(true)}>
                <SlidersHorizontal className="mr-1.5 h-4 w-4" />
                Categories
              </Button>
              <Button size="sm" onClick={() => setIsAddDialogOpen(true)}>
                <Plus className="mr-1.5 h-4 w-4" />
                Add Product
              </Button>
            </>
          )}
        </div>
      }
    >
      <MetricGrid>
        <MetricCard
          title="Catalog SKUs"
          value={(pagination.total ?? products.length).toLocaleString()}
          detail={`${categories.length} active categor${categories.length === 1 ? "y" : "ies"}`}
          icon={Package}
        />
        <MetricCard
          title="Low stock (page)"
          value={String(viewStats.lowStock)}
          detail="At or below reorder point"
          tone={viewStats.lowStock > 0 ? "warn" : "good"}
          icon={AlertTriangle}
        />
        <MetricCard
          title="Out of stock (page)"
          value={String(viewStats.outOfStock)}
          detail="Depleted in current view"
          tone={viewStats.outOfStock > 0 ? "bad" : "good"}
          icon={Boxes}
        />
        <MetricCard
          title="Active branches"
          value={String(branches.length)}
          detail={filters.branchId ? "Scoped to selected branch" : "Aggregated across all branches"}
          tone="info"
          icon={Building2}
        />
      </MetricGrid>

      {error && (
        <Alert className="border-destructive-border bg-destructive-muted text-destructive-strong">
          <AlertCircle className="h-4 w-4 text-destructive-strong" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Search & Filters */}
      <Card className="border-border bg-card shadow-sm">
        <CardContent className="p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search name, SKU, barcode, category…"
                value={filters.search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Select
                value={filters.branchId || "ALL"}
                onValueChange={(v) => setBranch(v === "ALL" ? "" : v)}
              >
                <SelectTrigger className="w-44" aria-label="Filter by branch">
                  <SelectValue placeholder="All branches" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All branches</SelectItem>
                  {branches.map((branch) => (
                    <SelectItem key={branch.id} value={branch.id}>
                      {branch.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={filters.category || "all"} onValueChange={setCategory}>
                <SelectTrigger className="w-44" aria-label="Filter by category">
                  <SelectValue placeholder="All Categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {categories.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {cat}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={filters.status || "all"} onValueChange={setStatus}>
                <SelectTrigger className="w-36" aria-label="Filter by status">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                  <SelectItem value="discontinued">Discontinued</SelectItem>
                </SelectContent>
              </Select>

              <Button
                type="button"
                size="sm"
                variant={filters.showInactive ? "default" : "outline"}
                onClick={() => setShowInactive(!filters.showInactive)}
              >
                {filters.showInactive ? "Showing deactivated" : "Show deactivated"}
              </Button>

              {filters.branchId && (
                <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border bg-muted/30 px-3 py-1.5 text-sm text-foreground">
                  <Switch
                    checked={!!filters.stockedHere}
                    onCheckedChange={(checked) => setStockedHere(checked)}
                  />
                  <span>Stocked here only</span>
                </label>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Products Table */}
      <Card className="overflow-hidden border-border bg-card shadow-sm [&_[data-slot=table-container]]:rounded-none [&_[data-slot=table-container]]:border-0 [&_[data-slot=table-container]]:shadow-none">
        <InventoryTable
          items={transformedProducts}
          isLoading={isLoading}
          pagination={pagination}
          onSort={setSort}
          onPageChange={goToPage}
          onEdit={
            canManageProducts
              ? (item) => setEditingProduct((item as TableProductRow)._raw)
              : undefined
          }
          onAdjustStock={
            canAdjustStock
              ? (item) => setStockAdjustProduct(item as TableProductRow)
              : undefined
          }
          onDeactivate={
            canManageProducts
              ? (item) => setDeactivateTarget(item as TableProductRow)
              : undefined
          }
          onRestore={canManageProducts ? handleRestore : undefined}
          showingInactive={filters.showInactive}
          currentSort={{
            sortBy: filters.sortBy,
            sortOrder: filters.sortOrder,
          }}
        />
      </Card>

      <AddProductDialog
        open={isAddDialogOpen}
        onOpenChange={setIsAddDialogOpen}
        onProductAdded={refresh}
      />

      <AddProductDialog
        open={!!editingProduct}
        onOpenChange={(open) => !open && setEditingProduct(null)}
        onProductAdded={refresh}
        editProduct={editingProduct}
      />

      <AdjustStockModal
        open={!!stockAdjustProduct}
        onOpenChange={(open) => !open && setStockAdjustProduct(null)}
        productId={stockAdjustProduct?.id}
        productName={stockAdjustProduct?.name}
        currentStock={stockAdjustProduct?.currentStock}
        productCostPrice={stockAdjustProduct?.costPrice}
        onAdjustComplete={refresh}
      />

      <CategoryManagementDialog
        open={isCategoryDialogOpen}
        onOpenChange={setIsCategoryDialogOpen}
        onCategoryAdded={refresh}
      />

      <ImportProductsDialog
        open={isImportDialogOpen}
        onOpenChange={setIsImportDialogOpen}
        onImportComplete={refresh}
      />

      <AlertDialog
        open={!!deactivateTarget}
        onOpenChange={(open) => !open && setDeactivateTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate product?</AlertDialogTitle>
            <AlertDialogDescription>
              Deactivate &ldquo;{deactivateTarget?.name}&rdquo;? It will be hidden from active lists
              and the POS. You can restore it anytime from deactivated products.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDeactivate()}>
              Deactivate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}
