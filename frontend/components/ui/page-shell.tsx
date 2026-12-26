import type { ComponentType, ReactNode } from "react";
import { KpiCard } from "@/components/dashboard/metrics-primitives";
import { cn } from "@/lib/utils";

// `description`, `breadcrumb` and `icon` are still accepted so existing callers
// compile, but the header no longer renders them.

/**
 * Standard page chrome, extracted from the Payroll page so every screen shares
 * the same header bar, content width, spacing and rhythm.
 *
 *   <PageShell
 *     icon={Wallet}
 *     breadcrumb="Human Resources / Payroll"
 *     title="Payroll"
 *     description="Prepare, review, approve, and record employee payments."
 *     actions={<Button>New payroll</Button>}
 *   >
 *     ...sections (spaced with space-y-6)...
 *   </PageShell>
 */
export interface PageShellProps {
  title: string;
  description?: string;
  /** Small line above the title, e.g. "Finance / General Ledger". */
  breadcrumb?: string;
  icon?: ComponentType<{ className?: string }>;
  /** Buttons / filters aligned to the right of the header. */
  actions?: ReactNode;
  children: ReactNode;
  /** Tailwind max-width class for the content area. Defaults to max-w-7xl. */
  maxWidth?: string;
  className?: string;
}

export function PageShell({
  title,
  actions,
  children,
  maxWidth = "max-w-none",
  className,
}: PageShellProps) {
  return (
    <div className="bg-background">
      <header className="border-b border-border bg-card px-4 py-3 sm:px-6 lg:px-8">
        <div className={cn("mx-auto flex flex-wrap items-center justify-between gap-4", maxWidth)}>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">{title}</h1>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </header>

      <div className={cn("mx-auto space-y-6 px-4 py-4 sm:px-6 lg:px-8", maxWidth, className)}>
        {children}
      </div>
    </div>
  );
}

/** Metric tile backed by the canonical KpiCard primitive. */
export function MetricCard({
  title,
  value,
  detail,
  icon: Icon,
}: {
  title: string;
  value: string;
  detail?: string;
  icon?: ComponentType<{ className?: string }>;
}) {
  return (
    <KpiCard
      label={title}
      value={value}
      sub={detail}
      icon={Icon ? <Icon className="h-4 w-4" /> : undefined}
    />
  );
}

/** Responsive grid for MetricCards (2 cols on tablet, 4 on wide screens). */
export function MetricGrid({ children }: { children: ReactNode }) {
  return <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{children}</section>;
}
