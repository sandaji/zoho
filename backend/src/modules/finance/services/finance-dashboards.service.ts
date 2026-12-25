/**
 * FinanceDashboardsService: the figures behind the Cash Flow and Profit & Loss
 * dashboards.
 *
 * Everything is read from the general ledger (journal lines joined to the chart
 * of accounts), the same source as FinanceAnalyticsService, but with the real
 * account structure instead of estimates:
 *
 *  - cost of goods sold is the COGS account(s), not a percentage of revenue;
 *  - cash flow is the direct method: every journal entry that moves a cash,
 *    bank or M-Pesa account is classified by what it was for (customer receipts,
 *    supplier payments, payroll, expenses, taxes, refunds, capex ...), so the
 *    waterfall bridges opening cash to closing cash exactly;
 *  - the cash conversion cycle uses receivables, payables and stock balances.
 *
 * Accounts are recognised by their code (the defaults in DEFAULT_ACCOUNTS) and
 * by their category / name, see roleOf(). If a chart uses different names,
 * that is the one place to adjust.
 */

import { prisma } from "@core/database/db";
import { Prisma } from "../../../generated";
import { AppError, ErrorCode } from "@core/errors/errors";
import { DEFAULT_ACCOUNTS } from "./accounting.service";
import { PeriodService } from "./period.service";

// ─── Account classification ──────────────────────────────────────────────────

export type AcctType = "asset" | "liability" | "equity" | "revenue" | "expense";

export type Role =
  | "cash"
  | "receivable"
  | "payable"
  | "inventory"
  | "vat"
  | "customerCredit"
  | "cogs"
  | "fixedAsset"
  | "financing"
  | "payroll"
  | "depreciation"
  | "interest"
  | "incomeTax"
  | "otherIncome"
  | "other";

interface Acct {
  id: string;
  code: string;
  name: string;
  type: AcctType;
  category: string;
  role: Role;
}

const CASH_CODES = new Set(["1001", "1002", "1003", "1004"]);

export function roleOf(code: string, name: string, type: AcctType, category: string): Role {
  if (type === "asset") {
    if (/fixed|non-?current|property|equipment|vehicle|furniture/i.test(category)) return "fixedAsset";
    if (CASH_CODES.has(code) || /\b(cash|bank|m-?pesa|mobile money)\b/i.test(name)) return "cash";
    if (code === DEFAULT_ACCOUNTS.ACCOUNTS_RECEIVABLE.code) return "receivable";
    if (code === DEFAULT_ACCOUNTS.INVENTORY_ASSET.code) return "inventory";
    return "other";
  }
  if (type === "liability") {
    if (code === DEFAULT_ACCOUNTS.ACCOUNTS_PAYABLE.code) return "payable";
    if (code === DEFAULT_ACCOUNTS.SALES_TAX_PAYABLE.code) return "vat";
    if (code === DEFAULT_ACCOUNTS.CUSTOMER_CREDITS.code) return "customerCredit";
    if (/non-?current|long[- ]term|loan|borrowing/i.test(`${category} ${name}`)) return "financing";
    return "other";
  }
  if (type === "equity") return "financing";
  if (type === "revenue") {
    return /other income|interest income|gain on|discount received|miscellaneous income/i.test(name)
      ? "otherIncome"
      : "other";
  }
  // expense
  if (
    code === DEFAULT_ACCOUNTS.COST_OF_GOODS.code ||
    /direct costs?/i.test(category) ||
    /cost of (goods|sales)/i.test(name)
  ) {
    return "cogs";
  }
  if (/depreciation|amorti[sz]ation/i.test(name)) return "depreciation";
  if (/income tax|corporat(e|ion) tax/i.test(name)) return "incomeTax";
  if (/\binterest\b|finance cost|loan charges/i.test(name)) return "interest";
  if (/salar|wage|payroll|nssf|shif|nhif|paye|staff (cost|welfare)|bonus|commission/i.test(name)) {
    return "payroll";
  }
  return "other";
}

async function loadAccounts(): Promise<Map<string, Acct>> {
  const rows = await prisma.chartOfAccount.findMany({
    select: {
      id: true,
      account_code: true,
      account_name: true,
      account_type: true,
      category: true,
    },
  });
  const map = new Map<string, Acct>();
  for (const r of rows) {
    const type = r.account_type as AcctType;
    const category = r.category ?? "";
    map.set(r.id, {
      id: r.id,
      code: r.account_code,
      name: r.account_name,
      type,
      category,
      role: roleOf(r.account_code, r.account_name, type, category),
    });
  }
  return map;
}

// ─── Ledger access ───────────────────────────────────────────────────────────

type Flow = { debit: number; credit: number };
type Flows = Map<string, Flow>;

const net = (flows: Flows, accountId: string) => {
  const f = flows.get(accountId);
  return f ? f.debit - f.credit : 0;
};

function branchSql(branchIds?: string[]) {
  return branchIds && branchIds.length > 0
    ? Prisma.sql`AND jh.branch_id IN (${Prisma.join(branchIds)})`
    : Prisma.empty;
}

/** Debits and credits per account up to `end` (from `start` when given). */
async function ledgerByAccount(
  end: Date,
  start: Date | null,
  branchIds?: string[],
): Promise<Flows> {
  const rows = await prisma.$queryRaw<{ id: string; debit: number; credit: number }[]>(Prisma.sql`
    SELECT jl.account_id AS id,
           COALESCE(SUM(jl.debit), 0)::FLOAT8  AS debit,
           COALESCE(SUM(jl.credit), 0)::FLOAT8 AS credit
    FROM journal_lines jl
    JOIN journal_headers jh ON jh.id = jl.header_id
    WHERE jh.entry_date <= ${end}
      ${start ? Prisma.sql`AND jh.entry_date >= ${start}` : Prisma.empty}
      ${branchSql(branchIds)}
    GROUP BY jl.account_id
  `);
  const map: Flows = new Map();
  for (const r of rows) map.set(r.id, { debit: Number(r.debit), credit: Number(r.credit) });
  return map;
}

interface CashEntryRow {
  header_id: string;
  entry_date: Date;
  account_id: string;
  debit: number;
  credit: number;
}

