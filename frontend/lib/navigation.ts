import type { ComponentType } from "react";
import {
  BarChart3,
  BookOpen,
  Building2,
  ClipboardCheck,
  Crown,
  DollarSign,
  LayoutDashboard,
  Package,
  RefreshCw,
  Settings,
  ShoppingCart,
  Shield,
  Truck,
  Users,
  Wallet,
  Warehouse,
} from "lucide-react";

export type NavigationIcon = ComponentType<{ className?: string }>;

export interface NavigationStats {
  lowStockItems?: number;
  pendingDeliveries?: number;
}

export interface NavigationPage {
  id: string;
  label: string;
  href: string;
  icon: NavigationIcon;
  permissions?: string[];
  roles?: string[];
  /** Listed under "More" in the module bar to keep the bar short. */
  secondary?: boolean;
}

export interface NavigationModule {
  id: string;
  label: string;
  icon: NavigationIcon;
  showSubNavigation?: boolean;
  accent: {
    text: string;
    icon: string;
    active: string;
    line: string;
  };
  section: "operations" | "reports" | "system" | "settings";
  permissions?: string[];
  roles?: string[];
  pages: NavigationPage[];
  summary?: (stats: NavigationStats) => string | undefined;
}

export interface AdminNavigationGroup {
  label: string;
  pages: NavigationPage[];
}

const sharedAccent = (text: string, icon: string, active: string, line: string) => ({
  text,
  icon,
  active,
  line,
});

