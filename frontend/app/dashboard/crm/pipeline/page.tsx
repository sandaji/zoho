"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Briefcase,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Target,
  TrendingUp,
  UserPlus,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { useHasPermission } from "@/hooks/use-permissions";
import {
  LEAD_SOURCES,
  LEAD_STATUSES,
  LEAD_STATUS_BADGE,
  OPPORTUNITY_STAGES,
  STAGE_BADGE,
  crmService,
  type CrmDashboardData,
  type CrmLead,
  type CrmOpportunity,
  type CrmTarget,
  type CrmTask,
  type CrmTerritory,
} from "@/lib/crm.service";

const fmtMoney = (n: number) =>
  new Intl.NumberFormat("en-KE", { maximumFractionDigits: 0 }).format(n || 0);

const fmtDate = (d?: string | null) =>
  d ? new Date(d).toLocaleDateString("en-KE", { year: "numeric", month: "short", day: "numeric" }) : "—";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

export default function CrmPipelinePage() {
  const { hasPermission } = useHasPermission();
  const canManage = hasPermission("crm.pipeline.manage");
  const canManageTerritory = hasPermission("crm.territory.manage");
  const canManageTargets = hasPermission("crm.target.manage");

  const [loading, setLoading] = useState(true);
  const [dashboard, setDashboard] = useState<CrmDashboardData | null>(null);
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [opps, setOpps] = useState<CrmOpportunity[]>([]);
  const [tasks, setTasks] = useState<CrmTask[]>([]);
  const [territories, setTerritories] = useState<CrmTerritory[]>([]);
  const [targets, setTargets] = useState<CrmTarget[]>([]);

  // Filters
  const [leadStatus, setLeadStatus] = useState("ALL");
  const [leadSearch, setLeadSearch] = useState("");
  const [oppStage, setOppStage] = useState("ALL");
  const [oppSearch, setOppSearch] = useState("");
  const [taskFilter, setTaskFilter] = useState<"OPEN" | "OVERDUE" | "ALL">("OPEN");

  // Dialogs
  const [newLeadOpen, setNewLeadOpen] = useState(false);
  const [newOppOpen, setNewOppOpen] = useState(false);
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [newTerritoryOpen, setNewTerritoryOpen] = useState(false);
  const [lostDialog, setLostDialog] = useState<{ opp: CrmOpportunity; reason: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dashRes, leadsRes, oppsRes, tasksRes, terrRes, targetRes] = await Promise.all([
        crmService.dashboard(),
        crmService.listLeads({ status: leadStatus, search: leadSearch || undefined, limit: 100 }),
        crmService.listOpportunities({ stage: oppStage, search: oppSearch || undefined }),
        crmService.listTasks(
          taskFilter === "OVERDUE"
            ? { overdue: true }
            : taskFilter === "OPEN"
              ? { status: "OPEN" }
              : {},
        ),
        crmService.listTerritories(),
        crmService.listTargets(),
      ]);
      setDashboard(dashRes);
      setLeads(leadsRes.data);
      setOpps(oppsRes);
      setTasks(tasksRes);
      setTerritories(terrRes);
      setTargets(targetRes);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [leadStatus, leadSearch, oppStage, oppSearch, taskFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleConvertLead = async (lead: CrmLead) => {
    try {
      const res = await crmService.convertLead(lead.id);
      toast.success(
        res.linkedExisting
          ? `Lead linked to existing customer "${res.customer.name}"`
          : `Converted to customer "${res.customer.name}"`,
      );
      loadAll();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleLeadStatus = async (lead: CrmLead, status: string) => {
    try {
      await crmService.updateLead(lead.id, { status });
      toast.success(`Lead marked ${status}`);
      loadAll();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleMoveStage = async (opp: CrmOpportunity, stage: string) => {
    if (stage === "LOST") {
      setLostDialog({ opp, reason: "" });
      return;
    }
    try {
      await crmService.moveStage(opp.id, stage);
      toast.success(`Deal moved to ${stage}`);
      loadAll();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleConfirmLost = async () => {
    if (!lostDialog) return;
    if (!lostDialog.reason.trim()) {
      toast.error("Please enter a lost reason");
      return;
    }
    try {
      await crmService.moveStage(lostDialog.opp.id, "LOST", lostDialog.reason.trim());
      toast.success("Opportunity marked LOST");
      setLostDialog(null);
      loadAll();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleTaskStatus = async (task: CrmTask, status: "OPEN" | "DONE" | "CANCELLED") => {
    try {
      await crmService.setTaskStatus(task.id, status);
      toast.success(`Task marked ${status}`);
      loadAll();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Sales Pipeline</h2>
          <p className="text-sm text-muted-foreground">
            Track leads, opportunities, follow-ups, territories, and targets.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={loadAll} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {canManage && (
            <>
              <Button size="sm" variant="outline" onClick={() => setNewLeadOpen(true)}>
                <UserPlus className="mr-2 h-4 w-4" />
                New Lead
              </Button>
              <Button size="sm" onClick={() => setNewOppOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                New Opportunity
              </Button>
            </>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Open Pipeline</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold">KES {fmtMoney(dashboard?.openValue ?? 0)}</div>
            <p className="text-xs text-muted-foreground">
              Weighted: KES {fmtMoney(dashboard?.weightedValue ?? 0)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Won This Month</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
              KES {fmtMoney(dashboard?.wonThisMonth.value ?? 0)}
            </div>
            <p className="text-xs text-muted-foreground">
              {dashboard?.wonThisMonth.count ?? 0} deals closed
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Win Rate</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold">{dashboard?.winRate ?? 0}%</div>
            <p className="text-xs text-muted-foreground">
              {dashboard?.won.count ?? 0} won total
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Leads</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold">{dashboard?.leads.total ?? 0}</div>
            <p className="text-xs text-muted-foreground">
              Conversion: {dashboard?.leads.conversionRate ?? 0}%
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">My Tasks</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold">{dashboard?.myTasks.open ?? 0}</div>
            <p
              className={`text-xs ${
                (dashboard?.myTasks.overdue ?? 0) > 0
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-muted-foreground"
              }`}
            >
              {dashboard?.myTasks.overdue ?? 0} overdue · {dashboard?.myTasks.dueToday ?? 0} due today
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Main Tabs */}
      <Tabs defaultValue="opportunities" className="space-y-4">
        <TabsList>
          <TabsTrigger value="opportunities">
            <Briefcase className="mr-2 h-4 w-4" />
            Opportunities ({opps.length})
          </TabsTrigger>
          <TabsTrigger value="leads">
            <UserPlus className="mr-2 h-4 w-4" />
            Leads ({leads.length})
          </TabsTrigger>
          <TabsTrigger value="tasks">
            <Clock className="mr-2 h-4 w-4" />
            Follow-ups ({tasks.length})
          </TabsTrigger>
          <TabsTrigger value="territories">
            <MapPin className="mr-2 h-4 w-4" />
            Territories ({territories.length})
          </TabsTrigger>
          <TabsTrigger value="targets">
            <Target className="mr-2 h-4 w-4" />
            Targets ({targets.length})
          </TabsTrigger>
        </TabsList>

        {/* Opportunities Tab */}
        <TabsContent value="opportunities" className="space-y-4">
          {dashboard && (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {dashboard.pipeline.map((p) => (
                <Card key={p.stage} className="bg-muted/30">
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">{p.stage}</span>
                      <Badge variant="outline">{p.count}</Badge>
                    </div>
                    <div className="mt-1 text-lg font-semibold">KES {fmtMoney(p.value)}</div>
                    <div className="text-xs text-muted-foreground">
                      Weighted: KES {fmtMoney(p.weighted)}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search opportunities…"
                className="pl-9"
                value={oppSearch}
                onChange={(e) => setOppSearch(e.target.value)}
              />
            </div>
            <Select value={oppStage} onValueChange={setOppStage}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Stage" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Stages</SelectItem>
                {OPPORTUNITY_STAGES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Deal</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead className="text-right">Value</TableHead>
                  <TableHead>Expected Close</TableHead>
                  <TableHead>Owner</TableHead>
                  {canManage && <TableHead className="text-right">Move Stage</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {opps.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={canManage ? 7 : 6} className="py-8 text-center text-muted-foreground">
                      No opportunities found.
                    </TableCell>
                  </TableRow>
                ) : (
                  opps.map((o) => {
                    const closed = o.stage === "WON" || o.stage === "LOST";
                    return (
                      <TableRow key={o.id}>
                        <TableCell>
                          <div className="font-medium">{o.title}</div>
                          <div className="text-xs text-muted-foreground">{o.opportunityNumber}</div>
                        </TableCell>
                        <TableCell>{o.customerName}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className={STAGE_BADGE[o.stage] ?? ""}>
                            {o.stage} ({o.probability}%)
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right font-medium">KES {fmtMoney(o.value)}</TableCell>
                        <TableCell>{fmtDate(o.expectedCloseDate)}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {o.owner?.name || o.owner?.email || "—"}
                        </TableCell>
                        {canManage && (
                          <TableCell className="text-right">
                            {closed ? (
                              <span className="text-xs text-muted-foreground">Closed</span>
                            ) : (
                              <Select value={o.stage} onValueChange={(v) => handleMoveStage(o, v)}>
                                <SelectTrigger className="ml-auto h-8 w-[140px]">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {OPPORTUNITY_STAGES.map((s) => (
                                    <SelectItem key={s} value={s}>
                                      {s}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* Leads Tab */}
        <TabsContent value="leads" className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search leads by name, company, email, phone…"
                className="pl-9"
                value={leadSearch}
                onChange={(e) => setLeadSearch(e.target.value)}
              />
            </div>
            <Select value={leadStatus} onValueChange={setLeadStatus}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Statuses</SelectItem>
                {LEAD_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Lead</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Territory</TableHead>
                  {canManage && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {leads.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={canManage ? 6 : 5} className="py-8 text-center text-muted-foreground">
                      No leads found.
                    </TableCell>
                  </TableRow>
                ) : (
                  leads.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell>
                        <div className="font-medium">{l.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {l.leadNumber}
                          {l.company ? ` · ${l.company}` : ""}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">
                        <div>{l.email || "—"}</div>
                        <div className="text-xs text-muted-foreground">{l.phone || ""}</div>
                      </TableCell>
                      <TableCell className="text-xs">{l.source.replaceAll("_", " ")}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={LEAD_STATUS_BADGE[l.status] ?? ""}>
                          {l.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {l.territory?.name || "—"}
                      </TableCell>
                      {canManage && (
                        <TableCell className="text-right">
                          {l.status === "CONVERTED" ? (
                            <span className="text-xs text-muted-foreground">Converted</span>
                          ) : (
                            <div className="flex justify-end gap-2">
                              {l.status !== "QUALIFIED" && l.status !== "UNQUALIFIED" && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleLeadStatus(l, "QUALIFIED")}
                                >
                                  Qualify
                                </Button>
                              )}
                              {l.status !== "UNQUALIFIED" && (
                                <Button size="sm" onClick={() => handleConvertLead(l)}>
                                  Convert
                                </Button>
                              )}
                            </div>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* Follow-up Tasks Tab */}
        <TabsContent value="tasks" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              {(["OPEN", "OVERDUE", "ALL"] as const).map((f) => (
                <Button
                  key={f}
                  size="sm"
                  variant={taskFilter === f ? "default" : "outline"}
                  onClick={() => setTaskFilter(f)}
                >
                  {f}
                </Button>
              ))}
            </div>
            {canManage && (
              <Button size="sm" onClick={() => setNewTaskOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                New Follow-up
              </Button>
            )}
          </div>

          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Task</TableHead>
                  <TableHead>Due Date</TableHead>
                  <TableHead>Assignee</TableHead>
                  <TableHead>Status</TableHead>
                  {canManage && <TableHead className="text-right">Action</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {tasks.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={canManage ? 5 : 4} className="py-8 text-center text-muted-foreground">
                      No follow-up tasks found.
                    </TableCell>
                  </TableRow>
                ) : (
                  tasks.map((t) => {
                    const isOverdue = t.status === "OPEN" && new Date(t.dueDate) < new Date();
                    return (
                      <TableRow key={t.id}>
                        <TableCell>
                          <div className="font-medium">{t.title}</div>
                          {t.notes && <div className="text-xs text-muted-foreground">{t.notes}</div>}
                        </TableCell>
                        <TableCell className={isOverdue ? "text-rose-600 dark:text-rose-400 font-medium" : ""}>
                          {fmtDate(t.dueDate)}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {t.assignedTo?.name || t.assignedTo?.email || "—"}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{t.status}</Badge>
                        </TableCell>
                        {canManage && (
                          <TableCell className="text-right">
                            {t.status === "OPEN" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleTaskStatus(t, "DONE")}
                              >
                                <CheckCircle2 className="mr-1 h-4 w-4" />
                                Done
                              </Button>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* Territories Tab */}
        <TabsContent value="territories" className="space-y-4">
          <div className="flex justify-end">
            {canManageTerritory && (
              <Button size="sm" onClick={() => setNewTerritoryOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                New Territory
              </Button>
            )}
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {territories.length === 0 ? (
              <Card className="col-span-full">
                <CardContent className="py-8 text-center text-muted-foreground">
                  No territories configured yet.
                </CardContent>
              </Card>
            ) : (
              territories.map((t) => (
                <Card key={t.id}>
                  <CardHeader>
                    <CardTitle className="text-base">{t.name}</CardTitle>
                    <CardDescription>{t.description || "No description"}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Badge variant="outline">{t.memberCount} member(s)</Badge>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </TabsContent>

        {/* Targets Tab */}
        <TabsContent value="targets" className="space-y-4">
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Salesperson</TableHead>
                  <TableHead>Period</TableHead>
                  <TableHead className="text-right">Target</TableHead>
                  <TableHead className="text-right">Achieved</TableHead>
                  <TableHead className="text-right">Progress</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {targets.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                      No sales targets set yet.{canManageTargets ? "" : " Ask a sales manager to assign one."}
                    </TableCell>
                  </TableRow>
                ) : (
                  targets.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="font-medium">
                        {t.user?.name || t.user?.email || "—"}
                        {t.territory && (
                          <div className="text-xs text-muted-foreground">{t.territory.name}</div>
                        )}
                      </TableCell>
                      <TableCell className="text-sm">
                        {fmtDate(t.periodStart)} – {fmtDate(t.periodEnd)}
                      </TableCell>
                      <TableCell className="text-right">KES {fmtMoney(t.targetAmount)}</TableCell>
                      <TableCell className="text-right">
                        KES {fmtMoney(t.achieved)}
                        <div className="text-xs text-muted-foreground">{t.dealsWon} deal(s)</div>
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge variant="outline" className="gap-1">
                          <TrendingUp className="h-3 w-3" />
                          {t.percent}%
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Create Lead Dialog */}
      <CreateLeadDialog
        open={newLeadOpen}
        onOpenChange={setNewLeadOpen}
        territories={territories}
        onCreated={loadAll}
      />

      {/* Create Opportunity Dialog */}
      <CreateOppDialog
        open={newOppOpen}
        onOpenChange={setNewOppOpen}
        territories={territories}
        onCreated={loadAll}
      />

      {/* Create Task Dialog */}
      <CreateTaskDialog
        open={newTaskOpen}
        onOpenChange={setNewTaskOpen}
        onCreated={loadAll}
      />

      {/* Create Territory Dialog */}
      <CreateTerritoryDialog
        open={newTerritoryOpen}
        onOpenChange={setNewTerritoryOpen}
        onCreated={loadAll}
      />

      {/* Lost Reason Dialog */}
      <Dialog open={!!lostDialog} onOpenChange={(o) => !o && setLostDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark Opportunity Lost</DialogTitle>
            <DialogDescription>
              State why &ldquo;{lostDialog?.opp.title}&rdquo; was lost.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            placeholder="Reason (e.g. price, competitor, timing)…"
            value={lostDialog?.reason ?? ""}
            onChange={(e) =>
              setLostDialog((prev) => (prev ? { ...prev, reason: e.target.value } : null))
            }
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setLostDialog(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleConfirmLost}>
              Mark Lost
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CreateLeadDialog({
  open,
  onOpenChange,
  territories,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  territories: CrmTerritory[];
  onCreated: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: "",
    company: "",
    email: "",
    phone: "",
    source: "WALK_IN",
    territoryId: "",
    notes: "",
  });

  const submit = async () => {
    setBusy(true);
    try {
      await crmService.createLead({
        ...form,
        territoryId: form.territoryId || undefined,
      });
      toast.success("Lead created");
      setForm({ name: "", company: "", email: "", phone: "", source: "WALK_IN", territoryId: "", notes: "" });
      onOpenChange(false);
      onCreated();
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
          <DialogTitle>New Lead</DialogTitle>
          <DialogDescription>Capture a new prospect (provide at least an email or phone).</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Name *</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <Label>Company</Label>
              <Input value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Email</Label>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <Label>Phone</Label>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Source</Label>
              <Select value={form.source} onValueChange={(v) => setForm({ ...form, source: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LEAD_SOURCES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s.replaceAll("_", " ")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Territory</Label>
              <Select
                value={form.territoryId || "NONE"}
                onValueChange={(v) => setForm({ ...form, territoryId: v === "NONE" ? "" : v })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="None" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">None</SelectItem>
                  {territories.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <Label>Notes</Label>
            <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Create Lead
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreateOppDialog({
  open,
  onOpenChange,
  territories,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  territories: CrmTerritory[];
  onCreated: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    title: "",
    customerName: "",
    value: "",
    expectedCloseDate: "",
    territoryId: "",
    notes: "",
  });

  const submit = async () => {
    setBusy(true);
    try {
      await crmService.createOpportunity({
        title: form.title,
        customerName: form.customerName,
        value: form.value ? Number(form.value) : 0,
        expectedCloseDate: form.expectedCloseDate || undefined,
        territoryId: form.territoryId || undefined,
        notes: form.notes || undefined,
      });
      toast.success("Opportunity created");
      setForm({ title: "", customerName: "", value: "", expectedCloseDate: "", territoryId: "", notes: "" });
      onOpenChange(false);
      onCreated();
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
          <DialogTitle>New Opportunity</DialogTitle>
          <DialogDescription>Add a deal to the sales pipeline.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div>
            <Label>Deal Title *</Label>
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div>
            <Label>Customer / Account Name *</Label>
            <Input
              value={form.customerName}
              onChange={(e) => setForm({ ...form, customerName: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Estimated Value (KES)</Label>
              <Input
                type="number"
                min="0"
                value={form.value}
                onChange={(e) => setForm({ ...form, value: e.target.value })}
              />
            </div>
            <div>
              <Label>Expected Close Date</Label>
              <Input
                type="date"
                value={form.expectedCloseDate}
                onChange={(e) => setForm({ ...form, expectedCloseDate: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label>Territory</Label>
            <Select
              value={form.territoryId || "NONE"}
              onValueChange={(v) => setForm({ ...form, territoryId: v === "NONE" ? "" : v })}
            >
              <SelectTrigger>
                <SelectValue placeholder="None" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NONE">None</SelectItem>
                {territories.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Notes</Label>
            <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Create Opportunity
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreateTaskDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ title: "", dueDate: "", notes: "" });

  const submit = async () => {
    setBusy(true);
    try {
      await crmService.createTask({
        title: form.title,
        dueDate: form.dueDate,
        notes: form.notes || undefined,
      });
      toast.success("Follow-up task created");
      setForm({ title: "", dueDate: "", notes: "" });
      onOpenChange(false);
      onCreated();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New Follow-up Task</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div>
            <Label>Title *</Label>
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div>
            <Label>Due Date *</Label>
            <Input
              type="date"
              value={form.dueDate}
              onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
            />
          </div>
          <div>
            <Label>Notes</Label>
            <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Create Task
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreateTerritoryDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", description: "" });

  const submit = async () => {
    setBusy(true);
    try {
      await crmService.createTerritory({
        name: form.name,
        description: form.description || undefined,
      });
      toast.success("Territory created");
      setForm({ name: "", description: "" });
      onOpenChange(false);
      onCreated();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New Territory</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div>
            <Label>Name *</Label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <Label>Description</Label>
            <Textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Create Territory
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