/** Every line of every journal entry in the range that touches a cash account. */
async function cashEntries(
  cashIds: string[],
  start: Date,
  end: Date,
  branchIds?: string[],
): Promise<CashEntryRow[]> {
  if (cashIds.length === 0) return [];
  return prisma.$queryRaw<CashEntryRow[]>(Prisma.sql`
    SELECT jl.header_id, jh.entry_date, jl.account_id,
           jl.debit::FLOAT8 AS debit, jl.credit::FLOAT8 AS credit
    FROM journal_lines jl
    JOIN journal_headers jh ON jh.id = jl.header_id
    WHERE jh.entry_date >= ${start} AND jh.entry_date <= ${end}
      ${branchSql(branchIds)}
      AND jl.header_id IN (
        SELECT x.header_id
        FROM journal_lines x
        JOIN journal_headers h2 ON h2.id = x.header_id
        WHERE x.account_id IN (${Prisma.join(cashIds)})
          AND h2.entry_date >= ${start} AND h2.entry_date <= ${end}
      )
    ORDER BY jh.entry_date ASC, jl.header_id ASC
  `);
}

// ─── Small helpers ───────────────────────────────────────────────────────────

const MS_DAY = 86_400_000;
const r0 = (n: number) => Math.round(n);
const r2 = (n: number) => Math.round(n * 100) / 100;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const monthKey = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();
const monthLabel = (key: number) => `${MONTHS[key % 12]} ${String(Math.floor(key / 12)).slice(2)}`;
function monthsBetween(start: Date, end: Date): number[] {
  const out: number[] = [];
  for (let k = monthKey(start); k <= monthKey(end) && out.length < 60; k++) out.push(k);
  return out;
}

export interface Cmp {
  base: number;
  change: number;
  changePct: number | null;
  /** null when nothing changed */
  favourable: boolean | null;
}

