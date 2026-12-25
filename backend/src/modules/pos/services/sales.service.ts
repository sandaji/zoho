// backend/src/modules/pos/service/sales.service.ts
import { prisma } from "@core/database/db";
import {
  SalesDocumentType,
  SalesDocumentStatus,
  PaymentStatus,
  PaymentMethod,
} from "../../../generated/index.js";
import type { Prisma } from "../../../generated/index.js";
import { SequenceService } from "../../sequences/sequence.service";
import { AccountingService, DEFAULT_ACCOUNTS } from "../../finance/services/accounting.service";
import { JournalEntryService } from "../../finance/services/journal-entry.service";
import { BankTreasuryService } from "../../finance/services/bank-treasury.service";
import { StockValidationService } from "./stock-validation.service";
import { AppError, ErrorCode } from "@core/errors/errors";
import { logger } from "@core/utils/logger";
import { getRequestContext } from "@core/async-context";
import { PromotionService } from "../../promotions/promotion.service";
import { MpesaService } from "../../mpesa/mpesa.service";
import { WebhookService } from "../../integrations/webhook.service";
import { InventoryService } from "../../inventory/services/inventory.service";
import {
  calculateItemTotals,
  calculateDocumentTotals,
  applyOrderDiscount,
} from "@shared/sales-calculator";

// -----------------------------
// Service
// -----------------------------
export class SalesService {
  /**
   * Consume POS stock across active warehouses in a branch, oldest first.
   * Validation and product search use the same warehouse set and aggregate
   * availability, so stock in a secondary branch warehouse remains sellable.
   */
  private static async depleteStockAcrossWarehouses(
    tx: Prisma.TransactionClient,
    warehouses: Array<{ id: string }>,
    input: {
      productId: string;
      quantity: number;
      userId: string;
      salesId: string;
      reference: string;
    },
  ): Promise<number> {
    let remaining = input.quantity;
    let totalCost = 0;

    for (const warehouse of warehouses) {
      const inventory = await tx.inventory.findFirst({
        where: { productId: input.productId, warehouseId: warehouse.id },
        select: { available: true },
      });
      const available = Math.max(0, Math.floor(inventory?.available ?? 0));
      const quantity = Math.min(remaining, available);
      if (quantity <= 0) continue;

      const depletion = await InventoryService.depleteStockFIFO(tx, {
        productId: input.productId,
        warehouseId: warehouse.id,
        quantity,
        userId: input.userId,
        salesId: input.salesId,
        reference: input.reference,
      });
      totalCost += depletion.totalCost.toNumber();
      remaining -= quantity;
      if (remaining === 0) break;
    }

    if (remaining > 0) {
      throw new AppError(
        ErrorCode.INSUFFICIENT_INVENTORY,
        400,
        `Insufficient active-warehouse stock for product ${input.productId}: ${remaining} more required`,
      );
    }

    return totalCost;
  }

