"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useHasPermission } from "@/hooks/use-permissions";
import { NAVIGATION_MODULES, canAccessNavigationItem } from "@/lib/navigation";
import { useSidebarStats } from "@/components/sidebar/hooks";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Distinct colorful icon badges matching the card-launcher aesthetic. */
const MODULE_ICON_STYLES: Record<string, string> = {
  home: "bg-gradient-to-br from-teal-400 to-sky-500 text-white",
  sales: "bg-gradient-to-br from-fuchsia-600 to-purple-800 text-white",
  inventory: "bg-gradient-to-br from-sky-500 to-indigo-600 text-white",
  procurement: "bg-gradient-to-br from-violet-500 to-purple-700 text-white",
  finance: "bg-gradient-to-br from-amber-400 to-orange-500 text-white",
  "human-resources": "bg-gradient-to-br from-emerald-400 to-teal-600 text-white",
  fleet: "bg-gradient-to-br from-rose-400 to-orange-500 text-white",
  reports: "bg-gradient-to-br from-cyan-400 to-blue-600 text-white",
  system: "bg-gradient-to-br from-indigo-500 to-violet-700 text-white",
  settings: "bg-gradient-to-br from-slate-500 to-slate-700 text-white",
};

export default function DashboardPage() {
  const { user } = useAuth();
  const { hasAnyPermission } = useHasPermission();
  const router = useRouter();
  const stats = useSidebarStats(Boolean(user), user?.branchId);

  const visibleModules = useMemo(() => {
    if (!user) return [];
    return NAVIGATION_MODULES.map((module) => ({
      ...module,
      pages: module.pages.filter((page) =>
        canAccessNavigationItem(page, user.role, hasAnyPermission)
      ),
    })).filter(
      (module) =>
        canAccessNavigationItem(module, user.role, hasAnyPermission) &&
        module.pages.length > 0
    );
  }, [hasAnyPermission, user]);

  if (!user) return null;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Welcome back, {user.name}
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {user.department?.name
            ? `${user.department.name} · Select an app to open`
            : "Select an app to get started"}
        </p>
      </div>

      {visibleModules.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center shadow-sm">
          <p className="text-sm text-muted-foreground">
            No modules are assigned to your account yet. Contact your administrator.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visibleModules.map((module) => {
            const Icon = module.icon;
            // For "Home", skip self-linking back to /dashboard if another page exists.
            const targetPage =
              module.id === "home"
                ? (module.pages.find((page) => page.href !== "/dashboard") ??
                  module.pages[0])
                : module.pages[0];
            const label = module.id === "home" ? targetPage.label : module.label;
            const summary = module.summary?.(stats);
            const iconStyle =
              MODULE_ICON_STYLES[module.id] ??
              "bg-gradient-to-br from-primary to-primary/80 text-primary-foreground";

            return (
              <button
                key={module.id}
                type="button"
                onClick={() => router.push(targetPage.href)}
                className="group flex min-h-24 items-center gap-4 rounded-xl border border-border/80 bg-card px-5 py-4 text-left shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-primary/35 hover:bg-accent/30 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  className={cn(
                    "flex h-14 w-14 shrink-0 items-center justify-center rounded-xl shadow-sm ring-1 ring-black/5 transition-transform duration-150 group-hover:scale-105",
                    iconStyle
                  )}
                >
                  <Icon className="h-7 w-7" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold leading-5 text-foreground">
                    {label}
                  </span>
                  {summary && (
                    <Badge
                      variant="secondary"
                      className="mt-1 border-0 bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                    >
                      {summary}
                    </Badge>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
