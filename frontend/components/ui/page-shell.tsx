import type { ComponentType, ReactNode } from "react";
import { KpiCard } from "@/components/dashboard/metrics-primitives";
import { cn } from "@/lib/utils";

type MetricTone = "default" | "good" | "warn" | "bad" | "info";

/**
 * Standard ERP page chrome so every operational screen shares
 * the same header band, hierarchy, container width, and spacing rhythm.
 */
export interface PageShellProps {
  title: string;
  description?: string;
  /** Small uppercase line above the title, e.g. "Finance / General Ledger". */
  breadcrumb?: string;
  icon?: ComponentType<{ className?: string }>;
  /** Buttons / filters aligned to the right of the header. */
  actions?: ReactNode;
  children: ReactNode;
  /** Tailwind max-width class for header inner & content area. Defaults to max-w-7xl. */
  maxWidth?: string;
  className?: string;
}

export function PageShell({
  title,
  description,
  breadcrumb,
  icon: Icon,
  actions,
  children,
  maxWidth = "max-w-7xl",
  className,
}: PageShellProps) {
  return (
    <div className="bg-background">
      <header className="border-b border-border bg-card px-4 py-4 sm:px-6 lg:px-8">
        <div
          className={cn(
            "mx-auto flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between",
            maxWidth,
          )}
        >
          <div className="flex min-w-0 items-start gap-3">
            {Icon && (
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/50 text-primary">
                <Icon className="h-4 w-4" />
              </div>
            )}
            <div className="min-w-0">
              {breadcrumb && (
                <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {breadcrumb}
                </p>
              )}
              <h1 className="truncate text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                {title}
              </h1>
              {description && (
                <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{description}</p>
              )}
            </div>
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </header>

      <div className={cn("mx-auto space-y-6 px-4 py-5 sm:px-6 lg:px-8", maxWidth, className)}>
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
  tone = "default",
  onClick,
}: {
  title: string;
  value: string;
  detail?: string;
  icon?: ComponentType<{ className?: string }>;
  tone?: MetricTone;
  onClick?: () => void;
}) {
  return (
    <KpiCard
      label={title}
      value={value}
      sub={detail}
      tone={tone}
      onClick={onClick}
      icon={Icon ? <Icon className="h-4 w-4" /> : undefined}
    />
  );
}

/** Responsive grid for MetricCards (2 cols on tablet, 4 on wide screens). */
export function MetricGrid({ children }: { children: ReactNode }) {
  return <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{children}</section>;
}
