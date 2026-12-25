import { Router } from "express";
import financeController from "./finance.controller";
import expenseReportController from "./controllers/expense-report.controller";
import paymentVoucherController from "./controllers/payment-voucher.controller";
import pettyCashController from "./controllers/petty-cash.controller";
import financeDashboardsController from "./controllers/finance-dashboards.controller";
import { authMiddleware } from "@core/middleware/auth";
import {
  requirePermission,
  hasAnyPermission,
} from "../../middleware/rbac.middleware";
import { validateFiscalPeriod } from "../../middleware/fiscal-period.middleware";
import { bankImportService } from "./services/bank-import.service";

const router = Router();

router.use(authMiddleware);
// Removed global managerOrAdmin check - now using granular permissions

router.get(
  "/summary",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeController.getFinancialSummary(req, res, next),
);
router.get(
  "/income-statement",
  requirePermission("finance.report.aging"),
  (req, res, next) => financeController.getIncomeStatement(req, res, next),
);
router.get(
  "/revenue-expense-chart",
  requirePermission("finance.gl.view"),
  (req, res, next) =>
    financeController.getRevenueExpenseChartData(req, res, next),
);
router.get(
  "/top-products",
  requirePermission("sales.order.view_all"),
  (req, res, next) => financeController.getTopSellingProducts(req, res, next),
);
router.get(
  "/sales-by-payment",
  requirePermission("finance.gl.view"),
  (req, res, next) => financeController.getSalesByPaymentMethod(req, res, next),
);
router.get(
  "/kpis",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeController.getFinancialKPIs(req, res, next),
);

// Core Financial Reports
router.get(
  "/reports/balance-sheet",
  requirePermission("finance.gl.view"),
  (req, res, next) => financeController.getBalanceSheet(req, res, next),
);
router.get(
  "/reports/profit-loss",
  requirePermission("finance.gl.view"),
  (req, res, next) => financeController.getProfitAndLoss(req, res, next),
);
router.get(
  "/reports/cash-flow",
  requirePermission("finance.gl.view"),
  (req, res, next) => financeController.getCashFlowStatement(req, res, next),
);
router.get(
  "/reports/trial-balance",
  requirePermission("finance.gl.view"),
  (req, res, next) => financeController.getTrialBalance(req, res, next),
);

// Chart of Accounts CRUD
router.get(
  "/accounts",
  requirePermission("finance.gl.view"),
  (req, res, next) => financeController.getAccounts(req, res, next),
);
router.post(
  "/accounts",
  requirePermission("finance.gl.create"),
  (req, res, next) => financeController.createAccount(req, res, next),
);
router.patch(
  "/accounts/:id",
  requirePermission("finance.gl.create"),
  (req, res, next) => financeController.updateAccount(req, res, next),
);
router.get(
  "/pl-preview",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeController.getPLQuickPreview(req, res, next),
);

// Bank Reconciliation
router.get(
  "/bank/accounts",
  requirePermission("finance.gl.view"),
  (req, res, next) => financeController.getBankAccounts(req, res, next),
);
router.post(
  "/bank/upload",
  requirePermission("finance.gl.create"),
  (req, res, next) => financeController.uploadBankStatement(req, res, next),
);
// Statement import v2: preview -> commit (dedupe) -> auto-match
const bankImportRoute =
  (fn: (req: any) => Promise<unknown>) => async (req: any, res: any, next: any) => {
    try {
      res.json({ status: "success", data: await fn(req) });
    } catch (e) {
      next(e);
    }
  };
router.post(
  "/bank/import/preview",
  requirePermission("finance.gl.create"),
  bankImportRoute((req) =>
    bankImportService.preview(String(req.body?.accountId ?? ""), String(req.body?.fileContent ?? "")),
  ),
);
router.post(
  "/bank/import",
  requirePermission("finance.gl.create"),
  bankImportRoute((req) =>
    bankImportService.commit(
      String(req.body?.accountId ?? ""),
      String(req.body?.fileContent ?? ""),
      String(req.body?.filename ?? "statement.csv"),
      req.body?.autoMatch !== false,
    ),
  ),
);
router.post(
  "/bank/auto-match/:accountId",
  requirePermission("finance.gl.create"),
  bankImportRoute((req) =>
    bankImportService.autoMatch(req.params.accountId, req.body?.apply === true),
  ),
);
router.get(
  "/bank/reconciliation/:accountId",
  requirePermission("finance.gl.view"),
  (req, res, next) => financeController.getReconciliationData(req, res, next),
);
router.post(
  "/bank/reconcile",
  requirePermission("finance.gl.create"),
  (req, res, next) => financeController.reconcileTransaction(req, res, next),
);

