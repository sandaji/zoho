import {
  endOfDay,
  endOfMonth,
  startOfDay,
  startOfMonth,
  startOfQuarter,
  startOfYear,
  subDays,
  subMonths,
} from "date-fns";
import { apiClient } from "@/lib/api-client";

// ─── Formatting ──────────────────────────────────────────────────────────────

/** KSh 1,234,567 (whole shillings; the ledger posts whole shillings). */
export const ksh = (n: number | null | undefined) =>
  `KSh ${Math.round(Number(n ?? 0)).toLocaleString("en-KE")}`;

/** 1.2M / 340K, for chart axes and tight spaces. */
export const compact = (n: number) =>
  new Intl.NumberFormat("en-KE", { notation: "compact", maximumFractionDigits: 1 }).format(n);

export const kshCompact = (n: number) => `${n < 0 ? "-" : ""}KSh ${compact(Math.abs(n))}`;

export const pct = (n: number | null | undefined, digits = 1) =>
  n === null || n === undefined ? "—" : `${n.toFixed(digits)}%`;

export const days = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : `${n.toFixed(0)} days`;

// ─── Shared types ────────────────────────────────────────────────────────────

export interface Cmp {
  base: number;
  change: number;
  changePct: number | null;
  /** null when nothing changed */
  favourable: boolean | null;
}

export function cmpOf(actual: number, base: number, higherIsBetter: boolean): Cmp {
  const change = actual - base;
  return {
    base,
    change,
    changePct: base !== 0 ? (change / Math.abs(base)) * 100 : null,
    favourable: Math.abs(change) < 0.5 ? null : higherIsBetter ? change > 0 : change < 0,
  };
}

export interface DashboardAlert {
  id: string;
  severity: "critical" | "warning" | "info";
  title: string;
  message: string;
  accountId?: string;
}

// ─── Cash flow ───────────────────────────────────────────────────────────────

export interface CashFlowDashboard {
  period: { startDate: string; endDate: string; days: number };
  previousPeriod: { startDate: string; endDate: string };
  cash: {
    onHand: number;
    opening: number;
    previousClosing: number;
    change: number;
    target: { value: number; source: "custom" | "default"; basis: string };
    belowTarget: boolean;
    byAccount: Array<{ accountId: string; code: string; name: string; balance: number }>;
    runwayMonths: number | null;
    avgMonthlyNet: number;
  };
  liquidity: {
    currentAssets: number;
    currentLiabilities: number;
    quickAssets: number;
    workingCapital: number;
    quickRatio: number | null;
    workingCapitalRatio: number | null;
    previousQuickRatio: number | null;
    previousWorkingCapitalRatio: number | null;
  };
  cashConversionCycle: {
    dio: number | null;
    dso: number | null;
    dpo: number | null;
    ccc: number | null;
    previous: { dio: number | null; dso: number | null; dpo: number | null; ccc: number | null };
    inputs: { cogs: number; creditSales: number; purchases: number; days: number };
  };
  grossMargin: {
    revenue: number;
    cogs: number;
    grossProfit: number;
    margin: number;
    previousMargin: number;
  };
  cashFlow: {
    operating: number;
    investing: number;
    financing: number;
    capex: number;
    freeCashFlow: number;
    net: number;
    inflow: number;
    outflow: number;
    previous: { operating: number; freeCashFlow: number; net: number };
    reconciles: boolean;
  };
  categories: Array<{
    key: string;
    label: string;
    section: "operating" | "investing" | "financing";
    net: number;
    previous: number;
  }>;
  waterfall: Array<{ key: string; label: string; value: number; kind: "total" | "delta" }>;
  monthly: Array<{
    key: number;
    label: string;
    inflow: number;
    outflow: number;
    net: number;
    operating: number;
    operatingOutflow: number;
    freeCashFlow: number;
    closing: number;
  }>;
  alerts: DashboardAlert[];
  generatedAt: string;
}

// ─── Profit & loss ───────────────────────────────────────────────────────────

export interface PnlLine {
  accountId: string;
  code: string;
  name: string;
  category: string;
  amount: number;
  previous: number;
  budget: number | null;
  vsPrevious: Cmp;
  vsBudget: Cmp | null;
}

export interface PnlKpi {
  key: string;
  label: string;
  unit: "amount" | "percent";
  current: number;
  previous: number;
  budget: number | null;
  vsPrevious: Cmp;
  vsBudget: Cmp | null;
}

