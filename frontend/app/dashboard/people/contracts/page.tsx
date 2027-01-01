"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileSignature,
  FileText,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageShell } from "@/components/ui/page-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { KpiCard } from "@/components/dashboard/metrics-primitives";
import { useHasPermission } from "@/hooks/use-permissions";
import {
  CONTRACT_STATUS_COLORS,
  CONTRACT_TYPES,
  peopleService,
  type Contract,
  type SalaryComponent,
  type SalaryStructure,
} from "@/lib/people.service";
import { cn } from "@/lib/utils";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const kes = (n: number) => `KSh ${Math.round(n || 0).toLocaleString("en-KE")}`;
const day = (d?: string | null) =>
  d
    ? new Date(d).toLocaleDateString("en-KE", { year: "numeric", month: "short", day: "numeric" })
    : "—";
const err = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

const initials = (name?: string | null) => {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
};

const daysUntil = (d: string | null | undefined, nowMs: number) => {
  if (!d) return null;
  const diff = Math.ceil((new Date(d).getTime() - nowMs) / (1000 * 60 * 60 * 24));
  return diff;
};

const flushTableClass =
  "p-0 [&_[data-slot=table-container]]:rounded-none [&_[data-slot=table-container]]:border-0 [&_[data-slot=table-container]]:shadow-none";

function computeSamplePay(base: number, comps: SalaryComponent[]) {
  let allowances = 0;
  let deductions = 0;
  for (const c of comps) {
    const amt = c.calc === "PERCENT_OF_BASE" ? (base * (c.value || 0)) / 100 : c.value || 0;
    if (c.kind === "DEDUCTION") deductions += amt;
    else allowances += amt;
  }
  return { base, allowances, deductions, net: base + allowances - deductions };
}