function cmp(actual: number, base: number, higherIsBetter: boolean): Cmp {
  const change = actual - base;
  return {
    base: r2(base),
    change: r2(change),
    changePct: base !== 0 ? r2((change / Math.abs(base)) * 100) : null,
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

const fmtKes = (n: number) => `KSh ${Math.round(n).toLocaleString("en-KE")}`;

/** Days a balance is "worth" of a flow; 0 when there is no balance, null when it cannot be worked out. */
function daysOf(avgBalance: number, flow: number, days: number): number | null {
  if (avgBalance <= 0.5) return 0;
  if (flow <= 0.5) return null;
  return (avgBalance / flow) * days;
}

// ─── Ledger completeness ─────────────────────────────────────────────────────

/**
 * Warnings that the figures on a dashboard are incomplete because something never
 * reached the ledger: sales and approved credit notes with no journal entry (made
 * while no fiscal period was open), and no open fiscal period for today.
 */
async function ledgerGapAlerts(
  start: Date,
  end: Date,
  branchIds?: string[],
): Promise<DashboardAlert[]> {
  const alerts: DashboardAlert[] = [];
  const now = new Date();
  const branch =
    branchIds && branchIds.length > 0
      ? Prisma.sql`AND d."branchId" IN (${Prisma.join(branchIds)})`
      : Prisma.empty;

  const findOpenToday = () =>
    prisma.fiscalPeriod.findFirst({
      where: { startDate: { lte: now }, endDate: { gte: now }, status: "open" },
      select: { id: true },
    });

  const [gaps, openFirst] = await Promise.all([
    prisma.$queryRaw<{ kind: string; count: number; total: number }[]>(Prisma.sql`
      SELECT CASE WHEN d.type = 'INVOICE' THEN 'sale' ELSE 'credit_note' END AS kind,
             COUNT(*)::INT AS count,
             COALESCE(SUM(ABS(d.total)), 0)::FLOAT8 AS total
      FROM sales_documents d
      WHERE d.issue_date >= ${start} AND d.issue_date <= ${end}
        AND (
          (d.type = 'INVOICE' AND d.status IN ('PAID', 'PARTIALLY_PAID', 'SENT'))
          OR (d.type = 'CREDIT_NOTE' AND d.status = 'CLOSED')
        )
        ${branch}
        AND NOT EXISTS (
          SELECT 1 FROM journal_headers h
          WHERE h.source_type = 'SALES_DOCUMENT' AND h.source_id = d.id
        )
      GROUP BY 1
    `),
    findOpenToday(),
  ]);

  // A new calendar year has no fiscal year until something creates it; do that now so the
  // alert below only appears when a period really cannot be opened (closed on purpose, or locked).
  let openToday = openFirst;
  if (!openToday) {
    await PeriodService.ensureFiscalYearFor(now);
    openToday = await findOpenToday();
  }

  if (!openToday) {
    alerts.push({
      id: "no-open-period",
      severity: "critical",
      title: "No open fiscal period for today",
      message:
        "Customers are still being served, but new sales, payments and receipts will not reach the ledger until a fiscal period is open. Open or unlock one under Finance settings; the missed entries can be posted afterwards with the backfill scripts.",
    });
  }

  for (const g of gaps) {
    const n = Number(g.count);
    const isSale = g.kind === "sale";
    alerts.push({
      id: `ledger-gap-${g.kind}`,
      severity: "critical",
      title: isSale
        ? `${n} sale${n === 1 ? " is" : "s are"} not in the ledger`
        : `${n} credit note${n === 1 ? " is" : "s are"} not in the ledger`,
      message: `${fmtKes(Number(g.total))} ${isSale ? "of sales" : "of credit notes"} in this period ${n === 1 ? "was" : "were"} recorded while no fiscal period was open, so revenue, cash and cost of goods here are understated. Open the period, then run "npm run backfill:sale-journals:apply" in the backend.`,
    });
  }
  return alerts;
}

// ─── Cash flow ───────────────────────────────────────────────────────────────

type Section = "operating" | "investing" | "financing";

const CASH_CATEGORIES = {
  customer_receipts: { label: "Customer receipts", section: "operating" as Section },
  other_operating_in: { label: "Other operating receipts", section: "operating" as Section },
  customer_refunds: { label: "Customer refunds", section: "operating" as Section },
  supplier_payments: { label: "Supplier payments", section: "operating" as Section },
  payroll: { label: "Payroll", section: "operating" as Section },
  operating_expenses: { label: "Operating expenses", section: "operating" as Section },
  taxes: { label: "Taxes (VAT & income tax)", section: "operating" as Section },
  other_operating_out: { label: "Other operating payments", section: "operating" as Section },
  capex: { label: "Capital expenditure", section: "investing" as Section },
  asset_proceeds: { label: "Asset sale proceeds", section: "investing" as Section },
  financing_in: { label: "Capital & loans received", section: "financing" as Section },
  financing_out: { label: "Loan repayments & drawings", section: "financing" as Section },
};
type CashCategoryKey = keyof typeof CASH_CATEGORIES;
const CASH_CATEGORY_ORDER = Object.keys(CASH_CATEGORIES) as CashCategoryKey[];

/** What a journal entry that moved cash was for, judged by the accounts on its other lines. */
function classifyCashEntry(
  cashNet: number,
  roles: Set<Role>,
  types: Set<AcctType>,
): CashCategoryKey {
  const hasRevenue = types.has("revenue");
  const hasExpense = types.has("expense");
  const toCustomers = hasRevenue || roles.has("receivable") || roles.has("customerCredit");

  if (cashNet > 0) {
    if (roles.has("fixedAsset")) return "asset_proceeds";
    if (roles.has("financing")) return "financing_in";
    if (toCustomers) return "customer_receipts";
    return "other_operating_in";
  }

  if (roles.has("fixedAsset")) return "capex";
  if (roles.has("financing")) return "financing_out";
  if (toCustomers) return "customer_refunds";
  if (roles.has("payable") || roles.has("inventory")) return "supplier_payments";
  if (roles.has("incomeTax")) return "taxes";
  if (roles.has("payroll")) return "payroll";
  if (hasExpense) {
    const onlyCogs = !["other", "payroll", "depreciation", "interest", "incomeTax"].some((r) =>
      roles.has(r as Role),
    );
    return onlyCogs ? "supplier_payments" : "operating_expenses";
  }
  if (roles.has("vat")) return "taxes";
  return "other_operating_out";
}

interface CashPeriod {
  opening: number;
  closing: number;
  net: number;
  inflow: number;
  outflow: number;
  byCategory: Record<CashCategoryKey, number>;
  operating: number;
  investing: number;
  financing: number;
  capex: number;
  freeCashFlow: number;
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
  revenue: number;
  cogs: number;
  grossProfit: number;
  creditSales: number;
  purchases: number;
  dio: number | null;
  dso: number | null;
  dpo: number | null;
  ccc: number | null;
  days: number;
}

function cashPeriod(args: {
  accounts: Map<string, Acct>;
  cashIds: Set<string>;
  start: Date;
  end: Date;
  opening: Flows;
  closing: Flows;
  flows: Flows;
  entries: CashEntryRow[];
}): CashPeriod {
  const { accounts, cashIds, start, end, opening, closing, flows, entries } = args;
  const days = Math.max(1, Math.round((end.getTime() - start.getTime() + 1) / MS_DAY));

  const sumRole = (bal: Flows, role: Role) => {
    let s = 0;
    for (const a of accounts.values()) if (a.role === role) s += net(bal, a.id);
    return s;
  };

  // Opening / closing cash straight from the ledger
  const openingCash = sumRole(opening, "cash");
  const closingCash = sumRole(closing, "cash");

  // Classify every entry that moved cash
  type Agg = { date: Date; cashNet: number; roles: Set<Role>; types: Set<AcctType> };
  const headers = new Map<string, Agg>();
  for (const row of entries) {
    let agg = headers.get(row.header_id);
    if (!agg) {
      agg = { date: new Date(row.entry_date), cashNet: 0, roles: new Set(), types: new Set() };
      headers.set(row.header_id, agg);
    }
    if (cashIds.has(row.account_id)) {
      agg.cashNet += Number(row.debit) - Number(row.credit);
    } else {
      const a = accounts.get(row.account_id);
      if (a) {
        agg.roles.add(a.role);
        agg.types.add(a.type);
      }
    }
  }

  const byCategory = Object.fromEntries(CASH_CATEGORY_ORDER.map((k) => [k, 0])) as Record<
    CashCategoryKey,
    number
  >;
  const monthMap = new Map<
    number,
    { inflow: number; outflow: number; operating: number; operatingOutflow: number; capex: number }
  >();
  for (const k of monthsBetween(start, end)) {
    monthMap.set(k, { inflow: 0, outflow: 0, operating: 0, operatingOutflow: 0, capex: 0 });
  }

  let inflow = 0;
  let outflow = 0;
  for (const agg of headers.values()) {
    if (Math.abs(agg.cashNet) < 0.5) continue; // a transfer between cash accounts
    const key = classifyCashEntry(agg.cashNet, agg.roles, agg.types);
    byCategory[key] += agg.cashNet;
    if (agg.cashNet > 0) inflow += agg.cashNet;
    else outflow += -agg.cashNet;

    const m = monthMap.get(monthKey(agg.date));
    if (m) {
      if (agg.cashNet > 0) m.inflow += agg.cashNet;
      else m.outflow += -agg.cashNet;
      if (CASH_CATEGORIES[key].section === "operating") {
        m.operating += agg.cashNet;
        if (agg.cashNet < 0) m.operatingOutflow += -agg.cashNet;
      }
      if (key === "capex") m.capex += agg.cashNet;
    }
  }

  const sumSection = (section: Section) =>
    CASH_CATEGORY_ORDER.filter((k) => CASH_CATEGORIES[k].section === section).reduce(
      (s, k) => s + byCategory[k],
      0,
    );
  const operating = sumSection("operating");
  const investing = sumSection("investing");
  const financing = sumSection("financing");
  const capex = byCategory.capex; // negative when money went out
  const netChange = inflow - outflow;

  let running = openingCash;
  const monthly = [...monthMap.entries()].map(([key, m]) => {
    const monthNet = m.inflow - m.outflow;
    running += monthNet;
    return {
      key,
      label: monthLabel(key),
      inflow: r0(m.inflow),
      outflow: r0(m.outflow),
      net: r0(monthNet),
      operating: r0(m.operating),
      operatingOutflow: r0(m.operatingOutflow),
      freeCashFlow: r0(m.operating + m.capex),
      closing: r0(running),
    };
  });

  // Margin and working-capital inputs
  let revenue = 0;
  let cogs = 0;
  let creditSales = 0;
  let purchases = 0;
  for (const a of accounts.values()) {
    const f = flows.get(a.id);
    if (!f) continue;
    if (a.type === "revenue") revenue += f.credit - f.debit;
    if (a.role === "cogs") cogs += f.debit - f.credit;
    if (a.role === "receivable") creditSales += f.debit; // billed on account, VAT included
    if (a.role === "payable") purchases += f.credit; // bills received, VAT included
  }

  const avg = (role: Role, sign: 1 | -1) =>
    (sign * sumRole(opening, role) + sign * sumRole(closing, role)) / 2;
  const dio = daysOf(avg("inventory", 1), cogs, days);
  const dso = daysOf(avg("receivable", 1), creditSales, days);
  const dpo = daysOf(avg("payable", -1), purchases, days);
  const ccc = dio === null || dso === null || dpo === null ? null : dio + dso - dpo;

  return {
    opening: r0(openingCash),
    closing: r0(closingCash),
    net: r0(netChange),
    inflow: r0(inflow),
    outflow: r0(outflow),
    byCategory,
    operating: r0(operating),
    investing: r0(investing),
    financing: r0(financing),
    capex: r0(capex),
    freeCashFlow: r0(operating + capex),
    monthly,
    revenue: r0(revenue),
    cogs: r0(cogs),
    grossProfit: r0(revenue - cogs),
    creditSales: r0(creditSales),
    purchases: r0(purchases),
    dio: dio === null ? null : r2(dio),
    dso: dso === null ? null : r2(dso),
    dpo: dpo === null ? null : r2(dpo),
    ccc: ccc === null ? null : r2(ccc),
    days,
  };
}

function liquidity(accounts: Map<string, Acct>, bal: Flows) {
  let currentAssets = 0;
  let currentLiabilities = 0;
  let cash = 0;
  let receivable = 0;
  for (const a of accounts.values()) {
    const n = net(bal, a.id);
    const cat = a.category.trim();
    if (a.type === "asset" && /^current assets?$/i.test(cat)) currentAssets += n;
    if (a.type === "liability" && /^current liabilit/i.test(cat)) currentLiabilities += -n;
    if (a.role === "cash") cash += n;
    if (a.role === "receivable") receivable += n;
  }
  const quickAssets = cash + receivable;
  return {
    currentAssets: r0(currentAssets),
    currentLiabilities: r0(currentLiabilities),
    quickAssets: r0(quickAssets),
    workingCapital: r0(currentAssets - currentLiabilities),
    quickRatio: currentLiabilities > 0.5 ? r2(quickAssets / currentLiabilities) : null,
    workingCapitalRatio: currentLiabilities > 0.5 ? r2(currentAssets / currentLiabilities) : null,
  };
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

interface RawLine {
  acct: Acct;
  amount: number;
  previous: number;
  budget: number | null;
}

interface PnlTotals {
  revenue: number;
  otherIncome: number;
  cogs: number;
  grossProfit: number;
  grossMargin: number;
  opex: number;
  ebitda: number;
  ebitdaMargin: number;
  depreciation: number;
  interest: number;
  incomeTax: number;
  netIncome: number;
  netMargin: number;
}

function totalsOf(lines: RawLine[], pick: (l: RawLine) => number): PnlTotals {
  const sum = (pred: (a: Acct) => boolean) =>
    lines.filter((l) => pred(l.acct)).reduce((s, l) => s + pick(l), 0);
  const revenue = sum((a) => a.type === "revenue" && a.role !== "otherIncome");
  const otherIncome = sum((a) => a.type === "revenue" && a.role === "otherIncome");
  const cogs = sum((a) => a.role === "cogs");
  const depreciation = sum((a) => a.role === "depreciation");
  const interest = sum((a) => a.role === "interest");
  const incomeTax = sum((a) => a.role === "incomeTax");
  const opex = sum(
    (a) =>
      a.type === "expense" &&
      !["cogs", "depreciation", "interest", "incomeTax"].includes(a.role),
  );
  const grossProfit = revenue - cogs;
  const ebitda = grossProfit - opex;
  const netIncome = ebitda + otherIncome - depreciation - interest - incomeTax;
  return {
    revenue,
    otherIncome,
    cogs,
    grossProfit,
    grossMargin: revenue > 0 ? (grossProfit / revenue) * 100 : 0,
    opex,
    ebitda,
    ebitdaMargin: revenue > 0 ? (ebitda / revenue) * 100 : 0,
    depreciation,
    interest,
    incomeTax,
    netIncome,
    netMargin: revenue > 0 ? (netIncome / revenue) * 100 : 0,
  };
}

// ─── Service ─────────────────────────────────────────────────────────────────

export class FinanceDashboardsService {
  // ===========================================================================
  // CASH FLOW DASHBOARD
  // ===========================================================================

  static async getCashFlowDashboard(input: {
    startDate: Date;
    endDate: Date;
    branchIds?: string[];
    /** The cash level the business wants to stay above. Defaults to a month of operating outflows. */
    targetCash?: number | null;
  }) {
    const { startDate, endDate, branchIds } = input;
    const spanMs = endDate.getTime() - startDate.getTime() + 1;
    const prevEnd = new Date(startDate.getTime() - 1);
    const prevStart = new Date(startDate.getTime() - spanMs);

    const accounts = await loadAccounts();
    const cashIdList = [...accounts.values()].filter((a) => a.role === "cash").map((a) => a.id);
    const cashIds = new Set(cashIdList);

    const [balBeforePrev, balStart, balEnd, flowsCur, flowsPrev, entriesCur, entriesPrev] =
      await Promise.all([
        ledgerByAccount(new Date(prevStart.getTime() - 1), null, branchIds),
        ledgerByAccount(prevEnd, null, branchIds),
        ledgerByAccount(endDate, null, branchIds),
        ledgerByAccount(endDate, startDate, branchIds),
        ledgerByAccount(prevEnd, prevStart, branchIds),
        cashEntries(cashIdList, startDate, endDate, branchIds),
        cashEntries(cashIdList, prevStart, prevEnd, branchIds),
      ]);

    const cur = cashPeriod({
      accounts,
      cashIds,
      start: startDate,
      end: endDate,
      opening: balStart,
      closing: balEnd,
      flows: flowsCur,
      entries: entriesCur,
    });
    const prev = cashPeriod({
      accounts,
      cashIds,
      start: prevStart,
      end: prevEnd,
      opening: balBeforePrev,
      closing: balStart,
      flows: flowsPrev,
      entries: entriesPrev,
    });

    const liq = liquidity(accounts, balEnd);
    const prevLiq = liquidity(accounts, balStart);

    // Cash on hand by account
    const byAccount = [...accounts.values()]
      .filter((a) => a.role === "cash")
      .map((a) => ({ accountId: a.id, code: a.code, name: a.name, balance: r0(net(balEnd, a.id)) }))
      .filter((a) => a.balance !== 0)
      .sort((x, y) => y.balance - x.balance);

    // Target and runway
    const operatingOutflowPerMonth =
      (cur.monthly.reduce((s, m) => s + m.operatingOutflow, 0) / cur.days) * 30;
    const customTarget =
      typeof input.targetCash === "number" && Number.isFinite(input.targetCash) && input.targetCash > 0
        ? input.targetCash
        : null;
    const target = {
      value: r0(customTarget ?? operatingOutflowPerMonth),
      source: customTarget !== null ? ("custom" as const) : ("default" as const),
      basis: customTarget !== null ? "Target set on this page" : "One month of operating outflows",
    };

    const recent = cur.monthly.slice(-3);
    const avgMonthlyNet = recent.length ? recent.reduce((s, m) => s + m.net, 0) / recent.length : 0;
    const runwayMonths = avgMonthlyNet < -0.5 && cur.closing > 0 ? r2(cur.closing / -avgMonthlyNet) : null;

    // Waterfall: opening -> each category -> closing
    const waterfall: Array<{ key: string; label: string; value: number; kind: "total" | "delta" }> = [
      { key: "opening", label: "Opening cash", value: cur.opening, kind: "total" },
    ];
    for (const k of CASH_CATEGORY_ORDER) {
      const v = r0(cur.byCategory[k]);
      if (v !== 0) waterfall.push({ key: k, label: CASH_CATEGORIES[k].label, value: v, kind: "delta" });
    }
    waterfall.push({ key: "closing", label: "Closing cash", value: cur.closing, kind: "total" });

    const categories = CASH_CATEGORY_ORDER.map((k) => ({
      key: k,
      label: CASH_CATEGORIES[k].label,
      section: CASH_CATEGORIES[k].section,
      net: r0(cur.byCategory[k]),
      previous: r0(prev.byCategory[k]),
    })).filter((c) => c.net !== 0 || c.previous !== 0);

    // Alerts
    const alerts: DashboardAlert[] = await ledgerGapAlerts(startDate, endDate, branchIds);
    if (cur.closing < target.value) {
      alerts.push({
        id: "cash-below-target",
        severity: cur.closing < target.value * 0.5 ? "critical" : "warning",
        title: "Cash is below target",
        message: `Cash on hand is ${fmtKes(cur.closing)} against a target of ${fmtKes(target.value)} (${target.basis.toLowerCase()}).`,
      });
    }
    if (liq.quickRatio !== null && liq.quickRatio < 1) {
      alerts.push({
        id: "quick-ratio",
        severity: liq.quickRatio < 0.5 ? "critical" : "warning",
        title: "Quick ratio is below 1",
        message: `Cash and receivables (${fmtKes(liq.quickAssets)}) do not cover current liabilities (${fmtKes(liq.currentLiabilities)}).`,
      });
    }
    if (liq.workingCapitalRatio !== null && liq.workingCapitalRatio < 1) {
      alerts.push({
        id: "working-capital",
        severity: "warning",
        title: "Working capital is negative",
        message: `Current assets are ${fmtKes(liq.currentAssets)} against current liabilities of ${fmtKes(liq.currentLiabilities)}.`,
      });
    }
    if (cur.operating < 0) {
      alerts.push({
        id: "operating-outflow",
        severity: "warning",
        title: "Operations used cash",
        message: `Operating cash flow was ${fmtKes(cur.operating)} for the period.`,
      });
    }
    if (runwayMonths !== null && runwayMonths < 3) {
      alerts.push({
        id: "runway",
        severity: runwayMonths < 1.5 ? "critical" : "warning",
        title: "Short cash runway",
        message: `At the recent burn of ${fmtKes(-avgMonthlyNet)} a month, cash lasts about ${runwayMonths.toFixed(1)} months.`,
      });
    }
    if (cur.ccc !== null && prev.ccc !== null && cur.ccc - prev.ccc >= 10) {
      alerts.push({
        id: "ccc",
        severity: "warning",
        title: "Cash conversion cycle is lengthening",
        message: `It went from ${prev.ccc.toFixed(0)} to ${cur.ccc.toFixed(0)} days, so cash is tied up for longer.`,
      });
    }
    const margin = cur.revenue > 0 ? (cur.grossProfit / cur.revenue) * 100 : 0;
    const prevMargin = prev.revenue > 0 ? (prev.grossProfit / prev.revenue) * 100 : 0;
    if (cur.revenue > 0 && prev.revenue > 0 && prevMargin - margin >= 2) {
      alerts.push({
        id: "gross-margin",
        severity: "warning",
        title: "Gross margin is falling",
        message: `Gross margin is ${margin.toFixed(1)}%, down from ${prevMargin.toFixed(1)}% in the previous period.`,
      });
    }

    return {
      period: { startDate, endDate, days: cur.days },
      previousPeriod: { startDate: prevStart, endDate: prevEnd },
      cash: {
        onHand: cur.closing,
        opening: cur.opening,
        previousClosing: prev.closing,
        change: cur.closing - cur.opening,
        target,
        belowTarget: cur.closing < target.value,
        byAccount,
        runwayMonths,
        avgMonthlyNet: r0(avgMonthlyNet),
      },
      liquidity: {
        ...liq,
        previousQuickRatio: prevLiq.quickRatio,
        previousWorkingCapitalRatio: prevLiq.workingCapitalRatio,
      },
      cashConversionCycle: {
        dio: cur.dio,
        dso: cur.dso,
        dpo: cur.dpo,
        ccc: cur.ccc,
        previous: { dio: prev.dio, dso: prev.dso, dpo: prev.dpo, ccc: prev.ccc },
        inputs: {
          cogs: cur.cogs,
          creditSales: cur.creditSales,
          purchases: cur.purchases,
          days: cur.days,
        },
      },
      grossMargin: {
        revenue: cur.revenue,
        cogs: cur.cogs,
        grossProfit: cur.grossProfit,
        margin: r2(margin),
        previousMargin: r2(prevMargin),
      },
      cashFlow: {
        operating: cur.operating,
        investing: cur.investing,
        financing: cur.financing,
        capex: -cur.capex,
        freeCashFlow: cur.freeCashFlow,
        net: cur.net,
        inflow: cur.inflow,
        outflow: cur.outflow,
        previous: {
          operating: prev.operating,
          freeCashFlow: prev.freeCashFlow,
          net: prev.net,
        },
        reconciles: Math.abs(cur.closing - cur.opening - cur.net) < 2,
      },
      categories,
      waterfall,
      monthly: cur.monthly,
      alerts,
      generatedAt: new Date(),
    };
  }

  // ===========================================================================
  // PROFIT & LOSS DASHBOARD
  // ===========================================================================

  static async getProfitLossDashboard(input: {
    startDate: Date;
    endDate: Date;
    branchIds?: string[];
    /** Variances at or above this percentage are flagged. */
    thresholdPct?: number;
  }) {
    const { startDate, endDate, branchIds } = input;
    const thresholdPct = input.thresholdPct && input.thresholdPct > 0 ? input.thresholdPct : 10;
    const spanMs = endDate.getTime() - startDate.getTime() + 1;
    const prevEnd = new Date(startDate.getTime() - 1);
    const prevStart = new Date(startDate.getTime() - spanMs);

    const accounts = await loadAccounts();

    const budgetWhere: Prisma.BudgetWhereInput = {
      period_start: { lte: endDate },
      period_end: { gte: startDate },
      status: { in: ["approved", "active", "closed"] },
      ...(branchIds && branchIds.length > 0
        ? { OR: [{ branch_id: null }, { branch_id: { in: branchIds } }] }
        : {}),
    };

    const [flowsCur, flowsPrev, budgets, monthlyRows, salesCur, salesPrev] = await Promise.all([
      ledgerByAccount(endDate, startDate, branchIds),
      ledgerByAccount(prevEnd, prevStart, branchIds),
      prisma.budget.findMany({ where: budgetWhere }),
      prisma.$queryRaw<{ month: Date; account_id: string; debit: number; credit: number }[]>(Prisma.sql`
        SELECT date_trunc('month', jh.entry_date) AS month,
               jl.account_id,
               COALESCE(SUM(jl.debit), 0)::FLOAT8  AS debit,
               COALESCE(SUM(jl.credit), 0)::FLOAT8 AS credit
        FROM journal_lines jl
        JOIN journal_headers jh ON jh.id = jl.header_id
        JOIN chart_of_accounts coa ON coa.id = jl.account_id
        WHERE jh.entry_date >= ${startDate} AND jh.entry_date <= ${endDate}
          AND coa.account_type IN ('revenue', 'expense')
          ${branchSql(branchIds)}
        GROUP BY 1, jl.account_id
      `),
      FinanceDashboardsService.salesByCategory(startDate, endDate, branchIds),
      FinanceDashboardsService.salesByCategory(prevStart, prevEnd, branchIds),
    ]);

    // Budget per account, prorated when a budget period is only partly inside the range
    const budgetByAccount = new Map<string, number>();
    for (const b of budgets) {
      const spanBudget = b.period_end.getTime() - b.period_start.getTime();
      const overlap =
        Math.min(endDate.getTime(), b.period_end.getTime()) -
        Math.max(startDate.getTime(), b.period_start.getTime());
      const factor = spanBudget <= 0 ? 1 : Math.min(1, Math.max(0, overlap / spanBudget));
      budgetByAccount.set(
        b.account_id,
        (budgetByAccount.get(b.account_id) ?? 0) + Number(b.budgeted_amount) * factor,
      );
    }
    const hasBudget = budgetByAccount.size > 0;

    const amountOf = (a: Acct, f: Flow | undefined) =>
      !f ? 0 : a.type === "revenue" ? f.credit - f.debit : f.debit - f.credit;

    const raw: RawLine[] = [];
    for (const a of accounts.values()) {
      if (a.type !== "revenue" && a.type !== "expense") continue;
      const amount = amountOf(a, flowsCur.get(a.id));
      const previous = amountOf(a, flowsPrev.get(a.id));
      const budget = budgetByAccount.has(a.id) ? (budgetByAccount.get(a.id) as number) : null;
      if (Math.abs(amount) < 0.5 && Math.abs(previous) < 0.5 && (budget === null || Math.abs(budget) < 0.5)) {
        continue;
      }
      raw.push({ acct: a, amount, previous, budget });
    }

    const cur = totalsOf(raw, (l) => l.amount);
    const prev = totalsOf(raw, (l) => l.previous);
    const bud = hasBudget ? totalsOf(raw, (l) => l.budget ?? 0) : null;

    const higherIsBetter = (a: Acct) => a.type === "revenue";
    const toLine = (l: RawLine): PnlLine => ({
      accountId: l.acct.id,
      code: l.acct.code,
      name: l.acct.name,
      category: l.acct.category || "Uncategorised",
      amount: r0(l.amount),
      previous: r0(l.previous),
      budget: l.budget === null ? null : r0(l.budget),
      vsPrevious: cmp(l.amount, l.previous, higherIsBetter(l.acct)),
      vsBudget: l.budget === null ? null : cmp(l.amount, l.budget, higherIsBetter(l.acct)),
    });
    const bySize = (a: PnlLine, b: PnlLine) => Math.abs(b.amount) - Math.abs(a.amount);

    const isOpex = (a: Acct) =>
      a.type === "expense" && !["cogs", "depreciation", "interest", "incomeTax"].includes(a.role);
    const linesOf = (pred: (a: Acct) => boolean) =>
      raw.filter((l) => pred(l.acct)).map(toLine).sort(bySize);

    const revenueLines = linesOf((a) => a.type === "revenue" && a.role !== "otherIncome");
    const otherIncomeLines = linesOf((a) => a.type === "revenue" && a.role === "otherIncome");
    const cogsLines = linesOf((a) => a.role === "cogs");
    const belowLines = linesOf((a) => ["depreciation", "interest", "incomeTax"].includes(a.role));

    // Operating expenses grouped by account category
    const groups = new Map<string, RawLine[]>();
    for (const l of raw.filter((x) => isOpex(x.acct))) {
      const key = l.acct.category || "Uncategorised";
      groups.set(key, [...(groups.get(key) ?? []), l]);
    }
    const opexGroups = [...groups.entries()]
      .map(([category, ls]) => {
        const amount = ls.reduce((s, l) => s + l.amount, 0);
        const previous = ls.reduce((s, l) => s + l.previous, 0);
        const hasB = ls.some((l) => l.budget !== null);
        const budget = hasB ? ls.reduce((s, l) => s + (l.budget ?? 0), 0) : null;
        return {
          category,
          amount: r0(amount),
          previous: r0(previous),
          budget: budget === null ? null : r0(budget),
          vsPrevious: cmp(amount, previous, false),
          vsBudget: budget === null ? null : cmp(amount, budget, false),
          accounts: ls.map(toLine).sort(bySize),
        };
      })
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));

    // Headline metrics
    const metric = (
      key: string,
      label: string,
      get: (t: PnlTotals) => number,
      better: boolean,
      unit: "amount" | "percent",
    ) => ({
      key,
      label,
      unit,
      current: unit === "percent" ? r2(get(cur)) : r0(get(cur)),
      previous: unit === "percent" ? r2(get(prev)) : r0(get(prev)),
      budget: bud ? (unit === "percent" ? r2(get(bud)) : r0(get(bud))) : null,
      vsPrevious: cmp(get(cur), get(prev), better),
      vsBudget: bud ? cmp(get(cur), get(bud), better) : null,
    });
    const kpis = [
      metric("revenue", "Revenue", (t) => t.revenue, true, "amount"),
      metric("grossProfit", "Gross profit", (t) => t.grossProfit, true, "amount"),
      metric("grossMargin", "Gross margin", (t) => t.grossMargin, true, "percent"),
      metric("opex", "Operating expenses", (t) => t.opex, false, "amount"),
      metric("ebitda", "EBITDA", (t) => t.ebitda, true, "amount"),
      metric("netIncome", "Net income", (t) => t.netIncome, true, "amount"),
      metric("netMargin", "Net margin", (t) => t.netMargin, true, "percent"),
    ];

    // Bridge from revenue to net income
    const bridge = [
      { key: "revenue", label: "Revenue", value: r0(cur.revenue), kind: "total" as const },
      { key: "cogs", label: "Cost of goods sold", value: -r0(cur.cogs), kind: "delta" as const },
      { key: "grossProfit", label: "Gross profit", value: r0(cur.grossProfit), kind: "total" as const },
      { key: "opex", label: "Operating expenses", value: -r0(cur.opex), kind: "delta" as const },
      { key: "ebitda", label: "EBITDA", value: r0(cur.ebitda), kind: "total" as const },
      { key: "depreciation", label: "Depreciation", value: -r0(cur.depreciation), kind: "delta" as const },
      { key: "interest", label: "Interest", value: -r0(cur.interest), kind: "delta" as const },
      { key: "incomeTax", label: "Income tax", value: -r0(cur.incomeTax), kind: "delta" as const },
      { key: "otherIncome", label: "Other income", value: r0(cur.otherIncome), kind: "delta" as const },
      { key: "netIncome", label: "Net income", value: r0(cur.netIncome), kind: "total" as const },
    ].filter((b) => b.kind === "total" || b.value !== 0);

    // What changed: effect of each block on net income against budget (when there is one) or the prior period
    const basisTotals = bud ?? prev;
    const basis: "budget" | "prior" = bud ? "budget" : "prior";
    const revenueEffect = cur.revenue - basisTotals.revenue;
    const cogsEffect = -(cur.cogs - basisTotals.cogs);
    const opexEffect = -(cur.opex - basisTotals.opex);
    const netChange = cur.netIncome - basisTotals.netIncome;
    const otherEffect = netChange - revenueEffect - cogsEffect - opexEffect;
    const drivers = [
      { key: "revenue", label: "Revenue", effect: r0(revenueEffect) },
      { key: "cogs", label: "Cost of goods sold", effect: r0(cogsEffect) },
      { key: "opex", label: "Operating expenses", effect: r0(opexEffect) },
      { key: "other", label: "Other income, depreciation, interest & tax", effect: r0(otherEffect) },
    ];
    const biggest = [...drivers].sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect))[0];
    const diagnosis =
      Math.abs(netChange) < 1
        ? ("on_track" as const)
        : biggest && Math.abs(biggest.effect) < Math.abs(netChange) * 0.5
          ? ("mixed" as const)
          : biggest?.key === "revenue"
            ? ("revenue" as const)
            : biggest?.key === "cogs"
              ? ("cogs" as const)
              : biggest?.key === "opex"
                ? ("opex" as const)
                : ("mixed" as const);

    // Monthly trend
    const monthMap = new Map<number, { revenue: number; cogs: number; opex: number; other: number }>();
    for (const k of monthsBetween(startDate, endDate)) {
      monthMap.set(k, { revenue: 0, cogs: 0, opex: 0, other: 0 });
    }
    for (const row of monthlyRows) {
      const a = accounts.get(row.account_id);
      const m = monthMap.get(monthKey(new Date(row.month)));
      if (!a || !m) continue;
      const amount =
        a.type === "revenue" ? Number(row.credit) - Number(row.debit) : Number(row.debit) - Number(row.credit);
      if (a.type === "revenue") {
        if (a.role === "otherIncome") m.other += amount;
        else m.revenue += amount;
      } else if (a.role === "cogs") m.cogs += amount;
      else if (isOpex(a)) m.opex += amount;
      else m.other -= amount; // depreciation, interest, tax
    }
    const monthly = [...monthMap.entries()].map(([key, m]) => ({
      key,
      label: monthLabel(key),
      revenue: r0(m.revenue),
      cogs: r0(m.cogs),
      opex: r0(m.opex),
      grossProfit: r0(m.revenue - m.cogs),
      netIncome: r0(m.revenue - m.cogs - m.opex + m.other),
    }));

    // Revenue by product category, from the sales documents behind the ledger
    const prevSales = new Map(salesPrev.map((s) => [s.category, s.amount]));
    const salesTotal = salesCur.reduce((s, c) => s + c.amount, 0);
    const revenueByCategory = salesCur
      .map((c) => {
        const previous = prevSales.get(c.category) ?? 0;
        return {
          category: c.category,
          amount: r0(c.amount),
          quantity: r2(c.quantity),
          previous: r0(previous),
          share: salesTotal > 0 ? r2((c.amount / salesTotal) * 100) : 0,
          vsPrevious: cmp(c.amount, previous, true),
        };
      })
      .sort((a, b) => b.amount - a.amount);

    // Alerts: unfavourable variances against budget when there is one, else the prior period
    const alerts: DashboardAlert[] = await ledgerGapAlerts(startDate, endDate, branchIds);
    const minImpact = Math.max(1000, Math.abs(cur.revenue) * 0.01);
    const candidates: Array<{ line: PnlLine; c: Cmp }> = [];
    for (const l of [...revenueLines, ...cogsLines, ...opexGroups.flatMap((g) => g.accounts)]) {
      const c = basis === "budget" ? l.vsBudget : l.vsPrevious;
      if (!c || c.favourable !== false || c.changePct === null) continue;
      if (Math.abs(c.changePct) >= thresholdPct && Math.abs(c.change) >= minImpact) {
        candidates.push({ line: l, c });
      }
    }
    candidates
      .sort((a, b) => Math.abs(b.c.change) - Math.abs(a.c.change))
      .slice(0, 8)
      .forEach(({ line, c }) => {
        const isRevenue = revenueLines.some((r) => r.accountId === line.accountId);
        const dir = c.change > 0 ? "above" : "below";
        alerts.push({
          id: `variance-${line.accountId}`,
          severity: Math.abs(c.changePct ?? 0) >= thresholdPct * 2.5 ? "critical" : "warning",
          title: `${line.name} ${isRevenue ? "is short" : "is over"}`,
          message: `${fmtKes(line.amount)} is ${fmtKes(Math.abs(c.change))} (${Math.abs(c.changePct ?? 0).toFixed(1)}%) ${dir} ${basis === "budget" ? "budget" : "the previous period"}.`,
          accountId: line.accountId,
        });
      });
    if (cur.revenue > 0 && prev.revenue > 0 && prev.grossMargin - cur.grossMargin >= 2) {
      alerts.push({
        id: "gross-margin",
        severity: "warning",
        title: "Gross margin is falling",
        message: `Gross margin is ${cur.grossMargin.toFixed(1)}%, down from ${prev.grossMargin.toFixed(1)}% in the previous period.`,
      });
    }
    if (cur.netIncome < 0) {
      alerts.push({
        id: "net-loss",
        severity: "critical",
        title: "The business made a loss",
        message: `Net income for the period is ${fmtKes(cur.netIncome)}.`,
      });
    }

    return {
      period: { startDate, endDate },
      previousPeriod: { startDate: prevStart, endDate: prevEnd },
      hasBudget,
      comparisonBasis: basis,
      thresholdPct,
      kpis,
      bridge,
      drivers,
      diagnosis,
      netIncomeChange: r0(netChange),
      sections: {
        revenue: revenueLines,
        cogs: cogsLines,
        operatingExpenses: opexGroups,
        otherIncome: otherIncomeLines,
        belowTheLine: belowLines,
      },
      totals: {
        current: Object.fromEntries(Object.entries(cur).map(([k, v]) => [k, r2(v)])),
        previous: Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, r2(v)])),
        budget: bud ? Object.fromEntries(Object.entries(bud).map(([k, v]) => [k, r2(v)])) : null,
      },
      monthly,
      revenueByCategory,
      revenueReconciliation: {
        ledgerRevenue: r0(cur.revenue),
        salesDocuments: r0(salesTotal),
        difference: r0(cur.revenue - salesTotal),
      },
      alerts,
      generatedAt: new Date(),
    };
  }

  /**
   * Sales (net of VAT) by product category, from invoices less approved credit
   * notes. A business view of "revenue by line" that the ledger cannot give,
   * since it posts one revenue account.
   */
  private static async salesByCategory(start: Date, end: Date, branchIds?: string[]) {
    const branch =
      branchIds && branchIds.length > 0
        ? Prisma.sql`AND d."branchId" IN (${Prisma.join(branchIds)})`
        : Prisma.empty;
    const rows = await prisma.$queryRaw<{ category: string; amount: number; quantity: number }[]>(Prisma.sql`
      SELECT COALESCE(NULLIF(TRIM(p.category), ''), 'Uncategorised') AS category,
             COALESCE(SUM(i.subtotal), 0)::FLOAT8 AS amount,
             COALESCE(SUM(i.quantity), 0)::FLOAT8 AS quantity
      FROM sales_document_items i
      JOIN sales_documents d ON d.id = i."salesDocumentId"
      JOIN products p ON p.id = i."productId"
      WHERE d.issue_date >= ${start} AND d.issue_date <= ${end}
        AND (
          (d.type = 'INVOICE' AND d.status IN ('PAID', 'PARTIALLY_PAID', 'SENT'))
          OR (d.type = 'CREDIT_NOTE' AND d.status = 'CLOSED')
        )
        ${branch}
      GROUP BY 1
    `);
    return rows.map((r) => ({
      category: r.category,
      amount: Number(r.amount),
      quantity: Number(r.quantity),
    }));
  }

  // ===========================================================================
  // DRILL-DOWN
  // ===========================================================================

  /** The journal lines behind one account's figure on either dashboard. */
  static async getAccountActivity(input: {
    accountId: string;
    startDate: Date;
    endDate: Date;
    branchIds?: string[];
    limit?: number;
  }) {
    const { accountId, startDate, endDate, branchIds } = input;
    const limit = Math.min(Math.max(input.limit ?? 200, 1), 500);

    const account = await prisma.chartOfAccount.findUnique({
      where: { id: accountId },
      select: { id: true, account_code: true, account_name: true, account_type: true },
    });
    if (!account) throw new AppError(ErrorCode.NOT_FOUND, 404, "Account not found");

    const where: Prisma.JournalLineWhereInput = {
      account_id: accountId,
      header: {
        entry_date: { gte: startDate, lte: endDate },
        ...(branchIds && branchIds.length > 0 ? { branch_id: { in: branchIds } } : {}),
      },
    };

    const [lines, totals] = await Promise.all([
      prisma.journalLine.findMany({
        where,
        select: {
          id: true,
          description: true,
          debit: true,
          credit: true,
          header: {
            select: { id: true, entry_no: true, entry_date: true, description: true, source_type: true },
          },
        },
        orderBy: [{ header: { entry_date: "desc" } }, { line_no: "desc" }],
        take: limit + 1,
      }),
      prisma.journalLine.aggregate({ where, _sum: { debit: true, credit: true }, _count: true }),
    ]);

    const debit = Number(totals._sum.debit ?? 0);
    const credit = Number(totals._sum.credit ?? 0);
    return {
      account: {
        id: account.id,
        code: account.account_code,
        name: account.account_name,
        type: account.account_type,
      },
      totals: { debit: r0(debit), credit: r0(credit), net: r0(debit - credit), count: totals._count },
      truncated: lines.length > limit,
      lines: lines.slice(0, limit).map((l) => ({
        id: l.id,
        entryId: l.header.id,
        entryNo: l.header.entry_no,
        date: l.header.entry_date,
        description: l.description || l.header.description,
        sourceType: l.header.source_type,
        debit: r0(Number(l.debit)),
        credit: r0(Number(l.credit)),
      })),
    };
  }
}