// General Ledger
router.get(
  "/gl/journals",
  requirePermission("finance.gl.view"),
  (req, res, next) => financeController.getJournals(req, res, next),
);
router.get(
  "/gl/entries",
  requirePermission("finance.gl.view"),
  (req, res, next) => financeController.getLedgerEntries(req, res, next),
);
router.post(
  "/gl/entries",
  requirePermission("finance.gl.create"),
  validateFiscalPeriod("date"),
  (req, res, next) =>
    financeController.createManualJournalEntry(req, res, next),
);

// Accounts Receivable
router.get("/ar/list", requirePermission("finance.gl.view"), (req, res, next) =>
  financeController.getReceivables(req, res, next),
);
// A customer paying is never refused for want of an open fiscal period (see sales.routes.ts).
router.post(
  "/ar/payment",
  requirePermission("finance.payment.record"),
  (req, res, next) => financeController.recordARPayment(req, res, next),
);
router.get(
  "/ar/payment/:paymentId",
  requirePermission("finance.gl.view"),
  (req, res, next) =>
    financeController.getReceivableByPaymentId(req, res, next),
);
router.get(
  "/ar/aging",
  requirePermission("finance.report.aging"),
  (req, res, next) => financeController.getARAgingReport(req, res, next),
);
router.get(
  "/ar/aging-summary",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeController.getARAgingSummary(req, res, next),
);

// Accounts Payable
router.get("/ap/list", requirePermission("finance.gl.view"), (req, res, next) =>
  financeController.getPayables(req, res, next),
);
router.post(
  "/ap/payment",
  requirePermission("finance.payment.record"),
  validateFiscalPeriod(),
  (req, res, next) => financeController.recordAPPayment(req, res, next),
);
router.get(
  "/ap/status",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeController.getAPStatusSummary(req, res, next),
);

// Period Management
router.get(
  "/periods",
  requirePermission("finance.settings.periods"),
  (req, res, next) => financeController.getFiscalPeriods(req, res, next),
);
router.post(
  "/periods/initialize",
  requirePermission("finance.settings.periods"),
  (req, res, next) => financeController.initializeFiscalYear(req, res, next),
);
router.post(
  "/periods/:id/lock",
  requirePermission("finance.periods.lock"),
  (req, res, next) => financeController.lockFiscalPeriod(req, res, next),
);
router.post(
  "/periods/:id/unlock",
  requirePermission("finance.periods.lock"),
  (req, res, next) => financeController.unlockFiscalPeriod(req, res, next),
);

// Budget Endpoints
router.get("/budgets", requirePermission("finance.gl.view"), (req, res, next) =>
  financeController.listBudgets(req, res, next),
);
router.post(
  "/budgets",
  requirePermission("finance.gl.create"),
  (req, res, next) => financeController.createBudget(req, res, next),
);

// Cash Flow and Profit & Loss dashboards (read from the general ledger)
router.get(
  "/dashboards/cash-flow",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeDashboardsController.cashFlow(req, res, next),
);
router.get(
  "/dashboards/profit-loss",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeDashboardsController.profitLoss(req, res, next),
);
router.get(
  "/dashboards/account-activity",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeDashboardsController.accountActivity(req, res, next),
);

// Dashboard Finance Endpoints
router.get(
  "/alerts",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeController.getFinancialAlerts(req, res, next),
);
router.get(
  "/transactions",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeController.getTransactions(req, res, next),
);
router.get(
  "/expense-categories",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeController.getExpenseCategories(req, res, next),
);
router.get(
  "/daily-spending",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeController.getDailySpending(req, res, next),
);
router.get(
  "/savings-goals",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeController.getSavingsGoals(req, res, next),
);
router.post(
  "/savings-goals",
  requirePermission("finance.gl.create"),
  (req, res, next) => financeController.createSavingsGoal(req, res, next),
);
router.patch(
  "/savings-goals/:id",
  requirePermission("finance.gl.create"),
  (req, res, next) => financeController.updateSavingsGoal(req, res, next),
);
router.delete(
  "/savings-goals/:id",
  requirePermission("finance.gl.create"),
  (req, res, next) => financeController.deleteSavingsGoal(req, res, next),
);

// Phase 3 Dashboard Endpoints - Tax, Reconciliation, Trends, Top Customers
router.get(
  "/tax-summary",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeController.getTaxSummary(req, res, next),
);

router.get(
  "/reconciliation-status",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeController.getReconciliationStatus(req, res, next),
);

router.get(
  "/period-trends",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) =>
    financeController.getPeriodComparisonTrends(req, res, next),
);

router.get(
  "/top-customers-vendors",
  hasAnyPermission(["finance.gl.view", "finance.report.aging"]),
  (req, res, next) => financeController.getTopCustomersVendors(req, res, next),
);

