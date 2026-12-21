/**
 * CRM Pipeline client — leads, opportunities, follow-up tasks, territories & targets.
 * Maps to /v1/crm routes in backend/src/modules/crm/crm.routes.ts.
 */
import { apiClient } from "./api-client";

export const LEAD_STATUSES = [
  "NEW",
  "CONTACTED",
  "QUALIFIED",
  "UNQUALIFIED",
  "CONVERTED",
] as const;

export const LEAD_SOURCES = [
  "WALK_IN",
  "REFERRAL",
  "WEBSITE",
  "SOCIAL_MEDIA",
  "PHONE",
  "EVENT",
  "CAMPAIGN",
  "OTHER",
] as const;

export const OPEN_STAGES = [
  "PROSPECTING",
  "QUALIFICATION",
  "PROPOSAL",
  "NEGOTIATION",
] as const;

export const OPPORTUNITY_STAGES = [...OPEN_STAGES, "WON", "LOST"] as const;

export type PersonRef = { id: string; name?: string | null; email: string } | null;
export type TerritoryRef = { id: string; name: string } | null;

export interface CrmLead {
  id: string;
  leadNumber: string;
  name: string;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  source: string;
  status: string;
  notes?: string | null;
  customerId?: string | null;
  convertedAt?: string | null;
  ownerId: string;
  owner?: PersonRef;
  territoryId?: string | null;
  territory?: TerritoryRef;
  createdAt: string;
}

export interface CrmOpportunity {
  id: string;
  opportunityNumber: string;
  title: string;
  leadId?: string | null;
  customerId?: string | null;
  customerName: string;
  value: number;
  probability: number;
  stage: string;
  expectedCloseDate?: string | null;
  closedAt?: string | null;
  lostReason?: string | null;
  notes?: string | null;
  ownerId: string;
  owner?: PersonRef;
  territoryId?: string | null;
  territory?: TerritoryRef;
  document?: {
    id: string;
    type: string;
    status: string;
    number: string;
    total: number;
    paymentStatus: string | null;
  } | null;
  updatedAt: string;
}

export interface CrmTask {
  id: string;
  title: string;
  notes?: string | null;
  dueDate: string;
  status: "OPEN" | "DONE" | "CANCELLED" | string;
  leadId?: string | null;
  opportunityId?: string | null;
  customerId?: string | null;
  assignedToId: string;
  assignedTo?: PersonRef;
  createdBy?: PersonRef;
  completedAt?: string | null;
}

export interface CrmTerritory {
  id: string;
  name: string;
  description?: string | null;
  branchId?: string | null;
  isActive: boolean;
  memberCount: number;
}

export interface CrmTarget {
  id: string;
  userId: string;
  user?: PersonRef;
  territoryId?: string | null;
  territory?: TerritoryRef;
  periodStart: string;
  periodEnd: string;
  targetAmount: number;
  achieved: number;
  dealsWon: number;
  percent: number;
}

export interface CrmDashboardData {
  leads: {
    total: number;
    byStatus: Record<string, number>;
    conversionRate: number;
  };
  pipeline: { stage: string; count: number; value: number; weighted: number }[];
  openValue: number;
  weightedValue: number;
  won: { count: number; value: number };
  wonThisMonth: { count: number; value: number };
  winRate: number;
  myTasks: { open: number; overdue: number; dueToday: number };
  territories: {
    id: string;
    name: string;
    openValue: number;
    wonValue: number;
    deals: number;
  }[];
  myTargets: CrmTarget[];
}

export interface PaginatedLeads {
  data: CrmLead[];
  total: number;
  limit: number;
  offset: number;
}

type Method = "GET" | "POST" | "PATCH" | "DELETE";

async function call<T>(path: string, method: Method, body?: unknown): Promise<T> {
  const res = await apiClient.request<T>(path, method as any, body);
  if (!res.success) {
    throw new Error(res.error?.message || "CRM request failed");
  }
  return res.data as T;
}

