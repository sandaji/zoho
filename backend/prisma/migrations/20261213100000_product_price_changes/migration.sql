-- Price change log for products (cost and selling price).
CREATE TABLE IF NOT EXISTS "product_price_changes" (
    "id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "old_cost" DOUBLE PRECISION NOT NULL,
    "new_cost" DOUBLE PRECISION NOT NULL,
    "old_price" DOUBLE PRECISION NOT NULL,
    "new_price" DOUBLE PRECISION NOT NULL,
    "changed_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_price_changes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "product_price_changes_product_id_created_at_idx"
    ON "product_price_changes"("product_id", "created_at");
