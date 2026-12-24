"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Result<T> = { success: boolean; data?: T; error?: { message?: string } };

/**
 * Loads a dashboard, reloads it when `fetcher` changes (a filter was changed)
 * and, when `autoRefresh` is on, quietly re-fetches every minute while the tab
 * is visible. A slower, older response never overwrites a newer one.
 */
export function useDashboardData<T>(
  fetcher: () => Promise<Result<T>>,
  autoRefresh: boolean,
  intervalMs = 60_000,
) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const latest = useRef(0);

  const load = useCallback(
    async (silent: boolean) => {
      const id = ++latest.current;
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await fetcher();
        if (id !== latest.current) return;
        if (res.success && res.data) {
          setData(res.data);
          setError(null);
          setUpdatedAt(new Date());
        } else {
          setError(res.error?.message ?? "Could not load the dashboard");
        }
      } catch {
        if (id === latest.current) setError("Could not load the dashboard");
      } finally {
        if (id === latest.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [fetcher],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [autoRefresh, intervalMs, load]);

  return { data, loading, refreshing, error, updatedAt, reload: () => load(true) };
}
