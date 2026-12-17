-- Add the employee access ID used by the department-based login flow.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "access_id" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "users_access_id_key" ON "users"("access_id");
