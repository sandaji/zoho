"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  ClipboardCheck,
  FileBarChart2,
  LayoutDashboard,
  Package,
  ShieldAlert,
  ShoppingBag,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { hasCeoRole } from "@/lib/role-routing";
import { cn } from "@/lib/utils";

export const EXEC_SUBNAV = [
  { href: "/dashboard/executive", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/dashboard/executive/finance", label: "Finance", icon: Wallet },
  { href: "/dashboard/executive/sales", label: "Sales & POS", icon: TrendingUp },
  { href: "/dashboard/executive/inventory", label: "Inventory", icon: Package },
  { href: "/dashboard/executive/branches", label: "Branches", icon: Building2 },
  { href: "/dashboard/executive/approvals", label: "Approvals", icon: ClipboardCheck },
  { href: "/dashboard/executive/procurement", label: "Procurement", icon: ShoppingBag },
  { href: "/dashboard/executive/workforce", label: "Workforce", icon: Users },
  { href: "/dashboard/executive/risks", label: "Risk & Audit", icon: ShieldAlert },
  { href: "/dashboard/executive/reports", label: "Reports", icon: FileBarChart2 },
] as const;

export function ExecutiveSubnavShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/dashboard/executive";
  const { user } = useAuth();
  const isCeoShell = hasCeoRole(user);

  // CEO users already get the sticky ExecutiveShell header & EXEC_NAV from DashboardLayout.
  // Render only a clean single sub-navigation strip for non-CEO viewers inside SidebarLayout.
  return (
    <div className="min-h-screen bg-background">
      {!isCeoShell && (
        <div className="border-b border-border bg-card">
          <nav
            aria-label="Executive sections"
            className="mx-auto flex w-full max-w-7xl items-center gap-1 overflow-x-auto px-4 py-1.5 sm:px-6 lg:px-8"
          >
            {EXEC_SUBNAV.map((item) => {
              const Icon = item.icon;
              const active =
                "exact" in item && item.exact
                  ? pathname === item.href
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-lg border-b-2 px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors",
                    active
                      ? "border-primary bg-accent text-accent-foreground"
                      : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>
      )}

      <main className="mx-auto w-full max-w-7xl p-4 sm:p-6 lg:p-8">{children}</main>
    </div>
  );
}
