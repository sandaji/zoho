"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { getApiUrl } from "@/lib/api-config";
import { getAuthHeadersWithToken } from "@/lib/api-utils";
import { cn, formatCurrency } from "@/lib/utils";
import { Plus, Search, Trash2, BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTable, createColumnHelper, type SortingState } from "@tanstack/react-table";
import { DataTableColumnHeader } from "@/components/ui/data-table-column-header";
import { tableFeaturesConfig, type AppTableFeatures } from "@/lib/table/table-features";
import { authFetch } from "@/lib/api-client";
import { PageShell } from "@/components/ui/page-shell";
import { plural } from "@/lib/plural";

interface JournalEntry {
  id: string;
  entry_no: string;
  entry_date: string;
  description: string;
  debit: number;
  credit: number;
  account?: { account_name: string; account_code: string };
  journal?: { name: string };
}

interface Journal {
  id: string;
  name: string;
  code: string;
}

interface Account {
  id: string;
  account_name: string;
  account_code: string;
  account_type: string;
}

interface JournalLine {
  accountId: string;
  debit: number;
  credit: number;
  description: string;
}

const emptyLine = (): JournalLine => ({ accountId: "", debit: 0, credit: 0, description: "" });

const newForm = () => ({
  date: format(new Date(), "yyyy-MM-dd"),
  description: "",
  journalId: "",
  lines: [emptyLine(), emptyLine()],
});

