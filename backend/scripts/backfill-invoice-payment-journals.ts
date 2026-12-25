/**
 * One-time backfill: ledger entries for invoice payments taken before
 * SalesService.recordPayment posted to the general ledger.
 *
 * Until that change, a payment recorded through the sales "record payment"
 * endpoint updated the invoice, the customer balance and the treasury account
 * but posted nothing to the ledger, so receivables stayed overstated and cash
 * understated. (Payments taken through the Receivables screen were posted, and
 * payments taken at the till are part of the sale's own entry.)
 *
 * This script finds the payments that have no ledger entry and posts the one
 * they should have had:
 *      Dr Cash on hand / M-Pesa / Bank     what was received
 *      Cr Accounts Receivable              what the customer owes comes down
 *
 * It must not count a payment twice, so for each invoice it works out how much
 * of the money was taken with the sale itself (the cash lines of the sale's own
 * journal entry) and treats the oldest unposted payments, up to that amount, as
 * already covered. Only the rest are posted.
 *
 * Skipped and reported, not posted:
 *  - invoices whose sale was never posted to the ledger (a payment entry would
 *    credit receivables that were never debited);
 *  - voided invoices (the void already reversed what the ledger held);
 *  - payments with no open fiscal period to post into.
 *
 * Safe to re-run: each entry is keyed on its payment, and a payment that
 * already has an entry is left alone.
 *
 * Run with:
 *   cd backend
 *   npx tsx scripts/backfill-invoice-payment-journals.ts            # dry run: prints the plan, writes nothing
 *   npx tsx scripts/backfill-invoice-payment-journals.ts --apply    # post the entries
 */
import "dotenv/config";
import { prisma } from "../src/core/database/db";
import { AccountingService } from "../src/modules/finance/services/accounting.service";
import { roleOf, type AcctType } from "../src/modules/finance/services/finance-dashboards.service";

const apply = process.argv.includes("--apply");
const CHUNK = 300;
// Rounding slack when matching payments against the cash in the sale's entry
const TOLERANCE = 2;

const kes = (n: number) => `KSh ${Math.round(n).toLocaleString("en-KE")}`;
const day = (d: Date) => d.toISOString().slice(0, 10);

interface DocInfo {
  id: string;
  documentId: string;
  branchId: string;
}
interface PaymentInfo {
  id: string;
  amount: number;
  method: string;
  paymentDate: Date;
  createdById: string;
}

