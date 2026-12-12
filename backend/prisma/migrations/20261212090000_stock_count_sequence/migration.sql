CREATE TABLE "stock_count_sequences" (
    "year" INTEGER NOT NULL,
    "next_number" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "stock_count_sequences_pkey" PRIMARY KEY ("year")
);
