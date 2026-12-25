/**
 * One-time backfill: ledger entries for goods receipts (GRNs) booked before
 * PurchasingService.receiveGoods started posting to the general ledger.
 *
 * Before that change a goods receipt created the stock batch and an AP bill but
 * no journal entry, and the bill left VAT out (the LPO adds 16% on top of the
 * unit prices). So for every older GRN this script:
 *
 *   1. Posts the missing entry, the same one receiveGoods posts today:
 *        Dr Inventory Asset (1200)       stocked goods at the LPO price
 *        Dr Non-Stock Purchases (6900)   service / internal-use lines
 *        Dr VAT control (2001)           input VAT
 *        Cr Accounts Payable (2100)      the bill, VAT included
 *      dated on the day the goods were received when that fiscal period is
 *      still open, otherwise today (the description says when it was received).
 *   2. Brings the AP bill up to the VAT-inclusive amount, and adjusts the
 *      vendor's balance by the same difference. Only bills that match the
 *      old VAT-exclusive figure are touched; a bill that already includes VAT
 *      (for example the seeded ones) or that differs from the receipt is left
 *      alone and reported.
 *   3. Records the input VAT in the VAT register (VATTransaction).
 *
 * Safe to re-run: each entry is keyed on its GRN, so a GRN that already has an
 * entry is skipped.
 *
 * Money already paid to the vendor is not touched. If a bill was fully paid
 * VAT-exclusive, adding the VAT reopens it as "partial" for the VAT amount,
 * because that is what is now owed to the vendor.
 *
 * Run with:
 *   cd backend
 *   npx tsx scripts/backfill-grn-journals.ts            # dry run: prints the plan, writes nothing
 *   npx tsx scripts/backfill-grn-journals.ts --apply    # post the entries and update the bills
 */
import "dotenv/config";
import { prisma } from "../src/core/database/db";
import { APStatus } from "../src/generated/enums.js";
import { Prisma } from "../src/generated";
import { AccountingService } from "../src/modules/finance/services/accounting.service";

const apply = process.argv.includes("--apply");
const kes = (n: number) => `KSh ${Math.round(n).toLocaleString("en-KE")}`;
const day = (d: Date) => d.toISOString().slice(0, 10);

type Skip = { grn: string; reason: string };

async function findOpenPeriod(date: Date) {
  return prisma.fiscalPeriod.findFirst({
    where: { startDate: { lte: date }, endDate: { gte: date }, status: "open" },
  });
}

