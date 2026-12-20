-- Each cashier may have only one active register session per branch.
-- A partial index lets historical CLOSED/DISCREPANCY/RECONCILED sessions coexist.
CREATE UNIQUE INDEX "cashier_sessions_one_open_per_user_branch"
ON "cashier_sessions" ("userId", "branchId")
WHERE "status" = 'OPEN';
