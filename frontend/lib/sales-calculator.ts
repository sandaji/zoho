/**
 * Cart totals for the POS screen.
 *
 * This deliberately mirrors backend/src/shared/sales-calculator.ts so the total
 * shown to the cashier is the total the server will charge. Unit prices
 * ALREADY INCLUDE VAT:
 *   - line gross    = floor(qty * unitPrice)           (what the customer pays before discount)
 *   - line subtotal = floor(gross / (1 + taxRate))     (ex-VAT amount)
 *   - line tax      = gross - subtotal                 (the VAT inside the price)
 *   - line total    = floor(gross - discount)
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
    const split = splitVat(gross, line.tax_rate);
    const discount = lineDiscount(line);
    subtotal += split.net;
    tax += split.tax;
    itemDiscount += discount;
    linesTotal += Math.floor(gross - discount);
  }

  const orderDiscountApplied = Math.max(
    0,
    Math.min(Math.floor(orderDiscount || 0), linesTotal),
  );

  return {
    subtotal,
    tax,
    itemDiscount,
    orderDiscountApplied,
    grandTotal: linesTotal - orderDiscountApplied,
  };
}
