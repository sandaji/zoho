"use client";

import { useAuth } from "@/lib/auth-context";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo } from "react";
import { AdminBranchProvider } from "@/lib/AdminBranchContext";
import { useHasPermission } from "@/hooks/use-permissions";
import { ADMIN_SECTION_PERMISSIONS } from "@/lib/navigation";
import { hasAdminRole } from "@/lib/role-routing";

import AdminOverview from "@/components/admin/AdminOverview";
import BranchesSection from "@/components/admin/BranchesSection";
import WarehousesSection from "@/components/admin/WarehousesSection";
import UsersSection from "@/components/admin/UsersSection";
import ProductsSection from "@/components/admin/ProductsSection";
import SalesSection from "@/components/admin/SalesSection";
import DeliveriesSection from "@/components/admin/DeliveriesSection";
import FinanceSection from "@/components/admin/FinanceSection";
import PayrollSection from "@/components/admin/PayrollSection";
import RolesSection from "@/components/admin/RolesSection";
import CreditNotesSection from "@/components/admin/CreditNotesSection";

export default function AdminDashboardPage() {
  const { user, isLoading, isAuthenticated } = useAuth();
  const { hasAnyPermission } = useHasPermission();
  const router = useRouter();
  const searchParams = useSearchParams();
  const section = searchParams.get("section") || "overview";

  const isAdminUser = hasAdminRole(user);

  // Real RBAC: derive which admin sections this user's permissions actually
  // grant, from the single source of truth in lib/navigation.ts (the same
  // map the global Sidebar uses to decide which admin links to show).
  const accessibleSections = useMemo(
    () =>
      Object.entries(ADMIN_SECTION_PERMISSIONS)
        .filter(([, permissions]) => !permissions.length || hasAnyPermission(permissions))
        .map(([key]) => key),
    [hasAnyPermission]
  );
  const canViewSection = accessibleSections.includes(section);

  useEffect(() => {
    if (isLoading) return;

    const roleRoutes: Record<string, string> = {
      procurement: "/dashboard/purchasing",
      cashier: "/dashboard/pos",
      warehouse_staff: "/dashboard/inventory",
      driver: "/dashboard/fleet",
      hr: "/dashboard/employees",
      accountant: "/dashboard/finance",
    };
    const fallback = roleRoutes[user?.role ?? ""] ?? "/dashboard";

    if (!isAuthenticated || !isAdminUser) {
      router.replace(fallback);
      return;
    }

    // Admin role, but this specific section's permissions aren't
    // held (e.g. an admin without admin.role.manage hitting ?section=roles
    // directly) — send them to the first admin section they can actually see,
    // or out of /dashboard/admin entirely if they can see none of it.
    if (!canViewSection) {
      router.replace(
        accessibleSections.length ? `/dashboard/admin?section=${accessibleSections[0]}` : fallback
      );
    }
  }, [isLoading, isAuthenticated, isAdminUser, canViewSection, accessibleSections, user, router]);

  // Return nothing while auth is resolving, user isn't admin, or this section
  // isn't permitted — no flash of forbidden UI.
  if (isLoading || !user || !isAdminUser || !canViewSection) return null;

  const renderSection = () => {
    switch (section) {
      case "overview":
        return <AdminOverview />;
      case "branches":
        return <BranchesSection />;
      case "warehouses":
        return <WarehousesSection />;
      case "users":
        return <UsersSection />;
      case "products":
        return <ProductsSection />;
      case "sales":
        return <SalesSection />;
      case "deliveries":
        return <DeliveriesSection />;
      case "finance":
        return <FinanceSection />;
      case "payroll":
        return <PayrollSection />;
      case "roles":
        return <RolesSection />;
      case "credit_notes":
        return <CreditNotesSection />;
      default:
        return <AdminOverview />;
    }
  };

  return (
    <AdminBranchProvider>
      <div className="admin-dashboard flex min-h-full flex-col bg-background">
        {/* ── Section content ─────────────────────────────────────────────── */}
        <div className="flex-1 p-5">{renderSection()}</div>
      </div>
    </AdminBranchProvider>
  );
}