  // =============================
  // Create Draft / Quote / Invoice
  // =============================
  static async createDocument(
    input: {
      type: SalesDocumentType;
      status?: SalesDocumentStatus;
      customerId?: string;
      /** Whole-document discount applied after line discounts. */
      discount?: number;
      issueDate?: Date;
      dueDate?: Date | null;
      notes?: string;
      paymentMethod?: string; // Required for direct INVOICE creation
      items: {
        productId: string;
        description?: string;
        quantity: number;
        unitPrice: number;
        taxRate?: number;
        discount?: number;
      }[];
      allowStockOverride?: boolean;
    },
    branchId: string,
    userId: string,
  ) {
    // ── Direct Invoice creation ───────────────────────────────────────────────
    // When type is INVOICE we run full stock validation + deduction inside a
    // transaction, produce an SENT/UNPAID invoice, and record no upfront
    // payment (the cashier will record payment separately via the AR flow).
    if (input.type === SalesDocumentType.INVOICE) {
      return SalesService._createDirectInvoice(input, branchId, userId);
    }

    // ── Draft / Quote ─────────────────────────────────────────────────────────
    if (input.type === SalesDocumentType.DRAFT) {
      await StockValidationService.validateOrThrow(
        branchId,
        input.items,
        userId,
        false,
      );
    }

    if (input.type === SalesDocumentType.QUOTE) {
      await StockValidationService.validateOrThrow(
        branchId,
        input.items,
        userId,
        input.allowStockOverride || false,
      );
    }

    if (input.type === SalesDocumentType.CREDIT_NOTE) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "Credit notes must be created via the credit-note endpoint.",
      );
    }

    const documentId = await SequenceService.getNextNumber(
      input.type,
      branchId,
    );

    const preparedItems = input.items.map((item) => {
      const totals = calculateItemTotals(item);
      return {
        productId: item.productId,
        description: item.description || "Sale item",
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        taxRate: item.taxRate || 0,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        discount: totals.discount,
        total: totals.total,
      };
    });

    const totals = applyOrderDiscount(
      calculateDocumentTotals(preparedItems),
      input.discount ?? 0,
    );

    let finalIssueDate = input.issueDate || new Date();
    let finalDueDate = input.dueDate;

    if (input.type === SalesDocumentType.QUOTE) {
      finalIssueDate = new Date();
      const validUntil = new Date(finalIssueDate);
      validUntil.setDate(validUntil.getDate() + 3);
      finalDueDate = validUntil;
    }

    return prisma.salesDocument.create({
      data: {
        documentId,
        type: input.type,
        status: input.status || SalesDocumentStatus.DRAFT,
        branchId,
        customerId: input.customerId || null,
        issueDate: finalIssueDate,
        dueDate: finalDueDate || null,
        subtotal: totals.subtotal,
        tax: totals.tax,
        discount: totals.discount,
        total: totals.total,
        balance: totals.total,
        notes: input.notes || null,
        createdById: userId,
        items: { create: preparedItems },
      },
      include: { items: true, customer: true },
    });
  }

  // ── Private: direct INVOICE creation with stock deduction ─────────────────
  private static async _createDirectInvoice(
    input: {
      customerId?: string;
      issueDate?: Date;
      dueDate?: Date | null;
      notes?: string;
      paymentMethod?: string;
      items: {
        productId: string;
        description?: string;
        quantity: number;
        unitPrice: number;
        taxRate?: number;
        discount?: number;
      }[];
    },
    branchId: string,
    userId: string,
  ) {
    await StockValidationService.validateOrThrow(branchId, input.items, userId);

    const documentId = await SequenceService.getNextNumber(
      SalesDocumentType.INVOICE,
      branchId,
    );

    const preparedItems = input.items.map((item) => {
      const totals = calculateItemTotals(item);
      return {
        productId: item.productId,
        description: item.description || "Invoice item",
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        taxRate: item.taxRate || 0,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        discount: totals.discount,
        total: totals.total,
      };
    });

    const totals = calculateDocumentTotals(preparedItems);

    return prisma.$transaction(
      async (tx) => {
        const transactionWarehouses = await tx.warehouse.findMany({
          where: { branchId, isActive: true },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true },
        });
        if (transactionWarehouses.length === 0) {
          throw new AppError(ErrorCode.NOT_FOUND, 404, "No active warehouse found for this branch");
        }

        // Create the invoice in SENT / UNPAID state — payment recorded separately
        const invoice = await tx.salesDocument.create({
          data: {
            documentId,
            type: SalesDocumentType.INVOICE,
            status: SalesDocumentStatus.SENT,
            paymentStatus: PaymentStatus.UNPAID,
            branchId,
            customerId: input.customerId || null,
            issueDate: input.issueDate || new Date(),
            dueDate: input.dueDate || null,
            subtotal: totals.subtotal,
            tax: totals.tax,
            discount: totals.discount,
            total: totals.total,
            balance: totals.total,
            paidAmount: 0,
            notes: input.notes || null,
            createdById: userId,
            items: { create: preparedItems },
          },
          include: { items: true, customer: true },
        });

        // Deduct stock using canonical FIFO — updates StockBatch, Inventory
        // ledger, writes StockMovement audit row, and re-syncs BranchInventory.
        let directCogs = 0;
        for (const item of preparedItems) {
          const cost = await this.depleteStockAcrossWarehouses(tx, transactionWarehouses, {
            productId: item.productId,
            quantity: item.quantity,
            userId,
            salesId: invoice.id,
            reference: `Direct Invoice ${invoice.documentId}`,
          });
          directCogs += Math.floor(cost);
        }

        // Nothing is collected yet, so the whole invoice goes to receivables; revenue, VAT and cost of goods sold are booked now.
        await AccountingService.recordSaleTransaction(tx, {
          saleId: invoice.id,
          date: new Date(),
          amountPaid: 0,
          paymentMethod: "credit",
          subtotal: invoice.subtotal,
          tax: invoice.tax,
          total: invoice.total,
          userId,
          branchId,
          cogs: directCogs,
        });

        // Update customer's outstanding balance if a customer is attached
        if (invoice.customerId) {
          await tx.customer.update({
            where: { id: invoice.customerId },
            data: { currentBalance: { increment: Math.floor(invoice.total) } },
          });
        }

        return invoice;
      },
      { timeout: 30000 },
    );
  }

  // =============================
  // Before a quote / draft becomes an invoice: what does it need?
  // =============================
  /**
   * Works out whether converting needs anyone's sign-off. Nothing is saved.
   *  - An external payment (bank transfer, cheque, M-Pesa, card) must be confirmed by accounts.
   *  - A credit balance over the customer's credit limit, or for a customer with overdue
   *    invoices, must be approved by a manager.
   */
  static async assessInvoicing(
    sourceId: string,
    options: { customerId?: string | null; amountPaid?: number; paymentMethod?: string },
  ) {
    const source = await prisma.salesDocument.findUnique({
      where: { id: sourceId },
      select: { total: true, customerId: true },
    });
    if (!source) throw new AppError(ErrorCode.NOT_FOUND, 404, "Source document not found");

    const customerId = options.customerId === undefined ? source.customerId : options.customerId;
    const paid = Math.min(Math.max(0, options.amountPaid || 0), source.total);
    const balance = Math.max(0, source.total - paid);
    const method = options.paymentMethod;
    const externalPayment = paid > 0 && !!method && method !== "cash" && method !== "credit";

    const creditReasons: string[] = [];
    if (balance > 0 && customerId) {
      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { name: true, creditLimit: true, currentBalance: true },
      });
      if (customer) {
        const limit = Math.floor(Number(customer.creditLimit || 0));
        const owed = Math.floor(Number(customer.currentBalance || 0));
        if (owed + Math.floor(balance) > limit) {
          creditReasons.push(
            `${customer.name} owes KSh ${owed.toLocaleString("en-KE")} and this sale adds KSh ${Math.floor(balance).toLocaleString("en-KE")}, over the credit limit of KSh ${limit.toLocaleString("en-KE")}`,
          );
        }
        const overdue = await prisma.salesDocument.count({
          where: {
            customerId,
            type: SalesDocumentType.INVOICE,
            status: { in: [SalesDocumentStatus.SENT, SalesDocumentStatus.PARTIALLY_PAID] },
            balance: { gt: 0 },
            dueDate: { lt: new Date() },
          },
        });
        if (overdue > 0) {
          creditReasons.push(`${customer.name} has ${overdue} overdue invoice${overdue === 1 ? "" : "s"}`);
        }
      }
    }

    return {
      externalPayment,
      needsCreditApproval: creditReasons.length > 0,
      creditReasons,
      paid,
      balance,
      total: source.total,
      customerId,
    };
  }

  // =============================
  // Convert Quote / Draft → Invoice
  // =============================
  static async convertToInvoice(
    sourceId: string,
    branchId: string,
    userId: string,
    options: {
      customerId?: string | null;
      notes?: string;
      amountPaid?: number;
      paymentMethod?: string;
      paymentReference?: string | null;
      paymentConfirmed?: boolean;
    } = {},
  ) {
    const source = await prisma.salesDocument.findUnique({
      where: { id: sourceId },
      include: { items: true },
    });

    if (!source)
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Source document not found");
    if (source.type === SalesDocumentType.INVOICE)
      throw new AppError(ErrorCode.BAD_REQUEST, 400, "Already an invoice");
    if (source.type === SalesDocumentType.CREDIT_NOTE)
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "Cannot convert credit note to invoice",
      );

    // A converted quote stays on file; converting it again would invoice, deduct stock and charge
    // the customer twice.
    if (source.status === SalesDocumentStatus.CONVERTED)
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "This document has already been converted to an invoice",
      );

    // Same rule as a till sale: an invoice that is not paid in full needs a customer to owe it.
    const invoiceCustomerId =
      options.customerId === undefined ? source.customerId : options.customerId;
    const paidNow = Math.min(Math.max(0, options.amountPaid || 0), source.total);
    if (paidNow < source.total && !invoiceCustomerId) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "A customer is required when the invoice is not paid in full",
      );
    }

    const hasExternalPayment =
      (options.amountPaid ?? 0) > 0 &&
      !!options.paymentMethod &&
      options.paymentMethod !== "cash" &&
      options.paymentMethod !== "credit";
    if (
      hasExternalPayment &&
      (!options.paymentConfirmed || !options.paymentReference?.trim())
    ) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "Confirm the external payment and provide its reference before converting",
      );
    }

    await StockValidationService.validateOrThrow(
      branchId,
      source.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      })),
      userId,
      false, // No override on conversion
    );

    const documentId = await SequenceService.getNextNumber(
      SalesDocumentType.INVOICE,
      branchId,
    );

    return prisma.$transaction(
      async (tx) => {
        const transactionWarehouses = await tx.warehouse.findMany({
          where: { branchId, isActive: true },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true },
        });
        if (transactionWarehouses.length === 0) {
          throw new AppError(ErrorCode.NOT_FOUND, 404, "No active warehouse found for this branch");
        }
        // Claim the source first. Two simultaneous conversions of the same quote: only one
        // gets past this line; the other fails and rolls back.
        const claimed = await tx.salesDocument.updateMany({
          where: { id: sourceId, status: { not: SalesDocumentStatus.CONVERTED } },
          data: { status: SalesDocumentStatus.CONVERTED },
        });
        if (claimed.count !== 1) {
          throw new AppError(
            ErrorCode.BAD_REQUEST,
            409,
            "This document has already been converted to an invoice",
          );
        }

        const session = await tx.cashierSession.findFirst({
          where: { userId, branchId, status: "OPEN" },
          select: { id: true },
        });

        // Create invoice
        const invoice = await tx.salesDocument.create({
          data: {
            documentId,
            type: SalesDocumentType.INVOICE,
            status: (options.amountPaid || 0) >= source.total ? SalesDocumentStatus.PAID : (options.amountPaid || 0) > 0 ? SalesDocumentStatus.PARTIALLY_PAID : SalesDocumentStatus.SENT,
            paymentStatus: (options.amountPaid || 0) >= source.total ? PaymentStatus.PAID : (options.amountPaid || 0) > 0 ? PaymentStatus.PARTIALLY_PAID : PaymentStatus.UNPAID,
            branchId,
            customerId: options.customerId === undefined ? source.customerId : options.customerId,
            issueDate: new Date(),
            // A quote's "due date" is how long the quotation stays valid, not a payment term, so it must
            // not carry over: it would make every credit invoice look overdue after 3 days.
            dueDate: source.type === SalesDocumentType.QUOTE ? null : source.dueDate,
            subtotal: source.subtotal,
            tax: source.tax,
            discount: source.discount,
            total: source.total,
            balance: Math.max(0, source.total - Math.min(options.amountPaid || 0, source.total)),
            paidAmount: Math.min(options.amountPaid || 0, source.total),
            sessionId: session?.id ?? null,
            notes: [options.notes ?? source.notes, (options.amountPaid || 0) < source.total && (options.amountPaid || 0) > 0 ? `Payment short by ${Math.floor(source.total - (options.amountPaid || 0))}; balance remains on account.` : null, (options.amountPaid || 0) > source.total ? `Overpayment of ${Math.floor((options.amountPaid || 0) - source.total)} recorded as change.` : null].filter(Boolean).join("\n") || null,
            // sourceDocumentId is a self-referencing FK with onDelete: NoAction.
            // For a QUOTE we keep the source (marked CONVERTED below), so the
            // reference is valid. For a DRAFT we delete the source right after
            // this create, so pointing at it would violate the FK constraint
            // the moment we tried to delete it — leave it unset instead.
            sourceDocumentId:
              source.type === SalesDocumentType.QUOTE ? source.id : null,
            createdById: userId,
            items: {
              create: source.items.map((item) => ({
                productId: item.productId,
                description: item.description,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                taxRate: item.taxRate,
                subtotal: item.subtotal,
                taxAmount: item.taxAmount,
                discount: item.discount,
                total: item.total,
              })),
            },
          },
          include: { items: true },
        });

        const received = Math.min(Math.max(0, options.amountPaid || 0), invoice.total);
        const paymentMethod = options.paymentMethod || "cash";
        // An M-Pesa code can pay for one invoice only (same guard as a till sale).
        if (received > 0) {
          await MpesaService.claimReceipt(tx, {
            method: paymentMethod,
            reference: options.paymentReference,
            salesDocumentId: invoice.id,
            amount: Math.floor(received),
          });
        }
        if (received > 0 || options.paymentMethod === "credit") {
          await tx.payment.create({
            data: {
              salesDocumentId: invoice.id,
              customerId: invoice.customerId,
              amount: Math.floor(received),
              method: paymentMethod as PaymentMethod,
              reference:
                options.paymentReference?.trim() ||
                ((options.amountPaid || 0) > invoice.total
                  ? `Overpayment ${Math.floor((options.amountPaid || 0) - invoice.total)} recorded as change`
                  : null),
              createdById: userId,
            },
          });
        }

        if (session) {
          const receivedUpdate = { increment: Math.floor(received) };
          await tx.cashierSession.update({
            where: { id: session.id },
            data: {
              totalSalesCount: { increment: 1 },
              totalSalesAmount: { increment: Math.floor(invoice.total) },
              ...(paymentMethod === "cash"
                ? { totalCashReceived: receivedUpdate }
                : paymentMethod === "card"
                  ? { totalCardReceived: receivedUpdate }
                  : paymentMethod === "mpesa"
                    ? { totalMpesaReceived: receivedUpdate }
                    : { totalOtherReceived: receivedUpdate }),
            },
          });
        }

        // REQUIREMENT 5: Deduct stock when invoice is created
        // Deduct stock using canonical FIFO
        let convertCogs = 0;
        for (const item of source.items) {
          const cost = await this.depleteStockAcrossWarehouses(tx, transactionWarehouses, {
            productId: item.productId,
            quantity: item.quantity,
            userId,
            salesId: invoice.id,
            reference: `Invoice ${invoice.documentId} (converted from ${source.type})`,
          });
          convertCogs += Math.floor(cost);
        }

        // Book the sale in the ledger, as a till sale does: cash/bank for what was received, receivable
        // for the rest, revenue and VAT, and cost of goods sold against inventory.
        await AccountingService.recordSaleTransaction(tx, {
          saleId: invoice.id,
          date: new Date(),
          amountPaid: Math.floor(received),
          paymentMethod,
          subtotal: invoice.subtotal,
          tax: invoice.tax,
          total: invoice.total,
          userId,
          branchId,
          cogs: convertCogs,
        });

        // REQUIREMENT 2: Handle source document based on type
        if (source.type === SalesDocumentType.DRAFT) {
          // PERMANENTLY DELETE the draft
          await tx.salesDocument.delete({
            where: { id: sourceId },
          });
        } else if (source.type === SalesDocumentType.QUOTE) {
          // Keep the quote for audit/history, mark as CONVERTED
          await tx.salesDocument.update({
            where: { id: sourceId },
            data: { status: SalesDocumentStatus.CONVERTED },
          });
        }

        // Update customer's balance when converting to an invoice
        if (invoice.customerId) {
          await tx.customer.update({
            where: { id: invoice.customerId },
            data: {
              currentBalance: { increment: Math.floor(invoice.balance) },
            },
          });
        }

        return invoice;
      },
      { timeout: 30000 },
    );
  }

  // =============================
  // POS pricing (shared by the sale and the till's preview)
  // =============================

  /**
   * Looks each line up in the catalogue and applies promotions. Unit prices
   * are VAT-inclusive. Throws on duplicate lines, unknown/inactive products
   * and invalid discounts.
   */
  private static async pricePOSLines(
    branchId: string,
    items: { productId: string; quantity: number; discount?: number }[],
  ) {
    const productIds = items.map((item) => item.productId);
    if (new Set(productIds).size !== productIds.length) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "Duplicate product lines are not allowed - combine the quantities on one line",
      );
    }

    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: {
        id: true,
        name: true,
        unit_price: true,
        tax_rate: true,
        isActive: true,
      },
    });
    const productById = new Map(products.map((p) => [p.id, p]));

    const pricedItems = items.map((item) => {
      const product = productById.get(item.productId);
      if (!product || !product.isActive) {
        throw new AppError(
          ErrorCode.NOT_FOUND,
          404,
          `Product not found or inactive: ${item.productId}`,
        );
      }

      const discount = item.discount ?? 0;
      const lineValue = Math.floor(item.quantity * product.unit_price);
      if (!Number.isFinite(discount) || discount < 0 || discount > lineValue) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          400,
          `Invalid discount for ${product.name}`,
        );
      }

      return {
        productId: item.productId,
        description: product.name,
        quantity: item.quantity,
        unitPrice: product.unit_price,
        taxRate: product.tax_rate,
        discount,
      };
    });

    // Promotions are decided here from the catalogue price, never by the client.
    // One promotion per line (the best for the customer), added on top of any
    // manual line discount.
    const promoResult = await PromotionService.evaluate({
      branchId,
      lines: pricedItems.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        manualDiscount: i.discount,
      })),
    });
    for (const item of pricedItems) {
      const hit = promoResult.get(item.productId);
      if (hit) item.discount += hit.discount;
    }

    return { pricedItems, promoResult };
  }

  /** Line and document totals for priced lines (VAT-inclusive prices). */
  private static totalPOSLines(
    pricedItems: {
      productId: string;
      description: string;
      quantity: number;
      unitPrice: number;
      taxRate: number;
      discount: number;
    }[],
    orderDiscount: number,
  ) {
    const preparedItems = pricedItems.map((item) => {
      const totals = calculateItemTotals(item);
      return {
        productId: item.productId,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        taxRate: item.taxRate,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        discount: totals.discount,
        total: totals.total,
      };
    });

    // Fold in the whole-order discount (section 7B), separate from any
    // per-item discounts already summed into the document totals.
    const totals = applyOrderDiscount(
      calculateDocumentTotals(preparedItems),
      orderDiscount,
    );

    return { preparedItems, totals };
  }

  /**
   * What a sale would come to, without saving anything. Used by the till to
   * show Subtotal (ex-VAT), VAT, Discount and Total before payment.
   */
  static async previewPOSSale(input: {
    branchId: string;
    items: { productId: string; quantity: number; discount?: number }[];
    discount?: number;
  }) {
    const { pricedItems } = await SalesService.pricePOSLines(
      input.branchId,
      input.items,
    );
    const { preparedItems, totals } = SalesService.totalPOSLines(
      pricedItems,
      input.discount ?? 0,
    );

    return {
      subtotal: totals.subtotal,
      tax: totals.tax,
      discount: totals.discount,
      total: totals.total,
      lines: preparedItems.map((l) => ({
        productId: l.productId,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        subtotal: l.subtotal,
        tax: l.taxAmount,
        discount: l.discount,
        total: l.total,
      })),
    };
  }

  // =============================
  // POS Sale (Paid Invoice)
  // =============================
  static async createPOSSale(input: {
    branchId: string;
    userId: string;
    /**
     * Unit price and tax rate are intentionally NOT accepted here: they are
     * always read from the product catalogue so a client can't under-charge.
     */
    items: {
      productId: string;
      quantity: number;
      /** Absolute discount on this line (never more than the line's pre-tax value). */
      discount?: number;
    }[];
    paymentMethod: string;
    amountPaid: number;
    paymentReference?: string | null;
    paymentConfirmed?: boolean;
    notes?: string;
    customerId?: string;
    idempotencyKey?: string;
    /** Whole-order discount (section 7B) — separate from any per-item discounts already in `items`. */
    discount?: number;
    /**
     * When true the user must have an OPEN cashier session. The session is
     * always linked to the sale (and its totals updated) when one exists.
     */
    requireSession?: boolean;
    /** The total the till showed the customer; the sale is refused if the server's figure differs. */
    expectedTotal?: number;
  }) {
    const {
      branchId,
      userId,
      items,
      paymentMethod,
      amountPaid,
      paymentReference,
      paymentConfirmed,
      notes,
      customerId,
      idempotencyKey,
      discount: orderDiscount = 0,
      requireSession = false,
      expectedTotal,
    } = input;

    if (
      paymentMethod !== "cash" &&
      (!paymentConfirmed || !paymentReference?.trim())
    ) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "Confirm the external payment and provide its reference before completing the sale",
      );
    }

    // Idempotency check: if idempotency key provided, check for existing sale
    if (idempotencyKey) {
      const existingSale = await prisma.salesDocument.findFirst({
        where: {
          idempotencyKey,
          branchId,
          createdById: userId,
          type: SalesDocumentType.INVOICE,
        },
        include: { items: true, payments: true },
      });

      if (existingSale) {
        logger.info(
          { idempotencyKey, existingSaleId: existingSale.id },
          "Returning existing sale for idempotency key",
        );
        // Change given at the till isn't stored, so a replay reports 0.
        return { ...existingSale, change: 0 };
      }
    }

    if (!Number.isFinite(amountPaid) || amountPaid < 0) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "Amount paid must be zero or more",
      );
    }

    // Prices and tax rates ALWAYS come from the product catalogue.
    const { pricedItems, promoResult } = await SalesService.pricePOSLines(
      branchId,
      items,
    );

    await StockValidationService.validateOrThrow(branchId, pricedItems, userId);

    // Cashier session: link the sale to it so the session's totals (and the
    // expected cash at close) are correct. Non-admin users must have one open.
    const session = await prisma.cashierSession.findFirst({
      where: { userId, branchId, status: "OPEN" },
      select: { id: true },
    });
    if (!session && requireSession) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "Open a cashier session before making a sale",
      );
    }

    const documentId = await SequenceService.getNextNumber(
      SalesDocumentType.INVOICE,
      branchId,
    );

    // Unit prices include VAT; the calculator splits each line into ex-VAT
    // subtotal + VAT, then folds in the whole-order discount (section 7B).
    const { preparedItems, totals } = SalesService.totalPOSLines(
      pricedItems,
      orderDiscount,
    );

    // The screen's total and the server's can differ (a promotion started or ended, a price changed).
    // Refuse rather than silently turning the difference into a credit balance or a short payment.
    if (expectedTotal !== undefined && Math.floor(expectedTotal) !== totals.total) {
      throw new AppError(
        ErrorCode.INVALID_OPERATION,
        409,
        `The total changed from KSh ${Math.floor(expectedTotal).toLocaleString("en-KE")} to KSh ${totals.total.toLocaleString("en-KE")} (a price or promotion changed). Check the cart and try again.`,
      );
    }

    // Only what is owed is applied to the invoice. Cash handed over beyond the
    // total is change - it must not be booked as a payment or as cash received.
    const tendered = Math.floor(amountPaid);
    const paidApplied = Math.min(tendered, totals.total);
    const change = tendered - paidApplied;
    const balance = totals.total - paidApplied;
    const isPaid = balance <= 0;

    if (balance > 0 && !customerId) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "A customer is required when a sale is not paid in full",
      );
    }

    try {
    return await prisma.$transaction(
      async (tx) => {
        const transactionWarehouses = await tx.warehouse.findMany({
          where: { branchId, isActive: true },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true },
        });
        if (transactionWarehouses.length === 0) {
          throw new AppError(ErrorCode.NOT_FOUND, 404, "No active warehouse found for this branch");
        }

        const invoice = await tx.salesDocument.create({
          data: {
            documentId,
            type: SalesDocumentType.INVOICE,
            status: isPaid
              ? SalesDocumentStatus.PAID
              : SalesDocumentStatus.PARTIALLY_PAID,
            paymentStatus: isPaid
              ? PaymentStatus.PAID
              : PaymentStatus.PARTIALLY_PAID,
            branchId,
            customerId: customerId || null,
            issueDate: new Date(),
            subtotal: totals.subtotal,
            tax: totals.tax,
            discount: totals.discount,
            total: totals.total,
            balance,
            paidAmount: paidApplied,
            sessionId: session?.id ?? null,
            notes: notes || null,
            createdById: userId,
            idempotencyKey: idempotencyKey || null,
            items: { create: preparedItems },
          },
          include: { items: true },
        });

        await PromotionService.recordRedemptions(tx, {
          salesDocumentId: invoice.id,
          branchId,
          lines: pricedItems.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            promotion: promoResult.get(i.productId)?.promotion ?? null,
          })),
        });

        // An M-Pesa code can pay for one sale only; STK-push codes are tied to this sale.
        if (paidApplied > 0) {
          await MpesaService.claimReceipt(tx, {
            method: paymentMethod,
            reference: paymentReference,
            salesDocumentId: invoice.id,
            amount: paidApplied,
          });
        }

        // Recorded in the same transaction, so an event exists only for a sale that really committed.
        await WebhookService.emit(
          "sale.created",
          {
            id: invoice.id,
            number: invoice.documentId,
            branchId: invoice.branchId,
            customerId: invoice.customerId,
            status: invoice.status,
            subtotal: invoice.subtotal,
            discount: invoice.discount,
            tax: invoice.tax,
            total: invoice.total,
            paid: invoice.paidAmount,
            balance: invoice.balance,
            paymentMethod,
            issuedAt: invoice.issueDate,
            items: invoice.items.map((i) => ({ productId: i.productId, description: i.description, quantity: i.quantity, unitPrice: i.unitPrice, total: i.total })),
          },
          tx,
        );

        if (paidApplied > 0) {
          await tx.payment.create({
            data: {
              salesDocumentId: invoice.id,
              customerId: customerId || null,
              amount: paidApplied,
              method: paymentMethod as PaymentMethod,
              reference: paymentMethod === "cash" ? null : paymentReference?.trim() || null,
              paymentDate: new Date(),
              createdById: userId,
            },
          });
        }

        // Update customer balance if they bought on credit/partial payment
        if (customerId && balance > 0) {
          await tx.customer.update({
            where: { id: customerId },
            data: {
              currentBalance: { increment: balance },
            },
          });
        }

        // Keep the cashier session's running totals correct. Close-of-day
        // reconciliation compares the counted cash with totalCashReceived.
        if (session) {
          const received = { increment: paidApplied };
          const sessionUpdate = await tx.cashierSession.updateMany({
            where: { id: session.id, status: "OPEN" },
            data: {
              totalSalesCount: { increment: 1 },
              totalSalesAmount: { increment: totals.total },
              ...(paymentMethod === "cash"
                ? { totalCashReceived: received }
                : paymentMethod === "card"
                  ? { totalCardReceived: received }
                  : paymentMethod === "mpesa"
                    ? { totalMpesaReceived: received }
                    : { totalOtherReceived: received }),
            },
          });
          if (sessionUpdate.count !== 1) {
            throw new AppError(
              ErrorCode.INVALID_OPERATION,
              409,
              "The cashier session was closed during checkout. Retry the sale in an open session.",
            );
          }
        }

        // Update inventory using canonical FIFO — correct COGS, StockBatch
        // depletion, audit trail, and BranchInventory sync all in one call.
        let totalCogs = 0;
        for (const item of preparedItems) {
          const depletionCost = await this.depleteStockAcrossWarehouses(
            tx,
            transactionWarehouses,
            {
              productId: item.productId,
              quantity: item.quantity,
              userId,
              salesId: invoice.id,
              reference: `POS Sale - ${invoice.documentId}`,
            },
          );
          totalCogs += Math.floor(depletionCost);
        }

        // Record financial transaction
        await AccountingService.recordSaleTransaction(tx, {
          saleId: invoice.id,
          date: new Date(),
          amountPaid: paidApplied,
          paymentMethod: paymentMethod,
          subtotal: totals.subtotal,
          tax: totals.tax,
          total: totals.total,
          userId: userId,
          branchId: branchId,
          cogs: totalCogs,
        });

        return { ...invoice, change };
      },
      { timeout: 60000 },
    );
    } catch (error: any) {
      // Two simultaneous requests with the same Idempotency-Key: the unique
      // index lets only one insert win. Return the winner's sale for the loser.
      if (idempotencyKey && error?.code === "P2002") {
        const existing = await prisma.salesDocument.findFirst({
          where: { idempotencyKey },
          include: { items: true, payments: true },
        });
        if (existing) {
          if (existing.branchId === branchId && existing.createdById === userId) {
            return { ...existing, change: 0 };
          }
          throw new AppError(
            ErrorCode.ALREADY_EXISTS,
            409,
            "Idempotency key was already used by another request",
          );
        }
      }
      throw error;
    }
  }

  // =============================
  // Credit Note
  // =============================
  static async createCreditNote(input: {
    invoiceId: string;
    items: {
      productId: string;
      description?: string;
      quantity: number;
      unitPrice: number;
      taxRate?: number;
      discount?: number;
    }[];
    reason?: string;
    /** How the customer is paid back once the credit note is approved. */
    settlement?: "ACCOUNT" | "CASH" | "GOODS";
    /** A salesman can only credit invoices they made themselves. */
    restrictToOwn?: boolean;
    branchId: string | null;
    userId: string;
  }) {
    const { invoiceId, items, reason, userId } = input;

    const invoice = await prisma.salesDocument.findUnique({
      where: { id: invoiceId },
      include: { items: true },
    });

    // REQUIREMENT: Credit note must link to an invoice
    if (!invoice || invoice.type !== SalesDocumentType.INVOICE)
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "Invalid invoice - credit notes must reference an existing invoice",
      );

    if (!items?.length) {
      throw new AppError(ErrorCode.BAD_REQUEST, 400, "Select at least one item to credit");
    }

    const notCreditable: SalesDocumentStatus[] = [
      SalesDocumentStatus.VOID,
      SalesDocumentStatus.DRAFT,
      SalesDocumentStatus.PARKED,
      SalesDocumentStatus.HELD,
    ];
    if (notCreditable.includes(invoice.status)) {
      throw new AppError(
        ErrorCode.OPERATION_NOT_ALLOWED,
        422,
        `This invoice is ${invoice.status.toLowerCase()} and cannot be credited`,
      );
    }

    // A salesman can only credit their own invoices.
    if (input.restrictToOwn && invoice.createdById !== userId) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        403,
        "You can only raise a credit note against your own invoices",
      );
    }

    // Time limit: 6 months when the customer is in the system, otherwise 3 days.
    const creditDeadline = new Date(invoice.issueDate);
    if (invoice.customerId) creditDeadline.setMonth(creditDeadline.getMonth() + 6);
    else creditDeadline.setDate(creditDeadline.getDate() + 3);
    if (new Date() > creditDeadline) {
      throw new AppError(
        ErrorCode.OPERATION_NOT_ALLOWED,
        422,
        invoice.customerId
          ? "This invoice is older than 6 months, so a credit note can no longer be raised"
          : "A counter sale can only be credited within 3 days of the purchase",
      );
    }

    const settlement: "ACCOUNT" | "CASH" | "GOODS" =
      input.settlement ?? (invoice.customerId ? "ACCOUNT" : "CASH");
    if (settlement === "ACCOUNT" && !invoice.customerId) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "Account credit needs a customer on the invoice. Choose a cash refund or goods instead",
      );
    }

    // Quantities: only items on this invoice, and never more than was sold less what is
    // already credited. Prices come from the invoice, never from the request.
    const earlierCreditNotes = await prisma.salesDocument.findMany({
      where: {
        type: SalesDocumentType.CREDIT_NOTE,
        sourceDocumentId: invoice.id,
        status: { not: SalesDocumentStatus.VOID },
      },
      include: { items: true },
    });
    const alreadyCredited = new Map<string, number>();
    for (const cn of earlierCreditNotes) {
      for (const it of cn.items) {
        alreadyCredited.set(it.productId, (alreadyCredited.get(it.productId) || 0) + Math.abs(it.quantity));
      }
    }
    const requested = new Map<string, number>();
    for (const item of items) {
      const qty = Number(item.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new AppError(ErrorCode.BAD_REQUEST, 400, "Each credited quantity must be more than zero");
      }
      requested.set(item.productId, (requested.get(item.productId) || 0) + qty);
    }

    const preparedItems: {
      productId: string;
      description: string;
      quantity: number;
      unitPrice: number;
      taxRate: number;
      subtotal: number;
      taxAmount: number;
      discount: number;
      total: number;
    }[] = [];
    for (const [productId, qty] of requested) {
      const line = invoice.items.find((i) => i.productId === productId);
      if (!line) {
        throw new AppError(ErrorCode.BAD_REQUEST, 400, "An item you selected is not on this invoice");
      }
      const left = line.quantity - (alreadyCredited.get(productId) || 0);
      if (qty > left + 1e-9) {
        throw new AppError(
          ErrorCode.OPERATION_NOT_ALLOWED,
          422,
          `Only ${left} of "${line.description}" can still be credited`,
        );
      }
      // The line's own discount is returned in proportion to the quantity.
      const discount =
        line.quantity > 0 ? Math.floor((Number(line.discount || 0) * qty) / line.quantity) : 0;
      const lineTotals = calculateItemTotals({
        quantity: qty,
        unitPrice: line.unitPrice,
        taxRate: line.taxRate,
        discount,
      });
      preparedItems.push({
        productId,
        description: line.description || "Credit item",
        quantity: -qty,
        unitPrice: line.unitPrice,
        taxRate: line.taxRate || 0,
        subtotal: -lineTotals.subtotal,
        taxAmount: -lineTotals.taxAmount,
        discount: lineTotals.discount,
        total: -lineTotals.total,
      });
    }

    const totals = calculateDocumentTotals(preparedItems);

    // A cash refund can never be more than the customer actually paid.
    if (settlement === "CASH") {
      const refundedBefore = earlierCreditNotes.reduce((sum, cn) => sum + Math.abs(cn.total), 0);
      if (refundedBefore + Math.abs(totals.total) > (invoice.paidAmount || 0) + 0.5) {
        throw new AppError(
          ErrorCode.OPERATION_NOT_ALLOWED,
          422,
          "A cash refund cannot be more than the customer paid. Choose account credit for the rest",
        );
      }
    }

    // Admin users in "All Branches" mode have no branchId in their token;
    // fall back to the invoice's own branch so the sequence number is correct.
    const branchId = input.branchId ?? invoice.branchId;

    const documentId = await SequenceService.getNextNumber(
      SalesDocumentType.CREDIT_NOTE,
      branchId,
    );

    const settlementLabel =
      settlement === "ACCOUNT"
        ? "Credit to customer account"
        : settlement === "CASH"
          ? "Cash refund"
          : "Goods of the same value";

    const created = await prisma.salesDocument.create({
      data: {
        documentId,
        type: SalesDocumentType.CREDIT_NOTE,
        status: SalesDocumentStatus.DRAFT,
        branchId,
        customerId: invoice.customerId,
        issueDate: new Date(),
        subtotal: totals.subtotal,
        tax: totals.tax,
        discount: totals.discount,
        total: totals.total,
        balance: totals.total,
        notes: [reason, `Settlement: ${settlementLabel}`].filter(Boolean).join(" | "),
        sourceDocumentId: invoice.id,
        createdById: userId,
        items: { create: preparedItems },
      },
      include: { items: true },
    });

    return Object.assign(created, { settlement });
  }

  // =============================
  // Void Document
  // =============================
  /**
   * Cancel a document. For an invoice that has already booked stock and revenue,
   * everything that was booked is undone in one transaction:
   *  - the ledger: every entry posted for the sale (and for later payments on it)
   *    is reversed, so revenue, VAT, cost of goods sold, receivables and cash all
   *    come back;
   *  - stock goes back to the warehouses it was taken from, valued at the cost
   *    that was booked to cost of goods sold;
   *  - money collected comes out of the treasury accounts and, for payments taken
   *    with the sale in a till session that is still open, out of that session;
   *  - what the customer still owed on the invoice comes off their balance.
   * Nothing can be reversed twice: a void document is refused, and an invoice
   * with credit notes against it cannot be voided (credit the rest instead).
   * The reversal is dated today. If there is no open fiscal period the void still goes
   * through (a sale can always be cancelled at the till): the stock, cash and balances are
   * put right, the ledger reversal is logged as a gap and posted later by
   * backfill-sale-journals.ts.
   */
  static async voidDocument(id: string, reason?: string, actingUserId?: string) {
    return prisma.$transaction(
      async (tx) => {
        const document = await tx.salesDocument.findUnique({
          where: { id },
          include: { items: true, payments: true },
        });
        if (!document)
          throw new AppError(ErrorCode.NOT_FOUND, 404, "Document not found");

        if (document.status === SalesDocumentStatus.VOID) {
          throw new AppError(
            ErrorCode.BAD_REQUEST,
            409,
            "This document is already void",
          );
        }
        if (
          document.type === SalesDocumentType.CREDIT_NOTE &&
          document.status !== SalesDocumentStatus.DRAFT
        ) {
          throw new AppError(
            ErrorCode.OPERATION_NOT_ALLOWED,
            422,
            "An approved credit note cannot be voided",
          );
        }
        if (document.type === SalesDocumentType.INVOICE) {
          const creditNotes = await tx.salesDocument.count({
            where: {
              type: SalesDocumentType.CREDIT_NOTE,
              sourceDocumentId: id,
              status: { not: SalesDocumentStatus.VOID },
            },
          });
          if (creditNotes > 0) {
            throw new AppError(
              ErrorCode.OPERATION_NOT_ALLOWED,
              422,
              "This invoice has credit notes against it, so it cannot be voided. Raise a credit note for the rest of it instead",
            );
          }
        }

        // Claim the document first, so two simultaneous voids cannot both reverse it.
        const claimed = await tx.salesDocument.updateMany({
          where: { id, status: document.status },
          data: { status: SalesDocumentStatus.VOID, notes: reason || "VOIDED" },
        });
        if (claimed.count !== 1) {
          throw new AppError(
            ErrorCode.BAD_REQUEST,
            409,
            "This document was changed by someone else. Reload it and try again",
          );
        }

        const userId =
          actingUserId || getRequestContext().userId || document.createdById;

        // Only an invoice that actually booked stock and revenue (PAID / PARTIALLY_PAID / SENT)
        // has anything to undo; parked and held carts booked nothing.
        const wasBooked =
          document.type === SalesDocumentType.INVOICE &&
          (
            [
              SalesDocumentStatus.PAID,
              SalesDocumentStatus.PARTIALLY_PAID,
              SalesDocumentStatus.SENT,
            ] as SalesDocumentStatus[]
          ).includes(document.status);

        if (wasBooked) {
          // 1. What was booked to cost of goods sold, read before it is reversed.
          const cogsAccount = await tx.chartOfAccount.findUnique({
            where: { account_code: DEFAULT_ACCOUNTS.COST_OF_GOODS.code },
            select: { id: true },
          });
          let bookedCogs = 0;
          if (cogsAccount) {
            const cogsLines = await tx.journalLine.findMany({
              where: {
                account_id: cogsAccount.id,
                header: {
                  OR: [
                    { source_type: "SALES_DOCUMENT", source_id: id },
                    { source_type: "SALES_COGS", source_id: id },
                  ],
                },
              },
              select: { debit: true, credit: true },
            });
            bookedCogs = cogsLines.reduce(
              (sum, l) => sum + Number(l.debit) - Number(l.credit),
              0,
            );
          }

          // 2. The ledger: reverse the sale and every collection posted against it.
          try {
            await JournalEntryService.reverseEntriesBySource(tx, {
              sources: [
                { sourceType: "SALES_DOCUMENT", sourceId: id },
                { sourceType: "SALES_COGS", sourceId: id },
                ...document.payments.map((p) => ({
                  sourceType: "AR_PAYMENT",
                  sourceId: p.id,
                })),
              ],
              reason: `void of ${document.documentId}${reason ? `: ${reason}` : ""}`,
              userId,
            });
          } catch (err) {
            if (!AccountingService.isFiscalPeriodError(err)) throw err;
            logger.error(
              { documentId: document.id, err: (err as Error).message, ledgerGap: true },
              "LEDGER GAP: sale voided but its journal entries were not reversed (no open fiscal period). Open the period, then run npm run backfill:sale-journals:apply.",
            );
          }

          // 3. Stock goes back to the warehouses it was taken from (the sale's own
          // movements say which), or to the branch's first active warehouse for
          // older sales that have no movements.
          const restore = new Map<
            string,
            { productId: string; warehouseId: string; quantity: number }
          >();
          const outbound = await tx.stockMovement.findMany({
            where: { salesId: id, type: "OUTBOUND" },
            select: { productId: true, warehouseId: true, quantity: true },
          });
          for (const m of outbound) {
            const key = `${m.productId}|${m.warehouseId}`;
            const row = restore.get(key) ?? {
              productId: m.productId,
              warehouseId: m.warehouseId,
              quantity: 0,
            };
            row.quantity += m.quantity;
            restore.set(key, row);
          }
          if (restore.size === 0) {
            const fallback = await tx.warehouse.findFirst({
              where: { branchId: document.branchId, isActive: true },
              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
              select: { id: true },
            });
            if (fallback) {
              for (const item of document.items) {
                const key = `${item.productId}|${fallback.id}`;
                const row = restore.get(key) ?? {
                  productId: item.productId,
                  warehouseId: fallback.id,
                  quantity: 0,
                };
                row.quantity += Math.round(item.quantity);
                restore.set(key, row);
              }
            }
          }

          // The returned stock is valued at what was booked to cost of goods sold, shared
          // across the lines by their reference cost (by quantity when none has a cost), so
          // the stock records and the ledger agree. Without a booked figure the product's
          // current cost price is used.
          const rows = [...restore.values()].filter((r) => r.quantity > 0);
          const products = await tx.product.findMany({
            where: { id: { in: [...new Set(rows.map((r) => r.productId))] } },
            select: { id: true, cost_price: true },
          });
          const costOf = new Map(products.map((p) => [p.id, p.cost_price ?? 0]));
          const weight = (r: { productId: string; quantity: number }) =>
            r.quantity * (costOf.get(r.productId) || 0);
          const totalWeight = rows.reduce((s, r) => s + weight(r), 0);
          const totalQty = rows.reduce((s, r) => s + r.quantity, 0);
          for (const r of rows) {
            const lineCost =
              bookedCogs > 0
                ? bookedCogs *
                  (totalWeight > 0 ? weight(r) / totalWeight : r.quantity / totalQty)
                : weight(r);
            await InventoryService.receiveStock(tx, {
              productId: r.productId,
              warehouseId: r.warehouseId,
              quantity: r.quantity,
              unitCost: lineCost / r.quantity,
              userId,
              reference: `Void of ${document.documentId}`,
            });
          }

          // 4. Money collected goes back out of the treasury accounts.
          for (const p of document.payments) {
            if (p.method === "credit" || p.amount <= 0) continue;
            await BankTreasuryService.recordTransaction(tx, {
              paymentMethod: p.method,
              type: "expense",
              amount: p.amount,
              description: `Refund on voided ${document.documentId}`,
              referenceNo: document.documentId,
              category: "void_reversal",
            });
          }

          // 5. The till session that took the sale, while it is still open. Only the
          // payments taken with the sale itself were counted there.
          if (document.sessionId) {
            const session = await tx.cashierSession.findUnique({
              where: { id: document.sessionId },
              select: { id: true, status: true },
            });
            if (session?.status === "OPEN") {
              const atSale = document.payments.filter(
                (p) =>
                  Math.abs(p.createdAt.getTime() - document.createdAt.getTime()) <
                  60_000,
              );
              const taken = (method: string) =>
                atSale
                  .filter((p) => p.method === method)
                  .reduce((s, p) => s + p.amount, 0);
              const cash = taken("cash");
              const card = taken("card");
              const mpesa = taken("mpesa");
              const other =
                atSale.reduce((s, p) => s + p.amount, 0) - cash - card - mpesa;
              await tx.cashierSession.update({
                where: { id: session.id },
                data: {
                  totalSalesCount: { decrement: 1 },
                  totalSalesAmount: { decrement: Math.floor(document.total) },
                  totalCashReceived: { decrement: cash },
                  totalCardReceived: { decrement: card },
                  totalMpesaReceived: { decrement: mpesa },
                  totalOtherReceived: { decrement: other },
                },
              });
            } else if (session) {
              logger.warn(
                { documentId: document.id, sessionId: session.id },
                "Voided a sale from a closed cashier session; the session's totals were not changed",
              );
            }
          }

          // 6. What the customer still owed on the invoice comes off their balance.
          if (document.customerId) {
            const outstanding = Math.floor(document.balance || 0);
            if (outstanding > 0) {
              await tx.customer.update({
                where: { id: document.customerId },
                data: { currentBalance: { decrement: outstanding } },
              });
            }
          }
        }

        // A cancelled sale no longer counts towards any promotion's discount total.
        if (document.type === SalesDocumentType.INVOICE) {
          await PromotionService.reverseAllForDocument(tx, id);
        }

        return tx.salesDocument.findUniqueOrThrow({ where: { id } });
      },
      { timeout: 30000 },
    );
  }

  // =============================
  // List Documents
  // REQUIREMENT 6: Enhanced filtering
  // =============================
  static async listDocuments(query: {
    salespersonId?: string;
    branchId?: string;
    type?: string;
    status?: string;
    customerId?: string;
    sourceDocumentId?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
    limit?: string;
    offset?: string;
  }) {
    const where: any = {};

    if (query.salespersonId) where.createdById = query.salespersonId;
    if (query.branchId) where.branchId = query.branchId;
    if (query.type) where.type = query.type;
    if (query.type === "QUOTE") where.status = { not: SalesDocumentStatus.CONVERTED };
    if (query.status) where.status = query.status;
    if (query.customerId) where.customerId = query.customerId;
    if (query.sourceDocumentId) where.sourceDocumentId = query.sourceDocumentId;

    // Full-text search across documentId and customer name
    if (query.search && query.search.length >= 2) {
      where.OR = [
        { documentId: { contains: query.search, mode: "insensitive" } },
        { customer: { name: { contains: query.search, mode: "insensitive" } } },
      ];
    }

    // Date range filtering on issueDate
    if (query.startDate || query.endDate) {
      where.issueDate = {};
      if (query.startDate) {
        const startDate = new Date(query.startDate);
        startDate.setHours(0, 0, 0, 0);
        where.issueDate.gte = startDate;
      }
      if (query.endDate) {
        const endDate = new Date(query.endDate);
        endDate.setHours(23, 59, 59, 999);
        where.issueDate.lte = endDate;
      }
    }

    const limit = parseInt(query.limit || "50");
    const offset = parseInt(query.offset || "0");

    const [documents, total] = await Promise.all([
      prisma.salesDocument.findMany({
        where,
        include: {
          items: { include: { product: true } },
          customer: true,
          payments: true,
          createdBy: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: limit,
        skip: offset,
      }),
      prisma.salesDocument.count({ where }),
    ]);

    // Mark documents that are waiting for someone's approval, so the screens can say so.
    const awaiting = documents.length
      ? await prisma.workflowInstance.findMany({
          where: {
            entityId: { in: documents.map((d) => d.id) },
            entityType: { in: ["SALES_PAYMENT", "CREDIT_SALE", "CREDIT_NOTE"] },
            status: "PENDING",
          },
          select: { entityId: true, entityType: true, instanceNumber: true },
        })
      : [];
    const awaitingLabel: Record<string, string> = {
      SALES_PAYMENT: "Awaiting payment confirmation",
      CREDIT_SALE: "Awaiting credit approval",
      CREDIT_NOTE: "Awaiting refund approval",
    };
    const awaitingById = new Map(awaiting.map((a) => [a.entityId, a]));

    return {
      data: documents.map((d) => {
        const a = awaitingById.get(d.id);
        return {
          ...d,
          pendingApproval: a
            ? { label: awaitingLabel[a.entityType] ?? "Awaiting approval", instanceNumber: a.instanceNumber }
            : null,
        };
      }),
      total,
      limit,
      offset,
    };
  }

  // =============================
  // Get Document By ID
  // =============================
  static async getDocumentById(id: string) {
    return prisma.salesDocument.findUnique({
      where: { id },
      include: {
        items: { include: { product: true } },
        customer: true,
        payments: true,
        branch: true,
        createdBy: true,
        approvedBy: true,
      },
    });
  }

  // =============================
  // Get POS Sales
  // =============================
  static async getPOSSales(query: {
    branchId?: string;
    startDate?: string;
    endDate?: string;
    paymentMethod?: string;
    status?: string;
    limit?: number;
    offset?: number;
  }) {
    const where: any = {
      type: SalesDocumentType.INVOICE,
    };

    // Default: show every real invoice status (unpaid/on-account, partially
    // paid, paid, parked, held) except VOID, which represents a cancelled
    // sale and shouldn't count. A specific status can still be requested
    // explicitly (e.g. ?status=PAID) to narrow the view.
    if (query.status) {
      where.status = query.status as SalesDocumentStatus;
    } else {
      where.status = { not: SalesDocumentStatus.VOID };
    }

    if (query.branchId) where.branchId = query.branchId;

    // Date range filter
    if (query.startDate || query.endDate) {
      where.createdAt = {};
      if (query.startDate) {
        const start = new Date(query.startDate);
        start.setHours(0, 0, 0, 0);
        where.createdAt.gte = start;
      }
      if (query.endDate) {
        const end = new Date(query.endDate);
        end.setHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }

    // Payment method filter — filter on linked payments
    if (query.paymentMethod) {
      where.payments = {
        some: { method: query.paymentMethod as PaymentMethod },
      };
    }

    try {
      const documents = await prisma.salesDocument.findMany({
        where,
        include: { items: true, payments: true, branch: true, createdBy: true },
        orderBy: { createdAt: "desc" },
        take: query.limit || 50,
        skip: query.offset || 0,
      });

      return documents.map((doc) => ({
        id: doc.id,
        invoice_no: doc.documentId,
        status: doc.status,
        payment_method: doc.payments?.[0]?.method || "cash",
        subtotal: Math.floor(doc.subtotal),
        discount: Math.floor(doc.discount),
        tax: Math.floor(doc.tax),
        grand_total: Math.floor(doc.total),
        amount_paid: Math.floor(
          doc.payments?.reduce((sum, p) => sum + p.amount, 0) || 0,
        ),
        change: 0,
        created_date: doc.createdAt,
        createdAt: doc.createdAt,
        branch: { name: doc.branch?.name },
        user: { name: doc.createdBy?.name },
        items: doc.items,
      }));
    } catch (error) {
      console.error("Error in getPOSSales:", error);
      throw error;
    }
  }

  // =============================
  // Get POS Sale By ID
  // =============================
  static async getPOSSaleById(id: string) {
    const doc = await prisma.salesDocument.findUnique({
      where: { id },
      include: {
        items: { include: { product: true } },
        payments: true,
        branch: true,
        createdBy: true,
      },
    });

    if (!doc) return null;

    return {
      id: doc.id,
      invoice_no: doc.documentId,
      status: doc.status,
      payment_method: doc.payments?.[0]?.method || "cash",
      subtotal: Math.floor(doc.subtotal),
      discount: Math.floor(doc.discount),
      tax: Math.floor(doc.tax),
      grand_total: Math.floor(doc.total),
      amount_paid: Math.floor(
        doc.payments?.reduce((sum, p) => sum + p.amount, 0) || 0,
      ),
      change: 0,
      created_date: doc.createdAt,
      createdAt: doc.createdAt,
      branch: doc.branch
        ? {
            id: doc.branch.id,
            name: doc.branch.name,
            code: doc.branch.code,
            address: doc.branch.address,
            phone: doc.branch.phone,
          }
        : null,
      user: doc.createdBy
        ? {
            id: doc.createdBy.id,
            name: doc.createdBy.name,
            email: doc.createdBy.email,
          }
        : null,
      sales_items: doc.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        product: item.product,
        quantity: item.quantity,
        unit_price: item.unitPrice,
        tax_rate: item.taxRate,
        discount: Math.floor(item.discount),
        amount: Math.floor(item.total),
      })),
    };
  }

  // =============================
  // Update Sales Document
  // =============================
  static async updateDocument(
    id: string,
    updates: {
      status?: SalesDocumentStatus;
      notes?: string;
      discount?: number;
    },
  ) {
    const doc = await prisma.salesDocument.findUnique({
      where: { id },
    });

    if (!doc) {
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Document not found");
    }

    return prisma.salesDocument.update({
      where: { id },
      data: updates,
      include: { items: true, branch: true, createdBy: true },
    });
  }

  // =============================
  // Update Draft / Quote line items (full replace + recalculation)
  // Only DRAFT and QUOTE documents can have their items edited — once a
  // document becomes an INVOICE (via conversion) or CREDIT_NOTE, its items
  // are locked. A CONVERTED quote (kept for audit) is also locked.
  // =============================
  static async updateDocumentItems(
    id: string,
    branchId: string,
    userId: string,
    input: {
      customerId?: string | null;
      notes?: string;
      /** Whole-document discount, separate from item discounts. */
      discount?: number;
      allowStockOverride?: boolean;
      items: {
        productId: string;
        description?: string;
        quantity: number;
        unitPrice: number;
        taxRate?: number;
        discount?: number;
      }[];
    },
  ) {
    const existing = await prisma.salesDocument.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!existing)
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Document not found");

    if (
      existing.type !== SalesDocumentType.DRAFT &&
      existing.type !== SalesDocumentType.QUOTE
    ) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "Only Draft or Quote documents can be edited. Invoices and credit notes are locked once created.",
      );
    }
    if (existing.status === SalesDocumentStatus.CONVERTED) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "This quote has already been converted to an invoice and can no longer be edited.",
      );
    }
    if (existing.status === SalesDocumentStatus.VOID) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "This document has been voided and can no longer be edited.",
      );
    }
    // While accounts or a manager are deciding, the figures they are approving must not change.
    const awaiting = await prisma.workflowInstance.findFirst({
      where: {
        entityId: id,
        entityType: { in: ["SALES_PAYMENT", "CREDIT_SALE"] },
        status: "PENDING",
      },
      select: { instanceNumber: true },
    });
    if (awaiting) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        `This document is waiting for approval (${awaiting.instanceNumber}) and cannot be edited until it is decided.`,
      );
    }

    if (!input.items || input.items.length === 0) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "At least one item is required",
      );
    }

    // Re-run the same stock validation createDocument applies for this type.
    await StockValidationService.validateOrThrow(
      branchId,
      input.items,
      userId,
      existing.type === SalesDocumentType.QUOTE
        ? input.allowStockOverride || false
        : false,
    );

    const preparedItems = input.items.map((item) => {
      const totals = calculateItemTotals(item);
      return {
        productId: item.productId,
        description: item.description || "Sale item",
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        taxRate: item.taxRate || 0,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        discount: totals.discount,
        total: totals.total,
      };
    });

    const inheritedOrderDiscount = Math.max(
      0,
      Number(existing.discount) -
        existing.items.reduce((sum, item) => sum + Number(item.discount), 0),
    );
    const totals = applyOrderDiscount(
      calculateDocumentTotals(preparedItems),
      input.discount ?? inheritedOrderDiscount,
    );

    return prisma.$transaction(async (tx) => {
      // Full replace: delete old line items, insert the new set. Simpler and
      // safer than diffing since drafts/quotes don't affect stock or GL yet.
      await tx.salesDocumentItem.deleteMany({ where: { salesDocumentId: id } });

      return tx.salesDocument.update({
        where: { id },
        data: {
          customerId: input.customerId ?? existing.customerId,
          notes: input.notes !== undefined ? input.notes : existing.notes,
          subtotal: totals.subtotal,
          tax: totals.tax,
          discount: totals.discount,
          total: totals.total,
          balance: totals.total,
          items: { create: preparedItems },
        },
        include: { items: { include: { product: true } }, customer: true },
      });
    });
  }

  // =============================
  // Get Daily Summary
  // =============================
  static async getDailySummary(query: { branchId?: string; date?: string }) {
    const targetDate = query.date ? new Date(query.date) : new Date();
    const startOfDay = new Date(targetDate);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(targetDate);
    endOfDay.setHours(23, 59, 59, 999);

    // Same definition of "a sale" as the admin global-financials endpoint:
    // paid, partially paid and closed invoices, dated by issueDate. Using
    // different statuses/date fields made the same invoice appear in one
    // dashboard block and not the other.
    const where: any = {
      type: SalesDocumentType.INVOICE,
      status: { in: ["PAID", "PARTIALLY_PAID", "CLOSED"] },
      issueDate: { gte: startOfDay, lte: endOfDay },
    };

    if (query.branchId) {
      where.branchId = query.branchId;
    }

    const sales = await prisma.salesDocument.findMany({
      where,
      select: {
        id: true,
        total: true,
        tax: true,
        discount: true,
      },
    });

    const totalSales = sales.length;
    const paymentMethods = {
      cash: 0,
      card: 0,
      mpesa: 0,
      cheque: 0,
      bank_transfer: 0,
    };

    if (totalSales === 0) {
      return {
        date: targetDate.toISOString().slice(0, 10),
        branchId: query.branchId || "all",
        totalSales: 0,
        totalRevenue: 0,
        totalTax: 0,
        totalDiscount: 0,
        paymentMethods,
        topProducts: [],
      };
    }

    const round2 = (n: number) => Math.round(n * 100) / 100;
    const totalRevenue = round2(sales.reduce((sum, s) => sum + s.total, 0));
    const totalTax = round2(sales.reduce((sum, s) => sum + s.tax, 0));
    const totalDiscount = round2(
      sales.reduce((sum, s) => sum + s.discount, 0),
    );

    const saleIds = sales.map((s) => s.id);
    const [items, payments] = await Promise.all([
      prisma.salesDocumentItem.findMany({
        where: { salesDocumentId: { in: saleIds } },
        select: {
          productId: true,
          quantity: true,
          total: true,
          product: { select: { name: true } },
        },
      }),
      prisma.payment.findMany({
        where: { salesDocumentId: { in: saleIds } },
        select: { method: true, amount: true },
      }),
    ]);

    for (const payment of payments) {
      const method = payment.method as keyof typeof paymentMethods;
      if (method in paymentMethods) {
        paymentMethods[method] += Math.floor(payment.amount);
      }
    }

    const productSales = new Map<
      string,
      { name: string; quantity: number; revenue: number }
    >();
    for (const item of items) {
      const existing = productSales.get(item.productId);
      if (existing) {
        existing.quantity += item.quantity;
        existing.revenue += Math.floor(item.total);
      } else {
        productSales.set(item.productId, {
          name: item.product?.name || "Unknown",
          quantity: item.quantity,
          revenue: Math.floor(item.total),
        });
      }
    }

    const topProducts = Array.from(productSales.entries())
      .map(([productId, data]) => ({
        productId,
        productName: data.name,
        quantitySold: data.quantity,
        revenue: data.revenue,
      }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10);

    return {
      date: targetDate.toISOString().slice(0, 10),
      branchId: query.branchId || "all",
      totalSales,
      totalRevenue,
      totalTax,
      totalDiscount,
      paymentMethods,
      topProducts,
    };
  }

  // =============================
  // Generate Receipt
  // =============================
  /**
   * @deprecated Use DocumentService.generateReceipt (lib/document.service.ts).
   * Kept only for backward-compat; delegates to the canonical implementation.
   */
  static async generateReceipt(saleId: string) {
    const { DocumentService } = await import("@shared/document.service");
    return DocumentService.generateReceipt(saleId);
  }

  // =============================
  // Approve Discount
  // =============================
  static async approveDiscount(
    saleId: string,
    managerId: string,
    managerPassword: string,
  ) {
    const manager = await prisma.user.findUnique({
      where: { id: managerId },
    });

    if (!manager) {
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Manager not found");
    }

    if (!["admin", "manager"].includes(manager.role)) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        403,
        "Only managers and admins can approve discounts",
      );
    }

    const { verifyPassword } = await import("@core/utils/password");
    const isValid = await verifyPassword(managerPassword, manager.passwordHash);

    if (!isValid) {
      throw new AppError(
        ErrorCode.UNAUTHORIZED,
        401,
        "Invalid manager password",
      );
    }

    const updated = await prisma.salesDocument.update({
      where: { id: saleId },
      data: { notes: `Discount approved by ${manager.name} (${managerId})` },
    });

    logger.info({ saleId, managerId }, "Discount approved");

    return updated;
  }

  // =============================
  // Record Payment
  // =============================
  /**
   * Take a payment against an invoice. This is the one place that owns what
   * happens when an invoice is paid, whichever screen or endpoint it comes from:
   *  - the payment is recorded and the invoice balance comes down, in one atomic
   *    step: a payment larger than what is still owed, or against a document that
   *    is not an open invoice, is refused;
   *  - the customer's balance comes down;
   *  - the money goes into the treasury account for its payment method;
   *  - the ledger is posted: Dr cash / M-Pesa / bank, Cr accounts receivable.
   * A customer paying is never refused for want of an open fiscal period: the payment
   * is taken and, if the ledger cannot be posted, the gap is logged and the entry is
   * posted later (npm run backfill:payment-journals).
   * Sending the same `idempotencyKey` again returns the payment already recorded.
   */
  static async recordPayment(input: {
    documentId: string;
    amount: number;
    paymentMethod: string;
    reference?: string;
    userId: string;
    idempotencyKey?: string;
  }, transaction?: Prisma.TransactionClient) {
    const { documentId, amount, paymentMethod, reference, userId, idempotencyKey } = input;

    const paid = Math.floor(amount);
    if (!Number.isFinite(amount) || paid <= 0) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "Payment amount must be at least KSh 1",
      );
    }
    if (
      paymentMethod === "credit" ||
      !(Object.values(PaymentMethod) as string[]).includes(paymentMethod)
    ) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "Choose how the customer paid: cash, card, M-Pesa, cheque or bank transfer",
      );
    }

    const client = transaction || prisma;

    if (idempotencyKey) {
      const existing = await client.payment.findUnique({ where: { idempotencyKey } });
      if (existing) {
        if (existing.salesDocumentId !== documentId) {
          throw new AppError(
            ErrorCode.ALREADY_EXISTS,
            409,
            "Idempotency key was already used by another request",
          );
        }
        return existing;
      }
    }

    const entryDate = new Date();

    const openStatuses: SalesDocumentStatus[] = [
      SalesDocumentStatus.SENT,
      SalesDocumentStatus.PARTIALLY_PAID,
    ];

    const applyPayment = async (tx: Prisma.TransactionClient) => {
      const document = await tx.salesDocument.findUnique({
        where: { id: documentId },
      });
      if (!document)
        throw new AppError(ErrorCode.NOT_FOUND, 404, "Document not found");
      if (
        document.type !== SalesDocumentType.INVOICE ||
        !openStatuses.includes(document.status)
      ) {
        throw new AppError(
          ErrorCode.OPERATION_NOT_ALLOWED,
          422,
          `This ${document.type.toLowerCase().replace("_", " ")} is ${document.status.toLowerCase().replace("_", " ")} and cannot take a payment`,
        );
      }
      if (paid > document.balance) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          400,
          "Payment amount exceeds balance",
        );
      }

      // Take the amount off the balance in one statement, so two payments arriving
      // together cannot both be applied to the same balance.
      const applied = await tx.salesDocument.updateMany({
        where: {
          id: documentId,
          type: SalesDocumentType.INVOICE,
          status: { in: openStatuses },
          balance: { gte: paid },
        },
        data: {
          balance: { decrement: paid },
          paidAmount: { increment: paid },
        },
      });
      if (applied.count !== 1) {
        throw new AppError(
          ErrorCode.BAD_REQUEST,
          409,
          "This invoice was changed by someone else a moment ago. Reload it and try again",
        );
      }

      const payment = await tx.payment.create({
        data: {
          salesDocumentId: documentId,
          customerId: document.customerId || null,
          amount: paid,
          method: paymentMethod as PaymentMethod,
          reference: reference || null,
          idempotencyKey: idempotencyKey || null,
          paymentDate: entryDate,
          createdById: userId,
        },
      });

      // Fully paid once less than a shilling is left.
      const after = await tx.salesDocument.findUniqueOrThrow({
        where: { id: documentId },
        select: { balance: true },
      });
      const isPaid = Math.floor(after.balance) <= 0;
      await tx.salesDocument.update({
        where: { id: documentId },
        data: isPaid
          ? {
              balance: 0,
              paymentStatus: PaymentStatus.PAID,
              status: SalesDocumentStatus.PAID,
            }
          : { paymentStatus: PaymentStatus.PARTIALLY_PAID },
      });

      // Update customer balance if document linked to a customer
      if (document.customerId) {
        await tx.customer.update({
          where: { id: document.customerId },
          data: { currentBalance: { decrement: paid } },
        });
      }

      // Record the cash movement in the treasury model so it's reconcilable
      // against imported bank statements.
      await BankTreasuryService.recordTransaction(tx, {
        paymentMethod,
        type: "income",
        amount: paid,
        description: `Invoice Payment - ${document.documentId}`,
        referenceNo: reference || payment.id,
        category: "invoice_payment",
      });

      // Dr cash / M-Pesa / bank, Cr accounts receivable.
      await AccountingService.recordInvoicePayment(tx, {
        paymentId: payment.id,
        invoiceNo: document.documentId,
        branchId: document.branchId,
        userId,
        amount: paid,
        paymentMethod,
        entryDate,
      });

      return payment;
    };

    if (transaction) return applyPayment(transaction);
    try {
      return await prisma.$transaction(applyPayment, {
        maxWait: 10000,
        timeout: 60000,
      });
    } catch (error: any) {
      // Two requests with the same key at once: the unique index lets one win.
      if (idempotencyKey && error?.code === "P2002") {
        const existing = await prisma.payment.findUnique({
          where: { idempotencyKey },
        });
        if (existing && existing.salesDocumentId === documentId) return existing;
      }
      throw error;
    }
  }

  // =============================
  // Park Sale (Temporary Hold Without Payment)
  // =============================
  static async parkSale(input: {
    branchId: string;
    userId: string;
    items: {
      productId: string;
      description?: string;
      quantity: number;
      unitPrice: number;
      taxRate?: number;
      discount?: number;
    }[];
    discount?: number;
    paymentMethod?: string;
    customerId?: string;
    notes?: string;
  }) {
    const {
      branchId,
      userId,
      items,
      discount = 0,
      paymentMethod,
      customerId,
      notes,
    } = input;

    // Validate that all products exist
    for (const item of items) {
      const product = await prisma.product.findUnique({
        where: { id: item.productId },
        select: { id: true },
      });
      if (!product) {
        throw new AppError(
          ErrorCode.NOT_FOUND,
          404,
          `Product with ID ${item.productId} not found`,
        );
      }
    }

    const documentId = await SequenceService.getNextNumber(
      SalesDocumentType.INVOICE,
      branchId,
    );

    const preparedItems = items.map((item) => {
      const totals = calculateItemTotals(item);
      return {
        productId: item.productId,
        description: item.description || "POS item",
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        taxRate: item.taxRate || 0,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        discount: totals.discount,
        total: totals.total,
      };
    });

    // Fold in the whole-order discount (section 7B), separate from any
    // per-item discounts already summed into `totals`. Previously this
    // added `discount` to the total instead of subtracting it — fixed.
    const totals = applyOrderDiscount(
      calculateDocumentTotals(preparedItems),
      discount,
    );

    return prisma.salesDocument.create({
      data: {
        documentId,
        type: SalesDocumentType.INVOICE,
        status: SalesDocumentStatus.PARKED,
        paymentStatus: PaymentStatus.UNPAID,
        branchId,
        customerId: customerId || undefined,
        issueDate: new Date(),
        subtotal: totals.subtotal,
        tax: totals.tax,
        discount: totals.discount,
        total: totals.total,
        balance: totals.total,
        paidAmount: 0,
        notes: notes || null,
        createdById: userId,
        items: { create: preparedItems },
      },
      include: { items: true },
    });
  }

  // =============================
  // Hold Sale (Temporary Hold Without Payment)
  // =============================
  static async holdSale(input: {
    branchId: string;
    userId: string;
    items: {
      productId: string;
      description?: string;
      quantity: number;
      unitPrice: number;
      taxRate?: number;
      discount?: number;
    }[];
    discount?: number;
    paymentMethod?: string;
    customerId?: string;
    notes?: string;
  }) {
    const {
      branchId,
      userId,
      items,
      discount = 0,
      paymentMethod,
      customerId,
      notes,
    } = input;

    // Validate that all products exist
    for (const item of items) {
      const product = await prisma.product.findUnique({
        where: { id: item.productId },
        select: { id: true },
      });
      if (!product) {
        throw new AppError(
          ErrorCode.NOT_FOUND,
          404,
          `Product with ID ${item.productId} not found`,
        );
      }
    }

    const documentId = await SequenceService.getNextNumber(
      SalesDocumentType.INVOICE,
      branchId,
    );

    const preparedItems = items.map((item) => {
      const totals = calculateItemTotals(item);
      return {
        productId: item.productId,
        description: item.description || "POS item",
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        taxRate: item.taxRate || 0,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        discount: totals.discount,
        total: totals.total,
      };
    });

    // Fold in the whole-order discount (section 7B), separate from any
    // per-item discounts already summed into `totals`. Previously this
    // added `discount` to the total instead of subtracting it — fixed.
    const totals = applyOrderDiscount(
      calculateDocumentTotals(preparedItems),
      discount,
    );

    return prisma.salesDocument.create({
      data: {
        documentId,
        type: SalesDocumentType.INVOICE,
        status: SalesDocumentStatus.HELD,
        paymentStatus: PaymentStatus.UNPAID,
        branchId,
        customerId: customerId || undefined,
        issueDate: new Date(),
        subtotal: totals.subtotal,
        tax: totals.tax,
        discount: totals.discount,
        total: totals.total,
        balance: totals.total,
        paidAmount: 0,
        notes: notes || null,
        createdById: userId,
        items: { create: preparedItems },
      },
      include: { items: true },
    });
  }

  // =============================
  // Approve/Close Credit Note — restores stock
  // =============================
  static async approveCreditNote(
    id: string,
    userId: string,
    settlement?: "ACCOUNT" | "CASH" | "GOODS",
  ) {
    const document = await prisma.salesDocument.findUnique({
      where: { id },
      include: { items: true },
    });

    if (!document)
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Credit note not found");
    if (document.type !== SalesDocumentType.CREDIT_NOTE)
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "Document is not a credit note",
      );
    if (document.status !== SalesDocumentStatus.DRAFT)
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        `Credit note is already ${document.status.toLowerCase()}`,
      );

    return prisma.$transaction(
      async (tx) => {
        // Claim the credit note first. The status check above ran outside this
        // transaction, so two approvals arriving together would both have passed it
        // and both restored stock and posted the refund. Only one gets past this line;
        // the other fails and rolls back.
        const claimed = await tx.salesDocument.updateMany({
          where: {
            id,
            type: SalesDocumentType.CREDIT_NOTE,
            status: SalesDocumentStatus.DRAFT,
          },
          data: { status: SalesDocumentStatus.CLOSED, approvedById: userId },
        });
        if (claimed.count !== 1) {
          throw new AppError(
            ErrorCode.BAD_REQUEST,
            409,
            "This credit note has already been approved or changed by someone else",
          );
        }

        // Cost of the stock that comes back, at the same value it is restored to inventory with.
        let cogsReversal = 0;

        // Returned goods go back to the warehouse they came from. The original sale's own
        // stock movements say which warehouse supplied each product (a sale can draw from
        // several). Earlier approved credit notes on the same invoice already put some back,
        // so that is taken off what each warehouse can still take.
        const soldFrom = new Map<string, Array<{ warehouseId: string; remaining: number }>>();
        if (document.sourceDocumentId) {
          const outbound = await tx.stockMovement.findMany({
            where: { salesId: document.sourceDocumentId, type: "OUTBOUND" },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { productId: true, warehouseId: true, quantity: true },
          });
          for (const m of outbound) {
            const list = soldFrom.get(m.productId) ?? [];
            const same = list.find((w) => w.warehouseId === m.warehouseId);
            if (same) same.remaining += m.quantity;
            else list.push({ warehouseId: m.warehouseId, remaining: m.quantity });
            soldFrom.set(m.productId, list);
          }

          const earlierNotes = await tx.salesDocument.findMany({
            where: {
              type: SalesDocumentType.CREDIT_NOTE,
              sourceDocumentId: document.sourceDocumentId,
              status: SalesDocumentStatus.CLOSED,
              id: { not: id },
            },
            select: { documentId: true },
          });
          if (earlierNotes.length > 0) {
            const alreadyBack = await tx.stockMovement.findMany({
              where: {
                type: "INBOUND",
                reference: {
                  in: earlierNotes.map((c) => `Credit Note ${c.documentId} approved`),
                },
              },
              select: { productId: true, warehouseId: true, quantity: true },
            });
            for (const m of alreadyBack) {
              const w = soldFrom
                .get(m.productId)
                ?.find((x) => x.warehouseId === m.warehouseId);
              if (w) w.remaining -= m.quantity;
            }
          }
        }

        // Used only for older sales that have no stock movements to follow.
        const branchWarehouseId = async () => {
          const w = await tx.warehouse.findFirst({
            where: { branchId: document.branchId, isActive: true },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { id: true },
          });
          if (!w) {
            throw new AppError(
              ErrorCode.NOT_FOUND,
              404,
              "No active warehouse found for this branch to return the goods to",
            );
          }
          return w.id;
        };

        // Credit note items have negative quantities (stored as -qty), so we negate them to get the return qty
        for (const item of document.items) {
          const returnQty = Math.abs(item.quantity); // credit note quantities are stored negative

          // Fill from the warehouses the product was sold from, in the order they supplied it.
          const sources = soldFrom.get(item.productId) ?? [];
          const parts: Array<{ warehouseId: string; quantity: number }> = [];
          let left = returnQty;
          for (const w of sources) {
            if (left <= 0) break;
            const take = Math.min(left, Math.max(0, w.remaining));
            if (take > 0) {
              parts.push({ warehouseId: w.warehouseId, quantity: take });
              w.remaining -= take;
              left -= take;
            }
          }
          if (left > 0) {
            // More than the sale's movements account for, or a sale with none: the first
            // warehouse it came from, otherwise the branch's first active warehouse.
            parts.push({
              warehouseId: sources[0]?.warehouseId ?? (await branchWarehouseId()),
              quantity: left,
            });
          }

          // Restored at the product's current reference cost_price rather than the exact
          // original COGS, which isn't tracked per sale line today.
          const product = await tx.product.findUnique({
            where: { id: item.productId },
            select: { cost_price: true },
          });
          for (const part of parts) {
            await InventoryService.receiveStock(tx, {
              productId: item.productId,
              warehouseId: part.warehouseId,
              quantity: part.quantity,
              unitCost: product?.cost_price ?? 0,
              userId,
              reference: `Credit Note ${document.documentId} approved`,
            });
          }
          cogsReversal += Math.round(returnQty * (product?.cost_price ?? 0));
        }

        // Returned goods give back their share of any promotion discount on the original invoice.
        if (document.sourceDocumentId) {
          await PromotionService.reverseForReturn(
            tx,
            document.sourceDocumentId,
            document.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          );
        }

        const sourceInvoice = document.sourceDocumentId
          ? await tx.salesDocument.findUnique({
              where: { id: document.sourceDocumentId },
              select: { id: true, customerId: true, balance: true, status: true },
            })
          : null;
        const chosen = settlement ?? (sourceInvoice?.customerId ? "ACCOUNT" : "CASH");
        // A cash refund is paid out. Anything else stays with the customer as credit: on their
        // account if they have one, otherwise held until the goods are picked.
        const mode: "CASH" | "ACCOUNT" | "HELD" =
          chosen === "CASH" ? "CASH" : sourceInvoice?.customerId ? "ACCOUNT" : "HELD";

        // Credit to the customer's account: what they owe goes down (and below zero it
        // becomes credit they can spend), and the invoice's own balance falls with it.
        if (mode === "ACCOUNT" && sourceInvoice) {
          const credit = Math.floor(Math.abs(document.total));
          if (sourceInvoice.customerId && credit > 0) {
            await tx.customer.update({
              where: { id: sourceInvoice.customerId },
              data: { currentBalance: { decrement: credit } },
            });
            const reduceBy = Math.min(Math.max(0, sourceInvoice.balance), credit);
            if (reduceBy > 0) {
              const newBalance = sourceInvoice.balance - reduceBy;
              await tx.salesDocument.update({
                where: { id: sourceInvoice.id },
                data: {
                  balance: newBalance,
                  ...(newBalance <= 0 &&
                  (sourceInvoice.status === SalesDocumentStatus.SENT ||
                    sourceInvoice.status === SalesDocumentStatus.PARTIALLY_PAID)
                    ? { status: SalesDocumentStatus.PAID, paymentStatus: PaymentStatus.PAID }
                    : {}),
                },
              });
            }
          }
        }

        // The ledger: the sale is reversed (revenue, VAT, and the cost of the returned stock), and
        // the other side is the cash paid out, the customer's account, or credit held for them.
        await AccountingService.recordCreditNoteTransaction(tx, {
          creditNoteId: document.id,
          creditNoteNo: document.documentId,
          date: new Date(),
          tax: document.tax,
          total: document.total,
          settlement: mode,
          userId,
          branchId: document.branchId,
          cogsReversal,
        });

        // A cash refund leaves the drawer. It is taken off the branch's open cashier session so the
        // count at close still balances (only when exactly one session is open, so it is clear whose).
        if (mode === "CASH") {
          const refund = Math.round(Math.abs(document.total));
          const openSessions = await tx.cashierSession.findMany({
            where: { branchId: document.branchId, status: "OPEN" },
            select: { id: true },
          });
          if (openSessions.length === 1 && refund > 0) {
            await tx.cashierSession.update({
              where: { id: openSessions[0].id },
              data: {
                totalCashReceived: { decrement: refund },
              },
            });
          } else if (refund > 0) {
            logger.warn(
              { creditNoteId: document.id, openSessions: openSessions.length },
              "Cash refund approved but no single open cashier session to charge it to; adjust the drawer at close",
            );
          }
        }

        return tx.salesDocument.findUniqueOrThrow({ where: { id } });
      },
      { timeout: 30000 },
    );
  }
}
