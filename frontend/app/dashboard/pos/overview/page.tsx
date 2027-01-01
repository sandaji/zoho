"use client";
// frontend/app/dashboard/pos/overview/page.tsx
// View-only overview for the POS overview account: every salesman's sales in one
// place, with sorting, ranking and side-by-side comparison. Nothing here can be changed.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, List, Loader2, LogOut, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { authFetch } from "@/lib/api-client";
import { getApiUrl, API_ENDPOINTS } from "@/lib/api-config";
import { getAuthHeadersWithToken } from "@/lib/api-utils";
import { cn, formatCurrency } from "@/lib/utils";
import { downloadCsv } from "@/lib/csv-export";

// ─── Types ────────────────────────────────────────────────────────────────────

interface SalesmanRow {
  userId: string;
  name: string;
  salesPrefix: string | null;
  totalRevenue: number;
  orderCount: number;
  avgOrderValue: number;
}

interface PerformanceData {
  summary: {
    totalRevenue: number;
    totalDiscount: number;
    totalOrders: number;
    avgOrderValue: number;
  };
  bySalesman: SalesmanRow[];
}

type Metric = "totalRevenue" | "orderCount" | "avgOrderValue";
type SortKey = "name" | "totalRevenue" | "orderCount" | "avgOrderValue" | "share" | "rank";

const METRIC_LABELS: Record<Metric, string> = {
  totalRevenue: "Sales",
  orderCount: "Orders",
  avgOrderValue: "Average order",
};

const MAX_COMPARE = 4;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatMetric(metric: Metric, value: number): string {
  return metric === "orderCount" ? value.toLocaleString("en-KE") : formatCurrency(value);
}



// ─── Page ─────────────────────────────────────────────────────────────────────

