/**
 * Repair: ledger entries for sales and credit notes that were completed while no
 * fiscal period was open.
 *
 * A till sale, a converted quote, a direct invoice or an approved credit note is never
 * blocked by a missing fiscal period: the sale goes through, the stock and the treasury
 * are updated, but the ledger entry is skipped (and logged as "LEDGER GAP"). Revenue,
 * VAT, receivables, cash and cost of goods sold stay out of the books until the entry is
 * posted. The Cash Flow and Profit & Loss dashboards flag the gap; this posts it.
 *
 * For every invoice (PAID, PARTIALLY_PAID, SENT) and approved credit note that has no
 * ledger entry it posts the one the sale would have had:
 *   - invoice:      Dr cash / M-Pesa / bank for what was taken with the sale, Dr receivables
 *                   for the rest, Cr revenue, Cr VAT; Dr cost of goods sold, Cr inventory.
 *   - credit note:  Dr revenue, Dr VAT; Cr cash paid out, the customer's account, or credit held;
 *                   Dr inventory, Cr cost of goods sold for the returned stock.
 * The treasury movement was already booked when the sale was made and is NOT booked again.
 *
 * Two things are estimates, and the entry's description says so:
 *  - Cost of goods sold. The cost of each sale is not stored, so it is worked out from the
 *    product's current cost price, not the FIFO cost at the time.
 *  - The refund method of a credit note is read from its note ("Settlement: Cash refund ...").
 *
 * Entries are dated the day of the sale when that fiscal period is open, otherwise today.
 *
 * It also reverses the ledger entries of voided invoices whose void was made while no fiscal
 * period was open (a sale can always be voided at the till; the reversal is what was skipped).
 * Reversals are dated today and are keyed on the entry they undo, so none is ever posted twice.
 *
 * Run this BEFORE backfill-invoice-payment-journals.ts: payments taken later on these
 * invoices can only be posted once the invoice itself is in the ledger.
 *
 * Safe to re-run: each entry is keyed on its document.
 *
 *   cd backend
 *   npx tsx scripts/backfill-sale-journals.ts            # dry run: prints the plan, writes nothing
 *   npx tsx scripts/backfill-sale-journals.ts --apply    # post the entries
 */
import "dotenv/config";
import { prisma } from "../src/core/database/db";
import { AccountingService } from "../src/modules/finance/services/accounting.service";
import { PeriodService } from "../src/modules/finance/services/period.service";
import { JournalEntryService } from "../src/modules/finance/services/journal-entry.service";

const apply = process.argv.includes("--apply");
const CHUNK = 300;

const kes = (n: number) => `KSh ${Math.round(n).toLocaleString("en-KE")}`;
const day = (d: Date) => d.toISOString().slice(0, 10);

