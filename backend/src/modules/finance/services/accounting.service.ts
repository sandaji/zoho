// backend/src/modules/finance/services/accounting.service.ts
import { prisma } from '@core/database/db';
import { Prisma } from "../../../generated";
import { AccountType } from "../../../generated/enums.js";
import { JournalEntryService, JournalLineInput } from "./journal-entry.service";
import { BankTreasuryService } from "./bank-treasury.service";
import { logger } from '@core/utils/logger';

export const DEFAULT_ACCOUNTS = {
  CASH_ON_HAND: {
    code: "1001",
    name: "Cash on Hand",
    type: AccountType.asset,
    category: "Current Assets",
  },
  BANK_ACCOUNT: {
    code: "1002",
    name: "Bank Account",
    type: AccountType.asset,
    category: "Current Assets",
  },
  MOBILE_MONEY: {
    code: "1003",
    name: "Mobile Money (M-Pesa)",
    type: AccountType.asset,
    category: "Current Assets",
  },
  ACCOUNTS_RECEIVABLE: {
    code: "1100",
    name: "Accounts Receivable",
    type: AccountType.asset,
    category: "Current Assets",
  },
  ACCOUNTS_PAYABLE: {
    code: "2100",
    name: "Accounts Payable",
    type: AccountType.liability,
    category: "Current Liabilities",
  },
  SALES_REVENUE: {
    code: "4001",
    name: "Sales Revenue",
    type: AccountType.revenue,
    category: "Revenue",
  },
  SALES_TAX_PAYABLE: {
    code: "2001",
    name: "Sales Tax Payable",
    type: AccountType.liability,
    category: "Current Liabilities",
  },
  COST_OF_GOODS: {
    code: "5001",
    name: "Cost of Goods Sold",
    type: AccountType.expense,
    category: "Direct Costs",
  },
  INVENTORY_ASSET: {
    code: "1200",
    name: "Inventory Asset",
    type: AccountType.asset,
    category: "Current Assets",
  },
  // Money owed back to a walk-in customer who has no account (goods still to be picked)
  CUSTOMER_CREDITS: {
    code: "2150",
    name: "Customer Credits (Refunds Due)",
    type: AccountType.liability,
    category: "Current Liabilities",
  },
  // Services and internal-use lines on an LPO (no stock is received for them)
  NON_STOCK_PURCHASES: {
    code: "6900",
    name: "Non-Stock Purchases",
    type: AccountType.expense,
    category: "Operating Expenses",
  },
};

export class AccountingService {
  /**
   * Get or create a chart of account by code
   */
  static async getEnsureAccount(
    accountDef: {
      code: string;
      name: string;
      type: AccountType;
      category: string;
    },
    tx?: any,
  ) {
    const client = tx || prisma;

    let account = await client.chartOfAccount.findUnique({
      where: { account_code: accountDef.code },
    });

    if (!account) {
      account = await client.chartOfAccount.create({
        data: {
          account_code: accountDef.code,
          account_name: accountDef.name,
          account_type: accountDef.type,
          category: accountDef.category,
          is_system: true,
          is_active: true,
        },
      });
    }

    return account;
  }

  /** True for the errors that mean "there is no open fiscal period to post into". */
  static isFiscalPeriodError(err: unknown): boolean {
    const message = (err as { message?: unknown } | null)?.message;
    return (
      typeof message === "string" &&
      (message.includes("No open fiscal period") || message.includes("Fiscal period is closed"))
    );
  }

  /**
   * Posts a ledger entry for something that has already happened (a customer paid, goods
   * arrived). A missing fiscal period must never undo or refuse that, so the entry is
   * skipped, logged as a "LEDGER GAP" and posted later by the matching backfill script.
   * Returns null when it was skipped; any other error still propagates.
   */
  private static async postOrLogGap<T>(
    what: string,
    ref: string,
    post: () => Promise<T>,
  ): Promise<T | null> {
    try {
      return await post();
    } catch (err) {
      if (this.isFiscalPeriodError(err)) {
        logger.error(
          { what, ref, err: (err as Error).message, ledgerGap: true },
          `LEDGER GAP: ${what} was recorded but its journal entry was skipped (no open fiscal period). Open the period, then run the matching backfill script.`,
        );
        return null;
      }
      throw err;
    }
  }

