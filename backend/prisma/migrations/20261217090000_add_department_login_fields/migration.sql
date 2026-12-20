ALTER TABLE "departments"
ADD COLUMN "code" TEXT,
ADD COLUMN "modules" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE UNIQUE INDEX "departments_code_key" ON "departments"("code");
