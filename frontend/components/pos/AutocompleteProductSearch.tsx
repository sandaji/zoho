"use client";

import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { getApiUrl, API_ENDPOINTS } from "@/lib/api-config";
import { getAuthHeadersWithToken } from "@/lib/api-utils";
import { Loader2, Search, AlertCircle } from "lucide-react";
import { authFetch } from "@/lib/api-client";

interface Product {
  id: string;
  sku: string;
  name: string;
  description?: string;
  unit_price: number;
  available: number;
  category?: string;
}

interface Props {
  branchId: string;
  token: string;
  onSelect: (product: Product) => void;
  autoFocus?: boolean;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  // When true, `available` reflects stock summed across every branch
  // instead of just this one. Used by Draft/Quote document creation, where
  // stock should be checked company-wide rather than per-branch.
  combinedStock?: boolean;
  // Show a wider row with a visible description column — used inside the
  // New Document line-item table where SKU/description/price/amount all
  // need to be legible at once.
  showDescription?: boolean;
  // Enables the window-level Alt+A shortcut ("add current best match to
  // cart, keep searching"). Only set this on the single primary instance of
  // the search box on a page (e.g. the main POS till) — turning it on for
  // several mounted instances at once (like multiple empty line-item rows
  // in the document editor) would make Alt+A ambiguous about which row it
  // targets.
  enableGlobalShortcuts?: boolean;
}

