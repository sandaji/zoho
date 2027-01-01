"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertCircle,
  BadgeCheck,
  Briefcase,
  Building2,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Eye,
  FileText,
  Gift,
  Info,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  Undo2,
  UserCircle,
  Wallet,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MetricCard, MetricGrid, PageShell } from "@/components/ui/page-shell";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  CONTRACT_STATUS_COLORS,
  peopleService,
  type MyProfile,
  type Payslip,
} from "@/lib/people.service";

const kes = (n: number) => `KSh ${Math.round(n).toLocaleString("en-KE")}`;
const day = (d?: string | null) =>
  d
    ? new Date(d).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" })
    : "—";
const err = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

const LEAVE_COLORS: Record<string, string> = {
  PENDING: "bg-warning-muted text-warning-strong border-warning-border",
  APPROVED: "bg-success-muted text-success-strong border-success-border",
  REJECTED: "bg-destructive-muted text-destructive-strong border-destructive-border",
  CANCELLED: "bg-muted text-muted-foreground border-border",
};

const PAYSLIP_COLORS: Record<string, string> = {
  paid: "bg-success-muted text-success-strong border-success-border",
  approved: "bg-info-muted text-info-strong border-info-border",
};

function getInitials(name?: string | null) {
  if (!name) return "EM";
  const parts = name.trim().split(/\s+/);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

/** Matches backend PeopleService.leaveDays: inclusive calendar days excluding Sundays. */
function countWorkingDays(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 0;
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 0;
  let count = 0;
  for (let cur = new Date(start); cur <= end; cur = new Date(cur.getTime() + 86_400_000)) {
    if (cur.getDay() !== 0) count++;
  }
  return count;
}

export default function MyProfilePage() {
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [slips, setSlips] = useState<Payslip[]>([]);
  const [types, setTypes] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("leave");
  const [phone, setPhone] = useState("");
  const [leave, setLeave] = useState({ leaveTypeId: "", startDate: "", endDate: "", reason: "" });
  const [busy, setBusy] = useState(false);
  const [withdrawTarget, setWithdrawTarget] = useState<MyProfile["leaveRequests"][number] | null>(null);
  const [selectedSlip, setSelectedSlip] = useState<Payslip | null>(null);

  const fetchAll = useCallback(async () => {
    const [prof, ps, lt] = await Promise.all([
      peopleService.myProfile(),
      peopleService.myPayslips(),
      peopleService.leaveTypes(),
    ]);
    return { prof, ps, lt };
  }, []);

  const refresh = useCallback(
    async (showToast = false) => {
      try {
        setLoadError(null);
        const { prof, ps, lt } = await fetchAll();
        setProfile(prof);
        setSlips(ps);
        setTypes(lt);
        setPhone(prof.user.phone ?? "");
        if (showToast) toast.success("Profile refreshed");
      } catch (e) {
        const msg = err(e);
        setLoadError(msg);
        toast.error(msg);
      } finally {
        setLoading(false);
      }
    },
    [fetchAll],
  );

  useEffect(() => {
    let cancelled = false;
    void fetchAll()
      .then(({ prof, ps, lt }) => {
        if (cancelled) return;
        setProfile(prof);
        setSlips(ps);
        setTypes(lt);
        setPhone(prof.user.phone ?? "");
      })
      .catch((e) => {
        if (cancelled) return;
        const msg = err(e);
        setLoadError(msg);
        toast.error(msg);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchAll]);

  const runAction = async (fn: () => Promise<unknown>, okMessage: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(okMessage);
      await refresh();
    } catch (e) {
      toast.error(err(e));
    } finally {
      setBusy(false);
    }
  };

  const leavePreviewDays = useMemo(
    () => countWorkingDays(leave.startDate, leave.endDate),
    [leave.startDate, leave.endDate],
  );

  const selectedBalance = useMemo(
    () => profile?.leaveBalances.find((b) => b.leaveTypeId === leave.leaveTypeId) ?? null,
    [profile, leave.leaveTypeId],
  );

  const summary = useMemo(() => {
    const balances = profile?.leaveBalances ?? [];
    const annual =
      balances.find((b) => b.leaveType.toLowerCase().includes("annual")) ?? balances[0] ?? null;
    const totalPendingDays = balances.reduce((sum, b) => sum + b.pending, 0);
    const pendingCount =
      profile?.leaveRequests.filter((r) => r.status === "PENDING").length ?? 0;
    const latestSlip = slips[0] ?? null;
    const netPay = profile?.pay?.net ?? latestSlip?.net_salary ?? null;
    const ytdNet = slips.reduce((sum, s) => sum + s.net_salary, 0);

    return { annual, totalPendingDays, pendingCount, latestSlip, netPay, ytdNet };
  }, [profile, slips]);

  if (loading) {
    return (
      <PageShell
        icon={UserCircle}
        breadcrumb="Employee Self-Service / My Profile"
        title="My Profile"
        description="Loading your employment profile, leave balances, and payslips…"
      >
        <MetricGrid>
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i} className="border-border bg-card shadow-sm">
              <CardContent className="p-5 space-y-3">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-7 w-24" />
                <Skeleton className="h-3 w-36" />
              </CardContent>
            </Card>
          ))}
        </MetricGrid>
        <Card className="border-border bg-card shadow-sm">
          <CardContent className="p-6 space-y-4">
            <Skeleton className="h-8 w-80" />
            <Skeleton className="h-48 w-full" />
          </CardContent>
        </Card>
      </PageShell>
    );
  }

  if (!profile) {
    return (
      <PageShell
        icon={UserCircle}
        breadcrumb="Employee Self-Service / My Profile"
        title="My Profile"
        description="Personal details, leave requests, contract, and payslips."
      >
        <Card className="border-destructive-border bg-destructive-muted/40">
          <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <AlertCircle className="h-8 w-8 text-destructive-strong" />
            <div>
              <p className="font-semibold text-foreground">Unable to load your profile</p>
              <p className="mt-1 text-sm text-muted-foreground">{loadError || "Please try again."}</p>
            </div>
            <Button variant="outline" onClick={() => void refresh(false)}>
              <RefreshCw className="mr-2 h-4 w-4" />
              Retry
            </Button>
          </CardContent>
        </Card>
      </PageShell>
    );
  }

  const contract = profile.contract;
  const subtitleParts = [
    contract?.jobTitle,
    profile.user.department?.name,
    profile.user.branch?.name,
    profile.user.employeeCode ? `ID: ${profile.user.employeeCode}` : null,
  ].filter(Boolean);

  return (
    <PageShell
      icon={UserCircle}
      breadcrumb="Employee Self-Service / My Profile"
      title="My Profile"
      description={subtitleParts.join(" · ") || "Manage your employment details, leave balances, and payslips."}
      actions={
        <>
          <Button variant="outline" size="sm" onClick={() => void refresh(true)} disabled={busy}>
            <RefreshCw className="mr-1.5 h-4 w-4" />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={() => setActiveTab("details")}>
            <Phone className="mr-1.5 h-4 w-4" />
            Update phone
          </Button>
          <Button size="sm" onClick={() => setActiveTab("leave")}>
            <Calendar className="mr-1.5 h-4 w-4" />
            Request leave
          </Button>
        </>
      }
    >
      {/* Identity & Employment Snapshot */}
      <Card className="border-border bg-card shadow-sm">
        <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <Avatar className="size-14 border border-border">
              <AvatarFallback className="bg-primary/10 text-base font-bold text-primary">
                {getInitials(profile.user.name)}
              </AvatarFallback>
            </Avatar>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-foreground">{profile.user.name}</h2>
                {contract ? (
                  <Badge variant="outline" className={CONTRACT_STATUS_COLORS[contract.status]}>
                    {contract.status} CONTRACT
                  </Badge>
                ) : (
                  <Badge variant="outline" className="bg-muted text-muted-foreground border-border">
                    NO ACTIVE CONTRACT
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Mail className="h-3.5 w-3.5" />
                  {profile.user.email}
                </span>
                {profile.user.phone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="h-3.5 w-3.5" />
                    {profile.user.phone}
                  </span>
                )}
                {profile.user.branch?.name && (
                  <span className="inline-flex items-center gap-1">
                    <Building2 className="h-3.5 w-3.5" />
                    {profile.user.branch.name}
                  </span>
                )}
              </div>
            </div>
          </div>

          {contract && (
            <div className="flex flex-wrap gap-2 sm:justify-end">
              <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
                <span className="text-muted-foreground">Contract</span>
                <p className="font-mono font-semibold text-foreground">{contract.contractNumber}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
                <span className="text-muted-foreground">Type</span>
                <p className="font-semibold text-foreground">{contract.type.replace(/_/g, " ")}</p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Top KPI Strip */}
      <MetricGrid>
        <MetricCard
          title={summary.annual ? `${summary.annual.leaveType} left` : "Leave balance"}
          value={summary.annual ? `${summary.annual.remaining} days` : "—"}
          detail={
            summary.annual
              ? `of ${summary.annual.allocated} allocated (${summary.annual.used} used)`
              : "No allocation this year"
          }
          tone={summary.annual && summary.annual.remaining > 0 ? "good" : "warn"}
          onClick={() => setActiveTab("leave")}
          icon={Calendar}
        />
        <MetricCard
          title="Pending requests"
          value={String(summary.pendingCount)}
          detail={
            summary.totalPendingDays
              ? `${summary.totalPendingDays} working day(s) awaiting HR`
              : "No requests awaiting review"
          }
          tone={summary.pendingCount > 0 ? "warn" : "default"}
          onClick={() => setActiveTab("leave")}
          icon={CalendarClock}
        />
        <MetricCard
          title="Monthly net pay"
          value={summary.netPay != null ? kes(summary.netPay) : "—"}
          detail={
            summary.latestSlip
              ? `Latest payslip: ${new Date(summary.latestSlip.period_start).toLocaleDateString("en-KE", { month: "short", year: "numeric" })}`
              : contract
                ? "Based on active salary structure"
                : "No pay structure linked"
          }
          tone="info"
          onClick={() => setActiveTab("payslips")}
          icon={Wallet}
        />
        <MetricCard
          title="Enrolled benefits"
          value={String(profile.benefits.length)}
          detail={
            profile.benefits.length > 0
              ? profile.benefits
                  .slice(0, 2)
                  .map((b) => b.name)
                  .join(", ")
              : "No active benefit plans"
          }
          tone={profile.benefits.length > 0 ? "good" : "default"}
          onClick={() => setActiveTab("contract")}
          icon={Gift}
        />
      </MetricGrid>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="h-auto w-full justify-start overflow-x-auto sm:w-fit">
          <TabsTrigger value="leave" className="gap-1.5">
            <Calendar className="h-3.5 w-3.5" />
            Leave
          </TabsTrigger>
          <TabsTrigger value="payslips" className="gap-1.5">
            <FileText className="h-3.5 w-3.5" />
            Payslips {slips.length > 0 && `(${slips.length})`}
          </TabsTrigger>
          <TabsTrigger value="contract" className="gap-1.5">
            <Briefcase className="h-3.5 w-3.5" />
            Contract &amp; Pay
          </TabsTrigger>
          <TabsTrigger value="details" className="gap-1.5">
            <UserCircle className="h-3.5 w-3.5" />
            Personal Details
          </TabsTrigger>
        </TabsList>

        {/* ── LEAVE TAB ───────────────────────────────────────────────── */}
        <TabsContent value="leave" className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-5">
            <Card className="border-border bg-card shadow-sm">
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="text-base">Balances this year</CardTitle>
                <CardDescription>Accrued allocations and remaining working days.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 pt-4">
                {profile.leaveBalances.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border bg-muted/20 p-6 text-center text-sm text-muted-foreground">
                    No leave has been allocated to you yet. Contact HR to configure your annual entitlement.
                  </div>
                ) : (
                  profile.leaveBalances.map((b) => {
                    const consumedPct =
                      b.allocated > 0
                        ? Math.min(100, Math.round(((b.used + b.pending) / b.allocated) * 100))
                        : 0;
                    return (
                      <div key={b.leaveTypeId} className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-foreground">{b.leaveType}</span>
                          <Badge
                            variant="outline"
                            className={
                              b.remaining > 0
                                ? "bg-success-muted text-success-strong border-success-border tabular-nums"
                                : "bg-muted text-muted-foreground border-border tabular-nums"
                            }
                          >
                            {b.remaining} left
                          </Badge>
                        </div>
                        <Progress value={consumedPct} className="h-1.5" />
                        <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                          <span>{b.allocated} allocated</span>
                          <span>
                            {b.used} used{b.pending > 0 ? ` · ${b.pending} pending` : ""}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>

            <Card className="border-border bg-card shadow-sm">
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="text-base">Request time off</CardTitle>
                <CardDescription>Sundays are automatically excluded from day counts.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 pt-4">
                <div className="space-y-1.5">
                  <Label htmlFor="leave-type">Leave type</Label>
                  <Select
                    value={leave.leaveTypeId}
                    onValueChange={(v) => setLeave((l) => ({ ...l, leaveTypeId: v }))}
                  >
                    <SelectTrigger id="leave-type">
                      <SelectValue placeholder="Choose a leave type…" />
                    </SelectTrigger>
                    <SelectContent>
                      {types.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="leave-start">From</Label>
                    <Input
                      id="leave-start"
                      type="date"
                      value={leave.startDate}
                      onChange={(e) => setLeave((l) => ({ ...l, startDate: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="leave-end">To</Label>
                    <Input
                      id="leave-end"
                      type="date"
                      min={leave.startDate || undefined}
                      value={leave.endDate}
                      onChange={(e) => setLeave((l) => ({ ...l, endDate: e.target.value }))}
                    />
                  </div>
                </div>

                {leavePreviewDays > 0 && (
                  <div
                    className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
                      selectedBalance && leavePreviewDays > selectedBalance.remaining
                        ? "border-destructive-border bg-destructive-muted text-destructive-strong"
                        : "border-info-border bg-info-muted text-info-strong"
                    }`}
                  >
                    <Info className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-semibold">
                        {leavePreviewDays} working day{leavePreviewDays === 1 ? "" : "s"} requested
                      </p>
                      {selectedBalance && (
                        <p className="mt-0.5 opacity-90">
                          {leavePreviewDays > selectedBalance.remaining
                            ? `Exceeds your ${selectedBalance.remaining} available day(s) of ${selectedBalance.leaveType}.`
                            : `${selectedBalance.remaining - leavePreviewDays} day(s) will remain after approval.`}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="leave-reason">Reason (optional)</Label>
                  <Textarea
                    id="leave-reason"
                    rows={3}
                    placeholder="Add handover notes or reason for your manager…"
                    value={leave.reason}
                    onChange={(e) => setLeave((l) => ({ ...l, reason: e.target.value }))}
                  />
                </div>

                <Button
                  className="w-full"
                  disabled={busy || !leave.leaveTypeId || !leave.startDate || !leave.endDate}
                  onClick={() =>
                    void runAction(async () => {
                      await peopleService.requestLeave(leave);
                      setLeave({ leaveTypeId: "", startDate: "", endDate: "", reason: "" });
                    }, "Leave request submitted")
                  }
                >
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Submit leave request
                </Button>
              </CardContent>
            </Card>
          </div>

          <Card className="border-border bg-card shadow-sm lg:col-span-7">
            <CardHeader className="border-b border-border pb-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">My leave requests</CardTitle>
                  <CardDescription>Recent submissions and approval decisions.</CardDescription>
                </div>
                <Badge variant="outline" className="bg-muted text-muted-foreground border-border">
                  {profile.leaveRequests.length} shown
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-0 [&_[data-slot=table-container]]:rounded-none [&_[data-slot=table-container]]:border-0 [&_[data-slot=table-container]]:shadow-none">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead>Leave</TableHead>
                    <TableHead>Period</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {profile.leaveRequests.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="py-12 text-center">
                        <div className="mx-auto flex max-w-xs flex-col items-center gap-2 text-muted-foreground">
                          <Calendar className="h-7 w-7 opacity-40" />
                          <p className="text-sm">No leave requests yet.</p>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    profile.leaveRequests.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell>
                          <div className="font-medium text-foreground">{r.leaveType}</div>
                          <div className="text-xs text-muted-foreground tabular-nums">
                            {r.days} working day{r.days === 1 ? "" : "s"}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="text-sm text-foreground whitespace-nowrap">
                            {day(r.startDate)} – {day(r.endDate)}
                          </div>
                          {r.reason && (
                            <p className="max-w-xs truncate text-xs text-muted-foreground">{r.reason}</p>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={LEAVE_COLORS[r.status] ?? LEAVE_COLORS.CANCELLED}
                          >
                            {r.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {r.status === "PENDING" && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => setWithdrawTarget(r)}
                            >
                              <Undo2 className="mr-1.5 h-3.5 w-3.5" />
                              Withdraw
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── PAYSLIPS TAB ────────────────────────────────────────────── */}
        <TabsContent value="payslips" className="space-y-4">
          {slips.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Card className="border-border bg-card shadow-sm">
                <CardContent className="flex items-center justify-between p-4">
                  <div>
                    <p className="text-xs text-muted-foreground">Latest Net Pay</p>
                    <p className="mt-1 text-2xl font-bold tracking-tight text-foreground tabular-nums">
                      {kes(slips[0].net_salary)}
                    </p>
                  </div>
                  <Badge variant="outline" className={PAYSLIP_COLORS[slips[0].status] ?? "bg-muted"}>
                    {slips[0].status.toUpperCase()}
                  </Badge>
                </CardContent>
              </Card>
              <Card className="border-border bg-card shadow-sm">
                <CardContent className="flex items-center justify-between p-4">
                  <div>
                    <p className="text-xs text-muted-foreground">
                      Total Net Across {slips.length} Payslip{slips.length === 1 ? "" : "s"}
                    </p>
                    <p className="mt-1 text-2xl font-bold tracking-tight text-foreground tabular-nums">
                      {kes(summary.ytdNet)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-primary/10 p-2.5 text-primary">
                    <BadgeCheck className="h-5 w-5" />
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          <Card className="border-border bg-card shadow-sm">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">Payslip history</CardTitle>
              <CardDescription>Approved and paid monthly salary statements.</CardDescription>
            </CardHeader>
            <CardContent className="p-0 [&_[data-slot=table-container]]:rounded-none [&_[data-slot=table-container]]:border-0 [&_[data-slot=table-container]]:shadow-none">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead>Period</TableHead>
                    <TableHead className="text-right">Basic</TableHead>
                    <TableHead className="text-right">Allowances</TableHead>
                    <TableHead className="text-right">Deductions</TableHead>
                    <TableHead className="text-right">Net pay</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {slips.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="py-12 text-center">
                        <div className="mx-auto flex max-w-sm flex-col items-center gap-2 text-muted-foreground">
                          <FileText className="h-7 w-7 opacity-40" />
                          <p className="text-sm">Payslips appear here once a month&apos;s payroll is approved.</p>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    slips.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>
                          <div className="font-medium text-foreground">
                            {new Date(s.period_start).toLocaleDateString("en-KE", {
                              month: "long",
                              year: "numeric",
                            })}
                          </div>
                          <div className="font-mono text-xs text-muted-foreground">{s.payroll_no}</div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{kes(s.base_salary)}</TableCell>
                        <TableCell className="text-right tabular-nums text-success-strong">
                          +{kes(s.allowances)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-destructive-strong">
                          −{kes(s.deductions)}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums text-foreground">
                          {kes(s.net_salary)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={PAYSLIP_COLORS[s.status] ?? "bg-muted text-muted-foreground border-border"}
                          >
                            {s.status.toUpperCase()}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button size="sm" variant="ghost" onClick={() => setSelectedSlip(s)}>
                            <Eye className="mr-1.5 h-4 w-4" />
                            View
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── CONTRACT & PAY TAB ──────────────────────────────────────── */}
        <TabsContent value="contract" className="space-y-6">
          {!contract ? (
            <Card className="border-border bg-card shadow-sm">
              <CardContent className="flex flex-col items-center gap-2 py-12 text-center text-muted-foreground">
                <Briefcase className="h-8 w-8 opacity-40" />
                <p className="font-medium text-foreground">No active contract on file</p>
                <p className="text-sm">Contact Human Resources if your employment contract needs activation.</p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-6 lg:grid-cols-2">
              <Card className="border-border bg-card shadow-sm">
                <CardHeader className="border-b border-border pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <CardTitle className="font-mono text-base">{contract.contractNumber}</CardTitle>
                      <CardDescription>{contract.jobTitle}</CardDescription>
                    </div>
                    <Badge variant="outline" className={CONTRACT_STATUS_COLORS[contract.status]}>
                      {contract.status}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="divide-y divide-border pt-2 text-sm">
                  <InfoRow label="Position" value={contract.jobTitle} />
                  <InfoRow label="Employment type" value={contract.type.replace(/_/g, " ")} />
                  <InfoRow label="Start date" value={day(contract.startDate)} />
                  <InfoRow label="End date" value={contract.endDate ? day(contract.endDate) : "Open-ended"} />
                  {contract.probationEndDate && (
                    <InfoRow label="Probation ends" value={day(contract.probationEndDate)} />
                  )}
                  <InfoRow label="Notice period" value={`${contract.noticeDays} days`} />
                  <InfoRow label="Working hours" value={`${contract.hoursPerWeek} hrs / week`} />
                  <InfoRow label="Signed on" value={day(contract.signedAt)} />
                </CardContent>
              </Card>

              {profile.pay && (
                <Card className="border-border bg-card shadow-sm">
                  <CardHeader className="border-b border-border pb-3">
                    <CardTitle className="text-base">Monthly pay structure</CardTitle>
                    <CardDescription>Computed from your assigned salary grade.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4 pt-4">
                    <div className="flex items-center justify-between rounded-lg border border-primary/20 bg-primary/5 px-4 py-3">
                      <span className="text-sm font-medium text-muted-foreground">Estimated Net Pay</span>
                      <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                        {kes(profile.pay.net)}
                      </span>
                    </div>

                    <div className="divide-y divide-border text-sm">
                      <div className="flex justify-between py-2">
                        <span className="text-muted-foreground">Basic salary</span>
                        <span className="font-medium tabular-nums text-foreground">
                          {kes(profile.pay.baseSalary)}
                        </span>
                      </div>
                      {profile.pay.lines.map((line) => (
                        <div key={line.name} className="flex justify-between py-2">
                          <span className="text-muted-foreground">{line.name}</span>
                          <span
                            className={`font-medium tabular-nums ${
                              line.kind === "DEDUCTION" ? "text-destructive-strong" : "text-success-strong"
                            }`}
                          >
                            {line.kind === "DEDUCTION" ? "−" : "+"}
                            {kes(line.amount)}
                          </span>
                        </div>
                      ))}
                      <div className="flex justify-between pt-3 text-base font-bold">
                        <span>Net monthly pay</span>
                        <span className="tabular-nums">{kes(profile.pay.net)}</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {profile.benefits.length > 0 && (
            <Card className="border-border bg-card shadow-sm">
              <CardHeader className="border-b border-border pb-3">
                <CardTitle className="text-base">Enrolled benefits</CardTitle>
                <CardDescription>Active company and statutory benefit schemes.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 pt-4 sm:grid-cols-2 lg:grid-cols-3">
                {profile.benefits.map((b) => (
                  <div key={b.id} className="rounded-lg border border-border bg-muted/20 p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-medium text-foreground">{b.name}</div>
                      <Badge variant="outline" className="bg-success-muted text-success-strong border-success-border">
                        {b.type}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Provider: {b.provider || "Company scheme"}
                    </p>
                    <p className="text-xs text-muted-foreground">Enrolled {day(b.enrolledAt)}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ── PERSONAL DETAILS TAB ────────────────────────────────────── */}
        <TabsContent value="details" className="grid gap-6 lg:grid-cols-2">
          <Card className="border-border bg-card shadow-sm">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">Contact information</CardTitle>
              <CardDescription>Keep your phone number up to date for alerts and approvals.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              <div className="space-y-1.5">
                <Label htmlFor="profile-phone">Phone number</Label>
                <div className="flex gap-2">
                  <Input
                    id="profile-phone"
                    value={phone}
                    placeholder="+254 712 345 678"
                    onChange={(e) => setPhone(e.target.value)}
                  />
                  <Button
                    disabled={busy || phone === (profile.user.phone ?? "")}
                    onClick={() =>
                      void runAction(
                        () => peopleService.updateMyProfile({ phone }),
                        "Phone number updated",
                      )
                    }
                  >
                    {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Save
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Include country code where applicable (e.g. +254 7XX XXX XXX).
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border bg-card shadow-sm">
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">Directory &amp; organization</CardTitle>
              <CardDescription>Official HR and IT directory records.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              <div className="divide-y divide-border text-sm">
                <InfoRow label="Full name" value={profile.user.name} />
                <InfoRow label="Email" value={profile.user.email} />
                <InfoRow label="Employee code" value={profile.user.employeeCode ?? "—"} />
                <InfoRow label="Department" value={profile.user.department?.name ?? "—"} />
                <InfoRow label="Branch" value={profile.user.branch?.name ?? "—"} />
              </div>
              <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>Name, work email, department, and role assignments are managed by HR and IT.</span>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Withdraw Leave Confirmation */}
      <AlertDialog open={!!withdrawTarget} onOpenChange={(open) => !open && setWithdrawTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Withdraw leave request?</AlertDialogTitle>
            <AlertDialogDescription>
              {withdrawTarget
                ? `This will cancel your ${withdrawTarget.leaveType} request for ${day(withdrawTarget.startDate)} – ${day(withdrawTarget.endDate)} (${withdrawTarget.days} working days).`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancelButton disabled={busy}>Keep request</AlertDialogCancelButton>
            <AlertDialogAction
              variant="destructive"
              disabled={busy}
              onClick={() => {
                if (!withdrawTarget) return;
                const id = withdrawTarget.id;
                setWithdrawTarget(null);
                void runAction(() => peopleService.cancelLeave(id), "Leave request withdrawn");
              }}
            >
              Withdraw request
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Payslip Breakdown Modal */}
      <Dialog open={!!selectedSlip} onOpenChange={(open) => !open && setSelectedSlip(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              Payslip Breakdown
              {selectedSlip && (
                <Badge
                  variant="outline"
                  className={PAYSLIP_COLORS[selectedSlip.status] ?? "bg-muted text-muted-foreground border-border"}
                >
                  {selectedSlip.status.toUpperCase()}
                </Badge>
              )}
            </DialogTitle>
            <DialogDescription>
              {selectedSlip
                ? `${selectedSlip.payroll_no} · ${new Date(selectedSlip.period_start).toLocaleDateString("en-KE", {
                    month: "long",
                    year: "numeric",
                  })}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {selectedSlip && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/30 p-4 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Pay period</p>
                  <p className="mt-0.5 font-medium text-foreground">
                    {day(selectedSlip.period_start)} – {day(selectedSlip.period_end)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Paid date</p>
                  <p className="mt-0.5 font-medium text-foreground">
                    {selectedSlip.paid_date ? day(selectedSlip.paid_date) : "Pending payout"}
                  </p>
                </div>
              </div>
              <div className="divide-y divide-border text-sm">
                <div className="flex justify-between py-2">
                  <span className="text-muted-foreground">Basic salary</span>
                  <span className="font-medium tabular-nums">{kes(selectedSlip.base_salary)}</span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-muted-foreground">Allowances</span>
                  <span className="font-medium tabular-nums text-success-strong">
                    +{kes(selectedSlip.allowances)}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-muted-foreground">Deductions</span>
                  <span className="font-medium tabular-nums text-destructive-strong">
                    −{kes(selectedSlip.deductions)}
                  </span>
                </div>
                <div className="flex justify-between pt-3 text-base font-bold">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-success-strong" />
                    Net pay
                  </span>
                  <span className="tabular-nums">{kes(selectedSlip.net_salary)}</span>
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedSlip(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium tabular-nums text-foreground">{value}</span>
    </div>
  );
}
