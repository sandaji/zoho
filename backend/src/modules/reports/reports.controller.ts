import { Request, Response, NextFunction } from "express";
import { prisma } from "@core/database/prisma";
import { Prisma, SalesDocumentStatus, SalesDocumentType } from "../../generated";
import { AppError, ErrorCode } from "@core/errors/errors";
import { logger } from "@core/utils/logger";
import { inventoryRepository } from "../../repositories/inventory.repository";
import { sum, subtract, multiply, roundCurrency } from "../../utils/money";

type GroupBy = "day" | "week" | "month";

/**
 * Report days follow the business time zone, not UTC. Kenya is UTC+3 with no
 * daylight saving, so "1 Nov" starts at 21:00 UTC on 31 Oct. Override with
 * REPORT_UTC_OFFSET_HOURS if the business ever runs in another zone.
 *
 * Two kinds of Date are used below:
 *  - "labels": UTC midnight standing for a calendar day (2026-11-01T00:00Z),
 *    used for the requested range and for trend buckets;
 *  - "instants": real timestamps, compared against database columns.
 */
const REPORT_UTC_OFFSET_HOURS = Number(process.env.REPORT_UTC_OFFSET_HOURS ?? 3);
const REPORT_OFFSET_MS =
  (Number.isFinite(REPORT_UTC_OFFSET_HOURS) ? REPORT_UTC_OFFSET_HOURS : 3) * 3_600_000;
const DAY_MS = 86_400_000;

/** Shift an instant so its UTC date parts read as the business-local date. */
function toReportLocal(date: Date): Date {
  return new Date(date.getTime() + REPORT_OFFSET_MS);
}

/** Invoices in these states count as sales; PARKED, HELD, DRAFT and VOID do not. */
const REVENUE_INVOICE_STATUSES: SalesDocumentStatus[] = [
  SalesDocumentStatus.SENT,
  SalesDocumentStatus.PARTIALLY_PAID,
  SalesDocumentStatus.PAID,
  SalesDocumentStatus.CLOSED,
];

interface InventoryValueMetric {
  totalValue: number;
  totalBatches: number;
  totalQuantity: number;
}

interface MonthlyRevenueMetric {
  /** Values cover the requested date range; kept for existing API consumers. */
  revenue: number;
  cogs: number;
  grossProfit: number;
  grossProfitMargin: number;
  orderCount: number;
}

interface TrendPoint {
  period: string;
  revenue: number;
  cogs: number;
  grossProfit: number;
  orderCount: number;
}

interface TopOrder {
  id: string;
  /** SALES_ORDER = dispatched sales order; INVOICE = POS sale or direct invoice. */
  source: "SALES_ORDER" | "INVOICE";
  soNumber: string;
  customerId: string | null;
  customerName: string;
  totalAmount: number;
  cogs: number;
  revenue: number;
  profitAmount: number;
  profitMargin: number;
  dispatchedAt: Date;
  /** True when the cost is the product's standard cost, not a recorded cost. */
  cogsEstimated: boolean;
}

interface ReportChannel {
  channel: "SALES_ORDERS" | "INVOICES";
  label: string;
  revenue: number;
  cogs: number;
  grossProfit: number;
  orderCount: number;
  cogsBasis: "actual" | "estimated" | "mixed";
  estimatedCount?: number;
  returnsRevenue?: number;
  returnsCount?: number;
}

interface InvoiceSale {
  id: string;
  documentId: string;
  customerId: string | null;
  issueDate: Date;
  /** Net of VAT. Negative for approved credit notes (returns). */
  revenue: number;
  cogs: number;
  cogsEstimated: boolean;
  isReturn: boolean;
}