export const NAVIGATION_MODULES: NavigationModule[] = [
  {
    id: "home",
    label: "Home",
    icon: LayoutDashboard,
    showSubNavigation: true,
    section: "operations",
    accent: sharedAccent(
      "text-slate-700 dark:text-slate-200",
      "text-slate-600 dark:text-slate-400",
      "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white",
      "bg-slate-400 dark:bg-slate-300"
    ),
    pages: [
      { id: "dashboard", label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      { id: "approvals", label: "Approvals", href: "/dashboard/approvals", icon: ClipboardCheck },
      { id: "my-profile", label: "My Profile", href: "/dashboard/my-profile", icon: Users },
      {
        id: "contracts",
        secondary: true,
        label: "Contracts & Pay",
        href: "/dashboard/people/contracts",
        icon: Users,
        permissions: ["hr.contract.view", "hr.contract.manage", "hr.salary_structure.manage"],
      },
      {
        id: "role-dashboards",
        secondary: true,
        label: "Business Dashboards",
        href: "/dashboard/executive",
        icon: BarChart3,
        permissions: [
          "dashboard.executive.view",
          "dashboard.inventory.view",
          "dashboard.sales.view",
        ],
      },
      {
        id: "integrations",
        secondary: true,
        label: "Integrations",
        href: "/dashboard/integrations",
        icon: Settings,
        permissions: ["integrations.view", "integrations.manage"],
      },
      {
        id: "messaging",
        label: "Messaging",
        href: "/dashboard/messaging",
        icon: Users,
        permissions: ["messaging.view", "messaging.send", "messaging.manage"],
      },
      {
        id: "audit-findings",
        secondary: true,
        label: "Audit Findings",
        href: "/dashboard/audit/findings",
        icon: Shield,
        permissions: [
          "audit.finding.view",
          "audit.finding.manage",
          "audit.risk.view",
          "audit.risk.manage",
        ],
      },
      {
        id: "risk-register",
        secondary: true,
        label: "Risk Register",
        href: "/dashboard/audit/risks",
        icon: Shield,
        permissions: ["audit.risk.view", "audit.risk.manage"],
      },
    ],
  },
  {
    id: "executive",
    label: "Executive",
    icon: Crown,
    showSubNavigation: true,
    section: "operations",
    accent: sharedAccent(
      "text-amber-700 dark:text-amber-300",
      "text-amber-600 dark:text-amber-400",
      "bg-amber-50 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200",
      "bg-amber-500 dark:bg-amber-400"
    ),
    roles: ["admin", "ceo", "director", "manager", "branch_manager", "finance_manager"],
    pages: [
      { id: "exec-overview", label: "Overview", href: "/dashboard/executive", icon: LayoutDashboard },
      { id: "exec-finance", label: "Finance", href: "/dashboard/executive/finance", icon: Wallet },
      { id: "exec-branches", label: "Branches", href: "/dashboard/executive/branches", icon: Building2 },
      { id: "exec-sales", label: "Sales & POS", href: "/dashboard/executive/sales", icon: BarChart3 },
      { id: "exec-inventory", label: "Inventory", href: "/dashboard/executive/inventory", icon: Package },
      { id: "exec-procurement", label: "Procurement", href: "/dashboard/executive/procurement", icon: ShoppingCart },
      { id: "exec-approvals", label: "Approvals", href: "/dashboard/executive/approvals", icon: ClipboardCheck },
      { id: "exec-risks", secondary: true, label: "Risk & Audit", href: "/dashboard/executive/risks", icon: Shield },
      { id: "exec-workforce", secondary: true, label: "Workforce", href: "/dashboard/executive/workforce", icon: Users },
      { id: "exec-reports", secondary: true, label: "Reports", href: "/dashboard/executive/reports", icon: BookOpen },
    ],
  },
  {
    id: "sales",
    label: "Sales",
    icon: ShoppingCart,
    showSubNavigation: true,
    section: "operations",
    accent: sharedAccent(
      "text-emerald-700 dark:text-emerald-300",
      "text-emerald-600 dark:text-emerald-400",
      "bg-emerald-50 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200",
      "bg-emerald-500 dark:bg-emerald-400"
    ),
    permissions: [
      "sales.order.create",
      "sales.order.view",
      "sales.order.view_all",
      "crm.pipeline.view",
      "crm.pipeline.manage",
      "crm.pipeline.view_all",
      "sales.promotion.view",
      "sales.mpesa.initiate",
      "sales.mpesa.view",
    ],
    pages: [
      { id: "pos", label: "Point of Sale", href: "/dashboard/pos", icon: ShoppingCart },
      {
        id: "sales-orders",
        label: "Sales Orders",
        href: "/dashboard/sales/orders",
        icon: ClipboardCheck,
        permissions: ["sales.order.create", "sales.order.view", "sales.order.view_all"],
      },
      {
        id: "crm-pipeline",
        label: "CRM Pipeline",
        href: "/dashboard/crm/pipeline",
        icon: Users,
        permissions: ["crm.pipeline.view", "crm.pipeline.manage", "crm.pipeline.view_all"],
      },
      { id: "customers", label: "Customers", href: "/dashboard/crm/customers", icon: Users },
      {
        id: "mpesa",
        label: "M-Pesa Payments",
        href: "/dashboard/sales/mpesa",
        icon: Wallet,
        permissions: ["sales.mpesa.initiate", "sales.mpesa.view"],
      },
      {
        id: "promotions",
        label: "Promotions",
        href: "/dashboard/sales/promotions",
        icon: ShoppingCart,
        permissions: ["sales.promotion.view", "sales.promotion.manage", "sales.promotion.activate"],
      },
    ],
  },
  {
    id: "inventory",
    label: "Inventory",
    icon: Package,
    showSubNavigation: true,
    section: "operations",
    accent: sharedAccent(
      "text-sky-700 dark:text-sky-300",
      "text-sky-600 dark:text-sky-400",
      "bg-sky-50 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200",
      "bg-sky-500 dark:bg-sky-400"
    ),
    permissions: [
      "inventory.product.view",
      "inventory.stock.adjust",
      "inventory.product.manage",
      "inventory.count.view",
    ],
    summary: (stats) => (stats.lowStockItems ? `${stats.lowStockItems} low stock` : undefined),
    pages: [
      {
        id: "inventory-overview",
        label: "Inventory Overview",
        href: "/dashboard/inventory",
        icon: Package,
      },
      {
        id: "products",
        label: "Products",
        href: "/dashboard/products",
        icon: Package,
        permissions: ["inventory.product.view", "inventory.product.manage"],
      },
      {
        id: "stock-counts",
        label: "Stock Counts",
        href: "/dashboard/inventory/counts",
        icon: ClipboardCheck,
        permissions: ["inventory.count.view", "inventory.count.enter", "inventory.count.manage"],
      },
      {
        id: "stock-transfers",
        label: "Stock Transfers",
        href: "/dashboard/inventory/stock-transfer",
        icon: RefreshCw,
        permissions: [
          "inventory.stock.view",
          "inventory.stock.adjust",
          "inventory.transfer.request",
          "inventory.transfer.approve",
          "inventory.transfer.pick",
          "inventory.transfer.verify",
          "inventory.transfer.dispatch",
          "inventory.transfer.receive",
        ],
      },
    ],
  },
  {
    id: "procurement",
    label: "Procurement",
    icon: BookOpen,
    showSubNavigation: true,
    section: "operations",
    accent: sharedAccent(
      "text-violet-700 dark:text-violet-300",
      "text-violet-600 dark:text-violet-400",
      "bg-violet-50 text-violet-900 dark:bg-violet-500/20 dark:text-violet-200",
      "bg-violet-500 dark:bg-violet-400"
    ),
    // 'purchasing.*' are the codes the backend actually enforces; the older
    // 'procurement.*' ones are kept so existing grants keep working. Requisition
    // access is here so every user who can raise one can reach the module.
    permissions: [
      "procurement.vendor.view",
      "procurement.order.view",
      "admin.branch.manage",
      "purchasing.order.view_all",
      "purchasing.vendor.view",
      "purchasing.requisition.view",
      "purchasing.requisition.create",
      "purchasing.rfq.view",
      "purchasing.forecast.view",
      "purchasing.order.approve_standard",
      "purchasing.order.approve_high_value",
      "purchasing.order.approve_executive",
    ],
    pages: [
      {
        id: "purchasing",
        label: "Purchasing Overview",
        href: "/dashboard/purchasing",
        icon: BookOpen,
      },
      {
        id: "vendors",
        label: "Vendors",
        href: "/dashboard/purchasing/vendors",
        icon: Users,
        permissions: ["procurement.vendor.view", "admin.branch.manage", "purchasing.vendor.view"],
      },
      {
        id: "purchase-orders",
        label: "Purchase Orders",
        href: "/dashboard/purchasing/orders",
        icon: BookOpen,
        permissions: ["procurement.order.view", "admin.branch.manage", "purchasing.order.view_all"],
      },
      {
        id: "purchase-requisitions",
        label: "Requisitions",
        href: "/dashboard/purchasing/requisitions",
        icon: BookOpen,
        permissions: [
          "purchasing.requisition.view",
          "purchasing.requisition.create",
          "purchasing.requisition.approve_standard",
          "purchasing.requisition.approve_high_value",
          "purchasing.requisition.approve_executive",
          "purchasing.requisition.convert",
        ],
      },
      {
        id: "demand-forecast",
        secondary: true,
        label: "Demand Forecast",
        href: "/dashboard/purchasing/forecast",
        icon: BarChart3,
        permissions: ["purchasing.forecast.view"],
      },
      {
        id: "rfqs",
        secondary: true,
        label: "RFQs",
        href: "/dashboard/purchasing/rfqs",
        icon: ClipboardCheck,
        permissions: ["purchasing.rfq.view", "purchasing.rfq.manage", "purchasing.rfq.award"],
      },
      {
        id: "supplier-scorecards",
        secondary: true,
        label: "Supplier Scorecards",
        href: "/dashboard/purchasing/suppliers",
        icon: BarChart3,
        permissions: ["purchasing.vendor.view", "purchasing.vendor.evaluate"],
      },
      {
        id: "purchase-approvals",
        label: "PO Approvals",
        href: "/dashboard/purchasing/approvals",
        icon: Shield,
        permissions: [
          "procurement.order.view",
          "admin.branch.manage",
          "purchasing.order.approve_standard",
          "purchasing.order.approve_high_value",
          "purchasing.order.approve_executive",
        ],
      },
    ],
  },
  {
    id: "finance",
    label: "Finance",
    icon: DollarSign,
    showSubNavigation: true,
    section: "operations",
    accent: sharedAccent(
      "text-amber-700 dark:text-amber-300",
      "text-amber-600 dark:text-amber-400",
      "bg-amber-50 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200",
      "bg-amber-500 dark:bg-amber-400"
    ),
    permissions: [
      "finance.gl.view",
      "finance.voucher.create",
      "finance.voucher.view_all",
      "finance.voucher.pay",
      "finance.voucher.approve_standard",
      "finance.voucher.approve_high_value",
      "finance.voucher.approve_executive",
      "finance.pettycash.view",
      "finance.pettycash.view_all",
      "finance.pettycash.disburse",
      "finance.pettycash.manage",
      "finance.report.aging",
    ],
    pages: [
      {
        id: "finance-overview",
        label: "Finance Overview",
        href: "/dashboard/finance",
        icon: LayoutDashboard,
        permissions: ["finance.gl.view"],
      },
      {
        id: "cash-flow-dashboard",
        label: "Cash Flow",
        href: "/dashboard/finance/cash-flow",
        icon: Wallet,
        permissions: ["finance.gl.view", "finance.report.aging"],
      },
      {
        id: "profit-loss-dashboard",
        label: "Profit & Loss",
        href: "/dashboard/finance/profit-loss",
        icon: BarChart3,
        permissions: ["finance.gl.view", "finance.report.aging"],
      },
      {
        id: "general-ledger",
        label: "General Ledger",
        href: "/dashboard/finance/gl",
        icon: BookOpen,
        permissions: ["finance.gl.view"],
      },
      {
        id: "accounts-receivable",
        label: "Accounts Receivable",
        href: "/dashboard/finance/ar",
        icon: DollarSign,
        permissions: ["finance.gl.view"],
      },
      {
        id: "accounts-payable",
        label: "Accounts Payable",
        href: "/dashboard/finance/ap",
        icon: Wallet,
        permissions: ["finance.gl.view"],
      },
      {
        id: "reconciliation",
        label: "Reconciliation",
        href: "/dashboard/finance/reconciliation",
        icon: RefreshCw,
        permissions: ["finance.gl.view"],
      },
      {
        id: "aging-report",
        label: "Aging Report",
        href: "/dashboard/finance/aging",
        icon: BarChart3,
        permissions: ["finance.report.aging"],
      },
      {
        id: "expense-reports",
        secondary: true,
        label: "Expense Reports",
        href: "/dashboard/finance/expenses",
        icon: Wallet,
        permissions: [
          "finance.expense.view",
          "finance.expense.view_all",
          "finance.expense.create",
          "finance.expense.approve_standard",
          "finance.expense.approve_high_value",
          "finance.expense.approve_executive",
        ],
      },
      {
        id: "petty-cash",
        secondary: true,
        label: "Petty Cash",
        href: "/dashboard/finance/petty-cash",
        icon: Wallet,
        permissions: [
          "finance.pettycash.view",
          "finance.pettycash.view_all",
          "finance.pettycash.disburse",
          "finance.pettycash.manage",
        ],
      },
      {
        id: "payment-vouchers",
        secondary: true,
        label: "Payment Vouchers",
        href: "/dashboard/finance/vouchers",
        icon: Wallet,
        permissions: [
          "finance.voucher.create",
          "finance.voucher.view_all",
          "finance.voucher.pay",
          "finance.voucher.approve_standard",
          "finance.voucher.approve_high_value",
          "finance.voucher.approve_executive",
        ],
      },
    ],
  },
  {
    id: "human-resources",
    label: "Human Resources",
    icon: Users,
    showSubNavigation: true,
    section: "operations",
    accent: sharedAccent(
      "text-rose-700 dark:text-rose-300",
      "text-rose-600 dark:text-rose-400",
      "bg-rose-50 text-rose-900 dark:bg-rose-500/20 dark:text-rose-200",
      "bg-rose-500 dark:bg-rose-400"
    ),
    permissions: ["hr.employee.view", "hr.employee.manage", "hr.payroll.view", "hr.payroll.manage"],
    pages: [
      {
        id: "employees",
        label: "Employees",
        href: "/dashboard/employees",
        icon: Users,
        permissions: ["hr.employee.view", "hr.employee.manage"],
      },
      {
        id: "hr-overview",
        label: "HR Overview",
        href: "/dashboard/hr",
        icon: Users,
        permissions: ["hr.employee.view", "hr.employee.manage"],
      },
      {
        id: "payroll",
        label: "Payroll",
        href: "/dashboard/payroll",
        icon: Wallet,
        permissions: ["hr.payroll.view", "hr.payroll.manage"],
      },
    ],
  },
  {
    id: "fleet",
    label: "Fleet & Logistics",
    icon: Truck,
    section: "operations",
    accent: sharedAccent(
      "text-orange-700 dark:text-orange-300",
      "text-orange-600 dark:text-orange-400",
      "bg-orange-50 text-orange-900 dark:bg-orange-500/20 dark:text-orange-200",
      "bg-orange-500 dark:bg-orange-400"
    ),
    permissions: ["sales.order.view_all", "sales.order.manage"],
    // Permissions only: drivers have no system login, so a role gate here would
    // just hide the module from the managers who dispatch deliveries.
    summary: (stats) =>
      stats.pendingDeliveries ? `${stats.pendingDeliveries} pending deliveries` : undefined,
    pages: [
      { id: "fleet-overview", label: "Fleet Overview", href: "/dashboard/fleet", icon: Truck },
    ],
  },
  {
    id: "reports",
    label: "Reports",
    icon: BarChart3,
    section: "reports",
    accent: sharedAccent(
      "text-cyan-700 dark:text-cyan-300",
      "text-cyan-600 dark:text-cyan-400",
      "bg-cyan-50 text-cyan-900 dark:bg-cyan-500/20 dark:text-cyan-200",
      "bg-cyan-500 dark:bg-cyan-400"
    ),
    permissions: ["finance.reports.view", "finance.report.aging", "admin.user.manage"],
    pages: [
      { id: "reports-overview", label: "Reports", href: "/dashboard/reports", icon: BarChart3 },
    ],
  },
  {
    id: "system",
    label: "Administration",
    icon: Crown,
    showSubNavigation: true,
    section: "system",
    accent: sharedAccent(
      "text-yellow-700 dark:text-yellow-300",
      "text-yellow-600 dark:text-yellow-400",
      "bg-yellow-50 text-yellow-900 dark:bg-yellow-500/20 dark:text-yellow-200",
      "bg-yellow-500 dark:bg-yellow-400"
    ),
    // No module-level roles/permissions restriction — visibility is decided
    // per-page below so each person only sees the admin sections their
    // permissions actually grant. The module itself only disappears once
    // every page inside it has been filtered out.
    pages: [
      {
        id: "admin-overview",
        label: "Overview",
        href: "/dashboard/admin?section=overview",
        icon: LayoutDashboard,
        permissions: [
          "admin.branch.manage",
          "admin.system.view",
          "admin.user.manage",
          "admin.role.manage",
        ],
      },
      {
        id: "admin-branches",
        label: "Branches",
        href: "/dashboard/admin?section=branches",
        icon: Building2,
        permissions: ["admin.branch.manage"],
      },
      {
        id: "admin-warehouses",
        label: "Warehouses",
        href: "/dashboard/admin?section=warehouses",
        icon: Warehouse,
        permissions: [
          "admin.branch.manage",
          "inventory.warehouse.view",
          "inventory.warehouse.manage",
        ],
      },
      {
        id: "admin-users",
        label: "Users",
        href: "/dashboard/admin?section=users",
        icon: Users,
        permissions: ["admin.user.manage"],
      },
      {
        id: "admin-roles",
        label: "Roles & Permissions",
        href: "/dashboard/admin?section=roles",
        icon: Shield,
        permissions: ["admin.role.manage"],
      },
      {
        id: "admin-products",
        secondary: true,
        label: "Products",
        href: "/dashboard/admin?section=products",
        icon: Package,
        permissions: ["inventory.product.view", "inventory.product.manage"],
      },
      {
        id: "admin-sales",
        secondary: true,
        label: "Sales",
        href: "/dashboard/admin?section=sales",
        icon: ShoppingCart,
        permissions: ["sales.order.view_all"],
      },
      {
        id: "admin-deliveries",
        secondary: true,
        label: "Deliveries",
        href: "/dashboard/admin?section=deliveries",
        icon: Truck,
        permissions: ["sales.order.view_all", "sales.order.manage"],
      },
      {
        id: "admin-finance",
        secondary: true,
        label: "Finance",
        href: "/dashboard/admin?section=finance",
        icon: DollarSign,
        permissions: ["finance.gl.view"],
      },
      {
        id: "admin-payroll",
        secondary: true,
        label: "Payroll",
        href: "/dashboard/admin?section=payroll",
        icon: Wallet,
        permissions: ["hr.payroll.view", "hr.payroll.manage"],
      },
      {
        id: "admin-audit-trail",
        secondary: true,
        label: "Audit Trail",
        href: "/dashboard/audit",
        icon: Shield,
        permissions: ["audit.log.view", "admin.user.manage"],
      },
      {
        id: "admin-credit-notes",
        secondary: true,
        label: "Credit Notes",
        href: "/dashboard/admin?section=credit_notes",
        icon: RefreshCw,
        permissions: ["sales.order.view_all", "finance.gl.view"],
      },
    ],
  },
  {
    id: "settings",
    label: "Settings",
    icon: Settings,
    section: "settings",
    accent: sharedAccent(
      "text-slate-700 dark:text-slate-200",
      "text-slate-600 dark:text-slate-400",
      "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white",
      "bg-slate-400 dark:bg-slate-300"
    ),
    // Open to every signed-in user: a role allow-list here silently hid Settings
    // from cashiers and any role missing from the list.
    pages: [{ id: "settings", label: "Settings", href: "/dashboard/settings", icon: Settings }],
  },
];

export const ADMIN_NAVIGATION_GROUPS: AdminNavigationGroup[] = [
  {
    label: "System",
    pages: [
      {
        id: "overview",
        label: "Overview",
        href: "/dashboard/admin?section=overview",
        icon: LayoutDashboard,
      },
    ],
  },
  {
    label: "Infrastructure",
    pages: [
      {
        id: "branches",
        label: "Branches",
        href: "/dashboard/admin?section=branches",
        icon: Building2,
      },
      {
        id: "warehouses",
        label: "Warehouses",
        href: "/dashboard/admin?section=warehouses",
        icon: Warehouse,
      },
    ],
  },
  {
    label: "Security & Users",
    pages: [
      { id: "users", label: "Users", href: "/dashboard/admin?section=users", icon: Users },
      {
        id: "roles",
        label: "Roles & Permissions",
        href: "/dashboard/admin?section=roles",
        icon: Shield,
      },
    ],
  },
  {
    label: "Business Operations",
    pages: [
      {
        id: "products",
        label: "Products",
        href: "/dashboard/admin?section=products",
        icon: Package,
      },
      { id: "sales", label: "Sales", href: "/dashboard/admin?section=sales", icon: ShoppingCart },
      {
        id: "deliveries",
        label: "Deliveries",
        href: "/dashboard/admin?section=deliveries",
        icon: Truck,
      },
    ],
  },
  {
    label: "Finance",
    pages: [
      {
        id: "finance",
        label: "Finance",
        href: "/dashboard/admin?section=finance",
        icon: DollarSign,
      },
      { id: "payroll", label: "Payroll", href: "/dashboard/admin?section=payroll", icon: Wallet },
      {
        id: "credit-notes",
        label: "Credit Notes",
        href: "/dashboard/admin?section=credit_notes",
        icon: RefreshCw,
      },
    ],
  },
];

/** Legacy role codes that bypass every navigation permission check. */
export const ADMIN_ROLE_CODES: readonly string[] = ["admin", "super_admin", "erp_admin"];

export function canAccessNavigationItem(
  item: Pick<NavigationModule | NavigationPage, "permissions" | "roles">,
  role: string,
  hasAnyPermission: (permissions: string[]) => boolean
) {
  if (ADMIN_ROLE_CODES.includes(role)) return true;
  return (
    (!item.permissions?.length || hasAnyPermission(item.permissions)) &&
    (!item.roles?.length || item.roles.includes(role))
  );
}

/**
 * Extracts the `section` query value from an admin page href
 * ("/dashboard/admin?section=branches" -> "branches"). Defaults to
 * "overview" for the bare "/dashboard/admin" case.
 */
export function sectionFromAdminHref(href: string): string {
  return href.split("?section=")[1] ?? "overview";
}

/**
 * Single source of truth mapping each admin-dashboard section to the
 * permissions required to view it. Derived directly from the "system"
 * module's pages above, so the sidebar and the page-level access guard
 * in app/dashboard/admin/page.tsx can never drift out of sync.
 */
export const ADMIN_SECTION_PERMISSIONS: Record<string, string[]> = Object.fromEntries(
  (NAVIGATION_MODULES.find((m) => m.id === "system")?.pages ?? [])
    .filter((p) => p.href.startsWith("/dashboard/admin"))
    .map((p) => [sectionFromAdminHref(p.href), p.permissions ?? []])
);
