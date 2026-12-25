"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Banknote,
  Boxes,
  Building2,
  CircleAlert,
  ClipboardCheck,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  dashboardsService,
  ENTITY_LABELS,
  type ExecutiveDash,
} from "@/lib/dashboards.service";

const money = (value: number) =>
  new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency: "KES",
    maximumFractionDigits: 0,
  }).format(value);

const count = (value: number) => new Intl.NumberFormat("en-KE").format(value);

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  tint,
  href,
}: {
  label: string;
  value: string;
  detail: string;
  icon: LucideIcon;
  tint: string;
  href?: string;
}) {
  const card = (
    <div className="h-full rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.025)] transition hover:border-slate-300 hover:shadow-sm sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</p>
          <p className="mt-3 truncate text-[1.55rem] font-semibold tracking-tight text-slate-950 sm:text-[1.75rem]">
            {value}
          </p>
        </div>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tint}`}>
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
        </span>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-xs leading-5 text-slate-500">
        <span>{detail}</span>
        {href && <ExternalLink className="h-3.5 w-3.5 shrink-0" />}
      </div>
    </div>
  );

  return href ? (
    <Link href={href} className="block h-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700">
      {card}
    </Link>
  ) : (
    card
  );
}

function SectionHeading({
  eyebrow,
  title,
  detail,
}: {
  eyebrow: string;
  title: string;
  detail?: string;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-800">{eyebrow}</p>
        <h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-950">{title}</h2>
      </div>
      {detail && <p className="text-xs text-slate-500">{detail}</p>}
    </div>
  );
}

export function ExecutiveCommandCenter() {
  const [dashboard, setDashboard] = useState<ExecutiveDash | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDashboard(await dashboardsService.executive());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load executive data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (loading && !dashboard) {
    return (
      <div className="mx-auto max-w-[1500px] animate-pulse px-4 py-8 sm:px-7 lg:px-10">
        <div className="h-36 rounded-2xl bg-emerald-950/10" />
        <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, index) => <div key={index} className="h-32 rounded-2xl bg-white" />)}
        </div>
        <div className="mt-6 grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
          <div className="h-72 rounded-2xl bg-white" />
          <div className="h-72 rounded-2xl bg-white" />
        </div>
        <span className="sr-only">Loading executive dashboard</span>
      </div>
    );
  }

  if (!dashboard) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-7">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-700">
          <CircleAlert className="h-5 w-5" />
        </div>
        <h1 className="mt-4 text-xl font-semibold text-slate-950">Executive data is unavailable</h1>
        <p className="mt-2 text-sm text-slate-600">{error ?? "Please try again."}</p>
        <Button onClick={() => void refresh()} className="mt-5 bg-emerald-900 hover:bg-emerald-800">Try again</Button>
      </div>
    );
  }

  const highRiskFindings = (dashboard.auditFindings.CRITICAL ?? 0) + (dashboard.auditFindings.HIGH ?? 0);
  const stockAlerts = dashboard.inventory.lowStock + dashboard.inventory.outOfStock;
  const growth = dashboard.sales.growthPct;
  const workflowRows = [...dashboard.approvals].sort((left, right) => right.count - left.count).slice(0, 5);
  const maxRevenue = Math.max(1, ...dashboard.branches.map((branch) => branch.revenue));
  const updatedAt = new Date(dashboard.generatedAt);
  const dateLabel = new Intl.DateTimeFormat("en-KE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());

  return (
    <div className="mx-auto max-w-[1500px] px-4 pb-10 pt-6 sm:px-7 sm:pt-8 lg:px-10">
      <section className="overflow-hidden rounded-[1.4rem] bg-emerald-950 text-white shadow-[0_16px_50px_rgba(6,40,32,0.12)]">
        <div className="relative grid gap-6 px-5 py-6 sm:px-8 sm:py-8 lg:grid-cols-[1fr_auto] lg:items-end lg:px-10">
          <div aria-hidden className="pointer-events-none absolute -right-12 -top-24 h-72 w-72 rounded-full border border-white/10" />
          <div aria-hidden className="pointer-events-none absolute -right-2 -top-14 h-52 w-52 rounded-full border border-white/10" />
          <div className="relative">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-emerald-200/20 bg-white/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-100">
                Organization-wide view
              </span>
              <span className="text-[11px] text-emerald-100/70">All authorized branches</span>
            </div>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight sm:text-3xl lg:text-[2.1rem]">
              The business, at a glance.
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-emerald-100/75">
              Performance, obligations, operating signals and decisions in one place.
            </p>
          </div>
          <div className="relative flex items-center justify-between gap-5 lg:justify-end">
            <div className="lg:text-right">
              <div className="text-xs font-semibold text-white">{dateLabel}</div>
              <div className="mt-1 text-[11px] text-emerald-100/65">
                Updated {updatedAt.toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit" })}
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void refresh()}
              disabled={loading}
              className="border-white/20 bg-white/10 text-white hover:bg-white/15 hover:text-white"
            >
              <RefreshCw className={`mr-2 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />Refresh
            </Button>
          </div>
        </div>
        {error && <div className="border-t border-white/10 bg-amber-300/10 px-5 py-2.5 text-xs text-amber-100 sm:px-8 lg:px-10">Refresh failed: {error}. Showing the last successful snapshot.</div>}
      </section>

      <section className="mt-7">
        <SectionHeading eyebrow="Performance snapshot" title="The numbers that matter" detail="Month to date unless stated otherwise" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard label="Net sales · month to date" value={money(dashboard.sales.monthToDate.total)} detail={growth == null ? "No comparable prior period" : `${growth >= 0 ? "+" : "−"}${Math.abs(growth)}% vs same period last month`} icon={BarChart3} tint="bg-emerald-50 text-emerald-800" />
          <MetricCard label="Sales today" value={money(dashboard.sales.today.total)} detail={`${count(dashboard.sales.today.count)} invoices · ${money(dashboard.sales.today.refunds)} refunds`} icon={ArrowUpRight} tint="bg-sky-50 text-sky-800" />
          <MetricCard label="Collected this month" value={money(dashboard.cashflow.collectedThisMonth)} detail="Recorded customer payments" icon={Banknote} tint="bg-teal-50 text-teal-800" />
          <MetricCard label="Receivables overdue" value={money(dashboard.receivables.overdue)} detail={`${count(dashboard.receivables.overdueCount)} overdue accounts · ${money(dashboard.receivables.outstanding)} total outstanding`} icon={ArrowDownRight} tint="bg-amber-50 text-amber-800" href="/dashboard/finance/aging" />
          <MetricCard label="Accounts payable" value={money(dashboard.payables.outstanding)} detail={`${money(dashboard.payables.overdue)} overdue · ${count(dashboard.payables.overdueCount)} overdue accounts`} icon={Wallet} tint="bg-violet-50 text-violet-800" href="/dashboard/finance/aging" />
          <MetricCard label="Inventory at cost" value={money(dashboard.inventory.value)} detail={`${count(dashboard.inventory.lowStock)} low stock · ${count(dashboard.inventory.outOfStock)} out of stock`} icon={Boxes} tint="bg-indigo-50 text-indigo-800" href="/dashboard/inventory" />
          <MetricCard label="Open workflow items" value={count(dashboard.pendingApprovalCount)} detail={`${count(dashboard.expenses.pendingCount)} submitted expense reports · ${money(dashboard.expenses.pendingAmount)}`} icon={ClipboardCheck} tint="bg-orange-50 text-orange-800" href="/dashboard/approvals" />
          <MetricCard label="High / critical audit findings" value={count(highRiskFindings)} detail={highRiskFindings ? "Open and unresolved findings" : "No open high or critical findings"} icon={ShieldAlert} tint={highRiskFindings ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"} href="/dashboard/audit/findings" />
        </div>
      </section>

      <section className="mt-8 grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
        <article className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.025)] sm:p-6">
          <SectionHeading eyebrow="Organization view" title="Branch performance" detail="Net sales · month to date" />
          {dashboard.branches.length === 0 ? (
            <div className="flex min-h-40 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 text-center">
              <Building2 className="h-5 w-5 text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-700">No branch sales posted for this period</p>
              <p className="mt-1 text-xs text-slate-500">Branch comparisons will appear when sales are recorded.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {dashboard.branches.map((branch, index) => (
                <div key={branch.branchId}>
                  <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[10px] font-bold text-slate-500">{String(index + 1).padStart(2, "0")}</span>
                      <span className="truncate font-medium text-slate-800">{branch.name}</span>
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums text-slate-950">{money(branch.revenue)}</span>
                  </div>
                  <div className="ml-9 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-emerald-700 transition-all" style={{ width: `${Math.max(2, (branch.revenue / maxRevenue) * 100)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="mt-6 flex items-center gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
            {growth == null ? <BarChart3 className="h-3.5 w-3.5 shrink-0 text-slate-400" /> : growth >= 0 ? <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-emerald-700" /> : <ArrowDownRight className="h-3.5 w-3.5 shrink-0 text-rose-700" />}
            <span>Organization sales are {growth == null ? "not yet comparable" : `${growth >= 0 ? "up" : "down"} ${Math.abs(growth)}%`} against the same point last month.</span>
          </div>
        </article>

        <article className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.025)] sm:p-6">
          <SectionHeading eyebrow="Executive attention" title="Signals to review" />
          <div className="space-y-2.5">
            <AttentionItem icon={ClipboardCheck} title="Workflows in progress" detail="Requests awaiting decisions across the organization" value={count(dashboard.pendingApprovalCount)} active={dashboard.pendingApprovalCount > 0} href="/dashboard/approvals" />
            <AttentionItem icon={ArrowDownRight} title="Overdue customer balances" detail={`${count(dashboard.receivables.overdueCount)} accounts past due`} value={money(dashboard.receivables.overdue)} active={dashboard.receivables.overdue > 0} href="/dashboard/finance/aging" />
            <AttentionItem icon={Boxes} title="Stock availability" detail={`${count(dashboard.inventory.lowStock)} low stock · ${count(dashboard.inventory.outOfStock)} out of stock`} value={count(stockAlerts)} active={stockAlerts > 0} href="/dashboard/inventory" />
            <AttentionItem icon={ShieldAlert} title="Audit exceptions" detail="High and critical findings still open" value={count(highRiskFindings)} active={highRiskFindings > 0} href="/dashboard/audit/findings" />
          </div>
        </article>
      </section>

      <section className="mt-4 grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
        <article className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.025)] sm:p-6">
          <SectionHeading eyebrow="Decision load" title="Open workflows by area" detail="All active workflow queues" />
          {workflowRows.length === 0 ? (
            <div className="flex min-h-28 items-center justify-center rounded-xl bg-emerald-50/70 px-4 text-center text-sm text-emerald-900">No open workflow items right now.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {workflowRows.map((row) => (
                <div key={row.entityType} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <span className="text-sm font-medium capitalize text-slate-700">{ENTITY_LABELS[row.entityType] ?? row.entityType.toLowerCase().replace(/_/g, " ")}</span>
                  <div className="text-right">
                    <span className="text-sm font-semibold tabular-nums text-slate-950">{count(row.count)}</span>
                    {row.amount > 0 && <span className="ml-2 text-xs tabular-nums text-slate-500">{money(row.amount)}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>

        <article className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.025)] sm:p-6">
          <SectionHeading eyebrow="Financial position" title="Obligations and collections" detail="Recorded balances · organization scope" />
          <div className="grid gap-3 sm:grid-cols-3">
            <FinancialTile icon={ArrowDownRight} title="Customer receivables" value={money(dashboard.receivables.outstanding)} note={`${money(dashboard.receivables.overdue)} past due`} tone="amber" href="/dashboard/finance/aging" />
            <FinancialTile icon={ArrowUpRight} title="Supplier payables" value={money(dashboard.payables.outstanding)} note={`${money(dashboard.payables.overdue)} past due`} tone="violet" href="/dashboard/finance/aging" />
            <FinancialTile icon={Banknote} title="Payments collected" value={money(dashboard.cashflow.collectedThisMonth)} note="This month" tone="emerald" href="/dashboard/finance/reports/cash-flow" />
          </div>
          <p className="mt-4 rounded-xl bg-slate-50 px-3.5 py-3 text-xs leading-5 text-slate-600">
            Collections are recorded customer payments. They are not the same as the current cash and bank balance.
          </p>
        </article>
      </section>
    </div>
  );
}

function AttentionItem({
  icon: Icon,
  title,
  detail,
  value,
  active,
  href,
}: {
  icon: LucideIcon;
  title: string;
  detail: string;
  value: string;
  active: boolean;
  href: string;
}) {
  return (
    <Link href={href} className="flex items-center gap-3 rounded-xl bg-slate-50/90 px-3 py-3 transition hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${active ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-semibold text-slate-800">{title}</div>
        <div className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-slate-500">{detail}</div>
      </div>
      <div className={`shrink-0 text-right text-sm font-semibold tabular-nums ${active ? "text-slate-950" : "text-slate-400"}`}>{value}</div>
    </Link>
  );
}

function FinancialTile({
  icon: Icon,
  title,
  value,
  note,
  tone,
  href,
}: {
  icon: LucideIcon;
  title: string;
  value: string;
  note: string;
  tone: "amber" | "violet" | "emerald";
  href: string;
}) {
  const toneClass = {
    amber: "bg-amber-50 text-amber-800",
    violet: "bg-violet-50 text-violet-800",
    emerald: "bg-emerald-50 text-emerald-800",
  }[tone];

  return (
    <Link href={href} className="block rounded-xl border border-slate-100 p-4 transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700">
      <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${toneClass}`}><Icon className="h-4 w-4" /></div>
      <div className="mt-3 text-xs font-medium text-slate-500">{title}</div>
      <div className="mt-1 truncate text-lg font-semibold tracking-tight text-slate-950">{value}</div>
      <div className="mt-1 text-[11px] text-slate-500">{note}</div>
    </Link>
  );
}