export default function ContractsPage() {
  const { hasPermission } = useHasPermission();
  const canManage = hasPermission("hr.contract.manage");
  const canActivate = hasPermission("hr.contract.activate");
  const canStructures = hasPermission("hr.salary_structure.manage");
  const canPayroll = hasPermission("hr.payroll.manage");

  const [tab, setTab] = useState("contracts");
  const [rows, setRows] = useState<Contract[]>([]);
  const [allContracts, setAllContracts] = useState<Contract[]>([]);
  const [structures, setStructures] = useState<SalaryStructure[]>([]);
  const [status, setStatus] = useState("ALL");
  const [expiring, setExpiring] = useState(false);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [openId, setOpenId] = useState<string | null>(null);
  const [newContract, setNewContract] = useState(false);
  const [editStruct, setEditStruct] = useState<SalaryStructure | "new" | null>(null);
  const [period, setPeriod] = useState({
    month: String(new Date().getMonth() + 1),
    year: String(new Date().getFullYear()),
  });
  const [busy, setBusy] = useState(false);

  const fetchContractsData = useCallback(async () => {
    const [filtered, unfiltered, s] = await Promise.all([
      peopleService.contracts({
        status: status === "ALL" ? undefined : status,
        search: search || undefined,
        expiringInDays: expiring ? 60 : undefined,
      }),
      peopleService.contracts({}),
      peopleService.structures(),
    ]);
    return { filtered, unfiltered, s };
  }, [status, search, expiring]);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetchContractsData();
      setNowMs(Date.now());
      setRows(res.filtered);
      setAllContracts(res.unfiltered);
      setStructures(res.s);
    } catch (e) {
      toast.error(err(e));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [fetchContractsData]);

  useEffect(() => {
    let cancelled = false;
    void fetchContractsData()
      .then((res) => {
        if (cancelled) return;
        setNowMs(Date.now());
        setRows(res.filtered);
        setAllContracts(res.unfiltered);
        setStructures(res.s);
      })
      .catch((e) => {
        if (!cancelled) toast.error(err(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchContractsData]);

  const metrics = useMemo(() => {
    const active = allContracts.filter((c) => c.status === "ACTIVE");
    const drafts = allContracts.filter((c) => c.status === "DRAFT");
    const permanent = active.filter((c) => c.type === "PERMANENT").length;
    const expiringSoon = active.filter((c) => {
      const d = daysUntil(c.endDate, nowMs);
      return d !== null && d >= 0 && d <= 60;
    });
    const monthlyBase = active.reduce((sum, c) => sum + (c.baseSalary || 0), 0);
    const activeStructures = structures.filter((s) => s.isActive).length;
    return {
      activeCount: active.length,
      permanentPct: active.length ? Math.round((permanent / active.length) * 100) : 0,
      draftCount: drafts.length,
      expiringCount: expiringSoon.length,
      monthlyBase,
      activeStructures,
    };
  }, [allContracts, structures, nowMs]);

  const hasFilters = status !== "ALL" || expiring || search.trim() !== "";

  const clearFilters = () => {
    setStatus("ALL");
    setExpiring(false);
    setSearch("");
  };

  const generate = async () => {
    setBusy(true);
    try {
      const r = await peopleService.generatePayroll({
        month: Number(period.month),
        year: Number(period.year),
      });
      toast.success(
        `${r.created} payroll record(s) drafted (${kes(r.totalNet)} net)${
          r.skippedExisting ? `, ${r.skippedExisting} already existed` : ""
        }`,
      );
    } catch (e) {
      toast.error(err(e));
    } finally {
      setBusy(false);
    }
  };

  const selectedMonthName = MONTHS[Number(period.month) - 1] ?? `Month ${period.month}`;

  return (
    <PageShell
      icon={Users}
      breadcrumb="Human Resources / People & Compensation"
      title="Contracts & Pay Structures"
      description="Manage employment terms, salary grades, dual-control activations, and payroll drafting."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={refreshing || loading}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {tab === "contracts" && canManage && (
            <Button size="sm" onClick={() => setNewContract(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              New contract
            </Button>
          )}
          {tab === "structures" && canStructures && (
            <Button size="sm" onClick={() => setEditStruct("new")}>
              <Plus className="mr-1.5 h-4 w-4" />
              New structure
            </Button>
          )}
        </div>
      }
    >

      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Active contracts"
          value={String(metrics.activeCount)}
          sub={`${metrics.permanentPct}% permanent terms`}
          icon={<Users className="h-4 w-4" />}
          tone="good"
          onClick={() => {
            setTab("contracts");
            setStatus("ACTIVE");
            setExpiring(false);
          }}
        />
        <KpiCard
          label="Awaiting activation"
          value={String(metrics.draftCount)}
          sub={metrics.draftCount > 0 ? "Requires second-person approval" : "No drafts pending"}
          icon={<FileSignature className="h-4 w-4" />}
          tone={metrics.draftCount > 0 ? "warn" : "default"}
          onClick={() => {
            setTab("contracts");
            setStatus("DRAFT");
            setExpiring(false);
          }}
        />
        <KpiCard
          label="Expiring in 60 days"
          value={String(metrics.expiringCount)}
          sub={metrics.expiringCount > 0 ? "Click to filter renewals" : "All terms healthy"}
          icon={<CalendarClock className="h-4 w-4" />}
          tone={metrics.expiringCount > 0 ? "bad" : "good"}
          onClick={() => {
            setTab("contracts");
            setStatus("ALL");
            setExpiring(true);
          }}
        />
        <KpiCard
          label="Monthly base commitment"
          value={kes(metrics.monthlyBase)}
          sub={`${metrics.activeStructures} active salary grade${metrics.activeStructures === 1 ? "" : "s"}`}
          icon={<Wallet className="h-4 w-4" />}
          tone="info"
          onClick={() => setTab("structures")}
        />
      </div>

      {/* Tabs */}
      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto sm:w-fit">
          <TabsTrigger value="contracts" className="gap-1.5">
            <FileText className="h-4 w-4" />
            Contracts
            <Badge variant="secondary" className="ml-1 font-mono text-xs tabular-nums">
              {allContracts.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="structures" className="gap-1.5">
            <Layers className="h-4 w-4" />
            Salary structures
            <Badge variant="secondary" className="ml-1 font-mono text-xs tabular-nums">
              {structures.length}
            </Badge>
          </TabsTrigger>
          {canPayroll && (
            <TabsTrigger value="payroll" className="gap-1.5">
              <Calculator className="h-4 w-4" />
              Draft payroll
            </TabsTrigger>
          )}
        </TabsList>

        {/* TAB 1: CONTRACTS */}
        <TabsContent value="contracts" className="space-y-4">
          <Card className="border-border/80 bg-card shadow-xs">
            <CardContent className="flex flex-wrap items-center gap-2.5 p-3">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  className="pl-9"
                  placeholder="Search by employee name, code, or contract number…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="w-[165px]">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All statuses</SelectItem>
                  {["DRAFT", "ACTIVE", "EXPIRED", "TERMINATED", "SUPERSEDED"].map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                size="sm"
                variant={expiring ? "default" : "outline"}
                onClick={() => setExpiring((v) => !v)}
                className="h-9"
              >
                <CalendarClock className="mr-1.5 h-4 w-4" />
                Expiring ≤ 60d
              </Button>
              {hasFilters && (
                <Button size="sm" variant="ghost" onClick={clearFilters} className="h-9 text-muted-foreground">
                  <X className="mr-1 h-3.5 w-3.5" />
                  Clear
                </Button>
              )}
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-border/80 bg-card shadow-xs">
            <CardContent className={flushTableClass}>
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead>Employee</TableHead>
                    <TableHead>Role &amp; Contract</TableHead>
                    <TableHead>Term</TableHead>
                    <TableHead className="text-right">Base salary</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-8" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading &&
                    Array.from({ length: 4 }).map((_, idx) => (
                      <TableRow key={`sk-${idx}`}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Skeleton className="h-9 w-9 rounded-full" />
                            <div className="space-y-1.5">
                              <Skeleton className="h-4 w-32" />
                              <Skeleton className="h-3 w-24" />
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Skeleton className="h-4 w-36" />
                        </TableCell>
                        <TableCell>
                          <Skeleton className="h-4 w-28" />
                        </TableCell>
                        <TableCell className="text-right">
                          <Skeleton className="ml-auto h-4 w-20" />
                        </TableCell>
                        <TableCell>
                          <Skeleton className="h-5 w-16 rounded-full" />
                        </TableCell>
                        <TableCell />
                      </TableRow>
                    ))}
                  {!loading && rows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6} className="py-12 text-center">
                        <FileText className="mx-auto mb-2 h-8 w-8 text-muted-foreground/50" />
                        <p className="font-medium text-foreground">No contracts match your filters</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {hasFilters
                            ? "Try clearing filters to see all contracts."
                            : "Create your first draft employment contract to get started."}
                        </p>
                        {hasFilters ? (
                          <Button size="sm" variant="outline" className="mt-3" onClick={clearFilters}>
                            Clear filters
                          </Button>
                        ) : canManage ? (
                          <Button size="sm" className="mt-3" onClick={() => setNewContract(true)}>
                            <Plus className="mr-1 h-4 w-4" />
                            New contract
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  )}
                  {!loading &&
                    rows.map((c) => {
                      const remaining = c.status === "ACTIVE" ? daysUntil(c.endDate, nowMs) : null;
                      const isSoon = remaining !== null && remaining >= 0 && remaining <= 60;
                      const isPast = remaining !== null && remaining < 0;
                      return (
                        <TableRow
                          key={c.id}
                          className="group cursor-pointer"
                          onClick={() => setOpenId(c.id)}
                        >
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <Avatar className="h-9 w-9 shrink-0">
                                <AvatarFallback className="text-xs font-semibold">
                                  {initials(c.employee?.name)}
                                </AvatarFallback>
                              </Avatar>
                              <div className="min-w-0">
                                <div className="truncate font-medium text-foreground">
                                  {c.employee?.name ?? "—"}
                                </div>
                                <div className="truncate text-xs text-muted-foreground">
                                  {[c.employee?.employeeCode, c.employee?.branch?.name]
                                    .filter(Boolean)
                                    .join(" · ") || c.employee?.email || "—"}
                                </div>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="font-medium text-foreground">{c.jobTitle}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                              <span className="font-mono">{c.contractNumber}</span>
                              <span>·</span>
                              <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium">
                                {c.type.replaceAll("_", " ")}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="text-sm">
                            <div>
                              {day(c.startDate)} – {c.endDate ? day(c.endDate) : "Open-ended"}
                            </div>
                            {(isSoon || isPast) && (
                              <span
                                className={cn(
                                  "mt-0.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium",
                                  isPast
                                    ? "bg-destructive-muted text-destructive-strong"
                                    : "bg-warning-muted text-warning-strong",
                                )}
                              >
                                <Clock className="h-3 w-3" />
                                {isPast ? `Ended ${Math.abs(remaining)}d ago` : `${remaining}d left`}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="font-semibold tabular-nums text-foreground">
                              {kes(c.baseSalary)}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {c.structure ? c.structure.code : "Base only"}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className={CONTRACT_STATUS_COLORS[c.status]}>
                              {c.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <ChevronRight className="h-4 w-4 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                          </TableCell>
                        </TableRow>
                      );
                    })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: SALARY STRUCTURES */}
        <TabsContent value="structures" className="space-y-4">
          {structures.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="py-12 text-center">
                <Layers className="mx-auto mb-2 h-8 w-8 text-muted-foreground/50" />
                <p className="font-medium">No salary structures yet</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Define reusable pay grades with standard allowances and deductions.
                </p>
                {canStructures && (
                  <Button size="sm" className="mt-4" onClick={() => setEditStruct("new")}>
                    <Plus className="mr-1 h-4 w-4" />
                    New structure
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {structures.map((s) => {
                const allowances = s.components.filter((c) => c.kind === "ALLOWANCE");
                const deductions = s.components.filter((c) => c.kind === "DEDUCTION");
                const hasBand = s.minSalary != null && s.maxSalary != null && s.maxSalary > s.minSalary;
                const midpoint = hasBand ? ((s.minSalary ?? 0) + (s.maxSalary ?? 0)) / 2 : null;

                return (
                  <Card
                    key={s.id}
                    className={cn(
                      "group border-border/80 bg-card shadow-xs transition-all",
                      canStructures && "cursor-pointer hover:border-primary/40 hover:shadow-sm",
                      !s.isActive && "opacity-75",
                    )}
                    onClick={() => canStructures && setEditStruct(s)}
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <CardTitle className="truncate text-base font-semibold">{s.name}</CardTitle>
                          <div className="mt-1 flex items-center gap-2">
                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
                              {s.code}
                            </span>
                            <Badge
                              variant="outline"
                              className={
                                s.isActive
                                  ? "border-success-border bg-success-muted text-success-strong"
                                  : "border-border bg-muted text-muted-foreground"
                              }
                            >
                              {s.isActive ? "Active" : "Inactive"}
                            </Badge>
                          </div>
                        </div>
                        {canStructures && (
                          <span className="rounded-md p-1.5 text-muted-foreground transition-colors group-hover:bg-muted group-hover:text-foreground">
                            <Pencil className="h-3.5 w-3.5" />
                          </span>
                        )}
                      </div>
                      {s.description && (
                        <CardDescription className="line-clamp-2 pt-1 text-xs">
                          {s.description}
                        </CardDescription>
                      )}
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {/* Grade Band Visual */}
                      <div className="rounded-lg border border-border/70 bg-muted/35 p-3">
                        <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                          <span>Grade band</span>
                          {midpoint != null && (
                            <span className="font-mono">Mid {kes(midpoint)}</span>
                          )}
                        </div>
                        {hasBand ? (
                          <>
                            <div className="relative mt-2 h-2 rounded-full bg-border/80">
                              <div className="absolute inset-0 rounded-full bg-primary/70" />
                              <span
                                aria-hidden
                                className="absolute -top-0.5 left-1/2 h-3 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
                              />
                            </div>
                            <div className="mt-1.5 flex justify-between text-xs font-medium tabular-nums">
                              <span>{kes(s.minSalary ?? 0)}</span>
                              <span>{kes(s.maxSalary ?? 0)}</span>
                            </div>
                          </>
                        ) : (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {s.minSalary != null
                              ? `From ${kes(s.minSalary)}`
                              : s.maxSalary != null
                                ? `Up to ${kes(s.maxSalary)}`
                                : "Open range (no min/max set)"}
                          </p>
                        )}
                      </div>

                      {/* Grouped Components */}
                      <div className="space-y-2.5 text-sm">
                        {allowances.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[11px] font-semibold uppercase tracking-wide text-success-strong">
                              Allowances ({allowances.length})
                            </div>
                            {allowances.map((c, i) => (
                              <div
                                key={`a-${i}`}
                                className="flex items-center justify-between rounded-md bg-success-muted/60 px-2.5 py-1.5 text-xs"
                              >
                                <span className="truncate font-medium text-foreground">{c.name}</span>
                                <span className="ml-2 shrink-0 font-semibold tabular-nums text-success-strong">
                                  + {c.calc === "PERCENT_OF_BASE" ? `${c.value}%` : kes(c.value)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                        {deductions.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[11px] font-semibold uppercase tracking-wide text-destructive-strong">
                              Deductions ({deductions.length})
                            </div>
                            {deductions.map((c, i) => (
                              <div
                                key={`d-${i}`}
                                className="flex items-center justify-between rounded-md bg-destructive-muted/60 px-2.5 py-1.5 text-xs"
                              >
                                <span className="truncate font-medium text-foreground">{c.name}</span>
                                <span className="ml-2 shrink-0 font-semibold tabular-nums text-destructive-strong">
                                  − {c.calc === "PERCENT_OF_BASE" ? `${c.value}%` : kes(c.value)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                        {s.components.length === 0 && (
                          <p className="text-xs text-muted-foreground">No pay components configured.</p>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* TAB 3: DRAFT PAYROLL */}
        {canPayroll && (
          <TabsContent value="payroll">
            <div className="grid gap-4 lg:grid-cols-12">
              <Card className="border-border/80 bg-card shadow-xs lg:col-span-6">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <Calculator className="h-4 w-4 text-primary" />
                    Draft Monthly Payroll
                  </CardTitle>
                  <CardDescription>
                    Generate draft payroll records for all active contracts covering the selected period.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label>Payroll month</Label>
                      <Select
                        value={period.month}
                        onValueChange={(v) => setPeriod((p) => ({ ...p, month: v }))}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {MONTHS.map((m, idx) => (
                            <SelectItem key={m} value={String(idx + 1)}>
                              {m}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Year</Label>
                      <Input
                        type="number"
                        min={2020}
                        max={2100}
                        value={period.year}
                        onChange={(e) => setPeriod((p) => ({ ...p, year: e.target.value }))}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-border/70 bg-muted/40 px-3 py-2.5 text-sm">
                    <span className="text-muted-foreground">Active contracts in scope</span>
                    <span className="font-semibold tabular-nums">{metrics.activeCount} employees</span>
                  </div>

                  <Button onClick={generate} disabled={busy} className="w-full sm:w-auto">
                    {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Draft {selectedMonthName} {period.year} payroll
                  </Button>
                </CardContent>
              </Card>

              <Card className="border-border/80 bg-card shadow-xs lg:col-span-6">
                <CardHeader>
                  <CardTitle className="text-base">How payroll drafting works</CardTitle>
                  <CardDescription>Safe, idempotent generation before final approval.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {[
                    {
                      step: "1",
                      title: "Pulls eligible active contracts",
                      desc: "Every active contract covering the selected month is evaluated. Existing records are automatically skipped.",
                    },
                    {
                      step: "2",
                      title: "Applies salary structures",
                      desc: "Fixed and percentage-based allowances and deductions are calculated directly from each contract's linked grade.",
                    },
                    {
                      step: "3",
                      title: "Routes to Approvals",
                      desc: "Drafts are never posted automatically—review totals in Payroll, then submit the run through Approvals.",
                    },
                  ].map((item) => (
                    <div key={item.step} className="flex gap-3">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                        {item.step}
                      </div>
                      <div className="space-y-0.5">
                        <p className="text-sm font-medium text-foreground">{item.title}</p>
                        <p className="text-xs text-muted-foreground">{item.desc}</p>
                      </div>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-2 border-t pt-3">
                    <Button variant="outline" size="sm" asChild>
                      <Link href="/dashboard/payroll">
                        Open Payroll <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                      </Link>
                    </Button>
                    <Button variant="ghost" size="sm" asChild>
                      <Link href="/dashboard/approvals">
                        View Approvals <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        )}
      </Tabs>

      <ContractDialog
        key={openId ?? "closed"}
        id={openId}
        canManage={canManage}
        canActivate={canActivate}
        onClose={() => setOpenId(null)}
        onChanged={load}
      />
      <NewContractDialog
        open={newContract}
        structures={structures}
        onClose={() => setNewContract(false)}
        onSaved={load}
      />
      <StructureDialog
        key={editStruct === "new" ? "new" : (editStruct?.id ?? "closed")}
        value={editStruct}
        onClose={() => setEditStruct(null)}
        onSaved={load}
      />
    </PageShell>
  );
}

function ContractDialog({
  id,
  canManage,
  canActivate,
  onClose,
  onChanged,
}: {
  id: string | null;
  canManage: boolean;
  canActivate: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [c, setC] = useState<Contract | null>(null);
  const [reason, setReason] = useState("");
  const [confirmTerm, setConfirmTerm] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    peopleService
      .contract(id)
      .then((res) => {
        if (!cancelled) setC(res);
      })
      .catch((e) => {
        if (cancelled) return;
        toast.error(err(e));
        onClose();
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const run = async (fn: () => Promise<unknown>, ok: string, close = false) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      onChanged();
      if (close) onClose();
      else if (id) setC(await peopleService.contract(id));
      setConfirmTerm(false);
      setReason("");
    } catch (e) {
      toast.error(err(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        {!c ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <Loader2 className="h-6 w-6 animate-spin" />
            <p className="mt-2 text-xs">Loading contract details…</p>
          </div>
        ) : (
          <>
            <DialogHeader className="space-y-3">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">
                  {initials(c.employee?.name)}
                </div>
                <div className="min-w-0 flex-1">
                  <DialogTitle className="flex flex-wrap items-center gap-2 text-lg">
                    <span>{c.employee?.name}</span>
                    <Badge variant="outline" className={CONTRACT_STATUS_COLORS[c.status]}>
                      {c.status}
                    </Badge>
                  </DialogTitle>
                  <DialogDescription className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-mono">{c.contractNumber}</span>
                    <span>·</span>
                    <span>{c.jobTitle}</span>
                    <span>·</span>
                    <span>{c.type.replaceAll("_", " ")}</span>
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            {/* Dual-control notice */}
            {c.status === "DRAFT" && (
              <div className="flex items-start gap-2.5 rounded-lg border border-info-border bg-info-muted px-3 py-2.5 text-xs text-info-strong">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  Dual-control enabled: someone other than the person who drafted this contract must activate it. Activation supersedes any current active contract.
                </p>
              </div>
            )}

            {/* Terms Grid */}
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-border/70 bg-muted/30 p-3.5 text-sm">
              <TermCell label="Starts" value={day(c.startDate)} />
              <TermCell label="Ends" value={c.endDate ? day(c.endDate) : "Open-ended"} />
              <TermCell label="Notice period" value={`${c.noticeDays} days`} />
              <TermCell label="Weekly hours" value={`${c.hoursPerWeek} hrs / week`} />
              {c.probationEndDate && (
                <TermCell label="Probation ends" value={day(c.probationEndDate)} />
              )}
              <TermCell
                label="Salary grade"
                value={c.structure ? `${c.structure.name} (${c.structure.code})` : "None (base only)"}
              />
            </div>

            {/* Compensation Breakdown */}
            {c.pay && (
              <div className="overflow-hidden rounded-lg border border-border/80">
                <div className="border-b bg-muted/40 px-3.5 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Monthly compensation breakdown
                </div>
                <div className="space-y-1.5 p-3.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Base salary</span>
                    <span className="font-medium tabular-nums">{kes(c.pay.baseSalary)}</span>
                  </div>
                  {c.pay.lines.map((l) => (
                    <div key={l.name} className="flex justify-between">
                      <span
                        className={
                          l.kind === "DEDUCTION" ? "text-destructive-strong" : "text-success-strong"
                        }
                      >
                        {l.kind === "DEDUCTION" ? "− " : "+ "}
                        {l.name}
                      </span>
                      <span
                        className={cn(
                          "tabular-nums",
                          l.kind === "DEDUCTION" ? "text-destructive-strong" : "text-success-strong",
                        )}
                      >
                        {kes(l.amount)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between border-t bg-muted/50 px-3.5 py-2.5 text-sm font-bold">
                  <span>Estimated net monthly pay</span>
                  <span className="tabular-nums text-foreground">{kes(c.pay.net)}</span>
                </div>
              </div>
            )}

            {c.notes && (
              <div className="rounded-lg border border-border/70 bg-card p-3 text-xs text-muted-foreground">
                <span className="mb-1 block font-semibold uppercase tracking-wide text-foreground/70">
                  Notes
                </span>
                {c.notes}
              </div>
            )}

            {c.terminationReason && (
              <div className="flex items-start gap-2 rounded-lg border border-destructive-border bg-destructive-muted p-3 text-xs text-destructive-strong">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <span className="font-semibold">Terminated {day(c.terminatedAt)}</span>
                  <p className="mt-0.5">{c.terminationReason}</p>
                </div>
              </div>
            )}

            {/* Termination Confirmation Panel */}
            {c.status === "ACTIVE" && canActivate && confirmTerm && (
              <div className="space-y-2 rounded-lg border border-destructive-border bg-destructive-muted/40 p-3">
                <Label className="text-xs font-semibold text-destructive-strong">
                  Reason for termination
                </Label>
                <Input
                  placeholder="Enter termination reason…"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setConfirmTerm(false)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={busy || !reason.trim()}
                    onClick={() =>
                      run(() => peopleService.terminate(c.id, { reason }), "Contract terminated")
                    }
                  >
                    Confirm termination
                  </Button>
                </div>
              </div>
            )}

            <DialogFooter className="flex-wrap gap-2">
              {c.status === "DRAFT" && canManage && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    run(() => peopleService.discardContract(c.id), "Draft discarded", true)
                  }
                >
                  <Trash2 className="mr-1.5 h-4 w-4" />
                  Discard draft
                </Button>
              )}
              {c.status === "DRAFT" && canActivate && (
                <Button
                  disabled={busy}
                  onClick={() => run(() => peopleService.activate(c.id), "Contract activated")}
                >
                  <CheckCircle2 className="mr-1.5 h-4 w-4" />
                  Activate contract
                </Button>
              )}
              {c.status === "ACTIVE" && canActivate && !confirmTerm && (
                <Button variant="destructive" onClick={() => setConfirmTerm(true)}>
                  Terminate contract
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TermCell({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className="mt-0.5 font-medium text-foreground">{value}</div>
    </div>
  );
}

function NewContractDialog({
  open,
  structures,
  onClose,
  onSaved,
}: {
  open: boolean;
  structures: SalaryStructure[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const blank = {
    userEmail: "",
    type: "PERMANENT",
    jobTitle: "",
    startDate: "",
    endDate: "",
    probationEndDate: "",
    baseSalary: "",
    noticeDays: "30",
    hoursPerWeek: "40",
    salaryStructureId: "",
    notes: "",
  };
  const [d, setD] = useState(blank);
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setD((x) => ({ ...x, [k]: v }));

  const selectedStruct = useMemo(
    () => structures.find((s) => s.id === d.salaryStructureId) ?? null,
    [structures, d.salaryStructureId],
  );

  const preview = useMemo(() => {
    const base = Number(d.baseSalary);
    if (!base || base <= 0) return null;
    return computeSamplePay(base, selectedStruct?.components ?? []);
  }, [d.baseSalary, selectedStruct]);

  const save = async () => {
    setBusy(true);
    try {
      await peopleService.createContract({
        ...d,
        baseSalary: Number(d.baseSalary),
        noticeDays: Number(d.noticeDays),
        hoursPerWeek: Number(d.hoursPerWeek),
        endDate: d.endDate || undefined,
        probationEndDate: d.probationEndDate || undefined,
        salaryStructureId: d.salaryStructureId || undefined,
      });
      toast.success("Draft contract created");
      setD(blank);
      onClose();
      onSaved();
    } catch (e) {
      toast.error(err(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New employment contract</DialogTitle>
          <DialogDescription>Saved as a draft. A second person must activate it.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label>Employee email *</Label>
            <Input
              type="email"
              placeholder="employee@company.com"
              value={d.userEmail}
              onChange={(e) => set("userEmail", e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Contract type</Label>
            <Select value={d.type} onValueChange={(v) => set("type", v)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CONTRACT_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t.replaceAll("_", " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Job title *</Label>
            <Input value={d.jobTitle} onChange={(e) => set("jobTitle", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Start date *</Label>
            <Input type="date" value={d.startDate} onChange={(e) => set("startDate", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>End date {d.type === "PERMANENT" ? "(optional)" : ""}</Label>
            <Input type="date" value={d.endDate} onChange={(e) => set("endDate", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Probation ends</Label>
            <Input
              type="date"
              value={d.probationEndDate}
              onChange={(e) => set("probationEndDate", e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Base salary (monthly, KSh) *</Label>
            <Input
              type="number"
              min="0"
              value={d.baseSalary}
              onChange={(e) => set("baseSalary", e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Notice (days)</Label>
            <Input type="number" value={d.noticeDays} onChange={(e) => set("noticeDays", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Hours per week</Label>
            <Input type="number" value={d.hoursPerWeek} onChange={(e) => set("hoursPerWeek", e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Salary structure</Label>
            <Select
              value={d.salaryStructureId || "NONE"}
              onValueChange={(v) => set("salaryStructureId", v === "NONE" ? "" : v)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NONE">None (basic salary only)</SelectItem>
                {structures
                  .filter((s) => s.isActive)
                  .map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          {/* Live Pay Preview */}
          {preview && (
            <div className="rounded-lg border border-border/80 bg-muted/40 p-3 text-xs sm:col-span-2">
              <div className="mb-1.5 font-semibold uppercase tracking-wide text-muted-foreground">
                Estimated monthly pay preview
              </div>
              <div className="grid grid-cols-3 gap-2 tabular-nums">
                <div>
                  <span className="text-muted-foreground">Allowances</span>
                  <div className="font-semibold text-success-strong">+ {kes(preview.allowances)}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Deductions</span>
                  <div className="font-semibold text-destructive-strong">− {kes(preview.deductions)}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Estimated Net</span>
                  <div className="font-bold text-foreground">{kes(preview.net)}</div>
                </div>
              </div>
            </div>
          )}

          <div className="sm:col-span-2">
            <Label>Notes</Label>
            <Textarea rows={2} value={d.notes} onChange={(e) => set("notes", e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={save}
            disabled={busy || !d.userEmail || !d.jobTitle || !d.startDate || !d.baseSalary}
          >
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save draft
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StructureDialog({
  value,
  onClose,
  onSaved,
}: {
  value: SalaryStructure | "new" | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = value === "new";
  const existing = value && value !== "new" ? value : null;
  const [d, setD] = useState(() =>
    existing
      ? {
          code: existing.code,
          name: existing.name,
          description: existing.description ?? "",
          minSalary: existing.minSalary != null ? String(existing.minSalary) : "",
          maxSalary: existing.maxSalary != null ? String(existing.maxSalary) : "",
          isActive: existing.isActive,
        }
      : { code: "", name: "", description: "", minSalary: "", maxSalary: "", isActive: true },
  );
  const [comps, setComps] = useState<SalaryComponent[]>(() =>
    existing
      ? existing.components.map((c) => ({ name: c.name, kind: c.kind, calc: c.calc, value: c.value }))
      : [],
  );
  const [sampleBase, setSampleBase] = useState(() =>
    existing ? String(existing.minSalary ?? 50000) : "50000",
  );
  const [busy, setBusy] = useState(false);

  const upd = (i: number, patch: Partial<SalaryComponent>) =>
    setComps((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  const sample = useMemo(
    () => computeSamplePay(Number(sampleBase) || 0, comps),
    [sampleBase, comps],
  );

  const save = async () => {
    setBusy(true);
    try {
      const body = {
        code: d.code,
        name: d.name,
        description: d.description,
        minSalary: d.minSalary ? Number(d.minSalary) : null,
        maxSalary: d.maxSalary ? Number(d.maxSalary) : null,
        isActive: d.isActive,
        components: comps.map((c) => ({ ...c, value: Number(c.value) })),
      };
      if (isNew) await peopleService.createStructure(body);
      else await peopleService.saveStructure((value as SalaryStructure).id, body);
      toast.success("Salary structure saved");
      onClose();
      onSaved();
    } catch (e) {
      toast.error(err(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isNew ? "New salary structure" : "Edit salary structure"}</DialogTitle>
          <DialogDescription>
            Allowances add to the basic salary; deductions come off it. Percentages are calculated against basic pay.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Code *</Label>
            <Input
              disabled={!isNew}
              placeholder="e.g. GRD-A"
              value={d.code}
              onChange={(e) => setD((x) => ({ ...x, code: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Name *</Label>
            <Input
              placeholder="e.g. Junior Staff Grade"
              value={d.name}
              onChange={(e) => setD((x) => ({ ...x, name: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Grade minimum (KSh)</Label>
            <Input
              type="number"
              value={d.minSalary}
              onChange={(e) => setD((x) => ({ ...x, minSalary: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Grade maximum (KSh)</Label>
            <Input
              type="number"
              value={d.maxSalary}
              onChange={(e) => setD((x) => ({ ...x, maxSalary: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Description</Label>
            <Input
              placeholder="Optional note on who belongs in this grade"
              value={d.description}
              onChange={(e) => setD((x) => ({ ...x, description: e.target.value }))}
            />
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <Label className="text-sm font-semibold">Pay components</Label>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setComps((c) => [...c, { name: "", kind: "ALLOWANCE", calc: "FIXED", value: 0 }])
              }
            >
              <Plus className="mr-1 h-4 w-4" /> Add component
            </Button>
          </div>
          {comps.length === 0 && (
            <div className="rounded-lg border border-dashed py-6 text-center text-xs text-muted-foreground">
              No allowances or deductions yet. Click &ldquo;Add component&rdquo; to build this grade.
            </div>
          )}
          {comps.map((c, i) => (
            <div
              key={i}
              className="grid grid-cols-1 gap-2 rounded-lg border border-border/70 bg-muted/25 p-2.5 md:grid-cols-12 md:items-center"
            >
              <Input
                className="md:col-span-4"
                placeholder="Name (e.g. House allowance)"
                value={c.name}
                onChange={(e) => upd(i, { name: e.target.value })}
              />
              <Select
                value={c.kind}
                onValueChange={(v) => upd(i, { kind: v as SalaryComponent["kind"] })}
              >
                <SelectTrigger className="md:col-span-3">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALLOWANCE">Allowance (+)</SelectItem>
                  <SelectItem value="DEDUCTION">Deduction (−)</SelectItem>
                </SelectContent>
              </Select>
              <Select
                value={c.calc}
                onValueChange={(v) => upd(i, { calc: v as SalaryComponent["calc"] })}
              >
                <SelectTrigger className="md:col-span-2">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="FIXED">Fixed</SelectItem>
                  <SelectItem value="PERCENT_OF_BASE">% base</SelectItem>
                </SelectContent>
              </Select>
              <Input
                type="number"
                className="md:col-span-2"
                value={c.value}
                onChange={(e) => upd(i, { value: Number(e.target.value) })}
              />
              <div className="flex justify-end md:col-span-1">
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => setComps((cs) => cs.filter((_, j) => j !== i))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>

        {/* Sample Pay Calculator */}
        <div className="rounded-lg border border-border/80 bg-muted/40 p-3.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Live sample pay preview
            </span>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Test base:</span>
              <Input
                type="number"
                className="h-8 w-28 text-xs tabular-nums"
                value={sampleBase}
                onChange={(e) => setSampleBase(e.target.value)}
              />
            </div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-xs tabular-nums">
            <div>
              <span className="text-muted-foreground">Allowances</span>
              <div className="font-semibold text-success-strong">+ {kes(sample.allowances)}</div>
            </div>
            <div>
              <span className="text-muted-foreground">Deductions</span>
              <div className="font-semibold text-destructive-strong">− {kes(sample.deductions)}</div>
            </div>
            <div>
              <span className="text-muted-foreground">Estimated Net</span>
              <div className="font-bold text-foreground">{kes(sample.net)}</div>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy || !d.name || (isNew && !d.code)}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save structure
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
