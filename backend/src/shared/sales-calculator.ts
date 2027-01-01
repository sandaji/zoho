/**
 * Sales Calculator — SINGLE SOURCE OF TRUTH for line-item and document totals.
 *
 * This module replaces the duplicated `calculateItemTotals` /
 * `calculateDocumentTotals` helper functions that were copy-pasted into:
 *   - modules/pos/service/sales.service.ts  (4 copies)
 *   - modules/pos/controller/prefixed-document.controller.ts  (calcItemTotals / calcDocumentTotals)
 *   - modules/pos/service/index.ts  (calculateSubtotal / calculateTax as instance methods)
 *
 * Rule: every place that computes item-level or document-level money must
 * call these functions — never reimplement inline.
 */

export interface LineItemInput {
  quantity: number;
  /**
   * The price the customer pays per unit: it ALREADY INCLUDES VAT. The
   * ex-VAT subtotal and the VAT are worked out from it, never added to it.
   */
  unitPrice: number;
  /**
   * As a decimal fraction (e.g. 0.16 for 16 % VAT).
   * Defaults to 0 when omitted.
   */
  taxRate?: number;
  /**
   * Absolute monetary discount on this line item (not a percentage).
   * Defaults to 0 when omitted.
   */
  discount?: number;
}

export interface LineItemTotals {
  subtotal: number;    // quantity × unitPrice less the VAT actually due (so subtotal − discount = the net, ex-VAT revenue)
  taxAmount: number;   // the VAT inside what the customer pays AFTER the discount
  discount: number;    // line-level discount amount (VAT-inclusive, from input)
  total: number;       // subtotal + taxAmount − discount = what the customer pays (incl. VAT)
  taxRate: number;     // echoed back for convenience
}

export interface DocumentTotals {
  subtotal: number;  // sum of line subtotals
  tax: number;       // sum of line taxAmounts
  discount: number;  // sum of line discounts (+ order-level discount, once applied)
  total: number;     // subtotal + tax − discount
}

/**
 * Compute all monetary fields for a single line item.
 *
 * VAT is worked out on what the customer actually pays, i.e. AFTER the discount
 * (a discounted sale owes less VAT). To keep `subtotal + tax − discount = total`
 * true on every receipt and report, `subtotal` is the full price less the VAT due,
 * so `subtotal − discount` is exactly the net (ex-VAT) revenue and the taxable
 * amount to report.
 * 
 * All amounts are truncated (floored) to the nearest whole shilling — we
 * never round up a customer-facing charge.
 */
export function calculateItemTotals(item: LineItemInput): LineItemTotals {
  const taxRate = item.taxRate ?? 0;
  // Unit prices include VAT, so this is what the customer pays before any discount.
  const gross = Math.floor(item.quantity * item.unitPrice);
  // Never negative and never more than the line is worth (same clamp the till applies), so a bad
  // client can't produce a negative line total.
  const discount = Math.max(0, Math.min(Math.floor(item.discount ?? 0), gross));
  const total = Math.floor(gross - discount);
  // Take the VAT out of what is actually paid. The tiny epsilon stops float error
  // (e.g. 116 / 1.16 = 99.99999...) from losing a whole shilling.
  const net = Math.floor(total / (1 + taxRate) + 1e-9);
  const taxAmount = total - net;
  const subtotal = gross - taxAmount;

  return { subtotal, taxAmount, discount, total, taxRate };
}

/**
 * Sum up line-item results into document-level totals.
 * All amounts are truncated (floored) to the nearest whole shilling.
 */
export function calculateDocumentTotals(
  lines: Pick<LineItemTotals, "subtotal" | "taxAmount" | "discount">[],
): DocumentTotals {
  let subtotal = 0;
  let tax = 0;
  let discount = 0;

  for (const line of lines) {
    subtotal += line.subtotal;
    tax += line.taxAmount;
    discount += line.discount;
  }

  const total = Math.floor(subtotal + tax - discount);
  return { subtotal, tax, discount, total };
}

