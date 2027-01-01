"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  GitBranch,
  History,
  Inbox,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Undo2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancelButton,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MetricCard, MetricGrid, PageShell } from "@/components/ui/page-shell";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useHasPermission } from "@/hooks/use-permissions";
import {
  WF_STATUS_COLORS,
  workflowService,
  type WfDefinition,
  type WfDelegation,
  type WfInboxItem,
  type WfInstance,
  type WfStageDef,
} from "@/lib/workflow.service";

const money = (n?: number | null) =>
  n == null ? "—" : `KSh ${n.toLocaleString("en-KE", { maximumFractionDigits: 2 })}`;

const when = (d?: string | null) =>
  d
    ? new Date(d).toLocaleString("en-KE", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

const who = (p?: { name?: string | null; email: string } | null) => p?.name || p?.email || "—";
const err = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

function getInitials(label: string) {
  if (!label || label === "—") return "?";
  const parts = label.trim().split(/[\s@]+/);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function formatEntityType(entityType: string) {
  return entityType
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function StatusBadge({ status }: { status: string }) {
  return (
    <Badge
      variant="outline"
      className={WF_STATUS_COLORS[status] ?? "bg-muted text-muted-foreground border-border"}
    >
      {status}
    </Badge>
  );
}

export default function ApprovalsPage() {
  const { hasPermission } = useHasPermission();
  const canDesign = hasPermission("workflow.design.manage");
  const canViewAll = hasPermission("workflow.view_all") || canDesign;

  const [inbox, setInbox] = useState<WfInboxItem[]>([]);
  const [mine, setMine] = useState<WfInstance[]>([]);
  const [all, setAll] = useState<WfInstance[]>([]);
  const [delegations, setDelegations] = useState<WfDelegation[]>([]);
  const [defs, setDefs] = useState<WfDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("inbox");
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Shared filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [overdueOnly, setOverdueOnly] = useState(false);

  const fetchWorkflowData = useCallback(async () => {
    const [i, m, d, a, df] = await Promise.all([
      workflowService.inbox(),
      workflowService.mine(),
      workflowService.delegations(),
      canViewAll ? workflowService.all() : Promise.resolve(null),
      canDesign ? workflowService.definitions() : Promise.resolve(null),
    ]);
    return {
      i,
      m,
      d,
      allRows: a?.data ?? [],
      defRows: df ?? [],
    };
  }, [canViewAll, canDesign]);

  const refresh = useCallback(
    async (showSpinner = true) => {
      if (showSpinner) setRefreshing(true);
      try {
        const res = await fetchWorkflowData();
        setNowMs(Date.now());
        setInbox(res.i);
        setMine(res.m);
        setDelegations(res.d);
        if (canViewAll) setAll(res.allRows);
        if (canDesign) setDefs(res.defRows);
      } catch (e) {
        toast.error(err(e));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [fetchWorkflowData, canViewAll, canDesign],
  );

  useEffect(() => {
    let cancelled = false;
    void fetchWorkflowData()
      .then((res) => {
        if (cancelled) return;
        setNowMs(Date.now());
        setInbox(res.i);
        setMine(res.m);
        setDelegations(res.d);
        if (canViewAll) setAll(res.allRows);
        if (canDesign) setDefs(res.defRows);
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
  }, [fetchWorkflowData, canViewAll, canDesign]);

  const entityTypes = useMemo(() => {
    const set = new Set<string>();
    inbox.forEach((it) => set.add(it.instance.entityType));
    mine.forEach((r) => set.add(r.entityType));
    all.forEach((r) => set.add(r.entityType));
    return Array.from(set).sort();
  }, [inbox, mine, all]);

  const filteredInbox = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inbox.filter((it) => {
      if (overdueOnly && !it.step.escalatedAt) return false;
      if (typeFilter !== "ALL" && it.instance.entityType !== typeFilter) return false;
      if (!q) return true;
      return (
        it.instance.title.toLowerCase().includes(q) ||
        it.instance.instanceNumber.toLowerCase().includes(q) ||
        who(it.instance.requestedBy).toLowerCase().includes(q) ||
        it.step.name.toLowerCase().includes(q)
      );
    });
  }, [inbox, overdueOnly, typeFilter, search]);

  const filterInstances = useCallback(
    (rows: WfInstance[]) => {
      const q = search.trim().toLowerCase();
      return rows.filter((r) => {
        if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
        if (typeFilter !== "ALL" && r.entityType !== typeFilter) return false;
        if (!q) return true;
        return (
          r.title.toLowerCase().includes(q) ||
          r.instanceNumber.toLowerCase().includes(q) ||
          who(r.requestedBy).toLowerCase().includes(q)
        );
      });
    },
    [search, statusFilter, typeFilter],
  );

  const filteredMine = useMemo(() => filterInstances(mine), [filterInstances, mine]);
  const filteredAll = useMemo(() => filterInstances(all), [filterInstances, all]);

  const metrics = useMemo(() => {
    const overdueCount = inbox.filter((it) => Boolean(it.step.escalatedAt)).length;
    const myPending = mine.filter((r) => r.status === "PENDING").length;
    return {
      awaitingYou: inbox.length,
      overdueCount,
      myPending,
      myTotal: mine.length,
      delegations: delegations.length,
    };
  }, [inbox, mine, delegations]);

  const showFilterBar = activeTab === "inbox" || activeTab === "mine" || activeTab === "all";

  return (
    <PageShell
      icon={ClipboardCheck}
      breadcrumb="Workflow & Governance / Approvals"
      title="Approvals"
      description="Action pending workflow approvals, monitor SLA escalations, and manage acting delegations."
      actions={
        <Button variant="outline" size="sm" onClick={() => void refresh(true)} disabled={loading || refreshing}>
          <RefreshCw className={`mr-1.5 h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      }
    >
      {/* Triage KPI Strip */}
      <MetricGrid>
        <MetricCard
          title="Awaiting your action"
          value={String(metrics.awaitingYou)}
          detail={metrics.awaitingYou === 0 ? "Your inbox is clear" : "Click to view your inbox"}
          tone={metrics.awaitingYou > 0 ? "info" : "good"}
          onClick={() => {
            setActiveTab("inbox");
            setOverdueOnly(false);
          }}
          icon={Inbox}
        />
        <MetricCard
          title="Overdue / escalated"
          value={String(metrics.overdueCount)}
          detail={metrics.overdueCount > 0 ? "Past SLA — click to filter" : "No escalated items"}
          tone={metrics.overdueCount > 0 ? "bad" : "good"}
          onClick={() => {
            setActiveTab("inbox");
            setOverdueOnly(true);
          }}
          icon={AlertTriangle}
        />
        <MetricCard
          title="My pending requests"
          value={String(metrics.myPending)}
          detail={`of ${metrics.myTotal} total raised`}
          tone={metrics.myPending > 0 ? "warn" : "default"}
          onClick={() => {
            setActiveTab("mine");
            setStatusFilter("PENDING");
          }}
          icon={Send}
        />
        <MetricCard
          title="Active delegations"
          value={String(metrics.delegations)}
          detail="Authorized acting coverage"
          tone={metrics.delegations > 0 ? "info" : "default"}
          onClick={() => setActiveTab("delegations")}
          icon={UserCheck}
        />
      </MetricGrid>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="h-auto w-full justify-start overflow-x-auto sm:w-fit">
          <TabsTrigger value="inbox" className="gap-1.5">
            <Inbox className="h-3.5 w-3.5" />
            My approvals
            {inbox.length > 0 && (
              <Badge
                variant="outline"
                className="ml-1 bg-primary/10 text-primary border-primary/25 px-1.5 py-0 text-xs tabular-nums"
              >
                {inbox.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="mine" className="gap-1.5">
            <Send className="h-3.5 w-3.5" />
            My requests
          </TabsTrigger>
          <TabsTrigger value="delegations" className="gap-1.5">
            <Users className="h-3.5 w-3.5" />
            Delegation
          </TabsTrigger>
          {canViewAll && (
            <TabsTrigger value="all" className="gap-1.5">
              <GitBranch className="h-3.5 w-3.5" />
              All requests
            </TabsTrigger>
          )}
          {canDesign && (
            <TabsTrigger value="design" className="gap-1.5">
              <Sliders className="h-3.5 w-3.5" />
              Designer
            </TabsTrigger>
          )}
        </TabsList>

        {showFilterBar && (
          <Card className="border-border bg-card shadow-sm">
            <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative flex-1 lg:max-w-sm">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search title, #number, or requester…"
                  className="pl-9"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Select value={typeFilter} onValueChange={setTypeFilter}>
                  <SelectTrigger className="w-48">
                    <SelectValue placeholder="All request types" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All request types</SelectItem>
                    {entityTypes.map((et) => (
                      <SelectItem key={et} value={et}>
                        {formatEntityType(et)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {(activeTab === "mine" || activeTab === "all") && (
                  <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="w-40">
                      <SelectValue placeholder="All statuses" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All statuses</SelectItem>
                      <SelectItem value="PENDING">Pending</SelectItem>
                      <SelectItem value="APPROVED">Approved</SelectItem>
                      <SelectItem value="REJECTED">Rejected</SelectItem>
                      <SelectItem value="CANCELLED">Cancelled</SelectItem>
                    </SelectContent>
                  </Select>
                )}

                {activeTab === "inbox" && (
                  <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border bg-muted/30 px-3 py-1.5 text-sm">
                    <Switch checked={overdueOnly} onCheckedChange={setOverdueOnly} />
                    <span>Overdue only</span>
                  </label>
                )}

                {(search || statusFilter !== "ALL" || typeFilter !== "ALL" || overdueOnly) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSearch("");
                      setStatusFilter("ALL");
                      setTypeFilter("ALL");
                      setOverdueOnly(false);
                    }}
                  >
                    Clear
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {/* ── MY APPROVALS INBOX ─────────────────────────────────────── */}
        <TabsContent value="inbox">
          <Card className="overflow-hidden border-border bg-card shadow-sm">
            <CardHeader className="border-b border-border pb-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">Approval inbox</CardTitle>
                  <CardDescription>Click any request to inspect its stages and decide.</CardDescription>
                </div>
                <Badge variant="outline" className="bg-muted text-muted-foreground border-border tabular-nums">
                  {filteredInbox.length} item{filteredInbox.length === 1 ? "" : "s"}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-0 [&_[data-slot=table-container]]:rounded-none [&_[data-slot=table-container]]:border-0 [&_[data-slot=table-container]]:shadow-none">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead>Request</TableHead>
                    <TableHead>Current stage</TableHead>
                    <TableHead>Raised by</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Due</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableSkeletonRows cols={6} />
                  ) : filteredInbox.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="py-14 text-center">
                        <div className="mx-auto flex max-w-sm flex-col items-center gap-2 text-muted-foreground">
                          <CheckCircle2 className="h-8 w-8 text-success-strong opacity-70" />
                          <p className="font-medium text-foreground">
                            {inbox.length === 0 ? "Nothing is waiting on you" : "No inbox items match your filters"}
                          </p>
                          <p className="text-xs">
                            {inbox.length === 0
                              ? "New approval tasks assigned to your role or delegated to you will appear here."
                              : "Try clearing your search or type filters."}
                          </p>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredInbox.map((it) => {
                      const requester = who(it.instance.requestedBy);
                      return (
                        <TableRow
                          key={it.step.id}
                          className="cursor-pointer"
                          onClick={() => setOpenId(it.instance.id)}
                        >
                          <TableCell>
                            <div className="font-medium text-foreground">{it.instance.title}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs text-muted-foreground">
                                {it.instance.instanceNumber}
                              </span>
                              <Badge
                                variant="outline"
                                className="bg-muted/60 text-muted-foreground border-border text-[11px]"
                              >
                                {formatEntityType(it.instance.entityType)}
                              </Badge>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-medium text-foreground">{it.step.name}</span>
                              {it.step.escalatedAt && (
                                <Badge
                                  variant="outline"
                                  className="bg-destructive-muted text-destructive-strong border-destructive-border"
                                >
                                  Overdue
                                </Badge>
                              )}
                              {it.onBehalfOfId && (
                                <Badge
                                  variant="outline"
                                  className="bg-info-muted text-info-strong border-info-border"
                                >
                                  Delegated
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <Avatar className="size-6 border border-border">
                                <AvatarFallback className="text-[10px] font-semibold">
                                  {getInitials(requester)}
                                </AvatarFallback>
                              </Avatar>
                              <span className="text-sm text-foreground">{requester}</span>
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">
                            {money(it.instance.amount)}
                          </TableCell>
                          <TableCell
                            className={`whitespace-nowrap text-xs ${
                              it.step.escalatedAt ? "font-medium text-destructive-strong" : "text-muted-foreground"
                            }`}
                          >
                            {when(it.step.dueAt)}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenId(it.instance.id);
                              }}
                            >
                              Review
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── MY REQUESTS ─────────────────────────────────────────────── */}
        <TabsContent value="mine">
          <InstanceTable
            title="My submitted requests"
            description="Track approval progress and audit trails for requests you initiated."
            rows={filteredMine}
            loading={loading}
            onOpen={setOpenId}
            empty={
              mine.length === 0
                ? "You haven't raised any approval requests yet."
                : "No requests match your current filters."
            }
          />
        </TabsContent>

        {/* ── DELEGATION ──────────────────────────────────────────────── */}
        <TabsContent value="delegations">
          <DelegationPanel rows={delegations} nowMs={nowMs} onChanged={() => void refresh(false)} />
        </TabsContent>

        {/* ── ALL REQUESTS ────────────────────────────────────────────── */}
        {canViewAll && (
          <TabsContent value="all">
            <InstanceTable
              title="All organization requests"
              description="Cross-branch audit and oversight queue."
              rows={filteredAll}
              loading={loading}
              onOpen={setOpenId}
              empty={all.length === 0 ? "No requests recorded yet." : "No requests match your current filters."}
              showRequester
            />
          </TabsContent>
        )}

        {/* ── DESIGNER ────────────────────────────────────────────────── */}
        {canDesign && (
          <TabsContent value="design">
            <Designer defs={defs} onSaved={() => void refresh(false)} />
          </TabsContent>
        )}
      </Tabs>

      <DetailDrawer
        id={openId}
        canDesign={canDesign}
        onClose={() => setOpenId(null)}
        onChanged={() => void refresh(false)}
      />
    </PageShell>
  );
}

function TableSkeletonRows({ cols }: { cols: number }) {
  return (
    <>
      {Array.from({ length: 4 }).map((_, r) => (
        <TableRow key={r}>
          {Array.from({ length: cols }).map((__, c) => (
            <TableCell key={c}>
              <Skeleton className="h-4 w-full max-w-[140px]" />
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}

function InstanceTable({
  title,
  description,
  rows,
  loading,
  onOpen,
  empty,
  showRequester,
}: {
  title: string;
  description: string;
  rows: WfInstance[];
  loading: boolean;
  onOpen: (id: string) => void;
  empty: string;
  showRequester?: boolean;
}) {
  return (
    <Card className="overflow-hidden border-border bg-card shadow-sm">
      <CardHeader className="border-b border-border pb-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
          <Badge variant="outline" className="bg-muted text-muted-foreground border-border tabular-nums">
            {rows.length} record{rows.length === 1 ? "" : "s"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="p-0 [&_[data-slot=table-container]]:rounded-none [&_[data-slot=table-container]]:border-0 [&_[data-slot=table-container]]:shadow-none">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead>Request</TableHead>
              {showRequester && <TableHead>Raised by</TableHead>}
              <TableHead>Stage progress</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Raised</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableSkeletonRows cols={showRequester ? 6 : 5} />
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={showRequester ? 6 : 5} className="py-14 text-center text-muted-foreground">
                  {empty}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => {
                const steps = r.steps ?? [];
                const done = steps.filter((s) => s.status === "APPROVED").length;
                const pct = steps.length > 0 ? Math.round((done / steps.length) * 100) : 0;
                const requester = who(r.requestedBy);

                return (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => onOpen(r.id)}>
                    <TableCell>
                      <div className="font-medium text-foreground">{r.title}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs text-muted-foreground">{r.instanceNumber}</span>
                        <Badge
                          variant="outline"
                          className="bg-muted/60 text-muted-foreground border-border text-[11px]"
                        >
                          {formatEntityType(r.entityType)}
                        </Badge>
                      </div>
                    </TableCell>
                    {showRequester && (
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Avatar className="size-6 border border-border">
                            <AvatarFallback className="text-[10px] font-semibold">
                              {getInitials(requester)}
                            </AvatarFallback>
                          </Avatar>
                          <span className="text-sm text-foreground">{requester}</span>
                        </div>
                      </TableCell>
                    )}
                    <TableCell>
                      <div className="w-28 space-y-1">
                        <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                          <span>
                            {done}/{steps.length}
                          </span>
                          <span>{pct}%</span>
                        </div>
                        <Progress value={pct} className="h-1.5" />
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{money(r.amount)}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={r.status} />
                        {r.status === "APPROVED" && !r.outcomeApplied && (
                          <Badge
                            variant="outline"
                            className="bg-destructive-muted text-destructive-strong border-destructive-border"
                          >
                            Outcome failed
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {when(r.createdAt)}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function DetailDrawer({
  id,
  canDesign,
  onClose,
  onChanged,
}: {
  id: string | null;
  canDesign: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [inst, setInst] = useState<WfInstance | null>(null);
  const [loadingInst, setLoadingInst] = useState(false);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState("");

  const refresh = useCallback(async () => {
    if (!id) return;
    try {
      const data = await workflowService.get(id);
      setInst(data);
    } catch (e) {
      toast.error(err(e));
      onClose();
    }
  }, [id, onClose]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void workflowService
      .get(id)
      .then((data) => {
        if (!cancelled) {
          setInst(data);
          setComment("");
        }
      })
      .catch((e) => {
        if (!cancelled) {
          toast.error(err(e));
          onClose();
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingInst(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, onClose]);

  const handleOpenChange = (open: boolean) => {
    if (!open) {
      setInst(null);
      setComment("");
      onClose();
    } else {
      setLoadingInst(true);
    }
  };

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      setComment("");
      await refresh();
      onChanged();
    } catch (e) {
      toast.error(err(e));
    } finally {
      setBusy(false);
    }
  };

  const actionable = inst?.steps?.filter((s) => inst.actionableStepIds?.includes(s.id)) ?? [];

  return (
    <>
      <Sheet open={!!id} onOpenChange={handleOpenChange}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl">
          {!inst || loadingInst ? (
            <div className="space-y-4 p-6">
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-32 w-full" />
              <Skeleton className="h-48 w-full" />
            </div>
          ) : (
            <>
              {/* Sticky Header */}
              <SheetHeader className="border-b border-border bg-card px-6 py-4 pr-12">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground">{inst.instanceNumber}</span>
                  <Badge variant="outline" className="bg-muted text-muted-foreground border-border text-[11px]">
                    {formatEntityType(inst.entityType)}
                  </Badge>
                  <StatusBadge status={inst.status} />
                </div>
                <SheetTitle className="mt-1 text-lg leading-snug">{inst.title}</SheetTitle>
                <SheetDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span>Raised by {who(inst.requestedBy)}</span>
                  <span>·</span>
                  <span>{when(inst.createdAt)}</span>
                  {inst.amount != null && (
                    <>
                      <span>·</span>
                      <span className="font-semibold text-foreground tabular-nums">{money(inst.amount)}</span>
                    </>
                  )}
                </SheetDescription>
              </SheetHeader>

              {/* Scrollable Detail Body */}
              <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
                {inst.summary && (
                  <div className="rounded-lg border border-border bg-muted/30 p-3.5 text-sm text-foreground">
                    {inst.summary}
                  </div>
                )}

                {inst.status === "APPROVED" && !inst.outcomeApplied && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive-border bg-destructive-muted p-3.5 text-sm text-destructive-strong">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        Approved, but applying the outcome failed: {inst.outcomeError || "unknown error"}
                      </span>
                    </div>
                    {canDesign && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void run(() => workflowService.retryOutcome(inst.id), "Outcome retried")}
                      >
                        Retry outcome
                      </Button>
                    )}
                  </div>
                )}

                {/* Vertical Stage Stepper */}
                <section className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <GitBranch className="h-3.5 w-3.5 text-primary" />
                    Approval Stages
                  </div>
                  <div className="space-y-0">
                    {inst.steps?.map((s, idx) => {
                      const isLast = idx === (inst.steps?.length ?? 0) - 1;
                      const isDone = s.status === "APPROVED";
                      const isPending = s.status === "PENDING";
                      const isRejected = s.status === "REJECTED";

                      const dotClass = isDone
                        ? "bg-success text-success-foreground"
                        : isRejected
                          ? "bg-destructive text-destructive-foreground"
                          : isPending
                            ? "bg-primary text-primary-foreground ring-4 ring-primary/20"
                            : "bg-muted text-muted-foreground border border-border";

                      const lineClass = isDone ? "bg-success/40" : "bg-border";

                      return (
                        <div key={s.id} className="flex gap-3 pb-4 last:pb-0">
                          <div className="flex flex-col items-center shrink-0">
                            <div
                              className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${dotClass}`}
                            >
                              {isDone ? (
                                <Check className="h-3.5 w-3.5" />
                              ) : isRejected ? (
                                <X className="h-3.5 w-3.5" />
                              ) : (
                                s.order
                              )}
                            </div>
                            {!isLast && <div className={`mt-1.5 w-0.5 grow ${lineClass}`} />}
                          </div>

                          <div
                            className={`flex-1 rounded-lg border p-3 text-sm ${
                              isPending
                                ? "border-primary/30 bg-primary/5"
                                : "border-border bg-card"
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="font-medium text-foreground">{s.name}</div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {s.escalatedAt && s.status === "PENDING" && (
                                  <Badge
                                    variant="outline"
                                    className="bg-destructive-muted text-destructive-strong border-destructive-border"
                                  >
                                    Overdue
                                  </Badge>
                                )}
                                <StatusBadge status={s.status} />
                              </div>
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {s.actedAt
                                ? `${who(s.actedBy)}${s.onBehalfOf ? ` (for ${who(s.onBehalfOf)})` : ""} · ${when(s.actedAt)}`
                                : s.dueAt
                                  ? `Due ${when(s.dueAt)}`
                                  : "Waiting on earlier stage"}
                            </p>
                            {s.comment && (
                              <p className="mt-2 rounded bg-muted/50 px-2.5 py-1.5 text-xs text-foreground">
                                “{s.comment}”
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Tamper-Evident Audit Trail */}
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      <History className="h-3.5 w-3.5 text-primary" />
                      Audit Trail
                    </div>
                    {inst.chainIntact ? (
                      <Badge
                        variant="outline"
                        className="bg-success-muted text-success-strong border-success-border gap-1"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" /> Trail verified
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="bg-destructive-muted text-destructive-strong border-destructive-border gap-1"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" /> Trail altered — escalate to audit
                      </Badge>
                    )}
                  </div>

                  <ol className="space-y-3 border-l border-border pl-4 text-sm">
                    {inst.events?.map((e) => (
                      <li key={e.id} className="relative">
                        <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-primary/70" />
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="font-medium text-foreground">
                            {e.action}{" "}
                            <span className="font-normal text-muted-foreground">
                              · {e.actor ? who(e.actor) : "System"}
                              {e.onBehalfOf ? ` (for ${who(e.onBehalfOf)})` : ""}
                            </span>
                          </span>
                          <span className="text-xs text-muted-foreground">{when(e.createdAt)}</span>
                        </div>
                        {e.comment && <p className="mt-1 text-xs text-muted-foreground">“{e.comment}”</p>}
                      </li>
                    ))}
                  </ol>
                </section>
              </div>

              {/* Sticky Decision / Action Footer */}
              {(actionable.length > 0 || inst.status === "PENDING") && (
                <SheetFooter className="border-t border-border bg-card px-6 py-4 space-y-3">
                  {actionable.length > 0 && (
                    <div className="w-full space-y-2.5 rounded-lg border border-primary/25 bg-primary/5 p-3.5">
                      <Label htmlFor="decision-comment" className="text-xs font-semibold text-foreground">
                        Decision for {actionable.map((a) => a.name).join(", ")}
                      </Label>
                      <Textarea
                        id="decision-comment"
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                        placeholder="Add a note (optional to approve, required to reject)…"
                        rows={2}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-muted-foreground">
                          {comment.trim() ? "Ready to approve or reject" : "Enter a reason to enable Reject"}
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {actionable.map((a) => (
                            <div key={a.id} className="flex gap-2">
                              <Button
                                size="sm"
                                variant="destructive"
                                disabled={busy || !comment.trim()}
                                onClick={() =>
                                  void run(() => workflowService.decide(a.id, "REJECT", comment), "Request rejected")
                                }
                              >
                                <X className="mr-1 h-4 w-4" /> Reject
                              </Button>
                              <Button
                                size="sm"
                                disabled={busy}
                                onClick={() =>
                                  void run(() => workflowService.decide(a.id, "APPROVE", comment), "Request approved")
                                }
                              >
                                {busy ? (
                                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                                ) : (
                                  <Check className="mr-1 h-4 w-4" />
                                )}
                                Approve
                              </Button>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {inst.status === "PENDING" && (
                    <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center">
                      <div className="flex flex-1 gap-2">
                        <Input
                          value={comment}
                          onChange={(e) => setComment(e.target.value)}
                          placeholder="Add an internal comment to the trail…"
                        />
                        <Button
                          variant="outline"
                          disabled={busy || !comment.trim()}
                          onClick={() => void run(() => workflowService.comment(inst.id, comment), "Note added")}
                        >
                          Add note
                        </Button>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive-strong hover:bg-destructive-muted hover:text-destructive-strong"
                        disabled={busy}
                        onClick={() => {
                          setWithdrawReason("");
                          setWithdrawOpen(true);
                        }}
                      >
                        <Undo2 className="mr-1.5 h-4 w-4" />
                        Withdraw
                      </Button>
                    </div>
                  )}
                </SheetFooter>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* Withdraw Confirmation Dialog */}
      <AlertDialog open={withdrawOpen} onOpenChange={setWithdrawOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Withdraw approval request?</AlertDialogTitle>
            <AlertDialogDescription>
              Cancel {inst?.instanceNumber}. Please provide a short reason for the audit trail.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="withdraw-reason">Reason</Label>
            <Textarea
              id="withdraw-reason"
              rows={2}
              value={withdrawReason}
              onChange={(e) => setWithdrawReason(e.target.value)}
              placeholder="e.g. Submitted with wrong amount"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancelButton disabled={busy}>Keep request</AlertDialogCancelButton>
            <AlertDialogAction
              variant="destructive"
              disabled={busy || !withdrawReason.trim()}
              onClick={() => {
                if (!inst || !withdrawReason.trim()) return;
                const reason = withdrawReason.trim();
                setWithdrawOpen(false);
                void run(() => workflowService.cancel(inst.id, reason), "Request withdrawn");
              }}
            >
              Confirm withdrawal
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function DelegationPanel({
  rows,
  nowMs,
  onChanged,
}: {
  rows: WfDelegation[];
  nowMs: number;
  onChanged: () => void;
}) {
  const [toEmail, setToEmail] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<WfDelegation | null>(null);

  const submit = async () => {
    setBusy(true);
    try {
      await workflowService.delegate({
        toEmail,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        reason,
      });
      toast.success("Delegation created");
      setToEmail("");
      setStartsAt("");
      setEndsAt("");
      setReason("");
      onChanged();
    } catch (e) {
      toast.error(err(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="border-border bg-card shadow-sm">
        <CardHeader className="border-b border-border pb-3">
          <CardTitle className="text-base">Delegate my approvals</CardTitle>
          <CardDescription>
            Authorize a colleague to act on your behalf while you are away (max 90 days).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          <div className="rounded-lg border border-info-border bg-info-muted p-3 text-xs text-info-strong">
            Segregation of duties still applies to both you and your delegate — neither can approve requests the other raised.
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="delegate-email">Colleague&apos;s work email</Label>
            <Input
              id="delegate-email"
              value={toEmail}
              onChange={(e) => setToEmail(e.target.value)}
              type="email"
              placeholder="colleague@swiftpos.co.ke"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="delegate-start">From</Label>
              <Input
                id="delegate-start"
                type="datetime-local"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="delegate-end">Until</Label>
              <Input
                id="delegate-end"
                type="datetime-local"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="delegate-reason">Reason</Label>
            <Input
              id="delegate-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Annual leave"
            />
          </div>

          <Button onClick={() => void submit()} disabled={busy || !toEmail || !startsAt || !endsAt}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
            Create delegation
          </Button>
        </CardContent>
      </Card>

      <Card className="border-border bg-card shadow-sm">
        <CardHeader className="border-b border-border pb-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Active &amp; scheduled delegations</CardTitle>
              <CardDescription>Current authority transfers involving you.</CardDescription>
            </div>
            <Badge variant="outline" className="bg-muted text-muted-foreground border-border tabular-nums">
              {rows.length}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 pt-4">
          {rows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-muted/20 py-10 text-center text-sm text-muted-foreground">
              <CalendarClock className="mx-auto mb-2 h-7 w-7 opacity-40" />
              No active delegations.
            </div>
          ) : (
            rows.map((d) => {
              const fromName = who(d.fromUser);
              const toName = who(d.toUser);
              const isScheduled = new Date(d.startsAt).getTime() > nowMs;
              return (
                <div
                  key={d.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/20 p-3.5 text-sm"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">{fromName}</span>
                      <span className="text-muted-foreground">→</span>
                      <span className="font-medium text-foreground">{toName}</span>
                      <Badge
                        variant="outline"
                        className={
                          isScheduled
                            ? "bg-info-muted text-info-strong border-info-border"
                            : "bg-success-muted text-success-strong border-success-border"
                        }
                      >
                        {isScheduled ? "Scheduled" : "Active"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {when(d.startsAt)} – {when(d.endsAt)}
                      {d.reason ? ` · ${d.reason}` : ""}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive-strong hover:bg-destructive-muted hover:text-destructive-strong"
                    onClick={() => setRevokeTarget(d)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <AlertDialog open={!!revokeTarget} onOpenChange={(open) => !open && setRevokeTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke delegation?</AlertDialogTitle>
            <AlertDialogDescription>
              {revokeTarget
                ? `${who(revokeTarget.toUser)} will immediately lose authority to act on behalf of ${who(revokeTarget.fromUser)}.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancelButton>Keep delegation</AlertDialogCancelButton>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                if (!revokeTarget) return;
                const id = revokeTarget.id;
                setRevokeTarget(null);
                try {
                  await workflowService.revokeDelegation(id);
                  toast.success("Delegation revoked");
                  onChanged();
                } catch (e) {
                  toast.error(err(e));
                }
              }}
            >
              Revoke
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Designer({ defs, onSaved }: { defs: WfDefinition[]; onSaved: () => void }) {
  if (defs.length === 0) {
    return (
      <Card className="border-border bg-card shadow-sm">
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          No workflow definitions configured yet.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {defs.map((d) => (
        <DefinitionEditor key={`${d.id}-${d.stages.length}`} def={d} onSaved={onSaved} />
      ))}
    </div>
  );
}

function DefinitionEditor({ def, onSaved }: { def: WfDefinition; onSaved: () => void }) {
  const [active, setActive] = useState(def.isActive);
  const [stages, setStages] = useState<WfStageDef[]>(
    def.stages.map((s) => ({
      order: s.order,
      name: s.name,
      approverPermission: s.approverPermission,
      branchScoped: s.branchScoped,
      minAmount: s.minAmount ?? null,
      maxAmount: s.maxAmount ?? null,
      escalateAfterHours: s.escalateAfterHours ?? null,
      escalateToPermission: s.escalateToPermission ?? null,
    })),
  );
  const [busy, setBusy] = useState(false);

  const patch = (i: number, p: Partial<WfStageDef>) =>
    setStages((s) => s.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const num = (v: string) => (v === "" ? null : Number(v));

  const save = async () => {
    setBusy(true);
    try {
      await workflowService.saveDefinition(def.code, { isActive: active, stages });
      toast.success(`Saved ${def.name}`);
      onSaved();
    } catch (e) {
      toast.error(err(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border-border bg-card shadow-sm">
      <CardHeader className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base">{def.name}</CardTitle>
            <Badge
              variant="outline"
              className={
                active
                  ? "bg-success-muted text-success-strong border-success-border"
                  : "bg-muted text-muted-foreground border-border"
              }
            >
              {active ? "Active" : "Paused"}
            </Badge>
          </div>
          <CardDescription>
            <span className="font-mono text-xs">{def.code}</span> · applies to{" "}
            {formatEntityType(def.entityType)}. Stages sharing the same order run in parallel.
          </CardDescription>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
          <Switch checked={active} onCheckedChange={setActive} />
          <span>Enabled</span>
        </label>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        {stages.map((s, i) => (
          <div key={i} className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  {s.order}
                </span>
                <span className="text-sm font-semibold text-foreground">{s.name || "Untitled stage"}</span>
              </div>
              <Button
                size="icon"
                variant="ghost"
                className="text-destructive-strong hover:bg-destructive-muted hover:text-destructive-strong"
                onClick={() => setStages((x) => x.filter((_, j) => j !== i))}
                aria-label="Remove stage"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>

            <div className="grid gap-3 md:grid-cols-6">
              <div className="space-y-1.5">
                <Label className="text-xs">Order</Label>
                <Input
                  type="number"
                  min={1}
                  value={s.order}
                  onChange={(e) => patch(i, { order: Number(e.target.value) })}
                />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label className="text-xs">Stage name</Label>
                <Input value={s.name} onChange={(e) => patch(i, { name: e.target.value })} />
              </div>
              <div className="space-y-1.5 md:col-span-3">
                <Label className="text-xs">Approver permission</Label>
                <Input
                  className="font-mono text-xs"
                  value={s.approverPermission}
                  onChange={(e) => patch(i, { approverPermission: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Min KSh</Label>
                <Input
                  type="number"
                  value={s.minAmount ?? ""}
                  onChange={(e) => patch(i, { minAmount: num(e.target.value) })}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Below KSh</Label>
                <Input
                  type="number"
                  value={s.maxAmount ?? ""}
                  onChange={(e) => patch(i, { maxAmount: num(e.target.value) })}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Escalate (hrs)</Label>
                <Input
                  type="number"
                  value={s.escalateAfterHours ?? ""}
                  onChange={(e) => patch(i, { escalateAfterHours: num(e.target.value) })}
                />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label className="text-xs">Escalate to permission</Label>
                <Input
                  className="font-mono text-xs"
                  value={s.escalateToPermission ?? ""}
                  onChange={(e) => patch(i, { escalateToPermission: e.target.value || null })}
                />
              </div>
              <div className="flex items-end pb-1.5">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                  <Checkbox
                    checked={s.branchScoped}
                    onCheckedChange={(checked) => patch(i, { branchScoped: checked === true })}
                  />
                  <span>Same branch only</span>
                </label>
              </div>
            </div>
          </div>
        ))}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setStages((s) => [
                ...s,
                {
                  order: (s[s.length - 1]?.order ?? 0) + 1,
                  name: "New stage",
                  approverPermission: "",
                  branchScoped: false,
                },
              ])
            }
          >
            <Plus className="mr-1.5 h-4 w-4" /> Add stage
          </Button>
          <Button size="sm" onClick={() => void save()} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save workflow
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