  /**
   * Record a Sales Transaction through JournalEntryService (Proper Double-Entry)
   * - Debit: Cash/Bank/M-Pesa (Asset)
   * - Credit: Sales Revenue (Revenue)
   * - Credit: Tax Payable (Liability)
   * - Optional: Debit Cost of Goods Sold / Credit Inventory Asset
   */
  static async recordSaleTransaction(
    tx: Prisma.TransactionClient,
    data: {
      saleId: string;
      date: Date;
      amountPaid: number;
      paymentMethod: string;
      subtotal: number;
      tax: number;
      total: number;
      userId: string;
      branchId: string;
      cogs?: number;
      /** Backfill only: the cash movement was booked in the treasury when the sale was made. */
      skipTreasury?: boolean;
      /** Backfill only: post into this fiscal period instead of the one the date falls in. */
      periodId?: string;
      /** Backfill only: replaces the default wording of the entry. */
      description?: string;
    },
  ) {
    const revenueAccount = await this.getEnsureAccount(
      DEFAULT_ACCOUNTS.SALES_REVENUE,
      tx,
    );
    const taxAccount = await this.getEnsureAccount(
      DEFAULT_ACCOUNTS.SALES_TAX_PAYABLE,
      tx,
    );

    let assetAccountDef = DEFAULT_ACCOUNTS.CASH_ON_HAND;
    if (data.paymentMethod === "mpesa")
      assetAccountDef = DEFAULT_ACCOUNTS.MOBILE_MONEY;
    else if (
      data.paymentMethod === "card" ||
      data.paymentMethod === "bank_transfer"
    )
      assetAccountDef = DEFAULT_ACCOUNTS.BANK_ACCOUNT;

    const assetAccount = await this.getEnsureAccount(assetAccountDef, tx);

    const netRevenue = Math.round(data.total - data.tax);
    const lines: JournalLineInput[] = [];

    // Only what was actually collected hits cash/bank; any shortfall is a
    // receivable (the customer owes it). Total debits always equal the total.
    const saleTotal = Math.round(data.total);
    const received = Math.min(
      Math.max(0, Math.round(data.amountPaid)),
      saleTotal,
    );
    const outstanding = saleTotal - received;

    // 1. Debit Cash/Bank for the amount received
    if (received > 0) {
      lines.push({
        accountId: assetAccount.id,
        debit: new Prisma.Decimal(received),
        credit: new Prisma.Decimal(0),
        description: `POS Collection (${data.paymentMethod})`,
      });
    }

    // 1b. Debit Accounts Receivable for the unpaid balance
    if (outstanding > 0) {
      const receivableAccount = await this.getEnsureAccount(
        DEFAULT_ACCOUNTS.ACCOUNTS_RECEIVABLE,
        tx,
      );
      lines.push({
        accountId: receivableAccount.id,
        debit: new Prisma.Decimal(outstanding),
        credit: new Prisma.Decimal(0),
        description: `POS Sale on account`,
      });
    }

    // 2. Credit Revenue for Net Sales
    lines.push({
      accountId: revenueAccount.id,
      debit: new Prisma.Decimal(0),
      credit: new Prisma.Decimal(netRevenue),
      description: `POS Revenue`,
    });

    // 3. Credit Tax Payable if tax > 0
    if (data.tax > 0) {
      lines.push({
        accountId: taxAccount.id,
        debit: new Prisma.Decimal(0),
        credit: new Prisma.Decimal(Math.round(data.tax)),
        description: `Sales Tax / VAT`,
      });
    }

    // 4. COGS & Inventory Asset Relief (if cost is available)
    if (data.cogs && data.cogs > 0) {
      const cogsAccount = await this.getEnsureAccount(
        DEFAULT_ACCOUNTS.COST_OF_GOODS,
        tx,
      );
      const inventoryAccount = await this.getEnsureAccount(
        DEFAULT_ACCOUNTS.INVENTORY_ASSET,
        tx,
      );

      const roundedCogs = Math.round(data.cogs);
      lines.push({
        accountId: cogsAccount.id,
        debit: new Prisma.Decimal(roundedCogs),
        credit: new Prisma.Decimal(0),
        description: `Cost of Goods Sold`,
      });
      lines.push({
        accountId: inventoryAccount.id,
        debit: new Prisma.Decimal(0),
        credit: new Prisma.Decimal(roundedCogs),
        description: `Inventory Relief`,
      });
    }

    // Record the treasury-side cash movement independent of whether the GL
    // journal entry below succeeds (a missing fiscal period must never
    // block a POS sale, but the cash was still actually received and
    // should still be reconcilable against the bank).
    if (received > 0 && !data.skipTreasury) {
      await BankTreasuryService.recordTransaction(tx, {
        paymentMethod: data.paymentMethod,
        type: "income",
        amount: received,
        description: `POS Sale #${data.saleId}`,
        referenceNo: data.saleId,
        category: "pos_sale",
      });
    }

    try {
      return await JournalEntryService.createJournalEntry(
        {
          entryDate: data.date,
          periodId: data.periodId,
          branchId: data.branchId,
          description: data.description ?? `POS Sale #${data.saleId}`,
          lines,
          sourceType: "SALES_DOCUMENT",
          sourceId: data.saleId,
          idempotencyKey: `sale:${data.saleId}`,
          createdBy: data.userId,
        },
        tx,
      );
    } catch (err: any) {
      // A missing fiscal period must never block a POS sale from completing.
      // Log the failure so finance staff can reconcile, but let the sale proceed.
      if (
        err?.message?.includes("No open fiscal period") ||
        err?.message?.includes("Fiscal period is closed")
      ) {
        const { logger } = await import('@core/utils/logger');
        // An error, not a warning: the sale is real but missing from the ledger until it is
        // posted. The finance dashboards flag these, and scripts/backfill-sale-journals.ts posts them.
        logger.error(
          { saleId: data.saleId, err: err.message, ledgerGap: true },
          "LEDGER GAP: POS sale completed but its journal entry was skipped (no open fiscal period). Open the period, then run npm run backfill:sale-journals:apply.",
        );
        return null;
      }
      throw err;
    }
  }

