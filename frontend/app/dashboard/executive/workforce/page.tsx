"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowRight,
  CalendarClock,
  Layers,
  RefreshCw,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { KpiCard, SectionCard } from "@/components/dashboard/metrics-primitives";
import { peopleService, type Contract, type SalaryStructure } from "@/lib/people.service";
import { ErrorPanel, LoadingPanel, StaleNotice } from "@/components/executive/load-state";
import { plural } from "@/lib/plural";

const kes = (n: number) => `KSh ${Math.round(n || 0).toLocaleString("en-KE")}`;

const daysUntil = (d: string | null | undefined, nowMs: number) => {
  if (!d) return null;
  return Math.ceil((new Date(d).getTime() - nowMs) / (1000 * 60 * 60 * 24));
};

export default function ExecutiveWorkforcePage() {
  // null means "not loaded", which must never be shown as "0 staff"
  const [contracts, setContracts] = useState<Contract[] | null>(null);
  const [structures, setStructures] = useState<SalaryStructure[] | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, s] = await Promise.allSettled([
        peopleService.contracts({}),
        peopleService.structures(),
      ]);
      setNowMs(Date.now());
      if (c.status === "fulfilled") {
        setContracts(c.value);
        setError(null);
      } else {
        const message =
          c.reason instanceof Error ? c.reason.message : "Could not load workforce summary";
        setError(message);
        toast.error(message);
      }
      if (s.status === "fulfilled") setStructures(s.value);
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

  const summary = useMemo(() => {
    const list = contracts ?? [];
    const active = list.filter((c) => c.status === "ACTIVE");
    const drafts = list.filter((c) => c.status === "DRAFT");
    const expiring = active.filter((c) => {
      const d = daysUntil(c.endDate, nowMs);
      return d !== null && d >= 0 && d <= 60;
    });
    const monthlyBase = active.reduce((s, c) => s + Number(c.baseSalary || 0), 0);

    const byType = new Map<string, number>();
    for (const c of active) {
      const key = c.type.replaceAll("_", " ");
      byType.set(key, (byType.get(key) ?? 0) + 1);
    }
    const typeData = Array.from(byType.entries()).map(([type, count]) => ({ type, count }));

    const byBranch = new Map<string, { branch: string; headcount: number; baseCost: number }>();
    for (const c of active) {
      const name = c.employee?.branch?.name ?? "Unassigned";
      const prev = byBranch.get(name) ?? { branch: name, headcount: 0, baseCost: 0 };
      prev.headcount += 1;
      prev.baseCost += Number(c.baseSalary || 0);
      byBranch.set(name, prev);
    }

    return {
      activeCount: active.length,
      draftCount: drafts.length,
      expiringCount: expiring.length,
      monthlyBase,
      typeData,
      branchData: Array.from(byBranch.values()).sort((a, b) => b.headcount - a.headcount),
      activeStructures: structures ? structures.filter((s) => s.isActive).length : null,
    };
  }, [contracts, structures, nowMs]);

  if (loading && !contracts) return <LoadingPanel label="Loading workforce summary" />;
  if (!contracts) {
    return (
      <ErrorPanel
        title="Workforce figures are unavailable"
        message={error}
        onRetry={load}
        loading={loading}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Executive Suite / Workforce
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Workforce Intelligence
          </h1>
          <p className="text-sm text-muted-foreground">
            Aggregated headcount, contract mix, and base payroll commitments by branch.
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" asChild>
            <Link href="/dashboard/people/contracts">
              Contracts &amp; Pay <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button size="sm" variant="outline" onClick={load} disabled={loading}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {error && <StaleNotice />}

      {/* Privacy notice per blueprint Section 11 */}
      <div className="flex items-start gap-2 rounded-lg border border-info-border bg-info-muted/60 px-4 py-2.5 text-xs text-info-strong">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          <strong>Privacy guard:</strong> This executive view shows aggregated workforce metrics only. Private medical, identity, disciplinary, and individual payroll records remain restricted to authorized HR roles.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Active headcount"
          value={String(summary.activeCount)}
          sub={plural(summary.draftCount, "draft contract")}
          icon={<Users className="h-4 w-4" />}
          tone="good"
        />
        <KpiCard
          label="Monthly base commitment"
          value={kes(summary.monthlyBase)}
          sub="Active contracts only"
          icon={<Wallet className="h-4 w-4" />}
          tone="info"
        />
        <KpiCard
          label="Expiring in 60 days"
          value={String(summary.expiringCount)}
          icon={<CalendarClock className="h-4 w-4" />}
          tone={summary.expiringCount > 0 ? "warn" : "good"}
          href="/dashboard/people/contracts"
        />
        <KpiCard
          label="Active salary grades"
          value={summary.activeStructures === null ? "—" : String(summary.activeStructures)}
          icon={<Layers className="h-4 w-4" />}
          tone="default"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard title="Headcount by contract type">
          {summary.typeData.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No active contracts yet.</p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summary.typeData} margin={{ top: 4, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis
                    dataKey="type"
                    tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                    axisLine={{ stroke: "var(--border)" }}
                    tickLine={{ stroke: "var(--border)" }}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                    axisLine={{ stroke: "var(--border)" }}
                    tickLine={{ stroke: "var(--border)" }}
                  />
                  <Tooltip
                    formatter={(val) => [Number(val), "Employees"]}
                    contentStyle={{
                      borderRadius: "0.5rem",
                      border: "1px solid var(--border)",
                      backgroundColor: "var(--card)",
                      color: "var(--foreground)",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="count" fill="var(--chart-1)" radius={[5, 5, 0, 0]} maxBarSize={42} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>

        <SectionCard title="Headcount &amp; base cost by branch">
          {summary.branchData.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No branch staffing data yet.</p>
          ) : (
            <div className="divide-y divide-border/70">
              {summary.branchData.map((b) => (
                <div key={b.branch} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <div className="font-medium">{b.branch}</div>
                    <div className="text-xs text-muted-foreground">{b.headcount} active staff</div>
                  </div>
                  <span className="font-semibold tabular-nums">{kes(b.baseCost)}</span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
