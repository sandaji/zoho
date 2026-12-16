"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useHasPermission } from "@/hooks/use-permissions";
import { getRoleDashboardRoute, hasAdminRole } from "@/lib/role-routing";
import { NAVIGATION_MODULES, canAccessNavigationItem } from "@/lib/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Package, Truck, ShoppingCart, FileText } from "lucide-react";

export default function DashboardPage() {
  const { user, isLoading } = useAuth();
  const { hasPermission, hasAnyPermission } = useHasPermission();
  const router = useRouter();

  // Redirect based on role – only for roles with a dedicated dashboard.
  // Use the full roles array (RBAC + legacy) so a role granted purely
  // through the multi-role system still resolves correctly — same pattern
  // the login page uses.
  const userRoles =
    user?.roles && user.roles.length > 0 ? user.roles : user?.role ? [user.role] : [];

  const isDepartmentUser = Boolean(user?.department?.modules?.length) && !hasAdminRole(user);

  useEffect(() => {
    if (!isLoading && user && !isDepartmentUser) {
      const roleDashboard = getRoleDashboardRoute(userRoles);
      if (roleDashboard !== "/dashboard") {
        router.replace(roleDashboard);
      }
    }
  }, [user, isLoading, router]);

  // Show redirect loading state
  if (!isLoading && user && !isDepartmentUser) {
    const roleDashboard = getRoleDashboardRoute(userRoles);
    if (roleDashboard !== "/dashboard") {
      return (
        <div className="flex min-h-screen items-center justify-center bg-background">
          <div className="text-center">
            <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-b-2 border-primary" />
            <p className="font-medium text-primary">Redirecting to your dashboard…</p>
          </div>
        </div>
      );
    }
  }

  // Account page: one card for each screen this person can open
  if (user && isDepartmentUser) {
    const pages = NAVIGATION_MODULES.filter(
      (module) =>
        module.id !== "home" &&
        module.id !== "settings" &&
        canAccessNavigationItem(module, user.role, hasAnyPermission),
    ).flatMap((module) =>
      module.pages.filter((page) => canAccessNavigationItem(page, user.role, hasAnyPermission)),
    );

    return (
      <div className="p-6">
        <div className="mx-auto max-w-screen-xl space-y-6">
          <div className="rounded-xl border border-border bg-card px-6 py-5 shadow-sm">
            <h1 className="text-2xl font-bold text-foreground">{user.department?.name}</h1>
            <p className="mt-1 text-sm text-muted-foreground">Signed in as {user.name}</p>
          </div>
          {pages.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No modules yet. Ask your administrator to assign you a role.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {pages.map((page) => (
                <button
                  key={page.href}
                  onClick={() => router.push(page.href)}
                  className="flex items-center gap-3 rounded-xl border border-border bg-card p-5 text-left font-medium text-foreground shadow-sm transition-colors hover:border-primary/40 hover:bg-accent"
                >
                  <page.icon className="h-5 w-5 text-primary" />
                  {page.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  const quickActions = [
    {
      label: "Create Sales Order",
      icon: ShoppingCart,
      permission: "sales.order.create",
      route: "/dashboard/pos",
    },
    {
      label: "Check Inventory",
      icon: Package,
      permission: "inventory.product.view",
      route: "/dashboard/inventory",
    },
    {
      label: "Track Delivery",
      icon: Truck,
      permission: "sales.order.manage",
      route: "/dashboard/fleet",
    },
    {
      label: "View Reports",
      icon: FileText,
      permission: "finance.report.aging",
      route: "/dashboard/reports",
    },
  ];

  return (
    <div className="p-6">
      <div className="mx-auto max-w-screen-xl space-y-6">
        {/* Header */}
        <div className="rounded-xl border border-border bg-card px-6 py-5 shadow-sm">
          <h1 className="text-2xl font-bold text-foreground">Welcome back, {user?.name}!</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Choose an action to get started.
          </p>
        </div>

        {/* Quick Actions */}
        <Card className="rounded-xl border border-border bg-card shadow-sm">
          <CardHeader>
            <CardTitle className="text-foreground">Quick Actions</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid gap-2 sm:grid-cols-2">
              {quickActions.map((action) => {
                if (!hasPermission(action.permission)) return null;
                const Icon = action.icon;
                return (
                  <button
                    key={action.label}
                    onClick={() => router.push(action.route)}
                    className="flex w-full items-center gap-3 rounded-lg border border-border px-4 py-3 text-sm font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-accent hover:text-accent-foreground"
                  >
                    <Icon className="h-4 w-4 text-primary" />
                    {action.label}
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
