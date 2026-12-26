"use client";
// frontend/app/dashboard/pos/transactions/page.tsx
// The POS home screen: a full-screen list of the signed-in salesman's
// transactions, with a Transactions menu to start a Sales Quotation or a
// Credit Note. Modelled on the TRONIC POS transactions screen.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  Download,
  FolderOpen,
  Loader2,
  LogOut,
  Printer,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { authFetch } from "@/lib/api-client";
import { getApiUrl, API_ENDPOINTS } from "@/lib/api-config";
import { getAuthHeadersWithToken } from "@/lib/api-utils";
import { cn, formatCurrency, safeFormatDate } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────────────────

type DocType = "ALL" | "DRAFT" | "QUOTE" | "INVOICE" | "CREDIT_NOTE";

interface TxDocument {
  id: string;
  documentId: string;
  type: string;
  status: string;
  issueDate: string;
  total: number;
  balance: number;
  notes?: string | null;
  /** Set while accounts or a manager still have to approve this document. */
  pendingApproval?: { label: string; instanceNumber?: string } | null;
  customer?: { id: string; name: string; phone?: string | null } | null;
  // Not every backend response includes these; the columns show "-" without them
  createdBy?: { id?: string; name?: string | null } | null;
}

type SortKey =
  | "documentId"
  | "issueDate"
  | "customer"
  | "mobile"
  | "type"
  | "status"
  | "total"
  | "balance"
  | "remarks"
  | "createdBy";

const TYPE_LABELS: Record<DocType, string> = {
  ALL: "All Transactions",
  QUOTE: "Sales Quotations",
  DRAFT: "Sales Drafts",
  INVOICE: "Sales Invoices",
  CREDIT_NOTE: "Credit Notes",
};

