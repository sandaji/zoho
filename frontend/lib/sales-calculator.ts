/**
 * Cart totals for the POS screen.
 *
 * This deliberately mirrors backend/src/shared/sales-calculator.ts so the total
 * shown to the cashier is the total the server will charge. Unit prices
 * ALREADY INCLUDE VAT:
 *   - line gross    = floor(qty * unitPrice)           (what the customer pays before discount)
 *   - line total    = floor(gross - discount)          (what the customer pays)
 *   - line tax      = total - floor(total / (1 + taxRate))   (VAT is due on what is paid, AFTER discount)
 *   - line subtotal = gross - tax                      (so subtotal - discount = net ex-VAT revenue,
 *                                                       and subtotal + tax - discount = total)
 *   - document totals are the sums of the lines
 *   - the whole-order discount is clamped to what is left to pay
 * If the backend rules change, change them here too. The server is the source of
 * truth: after a sale the receipt uses the server's figures.
 */
export interface CalcLine {
  quantity: number;
  /** VAT-inclusive price per unit. */
  unit_price: number;
  tax_rate: number;
  /** Absolute discount on the line. */
  discount: number;
}

export interface CartTotals {
  /** Sum of line subtotals: the VAT-exclusive amount, before discounts. */
  subtotal: number;
  /** VAT contained in the prices. */
  tax: number;
  /** Sum of per-line discounts (excludes the whole-order discount). */
  itemDiscount: number;
  /** Whole-order discount actually applied (after clamping). */
  orderDiscountApplied: number;
  /** What the customer pays (VAT included, after discounts). */
  grandTotal: number;
}

export function lineDiscount(line: CalcLine): number {
  const lineValue = Math.floor(line.quantity * line.unit_price);
  return Math.max(0, Math.min(Math.floor(line.discount || 0), lineValue));
}

/** Splits a VAT-inclusive amount into its ex-VAT part and the VAT. */
export function splitVat(gross: number, taxRate: number): { net: number; tax: number } {
  // The epsilon stops float error (116 / 1.16 = 99.99999...) losing a shilling.
  const net = Math.floor(gross / (1 + (taxRate || 0)) + 1e-9);
  return { net, tax: gross - net };
}

export function computeCartTotals(
  lines: CalcLine[],
  orderDiscount: number,
): CartTotals {
  let subtotal = 0;
  let tax = 0;
  let itemDiscount = 0;
  let linesTotal = 0;

  for (const line of lines) {
    const gross = Math.floor(line.quantity * line.unit_price);
    const discount = lineDiscount(line);
    const payable = Math.floor(gross - discount);
    // VAT is due on what the customer pays, after the discount.
    const split = splitVat(payable, line.tax_rate);
    subtotal += gross - split.tax;
    tax += split.tax;
    itemDiscount += discount;
    linesTotal += payable;
  }

  const orderDiscountApplied = Math.max(
    0,
    Math.min(Math.floor(orderDiscount || 0), linesTotal),
  );
  // The order discount is VAT-inclusive too: it removes its share of the VAT (same rule as the server).
  const taxShare = linesTotal > 0 ? Math.round((orderDiscountApplied * tax) / linesTotal) : 0;

  return {
    subtotal: subtotal + taxShare,
    tax: tax - taxShare,
    itemDiscount,
    orderDiscountApplied,
    grandTotal: linesTotal - orderDiscountApplied,
  };
}