function queryString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** Parse YYYY-MM-DD into a day label (UTC midnight). */
function parseDateOnly(value: string | undefined, fallbackLabel: Date): Date {
  if (!value) return fallbackLabel;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new AppError(
      ErrorCode.VALIDATION_ERROR,
      400,
      "Dates must use YYYY-MM-DD format"
    );
  }

  const parsed = new Date(value + "T00:00:00.000Z");
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, 400, "Invalid report date");
  }
  return parsed;
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function bucketStart(date: Date, groupBy: GroupBy): Date {
  const bucket = new Date(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate()
  ));

  if (groupBy === "week") {
    const daysSinceMonday = (bucket.getUTCDay() + 6) % 7;
    bucket.setUTCDate(bucket.getUTCDate() - daysSinceMonday);
  } else if (groupBy === "month") {
    bucket.setUTCDate(1);
  }

  return bucket;
}

function nextBucket(date: Date, groupBy: GroupBy): Date {
  const next = new Date(date);
  if (groupBy === "day") next.setUTCDate(next.getUTCDate() + 1);
  else if (groupBy === "week") next.setUTCDate(next.getUTCDate() + 7);
  else next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
}

function inferGroupBy(startDate: Date, endDate: Date): GroupBy {
  const dayCount = Math.floor((endDate.getTime() - startDate.getTime()) / DAY_MS) + 1;
  if (dayCount <= 45) return "day";
  if (dayCount <= 180) return "week";
  return "month";
}

function chunked<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

/**
 * Invoice and POS sales (SalesDocument) in the range, with their cost.
 *
 * Cost per sale comes from the ledger when one was posted (account 5001, source
 * type SALES_DOCUMENT; only POS checkout posts it). Sales without a ledger cost,
 * such as direct or converted invoices and approved credit notes, fall back to
 * quantity x the product's standard cost_price and are flagged as estimated.
 *
 * Credit notes that have been approved (status CLOSED) count as negative sales.
 */
async function loadInvoiceSales(params: {
  startInstant: Date;
  endExclusive: Date;
  branchIds?: string[];
}): Promise<InvoiceSale[]> {
  const { startInstant, endExclusive, branchIds } = params;

  const where: Prisma.SalesDocumentWhereInput = {
    issueDate: { gte: startInstant, lt: endExclusive },
    ...(branchIds?.length
      ? { branchId: branchIds.length === 1 ? branchIds[0] : { in: branchIds } }
      : {}),
    OR: [
      { type: SalesDocumentType.INVOICE, status: { in: REVENUE_INVOICE_STATUSES } },
      { type: SalesDocumentType.CREDIT_NOTE, status: SalesDocumentStatus.CLOSED },
    ],
  };

  const documents = await prisma.salesDocument.findMany({
    where,
    select: {
      id: true,
      documentId: true,
      type: true,
      customerId: true,
      issueDate: true,
      total: true,
      tax: true,
    },
    orderBy: { issueDate: "asc" },
  });
  if (documents.length === 0) return [];

  const documentIds = new Set(documents.map((document) => document.id));

  // 1. Cost posted to the ledger, summed per sale.
  const ledgerCostBySale = new Map<string, number>();
  const costLines = await prisma.journalLine.findMany({
    where: {
      account: { account_code: "5001" },
      header: {
        source_type: "SALES_DOCUMENT",
        entry_date: {
          gte: new Date(startInstant.getTime() - 2 * DAY_MS),
          lt: new Date(endExclusive.getTime() + 2 * DAY_MS),
        },
      },
    },
    select: {
      debit: true,
      credit: true,
      header: { select: { source_id: true } },
    },
  });
  for (const line of costLines) {
    const saleId = line.header.source_id;
    if (!saleId || !documentIds.has(saleId)) continue;
    ledgerCostBySale.set(
      saleId,
      sum(
        ledgerCostBySale.get(saleId) ?? 0,
        subtract(Number(line.debit), Number(line.credit))
      )
    );
  }

  // 2. Standard-cost estimate for sales with no ledger cost.
  const missingIds = documents
    .filter((document) => !ledgerCostBySale.has(document.id))
    .map((document) => document.id);

  const estimatedCostBySale = new Map<string, number>();
  if (missingIds.length > 0) {
    const itemsBySale = new Map<string, Array<{ productId: string; quantity: number }>>();
    const productIds = new Set<string>();

    for (const idChunk of chunked(missingIds, 1000)) {
      const items = await prisma.salesDocumentItem.findMany({
        where: { salesDocumentId: { in: idChunk } },
        select: { salesDocumentId: true, productId: true, quantity: true },
      });
      for (const item of items) {
        const list = itemsBySale.get(item.salesDocumentId) ?? [];
        list.push({ productId: item.productId, quantity: item.quantity });
        itemsBySale.set(item.salesDocumentId, list);
        productIds.add(item.productId);
      }
    }

    const costByProduct = new Map<string, number>();
    for (const idChunk of chunked([...productIds], 1000)) {
      const products = await prisma.product.findMany({
        where: { id: { in: idChunk } },
        select: { id: true, cost_price: true },
      });
      for (const product of products) {
        costByProduct.set(product.id, product.cost_price ?? 0);
      }
    }

    for (const [saleId, items] of itemsBySale) {
      let cost = 0;
      for (const item of items) {
        cost = sum(cost, multiply(item.quantity, costByProduct.get(item.productId) ?? 0));
      }
      estimatedCostBySale.set(saleId, cost);
    }
  }

  return documents.map((document) => {
    const hasLedgerCost = ledgerCostBySale.has(document.id);
    return {
      id: document.id,
      documentId: document.documentId,
      customerId: document.customerId,
      issueDate: document.issueDate,
      revenue: roundCurrency(subtract(document.total, document.tax)),
      cogs: roundCurrency(
        hasLedgerCost
          ? ledgerCostBySale.get(document.id) ?? 0
          : estimatedCostBySale.get(document.id) ?? 0
      ),
      cogsEstimated: !hasLedgerCost,
      isReturn: document.type === SalesDocumentType.CREDIT_NOTE,
    };
  });
}

