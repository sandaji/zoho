"use client";

import { useAuth } from "@/lib/auth-context";
import { useHasPermission } from "@/hooks/use-permissions";
import { useRouter, usePathname } from "next/navigation";
import { useEffect } from "react";
import { Users, Truck, ArrowLeft, Briefcase } from "lucide-react";
import { cn } from "@/lib/utils";
import Link from "next/link";

const CRM_SECTIONS = {
  pipeline: {
    label: "Pipeline",
    icon: Briefcase,
    href: "/dashboard/crm/pipeline",
    permissions: ["crm.pipeline.view", "crm.pipeline.manage", "crm.pipeline.view_all"],
  },
  customers: {
    label: "Customers",
    icon: Users,
    href: "/dashboard/crm/customers",
    permissions: ["sales.customer.view", "sales.customer.manage"],
  },
  vendors: {
    label: "Vendors",
    icon: Truck,
    href: "/dashboard/crm/vendors",
    permissions: ["purchasing.vendor.view", "purchasing.vendor.manage"],
  },
};

export default function CRMLayout({ children }: { children: React.ReactNode }) {
  const { user, isLoading, isAuthenticated } = useAuth();
  const { hasAnyPermission } = useHasPermission();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (
      !isLoading &&
      (!isAuthenticated ||
        !hasAnyPermission([
          "crm.pipeline.view",
          "crm.pipeline.manage",
          "crm.pipeline.view_all",
          "sales.customer.view",
          "sales.customer.manage",
          "purchasing.vendor.view",
          "purchasing.vendor.manage",
        ]))
    ) {
      router.push("/auth/login");
    }
  }, [isLoading, isAuthenticated, hasAnyPermission, router]);

  if (isLoading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-foreground">
        <div className="text-center">
          <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-b-2 border-primary" />
          <p className="font-medium text-primary">Loading CRM…</p>
        </div>
      </div>
    );
  }

  // Get available sections for this user
  const availableSections = Object.entries(CRM_SECTIONS).filter(([_, section]) =>
    hasAnyPermission(section.permissions)
  );

  if (availableSections.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-foreground">
        <div className="rounded-xl border border-destructive/30 bg-card p-10 text-center shadow-sm">
          <Users className="mx-auto mb-3 h-12 w-12 text-destructive" />
          <h1 className="text-xl font-bold text-destructive">Access Denied</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            You don&apos;t have permission to access CRM.
          </p>
        </div>
      </div>
    );
  }

  // Determine current section from pathname
  const currentSection = Object.entries(CRM_SECTIONS).find(([_, section]) =>
    pathname.includes(section.href)
  )?.[0] as keyof typeof CRM_SECTIONS | undefined;

  const sectionTitle: Record<keyof typeof CRM_SECTIONS, string> = {
    pipeline: "CRM Sales Pipeline",
    customers: "CRM Customers",
    vendors: "CRM Vendors",
  };
  const headerTitle = currentSection ? sectionTitle[currentSection] : "CRM";

  return (
    <div className="flex flex-col min-h-screen bg-background text-foreground">
      {/* ── Navigation Header ──────────────────────────────────────────────────── */}
      <div className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur-sm px-6 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Back Button & Title */}
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/dashboard"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-accent"
              title="Back to Dashboard"
              aria-label="Back to Dashboard"
            >
              <ArrowLeft className="h-4 w-4 text-muted-foreground" />
            </Link>
            <h1 className="truncate text-lg font-semibold tracking-tight text-foreground">
              {headerTitle}
            </h1>
          </div>

          {/* Section Tabs */}
          <div className="flex flex-wrap gap-1.5">
            {availableSections.map(([key, sectionConfig]) => {
              const Icon = sectionConfig.icon;
              const isActive = pathname.includes(sectionConfig.href) || key === currentSection;

              return (
                <Link
                  key={key}
                  href={sectionConfig.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                  )}
                >
                  <Icon className="h-4 w-4" />
                  <span>{sectionConfig.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Content ────────────────────────────────────────────────────────────── */}
      <div className="flex-1 px-6 py-4">{children}</div>
    </div>
  );
}
