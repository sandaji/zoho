"use client";

import { useState, useEffect, type FormEvent } from "react";
import { frontendEnv } from "@/lib/env";
import { getAuthHeaders } from "@/lib/api-utils";
const API_URL = frontendEnv.NEXT_PUBLIC_API_URL;

interface BudgetFormState {
  budgetName: string;
  fiscalYear: number;
  accountId: string;
  budgetedAmount: string;
  actualAmount: string;
  periodStart: string;
  periodEnd: string;
  periodType: "monthly" | "quarterly" | "annually";
  notes: string;
  status: "draft" | "submitted" | "approved" | "active" | "closed";
}
import { Lock, Unlock, Plus, AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";
import { Input } from "@/components/ui/input";
import { FiscalPeriod } from "@/lib/types/admin";
import { showSuccessToast, showErrorToast } from "@/components/ui/toast";
import { authFetch } from "@/lib/api-client";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const ksh = (n: number | null | undefined) => `KSh ${(n ?? 0).toLocaleString("en-KE")}`;

export default function PeriodManagementPage() {
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [yearToInit, setYearToInit] = useState(new Date().getFullYear());
  // The field's text is kept apart so it can be cleared and retyped; the year
  // only changes once it is a valid four-digit year
  const [yearInput, setYearInput] = useState(String(new Date().getFullYear()));
  const [budgets, setBudgets] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<
    { id: string; account_code: string; account_name: string }[]
  >([]);
  // A failed load must not read as "no periods" or "no budgets"
  const [periodsError, setPeriodsError] = useState<string | null>(null);
  const [budgetsError, setBudgetsError] = useState<string | null>(null);
  const [submittingBudget, setSubmittingBudget] = useState(false);
  const [budgetForm, setBudgetForm] = useState<BudgetFormState>({
    budgetName: "",
    fiscalYear: new Date().getFullYear(),
    accountId: "",
    budgetedAmount: "",
    actualAmount: "",
    periodStart: `${new Date().getFullYear()}-01-01`,
    periodEnd: `${new Date().getFullYear()}-12-31`,
    periodType: "monthly",
    notes: "",
    status: "draft",
  });

  useEffect(() => {
    fetchPeriods(yearToInit);
    fetchBudgets(yearToInit);
  }, [yearToInit]);

  // Chart of accounts, so a budget is pinned to a named account instead of a typed id
  useEffect(() => {
    (async () => {
      try {
        const res = await authFetch(`${API_URL}/v1/finance/accounts`, {
          headers: getAuthHeaders(),
        });
        const data = await res.json();
        if (data.success) {
          setAccounts(data.data);
        } else {
          showErrorToast("Failed to load accounts", {
            details: data.message || "The budget account list could not be loaded.",
          });
        }
      } catch (error) {
        console.error("Error fetching accounts:", error);
        showErrorToast("Failed to load accounts", {
          details: "Could not load accounts for the budget form.",
        });
      }
    })();
  }, []);

  const fetchPeriods = async (year: number) => {
    try {
      setLoading(true);
      const res = await authFetch(`${API_URL}/v1/finance/periods?year=${year}`, {
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (data.status === "success") {
        setPeriods(data.data);
        setPeriodsError(null);
      } else {
        const message = data.message || "An unknown error occurred.";
        showErrorToast("Failed to fetch periods", { details: message });
        setPeriodsError(message);
        setPeriods([]);
      }
    } catch (error) {
      console.error("Error fetching periods:", error);
      showErrorToast("Error", { details: "Could not connect to the server." });
      setPeriodsError("Could not connect to the server.");
      setPeriods([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchBudgets = async (year?: number) => {
    try {
      const query = year ? `?fiscalYear=${year}` : "";
      const res = await authFetch(`${API_URL}/v1/finance/budgets${query}`, {
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (data.status === "success") {
        setBudgets(data.data || []);
        setBudgetsError(null);
      } else {
        setBudgetsError(data.message || "Budgets could not be loaded.");
      }
    } catch (error) {
      console.error("Error fetching budgets:", error);
      setBudgetsError("Could not connect to the server.");
    }
  };

  const handleBudgetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    // The guard stops a double click from saving the budget twice
    if (submittingBudget) return;
    if (!budgetForm.accountId) {
      showErrorToast("Choose an account", { details: "Pick the account this budget is for." });
      return;
    }
    if (budgetForm.periodEnd < budgetForm.periodStart) {
      showErrorToast("Check the dates", { details: "The end date is before the start date." });
      return;
    }
    try {
      setSubmittingBudget(true);
      const res = await authFetch(`${API_URL}/v1/finance/budgets`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({
          ...budgetForm,
          budgetedAmount: Number(budgetForm.budgetedAmount),
          actualAmount: Number(budgetForm.actualAmount || 0),
          fiscalYear: Number(budgetForm.fiscalYear),
        }),
      });
      const data = await res.json();
      if (data.status === "success") {
        showSuccessToast("Budget created successfully!");
        fetchBudgets(yearToInit);
        setBudgetForm({
          budgetName: "",
          fiscalYear: new Date().getFullYear(),
          accountId: "",
          budgetedAmount: "",
          actualAmount: "",
          periodStart: `${new Date().getFullYear()}-01-01`,
          periodEnd: `${new Date().getFullYear()}-12-31`,
          periodType: "monthly",
          notes: "",
          status: "draft",
        });
      } else {
        showErrorToast("Failed to create budget", {
          details: data.message || "An unknown error occurred.",
        });
      }
    } catch (error) {
      console.error("Error creating budget:", error);
      showErrorToast("Error", { details: "Could not create budget." });
    } finally {
      setSubmittingBudget(false);
    }
  };

  const initializeYear = async () => {
    if (!window.confirm(`Create the 12 monthly periods for ${yearToInit}?`)) return;
    try {
      setLoading(true);
      const res = await authFetch(`${API_URL}/v1/finance/periods/initialize`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ year: yearToInit }),
      });
      const data = await res.json();
      if (data.status === "success") {
        showSuccessToast(`Fiscal Year ${yearToInit} initialized successfully!`);
        fetchPeriods(yearToInit);
      } else {
        showErrorToast("Initialization failed", {
          details: data.message || `Could not initialize fiscal year ${yearToInit}.`,
        });
      }
    } catch (error) {
      console.error("Error initializing year:", error);
      showErrorToast("Error", { details: "Could not connect to the server to initialize year." });
    } finally {
      setLoading(false);
    }
  };

  const handleLockToggle = async (period: FiscalPeriod) => {
    const action = period.isLocked ? "unlock" : "lock";
    // Locking and unlocking decide where entries can be posted, so ask first
    const question =
      action === "lock"
        ? `Lock ${period.name}? Nothing can be posted into it until it is unlocked.`
        : `Unlock ${period.name}? Entries can be posted into this period again.`;
    if (!window.confirm(question)) return;
    try {
      setLoadingAction(period.id);
      const res = await authFetch(`${API_URL}/v1/finance/periods/${period.id}/${action}`, {
        method: "POST",
        headers: getAuthHeaders(),
      });

      const data = await res.json();

      if (data.status === "success") {
        showSuccessToast(`Period ${period.name} has been ${action}ed.`);
        // Refresh the list
        const updatedPeriods = periods.map((p) => (p.id === period.id ? { ...data.data } : p));
        setPeriods(updatedPeriods);
      } else {
        showErrorToast(`Failed to ${action} period`, {
          details: data.message || "An unknown error occurred.",
        });
      }
    } catch (error) {
      showErrorToast("Error", { details: "Could not connect to the server." });
    } finally {
      setLoadingAction(null);
    }
  };

  const getStatusBadge = (status: "open" | "closed" | "locked") => {
    switch (status) {
      case "open":
        return (
          <Badge className="bg-blue-50 text-blue-600 text-xs font-medium border-none px-2 py-0.5">
            Open
          </Badge>
        );
      case "locked":
        return (
          <Badge className="bg-amber-50 text-amber-600 text-xs font-medium border-none px-2 py-0.5">
            Locked
          </Badge>
        );
      case "closed":
        return (
          <Badge className="bg-slate-100 text-slate-600 text-xs font-medium border-none px-2 py-0.5">
            Closed
          </Badge>
        );
    }
  };

  return (
    <div className="p-6 space-y-8 bg-slate-50/30 min-h-screen text-slate-900">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-800">Fiscal Periods</h1>
          <p className="text-slate-500">
            Manage accounting periods, open/close years, and maintain fiscal integrity.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" className="bg-white" onClick={() => fetchPeriods(yearToInit)}>
            <RefreshCw className="w-4 h-4 mr-2" />
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Initialization Card */}
        <Card className="shadow-sm border-slate-100">
          <CardHeader>
            <CardTitle className="text-lg">Initialize Fiscal Year</CardTitle>
            <CardDescription>Start a new fiscal year with 12 monthly periods.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-600">Select Year</label>
              <Input
                type="number"
                min={2000}
                max={2100}
                value={yearInput}
                onChange={(e) => {
                  setYearInput(e.target.value);
                  const year = parseInt(e.target.value, 10);
                  if (/^\d{4}$/.test(e.target.value) && year >= 2000 && year <= 2100) setYearToInit(year);
                }}
                className="bg-slate-50 border-slate-100"
              />
            </div>
            <Button
              className="w-full bg-blue-600 hover:bg-blue-700 h-10"
              onClick={initializeYear}
              disabled={loading}
            >
              <Plus className="w-4 h-4 mr-2" />
              Generate Year & Periods
            </Button>
            <div className="p-3 bg-amber-50 rounded-lg flex gap-3">
              <AlertCircle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-700 leading-relaxed">
                Initializing a fiscal year will create 12 periods from January to December. Ensure
                this matches your organization's accounting cycle.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Budget Card */}
        <Card className="shadow-sm border-slate-100">
          <CardHeader>
            <CardTitle className="text-lg">Create Budget</CardTitle>
            <CardDescription>Record a budget line for a chart of accounts entry.</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="space-y-4" onSubmit={handleBudgetSubmit}>
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-600">Budget Name</label>
                <Input
                  required
                  value={budgetForm.budgetName}
                  onChange={(e) => setBudgetForm({ ...budgetForm, budgetName: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-600">Fiscal Year</label>
                  <Input
                    type="number"
                    required
                    value={budgetForm.fiscalYear}
                    onChange={(e) =>
                      setBudgetForm({ ...budgetForm, fiscalYear: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-600">Account</label>
                  <Select
                    value={budgetForm.accountId}
                    onValueChange={(v) => setBudgetForm({ ...budgetForm, accountId: v })}
                  >
                    <SelectTrigger aria-label="Account">
                      <SelectValue placeholder="Choose an account" />
                    </SelectTrigger>
                    <SelectContent>
                      {accounts.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.account_code} — {a.account_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {accounts.length === 0 && (
                    <p className="text-xs text-slate-400">Chart of accounts not loaded.</p>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-600">Budgeted Amount</label>
                  <Input
                    type="number"
                    step="0.01"
                    required
                    value={budgetForm.budgetedAmount}
                    onChange={(e) =>
                      setBudgetForm({ ...budgetForm, budgetedAmount: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-600">Actual Amount</label>
                  <Input
                    type="number"
                    step="0.01"
                    value={budgetForm.actualAmount}
                    onChange={(e) => setBudgetForm({ ...budgetForm, actualAmount: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-600">Start Date</label>
                  <Input
                    type="date"
                    required
                    value={budgetForm.periodStart}
                    onChange={(e) => setBudgetForm({ ...budgetForm, periodStart: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-600">End Date</label>
                  <Input
                    type="date"
                    required
                    value={budgetForm.periodEnd}
                    onChange={(e) => setBudgetForm({ ...budgetForm, periodEnd: e.target.value })}
                  />
                </div>
              </div>
              <div className="flex items-center justify-between">
                <Button
                  type="submit"
                  disabled={submittingBudget}
                  className="bg-blue-600 hover:bg-blue-700"
                >
                  {submittingBudget ? "Saving..." : "Save Budget"}
                </Button>
                <span className="text-xs text-slate-400">
                  Budget variance is calculated automatically.
                </span>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Current Status Card */}
        <div className="lg:col-span-2 space-y-6">
          <Card className="shadow-sm border-slate-100 overflow-hidden">
            <div className="h-1 bg-blue-600 w-full" />
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-7">
              <div>
                <CardTitle className="text-xl">Fiscal Cycle: {yearToInit}</CardTitle>
                <CardDescription>{periods.length} Accounting Periods Managed</CardDescription>
              </div>
              {periods.length > 0 && yearToInit === new Date().getFullYear() && (
                <Badge className="bg-green-100 text-green-700 border-none font-bold px-3 py-1">
                  Current Year
                </Badge>
              )}
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {loading ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {Array.from({ length: 12 }).map((_, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between p-4 rounded-xl border border-slate-50 animate-pulse"
                      >
                        <div className="flex items-center gap-4">
                          <div className="w-10 h-10 bg-slate-100 rounded-lg" />
                          <div className="space-y-2">
                            <div className="h-4 w-32 bg-slate-100 rounded" />
                            <div className="h-3 w-48 bg-slate-100 rounded" />
                          </div>
                        </div>
                        <div className="h-4 w-20 bg-slate-100 rounded" />
                      </div>
                    ))}
                  </div>
                ) : periodsError ? (
                  <div role="alert" className="flex flex-col items-center gap-3 py-10 text-center">
                    <p className="text-sm font-medium text-destructive-strong">
                      Fiscal periods could not be loaded.
                    </p>
                    <p className="text-xs text-slate-500">{periodsError}</p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => fetchPeriods(yearToInit)}
                    >
                      Try again
                    </Button>
                  </div>
                ) : periods.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {periods.map((period, idx) => (
                      <div
                        key={period.id}
                        className="group flex items-center justify-between p-4 rounded-xl border border-slate-100 hover:border-blue-200 hover:bg-blue-50/30 transition-all"
                      >
                        <div className="flex items-center gap-4">
                          <div className="w-10 h-10 bg-white rounded-lg border border-slate-100 flex items-center justify-center text-blue-600 font-bold group-hover:bg-blue-600 group-hover:text-white transition-colors shadow-sm">
                            {idx + 1}
                          </div>
                          <div>
                            <p className="font-bold text-slate-700">{period.name}</p>
                            <p className="text-xs text-slate-400">
                              {format(new Date(period.startDate), "MMM dd")} -{" "}
                              {format(new Date(period.endDate), "MMM dd, yyyy")}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          {getStatusBadge(period.status)}
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleLockToggle(period)}
                            aria-label={`${period.isLocked ? "Unlock" : "Lock"} ${period.name}`}
                            title={period.isLocked ? "Unlock period" : "Lock period"}
                            disabled={loadingAction === period.id}
                            className="h-8 w-8"
                          >
                            {loadingAction === period.id ? (
                              <RefreshCw className="w-4 h-4 text-slate-500 animate-spin" />
                            ) : period.isLocked ? (
                              <Lock className="w-4 h-4 text-amber-500 hover:text-amber-700 transition-colors" />
                            ) : (
                              <Unlock className="w-4 h-4 text-slate-400 hover:text-slate-600 transition-colors" />
                            )}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-10">
                    <p className="text-slate-500">No fiscal periods found for {yearToInit}.</p>
                    <p className="text-sm text-slate-400">Try initializing the fiscal year.</p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <Card className="shadow-sm border-slate-100">
            <CardHeader>
              <CardTitle className="text-lg">Budget Overview</CardTitle>
              <CardDescription>
                Recently created budget lines for the selected fiscal year.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {budgetsError ? (
                <div role="alert" className="flex flex-col items-start gap-2">
                  <p className="text-sm font-medium text-destructive-strong">
                    Budgets could not be loaded.
                  </p>
                  <p className="text-xs text-slate-500">{budgetsError}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => fetchBudgets(yearToInit)}
                  >
                    Try again
                  </Button>
                </div>
              ) : budgets.length === 0 ? (
                <p className="text-sm text-slate-500">No budgets created yet.</p>
              ) : (
                <div className="space-y-3">
                  {budgets.map((budget) => (
                    <div key={budget.id} className="rounded-lg border border-slate-100 p-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="font-medium text-slate-700">{budget.budgetName}</p>
                          <p className="text-xs text-slate-500">
                            {budget.accountCode} • {budget.accountName}
                          </p>
                        </div>
                        <Badge className="bg-slate-100 text-slate-700">{budget.status}</Badge>
                      </div>
                      <div className="mt-2 flex items-center justify-between text-sm text-slate-600">
                        <span>Budgeted: {ksh(budget.budgetedAmount)}</span>
                        <span>Actual: {ksh(budget.actualAmount)}</span>
                      </div>
                      <p className="mt-2 text-xs text-slate-500">
                        Variance: {ksh(budget.variance)} ({budget.variancePercent ?? 0}%)
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

        </div>
      </div>
    </div>
  );
}
