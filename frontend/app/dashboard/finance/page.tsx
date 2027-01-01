"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  TrendingUp,
  TrendingDown,
  RefreshCw,
  DollarSign,
  FileText,
  AlertCircle,
  Landmark,
  Receipt,
} from "lucide-react";
import { cn } from "@/lib/utils";

// Real GL-backed financial summary
import { fetchFinancialSummary, formatCurrencyCompact } from "./lib/api";
import type { FinancialSummary } from "./types";
import type { FiscalPeriod } from "./types";

// Core dashboard components (all backed by real Chart of Accounts / GL data)
import { FinancialAlerts } from "../../../components/finance/financial-alerts";
import { PeriodSelector } from "../../../components/finance/period-selector";
import { QuickActions } from "../../../components/finance/quick-actions";
import { ARAgingSummary } from "../../../components/finance/ar-aging-summary";
import { APStatusSummary } from "../../../components/finance/ap-status-summary";
import { BankAccountsSummary } from "../../../components/finance/bank-accounts-summary";
import { PLQuickPreview } from "../../../components/finance/pl-quick-preview";
import { TaxSummary } from "../../../components/finance/tax-summary";
import { ReconciliationStatus } from "../../../components/finance/reconciliation-status";
import { PeriodTrends } from "../../../components/finance/period-trends";
import { TopCustomersVendors } from "../../../components/finance/top-customers-vendors";
import RevenueExpenseChart from "../../../components/finance/revenue-expense-chart";

const FinanceDashboardPage = () => {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<FinancialSummary | null>(null);
  const [selectedPeriod, setSelectedPeriod] = useState<FiscalPeriod | null>(null);
  const [activeTab, setActiveTab] = useState("overview");

  const loadDashboardData = async () => {
    try {
      setError(null);
      const result = await fetchFinancialSummary();

      if (result.success) {
        setSummary(result.data || null);
      } else {
        console.warn("Failed to load financial summary:", result.error);
        setError(result.error?.message || "Failed to load financial summary.");
      }
    } catch (err) {
      console.error("Error loading dashboard data:", err);
      setError("Failed to load dashboard data. Please try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadDashboardData();
  }, []);

  const handleRefresh = () => {
    setRefreshing(true);
    loadDashboardData();
  };

  const netAR = (summary?.accountsReceivable || 0) - (summary?.accountsPayable || 0);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="text-center">
          <div className="mx-auto h-32 w-32 animate-spin rounded-full border-b-4 border-primary"></div>
          <p className="mt-4 text-sm text-muted-foreground">Loading dashboard...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background p-6">
      {/* Header */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-3xl font-bold text-foreground">Finance</h1>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          {/* Only the P&L preview uses the period. Hidden (not unmounted) on
              other tabs so the selection is kept. */}
          <div className={cn("w-full sm:w-48", activeTab !== "performance" && "hidden")}>
            <PeriodSelector onPeriodChange={setSelectedPeriod} />
          </div>
          <div className="flex gap-3">
            <Button
              variant="outline"
              onClick={handleRefresh}
              disabled={refreshing}
              className="gap-2"
            >
              <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            <QuickActions />
          </div>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div
          role="alert"
          className="mb-6 flex items-center gap-2 rounded-lg bg-destructive/10 border border-destructive/30 p-4 text-destructive"
        >
          <AlertCircle className="h-5 w-5 shrink-0" />
          <p className="text-sm">{error}</p>
        </div>
      )}

      {/* Executive Summary Strip - real GL data via /v1/finance/summary */}
      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {/* Revenue */}
        <Card className="card-hover">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Revenue</CardTitle>
            <div className="rounded-full bg-success/10 p-1.5">
              <TrendingUp className="h-3.5 w-3.5 text-success" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold text-foreground">
              {summary ? formatCurrencyCompact(summary.revenue) : "—"}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {summary ? `${summary.salesCount} sales` : "—"}
            </p>
          </CardContent>
        </Card>

        {/* Expenses */}
        <Card className="card-hover">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Expenses</CardTitle>
            <div className="rounded-full bg-destructive/10 p-1.5">
              <TrendingDown className="h-3.5 w-3.5 text-destructive" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold text-foreground">
              {summary ? formatCurrencyCompact(summary.expenses) : "—"}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {summary && summary.revenue > 0
                ? `${((summary.expenses / summary.revenue) * 100).toFixed(1)}% of revenue`
                : "—"}
            </p>
          </CardContent>
        </Card>

        {/* Net Income */}
        <Card className="card-hover">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Net Income</CardTitle>
            <div className="rounded-full bg-info/10 p-1.5">
              <DollarSign className="h-3.5 w-3.5 text-info" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold text-foreground">
              {summary ? formatCurrencyCompact(summary.profit) : "—"}
            </div>
            <p className="mt-1 text-xs text-info">
              {summary ? `${summary.netMargin.toFixed(1)}% margin` : "—"}
            </p>
          </CardContent>
        </Card>

        {/* Cash Position */}
        <Card className="card-hover">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Cash Position</CardTitle>
            <div className="rounded-full bg-primary/10 p-1.5">
              <Landmark className="h-3.5 w-3.5 text-primary" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold text-foreground">
              {summary ? formatCurrencyCompact(summary.cashBalance) : "—"}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Across bank accounts</p>
          </CardContent>
        </Card>

        {/* AR Outstanding */}
        <Card className="card-hover">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">AR Outstanding</CardTitle>
            <div className="rounded-full bg-warning/10 p-1.5">
              <Receipt className="h-3.5 w-3.5 text-warning" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold text-foreground">
              {summary ? formatCurrencyCompact(summary.accountsReceivable) : "—"}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Owed to you</p>
          </CardContent>
        </Card>

        {/* AP Outstanding */}
        <Card className="card-hover">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">AP Outstanding</CardTitle>
            <div className="rounded-full bg-secondary p-1.5">
              <FileText className="h-3.5 w-3.5 text-secondary-foreground" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold text-foreground">
              {summary ? formatCurrencyCompact(summary.accountsPayable) : "—"}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {summary ? `Net ${netAR >= 0 ? "+" : ""}${formatCurrencyCompact(netAR)}` : "—"}
            </p>
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="gap-6">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="banking">Banking &amp; Tax</TabsTrigger>
          <TabsTrigger value="performance">Performance</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          <FinancialAlerts maxAlerts={4} />
          <RevenueExpenseChart />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <ARAgingSummary />
            <APStatusSummary />
          </div>
        </TabsContent>

        <TabsContent value="banking">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <BankAccountsSummary />
            <ReconciliationStatus />
            <TaxSummary />
          </div>
        </TabsContent>

        <TabsContent value="performance">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <PLQuickPreview
              startDate={selectedPeriod?.startDate}
              endDate={selectedPeriod?.endDate}
            />
            <PeriodTrends />
            <TopCustomersVendors />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default FinanceDashboardPage;
