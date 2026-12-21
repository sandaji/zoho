/*
  Warnings:

  - You are about to drop the column `journal_entry_id` on the `bank_statement_lines` table. All the data in the column will be lost.
  - You are about to drop the `journal_entries` table. If the table is not empty, all the data it contains will be lost.
  - A unique constraint covering the columns `[idempotencyKey]` on the table `ap_payments` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[idempotencyKey]` on the table `ar_payments` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[idempotencyKey]` on the table `journal_headers` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[idempotencyKey]` on the table `payments` will be added. If there are existing duplicate values, this will fail.

*/
-- DropForeignKey
ALTER TABLE "bank_statement_lines" DROP CONSTRAINT "bank_statement_lines_journal_entry_id_fkey";

-- DropForeignKey
ALTER TABLE "grn_items" DROP CONSTRAINT "grn_items_productId_fkey";

-- DropForeignKey
ALTER TABLE "journal_entries" DROP CONSTRAINT "journal_entries_account_id_fkey";

-- DropForeignKey
ALTER TABLE "journal_entries" DROP CONSTRAINT "journal_entries_journal_id_fkey";

-- DropForeignKey
ALTER TABLE "journal_entries" DROP CONSTRAINT "journal_entries_period_id_fkey";

-- DropForeignKey
ALTER TABLE "purchase_order_items" DROP CONSTRAINT "purchase_order_items_productId_fkey";

-- DropIndex
DROP INDEX "bank_statement_lines_journal_entry_id_key";

-- AlterTable
ALTER TABLE "ap_payments" ADD COLUMN     "idempotencyKey" TEXT;

-- AlterTable
ALTER TABLE "ar_payments" ADD COLUMN     "idempotencyKey" TEXT;

-- AlterTable
ALTER TABLE "bank_statement_lines" DROP COLUMN "journal_entry_id";

-- AlterTable
ALTER TABLE "journal_headers" ADD COLUMN     "idempotencyKey" TEXT;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "idempotencyKey" TEXT;

-- DropTable
DROP TABLE "journal_entries";

-- CreateIndex
CREATE UNIQUE INDEX "ap_payments_idempotencyKey_key" ON "ap_payments"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "ar_payments_idempotencyKey_key" ON "ar_payments"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "journal_headers_idempotencyKey_key" ON "journal_headers"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "payments_idempotencyKey_key" ON "payments"("idempotencyKey");

-- AddForeignKey
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grn_items" ADD CONSTRAINT "grn_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
