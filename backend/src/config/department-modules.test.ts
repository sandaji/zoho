import { test } from "node:test";
import assert from "node:assert/strict";
import { departmentAllows } from "./department-modules";

test("sales departments can use explicitly granted cashier session permissions", () => {
  assert.equal(departmentAllows(["sales"], "cashier.session.open"), true);
  assert.equal(departmentAllows(["sales"], "cashier.session.view_all"), true);
  assert.equal(departmentAllows(["sales"], "sales.order.view_own"), true);
});

test("cashier session permissions remain excluded from unrelated departments", () => {
  assert.equal(departmentAllows(["finance"], "cashier.session.open"), false);
});