export default function PosOverviewPage() {
  const router = useRouter();
  const { user, token, isAuthenticated, isLoading, logout } = useAuth();
  const { toast } = useToast();

  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    return isoDate(new Date(d.getFullYear(), d.getMonth(), 1));
  });
  const [toDate, setToDate] = useState(() => isoDate(new Date()));
  const [includeUnpaid, setIncludeUnpaid] = useState(true);
  const [rankBy, setRankBy] = useState<Metric>("totalRevenue");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({
    key: "totalRevenue",
    dir: "desc",
  });
  const [data, setData] = useState<PerformanceData | null>(null);
  const [loading, setLoading] = useState(false);
  // A failed load must not read as "No sales in this period"
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.push("/auth/pos-login");
  }, [isAuthenticated, isLoading, router]);

  const roles: string[] = [
    ...(((user as any)?.roles as string[] | undefined) ?? []),
    ...(user?.role ? [String(user.role)] : []),
  ];
  const canView = roles.includes("sales_manager") || roles.includes("admin");

  const fetchData = useCallback(async () => {
    if (!token || !canView) return;
    if (fromDate && toDate && fromDate > toDate) {
      setLoadError("The start date is after the end date.");
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: "50" });
      if (fromDate) params.set("startDate", fromDate);
      if (toDate) params.set("endDate", toDate);
      if (includeUnpaid) params.set("includeUnpaid", "true");

      const res = await authFetch(
        `${getApiUrl(API_ENDPOINTS.SALES_DOCUMENTS)}/performance?${params}`,
        { headers: getAuthHeadersWithToken(token) },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        const message = json.error?.message || json.message || "Failed to load the overview";
        setLoadError(message);
        toast(message, "error");
        return;
      }
      setData(json.data as PerformanceData);
      setLoadError(null);
      setSelected([]);
    } catch {
      const message = "Failed to load the overview";
      setLoadError(message);
      toast(message, "error");
    } finally {
      setLoading(false);
    }
  }, [token, canView, fromDate, toDate, includeUnpaid, toast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const salesmen = data?.bySalesman ?? [];
  const listedTotal = salesmen.reduce((s, r) => s + r.totalRevenue, 0);

  // Rank follows the "Rank by" choice and does not change when the table is re-sorted
  const rankById = useMemo(() => {
    const ordered = [...salesmen].sort((a, b) => b[rankBy] - a[rankBy]);
    return new Map(ordered.map((r, i) => [r.userId, i + 1]));
  }, [salesmen, rankBy]);

  const rows = useMemo(() => {
    const dir = sort.dir === "asc" ? 1 : -1;
    const value = (r: SalesmanRow): string | number => {
      switch (sort.key) {
        case "name":
          return r.name.toLowerCase();
        case "rank":
          return rankById.get(r.userId) ?? 0;
        case "share":
          return listedTotal ? r.totalRevenue / listedTotal : 0;
        default:
          return r[sort.key];
      }
    };
    return [...salesmen].sort((a, b) => {
      const av = value(a);
      const bv = value(b);
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    });
  }, [salesmen, sort, rankById, listedTotal]);

  const compared = salesmen.filter((r) => selected.includes(r.userId));

  function toggleSort(key: SortKey) {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "name" || key === "rank" ? "asc" : "desc" },
    );
  }

  function toggleSelected(userId: string) {
    setSelected((prev) => {
      if (prev.includes(userId)) return prev.filter((id) => id !== userId);
      if (prev.length >= MAX_COMPARE) {
        toast(`You can compare up to ${MAX_COMPARE} salesmen at a time`, "warning");
        return prev;
      }
      return [...prev, userId];
    });
  }

  function exportCsv() {
    if (!rows.length) {
      toast("Nothing to export", "warning");
      return;
    }
    downloadCsv(`salesmen-${fromDate}-${toDate}.csv`, [
      ["Rank", "Salesman", "Prefix", "Sales", "Orders", "Average order", "Share %"],
      ...rows.map((r) => [
        rankById.get(r.userId) ?? "",
        r.name,
        r.salesPrefix ?? "",
        r.totalRevenue,
        r.orderCount,
        Math.round(r.avgOrderValue),
        listedTotal ? ((r.totalRevenue / listedTotal) * 100).toFixed(1) : "0.0",
      ]),
    ]);
  }

  function exit() {
    logout();
    router.push("/auth/pos-login");
  }

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-primary" />
      </div>
    );
  }
  if (!user) return null;

  if (!canView) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-sm text-muted-foreground">
          This screen is only for the overview account.
        </p>
        <Button onClick={() => router.push("/dashboard/pos/transactions")}>
          Go to my transactions
        </Button>
      </div>
    );
  }

  const sortMark = (key: SortKey) => (sort.key === key ? (sort.dir === "asc" ? " ▲" : " ▼") : "");

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* ── Header bar ── */}
      <div className="flex items-center justify-between bg-slate-900 px-5 py-3 text-white">
        <div>
          <h1 className="text-2xl font-extrabold tracking-wide">SWIFTPOS</h1>
          <p className="text-xs text-cyan-300">{user.name}, overview (view only)</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="text-white hover:bg-white/10 hover:text-white"
            onClick={() => router.push("/dashboard/pos/transactions")}
          >
            <List className="mr-1.5 h-4 w-4" /> All transactions
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-white hover:bg-white/10 hover:text-white"
            onClick={() => void fetchData()}
          >
            <RefreshCw className="mr-1.5 h-4 w-4" /> Refresh
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-white hover:bg-white/10 hover:text-white"
            onClick={exportCsv}
          >
            <Download className="mr-1.5 h-4 w-4" /> Export CSV
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-white hover:bg-white/10 hover:text-white"
            onClick={exit}
          >
            <LogOut className="mr-1.5 h-4 w-4" /> Exit
          </Button>
        </div>
      </div>

      {/* ── Filters ── */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-card px-4 py-3 text-sm">
        <label className="flex items-center gap-2">
          From
          <Input
            type="date"
            value={fromDate}
            max={toDate || undefined}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-9 w-40"
          />
        </label>
        <label className="flex items-center gap-2">
          To
          <Input
            type="date"
            value={toDate}
            min={fromDate || undefined}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 w-40"
          />
        </label>
        <label className="flex items-center gap-2">
          Rank by
          <Select value={rankBy} onValueChange={(v) => setRankBy(v as Metric)}>
            <SelectTrigger className="h-9 w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(METRIC_LABELS) as Metric[]).map((m) => (
                <SelectItem key={m} value={m}>
                  {METRIC_LABELS[m]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={includeUnpaid}
            onChange={(e) => setIncludeUnpaid(e.target.checked)}
          />
          Include credit and part-paid sales
        </label>
      </div>

      {/* ── Summary ── */}
      <div className="grid grid-cols-2 gap-3 border-b px-4 py-3 md:grid-cols-4">
        {[
          { label: "Total sales", value: data ? formatCurrency(data.summary.totalRevenue) : "-" },
          { label: "Orders", value: data ? data.summary.totalOrders.toLocaleString("en-KE") : "-" },
          { label: "Average order", value: data ? formatCurrency(data.summary.avgOrderValue) : "-" },
          { label: "Discounts given", value: data ? formatCurrency(data.summary.totalDiscount) : "-" },
        ].map((card) => (
          <div key={card.label} className="rounded-lg border bg-card px-4 py-3">
            <div className="text-xs text-muted-foreground">{card.label}</div>
            <div className="text-lg font-semibold">{card.value}</div>
          </div>
        ))}
      </div>

      {/* ── Ranking table ── */}
      <div className="flex-1 overflow-auto">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 bg-muted">
            <tr>
              <th className="w-10 border-b px-3 py-2 text-left font-semibold">
                <span className="sr-only">Compare</span>
              </th>
              {(
                [
                  ["rank", "Rank", "text-left"],
                  ["name", "Salesman", "text-left"],
                  ["totalRevenue", "Sales", "text-right"],
                  ["orderCount", "Orders", "text-right"],
                  ["avgOrderValue", "Average order", "text-right"],
                  ["share", "Share", "text-left"],
                ] as [SortKey, string, string][]
              ).map(([key, heading, align]) => (
                <th
                  key={key}
                  aria-sort={sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                  className={cn("select-none border-b px-3 py-2 font-semibold", align)}
                >
                  <button type="button" className="cursor-pointer font-semibold" onClick={() => toggleSort(key)}>
                    {heading}
                    {sortMark(key)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="p-10 text-center">
                  <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
                </td>
              </tr>
            ) : loadError && rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-10 text-center">
                  <div role="alert" className="flex flex-col items-center gap-3">
                    <p className="text-sm font-medium text-destructive-strong">
                      Overview figures could not be loaded.
                    </p>
                    <p className="text-xs text-muted-foreground">{loadError}</p>
                    <Button type="button" size="sm" variant="outline" onClick={() => void fetchData()}>
                      Try again
                    </Button>
                  </div>
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-10 text-center text-muted-foreground">
                  No sales in this period
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const share = listedTotal ? (r.totalRevenue / listedTotal) * 100 : 0;
                const checked = selected.includes(r.userId);
                return (
                  <tr key={r.userId} className={cn("border-b", checked && "bg-amber-100 dark:bg-amber-500/20")}>
                    <td className="px-3 py-1.5">
                      <input
                        type="checkbox"
                        aria-label={`Compare ${r.name}`}
                        checked={checked}
                        onChange={() => toggleSelected(r.userId)}
                      />
                    </td>
                    <td className="px-3 py-1.5 font-semibold">{rankById.get(r.userId)}</td>
                    <td className="px-3 py-1.5">
                      {r.name}
                      {r.salesPrefix ? (
                        <span className="ml-2 text-xs text-muted-foreground">{r.salesPrefix}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-1.5 text-right">{formatCurrency(r.totalRevenue)}</td>
                    <td className="px-3 py-1.5 text-right">{r.orderCount.toLocaleString("en-KE")}</td>
                    <td className="px-3 py-1.5 text-right">{formatCurrency(r.avgOrderValue)}</td>
                    <td className="px-3 py-1.5">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-28 overflow-hidden rounded bg-muted">
                          <div className="h-full bg-primary" style={{ width: `${Math.min(100, share)}%` }} />
                        </div>
                        <span className="text-xs text-muted-foreground">{share.toFixed(1)}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>

        {/* ── Compare ── */}
        <div className="border-t px-4 py-4">
          <h2 className="mb-1 text-sm font-semibold">Compare salesmen</h2>
          {compared.length < 2 ? (
            <p className="text-sm text-muted-foreground">
              Tick two to {MAX_COMPARE} salesmen in the table to compare them side by side.
            </p>
          ) : (
            <div className="grid gap-4 md:grid-cols-3">
              {(Object.keys(METRIC_LABELS) as Metric[]).map((metric) => {
                const best = Math.max(...compared.map((r) => r[metric]));
                return (
                  <div key={metric} className="rounded-lg border bg-card p-3">
                    <div className="mb-2 text-xs font-semibold text-muted-foreground">
                      {METRIC_LABELS[metric]}
                    </div>
                    <div className="space-y-2">
                      {[...compared]
                        .sort((a, b) => b[metric] - a[metric])
                        .map((r) => {
                          const pctOfBest = best ? (r[metric] / best) * 100 : 0;
                          const behind = best - r[metric];
                          return (
                            <div key={r.userId}>
                              <div className="flex justify-between text-xs">
                                <span className="font-medium">{r.name}</span>
                                <span>{formatMetric(metric, r[metric])}</span>
                              </div>
                              <div className="mt-1 h-2 overflow-hidden rounded bg-muted">
                                <div
                                  className={cn("h-full", behind === 0 ? "bg-primary" : "bg-primary/50")}
                                  style={{ width: `${pctOfBest}%` }}
                                />
                              </div>
                              <div className="mt-0.5 text-[11px] text-muted-foreground">
                                {behind === 0
                                  ? "Highest"
                                  : `${formatMetric(metric, behind)} behind (${(100 - pctOfBest).toFixed(1)}%)`}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ── Footer ── */}
      <div className="flex items-center justify-between border-t bg-card px-4 py-2 text-xs text-muted-foreground">
        <span>
          {rows.length} salesm{rows.length === 1 ? "an" : "en"}
        </span>
        <span>Sales are before credit notes.</span>
      </div>
    </div>
  );
}
