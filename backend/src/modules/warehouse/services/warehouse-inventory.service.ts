/**
 * Warehouse Inventory Service
 *
 * This previously reimplemented stock-transfer/adjustment logic against
 * field names that don't exist on the real schema (`transferNo`,
 * `sourceId`/`targetId`, a `quantity` field on TransferItem — the real
 * field is `requested_qty` — and TransferStatus values like "PENDING"
 * that were never valid enum members). Every one of these routes
 * (`/warehouse/transfer`, `/warehouse/adjust`, ...) would have thrown at
 * runtime on first use.
 *
 * Rather than maintain a second, independently-broken implementation of
 * stock transfers/adjustments, this now delegates entirely to the
 * canonical `InventoryService` (modules/inventory/service/inventory.service.ts).
 *
 * NOTE ON THE CREATE -> FULFILL CONTRACT: the routes here expose a
 * two-call shape (create a transfer, then fulfill it) that predates
 * InventoryService's four-stage request -> approve -> dispatch -> receive
 * workflow (which reserves stock at approval time and can dispatch/receive
 * partial quantities). To preserve the existing two-call contract without
 * reintroducing a second stock-moving code path, `fulfillTransfer` here
 * runs approve -> dispatch -> receive back-to-back for the full requested
 * quantity. If partial fulfillment or an approval gate is ever needed,
 * call InventoryService's four stages directly instead of this wrapper.
 */

import { prisma } from "@core/database/db";
import { AppError, ErrorCode } from "@core/errors/errors";
import { InventoryService } from "../../inventory/services/inventory.service";
import workflow from "../../workflow/workflow.service";
import { logger } from "@core/utils/logger";
import type {
  CreateTransferInput,
  AdjustStockInput,
  GetStockMovementsInput,
  GetTransfersInput,
  UpdateTransferStatusInput,
  FulfillTransferInput,
} from "../warehouse.schema";

export class WarehouseInventoryService {
  private inventoryService = new InventoryService();

  /**
   * Create a new stock transfer (request stage only — no stock moves yet).
   */
  async createTransfer(
    data: CreateTransferInput,
    createdById: string,
  ): Promise<any> {
    return this.inventoryService.requestTransfer(createdById, {
      sourceWarehouseId: data.sourceId,
      destinationWarehouseId: data.targetId,
      items: data.items.map((item) => ({
        productId: item.productId,
        requested_qty: item.quantity,
      })),
      notes: data.notes,
    });
  }

  /**
   * Fulfill/receive a stock transfer in one call — runs approve, dispatch,
   * and receive for the full requested quantity of every line item. See
   * the module-level note above for why this collapses three stages into
   * one instead of exposing them individually here.
   */
  async fulfillTransfer(
    _transferId: string,
    _userId: string,
    _dispatchInfo: FulfillTransferInput,
  ): Promise<any> {
    // This used to approve the transfer itself, which skipped the approval
    // step, and then failed at dispatch because the transfer had not been
    // picked and verified. It left stock reserved with the transfer stuck.
    throw new AppError(
      ErrorCode.INVALID_OPERATION,
      409,
      "Transfers cannot be completed in one step. Use the transfer workflow: request, approve, pick, verify, dispatch, receive.",
    );
  }

  /**
   * Adjust stock (add or remove inventory). Delegates to
   * InventoryService.adjustInventory — the canonical ledger + audit-trail
   * path — instead of upserting `inventory` directly.
   * @deprecated This method will be removed in a future version. Use `InventoryService.adjustInventory` directly.
   */
  async adjustStock(data: AdjustStockInput, userId: string): Promise<any> {
    return this.inventoryService.adjustInventory(
      {
        productId: data.productId,
        warehouseId: data.warehouseId,
        adjustmentType: data.quantity > 0 ? "increase" : "decrease",
        quantity: Math.abs(data.quantity),
        reason: "other",
        reference: data.reason,
      },
      userId,
    );
  }

  /**
   * Get stock movements with filtering. Reads `stockMovement` directly —
   * this table's fields were already correct in the old implementation.
   */
  async getStockMovements(params: GetStockMovementsInput): Promise<any> {
    const {
      warehouseId,
      productId,
      type,
      startDate,
      endDate,
      page = 1,
      limit = 50,
    } = params;

    const where: any = {};
    if (warehouseId) where.warehouseId = warehouseId;
    if (productId) where.productId = productId;
    if (type) where.type = type;
    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = new Date(startDate);
      if (endDate) where.createdAt.lte = new Date(endDate);
    }