async function main() {
  console.log(
    apply
      ? "APPLY mode: ledger entries will be posted."
      : "DRY RUN: nothing will be written. Re-run with --apply to post.",
  );

  // A new calendar year may not have its fiscal year yet.
  await PeriodService.ensureFiscalYearFor(new Date());
  const openPeriods = await prisma.fiscalPeriod.findMany({ where: { status: "open" } });
  const periodFor = (date: Date) =>
    openPeriods.find((p) => p.startDate <= date && p.endDate >= date) ?? null;

  const docs = await prisma.salesDocument.findMany({
    where: {
      OR: [
        { type: "INVOICE", status: { in: ["PAID", "PARTIALLY_PAID", "SENT"] } },
        { type: "CREDIT_NOTE", status: "CLOSED" },
      ],
    },
    select: {
      id: true,
      documentId: true,
      type: true,
      branchId: true,
      customerId: true,
      issueDate: true,
      createdAt: true,
      tax: true,
      total: true,
      subtotal: true,
      notes: true,
      createdById: true,
      approvedById: true,
      items: { select: { productId: true, quantity: true } },
      payments: { select: { amount: true, method: true, createdAt: true } },
    },
    orderBy: { issueDate: "asc" },
  });

  // Which of them have no ledger entry?
  const missing: typeof docs = [];
  for (let i = 0; i < docs.length; i += CHUNK) {
    const chunk = docs.slice(i, i + CHUNK);
    const ids = chunk.map((d) => d.id);
    const headers = await prisma.journalHeader.findMany({
      where: {
        OR: [
          { source_type: "SALES_DOCUMENT", source_id: { in: ids } },
          { idempotencyKey: { in: ids.flatMap((id) => [`sale:${id}`, `credit-note:${id}`]) } },
        ],
      },
      select: { source_id: true, idempotencyKey: true },
    });
    const done = new Set<string>();
    for (const h of headers) {
      if (h.source_id) done.add(h.source_id);
      if (h.idempotencyKey?.startsWith("sale:")) done.add(h.idempotencyKey.slice("sale:".length));
      if (h.idempotencyKey?.startsWith("credit-note:")) {
        done.add(h.idempotencyKey.slice("credit-note:".length));
      }
    }
    for (const d of chunk) if (!done.has(d.id)) missing.push(d);
  }
  console.log(`Checked ${docs.length} sales and credit notes; ${missing.length} have no ledger entry.\n`);

  // Current cost prices, for the cost-of-goods estimate
  const productIds = [...new Set(missing.flatMap((d) => d.items.map((i) => i.productId)))];
  const products = productIds.length
    ? await prisma.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, cost_price: true },
      })
    : [];
  const costOf = new Map(products.map((p) => [p.id, p.cost_price ?? 0]));

  interface Plan {
    doc: (typeof docs)[number];
    kind: "sale" | "credit_note";
    entryDate: Date;
    periodId: string;
    note: string;
    // sale
    amountPaid: number;
    paymentMethod: string;
    cogs: number;
    // credit note
    settlement: "CASH" | "ACCOUNT" | "HELD";
  }
  const plan: Plan[] = [];
  let noPeriod = 0;
  const now = new Date();

  for (const doc of missing) {
    let entryDate = doc.issueDate;
    let period = periodFor(entryDate);
    let note = "";
    if (!period) {
      entryDate = now;
      period = periodFor(now);
      note = `; made ${day(doc.issueDate)}`;
    }
    if (!period) {
      noPeriod++;
      continue;
    }

    if (doc.type === "INVOICE") {
      // What was taken with the sale itself (payments created with the invoice, not later ones)
      const atSale = doc.payments.filter(
        (p) => p.method !== "credit" && Math.abs(p.createdAt.getTime() - doc.createdAt.getTime()) < 60_000,
      );
      const paid = atSale.reduce((s, p) => s + p.amount, 0);
      plan.push({
        doc,
        kind: "sale",
        entryDate,
        periodId: period.id,
        note,
        amountPaid: Math.min(Math.round(paid), Math.round(doc.total)),
        paymentMethod: atSale[0]?.method ?? "credit",
        cogs: doc.items.reduce(
          (s, i) => s + Math.floor(Math.abs(i.quantity) * (costOf.get(i.productId) ?? 0)),
          0,
        ),
        settlement: "ACCOUNT",
      });
    } else {
      plan.push({
        doc,
        kind: "credit_note",
        entryDate,
        periodId: period.id,
        note,
        amountPaid: 0,
        paymentMethod: "cash",
        cogs: doc.items.reduce(
          (s, i) => s + Math.round(Math.abs(i.quantity) * (costOf.get(i.productId) ?? 0)),
          0,
        ),
        settlement: /cash refund/i.test(doc.notes ?? "")
          ? "CASH"
          : doc.customerId
            ? "ACCOUNT"
            : "HELD",
      });
    }
  }

  const SHOW = 40;
  console.log(`Entries to post: ${plan.length}${plan.length > SHOW ? ` (showing the first ${SHOW})` : ""}`);
  for (const p of plan.slice(0, SHOW)) {
    const total = Math.abs(p.doc.total);
    console.log(
      p.kind === "sale"
        ? `  ${p.doc.documentId}  ${day(p.doc.issueDate)}  sale         ${kes(total)}  taken ${kes(p.amountPaid)} (${p.paymentMethod}), on account ${kes(total - p.amountPaid)}, cost ~${kes(p.cogs)}${p.note ? "  [dated today]" : ""}`
        : `  ${p.doc.documentId}  ${day(p.doc.issueDate)}  credit note  ${kes(total)}  ${p.settlement}, cost back ~${kes(p.cogs)}${p.note ? "  [dated today]" : ""}`,
    );
  }

  let posted = 0;
  let failed = 0;
  if (apply) {
    for (const p of plan) {
      try {
        await prisma.$transaction(
          async (tx) => {
            if (p.kind === "sale") {
              const entry = await AccountingService.recordSaleTransaction(tx, {
                saleId: p.doc.id,
                date: p.entryDate,
                amountPaid: p.amountPaid,
                paymentMethod: p.paymentMethod,
                subtotal: p.doc.subtotal,
                tax: p.doc.tax,
                total: p.doc.total,
                userId: p.doc.createdById,
                branchId: p.doc.branchId,
                cogs: p.cogs,
                skipTreasury: true,
                periodId: p.periodId,
                description: `POS Sale #${p.doc.documentId} (backfill${p.note}; cost of goods estimated at current cost price)`,
              });
              // The accounting service skips (and logs) a missing fiscal period instead of throwing.
              if (!entry) throw new Error("not posted: no open fiscal period");
            } else {
              const entry = await AccountingService.recordCreditNoteTransaction(tx, {
                creditNoteId: p.doc.id,
                creditNoteNo: p.doc.documentId,
                date: p.entryDate,
                tax: p.doc.tax,
                total: p.doc.total,
                settlement: p.settlement,
                userId: p.doc.approvedById ?? p.doc.createdById,
                branchId: p.doc.branchId,
                cogsReversal: p.cogs,
                skipTreasury: true,
                periodId: p.periodId,
                description: `Credit Note ${p.doc.documentId} (backfill${p.note}; refund method and cost estimated)`,
              });
              if (!entry) throw new Error("not posted: no open fiscal period");
            }
          },
          { timeout: 30000 },
        );
        posted++;
      } catch (err) {
        failed++;
        console.error(`  FAILED ${p.doc.documentId}:`, err instanceof Error ? err.message : err);
      }
    }
  }

  // ── Voided invoices whose ledger entries were never reversed ──
  const voided = await prisma.salesDocument.findMany({
    where: { type: "INVOICE", status: "VOID" },
    select: {
      id: true,
      documentId: true,
      createdById: true,
      payments: { select: { id: true } },
    },
  });
  const pendingReversal: typeof voided = [];
  for (let i = 0; i < voided.length; i += CHUNK) {
    const chunk = voided.slice(i, i + CHUNK);
    const docIds = chunk.map((d) => d.id);
    const payIds = chunk.flatMap((d) => d.payments.map((p) => p.id));
    const headers = await prisma.journalHeader.findMany({
      where: {
        OR: [
          { source_type: { in: ["SALES_DOCUMENT", "SALES_COGS"] }, source_id: { in: docIds } },
          ...(payIds.length > 0 ? [{ source_type: "AR_PAYMENT", source_id: { in: payIds } }] : []),
        ],
      },
      select: { id: true, source_id: true },
    });
    if (headers.length === 0) continue;

    const reversals = await prisma.journalHeader.findMany({
      where: { idempotencyKey: { in: headers.map((h) => `reversal:${h.id}`) } },
      select: { idempotencyKey: true },
    });
    const reversed = new Set(reversals.map((r) => r.idempotencyKey));
    const docOfPayment = new Map(chunk.flatMap((d) => d.payments.map((p) => [p.id, d.id] as const)));
    const docSet = new Set(docIds);

    const pending = new Set<string>();
    for (const h of headers) {
      if (reversed.has(`reversal:${h.id}`) || !h.source_id) continue;
      const docId = docSet.has(h.source_id) ? h.source_id : docOfPayment.get(h.source_id);
      if (docId) pending.add(docId);
    }
    for (const d of chunk) if (pending.has(d.id)) pendingReversal.push(d);
  }

  console.log(
    `\nVoided invoices with entries still to be reversed: ${pendingReversal.length}${pendingReversal.length > SHOW ? ` (showing the first ${SHOW})` : ""}`,
  );
  for (const d of pendingReversal.slice(0, SHOW)) console.log(`  ${d.documentId}`);

  let reversalsPosted = 0;
  let reversalsFailed = 0;
  if (apply) {
    for (const d of pendingReversal) {
      try {
        await prisma.$transaction(
          async (tx) => {
            await JournalEntryService.reverseEntriesBySource(tx, {
              sources: [
                { sourceType: "SALES_DOCUMENT", sourceId: d.id },
                { sourceType: "SALES_COGS", sourceId: d.id },
                ...d.payments.map((p) => ({ sourceType: "AR_PAYMENT", sourceId: p.id })),
              ],
              reason: `void of ${d.documentId} (backfill)`,
              userId: d.createdById,
            });
          },
          { timeout: 30000 },
        );
        reversalsPosted++;
      } catch (err) {
        reversalsFailed++;
        console.error(`  FAILED reversing ${d.documentId}:`, err instanceof Error ? err.message : err);
      }
    }
  }

  // ── Summary ──
  const sales = plan.filter((p) => p.kind === "sale");
  const notes = plan.filter((p) => p.kind === "credit_note");
  const sum = (arr: Plan[], f: (p: Plan) => number) => arr.reduce((s, p) => s + f(p), 0);
  console.log("\n--- Summary ---");
  console.log(`${apply ? "Posted" : "Would post"} ${apply ? posted : plan.length} entries.`);
  console.log(
    `  ${sales.length} sales: ${kes(sum(sales, (p) => Math.abs(p.doc.total)))} sold (${kes(sum(sales, (p) => p.doc.tax))} VAT), ${kes(sum(sales, (p) => p.amountPaid))} taken, ${kes(sum(sales, (p) => Math.abs(p.doc.total) - p.amountPaid))} on account, cost of goods ~${kes(sum(sales, (p) => p.cogs))}`,
  );
  console.log(
    `  ${notes.length} credit notes: ${kes(sum(notes, (p) => Math.abs(p.doc.total)))} credited, cost returned ~${kes(sum(notes, (p) => p.cogs))}`,
  );
  console.log(
    `  ${apply ? "Reversed" : "Would reverse"} the entries of ${apply ? reversalsPosted : pendingReversal.length} voided invoices (dated today).`,
  );
  if (noPeriod) console.log(`${noPeriod} skipped: no open fiscal period to post into. Open one and run this again.`);
  if (reversalsFailed) console.log(`${reversalsFailed} reversals failed; see the errors above (they need an open fiscal period today).`);
  if (failed) console.log(`${failed} entries failed; see the errors above. None was partly posted.`);
  if (apply && posted > 0) {
    console.log("\nNext: run  npm run backfill:payment-journals  for payments taken later on these invoices.");
  }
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