export default function GeneralLedgerPage() {
  const { token } = useAuth();
  const { toast } = useToast();

  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [journals, setJournals] = useState<Journal[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed load must not read as "no journal entries"
  const [loadError, setLoadError] = useState<string | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Account search state for autocomplete
  const [accountSearches, setAccountSearches] = useState<string[]>(["", ""]);
  const [accountDropdowns, setAccountDropdowns] = useState<boolean[]>([false, false]);

  const [formData, setFormData] = useState(newForm);

  const fetchMetadata = useCallback(async () => {
    if (!token) return;
    const headers = getAuthHeadersWithToken(token);
    try {
      const [jRes, aRes] = await Promise.all([
        authFetch(getApiUrl("/v1/finance/gl/journals"), { headers }),
        authFetch(getApiUrl("/v1/finance/accounts"), { headers }),
      ]);
      const [jData, aData] = await Promise.all([jRes.json(), aRes.json()]);
      const journalsOk = jData.status === "success";
      const accountsOk = Boolean(aData.success);
      if (journalsOk) setJournals(jData.data);
      if (accountsOk) setAccounts(aData.data);
      setMetaError(
        journalsOk && accountsOk
          ? null
          : "The journals or chart of accounts could not be loaded, so new entries cannot be posted.",
      );
    } catch (error) {
      console.error("Error fetching metadata:", error);
      setMetaError(
        "The journals or chart of accounts could not be loaded, so new entries cannot be posted.",
      );
    }
  }, [token]);

  const fetchEntries = useCallback(async () => {
    if (!token) return;
    try {
      setLoading(true);
      const res = await authFetch(getApiUrl("/v1/finance/gl/entries"), {
        headers: getAuthHeadersWithToken(token),
      });
      const data = await res.json();
      if (data.status === "success") {
        setEntries(Array.isArray(data.data) ? data.data : []);
        setLoadError(null);
      } else {
        setLoadError(data.message || "Failed to load journal entries");
      }
    } catch (error) {
      console.error("Error fetching GL entries:", error);
      setLoadError("Could not reach the server. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchEntries();
    fetchMetadata();
  }, [fetchEntries, fetchMetadata]);

  const resetForm = () => {
    setFormData(newForm());
    setAccountSearches(["", ""]);
    setAccountDropdowns([false, false]);
  };

  const handleAddLine = () => {
    setFormData((prev) => ({ ...prev, lines: [...prev.lines, emptyLine()] }));
    setAccountSearches((prev) => [...prev, ""]);
    setAccountDropdowns((prev) => [...prev, false]);
  };

  const handleRemoveLine = (index: number) => {
    setFormData((prev) => ({ ...prev, lines: prev.lines.filter((_, i) => i !== index) }));
    setAccountSearches((prev) => prev.filter((_, i) => i !== index));
    setAccountDropdowns((prev) => prev.filter((_, i) => i !== index));
  };

  const handleLineChange = (index: number, field: keyof JournalLine, value: string | number) => {
    setFormData((prev) => {
      const newLines = prev.lines.map((line, i) =>
        i === index ? { ...line, [field]: value } : line,
      );
      return { ...prev, lines: newLines };
    });
  };

  const setDropdown = (index: number, open: boolean) =>
    setAccountDropdowns((prev) => {
      const next = [...prev];
      next[index] = open;
      return next;
    });

  const selectAccount = (index: number, account: Account) => {
    handleLineChange(index, "accountId", account.id);
    setAccountSearches((prev) => {
      const next = [...prev];
      next[index] = `${account.account_code} — ${account.account_name}`;
      return next;
    });
    setDropdown(index, false);
  };

  const filteredAccounts = (search: string) =>
    accounts.filter(
      (a) =>
        a.account_name.toLowerCase().includes(search.toLowerCase()) ||
        a.account_code.toLowerCase().includes(search.toLowerCase()),
    );

  const totalDebit = formData.lines.reduce((s, l) => s + Number(l.debit || 0), 0);
  const totalCredit = formData.lines.reduce((s, l) => s + Number(l.credit || 0), 0);
  const isBalanced = Math.abs(totalDebit - totalCredit) < 0.005;

  // Lines that carry an amount. Blank lines are ignored, not posted.
  const usedLines = formData.lines.filter((l) => Number(l.debit) > 0 || Number(l.credit) > 0);

  // The first thing stopping the entry from being posted, or null when it is ready.
  // An empty entry adds up to 0 = 0, so "balanced" alone is not enough.
  const problem: string | null = metaError
    ? metaError
    : !formData.journalId
      ? "Choose a journal."
      : !formData.description.trim()
        ? "Add a description."
        : usedLines.length < 2
          ? "Enter amounts on at least two lines."
          : usedLines.some((l) => Number(l.debit) > 0 && Number(l.credit) > 0)
            ? "A line can have a debit or a credit, not both."
            : usedLines.some((l) => !l.accountId)
              ? "Choose an account for every line that has an amount."
              : !isBalanced
                ? `Debits and credits differ by ${formatCurrency(Math.abs(totalDebit - totalCredit))}.`
                : null;

  const handleSubmit = async () => {
    // The guard stops a double click from posting the entry twice
    if (problem || submitting || !token) return;

    setSubmitting(true);
    try {
      const res = await authFetch(getApiUrl("/v1/finance/gl/entries"), {
        method: "POST",
        headers: getAuthHeadersWithToken(token),
        body: JSON.stringify({
          ...formData,
          date: new Date(formData.date),
          lines: usedLines,
        }),
      });
      const data = await res.json();
      if (data.status === "success") {
        toast("Journal entry posted successfully", "success");
        setIsModalOpen(false);
        resetForm();
        fetchEntries();
      } else {
        toast(data.message || "Failed to create entry", "error");
      }
    } catch {
      toast("Network error — please try again", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = useMemo(
    () =>
      entries.filter(
        (e) =>
          !searchQuery ||
          e.entry_no?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          e.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          e.account?.account_name?.toLowerCase().includes(searchQuery.toLowerCase()),
      ),
    [entries, searchQuery],
  );

  // Totals of the lines loaded on this page. Debits and credits should match.
  const loadedDebit = entries.reduce((s, e) => s + (e.debit || 0), 0);
  const loadedCredit = entries.reduce((s, e) => s + (e.credit || 0), 0);
  const unavailable = Boolean(loadError) && entries.length === 0;

  const columnHelper = useMemo(() => createColumnHelper<AppTableFeatures, JournalEntry>(), []);
  const [entriesSorting, setEntriesSorting] = useState<SortingState>([]);

  const entryColumns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor((row) => new Date(row.entry_date).getTime(), {
          id: "date",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Date" />,
          cell: (ctx) => (
            <span className="text-sm font-medium">
              {format(new Date(ctx.row.original.entry_date), "dd MMM yyyy")}
            </span>
          ),
          sortFn: "alphanumeric",
        }),
        columnHelper.accessor((row) => row.entry_no, {
          id: "entryNo",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Entry No" />,
          cell: (ctx) => (
            <Badge variant="outline" className="font-mono text-xs">
              {ctx.getValue()}
            </Badge>
          ),
          sortFn: "text",
        }),
        columnHelper.accessor((row) => row.account?.account_name || "", {
          id: "account",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Account" />,
          cell: (ctx) => (
            <div className="flex flex-col">
              <span className="text-sm font-medium">{ctx.row.original.account?.account_name}</span>
              <span className="font-mono text-xs text-muted-foreground">
                {ctx.row.original.account?.account_code}
              </span>
            </div>
          ),
          sortFn: "text",
        }),
        columnHelper.accessor((row) => row.description, {
          id: "description",
          header: "Description",
          enableSorting: false,
          cell: (ctx) => (
            <span className="block max-w-[260px] truncate text-sm text-muted-foreground">
              {ctx.getValue()}
            </span>
          ),
        }),
        columnHelper.accessor((row) => row.debit, {
          id: "debit",
          header: ({ column }) => (
            <DataTableColumnHeader column={column} title="Debit" className="w-full justify-end" />
          ),
          cell: (ctx) => (
            <div className="text-right text-sm font-medium tabular-nums text-foreground">
              {ctx.getValue() > 0 ? formatCurrency(ctx.getValue()) : "—"}
            </div>
          ),
          sortFn: "alphanumeric",
        }),
        columnHelper.accessor((row) => row.credit, {
          id: "credit",
          header: ({ column }) => (
            <DataTableColumnHeader column={column} title="Credit" className="w-full justify-end" />
          ),
          cell: (ctx) => (
            <div className="text-right text-sm font-medium tabular-nums text-muted-foreground">
              {ctx.getValue() > 0 ? formatCurrency(ctx.getValue()) : "—"}
            </div>
          ),
          sortFn: "alphanumeric",
        }),
      ]),
    [columnHelper],
  );

  const entriesTable = useTable({
    features: tableFeaturesConfig,
    data: filtered,
    columns: entryColumns,
    onSortingChange: setEntriesSorting,
    state: { sorting: entriesSorting },
  });

  // No pagination is wanted here, so rows are read via getPrePaginatedRowModel()
  // rather than getRowModel() — see the note in lib/table/table-features.ts.
  const entryRows = entriesTable.getPrePaginatedRowModel().rows;

  return (
    <PageShell
      icon={BookOpen}
      breadcrumb="Finance / General Ledger"
      title="General Ledger"
      description="View and manage all journal entries and financial transactions."
      actions={
        <Dialog
          open={isModalOpen}
          onOpenChange={(open) => {
            setIsModalOpen(open);
            if (!open && !submitting) resetForm();
          }}
        >
          <DialogTrigger asChild>
            <Button type="button">
              <Plus className="mr-2 h-4 w-4" />
              New Entry
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Create Manual Journal Entry</DialogTitle>
              <DialogDescription>
                Record a manual adjustment. Debits must equal credits.
              </DialogDescription>
            </DialogHeader>

            {metaError && (
              <p role="alert" className="text-sm text-destructive">
                {metaError}
              </p>
            )}

            <div className="grid grid-cols-2 gap-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="gl-date">Entry Date</Label>
                <Input
                  id="gl-date"
                  type="date"
                  value={formData.date}
                  onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Journal</Label>
                <Select
                  value={formData.journalId}
                  onValueChange={(v) => setFormData({ ...formData, journalId: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select Journal" />
                  </SelectTrigger>
                  <SelectContent>
                    {journals.map((j) => (
                      <SelectItem key={j.id} value={j.id}>
                        {j.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2 space-y-2">
                <Label htmlFor="gl-description">Description</Label>
                <Input
                  id="gl-description"
                  placeholder="Reference or overall description"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                />
              </div>
            </div>

            {/* Lines */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Entry Lines</h3>
                <Button type="button" variant="outline" size="sm" onClick={handleAddLine}>
                  <Plus className="mr-1 h-3 w-3" />
                  Add Line
                </Button>
              </div>

              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[35%]">Account</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="w-[14%]">Debit</TableHead>
                    <TableHead className="w-[14%]">Credit</TableHead>
                    <TableHead className="w-10">
                      <span className="sr-only">Remove line</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {formData.lines.map((line, idx) => (
                    <TableRow key={idx}>
                      {/* Account autocomplete */}
                      <TableCell className="relative">
                        <Input
                          placeholder="Search account name or code…"
                          aria-label={`Line ${idx + 1} account`}
                          value={accountSearches[idx] ?? ""}
                          className="h-8 text-xs"
                          onChange={(e) => {
                            const v = e.target.value;
                            setAccountSearches((prev) => {
                              const next = [...prev];
                              next[idx] = v;
                              return next;
                            });
                            setDropdown(idx, v.length >= 1);
                            // Typing after choosing an account clears the choice
                            if (line.accountId) handleLineChange(idx, "accountId", "");
                          }}
                          onFocus={() => {
                            if ((accountSearches[idx] ?? "").length >= 1) setDropdown(idx, true);
                          }}
                          onBlur={() => setDropdown(idx, false)}
                        />
                        {accountDropdowns[idx] && (
                          <div className="absolute z-50 mt-1 max-h-48 w-72 overflow-y-auto rounded-md border border-border bg-popover shadow-lg">
                            {filteredAccounts(accountSearches[idx] ?? "").length === 0 ? (
                              <p className="p-3 text-xs text-muted-foreground">No accounts found</p>
                            ) : (
                              filteredAccounts(accountSearches[idx] ?? "")
                                .slice(0, 10)
                                .map((a) => (
                                  <button
                                    type="button"
                                    key={a.id}
                                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-accent"
                                    // mousedown keeps focus in the input, so blur does not close the list first
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      selectAccount(idx, a);
                                    }}
                                  >
                                    <span className="shrink-0 font-mono text-muted-foreground">
                                      {a.account_code}
                                    </span>
                                    <span className="truncate text-foreground">{a.account_name}</span>
                                    <span className="ml-auto shrink-0 text-[10px] capitalize text-muted-foreground">
                                      {a.account_type}
                                    </span>
                                  </button>
                                ))
                            )}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <Input
                          placeholder="Line description"
                          aria-label={`Line ${idx + 1} description`}
                          value={line.description}
                          onChange={(e) => handleLineChange(idx, "description", e.target.value)}
                          className="h-8 text-xs"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min={0}
                          aria-label={`Line ${idx + 1} debit`}
                          value={line.debit || ""}
                          onChange={(e) => handleLineChange(idx, "debit", Number(e.target.value))}
                          className="h-8 text-right text-xs"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min={0}
                          aria-label={`Line ${idx + 1} credit`}
                          value={line.credit || ""}
                          onChange={(e) => handleLineChange(idx, "credit", Number(e.target.value))}
                          className="h-8 text-right text-xs"
                        />
                      </TableCell>
                      <TableCell>
                        {formData.lines.length > 2 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-destructive"
                            aria-label={`Remove line ${idx + 1}`}
                            onClick={() => handleRemoveLine(idx)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {/* Totals row */}
                  <TableRow className="bg-muted/50 font-semibold">
                    <TableCell colSpan={2} className="text-right text-xs text-muted-foreground">
                      Totals
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">
                      {totalDebit.toLocaleString("en-KE")}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "text-right text-xs tabular-nums",
                        totalDebit + totalCredit > 0 && !isBalanced && "text-destructive",
                      )}
                    >
                      {totalCredit.toLocaleString("en-KE")}
                    </TableCell>
                    <TableCell />
                  </TableRow>
                </TableBody>
              </Table>

              {problem && (
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {problem}
                </p>
              )}
            </div>

            <DialogFooter className="mt-6">
              <Button type="button" variant="ghost" onClick={() => setIsModalOpen(false)}>
                Cancel
              </Button>
              <Button type="button" onClick={handleSubmit} disabled={Boolean(problem) || submitting}>
                {submitting ? "Posting…" : "Post Entry"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      }
    >
      {/* Summary cards: real figures from the loaded ledger lines */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="border-border bg-card shadow-xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Ledger lines</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tabular-nums text-foreground">
              {loading ? <Skeleton className="h-7 w-16" /> : unavailable ? "—" : entries.length}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Loaded on this page</p>
          </CardContent>
        </Card>
        <Card className="border-border bg-card shadow-xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total debits</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tabular-nums text-foreground">
              {loading ? (
                <Skeleton className="h-7 w-28" />
              ) : unavailable ? (
                "—"
              ) : (
                formatCurrency(loadedDebit)
              )}
            </div>
          </CardContent>
        </Card>
        <Card className="border-border bg-card shadow-xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total credits</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tabular-nums text-foreground">
              {loading ? (
                <Skeleton className="h-7 w-28" />
              ) : unavailable ? (
                "—"
              ) : (
                formatCurrency(loadedCredit)
              )}
            </div>
            {!loading && !unavailable && Math.abs(loadedDebit - loadedCredit) >= 0.005 && (
              <p className="mt-1 text-xs text-warning-strong">
                Differs from debits by {formatCurrency(Math.abs(loadedDebit - loadedCredit))}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Entries table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="flex flex-col items-center justify-between gap-4 border-b border-border p-4 md:flex-row">
          <div className="relative w-full md:w-96">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search entries, accounts, or references…"
              aria-label="Search journal entries"
              className="pl-9"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          {!loading && !unavailable && (
            <p className="text-xs text-muted-foreground">
              {plural(filtered.length, "line")} shown
            </p>
          )}
        </div>

        <Table>
          <TableHeader className="bg-muted/50">
            {entriesTable.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="border-none hover:bg-transparent">
                {headerGroup.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    className={cn(
                      "text-xs font-medium text-muted-foreground",
                      ["debit", "credit"].includes(header.column.id) && "text-right",
                    )}
                  >
                    {header.isPlaceholder ? null : <entriesTable.FlexRender header={header} />}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  {entryColumns.map((_, j) => (
                    <TableCell key={j}>
                      <Skeleton className="h-4 w-full" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : unavailable ? (
              <TableRow>
                <TableCell colSpan={entryColumns.length} className="h-40 text-center">
                  <div role="alert" className="flex flex-col items-center gap-3">
                    <p className="text-sm font-medium text-destructive-strong">
                      Journal entries could not be loaded.
                    </p>
                    <p className="text-xs text-muted-foreground">{loadError}</p>
                    <Button type="button" size="sm" variant="outline" onClick={fetchEntries}>
                      Try again
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ) : entryRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={entryColumns.length} className="h-40 text-center">
                  <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    <BookOpen className="h-8 w-8 opacity-40" aria-hidden="true" />
                    <p className="text-sm font-medium">
                      {entries.length === 0
                        ? "No journal entries yet"
                        : "No entries match your search"}
                    </p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              entryRows.map((row) => (
                <TableRow key={row.id} className="hover:bg-muted/30">
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      <entriesTable.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </PageShell>
  );
}