async function main() {
  console.log(
    apply
      ? "APPLY mode: ledger entries will be posted and AP bills updated."
      : "DRY RUN: nothing will be written. Re-run with --apply to post.",
  );

  const grns = await prisma.goodsReceiptNote.findMany({
    where: { status: "COMPLETED" },
    include: {
      items: { include: { purchaseOrderItem: true } },
      purchaseOrder: { include: { vendor: true } },
      accountPayable: true,
    },
    orderBy: { receivedAt: "asc" },
  });

  const alreadyPosted = await prisma.journalHeader.findMany({
    where: {
      OR: [
        { source_type: "GRN", source_id: { in: grns.map((g) => g.id) } },
        { idempotencyKey: { in: grns.map((g) => `grn:${g.id}`) } },
      ],
    },
    select: { source_id: true, idempotencyKey: true },
  });
  const postedIds = new Set<string>();
  for (const h of alreadyPosted) {
    if (h.source_id) postedIds.add(h.source_id);
    if (h.idempotencyKey?.startsWith("grn:")) postedIds.add(h.idempotencyKey.slice(4));
  }

  console.log(`Found ${grns.length} goods receipts; ${postedIds.size} already have a ledger entry.\n`);

  const skipped: Skip[] = [];
  const warnings: string[] = [];
  const vendorChange = new Map<string, { name: string; change: number }>();
  let posted = 0;
  let totalInventory = 0;
  let totalNonStock = 0;
  let totalVat = 0;
  let totalApChange = 0;
  let billsAdjusted = 0;
  let failed = 0;

  for (const grn of grns) {
    if (postedIds.has(grn.id)) continue;

    const po = grn.purchaseOrder;
    let stocked = 0;
    let nonStock = 0;
    for (const item of grn.items) {
      const value = item.qtyReceived * item.purchaseOrderItem.unitPrice;
      if (item.purchaseOrderItem.lineType === "STOCKED") stocked += value;
      else nonStock += value;
    }
    const exVat = stocked + nonStock;
    const vatRate = po.subtotal > 0 ? po.tax / po.subtotal : 0.16;
    const inventoryAmount = Math.round(stocked);
    const nonStockAmount = Math.round(nonStock);
    const vatAmount = Math.round(exVat * vatRate);
    const gross = inventoryAmount + nonStockAmount + vatAmount;

    if (gross <= 0) {
      skipped.push({ grn: grn.grnNumber, reason: "nothing received to value" });
      continue;
    }

    // Date and period: the day it was received if that period is still open.
    let entryDate = grn.receivedAt;
    let period = await findOpenPeriod(entryDate);
    let note = "";
    if (!period) {
      entryDate = new Date();
      period = await findOpenPeriod(entryDate);
      note = ` (backfill; goods received ${day(grn.receivedAt)})`;
    }
    if (!period) {
      skipped.push({ grn: grn.grnNumber, reason: "no open fiscal period to post into" });
      continue;
    }

    // Does the AP bill need bringing up to the VAT-inclusive amount?
    const ap = grn.accountPayable;
    let newBalance: number | null = null;
    let newStatus: APStatus | null = null;
    if (!ap) {
      warnings.push(`${grn.grnNumber}: no AP bill exists for this receipt, so only the ledger entry is posted.`);
    } else if (vatAmount > 0 && Math.abs(ap.total_amount - exVat) < 1) {
      newBalance = Math.max(0, gross - ap.paid_amount);
      newStatus =
        newBalance <= 0
          ? APStatus.paid
          : ap.paid_amount > 0 || ap.status === APStatus.paid
            ? APStatus.partial
            : ap.status;
    } else if (Math.abs(ap.total_amount - gross) >= 1) {
      warnings.push(
        `${grn.grnNumber}: bill ${ap.bill_no} is ${kes(ap.total_amount)} but the receipt is worth ${kes(gross)} with VAT (${kes(exVat)} without). Bill left as it is; the ledger entry uses the receipt value.`,
      );
    }
    const balanceChange = ap && newBalance !== null ? newBalance - ap.balance : 0;

    console.log(
      `${grn.grnNumber} (${po.poNumber}, ${po.vendor.name}): inventory ${kes(inventoryAmount)}` +
        (nonStockAmount ? `, non-stock ${kes(nonStockAmount)}` : "") +
        `, VAT ${kes(vatAmount)}, payable ${kes(gross)}, dated ${day(entryDate)}${note ? " [today]" : ""}` +
        (newBalance !== null ? `, bill ${ap!.bill_no} -> ${kes(gross)}` : ""),
    );

    if (!apply) {
      posted++;
      totalInventory += inventoryAmount;
      totalNonStock += nonStockAmount;
      totalVat += vatAmount;
      if (newBalance !== null) {
        billsAdjusted++;
        totalApChange += balanceChange;
        const v = vendorChange.get(po.vendorId) ?? { name: po.vendor.name, change: 0 };
        v.change += balanceChange;
        vendorChange.set(po.vendorId, v);
      }
      continue;
    }

    try {
      await prisma.$transaction(
        async (tx) => {
          const entry = await AccountingService.recordGoodsReceipt(tx, {
            grnId: grn.id,
            grnNumber: grn.grnNumber,
            poNumber: po.poNumber,
            vendorName: po.vendor.name,
            branchId: po.branchId,
            userId: grn.receivedById,
            inventoryAmount,
            nonStockAmount,
            vatAmount,
            entryDate,
            periodId: period!.id,
            description: `Goods received ${grn.grnNumber} (${po.poNumber}) - ${po.vendor.name}${note}`,
          });
          // The accounting service skips (and logs) a missing fiscal period instead of throwing.
          if (!entry) throw new Error("not posted: no open fiscal period");

          if (ap && newBalance !== null && newStatus !== null) {
            await tx.accountPayable.update({
              where: { id: ap.id },
              data: {
                total_amount: gross,
                balance: newBalance,
                status: newStatus,
                paid_date: newBalance > 0 ? null : ap.paid_date,
              },
            });
            if (balanceChange !== 0) {
              await tx.vendor.update({
                where: { id: po.vendorId },
                data: { currentBalance: { increment: balanceChange } },
              });
            }
          }

          if (vatAmount > 0) {
            const existingVat = await tx.vATTransaction.findFirst({
              where: { vat_type: "INPUT", source_type: "GRN", source_id: grn.id },
              select: { id: true },
            });
            if (!existingVat) {
              const count = await tx.vATTransaction.count();
              await tx.vATTransaction.create({
                data: {
                  transaction_no: `VT-BF-${grn.grnNumber}-${count + 1}`,
                  vat_type: "INPUT",
                  source_type: "GRN",
                  source_id: grn.id,
                  taxable_amount: new Prisma.Decimal(inventoryAmount + nonStockAmount),
                  vat_rate: new Prisma.Decimal(Math.round(vatRate * 10000) / 100),
                  vat_amount: new Prisma.Decimal(vatAmount),
                  is_claimable: true,
                  branch_id: po.branchId,
                  created_by: grn.receivedById,
                },
              });
            }
          }
        },
        { timeout: 30000 },
      );
      posted++;
      totalInventory += inventoryAmount;
      totalNonStock += nonStockAmount;
      totalVat += vatAmount;
      if (newBalance !== null) {
        billsAdjusted++;
        totalApChange += balanceChange;
        const v = vendorChange.get(po.vendorId) ?? { name: po.vendor.name, change: 0 };
        v.change += balanceChange;
        vendorChange.set(po.vendorId, v);
      }
    } catch (err) {
      failed++;
      console.error(`  FAILED ${grn.grnNumber}:`, err instanceof Error ? err.message : err);
    }
  }

  console.log("\n--- Summary ---");
  console.log(`${apply ? "Posted" : "Would post"} ${posted} ledger entries.`);
  console.log(`  Inventory debited:      ${kes(totalInventory)}`);
  if (totalNonStock) console.log(`  Non-stock purchases:    ${kes(totalNonStock)}`);
  console.log(`  Input VAT:              ${kes(totalVat)}`);
  console.log(`  Accounts Payable credit: ${kes(totalInventory + totalNonStock + totalVat)}`);
  console.log(`${apply ? "Updated" : "Would update"} ${billsAdjusted} AP bills; amounts owed to vendors change by ${kes(totalApChange)} in total.`);
  for (const v of vendorChange.values()) {
    if (v.change !== 0) console.log(`  ${v.name}: ${v.change > 0 ? "+" : ""}${kes(v.change)}`);
  }
  if (skipped.length) {
    console.log(`\nSkipped ${skipped.length}:`);
    for (const s of skipped) console.log(`  ${s.grn}: ${s.reason}`);
  }
  if (warnings.length) {
    console.log(`\nWarnings (${warnings.length}):`);
    for (const w of warnings) console.log(`  ${w}`);
  }
  if (failed) console.log(`\n${failed} receipts failed; see the errors above. They were not partly posted.`);
  if (!apply) console.log("\nRe-run with --apply to post these.");
}

main()
  .catch((err) => {
    console.error("Backfill failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
