"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type KpiTone = "default" | "good" | "warn" | "bad" | "info";

const TONE_VALUE: Record<KpiTone, string> = {
  default: "text-foreground",
  good: "text-success-strong",
  warn: "text-warning-strong",
  bad: "text-destructive-strong",
  info: "text-info-strong",
};

const TONE_ICON_BG: Record<KpiTone, string> = {
  default: "bg-muted text-muted-foreground",
  good: "bg-success-muted text-success-strong",
  warn: "bg-warning-muted text-warning-strong",
  bad: "bg-destructive-muted text-destructive-strong",
  info: "bg-info-muted text-info-strong",
};

export interface KpiCardProps {
  label: string;
  value: string;
  sub?: ReactNode;
  icon?: ReactNode;
  tone?: KpiTone;
  href?: string;
  onClick?: () => void;
  className?: string;
}

export function KpiCard({
  label,
  value,
  sub,
  icon,
  tone = "default",
  href,
  onClick,
  className,
}: KpiCardProps) {
  const interactive = Boolean(href || onClick);

  const inner = (
    <Card
      className={cn(
        "border-border/80 bg-card shadow-xs transition-colors hover:border-yellow-600",
        interactive && "cursor-pointer hover:border-red-600 hover:shadow-sm",
        className,
      )}
    >
      <CardContent className="p-">
        <div className="flex items-start justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            {label}
          </span>
          {icon && (
            <span
              className={cn(
                "inline-flex h-8 w-8 shrink-0 border-yellow-600 items-center justify-center rounded-lg",
                TONE_ICON_BG[tone],
              )}
            >
              {icon}
            </span>
          )}
        </div>
        <div
          className={cn(
            "mt-2 text-2xl font-bold tracking-tight tabular-nums",
            TONE_VALUE[tone],
          )}
        >
          {value}
        </div>
        {sub && (
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="truncate">{sub}</span>
            {href && (
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" />
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        {inner}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="group block w-full rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        {inner}
      </button>
    );
  }
  return inner;
}

export interface SectionCardProps {
  title: string;
  description?: string;
  icon?: ReactNode;
  badge?: string | number;
  action?: ReactNode;
  actionHref?: string;
  actionLabel?: string;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}

export function SectionCard({
  title,
  description,
  icon,
  badge,
  action,
  actionHref,
  actionLabel = "View all",
  children,
  className,
  contentClassName,
}: SectionCardProps) {
  return (
    <Card className={cn("border-border/80 bg-card shadow-xs", className)}>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-3">
        <div className="min-w-0 space-y-1">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            {icon}
            <span className="truncate">{title}</span>
            {badge !== undefined && (
              <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                {badge}
              </Badge>
            )}
          </CardTitle>
          {description && (
            <CardDescription className="text-xs">{description}</CardDescription>
          )}
        </div>
        {action ? (
          <div className="shrink-0">{action}</div>
        ) : actionHref ? (
          <Link
            href={actionHref}
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
          >
            {actionLabel}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        ) : null}
      </CardHeader>
      <CardContent className={contentClassName}>{children}</CardContent>
    </Card>
  );
}

export function RatioBar({
  ratio,
  tone = "bad",
  leftLabel,
  rightLabel,
}: {
  ratio: number;
  tone?: "good" | "warn" | "bad";
  leftLabel: string;
  rightLabel: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(ratio) ? ratio : 0));
  const fill =
    tone === "good" ? "bg-success" : tone === "warn" ? "bg-warning" : "bg-destructive";
  return (
    <div className="space-y-1.5">
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full transition-all duration-300", fill)}
          style={{ width: `${clamped}%` }}
        />
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{leftLabel}</span>
        <span className="tabular-nums">{rightLabel}</span>
      </div>
    </div>
  );
}