/**
 * Apply a whole-order discount on top of already-summed line totals
 * (section 7B: "order-level discount" — separate from any per-item
 * discounts already folded into `totals`).
 *
 * The order discount is deducted from the document total the same way a
 * line-level discount is deducted from a line total — after tax, never
 * exceeding the total that's actually left to discount. It's folded into
 * `discount` so reporting (receipts, daily summaries) sees one combined
 * discount figure.
 *
 * All amounts are truncated (floored) to the nearest whole shilling.
 */
export function applyOrderDiscount(
  totals: DocumentTotals,
  orderDiscount: number,
): DocumentTotals {
  const requested = Math.floor(Math.max(0, orderDiscount || 0));
  // Never discount past zero — clamp to what's actually left on the total.
  const applied = Math.min(requested, totals.total);
  // The discount is VAT-inclusive, so it also removes its share of the VAT (spread in proportion to
  // the VAT in the total). `subtotal` rises by the same amount so subtotal + tax − discount = total.
  const taxShare = totals.total > 0 ? Math.round((applied * totals.tax) / totals.total) : 0;
  return {
    subtotal: totals.subtotal + taxShare,
    tax: totals.tax - taxShare,
    discount: totals.discount + applied,
    total: totals.total - applied,
  };
}

/**
 * Money for a credit note: gives back exactly what the customer paid for the
 * returned quantity, after both the line discount and the line's share of any
 * whole-order discount. Every amount comes back negative.
 *
 * Shares are worked out cumulatively (everything returned so far, less what was
 * returned before), so several partial credit notes add up to exactly the invoice.
 */
export function calculateCreditNoteTotals(
  invoice: {
    discount: number;
    items: { discount: number; total: number }[];
  },
  returns: {
    line: { quantity: number; unitPrice: number; taxRate: number; discount: number };
    quantity: number;
    creditedBefore: number;
  }[],
  valueCreditedBefore: number,
) {
  const lines = returns.map(({ line, quantity, creditedBefore }) => {
    const discountUpTo = (q: number) =>
      line.quantity > 0 ? Math.floor((Number(line.discount || 0) * q) / line.quantity + 1e-9) : 0;
    return calculateItemTotals({
      quantity,
      unitPrice: line.unitPrice,
      taxRate: line.taxRate,
      discount: discountUpTo(creditedBefore + quantity) - discountUpTo(creditedBefore),
    });
  });
  const totals = calculateDocumentTotals(lines);

  const lineSum = invoice.items.reduce((sum, i) => sum + Number(i.total), 0);
  const orderDiscount = Math.max(
    0,
    Number(invoice.discount || 0) - invoice.items.reduce((sum, i) => sum + Number(i.discount || 0), 0),
  );
  const orderDiscountUpTo = (value: number) =>
    lineSum > 0 ? Math.round((orderDiscount * Math.min(value, lineSum)) / lineSum) : 0;
  const net = applyOrderDiscount(
    totals,
    orderDiscountUpTo(valueCreditedBefore + totals.total) - orderDiscountUpTo(valueCreditedBefore),
  );

  return {
    lines: lines.map((l) => ({
      subtotal: -l.subtotal,
      taxAmount: -l.taxAmount,
      discount: -l.discount,
      total: -l.total,
    })),
    totals: { subtotal: -net.subtotal, tax: -net.tax, discount: -net.discount, total: -net.total },
  };
}

/**
 * Convenience: compute subtotal (no tax, no discount) from a list of items.
 * Mirrors the old PosService.calculateSubtotal instance method.
 * Amount is truncated (floored) to the nearest whole shilling.
 */
export function calculateSubtotal(
  items: Array<{ quantity: number; unitPrice: number }>,
): number {
  return Math.floor(items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0));
}

/**
 * Convenience: compute total tax across all items.
 * Mirrors the old PosService.calculateTax instance method.
 * Amount is truncated (floored) to the nearest whole shilling.
 */
export function calculateTax(
  items: Array<{
    quantity: number;
    unitPrice: number;
    taxRate?: number;
    discount?: number;
  }>,
): number {
  return Math.floor(items.reduce((sum, i) => {
    const gross = i.quantity * i.unitPrice;
    const disc = Math.max(0, Math.min(i.discount ?? 0, gross));
    const total = gross - disc;
    const rate = i.taxRate ?? 0.16;
    const net = total / (1 + rate);
    return sum + (total - net);
  }, 0));
}