  /**
   * Record an approved credit note: the sale is reversed.
   * - Debit: Sales Revenue (net) and Sales Tax Payable (VAT)
   * - Credit, depending on how the customer is paid back:
   *     CASH    -> Cash on Hand (and a treasury expense for the cash paid out)
   *     ACCOUNT -> Accounts Receivable (what the customer owes goes down)
   *     HELD    -> Customer Credits (a walk-in customer's credit, goods still to be picked)
   * - Optional: Debit Inventory / Credit Cost of Goods Sold for the stock that came back
   */
  static async recordCreditNoteTransaction(
    tx: Prisma.TransactionClient,
    data: {
      creditNoteId: string;
      creditNoteNo: string;
      date: Date;
      /** Positive amounts, as the customer sees them. */
      tax: number;
      total: number;
      settlement: "CASH" | "ACCOUNT" | "HELD";
      userId: string;
      branchId: string;
      cogsReversal?: number;
      /** Backfill only: the cash refund was booked in the treasury when it was approved. */
      skipTreasury?: boolean;
      /** Backfill only: post into this fiscal period instead of the one the date falls in. */
      periodId?: string;
      /** Backfill only: replaces the default wording of the entry. */
      description?: string;
    },
  ) {
    const total = Math.round(Math.abs(data.total));
    const tax = Math.min(Math.round(Math.abs(data.tax)), total);
    const netRevenue = total - tax;
    if (total <= 0) return null;

    const revenueAccount = await this.getEnsureAccount(DEFAULT_ACCOUNTS.SALES_REVENUE, tx);
    const lines: JournalLineInput[] = [];

    lines.push({
      accountId: revenueAccount.id,
      debit: new Prisma.Decimal(netRevenue),
      credit: new Prisma.Decimal(0),
      description: `Credit Note ${data.creditNoteNo} - revenue reversed`,
    });
    if (tax > 0) {
      const taxAccount = await this.getEnsureAccount(DEFAULT_ACCOUNTS.SALES_TAX_PAYABLE, tx);
      lines.push({
        accountId: taxAccount.id,
        debit: new Prisma.Decimal(tax),
        credit: new Prisma.Decimal(0),
        description: `Credit Note ${data.creditNoteNo} - VAT reversed`,
      });
    }

    const creditAccountDef =
      data.settlement === "CASH"
        ? DEFAULT_ACCOUNTS.CASH_ON_HAND
        : data.settlement === "ACCOUNT"
          ? DEFAULT_ACCOUNTS.ACCOUNTS_RECEIVABLE
          : DEFAULT_ACCOUNTS.CUSTOMER_CREDITS;
    const creditAccount = await this.getEnsureAccount(creditAccountDef, tx);
    lines.push({
      accountId: creditAccount.id,
      debit: new Prisma.Decimal(0),
      credit: new Prisma.Decimal(total),
      description:
        data.settlement === "CASH"
          ? `Cash refund for ${data.creditNoteNo}`
          : data.settlement === "ACCOUNT"
            ? `Credited to customer account (${data.creditNoteNo})`
            : `Customer credit held (${data.creditNoteNo})`,
    });

    const cogs = Math.round(data.cogsReversal ?? 0);
    if (cogs > 0) {
      const cogsAccount = await this.getEnsureAccount(DEFAULT_ACCOUNTS.COST_OF_GOODS, tx);
      const inventoryAccount = await this.getEnsureAccount(DEFAULT_ACCOUNTS.INVENTORY_ASSET, tx);
      lines.push({
        accountId: inventoryAccount.id,
        debit: new Prisma.Decimal(cogs),
        credit: new Prisma.Decimal(0),
        description: `Returned stock back to inventory`,
      });
      lines.push({
        accountId: cogsAccount.id,
        debit: new Prisma.Decimal(0),
        credit: new Prisma.Decimal(cogs),
        description: `Cost of Goods Sold reversed`,
      });
    }

    // Cash that physically leaves the business is a treasury movement, reconcilable like any other.
    if (data.settlement === "CASH" && !data.skipTreasury) {
      await BankTreasuryService.recordTransaction(tx, {
        paymentMethod: "cash",
        type: "expense",
        amount: total,
        description: `Cash refund - credit note ${data.creditNoteNo}`,
        referenceNo: data.creditNoteId,
        category: "customer_refund",
      });
    }

    try {
      return await JournalEntryService.createJournalEntry(
        {
          entryDate: data.date,
          periodId: data.periodId,
          branchId: data.branchId,
          description: data.description ?? `Credit Note ${data.creditNoteNo}`,
          lines,
          sourceType: "SALES_DOCUMENT",
          sourceId: data.creditNoteId,
          idempotencyKey: `credit-note:${data.creditNoteId}`,
          createdBy: data.userId,
        },
        tx,
      );
    } catch (err: any) {
      // As with a sale: a missing fiscal period must not stop the credit note being approved.
      if (
        err?.message?.includes("No open fiscal period") ||
        err?.message?.includes("Fiscal period is closed")
      ) {
        const { logger } = await import('@core/utils/logger');
        logger.error(
          { creditNoteId: data.creditNoteId, err: err.message, ledgerGap: true },
          "LEDGER GAP: credit note approved but its journal entry was skipped (no open fiscal period). Open the period, then run npm run backfill:sale-journals:apply.",
        );
        return null;
      }
      throw err;
    }
  }

