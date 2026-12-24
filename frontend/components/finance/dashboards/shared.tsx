"use client";

import { useMemo, type ReactNode } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Info,
  Minus,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { compact, ksh, type Cmp, type DashboardAlert } from "@/app/dashboard/finance/lib/dashboards";

// ─── Chart styling shared by both dashboards ─────────────────────────────────

export const TOOLTIP_STYLE = {
  backgroundColor: "var(--card)",
  borderColor: "var(--border)",
  borderRadius: 8,
  fontSize: 12,
  color: "var(--card-foreground)",
};

export const AXIS_TICK = { fill: "var(--muted-foreground)", fontSize: 11 };

// ─── Alerts ──────────────────────────────────────────────────────────────────

const ALERT_ICON: Record<DashboardAlert["severity"], ReactNode> = {
  critical: <AlertCircle className="h-5 w-5 text-destructive" />,
  warning: <AlertTriangle className="h-5 w-5 text-warning" />,
  info: <Info className="h-5 w-5 text-info" />,
};

const ALERT_TONE: Record<DashboardAlert["severity"], string> = {
  critical: "bg-destructive/10 border-destructive/30",
  warning: "bg-warning-muted border-warning-border",
  info: "bg-info-muted border-info-border",
};

const ALERT_BADGE: Record<DashboardAlert["severity"], "destructive" | "warning" | "info"> = {
  critical: "destructive",
  warning: "warning",
  info: "info",
};

export function AlertsPanel({
  alerts,
  onSelect,
}: {
  alerts: DashboardAlert[];
  /** Called for alerts that point at an account, so the page can open its journal lines */
  onSelect?: (alert: DashboardAlert) => void;
}) {
  if (alerts.length === 0) return null;
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Needs attention ({alerts.length})</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 md:grid-cols-2">
        {alerts.map((alert) => {
          const clickable = !!alert.accountId && !!onSelect;
          return (
            <div
              key={alert.id}
              role={clickable ? "button" : undefined}
              tabIndex={clickable ? 0 : undefined}
              onClick={clickable ? () => onSelect?.(alert) : undefined}
              onKeyDown={
                clickable
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") onSelect?.(alert);
                    }
                  : undefined
              }
              className={cn(
                "rounded-lg border p-3",
                ALERT_TONE[alert.severity],
                clickable && "cursor-pointer transition-colors hover:brightness-95",
              )}
            >
              <div className="flex gap-3">
                <div className="mt-0.5 shrink-0">{ALERT_ICON[alert.severity]}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-foreground">{alert.title}</p>
                    <Badge variant={ALERT_BADGE[alert.severity]}>{alert.severity}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{alert.message}</p>
                  {clickable && (
                    <p className="mt-2 flex items-center text-xs font-medium text-primary">
                      See the entries <ChevronRight className="ml-0.5 h-3 w-3" />
                    </p>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

// ─── Change indicator ────────────────────────────────────────────────────────

/**
 * How a figure moved against its comparison, coloured by whether the move is
 * good or bad for the business (not by whether it went up or down).
 *  - "pct":   the percentage change (money figures)
 *  - "pts":   change in percentage points (margins)
 *  - "days":  change in days
 *  - "ratio": change in a ratio
 */
export function Delta({
  cmp,
  unit = "pct",
  label,
}: {
  cmp: Cmp | null | undefined;
  unit?: "pct" | "pts" | "days" | "ratio";
  label?: string;
}) {
  if (!cmp) return null;
  const tone =
    cmp.favourable === null
      ? "text-muted-foreground"
      : cmp.favourable
        ? "text-success"
        : "text-destructive";
  const Icon = cmp.favourable === null ? Minus : cmp.change > 0 ? ArrowUpRight : ArrowDownRight;

  let text: string;
  if (cmp.favourable === null) text = "No change";
  else if (unit === "pct") text = cmp.changePct === null ? "New" : `${Math.abs(cmp.changePct).toFixed(1)}%`;
  else if (unit === "pts") text = `${Math.abs(cmp.change).toFixed(1)} pts`;
  else if (unit === "days") text = `${Math.abs(cmp.change).toFixed(0)} days`;
  else text = Math.abs(cmp.change).toFixed(2);

  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium", tone)}>
      <Icon className="h-3.5 w-3.5" />
      {text}
      {label && <span className="font-normal text-muted-foreground">{label}</span>}
    </span>
  );
}

// ─── KPI card ────────────────────────────────────────────────────────────────

export function StatCard({
  title,
  value,
  hint,
  delta,
  tone = "default",
  children,
}: {
  title: string;
  value: ReactNode;
  hint?: ReactNode;
  delta?: ReactNode;
  tone?: "default" | "good" | "warning" | "danger";
  children?: ReactNode;
}) {
  return (
    <Card
      className={cn(
        tone === "danger" && "border-destructive/40",
        tone === "warning" && "border-warning-border",
      )}
    >
      <CardContent className="space-y-1.5 p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</p>
        <p
          className={cn(
            "text-2xl font-semibold tabular-nums",
            tone === "danger" && "text-destructive",
            tone === "good" && "text-success",
          )}
        >
          {value}
        </p>
        {delta && <div>{delta}</div>}
        {children}
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

// ─── Waterfall ───────────────────────────────────────────────────────────────

export interface WaterfallItem {
  label: string;
  value: number;
  /** "total" bars stand on zero (opening cash, gross profit...); "delta" bars float */
  kind: "total" | "delta";
}

const WATERFALL_COLOURS = {
  total: "var(--primary)",
  up: "var(--success)",
  down: "var(--destructive)",
} as const;

export function WaterfallChart({ items, height = 320 }: { items: WaterfallItem[]; height?: number }) {
  const data = useMemo(() => {
    let running = 0;
    return items.map((it) => {
      if (it.kind === "total") {
        running = it.value;
        return {
          name: it.label,
          range: [Math.min(0, it.value), Math.max(0, it.value)] as [number, number],
          value: it.value,
          tone: "total" as const,
        };
      }
      const start = running;
      running += it.value;
      return {
        name: it.label,
        range: [Math.min(start, running), Math.max(start, running)] as [number, number],
        value: it.value,
        tone: it.value >= 0 ? ("up" as const) : ("down" as const),
      };
    });
  }, [items]);

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 20, right: 8, left: 8, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
        <XAxis
          dataKey="name"
          interval={0}
          angle={-25}
          textAnchor="end"
          height={72}
          tick={AXIS_TICK}
          axisLine={{ stroke: "var(--border)" }}
          tickLine={false}
          tickFormatter={(v: string) => (v.length > 16 ? `${v.slice(0, 15)}…` : v)}
        />
        <YAxis
          tick={AXIS_TICK}
          axisLine={{ stroke: "var(--border)" }}
          tickLine={false}
          tickFormatter={(v: number) => compact(v)}
        />
        <ReferenceLine y={0} stroke="var(--border)" />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.4 }}
          content={({ active, payload }) => {
            const row = active && payload?.length ? payload[0]?.payload : null;
            if (!row) return null;
            return (
              <div style={TOOLTIP_STYLE} className="rounded-lg border px-3 py-2 shadow-sm">
                <p className="font-medium">{row.name}</p>
                <p className="tabular-nums">{ksh(row.value)}</p>
              </div>
            );
          }}
        />
        <Bar dataKey="range" radius={[4, 4, 0, 0]}>
          {data.map((d, i) => (
            <Cell key={i} fill={WATERFALL_COLOURS[d.tone]} />
          ))}
          <LabelList
            dataKey="value"
            position="top"
            formatter={(v: unknown) => compact(Number(v))}
            style={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
