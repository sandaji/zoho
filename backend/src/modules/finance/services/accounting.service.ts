// backend/src/modules/finance/services/accounting.service.ts
import { prisma } from '@core/database/db';
import { Prisma } from "../../../generated";
import { AccountType } from "../../../generated/enums.js";
import { JournalEntryService, JournalLineInput } from "./journal-entry.service";
import { BankTreasuryService } from "./bank-treasury.service";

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
    if (received > 0) {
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
          branchId: data.branchId,
          description: `POS Sale #${data.saleId}`,
          lines,
          sourceType: "SALES_DOCUMENT",
          sourceId: data.saleId,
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
        logger.warn(
          { saleId: data.saleId, err: err.message },
          "POS journal entry skipped — no open fiscal period. Sale completed successfully. Reconcile manually.",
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
    if (data.settlement === "CASH") {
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
          branchId: data.branchId,
          description: `Credit Note ${data.creditNoteNo}`,
          lines,
          sourceType: "SALES_DOCUMENT",
          sourceId: data.creditNoteId,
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
        logger.warn(
          { creditNoteId: data.creditNoteId, err: err.message },
          "Credit note journal entry skipped - no open fiscal period. Reconcile manually.",
        );
        return null;
      }
      throw err;
    }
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