// ============================================
// Expense Reports (finance-department roadmap Phase 1/2)
// See erp-finance-gap-analysis.md §1.1
// ============================================
router.post(
  "/expenses",
  requirePermission("finance.expense.create"),
  (req, res, next) =>
    expenseReportController.createExpenseReport(req, res, next),
);
router.get(
  "/expenses",
  hasAnyPermission(["finance.expense.view", "finance.expense.view_all"]),
  (req, res, next) =>
    expenseReportController.listExpenseReports(req, res, next),
);
router.get(
  "/expenses/:id",
  hasAnyPermission(["finance.expense.view", "finance.expense.view_all"]),
  (req, res, next) => expenseReportController.getExpenseReport(req, res, next),
);
router.patch(
  "/expenses/:id",
  requirePermission("finance.expense.create"),
  (req, res, next) =>
    expenseReportController.updateExpenseReport(req, res, next),
);
router.patch(
  "/expenses/:id/status",
  hasAnyPermission([
    "finance.expense.create",
    "finance.expense.approve_standard",
    "finance.expense.approve_high_value",
    "finance.expense.approve_executive",
  ]),
  // Threshold + self-approval checks happen in the service, same pattern
  // as purchasing's /orders/:id/status and /requisitions/:id/status.
  (req, res, next) => expenseReportController.updateStatus(req, res, next),
);
router.post(
  "/expenses/:id/post",
  requirePermission("finance.expense.post"),
  (req, res, next) => expenseReportController.postToGL(req, res, next),
);

// ============================================
// Petty Cash — imprest funds held by a custodian
// ============================================
const PETTY_VIEW = [
  "finance.pettycash.view",
  "finance.pettycash.disburse",
  "finance.pettycash.view_all",
  "finance.pettycash.manage",
];
router.get("/petty-cash/funds", hasAnyPermission(PETTY_VIEW), (req, res, next) =>
  pettyCashController.listFunds(req, res, next),
);
router.post(
  "/petty-cash/funds",
  requirePermission("finance.pettycash.manage"),
  (req, res, next) => pettyCashController.createFund(req, res, next),
);
router.get("/petty-cash/funds/:id", hasAnyPermission(PETTY_VIEW), (req, res, next) =>
  pettyCashController.getFund(req, res, next),
);
router.post(
  "/petty-cash/funds/:id/topup",
  requirePermission("finance.pettycash.manage"),
  validateFiscalPeriod(),
  (req, res, next) => pettyCashController.topUp(req, res, next),
);
router.post(
  "/petty-cash/funds/:id/disburse",
  requirePermission("finance.pettycash.disburse"),
  validateFiscalPeriod(),
  (req, res, next) => pettyCashController.disburse(req, res, next),
);
router.post(
  "/petty-cash/entries/:id/void",
  requirePermission("finance.pettycash.manage"),
  validateFiscalPeriod(),
  (req, res, next) => pettyCashController.voidEntry(req, res, next),
);

// ============================================
// Payment Vouchers — general money out
// draft -> submit -> approve (amount-tiered) -> pay
// ============================================
router.post(
  "/vouchers",
  requirePermission("finance.voucher.create"),
  (req, res, next) => paymentVoucherController.create(req, res, next),
);
router.get(
  "/vouchers",
  hasAnyPermission([
    "finance.voucher.create",
    "finance.voucher.view_all",
    "finance.voucher.pay",
    "finance.voucher.approve_standard",
    "finance.voucher.approve_high_value",
    "finance.voucher.approve_executive",
  ]),
  (req, res, next) => paymentVoucherController.list(req, res, next),
);
router.get(
  "/vouchers/:id",
  hasAnyPermission([
    "finance.voucher.create",
    "finance.voucher.view_all",
    "finance.voucher.pay",
    "finance.voucher.approve_standard",
    "finance.voucher.approve_high_value",
    "finance.voucher.approve_executive",
  ]),
  (req, res, next) => paymentVoucherController.get(req, res, next),
);
router.patch(
  "/vouchers/:id",
  requirePermission("finance.voucher.create"),
  (req, res, next) => paymentVoucherController.update(req, res, next),
);
router.patch(
  "/vouchers/:id/status",
  hasAnyPermission([
    "finance.voucher.create",
    "finance.voucher.pay",
    "finance.voucher.approve_standard",
    "finance.voucher.approve_high_value",
    "finance.voucher.approve_executive",
  ]),
  // Tier, ownership and segregation checks are in the service
  (req, res, next) => paymentVoucherController.updateStatus(req, res, next),
);
router.post(
  "/vouchers/:id/pay",
  requirePermission("finance.voucher.pay"),
  validateFiscalPeriod(),
  (req, res, next) => paymentVoucherController.pay(req, res, next),
);

export default router;
