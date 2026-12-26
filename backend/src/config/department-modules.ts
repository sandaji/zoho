/**
 * What each department module unlocks.
 *
 * A department lists module keys (Department.modules). A person can only use a
 * permission their role grants if it also falls inside one of those modules.
 * So the department decides which modules load, and the person's roles decide
 * what they can do inside them.
 */
export const DEPARTMENT_MODULES: Record<string, string[]> = {
  petty_cash: ["finance.pettycash."],
  aging: ["finance.report.aging", "finance.reports."],
  // finance.gl.* also covers the AR, AP and reconciliation screens today
  journal: ["finance.gl."],
  payments: ["finance.payment.", "finance.invoice.", "finance.voucher."],
  expenses: ["finance.expense."],
  finance_settings: ["finance.settings.", "finance.periods."],
  sales: ["sales.", "crm.", "pos.", "cashier."],
  inventory: ["inventory."],
  procurement: ["purchasing.", "procurement."],
  hr: ["hr."],
  administration: ["admin.", "audit.", "integrations.", "org."],
};

/** Available to every department, so long as a role grants it. */
const COMMON_PREFIXES = [
  "messaging.",
  "dashboard.",
  "purchasing.requisition.",
  "finance.expense.create",
  "finance.expense.view",
];

export function departmentAllows(modules: string[], permission: string): boolean {
  // Departments not configured yet keep their current access
  if (modules.length === 0) return true;

  // Approvals cross departments (manager, finance office, MD), so the role decides
  if (permission.includes(".approve") || permission.includes(".acknowledge")) return true;

  const prefixes = [
    ...COMMON_PREFIXES,
    ...modules.flatMap((key) => DEPARTMENT_MODULES[key] ?? []),
  ];
  return prefixes.some((prefix) => permission.startsWith(prefix));
}
