"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { useHasPermission } from "@/hooks/use-permissions";
import {
  RISK_CATEGORIES,
  RISK_STATUSES,
  SEVERITIES,
  SEVERITY_COLORS,
  auditGovService,
  type GovOverview,
  type RiskEntry,
} from "@/lib/audit-governance.service";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

const fmtDate = (d?: string | null) =>
  d ? new Date(d).toLocaleDateString("en-KE", { year: "numeric", month: "short", day: "numeric" }) : "—";

const RISK_STATUS_BADGE: Record<string, string> = {
  OPEN: "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20",
  MITIGATING: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20",
  ACCEPTED: "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20",
  CLOSED: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
};

const cellTone = (score: number) => {
  if (score >= 16) return "bg-rose-500/20 text-rose-800 dark:text-rose-200 border-rose-500/30";
  if (score >= 10) return "bg-orange-500/20 text-orange-800 dark:text-orange-200 border-orange-500/30";
  if (score >= 5) return "bg-amber-500/20 text-amber-800 dark:text-amber-200 border-amber-500/30";
  return "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border-emerald-500/25";
};

export default function RiskRegisterPage() {
  const { hasPermission, hasAnyPermission } = useHasPermission();
  const canView = hasAnyPermission(["audit.risk.view", "audit.risk.manage"]);
  const canManage = hasPermission("audit.risk.manage");

  const [loading, setLoading] = useState(true);
  const [risks, setRisks] = useState<RiskEntry[]>([]);
  const [overview, setOverview] = useState<GovOverview | null>(null);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [ratingFilter, setRatingFilter] = useState("ALL");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<RiskEntry | null>(null);

  const loadAll = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    try {
      const [riskRows, ov] = await Promise.all([
        auditGovService.risks({
          status: statusFilter === "ALL" ? undefined : statusFilter,
          rating: ratingFilter === "ALL" ? undefined : ratingFilter,
        }),
        auditGovService.overview(),
      ]);
      setRisks(riskRows);
      setOverview(ov);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [canView, statusFilter, ratingFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const openCreate = () => {
    setEditing(null);
    setDialogOpen(true);
  };

  const openEdit = (risk: RiskEntry) => {
    setEditing(risk);
    setDialogOpen(true);
  };

  if (!canView) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <Card className="max-w-md text-center">
          <CardHeader>
            <ShieldAlert className="mx-auto mb-2 h-10 w-10 text-destructive" />
            <CardTitle>Access Denied</CardTitle>
            <CardDescription>
              You need <code>audit.risk.view</code> or <code>audit.risk.manage</code> to view the risk register.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard/audit/findings"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border bg-card hover:bg-accent"
            title="Back to Audit Findings"
          >
            <ArrowLeft className="h-4 w-4 text-muted-foreground" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Risk Register</h1>
            <p className="text-sm text-muted-foreground">
              Track operational, financial, compliance, and fraud risks with likelihood × impact scoring.
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={loadAll} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {canManage && (
            <Button size="sm" onClick={openCreate}>
              <Plus className="mr-2 h-4 w-4" />
              New Risk
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Open Risks</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{overview?.risks.open ?? 0}</div>
          </CardContent>
        </Card>
        {SEVERITIES.map((sev) => (
          <Card key={sev}>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium text-muted-foreground">{sev}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{overview?.risks.byRating[sev] ?? 0}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* 5x5 Risk Matrix */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-500" />
            Likelihood × Impact Matrix (Open Risks)
          </CardTitle>
          <CardDescription>Rows: Likelihood (5 = highest → 1 = lowest). Columns: Impact (1 → 5).</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <div className="grid min-w-[360px] max-w-xl grid-cols-6 gap-1.5 text-center text-xs">
            <div />
            {[1, 2, 3, 4, 5].map((imp) => (
              <div key={imp} className="font-medium text-muted-foreground pb-1">
                I{imp}
              </div>
            ))}
            {[5, 4, 3, 2, 1].map((lik) => (
              <div key={lik} className="contents">
                <div className="flex items-center justify-center font-medium text-muted-foreground">
                  L{lik}
                </div>
                {[1, 2, 3, 4, 5].map((imp) => {
                  const count = overview?.risks.matrix[`${lik}-${imp}`] ?? 0;
                  return (
                    <div
                      key={`${lik}-${imp}`}
                      className={`rounded-md border py-2 font-semibold ${cellTone(lik * imp)}`}
                      title={`Likelihood ${lik}, Impact ${imp} (Score ${lik * imp})`}
                    >
                      {count > 0 ? count : "·"}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Filters */}
      <div className="flex flex-wrap gap-2">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Statuses</SelectItem>
            {RISK_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={ratingFilter} onValueChange={setRatingFilter}>
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder="Rating" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Ratings</SelectItem>
            {SEVERITIES.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Table */}
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Risk</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-center">Score</TableHead>
              <TableHead>Rating</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Owner</TableHead>
              <TableHead className="text-center">Open Findings</TableHead>
              <TableHead>Review Date</TableHead>
              {canManage && <TableHead className="text-right">Edit</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {risks.length === 0 ? (
              <TableRow>
                <TableCell colSpan={canManage ? 9 : 8} className="py-8 text-center text-muted-foreground">
                  {loading ? "Loading risk register…" : "No risks match the current filters."}
                </TableCell>
              </TableRow>
            ) : (
              risks.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <div className="font-medium">{r.title}</div>
                    <div className="text-xs text-muted-foreground">{r.riskNumber}</div>
                  </TableCell>
                  <TableCell className="text-xs">{r.category}</TableCell>
                  <TableCell className="text-center font-semibold">
                    {r.score}
                    <div className="text-[11px] font-normal text-muted-foreground">
                      {r.likelihood}×{r.impact}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={SEVERITY_COLORS[r.rating] ?? ""}>
                      {r.rating}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={RISK_STATUS_BADGE[r.status] ?? ""}>
                      {r.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {r.owner?.name || r.owner?.email || "—"}
                  </TableCell>
                  <TableCell className="text-center">
                    {r.openFindings > 0 ? (
                      <Link
                        href="/dashboard/audit/findings"
                        className="font-semibold text-rose-600 hover:underline dark:text-rose-400"
                      >
                        {r.openFindings}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">0</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{fmtDate(r.reviewDate)}</TableCell>
                  {canManage && (
                    <TableCell className="text-right">
                      <Button size="icon" variant="ghost" onClick={() => openEdit(r)} title="Edit risk">
                        <Pencil className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      <RiskDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        onSaved={loadAll}
      />
    </div>
  );
}

function RiskDialog({
  open,
  onOpenChange,
  editing,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editing: RiskEntry | null;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    title: "",
    description: "",
    category: "OPERATIONAL",
    likelihood: "3",
    impact: "3",
    status: "OPEN",
    ownerEmail: "",
    mitigation: "",
    reviewDate: "",
  });

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setForm({
        title: editing.title,
        description: editing.description || "",
        category: editing.category,
        likelihood: String(editing.likelihood),
        impact: String(editing.impact),
        status: editing.status,
        ownerEmail: editing.owner?.email || "",
        mitigation: editing.mitigation || "",
        reviewDate: editing.reviewDate ? editing.reviewDate.slice(0, 10) : "",
      });
    } else {
      setForm({
        title: "",
        description: "",
        category: "OPERATIONAL",
        likelihood: "3",
        impact: "3",
        status: "OPEN",
        ownerEmail: "",
        mitigation: "",
        reviewDate: "",
      });
    }
  }, [open, editing]);

  const submit = async () => {
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        title: form.title,
        description: form.description || undefined,
        category: form.category,
        likelihood: Number(form.likelihood),
        impact: Number(form.impact),
        ownerEmail: form.ownerEmail.trim() || undefined,
        mitigation: form.mitigation || undefined,
        reviewDate: form.reviewDate || undefined,
      };
      if (editing) {
        payload.status = form.status;
        await auditGovService.updateRisk(editing.id, payload);
        toast.success("Risk updated");
      } else {
        await auditGovService.createRisk(payload);
        toast.success("Risk added to register");
      }
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${editing.riskNumber}` : "New Risk"}</DialogTitle>
          <DialogDescription>
            Likelihood and impact run from 1 (low) to 5 (high); score and rating are calculated automatically.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div>
            <Label>Title *</Label>
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Category</Label>
              <Select value={form.category} onValueChange={(v) => setForm({ ...form, category: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RISK_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {editing && (
              <div>
                <Label>Status</Label>
                <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RISK_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Likelihood (1–5)</Label>
              <Select value={form.likelihood} onValueChange={(v) => setForm({ ...form, likelihood: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["1", "2", "3", "4", "5"].map((n) => (
                    <SelectItem key={n} value={n}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Impact (1–5)</Label>
              <Select value={form.impact} onValueChange={(v) => setForm({ ...form, impact: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["1", "2", "3", "4", "5"].map((n) => (
                    <SelectItem key={n} value={n}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Owner Email</Label>
              <Input
                type="email"
                placeholder="owner@company.com"
                value={form.ownerEmail}
                onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })}
              />
            </div>
            <div>
              <Label>Review Date</Label>
              <Input
                type="date"
                value={form.reviewDate}
                onChange={(e) => setForm({ ...form, reviewDate: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label>Description</Label>
            <Textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>
          <div>
            <Label>Mitigation Plan</Label>
            <Textarea
              value={form.mitigation}
              onChange={(e) => setForm({ ...form, mitigation: e.target.value })}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {editing ? "Save Changes" : "Create Risk"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
