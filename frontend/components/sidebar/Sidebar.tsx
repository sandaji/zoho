"use client";
// frontend/components/sidebar/Sidebar.tsx

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Badge } from "@/components/ui/badge";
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
  Search,
  Settings,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Star,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";
import { useHasPermission } from "@/hooks/use-permissions";
import { hasAdminRole } from "@/lib/role-routing";
import { useStoredStringList } from "@/hooks/use-sidebar-preferences";
import { NAVIGATION_MODULES, canAccessNavigationItem } from "@/lib/navigation";
import type { NavigationPage } from "@/lib/navigation";
import { APP_NAME, isActivePath } from "./constants";
import { CommandPalette } from "./CommandPalette";
import { ModuleNavbar } from "./ModuleNavbar";
import { useGlobalSearch, useSidebarStats, useSwitcherBranches } from "./hooks";
import type { VisibleModule } from "./types";

const SECTION_LABELS: Record<string, string> = {
  operations: "Operations",
  reports: "Reports",
  system: "System",
};
const SECTION_ORDER = ["operations", "reports", "system"] as const;

type PageWithModule = NavigationPage & { module: VisibleModule };

function SidebarContentInternal() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const { user, logout, switchBranch } = useAuth();
  const { hasAnyPermission, hasPermission } = useHasPermission();
  const { state, toggleSidebar, isMobile, setOpenMobile } = useSidebar();
  const isCollapsed = state === "collapsed";

  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [shortcutHint, setShortcutHint] = useState("Ctrl K");

  const favorites = useStoredStringList("swiftpos.sidebar.favorites");
  const recents = useStoredStringList("swiftpos.sidebar.recents", 8);
  const pinnedModules = useStoredStringList("swiftpos.sidebar.pinned-modules");

  const isAdminUser = hasAdminRole(user);
  const switcherBranches = useSwitcherBranches(isAdminUser);
  const stats = useSidebarStats(Boolean(user), user?.branchId);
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
    const visible = NAVIGATION_MODULES.map((module) => ({
      ...module,
      pages: module.pages.filter((page) =>
        canAccessNavigationItem(page, user.role, hasAnyPermission)
      ),
    })).filter(
      (module) =>
        canAccessNavigationItem(module, user.role, hasAnyPermission) && module.pages.length > 0
    );

    return [...visible].sort(
      (left, right) =>
        Number(pinnedModules.value.includes(right.id)) -
        Number(pinnedModules.value.includes(left.id))
    );
  }, [hasAnyPermission, pinnedModules.value, user]);

  // Ctrl/Cmd+K toggles the palette. (Ctrl+1..3 were removed: they clash with
  // browser tab switching.)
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

  const allPages = useMemo<PageWithModule[]>(
    () => visibleModules.flatMap((module) => module.pages.map((page) => ({ ...page, module }))),
    [visibleModules]
  );

  const currentPage = useMemo(
    () =>
      [...allPages]
        .sort((a, b) => b.href.length - a.href.length)
        .find((page) => isActivePath(pathname, page.href, search)),
    [allPages, pathname, search]
  );

  const currentHref = currentPage?.href;
  const updateRecents = recents.update;
  useEffect(() => {
    if (currentHref) {
      updateRecents((items) => [currentHref, ...items.filter((item) => item !== currentHref)]);
    }
  }, [currentHref, updateRecents]);

  const sections = useMemo(
    () =>
      SECTION_ORDER.map((key) => ({
        key,
        modules: visibleModules.filter((module) => module.section === key),
      })).filter((section) => section.modules.length > 0),
    [visibleModules]
  );

  const favoritePages = useMemo(
    () => allPages.filter((page) => favorites.value.includes(page.href)),
    [allPages, favorites.value]
  );
  const recentPages = useMemo(
    () =>
      recents.value
        .map((href) => allPages.find((page) => page.href === href))
        .filter((page): page is PageWithModule => Boolean(page))
        .slice(0, 3),
    [allPages, recents.value]
  );

  const closeOverlays = useCallback(() => {
    if (isMobile) setOpenMobile(false);
    setIsPaletteOpen(false);
    setSearchQuery("");
  }, [isMobile, setOpenMobile]);

  const navigate = useCallback(
    (href: string) => {
      router.push(href);
      closeOverlays();
    },
    [closeOverlays, router]
  );

  const handleBranchSwitch = async (branchId: string) => {
    if (isSwitching) return;
    setIsSwitching(true);
    setSwitchError(null);
    try {
      await switchBranch(branchId);
      setSwitcherOpen(false);
      // Page content is remounted by SidebarLayout (keyed on the branch).
      router.refresh();
    } catch (error) {
      setSwitchError(error instanceof Error ? error.message : "Could not switch branch");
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

  const renderPageLink = (page: PageWithModule, extra?: React.ReactNode) => (
    <SidebarMenuItem key={page.href}>
      <SidebarMenuButton asChild isActive={isActivePath(pathname, page.href, search)}>
        <Link href={page.href} onClick={closeOverlays}>
          <page.icon className="h-4 w-4" />
          <span>{page.label}</span>
        </Link>
      </SidebarMenuButton>
      {extra}
    </SidebarMenuItem>
  );

  return (
    <>
      <SidebarHeader className={cn("border-b border-sidebar-border", isCollapsed ? "items-center p-2" : "p-3")}>
        <div className={cn("flex", isCollapsed ? "flex-col items-center gap-2" : "items-center justify-between gap-2.5")}>
          {!isCollapsed && (
            <div className="flex min-w-0 flex-1 flex-col pl-1">
              <span className="truncate text-sm font-bold tracking-tight text-sidebar-foreground">
                {APP_NAME}
              </span>
              {!isAdminUser && (
                <span className="truncate text-[11px] text-sidebar-foreground/65">{branchName}</span>
              )}
            </div>
          )}
          <SidebarMenuButton
            onClick={toggleSidebar}
            className="h-8 w-8 shrink-0 justify-center p-0"
            aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </SidebarMenuButton>
        </div>

        {isAdminUser && switcherBranches.length > 0 && !isCollapsed && (
          <div className="mt-2">
            <DropdownMenu open={switcherOpen} onOpenChange={setSwitcherOpen}>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  className="h-9 w-full justify-start rounded-md border border-sidebar-border/70 bg-sidebar-accent/30 px-2.5 text-xs text-sidebar-foreground hover:bg-sidebar-accent"
                  disabled={isSwitching}
                >
                  <Building2 className="mr-2 h-3.5 w-3.5 text-sidebar-foreground/80" />
                  <span className="flex-1 truncate text-left font-medium">
                    {isSwitching ? "Switching…" : branchName}
                  </span>
                  <ChevronsUpDown className="ml-1 h-3.5 w-3.5 opacity-50" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-[var(--radix-dropdown-menu-trigger-width)] min-w-56"
              >
                <DropdownMenuLabel className="px-2.5 py-2 text-xs uppercase tracking-wide text-muted-foreground">
                  Switch Branch
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => handleBranchSwitch("all")}
                  className="min-h-9 gap-2 rounded-md px-2.5"
                >
                  <Globe2 className="h-3.5 w-3.5" />
                  <span className="min-w-0 flex-1 truncate text-sm">All branches</span>
                  {!user.branchId && <Check className="h-3.5 w-3.5 text-primary" />}
                </DropdownMenuItem>
                {switcherBranches.map((branch) => (
                  <DropdownMenuItem
                    key={branch.id}
                    onClick={() => handleBranchSwitch(branch.id)}
                    className="min-h-9 gap-2 rounded-md px-2.5"
                  >
                    <Building2 className="h-3.5 w-3.5" />
                    <span className="min-w-0 flex-1 truncate text-sm">{branch.name}</span>
                    {user.branchId === branch.id && <Check className="h-3.5 w-3.5 text-primary" />}
                  </DropdownMenuItem>
                ))}
                {switchError && (
                  <p role="alert" className="px-2.5 py-2 text-xs text-destructive">
                    {switchError}
                  </p>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </SidebarHeader>

      <div className="border-b border-sidebar-border p-2.5">
        <SidebarMenuButton
          onClick={() => setIsPaletteOpen(true)}
          className={cn(
            "h-9 w-full justify-start rounded-md border border-sidebar-border/70 bg-sidebar-accent/40 text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground",
            isCollapsed && "justify-center border-transparent bg-transparent"
          )}
        >
          <Search className="h-4 w-4" />
          {!isCollapsed && (
            <>
              <span className="flex-1 text-left text-xs">Search or run a command…</span>
              <kbd className="rounded border border-sidebar-border/80 bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                {shortcutHint}
              </kbd>
            </>
          )}
        </SidebarMenuButton>
      </div>

      <SidebarContent className={cn("gap-0 overflow-x-hidden", isCollapsed ? "p-0" : "p-1.5")}>
        {!isCollapsed && favoritePages.length > 0 && (
          <SidebarGroup className="p-1">
            <SidebarGroupLabel>Favorites</SidebarGroupLabel>
            <SidebarMenu>
              {favoritePages.map((page) =>
                renderPageLink(
                  page,
                  <SidebarMenuAction
                    onClick={() => favorites.toggle(page.href)}
                    aria-label={`Remove ${page.label} from favorites`}
                    className="text-warning"
                  >
                    <Star className="h-3 w-3 fill-current" />
                  </SidebarMenuAction>
                )
              )}
            </SidebarMenu>
          </SidebarGroup>
        )}

        {!isCollapsed && recentPages.length > 0 && (
          <SidebarGroup className="p-1">
            <SidebarGroupLabel>Recent</SidebarGroupLabel>
            <SidebarMenu>{recentPages.map((page) => renderPageLink(page))}</SidebarMenu>
          </SidebarGroup>
        )}

        {sections.map(({ key, modules }) => (
          <SidebarGroup key={key} className={isCollapsed ? "p-0" : "p-1"}>
            {!isCollapsed && <SidebarGroupLabel>{SECTION_LABELS[key]}</SidebarGroupLabel>}
            <SidebarMenu>
              {modules.map((module) => {
                const Icon = module.icon;
                const isPinned = pinnedModules.value.includes(module.id);
                const isActive = module.pages.some((page) => isActivePath(pathname, page.href, search));
                const summary = module.summary?.(stats);

                return (
                  <SidebarMenuItem key={module.id}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      tooltip={module.label}
                      className="w-full pr-16"
                    >
                      <Link href={module.pages[0].href} onClick={closeOverlays}>
                        <Icon
                          className={cn(
                            "h-4 w-4",
                            isActive ? "text-sidebar-accent-foreground" : "text-sidebar-foreground/60"
                          )}
                        />
                        {!isCollapsed && (
                          <>
                            <span className="flex-1">{module.label}</span>
                            {summary && (
                              <Badge
                                variant="secondary"
                                className="border-0 bg-sidebar-accent px-1.5 text-[10px] font-medium text-sidebar-foreground"
                              >
                                {summary}
                              </Badge>
                            )}
                          </>
                        )}
                      </Link>
                    </SidebarMenuButton>
                    {!isCollapsed && (
                      <SidebarMenuAction
                        onClick={() => pinnedModules.toggle(module.id)}
                        aria-label={`${isPinned ? "Unpin" : "Pin"} ${module.label}`}
                        title={`${isPinned ? "Unpin" : "Pin"} ${module.label}`}
                        showOnHover
                        className="right-0"
                      >
                        <Pin className={cn("h-3 w-3", isPinned && "fill-current text-sidebar-accent-foreground")} />
                      </SidebarMenuAction>
                    )}
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border p-2">
        <SidebarMenu className={cn("items-stretch gap-1", isCollapsed ? "flex-col" : "flex-row")}>
          <SidebarMenuItem className={!isCollapsed ? "min-w-0 flex-1" : undefined}>
            <SidebarMenuButton
              asChild
              isActive={isActivePath(pathname, "/dashboard/settings", search)}
              tooltip="Settings"
            >
              <Link href="/dashboard/settings" onClick={closeOverlays} className="flex items-center gap-2">
                <Settings className="h-4 w-4" />
                {!isCollapsed && <span>Settings</span>}
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem className={!isCollapsed ? "min-w-0 flex-1" : undefined}>
            <SidebarMenuButton
              onClick={handleLogout}
              tooltip="Logout"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              <LogOut className="h-4 w-4" />
              {!isCollapsed && <span>Logout</span>}
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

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

export function CustomSidebar() {
  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarContentInternal />
    </Sidebar>
  );
}

export function SidebarLayout({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();

  return (
    <SidebarProvider defaultOpen={true}>
      <CustomSidebar />
      <main className="flex-1 overflow-y-auto">
        <div className="sticky top-0 z-30 flex h-14 items-center border-b bg-background px-4 lg:hidden">
          <SidebarTrigger />
          <span className="ml-2 font-semibold">{APP_NAME}</span>
        </div>
        <ModuleNavbar />
        {/* Remount page content when the branch changes so every page refetches
            for the new branch instead of showing the previous branch's data. */}
        <div key={user?.branchId ?? "all"}>{children}</div>
      </main>
    </SidebarProvider>
  );
}