/**
 * GET /v1/reports/financials
 * Returns a date-filtered sales summary, trend, inventory valuation, and the
 * most profitable orders. Sales come from two flows: dispatched sales orders
 * (actual FIFO cost) and invoices/POS (ledger or standard cost). Branch access
 * comes from RBAC middleware.
 */
export async function getFinancialReport(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(
        ErrorCode.UNAUTHORIZED,
        401,
        "User not authenticated"
      );
    }

    if (req.onlyOwnedRecords) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        403,
        "Reports require branch or global access"
      );
    }

    // Default range: the current month so far, in business-local time.
    const nowLocal = toReportLocal(new Date());
    const defaultStart = new Date(
      Date.UTC(nowLocal.getUTCFullYear(), nowLocal.getUTCMonth(), 1)
    );
    const defaultEnd = new Date(
      Date.UTC(nowLocal.getUTCFullYear(), nowLocal.getUTCMonth(), nowLocal.getUTCDate())
    );

    const startDate = parseDateOnly(queryString(req.query.startDate), defaultStart);
    const endDate = parseDateOnly(queryString(req.query.endDate), defaultEnd);
    const requestedBranchId = queryString(req.query.branchId);
    const requestedGroupBy = queryString(req.query.groupBy);

    if (endDate < startDate) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "End date must be on or after start date"
      );
    }

    const dayCount =
      Math.floor((endDate.getTime() - startDate.getTime()) / DAY_MS) + 1;
    if (dayCount > 366) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "Report date range cannot exceed 366 days"
      );
    }

    let groupBy: GroupBy;
    if (requestedGroupBy === "day" || requestedGroupBy === "week" || requestedGroupBy === "month") {
      groupBy = requestedGroupBy;
    } else if (requestedGroupBy) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "groupBy must be day, week, or month"
      );
    } else {
      groupBy = inferGroupBy(startDate, endDate);
    }

    const authorizedBranchIds = req.authorizedBranchIds ?? [];
    if (
      requestedBranchId &&
      authorizedBranchIds.length > 0 &&
      !authorizedBranchIds.includes(requestedBranchId)
    ) {
      throw new AppError(ErrorCode.FORBIDDEN, 403, "Branch access denied");
    }

    const branchIds = requestedBranchId
      ? [requestedBranchId]
      : authorizedBranchIds.length > 0
        ? authorizedBranchIds
        : undefined;

    // Real timestamps for the start of the first local day and the end of the last.
    const startInstant = new Date(startDate.getTime() - REPORT_OFFSET_MS);
    const endExclusive = new Date(endDate.getTime() + DAY_MS - REPORT_OFFSET_MS);

    // Filter and bucket by when the goods were dispatched, which is also the
    // date shown for each order.
    const dispatchWhere: Prisma.DispatchItemWhereInput = {
      dispatchNote: {
        is: {
          dispatchedAt: { gte: startInstant, lt: endExclusive },
          ...(branchIds?.length
            ? {
                salesOrder: {
                  is: {
                    branchId:
                      branchIds.length === 1
                        ? branchIds[0]
                        : { in: branchIds },
                  },
                },
              }
            : {}),
        },
      },
    };

    // Invoice/POS sales are loaded separately and fail soft: if anything goes
    // wrong the report still returns the sales-order figures, with a warning.
    const invoiceResultPromise = loadInvoiceSales({
      startInstant,
      endExclusive,
      branchIds,
    })
      .then((sales) => ({ ok: true as const, sales }))
      .catch((error: unknown) => {
        logger.error({ error }, "Reports: could not load invoice and POS sales");
        return { ok: false as const, sales: [] as InvoiceSale[] };
      });

    const [stockBatches, dispatchItems, invoiceResult] = await Promise.all([
      inventoryRepository.getStockBatches(
        branchIds ? { branchIds } : undefined
      ),
      prisma.dispatchItem.findMany({
        where: dispatchWhere,
        select: {
          createdAt: true,
          qtyDispatched: true,
          totalCogs: true,
          soItem: {
            select: {
              unitPrice: true,
            },
          },
          dispatchNote: {
            select: {
              salesOrderId: true,
              dispatchedAt: true,
              salesOrder: {
                select: {
                  id: true,
                  soNumber: true,
                  customerId: true,
                  totalAmount: true,
                  customer: { select: { name: true } },
                },
              },
            },
          },
        },
        orderBy: { createdAt: "asc" },
      }),
      invoiceResultPromise,
    ]);

    let totalInventoryValue = 0;
    let totalQuantity = 0;
    for (const batch of stockBatches) {
      totalInventoryValue = sum(
        totalInventoryValue,
        multiply(batch.currentQuantity, batch.unitCost)
      );
      totalQuantity += batch.currentQuantity;
    }

    const inventoryValue: InventoryValueMetric = {
      totalValue: roundCurrency(totalInventoryValue),
      totalBatches: stockBatches.length,
      totalQuantity,
    };

    // ---- Sales orders (dispatches) ----
    let dispatchRevenue = 0;
    let dispatchCogs = 0;
    const dispatchOrderIds = new Set<string>();
    const trendBuckets = new Map<
      string,
      { revenue: number; cogs: number; orderKeys: Set<string> }
    >();
    const orderTotals = new Map<
      string,
      {
        id: string;
        soNumber: string;
        customerId: string;
        customerName: string;
        totalAmount: number;
        revenue: number;
        cogs: number;
        dispatchedAt: Date;
      }
    >();

    const addToBucket = (
      key: string,
      lineRevenue: number,
      lineCogs: number,
      orderKey: string | null
    ) => {
      const bucket = trendBuckets.get(key) ?? {
        revenue: 0,
        cogs: 0,
        orderKeys: new Set<string>(),
      };
      bucket.revenue = sum(bucket.revenue, lineRevenue);
      bucket.cogs = sum(bucket.cogs, lineCogs);
      if (orderKey) bucket.orderKeys.add(orderKey);
      trendBuckets.set(key, bucket);
    };

    for (const item of dispatchItems) {
      const order = item.dispatchNote.salesOrder;
      const lineRevenue = multiply(item.qtyDispatched, item.soItem.unitPrice);
      const lineCogs = Number(item.totalCogs);
      const orderId = item.dispatchNote.salesOrderId;
      const bucketKey = dateKey(
        bucketStart(toReportLocal(item.dispatchNote.dispatchedAt), groupBy)
      );

      dispatchRevenue = sum(dispatchRevenue, lineRevenue);
      dispatchCogs = sum(dispatchCogs, lineCogs);
      dispatchOrderIds.add(orderId);
      addToBucket(bucketKey, lineRevenue, lineCogs, "so:" + orderId);

      const orderTotal = orderTotals.get(orderId) ?? {
        id: order.id,
        soNumber: order.soNumber,
        customerId: order.customerId,
        customerName: order.customer.name,
        totalAmount: order.totalAmount,
        revenue: 0,
        cogs: 0,
        dispatchedAt: item.dispatchNote.dispatchedAt,
      };
      orderTotal.revenue = sum(orderTotal.revenue, lineRevenue);
      orderTotal.cogs = sum(orderTotal.cogs, lineCogs);
      if (item.dispatchNote.dispatchedAt > orderTotal.dispatchedAt) {
        orderTotal.dispatchedAt = item.dispatchNote.dispatchedAt;
      }
      orderTotals.set(orderId, orderTotal);
    }

    // ---- Invoices and POS ----
    let invoiceRevenue = 0;
    let invoiceCogs = 0;
    let invoiceCount = 0;
    let returnsRevenue = 0;
    let returnsCount = 0;
    let estimatedCount = 0;
    const topCandidates: TopOrder[] = [];

    for (const sale of invoiceResult.sales) {
      invoiceRevenue = sum(invoiceRevenue, sale.revenue);
      invoiceCogs = sum(invoiceCogs, sale.cogs);
      if (sale.cogsEstimated) estimatedCount++;

      const bucketKey = dateKey(
        bucketStart(toReportLocal(sale.issueDate), groupBy)
      );
      addToBucket(
        bucketKey,
        sale.revenue,
        sale.cogs,
        sale.isReturn ? null : "inv:" + sale.id
      );

      if (sale.isReturn) {
        returnsRevenue = sum(returnsRevenue, sale.revenue);
        returnsCount++;
        continue;
      }

      invoiceCount++;
      const profit = subtract(sale.revenue, sale.cogs);
      topCandidates.push({
        id: sale.id,
        source: "INVOICE",
        soNumber: sale.documentId,
        customerId: sale.customerId,
        customerName: "Walk-in customer",
        totalAmount: sale.revenue,
        cogs: sale.cogs,
        revenue: sale.revenue,
        profitAmount: roundCurrency(profit),
        profitMargin:
          sale.revenue > 0 ? roundCurrency((profit / sale.revenue) * 100) : 0,
        dispatchedAt: sale.issueDate,
        cogsEstimated: sale.cogsEstimated,
      });
    }

    const revenue = sum(dispatchRevenue, invoiceRevenue);
    const cogs = sum(dispatchCogs, invoiceCogs);

    const monthlyRevenue: MonthlyRevenueMetric = {
      revenue: roundCurrency(revenue),
      cogs: roundCurrency(cogs),
      grossProfit: roundCurrency(subtract(revenue, cogs)),
      grossProfitMargin:
        revenue > 0 ? roundCurrency(((revenue - cogs) / revenue) * 100) : 0,
      orderCount: dispatchOrderIds.size + invoiceCount,
    };

    const trend: TrendPoint[] = [];
    const lastBucket = bucketStart(endDate, groupBy);
    for (
      let cursor = bucketStart(startDate, groupBy);
      cursor <= lastBucket;
      cursor = nextBucket(cursor, groupBy)
    ) {
      const period = dateKey(cursor);
      const bucket = trendBuckets.get(period);
      const periodRevenue = bucket?.revenue ?? 0;
      const periodCogs = bucket?.cogs ?? 0;
      trend.push({
        period,
        revenue: roundCurrency(periodRevenue),
        cogs: roundCurrency(periodCogs),
        grossProfit: roundCurrency(subtract(periodRevenue, periodCogs)),
        orderCount: bucket?.orderKeys.size ?? 0,
      });
    }

    for (const order of orderTotals.values()) {
      const profit = subtract(order.revenue, order.cogs);
      topCandidates.push({
        id: order.id,
        source: "SALES_ORDER",
        soNumber: order.soNumber,
        customerId: order.customerId,
        customerName: order.customerName,
        totalAmount: order.totalAmount,
        cogs: roundCurrency(order.cogs),
        revenue: roundCurrency(order.revenue),
        profitAmount: roundCurrency(profit),
        profitMargin:
          order.revenue > 0 ? roundCurrency((profit / order.revenue) * 100) : 0,
        dispatchedAt: order.dispatchedAt,
        cogsEstimated: false,
      });
    }

    // Biggest profit first. (Ranking by margin % alone put tiny orders with a
    // 100% margin ahead of the sales that actually make money.)
    // The response field keeps its old name, highMarginOrders, for existing clients.
    const highMarginOrders = topCandidates
      .sort(
        (left, right) =>
          right.profitAmount - left.profitAmount ||
          right.profitMargin - left.profitMargin
      )
      .slice(0, 10);

    const namesNeeded = [
      ...new Set(
        highMarginOrders
          .filter((order) => order.source === "INVOICE" && order.customerId)
          .map((order) => order.customerId as string)
      ),
    ];
    if (namesNeeded.length > 0) {
      const customers = await prisma.customer.findMany({
        where: { id: { in: namesNeeded } },
        select: { id: true, name: true },
      });
      const nameById = new Map(customers.map((customer) => [customer.id, customer.name]));
      for (const order of highMarginOrders) {
        if (order.source === "INVOICE" && order.customerId) {
          order.customerName = nameById.get(order.customerId) ?? order.customerName;
        }
      }
    }

    const channels: ReportChannel[] = [
      {
        channel: "SALES_ORDERS",
        label: "Sales orders (dispatched)",
        revenue: roundCurrency(dispatchRevenue),
        cogs: roundCurrency(dispatchCogs),
        grossProfit: roundCurrency(subtract(dispatchRevenue, dispatchCogs)),
        orderCount: dispatchOrderIds.size,
        cogsBasis: "actual",
      },
    ];
    const warnings: string[] = [];

    if (invoiceResult.ok) {
      channels.push({
        channel: "INVOICES",
        label: "Invoices and POS",
        revenue: roundCurrency(invoiceRevenue),
        cogs: roundCurrency(invoiceCogs),
        grossProfit: roundCurrency(subtract(invoiceRevenue, invoiceCogs)),
        orderCount: invoiceCount,
        cogsBasis:
          estimatedCount === 0
            ? "actual"
            : estimatedCount === invoiceResult.sales.length
              ? "estimated"
              : "mixed",
        estimatedCount,
        returnsRevenue: roundCurrency(returnsRevenue),
        returnsCount,
      });
    } else {
      warnings.push(
        "Invoice and POS sales could not be loaded, so these figures cover dispatched sales orders only."
      );
    }

    res.status(200).json({
      success: true,
      data: {
        filters: {
          startDate: dateKey(startDate),
          endDate: dateKey(endDate),
          branchId: branchIds?.length === 1 ? branchIds[0] : null,
          groupBy,
        },
        inventoryValue,
        monthlyRevenue,
        channels,
        warnings,
        trend,
        highMarginOrders,
        generatedAt: new Date(),
      },
    });
  } catch (error) {
    next(error);
  }
}
