"use client";
// frontend/components/sidebar/Sidebar.tsx

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Building2,
  Check,
  ChevronsUpDown,
  Globe2,
  LayoutGrid,
  LogOut,
  Search,
  Settings,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useHasPermission } from "@/hooks/use-permissions";
import { hasAdminRole } from "@/lib/role-routing";
import { NAVIGATION_MODULES, canAccessNavigationItem } from "@/lib/navigation";
import { APP_NAME } from "./constants";
import { CommandPalette } from "./CommandPalette";
import { ModuleNavbar } from "./ModuleNavbar";
import { useGlobalSearch, useSwitcherBranches } from "./hooks";
import type { VisibleModule } from "./types";

function TopNavShell() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, logout, switchBranch } = useAuth();
  const { hasAnyPermission, hasPermission } = useHasPermission();

  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [shortcutHint, setShortcutHint] = useState("Ctrl K");

  const isAdminUser = hasAdminRole(user);
  const switcherBranches = useSwitcherBranches(isAdminUser);
  const searchResults = useGlobalSearch(
    searchQuery,
    hasAnyPermission(["inventory.product.view", "inventory.product.manage"]),
    hasAnyPermission(["sales.order.create", "sales.order.view_all"])
  );

  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcutHint("⌘K");
  }, []);

  const visibleModules = useMemo<VisibleModule[]>(() => {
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

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setIsPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const navigate = useCallback(
    (href: string) => {
      router.push(href);
      setIsPaletteOpen(false);
      setSearchQuery("");
    },
    [router]
  );

  const handleBranchSwitch = async (branchId: string) => {
    if (isSwitching) return;
    setIsSwitching(true);
    setSwitchError(null);
    try {
      await switchBranch(branchId);
      setSwitcherOpen(false);
      router.refresh();
    } catch (error) {
      setSwitchError(
        error instanceof Error ? error.message : "Could not switch branch"
      );
    } finally {
      setIsSwitching(false);
    }
  };

  const handleLogout = () => {
    logout();
    router.push("/auth/login");
  };

  if (!user) return null;

  const branchName = user.branchId
    ? (switcherBranches.find((branch) => branch.id === user.branchId)?.name ??
      user.branch?.name ??
      "Branch")
    : "All branches";

  const isLauncherHome = pathname === "/dashboard";

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-sidebar-border bg-sidebar text-sidebar-foreground">
        <div className="flex h-14 items-center gap-3 px-4 sm:px-6">
          {/* App Launcher / Home link */}
          <Link
            href="/dashboard"
            className="flex shrink-0 items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-bold tracking-tight text-sidebar-foreground transition-colors hover:bg-sidebar-accent"
            title="All Menus"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
              <LayoutGrid className="h-4 w-4" />
            </span>
            <span className="hidden sm:inline">{APP_NAME}</span>
          </Link>

          {/* Branch indicator / switcher */}
          {isAdminUser && switcherBranches.length > 0 ? (
            <DropdownMenu open={switcherOpen} onOpenChange={setSwitcherOpen}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  disabled={isSwitching}
                  className="flex h-8 max-w-[200px] items-center gap-1.5 rounded-md border border-sidebar-border bg-sidebar-accent px-2.5 text-xs font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent/80 disabled:opacity-60"
                >
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-sidebar-foreground/75" />
                  <span className="truncate">
                    {isSwitching ? "Switching…" : branchName}
                  </span>
                  <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-56">
                <DropdownMenuLabel className="px-2.5 py-2 text-xs uppercase tracking-wide text-muted-foreground">
                  Switch Branch
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => handleBranchSwitch("all")}
                  className="min-h-9 gap-2 rounded-md px-2.5"
                >
                  <Globe2 className="h-3.5 w-3.5" />
                  <span className="min-w-0 flex-1 truncate text-sm">
                    All branches
                  </span>
                  {!user.branchId && <Check className="h-3.5 w-3.5 text-primary" />}
                </DropdownMenuItem>
                {switcherBranches.map((branch) => (
                  <DropdownMenuItem
                    key={branch.id}
                    onClick={() => handleBranchSwitch(branch.id)}
                    className="min-h-9 gap-2 rounded-md px-2.5"
                  >
                    <Building2 className="h-3.5 w-3.5" />
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {branch.name}
                    </span>
                    {user.branchId === branch.id && (
                      <Check className="h-3.5 w-3.5 text-primary" />
                    )}
                  </DropdownMenuItem>
                ))}
                {switchError && (
                  <p role="alert" className="px-2.5 py-2 text-xs text-destructive">
                    {switchError}
                  </p>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <span className="hidden truncate text-xs text-sidebar-foreground/75 sm:inline">
              {branchName}
            </span>
          )}

          <div className="flex-1" />

          {/* Command palette search */}
          <button
            type="button"
            onClick={() => setIsPaletteOpen(true)}
            className="flex h-8 items-center gap-2 rounded-md border border-sidebar-border bg-sidebar-accent px-2.5 text-xs text-sidebar-foreground/80 transition-colors hover:text-sidebar-foreground sm:w-56"
            aria-label="Search or run a command"
          >
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden flex-1 text-left sm:inline">Search…</span>
            <kbd className="hidden rounded border border-sidebar-border bg-sidebar px-1.5 py-0.5 font-mono text-[10px] sm:inline">
              {shortcutHint}
            </kbd>
          </button>

          {/* Settings */}
          <Link
            href="/dashboard/settings"
            className="flex h-8 w-8 items-center justify-center rounded-md text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
            title="Settings"
            aria-label="Settings"
          >
            <Settings className="h-4 w-4" />
          </Link>

          {/* Logout */}
          <button
            type="button"
            onClick={handleLogout}
            className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
            title="Logout"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>

        {/* Show horizontal module sub-navigation when inside a module, not on the launcher */}
        {!isLauncherHome && <ModuleNavbar />}
      </header>

      <CommandPalette
        isOpen={isPaletteOpen}
        onOpenChange={setIsPaletteOpen}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        searchResults={searchResults}
        modules={visibleModules}
        isAdminUser={isAdminUser}
        hasPermission={hasPermission}
        onNavigate={navigate}
        onSwitchBranch={() => {
          setIsPaletteOpen(false);
          setSwitcherOpen(true);
        }}
      />
    </>
  );
}

export function SidebarLayout({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();

  return (
    <div className="flex min-h-screen flex-col bg-muted/30">
      <TopNavShell />
      <main className="flex-1 overflow-y-auto">
        {/* Remount page content when the branch changes so every page refetches
            for the new branch instead of showing the previous branch's data. */}
        <div key={user?.branchId ?? "all"}>{children}</div>
      </main>
    </div>
  );
}
