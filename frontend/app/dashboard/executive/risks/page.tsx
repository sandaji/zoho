"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { KpiCard, SectionCard } from "@/components/dashboard/metrics-primitives";
import {
  SEVERITIES,
  auditGovService,
  type GovOverview,
  type RiskEntry,
} from "@/lib/audit-governance.service";
import { ErrorPanel, LoadingPanel, StaleNotice } from "@/components/executive/load-state";

const SEVERITY_BADGES: Record<string, string> = {
  LOW: "border-success-border bg-success-muted text-success-strong",
  MEDIUM: "border-info-border bg-info-muted text-info-strong",
  HIGH: "border-warning-border bg-warning-muted text-warning-strong",
  CRITICAL: "border-destructive-border bg-destructive-muted text-destructive-strong",
};

const cellTone = (score: number) => {
  if (score >= 16) return "bg-destructive-muted text-destructive-strong border-destructive-border";
  if (score >= 10) return "bg-warning-muted text-warning-strong border-warning-border";
  if (score >= 5) return "bg-warning-muted/60 text-warning-strong border-warning-border";
  return "bg-success-muted text-success-strong border-success-border";
};

export default function ExecutiveRisksPage() {
  const [overview, setOverview] = useState<GovOverview | null>(null);
  // null means "not loaded", which must never be shown as "no risks"
  const [risks, setRisks] = useState<RiskEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, rk] = await Promise.allSettled([
        auditGovService.overview(),
        auditGovService.risks({ status: "OPEN" }),
      ]);
      if (ov.status === "fulfilled") {
        setOverview(ov.value);
        setError(null);
      } else {
        const message =
          ov.reason instanceof Error ? ov.reason.message : "Could not load risk overview";
        setError(message);
        toast.error(message);
      }
      if (rk.status === "fulfilled") setRisks(rk.value);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(id);
  }, [load]);

  if (loading && !overview) return <LoadingPanel label="Loading risk overview" />;
  if (!overview) {
    return (
      <ErrorPanel
        title="The risk overview could not be loaded"
        message={error}
        onRetry={load}
        loading={loading}
      />
    );
  }

  // Copy before sorting: sorting the state array itself changes it during render
  const topRisks = risks ? [...risks].sort((a, b) => b.score - a.score).slice(0, 10) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Executive Suite / Risk &amp; Audit
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Risk, Audit &amp; Compliance
          </h1>
          <p className="text-sm text-muted-foreground">
            Enterprise risk exposure and internal control exceptions across branches.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" asChild>
            <Link href="/dashboard/audit/findings">
              Audit Findings <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link href="/dashboard/audit/risks">
              Risk Register <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button size="sm" variant="outline" onClick={load} disabled={loading}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {error && <StaleNotice />}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <KpiCard
          label="Open risks"
          value={String(overview?.risks.open ?? 0)}
          icon={<ShieldAlert className="h-4 w-4" />}
          tone={(overview?.risks.open ?? 0) > 0 ? "warn" : "good"}
        />
        {SEVERITIES.map((sev) => (
          <KpiCard
            key={sev}
            label={`${sev} risks`}
            value={String(overview?.risks.byRating[sev] ?? 0)}
            tone={
              sev === "CRITICAL" && (overview?.risks.byRating[sev] ?? 0) > 0
                ? "bad"
                : sev === "HIGH" && (overview?.risks.byRating[sev] ?? 0) > 0
                  ? "warn"
                  : "default"
            }
          />
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <SectionCard
          title="Likelihood × Impact Matrix"
          description="Open risk distribution (L5 top → L1 bottom, I1 → I5)"
          icon={<AlertTriangle className="h-4 w-4 text-warning-strong" />}
          className="lg:col-span-5"
        >
          <div className="grid grid-cols-6 gap-1.5 text-center text-xs">
            <div />
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="pb-1 font-medium text-muted-foreground">
                I{i}
              </div>
            ))}
            {[5, 4, 3, 2, 1].map((l) => (
              <div key={l} className="contents">
                <div className="flex items-center justify-center font-medium text-muted-foreground">
                  L{l}
                </div>
                {[1, 2, 3, 4, 5].map((i) => {
                  const count = overview?.risks.matrix[`${l}-${i}`] ?? 0;
                  return (
                    <div
                      key={`${l}-${i}`}
                      className={`rounded-md border py-2 font-semibold ${cellTone(l * i)}`}
                    >
                      {count > 0 ? count : "·"}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </SectionCard>

        <SectionCard
          title="Top open risks"
          badge={risks?.length}
          actionHref="/dashboard/audit/risks"
          actionLabel="Open register"
          className="lg:col-span-7"
          contentClassName="p-0"
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Risk</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-center">Score</TableHead>
                <TableHead>Rating</TableHead>
                <TableHead className="text-center">Findings</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!risks ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                    The risk list could not be loaded. Try refreshing.
                  </TableCell>
                </TableRow>
              ) : risks.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                    No open risks logged.
                  </TableCell>
                </TableRow>
              ) : (
                topRisks.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <div className="font-medium">{r.title}</div>
                        <div className="font-mono text-xs text-muted-foreground">{r.riskNumber}</div>
                      </TableCell>
                      <TableCell className="text-xs">{r.category}</TableCell>
                      <TableCell className="text-center font-semibold tabular-nums">{r.score}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={SEVERITY_BADGES[r.rating] ?? ""}>
                          {r.rating}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-center tabular-nums">{r.openFindings}</TableCell>
                    </TableRow>
                  ))
              )}
            </TableBody>
          </Table>
        </SectionCard>
      </div>
    </div>
  );
}
