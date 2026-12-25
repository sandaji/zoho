/**
 * Next.js Edge Proxy — Route Access Control
 *
 * Runs before every request on matching paths.
 * Reads auth_user and auth_token from cookies set at login.
 * Enforces role-based access server-side — cannot be bypassed by client navigation.
 */
import { NextRequest, NextResponse } from "next/server";
import { getRoleDashboardRoute } from "./lib/role-routing";

const PROTECTED_ROUTES: { path: string; allowedRoles: string[] }[] = [
  { path: "/dashboard/admin",      allowedRoles: ["admin"] },
  { path: "/dashboard/employees",  allowedRoles: ["admin", "hr", "hr_manager", "hr_officer", "branch_manager"] },
  { path: "/dashboard/finance",    allowedRoles: ["admin", "ceo", "accountant", "manager", "branch_manager", "finance_manager", "branch_finance_manager", "senior_accountant", "junior_accountant", "director", "petty_cash_custodian"] },
  { path: "/dashboard/payroll",    allowedRoles: ["admin", "hr", "hr_manager", "accountant", "finance_manager", "branch_finance_manager"] },
  { path: "/dashboard/fleet",      allowedRoles: ["admin", "driver", "manager", "branch_manager"] },
  { path: "/dashboard/pos",        allowedRoles: ["admin", "cashier", "manager", "branch_manager", "sales_rep", "sales_manager"] },
  { path: "/dashboard/inventory",  allowedRoles: ["admin", "ceo", "warehouse_staff", "manager", "branch_manager"] },
  { path: "/dashboard/purchasing", allowedRoles: ["admin", "procurement", "procurement_officer", "manager", "branch_manager"] },
  { path: "/dashboard/branches",   allowedRoles: ["admin"] },
  { path: "/dashboard/crm",        allowedRoles: ["admin", "manager", "branch_manager", "sales_rep", "sales_manager", "procurement", "procurement_officer"] },
  { path: "/dashboard/hr",         allowedRoles: ["admin", "hr", "hr_manager", "hr_officer", "branch_manager", "director"] },
  { path: "/dashboard/warehouse",  allowedRoles: ["admin", "warehouse_staff", "manager", "branch_manager"] },
  { path: "/dashboard/reports",    allowedRoles: ["admin", "manager", "branch_manager", "accountant", "finance_manager", "branch_finance_manager", "senior_accountant", "director"] },
  { path: "/dashboard/audit",      allowedRoles: ["admin", "ceo", "auditor", "director", "finance_manager", "manager"] },
  { path: "/dashboard/integrations", allowedRoles: ["admin", "director"] },
  {
    path: "/dashboard/executive",
    allowedRoles: [
      "admin",
      "ceo",
      "director",
      "manager",
      "branch_manager",
      "finance_manager",
      "sales_manager",
      "warehouse_manager",
      "inventory_manager",
    ],
  },
];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const authToken   = request.cookies.get("auth_token")?.value;
  const authUserRaw = request.cookies.get("auth_user")?.value;
  const isAuthenticated = !!(authToken && authUserRaw);

  // Read the FULL set of roles a user holds. Access can come from the
  // legacy single User.role column, the modern multi-role RBAC system
  // (RoleAssignment -> Role), or both — the login response already merges
  // both into `roles`. Checking only the singular `role` field here would
  // silently block anyone whose access was granted purely through the
  // newer RBAC system (e.g. finance_manager, branch_finance_manager,
  // senior_accountant, hr_manager — none of which exist as a legacy
  // User.role value for most accounts).
  let userRoles: string[] = [];
  if (authUserRaw) {
    try {
      const user = JSON.parse(decodeURIComponent(authUserRaw));
      const roles = [
        ...(Array.isArray(user?.roles) ? user.roles : []),
        ...(typeof user?.role === "string" ? [user.role] : []),
      ];
      userRoles = [...new Set(roles.map((role: string) => {
        const normalized = role.toLowerCase();
        return normalized === "super_admin" || normalized === "erp_admin"
          ? "admin"
          : normalized;
      }))];
    } catch {
      // Malformed cookie — treat as unauthenticated
    }
  }

  // 1. All /dashboard routes require authentication
  if (pathname.startsWith("/dashboard") && !isAuthenticated) {
    // POS pages send people to the POS sign-in (username + password)
    const loginPath = pathname.startsWith("/dashboard/pos")
      ? "/auth/pos-login"
      : "/auth/login";
    const loginUrl = new URL(loginPath, request.url);
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Keep CEO sessions out of the generic launcher. That page starts module
  // badge loading; the executive workspace is their home route instead.
  if ((pathname === "/dashboard" || pathname === "/dashboard/") && userRoles.includes("ceo")) {
    return NextResponse.redirect(new URL("/dashboard/executive", request.url));
  }

  // 2. Role-gated routes — find the most specific matching path
  const matchedRoute = PROTECTED_ROUTES.find((r) => pathname.startsWith(r.path));
  if (matchedRoute && !matchedRoute.allowedRoles.some((r) => userRoles.includes(r))) {
    // Reuse the same priority-based resolution used right after login
    // (role-routing.ts) rather than a second, separately-maintained
    // fallback map, so the two can't drift out of sync with each other.
    const fallback = userRoles.length > 0 ? getRoleDashboardRoute(userRoles) : "/dashboard";
    // Silent redirect — no toast, the link simply doesn't appear in the UI
    return NextResponse.redirect(new URL(fallback, request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|auth|api).*)"],
};