const COLUMNS: { key: SortKey; label: string; align?: "right"; className?: string }[] = [
  { key: "documentId", label: "Ref. # (S/N)" },
  { key: "issueDate", label: "Date" },
  { key: "customer", label: "Customer" },
  { key: "mobile", label: "Mobile #" },
  { key: "type", label: "Type" },
  { key: "status", label: "Status" },
  { key: "total", label: "Amount", align: "right" },
  { key: "balance", label: "Balance", align: "right" },
  { key: "remarks", label: "Remarks" },
  { key: "createdBy", label: "Invoiced By" },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Turns a stored code such as CREDIT_NOTE into "Credit note". */
function label(code: string): string {
  if (code === "QUOTE") return "Quotation";
  const text = (code ?? "").replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function isEditable(doc: TxDocument): boolean {
  return (
    (doc.type === "DRAFT" || (doc.type === "QUOTE" && doc.status !== "CONVERTED")) &&
    doc.status !== "VOID"
  );
}

function sortValue(doc: TxDocument, key: SortKey): string | number {
  switch (key) {
    case "documentId":
      return doc.documentId;
    case "issueDate":
      return new Date(doc.issueDate).getTime() || 0;
    case "customer":
      return doc.customer?.name?.toLowerCase() ?? "counter customer";
    case "mobile":
      return doc.customer?.phone ?? "";
    case "type":
      return doc.type;
    case "status":
      return doc.status;
    case "total":
      return Number(doc.total) || 0;
    case "balance":
      return Number(doc.balance) || 0;
    case "remarks":
      return doc.notes?.toLowerCase() ?? "";
    case "createdBy":
      return doc.createdBy?.name?.toLowerCase() ?? "";
  }
}

function csvCell(value: string | number): string {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function PosTransactionsPage() {
  const router = useRouter();
  const { user, token, isAuthenticated, isLoading, logout } = useAuth();
  const { toast } = useToast();

  const [docType, setDocType] = useState<DocType>("ALL");
  const [fromDate, setFromDate] = useState(todayISO());
  const [toDate, setToDate] = useState(todayISO());
  const [showCancelled, setShowCancelled] = useState(false);
  const [counterOnly, setCounterOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [userFilter, setUserFilter] = useState("ALL");
  const [documents, setDocuments] = useState<TxDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({
    key: "issueDate",
    dir: "desc",
  });
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.push("/auth/pos-login");
  }, [isAuthenticated, isLoading, router]);

  const branchId = user?.branchId ?? null;

  // The overview account sees every salesman's transactions but cannot change anything
  const roles: string[] = [
    ...(((user as any)?.roles as string[] | undefined) ?? []),
    ...(user?.role ? [String(user.role)] : []),
  ];
  const isOverview = roles.includes("sales_manager") || roles.includes("admin");

  const fetchDocuments = useCallback(async () => {
    if (!token || !branchId) return;
    setLoading(true);
    setLoadError(false);
    try {
      const params = new URLSearchParams({ branchId });
      // A salesman only ever sees their own transactions
      if (!isOverview) params.set("salespersonOnly", "true");
      params.set("limit", "500");
      if (docType !== "ALL") params.set("type", docType);
      if (fromDate) params.set("startDate", fromDate);
      if (toDate) params.set("endDate", toDate);

      const res = await authFetch(`${getApiUrl(API_ENDPOINTS.SALES_DOCUMENTS)}?${params}`, {
        headers: getAuthHeadersWithToken(token),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast(json.error?.message || json.message || "Failed to load transactions", "error");
        setLoadError(true);
        setDocuments([]);
        return;
      }
      const raw = json.data;
      setDocuments(Array.isArray(raw) ? raw : (raw?.data ?? []));
      setSelectedId(null);
    } catch {
      toast("Failed to load transactions", "error");
      setLoadError(true);
      setDocuments([]);
    } finally {
      setLoading(false);
    }
  }, [token, branchId, docType, fromDate, toDate, isOverview, toast]);

  useEffect(() => {
    void fetchDocuments();
  }, [fetchDocuments]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = documents.filter((d) => {
      if (!showCancelled && d.status === "VOID") return false;
      if (counterOnly && d.customer) return false;
      if (userFilter !== "ALL" && d.createdBy?.id !== userFilter) return false;
      if (!q) return true;
      return (
        d.documentId.toLowerCase().includes(q) ||
        (d.customer?.name ?? "").toLowerCase().includes(q) ||
        (d.customer?.phone ?? "").toLowerCase().includes(q)
      );
    });
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const av = sortValue(a, sort.key);
      const bv = sortValue(b, sort.key);
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    });
  }, [documents, search, showCancelled, counterOnly, userFilter, sort]);

  // Salesmen who appear in the loaded transactions (for the overview account's User filter)
  const salesmanOptions = useMemo(() => {
    const byId = new Map<string, string>();
    for (const d of documents) {
      if (d.createdBy?.id) byId.set(d.createdBy.id, d.createdBy.name || "Unknown");
    }
    return [...byId.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [documents]);

  const selected = rows.find((d) => d.id === selectedId) ?? null;
  const totalAmount = rows.reduce((sum, d) => sum + (Number(d.total) || 0), 0);

  function toggleSort(key: SortKey) {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "total" || key === "balance" || key === "issueDate" ? "desc" : "asc" },
    );
  }

  function openDocument(doc: TxDocument) {
    if (isEditable(doc) && !isOverview) {
      router.push(`/dashboard/pos?edit=${doc.id}`);
    } else if (doc.type === "INVOICE") {
      router.push(`/dashboard/pos/documents/${doc.id}`);
    } else {
      router.push(`/dashboard/pos/sales/${doc.id}`);
    }
  }

  function printDocument(doc: TxDocument) {
    router.push(`/dashboard/pos/sales/${doc.id}?print=true`);
  }

  function exportCsv() {
    if (!rows.length) {
      toast("Nothing to export", "warning");
      return;
    }
    const header = COLUMNS.map((c) => c.label);
    const lines = rows.map((d) =>
      [
        d.documentId,
        safeFormatDate(d.issueDate, { dateStyle: "short" }),
        d.customer?.name ?? "Counter Customer",
        d.customer?.phone ?? "",
        label(d.type),
        label(d.status),
        d.total,
        d.balance,
        d.notes ?? "",
        d.createdBy?.name ?? "",
      ]
        .map(csvCell)
        .join(","),
    );
    const csv = "\uFEFF" + [header.map(csvCell).join(","), ...lines].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `transactions-${fromDate || "all"}-${toDate || "all"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exit() {
    logout();
    router.push("/auth/pos-login");
  }

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-primary" />
      </div>
    );
  }
  if (!user) return null;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* ── Menu ── */}
      <div className="flex items-center gap-1 border-b bg-card px-3 py-1">
        {!isOverview && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm">
                Transactions <ChevronDown className="ml-1 h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => router.push("/dashboard/pos?new=quote")}>
                Sales Quotation
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => router.push("/dashboard/pos?view=credit_note")}>
                Credit Note
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {isOverview && (
          <Button variant="ghost" size="sm" onClick={() => router.push("/dashboard/pos/overview")}>
            Overview
          </Button>
        )}
      </div>

      {/* ── Header bar ── */}
      <div className="flex items-center justify-between bg-slate-900 px-5 py-3 text-white">
        <div>
          <h1 className="text-2xl font-extrabold tracking-wide">SWIFTPOS</h1>
          <p className="text-xs text-cyan-300">
            {user.name}
            {user.branch?.name ? `, ${user.branch.name}` : ""}
            {isOverview ? " (view only)" : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="text-white hover:bg-white/10 hover:text-white"
            onClick={() => void fetchDocuments()}
          >
            <RefreshCw className="mr-1.5 h-4 w-4" /> Refresh
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-white hover:bg-white/10 hover:text-white"
            onClick={exportCsv}
          >
            <Download className="mr-1.5 h-4 w-4" /> Export CSV
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-white hover:bg-white/10 hover:text-white"
            onClick={exit}
          >
            <LogOut className="mr-1.5 h-4 w-4" /> Exit
          </Button>
        </div>
      </div>

      {/* ── Filters ── */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-card px-4 py-3 text-sm">
        <Select value={docType} onValueChange={(v) => setDocType(v as DocType)}>
          <SelectTrigger className="h-9 w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(TYPE_LABELS) as DocType[]).map((t) => (
              <SelectItem key={t} value={t}>
                {TYPE_LABELS[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <label className="flex items-center gap-2">
          From
          <Input
            type="date"
            value={fromDate}
            max={toDate || undefined}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-9 w-40"
          />
        </label>
        <label className="flex items-center gap-2">
          To
          <Input
            type="date"
            value={toDate}
            min={fromDate || undefined}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 w-40"
          />
        </label>

        <div className="flex flex-col gap-1 text-xs">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={showCancelled}
              onChange={(e) => setShowCancelled(e.target.checked)}
            />
            Show Cancelled Transactions
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={counterOnly}
              onChange={(e) => setCounterOnly(e.target.checked)}
            />
            Show Counter Sales Only
          </label>
        </div>

        {isOverview && (
          <label className="flex items-center gap-2">
            User
            <Select value={userFilter} onValueChange={setUserFilter}>
              <SelectTrigger className="h-9 w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All salesmen</SelectItem>
                {salesmanOptions.map(([id, name]) => (
                  <SelectItem key={id} value={id}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        )}

        <label className="flex min-w-60 flex-1 items-center gap-2">
          Search
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ref. no., customer or mobile"
            className="h-9"
          />
        </label>
      </div>

      {/* ── Row actions ── */}
      <div className="flex items-center gap-2 bg-slate-900 px-4 py-2">
        <Button
          variant="ghost"
          size="sm"
          className="text-white hover:bg-white/10 hover:text-white disabled:opacity-40"
          disabled={!selected}
          onClick={() => selected && openDocument(selected)}
        >
          <FolderOpen className="mr-1.5 h-4 w-4" /> Open Transaction
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="text-white hover:bg-white/10 hover:text-white disabled:opacity-40"
          disabled={!selected}
          onClick={() => selected && printDocument(selected)}
        >
          <Printer className="mr-1.5 h-4 w-4" /> Print Transaction
        </Button>
      </div>

      {/* ── List ── */}
      <div className="flex-1 overflow-auto">
        {!branchId ? (
          <p className="p-8 text-center text-sm text-muted-foreground">
            This account has no branch, so there are no transactions to show.
          </p>
        ) : (
          <table className="w-full border-collapse text-sm">
            <thead className="sticky top-0 bg-muted">
              <tr>
                {COLUMNS.map((c) => (
                  <th
                    key={c.key}
                    aria-sort={sort.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                    className={cn(
                      "select-none whitespace-nowrap border-b px-3 py-2 font-semibold",
                      c.align === "right" ? "text-right" : "text-left",
                    )}
                  >
                    <button type="button" className="cursor-pointer font-semibold" onClick={() => toggleSort(c.key)}>
                      {c.label}
                      {sort.key === c.key && (sort.dir === "asc" ? " ▲" : " ▼")}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={COLUMNS.length} className="p-10 text-center">
                    <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
                  </td>
                </tr>
              ) : loadError ? (
                <tr>
                  <td colSpan={COLUMNS.length} className="p-10 text-center">
                    <p className="mb-3 text-muted-foreground">Couldn't load transactions</p>
                    <Button variant="outline" size="sm" onClick={() => void fetchDocuments()}>
                      Try again
                    </Button>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={COLUMNS.length} className="p-10 text-center text-muted-foreground">
                    No transactions found
                  </td>
                </tr>
              ) : (
                rows.map((d) => (
                  <tr
                    key={d.id}
                    onClick={() => setSelectedId(d.id)}
                    onDoubleClick={() => openDocument(d)}
                    tabIndex={0}
                    aria-selected={d.id === selectedId}
                    onFocus={() => setSelectedId(d.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") openDocument(d);
                    }}
                    className={cn(
                      "cursor-pointer border-b",
                      d.id === selectedId ? "bg-amber-200 dark:bg-amber-500/30" : "hover:bg-muted/60",
                      d.status === "VOID" && "text-muted-foreground line-through",
                    )}
                  >
                    <td className="whitespace-nowrap px-3 py-1.5 font-mono">{d.documentId}</td>
                    <td className="whitespace-nowrap px-3 py-1.5">
                      {safeFormatDate(d.issueDate, { dateStyle: "short" })}
                    </td>
                    <td className="px-3 py-1.5">{d.customer?.name ?? "Counter Customer"}</td>
                    <td className="px-3 py-1.5">{d.customer?.phone || "-"}</td>
                    <td className="px-3 py-1.5">{label(d.type)}</td>
                    <td className="px-3 py-1.5">
                      {d.pendingApproval ? (
                        <span
                          title={d.pendingApproval.instanceNumber}
                          className="whitespace-nowrap rounded border border-amber-400 bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 no-underline dark:bg-amber-500/20 dark:text-amber-200"
                        >
                          {d.pendingApproval.label}
                        </span>
                      ) : (
                        label(d.status)
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatCurrency(d.total)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatCurrency(d.balance)}</td>
                    <td className="px-3 py-1.5">{d.notes || "-"}</td>
                    <td className="px-3 py-1.5">{d.createdBy?.name || "-"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* ── Footer ── */}
      <div className="flex items-center justify-between border-t bg-card px-4 py-2 text-xs text-muted-foreground">
        <span>
          {rows.length} transaction{rows.length !== 1 ? "s" : ""}. Double-click a row or press Enter to open it.
        </span>
        <span className="font-medium text-foreground">Total {formatCurrency(totalAmount)}</span>
      </div>
    </div>
  );
}
