/**
 * Custom hook for inventory data management
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  getProducts,
  getBranches,
  batchFetchInventoryData,
  invalidateInventoryCache,
  exportInventoryToCSV,
  type Product,
  type InventoryStats,
} from "@/lib/api/inventory.api";
import { toast } from "sonner";

// Table column ids differ from the server's sort fields. Stock figures come
// from branch records, so they cannot be sorted on the server and are left out.
const SORT_FIELDS: Record<string, string> = {
  itemCode: "sku",
  name: "name",
  category: "category",
  costPrice: "cost_price",
};

interface UseInventoryOptions {
  autoFetch?: boolean;
  initialPage?: number;
  initialLimit?: number;
}

export function useInventory(options: UseInventoryOptions = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const { autoFetch = true } = options;

  // Parameters from URL
  const pageParam = parseInt(searchParams.get("page") || "1");
  const limitParam = parseInt(searchParams.get("limit") || "10");
  const searchParam = searchParams.get("search") || "";
  const categoryParam = searchParams.get("category") || "all";
  const statusParam = searchParams.get("status") || "all";
  const branchIdParam = searchParams.get("branchId") || "";
  const showInactiveParam = searchParams.get("inactive") === "1";
  const stockedHereParam = searchParams.get("stocked") === "1";
  const sortByParam = searchParams.get("sortBy") || "createdAt";
  const sortOrderParam = (searchParams.get("sortOrder") as "asc" | "desc") || "desc";

  // State
  const [products, setProducts] = useState<Product[]>([]);
  const [stats, setStats] = useState<InventoryStats | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [branches, setBranches] = useState<
    Array<{ id: string; name: string; code: string }>
  >([]);
  // Branch state removed as it was unused locally
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Pagination State
  const [pagination, setPagination] = useState({
    page: pageParam,
    limit: limitParam,
    total: 0,
    totalPages: 0,
  });

  // Filter & Sort State
  const [filters, setFilters] = useState({
    search: searchParam,
    category: categoryParam,
    status: statusParam,
    branchId: branchIdParam,
    showInactive: showInactiveParam,
    stockedHere: stockedHereParam,
    sortBy: sortByParam,
    sortOrder: sortOrderParam,
  });

  // Wait for typing to pause before searching, and ignore out-of-date responses.
  const [debouncedSearch, setDebouncedSearch] = useState(filters.search);
  const [statsFailed, setStatsFailed] = useState(false);
  const latestRequest = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(filters.search), 300);
    return () => clearTimeout(timer);
  }, [filters.search]);

  /**
   * Fetch products from API. Resolves true when the products were loaded.
   */
  const fetchProducts = useCallback(
    async (params?: {
      page?: number;
      search?: string;
      category?: string;
      status?: string;
      branchId?: string;
      showInactive?: boolean;
      stockedHere?: boolean;
      sortBy?: string;
      sortOrder?: "asc" | "desc";
    }) => {
      // Only the newest request may update the page; older ones are ignored.
      const requestId = ++latestRequest.current;
      let succeeded = false;
      setIsLoading(true);
      setError(null);

      try {
        const fetchParams = {
          page: params?.page || pagination.page,
          limit: pagination.limit,
          search: params?.search !== undefined ? params.search : filters.search,
          category: params?.category || filters.category,
          status: params?.status || filters.status,
          branchId: params?.branchId !== undefined ? params.branchId : filters.branchId,
          showInactive:
            (params?.showInactive !== undefined ? params.showInactive : filters.showInactive) ||
            undefined,
          stockedHere:
            (params?.stockedHere !== undefined ? params.stockedHere : filters.stockedHere) ||
            undefined,
          sortBy: params?.sortBy || filters.sortBy,
          sortOrder: params?.sortOrder || filters.sortOrder,
        };

        // "all" is only the dropdown's way of saying no filter; don't send it to the server.
        const response = await getProducts({
          ...fetchParams,
          category: fetchParams.category === "all" ? undefined : fetchParams.category,
          status: fetchParams.status === "all" ? undefined : fetchParams.status,
        });
        if (requestId !== latestRequest.current) return false;

        setProducts(response.data.products);
        setPagination(response.data.pagination);

        // Update URL
        const newParams = new URLSearchParams(searchParams.toString());
        if (fetchParams.page > 1) newParams.set("page", fetchParams.page.toString());
        else newParams.delete("page");

        if (fetchParams.search) newParams.set("search", fetchParams.search);
        else newParams.delete("search");

        if (fetchParams.category !== "all") newParams.set("category", fetchParams.category);
        else newParams.delete("category");

        if (fetchParams.status !== "all") newParams.set("status", fetchParams.status);
        else newParams.delete("status");

        if (fetchParams.branchId) newParams.set("branchId", fetchParams.branchId);
        else newParams.delete("branchId");

        if (fetchParams.showInactive) newParams.set("inactive", "1");
        else newParams.delete("inactive");

        if (fetchParams.stockedHere && fetchParams.branchId) newParams.set("stocked", "1");
        else newParams.delete("stocked");

        if (fetchParams.sortBy !== "createdAt") newParams.set("sortBy", fetchParams.sortBy);
        else newParams.delete("sortBy");

        if (fetchParams.sortOrder !== "desc") newParams.set("sortOrder", fetchParams.sortOrder);
        else newParams.delete("sortOrder");

        router.replace(`?${newParams.toString()}`, { scroll: false });
        succeeded = true;
      } catch (err) {
        if (requestId !== latestRequest.current) return false;
        const errorMessage =
          err instanceof Error ? err.message : "Failed to fetch products";
        setError(errorMessage);
        toast.error(errorMessage);
      } finally {
        if (requestId === latestRequest.current) setIsLoading(false);
      }
      return succeeded;
    },
    [pagination.page, pagination.limit, filters, searchParams, router]
  );

  /**
   * Batch-fetch stats and categories in a single API call
   */
  const fetchStatsAndCategories = useCallback(async () => {
    try {
      const { stats: fetchedStats, categories: fetchedCategories } =
        await batchFetchInventoryData();
      setStats(fetchedStats);
      setCategories(fetchedCategories);
      setStatsFailed(false);
    } catch (err) {
      console.error("Failed to fetch stats/categories:", err);
      setStatsFailed(true);
    }
  }, []);

  /**
   * Fetch branches
   */
  const fetchBranches = useCallback(async () => {
    try {
      const response = await getBranches();
      setBranches(response.data.branches);
    } catch (err) {
      console.error("Failed to fetch branches:", err);
      // Branches might not be accessible to all users
      setBranches([]);
    }
  }, []);

  /**
   * Refresh all data
   */
  const refresh = useCallback(async () => {
    // Invalidate cache so refresh gets fresh data
    invalidateInventoryCache();
    const [productsLoaded] = await Promise.all([
      fetchProducts(),
      fetchStatsAndCategories(),
      fetchBranches(),
    ]);
    return productsLoaded;
  }, [fetchProducts, fetchStatsAndCategories, fetchBranches]);

  /**
   * Update search filter
   */
  const setSearch = useCallback((search: string) => {
    setFilters((prev) => ({ ...prev, search }));
  }, []);

  /**
   * Update category filter
   */
  const setCategory = useCallback((category: string) => {
    setFilters((prev) => ({ ...prev, category }));
  }, []);

  /**
   * Update branch filter
   */
  const setBranch = useCallback((branchId: string) => {
    setFilters((prev) => ({ ...prev, branchId }));
  }, []);

  /**
   * Show deactivated products instead of active ones
   */
  const setShowInactive = useCallback((showInactive: boolean) => {
    setFilters((prev) => ({ ...prev, showInactive }));
  }, []);

  /**
   * With a branch selected, list only products that have stock records there
   */
  const setStockedHere = useCallback((stockedHere: boolean) => {
    setFilters((prev) => ({ ...prev, stockedHere }));
  }, []);

  /**
   * Update status filter
   */
  const setStatus = useCallback((status: string) => {
    setFilters((prev) => ({ ...prev, status }));
  }, []);

  /**
   * Update sort field and order
   */
  const setSort = useCallback(
    (column: string, sortOrder?: "asc" | "desc") => {
      const sortBy = SORT_FIELDS[column];
      if (!sortBy) return;
      setFilters((prev) => {
        const newOrder = sortOrder || (prev.sortBy === sortBy && prev.sortOrder === "asc" ? "desc" : "asc");
        return { ...prev, sortBy, sortOrder: newOrder };
      });
    },
    []
  );

  /**
   * Go to specific page
   */
  const goToPage = useCallback(
    (page: number) => {
      setPagination((prev) => ({ ...prev, page }));
      fetchProducts({ page });
    },
    [fetchProducts]
  );

  /**
   * Export current products
   */
  const exportData = useCallback(async () => {
    try {
      // Export every product that matches the current filters, not just this page.
      const all: Product[] = [];
      let page = 1;
      let totalPages = 1;
      do {
        const response = await getProducts({
          page,
          limit: 500,
          search: filters.search || undefined,
          category: filters.category !== "all" ? filters.category : undefined,
          status: filters.status !== "all" ? filters.status : undefined,
          branchId: filters.branchId || undefined,
          showInactive: filters.showInactive || undefined,
          stockedHere: filters.stockedHere || undefined,
          sortBy: "sku",
          sortOrder: "asc",
        });
        all.push(...response.data.products);
        totalPages = response.data.pagination.totalPages;
        page += 1;
      } while (page <= totalPages && page <= 50);

      exportInventoryToCSV(all);
      toast.success(`Exported ${all.length} items`);
    } catch (err) {
      toast.error("Failed to export inventory");
    }
  }, [filters.search, filters.category, filters.status, filters.branchId, filters.showInactive, filters.stockedHere]);

  /**
   * Filtered products (handled server-side now, but keeping for compatibility)
   */
  const filteredProducts = products;

  /**
   * Helper function to get branch-specific inventory for a product
   */
  const getBranchInventory = (product: Product) => {
    if (!filters.branchId || !product.branchInventory) {
      return null;
    }
    return product.branchInventory.find((bi) => bi.branchId === filters.branchId) || null;
  };

  /**
   * Calculate derived data based on branch inventory
   */
  const lowStockProducts = filteredProducts.filter((p) => {
    const branchInv = getBranchInventory(p);
    if (!branchInv) return false;
    return branchInv.quantity <= branchInv.reorder_level && branchInv.quantity > 0;
  });

  const outOfStockProducts = filteredProducts.filter((p) => {
    const branchInv = getBranchInventory(p);
    if (!branchInv) return false;
    return branchInv.quantity === 0;
  });

  const totalValue = filteredProducts.reduce((sum, p) => {
    const branchInv = getBranchInventory(p);
    if (!branchInv) return sum;
    return sum + branchInv.quantity * p.cost_price;
  }, 0);

  // Track whether initial fetch has completed to prevent double-fetching
  const [initialFetchDone, setInitialFetchDone] = useState(false);

  // Initial fetch
  useEffect(() => {
    if (autoFetch) {
      refresh().then(() => setInitialFetchDone(true));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFetch]);

  // Fetch products when sort or filters change (skip on initial mount)
  useEffect(() => {
    if (autoFetch && initialFetchDone) {
      fetchProducts({ page: 1 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.category, filters.status, filters.branchId, filters.showInactive, filters.stockedHere, filters.sortBy, filters.sortOrder, debouncedSearch]);

  return {
    // Data
    products: filteredProducts,
    stats: stats || {
      totalItems: filteredProducts.length,
      totalValue,
      lowStockCount: lowStockProducts.length,
      outOfStockCount: outOfStockProducts.length,
      categoriesCount: categories.length,
      activeProducts: filteredProducts.filter((p) => p.status === "active")
        .length,
    },
    categories,
    branches,
    pagination,
    statsUnavailable: statsFailed && stats === null,

    // Derived data
    lowStockProducts,
    outOfStockProducts,

    // State
    isLoading,
    error,

    // Filters
    filters,
    setSearch,
    setCategory,
    setBranch,
    setStatus,
    setShowInactive,
    setStockedHere,
    setSort,

    // Actions
    refresh,
    fetchProducts,
    goToPage,
    exportData,
  };
}
