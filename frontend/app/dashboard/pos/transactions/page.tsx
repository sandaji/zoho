"use client";
// frontend/app/dashboard/pos/transactions/page.tsx
// Transaction register for salespeople and sales managers.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  CalendarDays,
  ChevronDown,
  Download,
  FolderOpen,
  Loader2,
  Printer,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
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
  | "type"
  | "status"
  | "total"
  | "balance"
  | "createdBy";

const TYPE_LABELS: Record<DocType, string> = {
  ALL: "All Transactions",
  QUOTE: "Sales Quotations",
  DRAFT: "Sales Drafts",
  INVOICE: "Sales Invoices",
  CREDIT_NOTE: "Credit Notes",
};

const COLUMNS: { key: SortKey; label: string; align?: "right" }[] = [
  { key: "documentId", label: "Reference" },
  { key: "issueDate", label: "Date" },
  { key: "customer", label: "Customer" },
  { key: "type", label: "Type" },
  { key: "status", label: "Status" },
  { key: "total", label: "Amount", align: "right" },
  { key: "balance", label: "Balance", align: "right" },
  { key: "createdBy", label: "Salesperson" },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Turns a stored code such as CREDIT_NOTE into "Credit note". */
function label(code: string): string {
  if (code === "QUOTE") return "Quotation";
  const text = (code ?? "").replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function dateToISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function todayISO(): string {
  return dateToISO(new Date());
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
    case "type":
      return doc.type;
    case "status":
      return doc.status;
    case "total":
      return Number(doc.total) || 0;
    case "balance":
      return Number(doc.balance) || 0;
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
  const { user, token, isAuthenticated, isLoading } = useAuth();
  const { toast } = useToast();

  const [docType, setDocType] = useState<DocType>("ALL");
  const [fromDate, setFromDate] = useState(todayISO());
  const [toDate, setToDate] = useState(todayISO());
  const [datePreset, setDatePreset] = useState("today");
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
    if (!token || (!branchId && !isOverview)) return;
    setLoading(true);
    setLoadError(false);
    try {
      const params = new URLSearchParams();
      if (branchId) params.set("branchId", branchId);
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
  const visibleColumns = COLUMNS.filter((column) => isOverview || column.key !== "createdBy");

  function applyDatePreset(preset: string) {
    const end = new Date();
    const start = new Date(end);
    if (preset === "7d") start.setDate(start.getDate() - 6);
    if (preset === "30d") start.setDate(start.getDate() - 29);
    setDatePreset(preset);
    setFromDate(dateToISO(start));
    setToDate(dateToISO(end));
  }

  function clearFilters() {
    setSearch("");
    setDocType("ALL");
    setUserFilter("ALL");
    setShowCancelled(false);
    setCounterOnly(false);
    applyDatePreset("today");
  }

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
    const header = [
      "Reference",
      "Date",
      "Customer",
      "Mobile #",
      "Type",
      "Status",
      "Amount",
      "Balance",
      "Remarks",
      "Salesperson",
    ];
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

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-primary" />
      </div>
    );
  }
  if (!user) return null;

  const hasActiveFilters =
    search.trim().length > 0 ||
    docType !== "ALL" ||
    datePreset !== "today" ||
    showCancelled ||
    counterOnly ||
    userFilter !== "ALL";
  const branchLabel = branchId
    ? user.branch?.name || "Selected branch"
    : isOverview
      ? "All branches"
      : "No branch assigned";

  return (
    <main className="min-h-[calc(100vh-7rem)] bg-background">
      <div className="mx-auto flex min-h-[calc(100vh-7rem)] w-full max-w-[1600px] flex-col px-4 sm:px-6 lg:px-8">
        <header className="flex flex-col gap-4 border-b border-border/50 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Transactions</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {branchLabel}{isOverview ? " · View only" : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {selected && (
              <>
                <Button variant="ghost" size="sm" onClick={() => openDocument(selected)}>
                  <FolderOpen /> Open
                </Button>
                <Button variant="ghost" size="sm" onClick={() => printDocument(selected)}>
                  <Printer /> Print
                </Button>
                <span className="mx-1 hidden h-5 w-px bg-border sm:block" aria-hidden="true" />
              </>
            )}
            <Button variant="ghost" size="sm" onClick={() => void fetchDocuments()} disabled={loading}>
              {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />} Refresh
            </Button>
            <Button variant="ghost" size="sm" onClick={exportCsv} disabled={rows.length === 0}>
              <Download /> Export CSV
            </Button>
            {!isOverview ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm">
                    New <ChevronDown className="size-3.5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => router.push("/dashboard/pos?new=quote")}>
                    Sales quotation
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => router.push("/dashboard/pos?view=credit_note")}>
                    Credit note
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => router.push("/dashboard/pos/overview")}>
                Overview
              </Button>
            )}
          </div>
        </header>

        <section aria-label="Transaction filters" className="flex flex-wrap items-center gap-2 border-b border-border/50 py-4">
          <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reference, customer or mobile"
              aria-label="Search transactions"
              className="h-9 border-0 bg-muted/50 pl-9 shadow-none focus-visible:ring-1"
            />
          </div>

          <Select value={docType} onValueChange={(value) => setDocType(value as DocType)}>
            <SelectTrigger aria-label="Transaction type" className="h-9 w-[170px] border-0 bg-muted/50 shadow-none">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(TYPE_LABELS) as DocType[]).map((type) => (
                <SelectItem key={type} value={type}>{TYPE_LABELS[type]}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={datePreset} onValueChange={applyDatePreset}>
            <SelectTrigger aria-label="Date range" className="h-9 w-[150px] border-0 bg-muted/50 shadow-none">
              <CalendarDays className="size-4 text-muted-foreground" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="today">Today</SelectItem>
              <SelectItem value="7d">Last 7 days</SelectItem>
              <SelectItem value="30d">Last 30 days</SelectItem>
              <SelectItem value="custom">Custom dates</SelectItem>
            </SelectContent>
          </Select>

          {datePreset === "custom" && (
            <div className="flex items-center gap-2">
              <Input
                type="date"
                value={fromDate}
                max={toDate || undefined}
                aria-label="From date"
                onChange={(event) => {
                  setDatePreset("custom");
                  setFromDate(event.target.value);
                }}
                className="h-9 w-[145px] border-0 bg-muted/50 shadow-none"
              />
              <span className="text-xs text-muted-foreground">to</span>
              <Input
                type="date"
                value={toDate}
                min={fromDate || undefined}
                aria-label="To date"
                onChange={(event) => {
                  setDatePreset("custom");
                  setToDate(event.target.value);
                }}
                className="h-9 w-[145px] border-0 bg-muted/50 shadow-none"
              />
            </div>
          )}

          {isOverview && (
            <Select value={userFilter} onValueChange={setUserFilter}>
              <SelectTrigger aria-label="Salesperson" className="h-9 w-[165px] border-0 bg-muted/50 shadow-none">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All salespeople</SelectItem>
                {salesmanOptions.map(([id, name]) => (
                  <SelectItem key={id} value={id}>{name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-9 px-2.5 text-muted-foreground">
                <SlidersHorizontal /> Filters
                {(showCancelled || counterOnly) && (
                  <span className="ml-1 rounded-full bg-primary/10 px-1.5 text-xs font-medium text-primary">
                    {[showCancelled, counterOnly].filter(Boolean).length}
                  </span>
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuCheckboxItem
                checked={showCancelled}
                onCheckedChange={(checked) => setShowCancelled(checked === true)}
              >
                Include cancelled transactions
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem
                checked={counterOnly}
                onCheckedChange={(checked) => setCounterOnly(checked === true)}
              >
                Counter sales only
              </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {hasActiveFilters && (
            <Button variant="link" size="sm" className="h-9 px-2 text-muted-foreground" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </section>

        <section aria-label="Transactions" className="min-h-0 flex-1 overflow-auto">
          {!branchId && !isOverview ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              This account has no assigned branch, so there are no transactions to show.
            </p>
          ) : (
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <thead className="sticky top-0 z-10 bg-background/95 backdrop-blur">
                <tr className="border-b border-border/70">
                  {visibleColumns.map((column) => {
                    const SortIcon = sort.key === column.key
                      ? sort.dir === "asc" ? ArrowUp : ArrowDown
                      : ArrowDownUp;
                    return (
                      <th
                        key={column.key}
                        aria-sort={sort.key === column.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                        className={cn(
                          "select-none whitespace-nowrap px-3 py-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground",
                          column.align === "right" ? "text-right" : "text-left",
                        )}
                      >
                        <button
                          type="button"
                          className={cn(
                            "inline-flex items-center gap-1.5 hover:text-foreground focus-visible:outline-none focus-visible:text-foreground",
                            column.align === "right" && "ml-auto",
                          )}
                          onClick={() => toggleSort(column.key)}
                        >
                          {column.label}
                          <SortIcon className="size-3.5 opacity-60" aria-hidden="true" />
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={visibleColumns.length} className="py-14 text-center">
                      <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />
                    </td>
                  </tr>
                ) : loadError ? (
                  <tr>
                    <td colSpan={visibleColumns.length} className="py-12 text-center">
                      <p className="mb-2 text-sm text-muted-foreground">Couldn't load transactions.</p>
                      <Button variant="link" size="sm" onClick={() => void fetchDocuments()}>Try again</Button>
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={visibleColumns.length} className="py-14 text-center">
                      <p className="text-sm text-muted-foreground">No transactions match these filters.</p>
                      {hasActiveFilters && (
                        <Button variant="link" size="sm" className="mt-1" onClick={clearFilters}>
                          Clear filters
                        </Button>
                      )}
                    </td>
                  </tr>
                ) : (
                  rows.map((document) => (
                    <tr
                      key={document.id}
                      onClick={() => setSelectedId(document.id)}
                      onDoubleClick={() => openDocument(document)}
                      tabIndex={0}
                      aria-selected={document.id === selectedId}
                      onFocus={() => setSelectedId(document.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") openDocument(document);
                      }}
                      className={cn(
                        "cursor-pointer border-b border-border/40 transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none",
                        document.id === selectedId && "bg-primary/5",
                        document.status === "VOID" && "text-muted-foreground",
                      )}
                    >
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-xs font-medium text-foreground">
                        {document.documentId}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                        {safeFormatDate(document.issueDate, { dateStyle: "short" })}
                      </td>
                      <td className="max-w-[260px] px-3 py-3">
                        <div className="truncate font-medium text-foreground">
                          {document.customer?.name ?? "Counter Customer"}
                        </div>
                        {document.customer?.phone && (
                          <div className="mt-0.5 text-xs text-muted-foreground">{document.customer.phone}</div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">{label(document.type)}</td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span
                          title={document.pendingApproval?.instanceNumber || undefined}
                          className={cn(
                            "inline-flex max-w-[190px] items-center truncate rounded-full px-2.5 py-1 text-xs font-medium no-underline",
                            document.pendingApproval
                              ? "bg-amber-100/80 text-amber-800 dark:bg-amber-400/10 dark:text-amber-300"
                              : document.status === "PAID"
                                ? "bg-emerald-100/70 text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-300"
                                : document.status === "VOID"
                                  ? "bg-muted text-muted-foreground"
                                  : "bg-muted/70 text-foreground/80",
                          )}
                        >
                          {document.pendingApproval?.label || label(document.status)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                        {formatCurrency(document.total)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                        <span className={Number(document.balance) > 0 ? "font-medium" : "text-muted-foreground"}>
                          {formatCurrency(document.balance)}
                        </span>
                      </td>
                      {isOverview && (
                        <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                          {document.createdBy?.name || "-"}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </section>

        <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/50 py-3 text-xs text-muted-foreground">
          <span>{rows.length} visible transaction{rows.length !== 1 ? "s" : ""}</span>
          <span className="font-medium text-foreground">
            Visible total <span className="ml-1 tabular-nums">{formatCurrency(totalAmount)}</span>
          </span>
        </footer>
      </div>
    </main>
  );
}
