"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useHasPermission } from "@/hooks/use-permissions";
import {
  NAVIGATION_MODULES,
  canAccessNavigationItem,
  type NavigationModule,
  type NavigationPage,
} from "@/lib/navigation";
import { useSidebarStats } from "@/components/sidebar/hooks";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Calm semantic icon surfaces per module, inspired by the Odoo app selector grid. */
const MODULE_ICON_STYLES: Record<string, string> = {
  home: "bg-primary/10 text-primary",
  executive: "bg-warning-muted text-warning-strong",
  sales: "bg-info-muted text-info-strong",
  inventory: "bg-accent text-accent-foreground",
  procurement: "bg-muted text-foreground",
  finance: "bg-warning-muted text-warning-strong",
  "human-resources": "bg-success-muted text-success-strong",
  fleet: "bg-destructive-muted text-destructive-strong",
  reports: "bg-info-muted text-info-strong",
  system: "bg-primary/10 text-primary",
  settings: "bg-muted text-muted-foreground",
};

interface AppGroup {
  module: NavigationModule;
  label: string;
  pages: NavigationPage[];
}

function greeting(date: Date) {
  const hour = date.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function AppTile({
  page,
  iconClassName,
}: {
  page: NavigationPage;
  iconClassName: string;
}) {
  const Icon = page.icon;
  return (
    <Link
      href={page.href}
      className="group flex flex-col items-center justify-start gap-2.5 rounded-xl border border-border bg-card px-3 py-4 text-center transition-colors duration-150 hover:border-primary/40 hover:bg-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        className={cn(
          "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform duration-150 group-hover:scale-105 motion-reduce:transition-none",
          iconClassName,
        )}
      >
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <span className="line-clamp-2 text-sm font-medium leading-snug text-foreground">
        {page.label}
      </span>
    </Link>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const { hasAnyPermission } = useHasPermission();
  const stats = useSidebarStats(Boolean(user), user?.branchId);
  const [query, setQuery] = useState("");

  // Every module and page this person can open, ordered with primary pages first
  const groups = useMemo<AppGroup[]>(() => {
    if (!user) return [];
    return NAVIGATION_MODULES.filter((module) =>
      canAccessNavigationItem(module, user.role, hasAnyPermission),
    )
      .map((module) => {
        const accessible = module.pages.filter(
          (page) =>
            page.href !== "/dashboard" &&
            canAccessNavigationItem(page, user.role, hasAnyPermission),
        );
        return {
          module,
          label: module.id === "home" ? "My workspace" : module.label,
          pages: [
            ...accessible.filter((p) => !p.secondary),
            ...accessible.filter((p) => p.secondary),
          ],
        };
      })
      .filter((group) => group.pages.length > 0);
  }, [hasAnyPermission, user]);

  const needle = query.trim().toLowerCase();
  const visible = useMemo(() => {
    if (!needle) return groups;
    return groups
      .map((group) => {
        if (group.label.toLowerCase().includes(needle)) return group;
        return {
          ...group,
          pages: group.pages.filter((page) =>
            page.label.toLowerCase().includes(needle),
          ),
        };
      })
      .filter((group) => group.pages.length > 0);
  }, [groups, needle]);

  if (!user) return null;

  const now = new Date();
  const firstName = user.name?.trim().split(/\s+/)[0] ?? "";
  const today = now.toLocaleDateString("en-KE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {firstName ? `${greeting(now)}, ${firstName}` : greeting(now)}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
            {user.department?.name && (
              <span className="font-medium text-foreground">
                {user.department.name}
              </span>
            )}
            <span>{today}</span>
          </div>
        </div>

        {groups.length > 0 && (
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setQuery("");
              }}
              placeholder="Search apps"
              aria-label="Search apps"
              className="h-10 pl-9"
            />
          </div>
        )}
      </div>

      {groups.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="text-sm text-muted-foreground">
            No modules are assigned to your account yet. Contact your administrator.
          </p>
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="text-sm text-muted-foreground">
            Nothing matches &ldquo;{query.trim()}&rdquo;.
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {visible.map((group) => {
            const summary = group.module.summary?.(stats);
            const iconClassName =
              MODULE_ICON_STYLES[group.module.id] ??
              "bg-primary/10 text-primary";
            return (
              <section key={group.module.id} aria-labelledby={`app-group-${group.module.id}`}>
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <h2
                    id={`app-group-${group.module.id}`}
                    className="text-base font-semibold tracking-tight text-foreground"
                  >
                    {group.label}
                  </h2>
                  {summary && (
                    <span className="text-xs font-medium text-warning-strong">
                      {summary}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                  {group.pages.map((page) => (
                    <AppTile
                      key={page.id}
                      page={page}
                      iconClassName={iconClassName}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