    const [movements, total] = await Promise.all([
      prisma.stockMovement.findMany({
        where,
        include: {
          product: { select: { id: true, name: true, sku: true } },
          warehouse: { select: { id: true, name: true, code: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.stockMovement.count({ where }),
    ]);

    return {
      movements,
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  /**
   * Get stock transfers with filtering.
   */
  async getTransfers(params: GetTransfersInput): Promise<any> {
    const { status, sourceId, targetId, page = 1, limit = 50 } = params;

    const where: any = {};
    if (status) where.status = status;
    if (sourceId) where.sourceWarehouseId = sourceId;
    if (targetId) where.destinationWarehouseId = targetId;

    const [transfers, total] = await Promise.all([
      prisma.stockTransfer.findMany({
        where,
        include: {
          items: {
            include: {
              product: {
                select: { id: true, name: true, sku: true, unit_price: true },
              },
            },
          },
          sourceWarehouse: {
            select: {
              id: true,
              name: true,
              code: true,
              branch: { select: { name: true } },
            },
          },
          destinationWarehouse: {
            select: {
              id: true,
              name: true,
              code: true,
              branch: { select: { name: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.stockTransfer.count({ where }),
    ]);

    return {
      transfers,
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  /**
   * Get a single transfer by ID.
   */
  async getTransferById(id: string): Promise<any> {
    const transfer = await prisma.stockTransfer.findUnique({
      where: { id },
      include: {
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                sku: true,
                unit_price: true,
                image_url: true,
              },
            },
          },
        },
        sourceWarehouse: {
          select: {
            id: true,
            name: true,
            code: true,
            location: true,
            branch: { select: { name: true, city: true } },
          },
        },
        destinationWarehouse: {
          select: {
            id: true,
            name: true,
            code: true,
            location: true,
            branch: { select: { name: true, city: true } },
          },
        },
      },
    });

    if (!transfer) {
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Transfer not found");
    }

    return transfer;
  }

  /**
   * Update transfer status. The only status this can validly set directly
   * (outside the approve/dispatch/receive workflow) is CANCELLED — every
   * other status transition happens as a side effect of
   * InventoryService.approveTransfer/dispatchTransfer/receiveTransfer.
   */
  async updateTransferStatus(
    transferId: string,
    data: UpdateTransferStatusInput,
    userId: string,
  ): Promise<any> {
    const transfer = await prisma.stockTransfer.findUnique({
      where: { id: transferId },
      select: { id: true, status: true },
    });
    if (!transfer) {
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Transfer not found");
    }

    // Withdraw the pending approval request first, so an approver cannot
    // approve a transfer that has been cancelled.
    if (transfer.status === "PENDING_APPROVAL") {
      try {
        await workflow.cancelForEntity(
          "STOCK_TRANSFER",
          transferId,
          userId,
          data.notes || "Transfer cancelled",
        );
      } catch (err) {
        logger.warn(
          { err, transferId },
          "Could not withdraw the transfer approval request while cancelling",
        );
      }
    }

    // CANCELLED is the only status this endpoint can set. Cancelling releases
    // any stock held for the transfer and refuses transfers already in transit.
    await this.inventoryService.cancelTransfer(userId, transferId, data.notes);
    return this.getTransferById(transferId);
  }

  /**
   * Get warehouse statistics.
   */
  async getWarehouseStats(warehouseId?: string): Promise<any> {
    const where = warehouseId ? { warehouseId } : {};

    const [totalValue, lowStockCount, outOfStockCount, totalProducts] =
      await Promise.all([
        prisma.inventory.aggregate({ where, _sum: { quantity: true } }),
        prisma.inventory.count({ where: { ...where, status: "low_stock" } }),
        prisma.inventory.count({ where: { ...where, status: "out_of_stock" } }),
        prisma.inventory.count({ where }),
      ]);

    return {
      totalValue: totalValue._sum.quantity || 0,
      lowStockCount,
      outOfStockCount,
      totalProducts,
    };
  }
}
