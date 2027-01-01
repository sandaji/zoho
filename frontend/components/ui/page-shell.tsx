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
      <header className="border-b border-border/60 px-4 py-2.5 sm:px-6 sm:py-3 lg:px-8">
        <div
          className={cn(
            "mx-auto flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4",
            maxWidth,
          )}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            {Icon && (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted/60 text-primary">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                {breadcrumb && (
                  <span className="truncate text-xs text-muted-foreground">
                    {breadcrumb}
                    <span className="ml-2 text-border" aria-hidden="true">/</span>
                  </span>
                )}
                <h1 className="truncate text-lg font-semibold tracking-tight text-foreground">
                  {title}
                </h1>
              </div>
              {description && (
                <p className="truncate text-xs text-muted-foreground">{description}</p>
              )}
            </div>
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </header>

      <div className={cn("mx-auto space-y-5 px-4 py-4 sm:px-6 lg:px-8", maxWidth, className)}>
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