async function main() {
  console.log(
    apply
      ? "APPLY mode: ledger entries will be posted."
      : "DRY RUN: nothing will be written. Re-run with --apply to post.",
  );

  const accounts = await prisma.chartOfAccount.findMany({
    select: { id: true, account_code: true, account_name: true, account_type: true, category: true },
  });
  const cashIds = new Set(
    accounts
      .filter(
        (a) =>
          roleOf(a.account_code, a.account_name, a.account_type as AcctType, a.category ?? "") === "cash",
      )
      .map((a) => a.id),
  );

  const openPeriods = await prisma.fiscalPeriod.findMany({ where: { status: "open" } });
  const periodFor = (date: Date) =>
    openPeriods.find((p) => p.startDate <= date && p.endDate >= date) ?? null;

  const docs = await prisma.salesDocument.findMany({
    where: { type: "INVOICE", status: { not: "VOID" }, payments: { some: {} } },
    select: {
      id: true,
      documentId: true,
      branchId: true,
      payments: {
        select: { id: true, amount: true, method: true, paymentDate: true, createdById: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
    orderBy: { createdAt: "asc" },
  });
  console.log(`Checking ${docs.length} invoices that have payments.\n`);

  const missing: Array<{ doc: DocInfo; payment: PaymentInfo }> = [];
  const noSaleEntry: Array<{ doc: DocInfo; amount: number }> = [];
  let alreadyPosted = 0;
  let takenWithSale = 0;

  for (let i = 0; i < docs.length; i += CHUNK) {
    const chunk = docs.slice(i, i + CHUNK);
    const docIds = chunk.map((d) => d.id);
    const paymentIds = chunk.flatMap((d) => d.payments.map((p) => p.id));

    const [saleHeaders, postedHeaders] = await Promise.all([
      prisma.journalHeader.findMany({
        where: { source_type: { in: ["SALES_DOCUMENT", "SALES_COGS"] }, source_id: { in: docIds } },
        select: { source_id: true, lines: { select: { account_id: true, debit: true, credit: true } } },
      }),
      prisma.journalHeader.findMany({
        where: {
          OR: [
            { source_type: "AR_PAYMENT", source_id: { in: paymentIds } },
            { idempotencyKey: { in: paymentIds.map((id) => `payment:${id}`) } },
          ],
        },
        select: { source_id: true, idempotencyKey: true },
      }),
    ]);

    // Cash the sale's own entry took in, per invoice
    const hasSale = new Set<string>();
    const receivedWithSale = new Map<string, number>();
    for (const h of saleHeaders) {
      if (!h.source_id) continue;
      hasSale.add(h.source_id);
      let cash = 0;
      for (const l of h.lines) {
        if (cashIds.has(l.account_id)) cash += Number(l.debit) - Number(l.credit);
      }
      receivedWithSale.set(h.source_id, (receivedWithSale.get(h.source_id) ?? 0) + cash);
    }

    const posted = new Set<string>();
    for (const h of postedHeaders) {
      if (h.source_id) posted.add(h.source_id);
      if (h.idempotencyKey?.startsWith("payment:")) posted.add(h.idempotencyKey.slice("payment:".length));
    }

    for (const doc of chunk) {
      const unposted = doc.payments.filter((p) => !posted.has(p.id) && p.method !== "credit" && p.amount >= 0.5);
      alreadyPosted += doc.payments.length - unposted.length;
      if (unposted.length === 0) continue;

      const info: DocInfo = { id: doc.id, documentId: doc.documentId, branchId: doc.branchId };
      if (!hasSale.has(doc.id)) {
        noSaleEntry.push({ doc: info, amount: unposted.reduce((s, p) => s + p.amount, 0) });
        continue;
      }

      // The oldest unposted payments, up to what the sale itself took in, are already in the sale's entry.
      let budget = receivedWithSale.get(doc.id) ?? 0;
      for (const p of unposted) {
        if (budget >= p.amount - TOLERANCE) {
          budget -= p.amount;
          takenWithSale++;
        } else {
          missing.push({ doc: info, payment: p });
        }
      }
    }
  }

  // ── Plan ──
  const byMethod = new Map<string, { count: number; amount: number }>();
  let total = 0;
  let noPeriod = 0;
  let movedToToday = 0;
  const plan: Array<{
    doc: DocInfo;
    payment: PaymentInfo;
    entryDate: Date;
    periodId: string;
    note: string;
  }> = [];
  const now = new Date();

  for (const m of missing) {
    let entryDate = m.payment.paymentDate;
    let period = periodFor(entryDate);
    let note = "";
    if (!period) {
      entryDate = now;
      period = periodFor(now);
      note = ` (backfill; paid ${day(m.payment.paymentDate)})`;
      if (period) movedToToday++;
    }
    if (!period) {
      noPeriod++;
      continue;
    }
    plan.push({ doc: m.doc, payment: m.payment, entryDate, periodId: period.id, note });
    const cur = byMethod.get(m.payment.method) ?? { count: 0, amount: 0 };
    cur.count++;
    cur.amount += Math.round(m.payment.amount);
    byMethod.set(m.payment.method, cur);
    total += Math.round(m.payment.amount);
  }

  const SHOW = 40;
  console.log(`Payments with no ledger entry: ${plan.length}${plan.length > SHOW ? ` (showing the first ${SHOW})` : ""}`);
  for (const p of plan.slice(0, SHOW)) {
    console.log(
      `  ${p.doc.documentId}  ${day(p.payment.paymentDate)}  ${p.payment.method.padEnd(13)} ${kes(p.payment.amount)}${p.note ? "  [dated today]" : ""}`,
    );
  }

  let posted = 0;
  let failed = 0;
  if (apply) {
    for (const p of plan) {
      try {
        await prisma.$transaction(
          async (tx) => {
            const entry = await AccountingService.recordInvoicePayment(tx, {
              paymentId: p.payment.id,
              invoiceNo: p.doc.documentId,
              branchId: p.doc.branchId,
              userId: p.payment.createdById,
              amount: p.payment.amount,
              paymentMethod: p.payment.method,
              entryDate: p.entryDate,
              periodId: p.periodId,
              description: `AR Payment Collection for Invoice #${p.doc.documentId} (${p.payment.id})${p.note}`,
            });
            // The accounting service skips (and logs) a missing fiscal period instead of throwing.
            if (!entry) throw new Error("not posted: no open fiscal period");
          },
          { timeout: 30000 },
        );
        posted++;
      } catch (err) {
        failed++;
        console.error(`  FAILED ${p.doc.documentId} ${p.payment.id}:`, err instanceof Error ? err.message : err);
      }
    }
  }

  console.log("\n--- Summary ---");
  console.log(`${apply ? "Posted" : "Would post"} ${apply ? posted : plan.length} entries, ${kes(total)} in total.`);
  for (const [method, v] of byMethod) {
    console.log(`  ${method.padEnd(14)} ${String(v.count).padStart(5)} payments  ${kes(v.amount)}`);
  }
  console.log("  Each one debits the cash / M-Pesa / bank account and credits Accounts Receivable.");
  console.log(`Payments already in the ledger: ${alreadyPosted}. Taken with the sale (inside the sale's entry): ${takenWithSale}.`);
  if (movedToToday) console.log(`${movedToToday} were paid in a period that is no longer open, so they are dated today.`);
  if (noPeriod) console.log(`${noPeriod} skipped: no open fiscal period to post into.`);
  if (noSaleEntry.length) {
    const amount = noSaleEntry.reduce((s, x) => s + x.amount, 0);
    console.log(
      `\nSkipped ${noSaleEntry.length} invoices (${kes(amount)} of payments) because the sale itself was never posted to the ledger:`,
    );
    for (const x of noSaleEntry.slice(0, 20)) console.log(`  ${x.doc.documentId}  ${kes(x.amount)}`);
    if (noSaleEntry.length > 20) console.log(`  ... and ${noSaleEntry.length - 20} more`);
    console.log("  Posting a payment for them would credit receivables that were never debited.");
  }
  if (failed) console.log(`\n${failed} entries failed; see the errors above. None was partly posted.`);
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