export interface PnlDashboard {
  period: { startDate: string; endDate: string };
  previousPeriod: { startDate: string; endDate: string };
  hasBudget: boolean;
  comparisonBasis: "budget" | "prior";
  thresholdPct: number;
  kpis: PnlKpi[];
  bridge: Array<{ key: string; label: string; value: number; kind: "total" | "delta" }>;
  drivers: Array<{ key: string; label: string; effect: number }>;
  diagnosis: "revenue" | "cogs" | "opex" | "mixed" | "on_track";
  netIncomeChange: number;
  sections: {
    revenue: PnlLine[];
    cogs: PnlLine[];
    operatingExpenses: Array<{
      category: string;
      amount: number;
      previous: number;
      budget: number | null;
      vsPrevious: Cmp;
      vsBudget: Cmp | null;
      accounts: PnlLine[];
    }>;
    otherIncome: PnlLine[];
    belowTheLine: PnlLine[];
  };
  totals: {
    current: Record<string, number>;
    previous: Record<string, number>;
    budget: Record<string, number> | null;
  };
  monthly: Array<{
    key: number;
    label: string;
    revenue: number;
    cogs: number;
    opex: number;
    grossProfit: number;
    netIncome: number;
  }>;
  revenueByCategory: Array<{
    category: string;
    amount: number;
    quantity: number;
    previous: number;
    share: number;
    vsPrevious: Cmp;
  }>;
  revenueReconciliation: { ledgerRevenue: number; salesDocuments: number; difference: number };
  alerts: DashboardAlert[];
  generatedAt: string;
}

export interface AccountActivity {
  account: { id: string; code: string; name: string; type: string };
  totals: { debit: number; credit: number; net: number; count: number };
  truncated: boolean;
  lines: Array<{
    id: string;
    entryId: string;
    entryNo: string;
    date: string;
    description: string;
    sourceType: string | null;
    debit: number;
    credit: number;
  }>;
}

// ─── Fetchers ────────────────────────────────────────────────────────────────

export interface DashboardQuery {
  startDate: Date;
  endDate: Date;
  /** Empty or undefined = all branches */
  branchId?: string;
}

function params(q: DashboardQuery, extra: Record<string, string | number | undefined> = {}) {
  const p = new URLSearchParams({
    startDate: q.startDate.toISOString(),
    endDate: q.endDate.toISOString(),
  });
  if (q.branchId) p.set("branchId", q.branchId);
  for (const [k, v] of Object.entries(extra)) {
    if (v !== undefined && v !== "") p.set(k, String(v));
  }
  return p.toString();
}

export const fetchCashFlowDashboard = (q: DashboardQuery, targetCash?: number) =>
  apiClient.request<CashFlowDashboard>(
    `/v1/finance/dashboards/cash-flow?${params(q, { targetCash })}`,
    "GET",
  );

export const fetchPnlDashboard = (q: DashboardQuery, thresholdPct?: number) =>
  apiClient.request<PnlDashboard>(
    `/v1/finance/dashboards/profit-loss?${params(q, { thresholdPct })}`,
    "GET",
  );

export const fetchAccountActivity = (q: DashboardQuery, accountId: string) =>
  apiClient.request<AccountActivity>(
    `/v1/finance/dashboards/account-activity?${params(q, { accountId, limit: 200 })}`,
    "GET",
  );

// ─── Period presets ──────────────────────────────────────────────────────────

export type PresetId =
  | "this_month"
  | "last_month"
  | "last_30"
  | "this_quarter"
  | "this_year"
  | "custom";

export const PRESETS: Array<{ id: PresetId; label: string }> = [
  { id: "this_month", label: "This month" },
  { id: "last_month", label: "Last month" },
  { id: "last_30", label: "Last 30 days" },
  { id: "this_quarter", label: "This quarter" },
  { id: "this_year", label: "This year" },
  { id: "custom", label: "Custom range" },
];

export function resolvePreset(id: PresetId, now = new Date()): { start: Date; end: Date } {
  switch (id) {
    case "last_month": {
      const lastMonth = subMonths(now, 1);
      return { start: startOfMonth(lastMonth), end: endOfDay(endOfMonth(lastMonth)) };
    }
    case "last_30":
      return { start: startOfDay(subDays(now, 29)), end: endOfDay(now) };
    case "this_quarter":
      return { start: startOfQuarter(now), end: endOfDay(now) };
    case "this_year":
      return { start: startOfYear(now), end: endOfDay(now) };
    case "this_month":
    default:
      return { start: startOfMonth(now), end: endOfDay(now) };
  }
}