const qs = (o: Record<string, string | number | boolean | undefined>) => {
  const p = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => {
    if (v !== undefined && v !== "" && v !== "ALL") p.set(k, String(v));
  });
  const s = p.toString();
  return s ? `?${s}` : "";
};

export const crmService = {
  dashboard: () => call<CrmDashboardData>("/v1/crm/dashboard", "GET"),

  // Leads
  listLeads: (q: { status?: string; search?: string; territoryId?: string; limit?: number; offset?: number } = {}) =>
    call<PaginatedLeads>(`/v1/crm/leads${qs(q)}`, "GET"),
  createLead: (d: {
    name: string;
    company?: string;
    email?: string;
    phone?: string;
    address?: string;
    source?: string;
    notes?: string;
    territoryId?: string;
  }) => call<CrmLead>("/v1/crm/leads", "POST", d),
  updateLead: (id: string, d: Partial<{ status: string; notes: string; name: string; company: string }>) =>
    call<CrmLead>(`/v1/crm/leads/${id}`, "PATCH", d),
  convertLead: (id: string) =>
    call<{ lead: CrmLead; customer: { id: string; name: string }; linkedExisting: boolean }>(
      `/v1/crm/leads/${id}/convert`,
      "POST",
    ),

  // Opportunities
  listOpportunities: (q: { stage?: string; search?: string; open?: boolean; territoryId?: string } = {}) =>
    call<CrmOpportunity[]>(`/v1/crm/opportunities${qs(q)}`, "GET"),
  createOpportunity: (d: {
    title: string;
    leadId?: string;
    customerId?: string;
    customerName?: string;
    value?: number;
    expectedCloseDate?: string;
    territoryId?: string;
    notes?: string;
  }) => call<CrmOpportunity>("/v1/crm/opportunities", "POST", d),
  moveStage: (id: string, stage: string, lostReason?: string) =>
    call<CrmOpportunity>(`/v1/crm/opportunities/${id}/stage`, "POST", { stage, lostReason }),

  // Tasks
  listTasks: (q: { status?: string; mine?: boolean; overdue?: boolean } = {}) =>
    call<CrmTask[]>(`/v1/crm/tasks${qs(q)}`, "GET"),
  createTask: (d: {
    title: string;
    dueDate: string;
    notes?: string;
    leadId?: string;
    opportunityId?: string;
    assigneeEmail?: string;
  }) => call<CrmTask>("/v1/crm/tasks", "POST", d),
  setTaskStatus: (id: string, status: "OPEN" | "DONE" | "CANCELLED") =>
    call<CrmTask>(`/v1/crm/tasks/${id}/status`, "PATCH", { status }),

  // Territories
  listTerritories: () => call<CrmTerritory[]>("/v1/crm/territories", "GET"),
  createTerritory: (d: { name: string; description?: string }) =>
    call<CrmTerritory>("/v1/crm/territories", "POST", d),
  addTerritoryMember: (id: string, email: string) =>
    call<unknown>(`/v1/crm/territories/${id}/members`, "POST", { email }),

  // Sales Targets
  listTargets: (q: { current?: boolean } = {}) => call<CrmTarget[]>(`/v1/crm/targets${qs(q)}`, "GET"),
  setTarget: (d: {
    userEmail: string;
    territoryId?: string;
    periodStart: string;
    periodEnd: string;
    targetAmount: number;
  }) => call<CrmTarget>("/v1/crm/targets", "POST", d),
  deleteTarget: (id: string) => call<{ deleted: boolean }>(`/v1/crm/targets/${id}`, "DELETE"),
};

export const LEAD_STATUS_BADGE: Record<string, string> = {
  NEW: "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20",
  CONTACTED: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20",
  QUALIFIED: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
  UNQUALIFIED: "bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/20",
  CONVERTED: "bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20",
};

export const STAGE_BADGE: Record<string, string> = {
  PROSPECTING: "bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20",
  QUALIFICATION: "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20",
  PROPOSAL: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20",
  NEGOTIATION: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20",
  WON: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
  LOST: "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20",
};