  /**
   * Record money received against an invoice that was not paid in full at the till:
   *   Dr Cash on hand / M-Pesa / Bank   what was received, by payment method
   *   Cr Accounts Receivable            what the customer owes comes down
   * Keyed on the payment, so posting it again returns the original entry.
   */
  static async recordInvoicePayment(
    tx: Prisma.TransactionClient,
    data: {
      paymentId: string;
      invoiceNo: string;
      branchId: string;
      userId: string;
      amount: number;
      paymentMethod: string;
      entryDate: Date;
      periodId?: string;
      /** Overrides the default wording, e.g. for a backfilled entry */
      description?: string;
    },
  ) {
    const amount = Math.round(data.amount);
    if (amount <= 0) return null;

    const receivable = await this.getEnsureAccount(
      DEFAULT_ACCOUNTS.ACCOUNTS_RECEIVABLE,
      tx,
    );
    // Cash is the till drawer, M-Pesa is mobile money; card, bank transfer and
    // cheque all land in the bank (the same split the treasury accounts use).
    const assetDef =
      data.paymentMethod === "cash"
        ? DEFAULT_ACCOUNTS.CASH_ON_HAND
        : data.paymentMethod === "mpesa"
          ? DEFAULT_ACCOUNTS.MOBILE_MONEY
          : DEFAULT_ACCOUNTS.BANK_ACCOUNT;
    const asset = await this.getEnsureAccount(assetDef, tx);

    return this.postOrLogGap("invoice payment", data.paymentId, () => JournalEntryService.createJournalEntry(
      {
        entryDate: data.entryDate,
        periodId: data.periodId,
        branchId: data.branchId,
        description:
          data.description ??
          `AR Payment Collection for Invoice #${data.invoiceNo} (${data.paymentId})`,
        lines: [
          {
            accountId: asset.id,
            debit: new Prisma.Decimal(amount),
            credit: new Prisma.Decimal(0),
            description: `Collection via ${data.paymentMethod}`,
          },
          {
            accountId: receivable.id,
            debit: new Prisma.Decimal(0),
            credit: new Prisma.Decimal(amount),
            description: `Clear AR Invoice #${data.invoiceNo}`,
          },
        ],
        sourceType: "AR_PAYMENT",
        sourceId: data.paymentId,
        idempotencyKey: `payment:${data.paymentId}`,
        createdBy: data.userId,
      },
      tx,
    ));
  }

