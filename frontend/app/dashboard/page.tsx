"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, Search } from "lucide-react";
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

/** Semantic icon badge surfaces aligned to the app theme. */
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

const SECTION_ORDER: NavigationModule["section"][] = ["operations", "reports", "system", "settings"];
const SECTION_LABELS: Record<NavigationModule["section"], string> = {
  operations: "Operations",
  reports: "Reports",
  system: "Administration",
  settings: "Settings",
};

const COLLAPSED_PAGE_COUNT = 5;
const STAGGER_MS = 45;
const MAX_STAGGER_MS = 450;

interface LauncherModule {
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

function PageLink({ page, focusable }: { page: NavigationPage; focusable: boolean }) {
  return (
    <li>
      <Link
        href={page.href}
        tabIndex={focusable ? undefined : -1}
        className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground transition-colors duration-150 hover:bg-accent/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <page.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{page.label}</span>
      </Link>
    </li>
  );
}

function ModuleCard({
  entry,
  summary,
  expandAll,
  startExpanded,
  delayMs,
}: {
  entry: LauncherModule;
  summary?: string;
  expandAll: boolean;
  startExpanded: boolean;
  delayMs: number;
}) {
  const { module, label, pages } = entry;
  const [expanded, setExpanded] = useState(startExpanded);
  const Icon = module.icon;

  // Primary pages first; the "More" pages of a module follow them
  const ordered = [...pages.filter((p) => !p.secondary), ...pages.filter((p) => p.secondary)];
  const open = expanded || expandAll;
  const always = ordered.slice(0, COLLAPSED_PAGE_COUNT);
  const extra = ordered.slice(COLLAPSED_PAGE_COUNT);
  const hasList = ordered.length > 1;

  return (
    // h-full + the grid's default stretch keep every card in a row the same height
    <section
      className="animate-slide-up flex h-full flex-col rounded-xl border border-border bg-card shadow-sm transition-[border-color,box-shadow] duration-200 hover:border-primary/30 hover:shadow-md motion-reduce:animate-none motion-reduce:transition-none"
      style={{ animationDelay: `${delayMs}ms` }}
    >
      <Link
        href={ordered[0].href}
        className={cn(
          "flex items-center gap-3 px-4 py-4 transition-colors duration-150 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          hasList ? "rounded-t-xl" : "flex-1 rounded-xl",
        )}
      >
        <span
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
            MODULE_ICON_STYLES[module.id] ?? "bg-primary/10 text-primary",
          )}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold leading-5 text-foreground">{label}</span>
          {summary && (
            <span className="mt-0.5 block text-xs font-medium text-warning-strong">{summary}</span>
          )}
        </span>
      </Link>

      {hasList && (
        <div className="border-t border-border px-2 py-2">
          <ul>
            {always.map((page) => (
              <PageLink key={page.id} page={page} focusable />
            ))}
          </ul>

          {extra.length > 0 && (
            <>
              {/* Rows animate from 0fr to 1fr, so the extra pages slide open */}
              <div
                className={cn(
                  "grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none",
                  open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
                )}
                aria-hidden={!open}
              >
                <ul
                  className={cn(
                    "min-h-0 overflow-hidden transition-opacity duration-300 motion-reduce:transition-none",
                    open ? "opacity-100" : "opacity-0",
                  )}
                >
                  {extra.map((page) => (
                    <PageLink key={page.id} page={page} focusable={open} />
                  ))}
                </ul>
              </div>

              {!expandAll && (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  aria-expanded={expanded}
                  className="mt-1 flex w-full items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 transition-transform duration-300 motion-reduce:transition-none",
                      expanded && "rotate-180",
                    )}
                    aria-hidden="true"
                  />
                  {expanded ? "Show less" : `Show ${extra.length} more`}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const { hasAnyPermission } = useHasPermission();
  const stats = useSidebarStats(Boolean(user), user?.branchId);
  const [query, setQuery] = useState("");

  // Every module and page this person can open
  const available = useMemo<LauncherModule[]>(() => {
    if (!user) return [];
    return NAVIGATION_MODULES.filter((module) =>
      canAccessNavigationItem(module, user.role, hasAnyPermission),
    )
      .map((module) => ({
        module,
        // The dashboard page links to itself, so it is not listed on its own page
        label: module.id === "home" ? "My workspace" : module.label,
        pages: module.pages.filter(
          (page) =>
            page.href !== "/dashboard" &&
            canAccessNavigationItem(page, user.role, hasAnyPermission),
        ),
      }))
      .filter((entry) => entry.pages.length > 0);
  }, [hasAnyPermission, user]);

  const needle = query.trim().toLowerCase();
  const visible = useMemo(() => {
    if (!needle) return available;
    return available
      .map((entry) => {
        // A module name that matches keeps all of its pages
        if (entry.label.toLowerCase().includes(needle)) return entry;
        return {
          ...entry,
          pages: entry.pages.filter((page) => page.label.toLowerCase().includes(needle)),
        };
      })
      .filter((entry) => entry.pages.length > 0);
  }, [available, needle]);

  if (!user) return null;

  // Department users are given a specific set of pages (e.g. Petty Cash is
  // tagged "secondary" in the navigation), so none of them should be tucked away.
  const isDepartmentUser = Boolean(user.department?.modules?.length);

  const now = new Date();
  const firstName = user.name?.trim().split(/\s+/)[0] ?? "";
  const today = now.toLocaleDateString("en-KE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  // Cards fade in one after another, in reading order
  let cardIndex = 0;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="animate-fade-in mb-8 flex flex-col gap-4 motion-reduce:animate-none sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {greeting(now)}, {firstName}
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {user.department?.name ? `${user.department.name} · ` : ""}
            {today}
          </p>
        </div>

        {available.length > 0 && (
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a module or page"
              aria-label="Find a module or page"
              className="h-10 pl-9"
            />
          </div>
        )}
      </div>

      {available.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center shadow-sm">
          <p className="text-sm text-muted-foreground">
            No modules are assigned to your account yet. Contact your administrator.
          </p>
        </div>
      ) : visible.length === 0 ? (
        <div className="animate-fade-in rounded-xl border border-border bg-card p-8 text-center shadow-sm motion-reduce:animate-none">
          <p className="text-sm text-muted-foreground">Nothing matches &ldquo;{query.trim()}&rdquo;.</p>
        </div>
      ) : (
        <div className="space-y-8">
          {SECTION_ORDER.map((section) => {
            const entries = visible.filter((entry) => entry.module.section === section);
            if (entries.length === 0) return null;
            return (
              <div key={section}>
                <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {SECTION_LABELS[section]}
                </h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {entries.map((entry) => (
                    <ModuleCard
                      key={entry.module.id}
                      entry={entry}
                      summary={entry.module.summary?.(stats)}
                      expandAll={Boolean(needle)}
                      startExpanded={isDepartmentUser}
                      delayMs={Math.min(cardIndex++ * STAGGER_MS, MAX_STAGGER_MS)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
