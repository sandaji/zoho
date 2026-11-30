"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@/lib/api-client";
import { API_BASE_URL, API_ENDPOINTS } from "@/lib/api-config";
import type { NavigationStats } from "@/lib/navigation";
import type { SearchResult, SwitcherBranch } from "./types";

const STATS_POLL_MS = 60_000;

/** Branches an admin can switch to. Skipped entirely for everyone else. */
export function useSwitcherBranches(enabled: boolean): SwitcherBranch[] {
  const [branches, setBranches] = useState<SwitcherBranch[]>([]);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();

    authFetch(`${API_BASE_URL}${API_ENDPOINTS.BRANCHES}`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        const list = payload?.data?.branches ?? payload?.data ?? [];
        if (!Array.isArray(list)) return;
        setBranches(
          list.map((branch: { id: string; name: string; code: string }) => ({
            id: branch.id,
            name: branch.name,
            code: branch.code,
          }))
        );
      })
      .catch(() => undefined);

    return () => controller.abort();
  }, [enabled]);

  return branches;
}

/**
 * Badge counts from /v1/navigation/stats (no admin permission needed; the
 * server only returns the counts the user may act on). Polls while the tab is
 * visible and refreshes when it becomes visible again. `scope` changes (for
 * example the active branch) trigger an immediate reload.
 */
export function useSidebarStats(enabled: boolean, scope?: string | null): NavigationStats {
  const [stats, setStats] = useState<NavigationStats>({});

  useEffect(() => {
    if (!enabled) {
      setStats({});
      return;
    }

    let active = true;
    let controller: AbortController | null = null;

    const load = async () => {
      if (document.hidden) return;
      controller?.abort();
      controller = new AbortController();
      try {
        const response = await authFetch(`${API_BASE_URL}/v1/navigation/stats`, {
          signal: controller.signal,
        });
        if (response.ok && active) setStats((await response.json()).data ?? {});
      } catch {
        // The sidebar stays usable without badges.
      }
    };

    const onVisibility = () => {
      if (!document.hidden) void load();
    };

    void load();
    const interval = window.setInterval(() => void load(), STATS_POLL_MS);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, scope]);

  return stats;
}

interface SearchItem {
  id: string;
  name?: string;
  productName?: string;
  sku?: string;
}

/** Debounced product/customer search for the command palette. */
export function useGlobalSearch(
  query: string,
  canSearchProducts: boolean,
  canSearchCustomers: boolean
): SearchResult[] {
  const [results, setResults] = useState<SearchResult[]>([]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setResults([]);
      return;
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      const search = async (
        type: SearchResult["type"],
        url: string
      ): Promise<SearchResult[]> => {
        try {
          const response = await authFetch(url, { signal: controller.signal });
          if (!response.ok) return [];
          const payload = await response.json();
          const data = payload?.data?.products ?? payload?.data ?? [];
          if (!Array.isArray(data)) return [];
          return (data as SearchItem[]).slice(0, 5).flatMap((item) => {
            const label = item.name ?? item.productName;
            if (!label) return [];
            return [
              {
                id: item.id,
                label: item.sku ? `${label} (${item.sku})` : label,
                href:
                  type === "product"
                    ? `/dashboard/inventory/products/${item.id}`
                    : `/dashboard/crm/customers/${item.id}`,
                type,
              },
            ];
          });
        } catch {
          return [];
        }
      };

      const encoded = encodeURIComponent(term);
      const groups = await Promise.all([
        canSearchProducts
          ? search("product", `${API_BASE_URL}${API_ENDPOINTS.PRODUCTS}?search=${encoded}&limit=5`)
          : [],
        canSearchCustomers
          ? search("customer", `${API_BASE_URL}${API_ENDPOINTS.CUSTOMERS_SEARCH}?q=${encoded}`)
          : [],
      ]);

      if (!controller.signal.aborted) setResults(groups.flat());
    }, 200);

    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [query, canSearchProducts, canSearchCustomers]);

  return results;
}