export function AutocompleteProductSearch({
  branchId,
  token,
  onSelect,
  autoFocus = true,
  searchInputRef,
  combinedStock = false,
  showDescription = false,
  enableGlobalShortcuts = false,
}: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [isOpen, setIsOpen] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<NodeJS.Timeout | null>(null);
  const searchRequestIdRef = useRef(0);

  // Auto-focus on mount
  useEffect(() => {
    if (autoFocus && inputRef.current) {
      inputRef.current.focus();
    }
  }, [autoFocus]);

  // Global shortcut: "/" to focus search, Alt+A to add the current best
  // match to the cart while keeping the search box focused/ready for the
  // next item (only when enableGlobalShortcuts is set on this instance).
  useEffect(() => {
    const handleGlobalShortcut = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement !== inputRef.current) {
        e.preventDefault();
        inputRef.current?.focus();
        return;
      }
      if (
        enableGlobalShortcuts &&
        e.altKey &&
        (e.key === "a" || e.key === "A") &&
        results.length > 0
      ) {
        e.preventDefault();
        const target = activeIndex >= 0 ? results[activeIndex] : results[0];
        if (target && target.available > 0) {
          selectProduct(target);
        }
      }
    };

    window.addEventListener("keydown", handleGlobalShortcut);
    return () => window.removeEventListener("keydown", handleGlobalShortcut);
  }, [enableGlobalShortcuts, results, activeIndex]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Fetch product suggestions with debouncing
  useEffect(() => {
    const requestId = ++searchRequestIdRef.current;
    const controller = new AbortController();
    const trimmedQuery = query.trim();

    if (!trimmedQuery) {
      setResults([]);
      setIsOpen(false);
      setError(null);
      setLoading(false);
      return;
    }

    if (debounceRef.current) clearTimeout(debounceRef.current);
    setResults([]);
    setIsOpen(false);
    setActiveIndex(-1);
    setError(null);
    setLoading(true);

    debounceRef.current = setTimeout(async () => {
      try {
        setError(null);

        const res = await authFetch(getApiUrl(API_ENDPOINTS.POS_PRODUCTS_SEARCH), {
          method: "POST",
          headers: getAuthHeadersWithToken(token),
          body: JSON.stringify({ search: trimmedQuery, branchId, combinedStock }),
          signal: controller.signal,
        });

        const json = await res.json();
        if (requestId !== searchRequestIdRef.current) return;

        if (!res.ok) {
          throw new Error(json.message || "Search failed");
        }

        // Handle both single object and array responses
        const products = Array.isArray(json.data) ? json.data : [json.data];
        const filtered = products.filter(Boolean).slice(0, 8); // Limit to 8 results

        setResults(filtered);
        setIsOpen(true);
        // Auto-highlight the best (top) match as the user keeps typing, so
        // Enter / Alt+A can add it immediately without requiring arrow-key
        // navigation first — the search box never loses focus while this
        // happens.
        setActiveIndex(filtered.length > 0 ? 0 : -1);
      } catch (err) {
        if (controller.signal.aborted || requestId !== searchRequestIdRef.current) return;
        console.error("Search error:", err);
        setError(err instanceof Error ? err.message : "Search failed");
        setResults([]);
        setIsOpen(false);
      } finally {
        if (requestId === searchRequestIdRef.current) setLoading(false);
      }
    }, 300);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      if (searchRequestIdRef.current === requestId) searchRequestIdRef.current += 1;
      controller.abort();
    };
  }, [query, branchId, token, combinedStock]);

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen || results.length === 0) {
      // Allow Enter to search even if dropdown closed
      if (e.key === "Enter" && query.trim()) {
        e.preventDefault();
        // Re-trigger search
        return;
      }
      return;
    }

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActiveIndex((prev) => Math.min(prev + 1, results.length - 1));
        break;

      case "ArrowUp":
        e.preventDefault();
        setActiveIndex((prev) => Math.max(prev - 1, -1));
        break;

      case "Enter":
        e.preventDefault();
        if (activeIndex >= 0 && results[activeIndex]) {
          selectProduct(results[activeIndex]);
        } else if (results[0]) {
          // If no item selected, select first result (barcode scanner behavior)
          selectProduct(results[0]);
        }
        break;

      case "Escape":
        e.preventDefault();
        setIsOpen(false);
        setActiveIndex(-1);
        setQuery("");
        inputRef.current?.blur();
        break;
    }
  };

  const selectProduct = (product: Product) => {
    onSelect(product);

    // Clear and refocus for next item
    setQuery("");
    setResults([]);
    setIsOpen(false);
    setActiveIndex(-1);
    setError(null);

    // Auto-focus for next scan/search
    setTimeout(() => {
      inputRef.current?.focus();
    }, 100);
  };

  // Only low and empty stock are coloured; normal stock is plain text.
  const getStockColor = (available: number) => {
    if (available === 0) return "text-destructive";
    if (available <= 5) return "text-warning";
    return "text-muted-foreground";
  };

  const getStockLabel = (available: number) => {
    if (available === 0) return "Out of stock";
    const count = available.toLocaleString("en-KE");
    return available <= 5 ? `Only ${count} left` : `${count} in stock`;
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />

        <Input
          ref={searchInputRef || inputRef}
          value={query}
          placeholder="Search product by name, SKU, or scan barcode..."
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => results.length > 0 && setIsOpen(true)}
          className="h-12 pl-10 pr-10 text-base"
        />

        {loading && (
          <Loader2 className="absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 animate-spin text-muted-foreground" />
        )}
      </div>

      {/* Keyboard shortcut hint */}
      {/* {!query && !isOpen && (
        <p className="mt-1 text-xs text-muted-foreground">
          Press <kbd className="rounded bg-muted px-1.5 py-0.5 font-mono">/ </kbd> to focus search
        </p>
      )} */}

      {/* Error message */}
      {error && (
        <div role="alert" className="mt-2 flex items-center gap-2 text-sm text-destructive">
          <AlertCircle className="h-4 w-4" />
          <span>{error}</span>
        </div>
      )}

      {/* Autocomplete Dropdown */}
      {isOpen && results.length > 0 && (
        <Card className="absolute z-50 mt-2 w-full overflow-hidden border shadow-lg">
          <div className="max-h-96 overflow-y-auto">
            {results.map((product, index) => (
              <button
                key={product.id}
                onClick={() => selectProduct(product)}
                onMouseEnter={() => setActiveIndex(index)}
                className={cn(
                  "flex w-full items-center justify-between gap-4 border-b border-border border-l-2 border-l-transparent px-3 py-2 text-left last:border-b-0",
                  index === activeIndex && "border-l-primary bg-accent",
                  product.available === 0 && "cursor-not-allowed"
                )}
                disabled={product.available === 0}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{product.name}</p>
                  <div className="flex items-center gap-4 text-sm text-muted-foreground">
                    <span className="font-mono">{product.sku}</span>
                    {product.category && <span className="truncate">{product.category}</span>}
                  </div>
                  {showDescription && product.description && (
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">{product.description}</p>
                  )}
                </div>

                <div className="flex shrink-0 flex-col items-end tabular-nums">
                  <span className="font-semibold">
                    KSh {(product.unit_price || 0).toLocaleString("en-KE")}
                  </span>
                  <span className={cn("text-xs", getStockColor(product.available))}>
                    {getStockLabel(product.available)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </Card>
      )}

      {/* No results message */}
      {isOpen && !loading && results.length === 0 && query && (
        <Card className="absolute z-50 mt-2 w-full p-3">
          <p className="text-sm text-muted-foreground">No products found</p>
        </Card>
      )}
    </div>
  );
}
