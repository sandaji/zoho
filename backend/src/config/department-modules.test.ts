/**
 * Department module rules. No database needed.
 * Run from backend/:   npm run test:unit
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { departmentAllows, DEPARTMENT_MODULES } from "./department-modules";

describe("departmentAllows", () => {
  test("a department with no modules is not restricted yet", () => {
    assert.equal(departmentAllows([], "finance.gl.view"), true);
    assert.equal(departmentAllows([], "admin.user.manage"), true);
  });

  test("only the department's modules are allowed", () => {
    const accounts = ["petty_cash", "aging", "journal"];
    assert.equal(departmentAllows(accounts, "finance.pettycash.disburse"), true);
    assert.equal(departmentAllows(accounts, "finance.report.aging"), true);
    assert.equal(departmentAllows(accounts, "finance.gl.view"), true);
    assert.equal(departmentAllows(accounts, "hr.payroll.manage"), false);
    assert.equal(departmentAllows(accounts, "inventory.stock.adjust"), false);
    assert.equal(departmentAllows(accounts, "admin.user.manage"), false);
  });

  test("approvals and acknowledgements work across departments", () => {
    assert.equal(departmentAllows(["inventory"], "purchasing.order.approve_executive"), true);
    assert.equal(departmentAllows(["inventory"], "finance.expense.approve_standard"), true);
  });

  test("everyone can raise a requisition", () => {
    assert.equal(departmentAllows(["hr"], "purchasing.requisition.create"), true);
    assert.equal(departmentAllows(["hr"], "purchasing.order.create"), false);
  });

  test("every module lists at least one permission prefix", () => {
    for (const [key, prefixes] of Object.entries(DEPARTMENT_MODULES)) {
      assert.ok(prefixes.length > 0, `${key} has no prefixes`);
    }
  });
});
