interface PDFGeneratorOptions {
  document: any;
  companyInfo: {
    name: string;
    address: string;
    phone: string[];
    email: string;
    pin: string;
    bankDetails?: {
      bankName: string;
      accountName: string;
      accountNumber: string;
      bankBranch?: string;
      swiftCode?: string;
      paybillNo?: string;
      paybillAccount?: string;
    };
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

// Kenyan business time, whatever timezone the server runs in.
const nairobi = (value: Date | string) =>
  new Date(new Date(value).getTime() + 3 * 60 * 60 * 1000);

const formatDate = (value: Date | string) => {
  const d = nairobi(value);
  return `${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`;
};

const formatDateTime = (value: Date | string) => {
  const d = nairobi(value);
  return `${formatDate(value)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
};

const formatAmount = (value: unknown) => {
  const amount = Number(value);
  return (Number.isFinite(amount) ? amount : 0).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

const escapeHtml = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

const ONES = ["", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE"];
const TENS = ["", "", "TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY"];
const TEENS = ["TEN", "ELEVEN", "TWELVE", "THIRTEEN", "FOURTEEN", "FIFTEEN", "SIXTEEN", "SEVENTEEN", "EIGHTEEN", "NINETEEN"];

const underThousand = (n: number): string => {
  const words: string[] = [];
  if (n >= 100) {
    words.push(`${ONES[Math.floor(n / 100)]} HUNDRED`);
    n %= 100;
  }
  if (n >= 20) {
    words.push(TENS[Math.floor(n / 10)]);
    n %= 10;
  } else if (n >= 10) {
    words.push(TEENS[n - 10]);
    n = 0;
  }
  if (n > 0) words.push(ONES[n]);
  return words.join(" ");
};

const wholeWords = (value: number): string => {
  let number = value;
  if (number === 0) return "ZERO";
  const groups: string[] = [];
  for (const [size, label] of [[1_000_000_000, "BILLION"], [1_000_000, "MILLION"], [1_000, "THOUSAND"], [1, ""]] as const) {
    if (number >= size) {
      const group = Math.floor(number / size);
      groups.push(`${underThousand(group)}${label ? ` ${label}` : ""}`);
      number %= size;
    }
  }
  return groups.join(" ");
};

const numberToWords = (value: number): string => {
  const totalCents = Math.round(Math.abs(Number(value) || 0) * 100);
  const cents = totalCents % 100;
  const shillings = wholeWords(Math.floor(totalCents / 100));
  return cents ? `${shillings} AND ${wholeWords(cents)} CENTS ONLY` : `${shillings} ONLY`;
};

const documentTitle = (type: string): string => {
  switch (type) {
    case "QUOTE":
      return "Sales Quotation";
    case "INVOICE":
      return "Sales Invoice";
    case "CREDIT_NOTE":
      return "Credit Note";
    case "DRAFT":
      return "Sales Draft";
    default:
      return "Sales Document";
  }
};

export class PDFGenerator {
  static generateQuoteHTML(options: PDFGeneratorOptions): string {
    return this.generateDocumentHTML(options, "Sales Quotation");
  }

  static generateInvoiceHTML(options: PDFGeneratorOptions): string {
    return this.generateDocumentHTML(
      options,
      documentTitle(options.document.type),
    );
  }

  private static generateDocumentHTML(
    options: PDFGeneratorOptions,
    title: string,
  ): string {
    const { document, companyInfo } = options;
    const isQuote = document.type === "QUOTE";
    const isInvoice = document.type === "INVOICE";
    const isCreditNote = document.type === "CREDIT_NOTE";
    const items = Array.isArray(document.items) ? document.items : [];

    // Stored unit prices include VAT. The printed format lists prices and amounts
    // without it, then adds VAT once at the bottom. Credit notes are stored as
    // negative values and printed as positive ones.
    const lines = items.map((item: any) => {
      const quantity = Math.abs(Number(item.quantity) || 0);
      const amount = Math.abs(Number(item.subtotal) || 0);
      return { item, quantity, amount, price: quantity ? amount / quantity : 0 };
    });
    const subtotal = lines.reduce((sum: number, line: any) => sum + line.amount, 0);
    const tax = Math.abs(Number(document.tax) || 0);
    const total = Math.abs(Number(document.total) || 0);
    // Derived, so SUB TOTAL - DISCOUNT + VAT always equals GRAND TOTAL on paper,
    // including when a whole-order discount was applied.
    const discount = Math.round((subtotal + tax - total) * 100) / 100;

    const amountPaid = Number(document.paidAmount) || 0;
    const balance = Number(document.balance) || 0;
    const partlyPaid = isInvoice && amountPaid > 0 && balance > 0;

    const date = document.issueDate || document.createdAt || new Date();
    const numberLabel = isQuote ? "QUOTATION" : isInvoice ? "INVOICE" : isCreditNote ? "CREDIT NOTE" : "DOCUMENT";
    const documentNumber = escapeHtml(document.documentId || "");
    const reference = escapeHtml(isCreditNote ? document.sourceDocument?.documentId || "" : "");
    // Credit note notes are stored as "reason | Settlement: ...".
    const remarks = isCreditNote
      ? escapeHtml(String(document.notes || "").split(" | Settlement:")[0])
      : "";

    const companyName = escapeHtml(companyInfo.name).toUpperCase();
    const companyLines = [
      escapeHtml(companyInfo.address).toUpperCase(),
      companyInfo.phone.length ? `PHONE: ${escapeHtml(companyInfo.phone.join(" | "))}` : "",
      companyInfo.email ? `EMAIL: ${escapeHtml(companyInfo.email)}` : "",
      companyInfo.pin ? `PIN: ${escapeHtml(companyInfo.pin)}` : "",
    ].filter(Boolean).map((line) => `<div>${line}</div>`).join("");

    // Payment instructions print only when a real account or paybill is configured.
    const bank = companyInfo.bankDetails;
    const paymentLines =
      (isInvoice || isQuote) && bank && (bank.accountNumber || bank.paybillNo)
        ? ([
            ["ACCOUNT NAME", bank.accountNumber ? bank.accountName : ""],
            ["ACCOUNT NUMBER", bank.accountNumber],
            ["BRANCH", bank.accountNumber ? bank.bankBranch : ""],
            ["SWIFT", bank.accountNumber ? bank.swiftCode : ""],
            ["BANK", bank.accountNumber ? bank.bankName : ""],
            ["MPESA PAYBILL NO", bank.paybillNo],
            ["ACCOUNT CODE", bank.paybillNo ? bank.paybillAccount || document.customer?.code : ""],
          ] as const)
            .filter(([, value]) => value)
            .map(([label, value]) => `<div>${label}: ${escapeHtml(value)}</div>`)
            .join("")
        : "";

    const itemRows = lines
      .map(({ item, quantity, amount, price }: any, index: number) => {
        const unit = escapeHtml(item.product?.unit_of_measurement || "");
        return `
          <tr>
            <td class="center">${index + 1}</td>
            <td>${escapeHtml(item.product?.sku || "")}</td>
            <td class="description">${escapeHtml(item.description && item.description !== "Sale item" ? item.description : item.product?.name || "Item")}</td>
            <td class="number">${quantity}${unit ? ` ${unit}` : ""}</td>
            <td class="number">${formatAmount(price)}</td>
            <td class="number">${formatAmount(amount)}</td>
          </tr>`;
      })
      .join("");

    const totalRow = (label: string, value: number, extra = "") =>
      `<div class="total-row${extra}"><span>${label}</span><span>${formatAmount(value)}</span></div>`;

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)} - ${documentNumber}</title>
  <style>
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; color: #111; }
    body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; line-height: 1.35; }
    .sheet { width: 210mm; min-height: 296mm; margin: 0 auto; padding: 12mm 10mm 8mm; display: flex; flex-direction: column; }
    .company-name { font-size: 18px; font-weight: 700; margin-bottom: 2px; }
    .document-title { text-align: center; font-size: 17px; font-weight: 700; text-decoration: underline; text-transform: uppercase; margin: 10px 0 14px; }
    .meta { display: grid; grid-template-columns: 3fr 1.1fr; gap: 10px; }
    .panel { border: 1px solid #555; border-radius: 12px; padding: 8px 10px; min-width: 0; }
    .field { display: flex; align-items: baseline; gap: 5px; min-height: 21px; }
    .field-label { font-weight: 700; white-space: nowrap; }
    .field-value { min-width: 0; flex: 1; border-bottom: 1px solid #999; padding: 0 2px 1px; overflow-wrap: anywhere; }
    .contact-row { display: grid; grid-template-columns: 1.6fr 1fr; gap: 24px; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 14px; }
    th, td { border: 1px solid #333; padding: 4px 5px; font-size: 10px; vertical-align: top; }
    th { background: #bdbdbd; font-weight: 700; text-align: center; }
    td.center { text-align: center; }
    td.number { text-align: right; white-space: nowrap; }
    td.description { text-transform: uppercase; overflow-wrap: anywhere; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    .financials { display: grid; grid-template-columns: 1.5fr 1fr; gap: 18px; align-items: start; margin-top: 6px; }
    .amount-words { padding: 14px 0 0 40px; text-transform: uppercase; }
    .total-row { display: flex; justify-content: space-between; gap: 14px; padding: 3px 0; font-weight: 700; }
    .total-row span:last-child { min-width: 110px; text-align: right; border-bottom: 1px solid #aaa; }
    .total-row.grand { font-size: 15px; }
    .total-row.grand span:last-child { border-bottom: 3px double #555; }
    .payment { margin-top: 14px; font-weight: 700; line-height: 1.55; text-transform: uppercase; }
    .remarks { margin-top: 14px; text-transform: uppercase; }
    .closing { margin-top: auto; padding-top: 24px; break-inside: avoid; }
    .signatures { display: flex; align-items: stretch; justify-content: space-between; gap: 20px; }
    .box { width: 250px; min-height: 100px; border: 1px solid #666; border-radius: 10px; display: flex; flex-direction: column; }
    .box-body { flex: 1; padding: 8px 12px; }
    .box-body.centered { display: flex; flex-direction: column; justify-content: center; text-align: center; gap: 14px; }
    .box-body div + div { margin-top: 10px; }
    .box-body.centered div + div { margin-top: 0; }
    .box-label { padding: 4px; border-top: 1px solid #666; text-align: center; font-weight: 700; }
    .terms { margin-top: 12px; font-size: 10px; }
    .terms ol { margin: 3px 0 0; padding-left: 16px; }
    .footer-message { text-align: center; margin-top: 12px; text-transform: uppercase; }
    @media screen { body { background: #eee; padding: 16px; } .sheet { background: #fff; box-shadow: 0 2px 14px #0002; } }
    @media print { body { background: #fff; padding: 0; } .sheet { margin: 0; box-shadow: none; } }
  </style>
</head>
<body>
  <main class="sheet">
    <header>
      <div class="company-name">${companyName}</div>
      ${companyLines}
    </header>

    <h1 class="document-title">${escapeHtml(title)}</h1>

    <section class="meta">
      <div class="panel">
        <div class="field"><span class="field-label">CUSTOMER :</span><span class="field-value">${escapeHtml(document.customer?.name || "Counter Customer")}</span></div>
        <div class="field"><span class="field-label">ADDRESS :</span><span class="field-value">${escapeHtml(document.customer?.address || "")}</span></div>
        <div class="contact-row">
          <div class="field"><span class="field-label">CONTACT :</span><span class="field-value">${escapeHtml(document.customer?.phone || "")}</span></div>
          <div class="field"><span class="field-label">PIN :</span><span class="field-value">${escapeHtml(document.customer?.taxId || "")}</span></div>
        </div>
      </div>
      <div class="panel">
        <div class="field"><span class="field-label">${numberLabel} # :</span><span class="field-value">${documentNumber}</span></div>
        <div class="field"><span class="field-label">DATE :</span><span class="field-value">${formatDate(date)}</span></div>
        <div class="field"><span class="field-label">REF. # :</span><span class="field-value">${reference}</span></div>
      </div>
    </section>

    <table aria-label="Document line items">
      <colgroup><col style="width:6%"><col style="width:17%"><col style="width:43%"><col style="width:11%"><col style="width:10%"><col style="width:13%"></colgroup>
      <thead><tr><th>S. NO</th><th>CODE</th><th>DESCRIPTION</th><th>QUANTITY</th><th>PRICE</th><th>AMOUNT<br>(KES)</th></tr></thead>
      <tbody>${itemRows || '<tr><td colspan="6" class="center">No line items</td></tr>'}</tbody>
    </table>

    <section class="financials">
      <div class="amount-words"><strong>(KES)</strong> ${numberToWords(total)}</div>
      <div>
        ${totalRow("SUB TOTAL", subtotal)}
        ${discount > 0 ? totalRow("DISCOUNT", discount) : ""}
        ${totalRow("VAT", tax)}
        ${totalRow("GRAND TOTAL", total, " grand")}
        ${partlyPaid ? totalRow("AMOUNT PAID", amountPaid) + totalRow("BALANCE", balance) : ""}
      </div>
    </section>

    ${paymentLines ? `<section class="payment">${paymentLines}</section>` : ""}
    ${remarks ? `<section class="remarks"><strong>REMARKS :</strong> ${remarks}</section>` : ""}

    <section class="closing">
      <div class="signatures">
        <div class="box">
          <div class="box-body centered"><div>${escapeHtml(document.createdBy?.name || "")}</div><div>${formatDateTime(date)}</div></div>
          <div class="box-label">PREPARED BY</div>
        </div>
        <div class="box">
          <div class="box-body"><div>Name:</div><div>Contact:</div><div>Signature:</div></div>
          <div class="box-label">RECEIVED BY</div>
        </div>
      </div>
      ${isQuote ? `<div class="terms"><strong>TERMS &amp; CONDITIONS:</strong>
        <ol>
          <li>INVOICE &amp; GOODS WILL BE PROCESSED AFTER PAYMENT HAS BEEN REFLECTED ON OUR BANK ACCOUNT.</li>
          <li>QUOTATION IS VALID FOR A PERIOD OF 3 DAYS FROM DATE INDICATED ON THE QUOTATION.</li>
        </ol>
      </div>` : ""}
      <footer class="footer-message">
        ${isInvoice || isCreditNote ? "GOODS ONCE SOLD ARE NON-REFUNDABLE AND NON-RETURNABLE<br>" : ""}
        THANK YOU FOR SHOPPING WITH US
      </footer>
    </section>
  </main>
</body>
</html>`;
  }
}
