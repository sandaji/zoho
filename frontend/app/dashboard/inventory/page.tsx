// app/dashboard/inventory/page.tsx
"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Search,
  Download,
  RefreshCw,
  AlertCircle,
  Truck,
  MoreHorizontal,
  ChevronDown,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StockLevelChart } from "./components/stock-level-chart";
import { CategoryDistribution } from "./components/category-distribution";
import { LowStockItems } from "./components/low-stock-items";
import { QuickActions } from "./components/quick-actions";
import { KPICards } from "./components/kpi-cards";
import { EnhancedInventoryTable } from "./components/enhanced-inventory-table";
import { AdjustStockModal } from "./components/adjust-stock-modal";
import { useInventory } from "@/hooks/use-inventory";
import { toast } from "sonner";
import { Spinner } from "@/components/ui/spinner";

interface SelectedItemForAdjustment {
  id: string;
  name: string;
  currentStock: number;
}

export default function InventoryDashboard() {
  const {
    // Data
    products,
    stats,
    categories,
    pagination,
    statsUnavailable,

    // State
    isLoading,
    error,

    // Filters
    filters,
    setSearch,
    setCategory,

    // Actions
    refresh,
    exportData,
    goToPage,
    setSort,
  } = useInventory();

  const router = useRouter();
  const [adjustStockModalOpen, setAdjustStockModalOpen] = useState(false);
  const [selectedItemForAdjustment, setSelectedItemForAdjustment] =
    useState<SelectedItemForAdjustment | null>(null);

  // Transform products for components that expect the enhanced interface
  const transformedProducts = products.map((product) => {
    const quantity = product.branchInventory?.reduce((acc, b) => acc + (b.quantity || 0), 0) || 0;
    const reorderLevel =
      product.branchInventory?.reduce((acc, b) => acc + (b.reorder_level || 0), 0) || 0;
    const inTransit = product.branchInventory?.reduce((acc, b) => acc + (b.reserved || 0), 0) || 0;

    return {
      id: product.id,
      itemCode: product.sku,
      name: product.name,
      category: product.category || "Uncategorized",
      currentStock: quantity,
      inTransit,
      maxStock: reorderLevel * 10,
      unit: product.unit_of_measurement,
      costPrice: product.cost_price,
      sellingPrice: product.unit_price,
      lastRestocked: product.updatedAt,
      status:
        quantity === 0
          ? ("out_of_stock" as const)
          : quantity <= reorderLevel
            ? ("low_stock" as const)
            : ("in_stock" as const),
      branch: "All Branches",
    };
  });
  const attentionItems = transformedProducts.filter((product) => product.status !== "in_stock");

  const handleRefresh = async () => {
    const loaded = await refresh();
    // refresh() reports its own error when loading fails, so only confirm success.
    if (loaded) toast.success("Inventory refreshed successfully");
  };

  const handleExport = () => {
    exportData();
  };

  // Stock transfers have one home: /dashboard/inventory/stock-transfer.
  const handleInitiateTransfer = (itemId: string, _itemName: string) => {
    router.push(`/dashboard/inventory/stock-transfer?productId=${encodeURIComponent(itemId)}`);
  };

  const handleAdjustStock = (itemId: string) => {
    const item = products.find((p) => p.id === itemId);
    const quantity = item?.branchInventory?.reduce((acc, b) => acc + (b.quantity || 0), 0) || 0;
    setSelectedItemForAdjustment({
      id: itemId,
      name: item?.name ?? "",
      currentStock: quantity,
    });
    setAdjustStockModalOpen(true);
  };

  return (
    <div className="mx-auto min-h-screen max-w-7xl space-y-5 bg-background px-4 py-5 sm:px-6 lg:px-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Inventory
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Review stock levels and manage products.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <QuickActions onProductAdded={refresh} />
          <Button asChild variant="outline">
            <Link href="/dashboard/inventory/stock-transfer?new=1">
              <Truck className="mr-2 h-4 w-4" />
              Transfer stock
            </Link>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="More inventory actions">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={handleExport}
                disabled={isLoading || products.length === 0}
              >
                <Download className="h-4 w-4" />
                Export inventory
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleRefresh} disabled={isLoading}>
                <RefreshCw className="h-4 w-4" />
                Refresh data
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Error Alert */}
      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Search and Filters */}
      <Card>
        <CardContent className="p-3 sm:p-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search items by name or SKU..."
                value={filters.search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
                aria-label="Search inventory"
              />
            </div>
            <div className="sm:w-56">
              <select
                value={filters.category}
                onChange={(e) => setCategory(e.target.value)}
                aria-label="Filter by category"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                disabled={isLoading}
              >
                <option value="all">All Categories</option>
                {categories.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Loading State */}
      {isLoading && products.length === 0 ? (
        <div className="flex items-center justify-center py-12">
          <div className="text-center space-y-3">
            
             <Badge variant="outline">
        <Spinner data-icon="inline-start" />
       Loading Inventory data...
      </Badge>
          </div>
        </div>
      ) : (
        <>
          {/* KPI Summary Cards */}
          {statsUnavailable ? (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                Summary figures could not be loaded. Use Refresh data to try again.
              </AlertDescription>
            </Alert>
          ) : (
            <KPICards
              totalItems={stats.totalItems}
              lowStockAlerts={stats.lowStockCount}
              pendingTransfers={transformedProducts.reduce((sum, p) => sum + p.inTransit, 0)}
              totalInventoryValue={stats.totalValue}
            />
          )}

          {/* Main Table Section */}
          <EnhancedInventoryTable
            items={transformedProducts}
            isLoading={isLoading}
            onAdjustStock={handleAdjustStock}
            onInitiateTransfer={handleInitiateTransfer}
            onPageChange={goToPage}
            onSort={setSort}
            pagination={pagination}
          />

          {products.length > 0 && (
            <details className="group overflow-hidden rounded-xl border bg-card">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium hover:bg-muted/40">
                <span>Inventory insights</span>
                <span className="flex items-center gap-2 text-muted-foreground">
                  {attentionItems.length > 0 && (
                    <Badge variant="outline">{attentionItems.length} on this page</Badge>
                  )}
                  <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
                </span>
              </summary>
              <div className="space-y-5 border-t p-4">
                <div className="grid gap-5 lg:grid-cols-2">
                  <StockLevelChart items={transformedProducts} />
                  <CategoryDistribution items={transformedProducts} />
                </div>
                <LowStockItems items={attentionItems} />
              </div>
            </details>
          )}
        </>
      )}

      {/* Adjust Stock Modal */}
      <AdjustStockModal
        open={adjustStockModalOpen}
        onOpenChange={setAdjustStockModalOpen}
        productId={selectedItemForAdjustment?.id}
        productName={selectedItemForAdjustment?.name}
        currentStock={selectedItemForAdjustment?.currentStock}
        onAdjustComplete={refresh}
      />
    </div>
  );
}
