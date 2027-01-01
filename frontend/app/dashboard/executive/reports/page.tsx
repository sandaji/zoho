"use client";

import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Package,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const REPORT_GROUPS = [
  {
    title: "Financial Reports",
    icon: Wallet,
    items: [
      { label: "Profit & Loss", desc: "Revenue, COGS, operating expenses, and net profit.", href: "/dashboard/finance/reports/pnl" },
      { label: "Balance Sheet", desc: "Assets, liabilities, and equity position.", href: "/dashboard/finance/reports/balance-sheet" },
      { label: "Cash Flow", desc: "Inflows, outflows, and liquidity movements.", href: "/dashboard/finance/reports/cash-flow" },
      { label: "Receivables Aging", desc: "Customer balances by how long they have been outstanding.", href: "/dashboard/finance/aging" },
      { label: "Accounts Payable", desc: "Supplier bills and what is owed to them.", href: "/dashboard/finance/ap" },
      { label: "General Ledger", desc: "Posted journal entries and account trails.", href: "/dashboard/finance/gl" },
    ],
  },
  {
    title: "Commercial & Sales",
    icon: BarChart3,
    items: [
      { label: "Operational Reports Hub", desc: "Sales, branch, and cross-module analytics.", href: "/dashboard/reports" },
      { label: "POS Transaction History", desc: "Receipts, refunds, and payment methods.", href: "/dashboard/pos/history" },
      { label: "CRM Sales Pipeline", desc: "Leads, opportunities, win rate, and targets.", href: "/dashboard/crm/pipeline" },
    ],
  },
  {
    title: "Inventory & Procurement",
    icon: Package,
    items: [
      { label: "Inventory Overview", desc: "Stock valuation, movements, and adjustments.", href: "/dashboard/inventory" },
      { label: "Purchase Orders", desc: "Active commitments and supplier deliveries.", href: "/dashboard/purchasing/orders" },
      { label: "Spend Forecast", desc: "Procurement forecasting and reorder planning.", href: "/dashboard/purchasing/forecast" },
    ],
  },
  {
    title: "Governance, Audit & People",
    icon: ShieldAlert,
    items: [
      { label: "Audit Findings", desc: "Internal control exceptions and remediation.", href: "/dashboard/audit/findings" },
      { label: "Risk Register", desc: "Likelihood × impact matrix and mitigation plans.", href: "/dashboard/audit/risks" },
      { label: "HR Reports", desc: "Aggregated workforce and attendance reporting.", href: "/dashboard/hr/reports" },
    ],
  },
];

export default function ExecutiveReportsPage() {
  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Executive Suite / Reports
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Executive Reports Hub
        </h1>
        <p className="text-sm text-muted-foreground">
          Direct links to authoritative ERP reports across finance, sales, inventory, procurement, risk, and people.
        </p>
      </div>

      <div className="space-y-6">
        {REPORT_GROUPS.map((group) => {
          const Icon = group.icon;
          return (
            <section key={group.title} className="space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                <Icon className="h-4 w-4 text-primary" />
                {group.title}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {group.items.map((item) => (
                  <Link key={item.href} href={item.href} className="group">
                    <Card className="h-full border-border/80 bg-card shadow-xs transition-all hover:border-primary/40 hover:shadow-sm">
                      <CardHeader className="pb-4">
                        <div className="flex items-center justify-between gap-2">
                          <CardTitle className="text-base">{item.label}</CardTitle>
                          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                        </div>
                        <CardDescription className="text-xs">{item.desc}</CardDescription>
                      </CardHeader>
                    </Card>
                  </Link>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