  /**
   * Record goods received against a purchase order (one entry per GRN):
   *   Dr Inventory Asset      stocked goods, at the price on the LPO
   *   Dr Non-Stock Purchases  service / internal-use lines
   *   Dr VAT control (2001)   input VAT on the purchase
   *   Cr Accounts Payable     the vendor bill, VAT included
   *
   * A missing fiscal period does not stop the goods being received (stock that
   * cannot be received cannot be sold): the stock and the vendor bill are recorded,
   * the gap is logged and the entry is posted later by backfill-grn-journals.ts.
   * The entry is keyed on the GRN, so posting it again returns the original
   * instead of a duplicate.
   * Amounts are rounded here so debits and credits balance by construction.
   */
  static async recordGoodsReceipt(
    tx: Prisma.TransactionClient,
    data: {
      grnId: string;
      grnNumber: string;
      poNumber: string;
      vendorName: string;
      branchId: string;
      userId: string;
      inventoryAmount: number;
      nonStockAmount: number;
      vatAmount: number;
      /** Defaults to now; the backfill passes the original receipt date. */
      entryDate?: Date;
      periodId?: string;
      description?: string;
    },
  ) {
    const inventory = Math.round(data.inventoryAmount);
    const nonStock = Math.round(data.nonStockAmount);
    const vat = Math.round(data.vatAmount);
    const total = inventory + nonStock + vat;
    if (total <= 0) return null;

    const lines: JournalLineInput[] = [];
    if (inventory > 0) {
      const inventoryAccount = await this.getEnsureAccount(
        DEFAULT_ACCOUNTS.INVENTORY_ASSET,
        tx,
      );
      lines.push({
        accountId: inventoryAccount.id,
        debit: new Prisma.Decimal(inventory),
        credit: new Prisma.Decimal(0),
        description: `Stock received - ${data.grnNumber}`,
      });
    }
    if (nonStock > 0) {
      const purchasesAccount = await this.getEnsureAccount(
        DEFAULT_ACCOUNTS.NON_STOCK_PURCHASES,
        tx,
      );
      lines.push({
        accountId: purchasesAccount.id,
        debit: new Prisma.Decimal(nonStock),
        credit: new Prisma.Decimal(0),
        description: `Non-stock purchases - ${data.grnNumber}`,
      });
    }
    if (vat > 0) {
      const vatAccount = await this.getEnsureAccount(
        DEFAULT_ACCOUNTS.SALES_TAX_PAYABLE,
        tx,
      );
      lines.push({
        accountId: vatAccount.id,
        debit: new Prisma.Decimal(vat),
        credit: new Prisma.Decimal(0),
        description: `Input VAT - ${data.grnNumber}`,
      });
    }
    const payableAccount = await this.getEnsureAccount(
      DEFAULT_ACCOUNTS.ACCOUNTS_PAYABLE,
      tx,
    );
    lines.push({
      accountId: payableAccount.id,
      debit: new Prisma.Decimal(0),
      credit: new Prisma.Decimal(total),
      description: `Vendor bill ${data.grnNumber} - ${data.vendorName}`,
    });

    return this.postOrLogGap("goods receipt", data.grnId, () => JournalEntryService.createJournalEntry(
      {
        entryDate: data.entryDate ?? new Date(),
        periodId: data.periodId,
        branchId: data.branchId,
        description:
          data.description ??
          `Goods received ${data.grnNumber} (${data.poNumber}) - ${data.vendorName}`,
        lines,
        sourceType: "GRN",
        sourceId: data.grnId,
        idempotencyKey: `grn:${data.grnId}`,
        createdBy: data.userId,
      },
      tx,
    ));
  }

  // ============================================
  // Financial Reporting (Delegates to JournalEntryService)
  // ============================================

  static async getBankAccounts() {
    // Treasury source of truth: the BankAccount / BankTransaction model,
    // not ChartOfAccount (which represents GL control accounts used for
    // double-entry bookkeeping, e.g. "Cash on Hand"). This is what the
    // dashboard, alerts, and reconciliation features display.
    return await prisma.bankAccount.findMany({
      where: { is_active: true },
      orderBy: { account_name: "asc" },
    });
  }

  static async getBalanceSheet(asOfDate: Date = new Date(), branchId?: string) {
    return await JournalEntryService.getBalanceSheet(asOfDate, branchId);
  }

  static async getIncomeStatement(
    startDate: Date,
    endDate: Date,
    branchId?: string,
  ) {
    return await JournalEntryService.getIncomeStatement(
      startDate,
      endDate,
      branchId,
    );
  }

  static async getCashFlow(startDate: Date, endDate: Date, branchId?: string) {
    return await JournalEntryService.getCashFlow(startDate, endDate, branchId);
  }

  static async getTrialBalance(asOfDate: Date = new Date(), branchId?: string) {
    return await JournalEntryService.getTrialBalance(asOfDate, branchId);
  }
}
