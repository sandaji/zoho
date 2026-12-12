/**
 * Inventory Module - Controller Layer
 * Endpoints:
 * - GET /inventory - Get all inventory with filtering and pagination
 * - POST /inventory/adjust - Adjust inventory stock
 * - POST /inventory/transfer - Transfer inventory between warehouses
 */

import { Request, Response, NextFunction } from "express";
import { InventoryService } from "../services/inventory.service";
import { PermissionService } from "../../auth/services/permission.service";
import { getAvailableTransferActions } from "../transfer-actions";
import {
  GetInventoryQueryDTO,
  AdjustInventoryDTO,
  TransferInventoryDTO,
  RequestTransferDTO,
  ApproveTransferDTO,
  StartPickingDTO,
  CompletePickingDTO,
  VerifyTransferDTO,
  DispatchTransferDTO,
  ReceiveTransferDTO,
} from "../dtos";
import { validationError, AppError, ErrorCode } from "@core/errors/errors";
import { hasAdminRole } from "@core/utils/role.helper";
import { logger } from "@core/utils/logger";
import { randomUUID } from "crypto";
import { prisma } from "@core/database/db";
import workflow from "../../workflow/workflow.service";
import "../../workflow/handlers";

/** Every reason the adjustment form offers. Anything else is rejected. */
const ADJUSTMENT_REASONS = [
  "receipt",
  "damage",
  "theft",
  "count_variance",
  "expiry",
  "return",
  "promotion",
  "other",
];

/** Reasons that remove or rewrite stock without a source document, so they need sign-off. */
const APPROVAL_REASONS = ["damage", "theft", "count_variance", "expiry", "promotion", "other"];

export class InventoryController {
  private service = new InventoryService();

  /**
   * Rejects a warehouse outside the branches the caller is scoped to.
   * The database layer already hides other branches' stock rows from reads and
   * updates, but it does not stop a new stock row being created in another
   * branch's warehouse, which is what an increase does.
   */
  private async assertWarehouseInScope(
    req: Request,
    warehouseId: string,
  ): Promise<void> {
    const scope = req.authorizedBranchIds;
    if (!scope || (req.user && hasAdminRole(req.user))) return;

    const warehouse = await prisma.warehouse.findUnique({
      where: { id: warehouseId },
      select: { branchId: true },
    });
    if (!warehouse) throw validationError("Warehouse not found");
    if (!scope.includes(warehouse.branchId)) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        403,
        "That warehouse belongs to another branch.",
      );
    }
  }

  /**
   * Attaches `availableActions` to a single transfer, computed from its
   * current status + the requesting user's resolved permissions. See
   * modules/inventory/transfer-actions.ts for the source of truth this
   * derives from — frontend should render exactly what comes back here,
   * not re-derive it from status.
   */
  private async withAvailableActions(
    transfer: any,
    userId: string,
  ): Promise<any> {
    const userPermissions = await PermissionService.getUserPermissions(userId);
    return {
      ...transfer,
      availableActions: getAvailableTransferActions(
        {
          status: transfer.status,
          pickingCompletedAt: transfer.pickingCompletedAt,
        },
        userPermissions,
      ),
    };
  }

  private async withAvailableActionsList(
    transfers: any[],
    userId: string,
  ): Promise<any[]> {
    const userPermissions = await PermissionService.getUserPermissions(userId);
    return transfers.map((t) => ({
      ...t,
      availableActions: getAvailableTransferActions(
        { status: t.status, pickingCompletedAt: t.pickingCompletedAt },
        userPermissions,
      ),
    }));
  }

  /**
   * GET /inventory
   * Retrieve all inventory with filtering, sorting, and pagination
   * Query params:
   *   - page: number (default 1)
   *   - limit: number (default 20, max 100)
   *   - status: in_stock | low_stock | out_of_stock | discontinued
   *   - warehouseId: string
   *   - productId: string
   *   - productSku: string
   *   - lowStockOnly: boolean
   *   - search: string
   *   - sortBy: quantity | available | reserved | product_name | warehouse_name | status
   *   - sortOrder: asc | desc
   */
  async getInventory(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const query: GetInventoryQueryDTO = req.query as any;

      logger.debug({ query }, "GET /inventory");

      const result = await this.service.getInventory(query);

      res.json({
        success: true,
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      logger.error(error as Error, "Error in getInventory");
      next(error);
    }
  }

  /**
   * POST /inventory/adjust
   * Adjust inventory stock (increase or decrease)
   * Body:
   *   - productId: string (required)
   *   - warehouseId: string (required)
   *   - adjustmentType: "increase" | "decrease" (required)
   *   - quantity: number (required, must be positive)
   *   - reason: "receipt" | "damage" | "theft" | "count_variance" | "expiry" | "return" | "promotion" | "other" (required)
   *   - reference: string (optional) - PO number, RMA number, etc.
   *   - notes: string (optional)
   */
  async adjustInventory(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const dto: AdjustInventoryDTO = req.body;

      // Validation
      if (!dto.productId || !dto.warehouseId) {
        throw validationError(
          "Missing required fields: productId, warehouseId",
        );
      }
      if (
        !dto.adjustmentType ||
        !["increase", "decrease"].includes(dto.adjustmentType)
      ) {
        throw validationError(
          "adjustmentType must be 'increase' or 'decrease'",
        );
      }
      if (!Number.isInteger(dto.quantity) || dto.quantity <= 0) {
        throw validationError("quantity must be a positive whole number");
      }
      if (!dto.reason) {
        throw validationError("reason is required");
      }
      if (!ADJUSTMENT_REASONS.includes(String(dto.reason))) {
        throw validationError(
          `reason must be one of: ${ADJUSTMENT_REASONS.join(", ")}`,
        );
      }
      if (
        dto.unitCost != null &&
        (!Number.isFinite(Number(dto.unitCost)) || Number(dto.unitCost) < 0)
      ) {
        throw validationError("unitCost must be zero or more");
      }

      logger.debug(
        {
          productId: dto.productId,
          adjustmentType: dto.adjustmentType,
          quantity: dto.quantity,
        },
        "POST /inventory/adjust",
      );

      const userId = req.user?.userId;
      if (!userId) {
        throw validationError("Authentication context is missing");
      }
      await this.assertWarehouseInScope(req, dto.warehouseId);
      // Every decrease needs sign-off, as does any reason with no source document.
      if (
        dto.adjustmentType === "decrease" ||
        APPROVAL_REASONS.includes(String(dto.reason))
      ) {
        const [product, warehouse] = await Promise.all([
          prisma.product.findUnique({ where: { id: dto.productId }, select: { name: true } }),
          prisma.warehouse.findUnique({ where: { id: dto.warehouseId }, select: { name: true } }),
        ]);
        if (!product || !warehouse) throw validationError("Product or warehouse not found");
        const approval = await workflow.start({
          code: "STOCK_ADJUSTMENT",
          entityId: randomUUID(),
          title: `Stock ${dto.adjustmentType}: ${dto.quantity} × ${product.name} @ ${warehouse.name}`,
          summary: `Reason: ${dto.reason}${dto.notes ? ` — ${dto.notes}` : ""}`,
          branchId: req.user?.branchId ?? null,
          requestedById: userId,
          payload: dto,
        });
        res.status(202).json({
          success: true,
          data: { pendingApproval: true, approval },
          message: `Adjustment sent for approval (${approval.instanceNumber}). Stock changes once it is approved.`,
        });
        return;
      }

      const result = await this.service.adjustInventory(dto, userId);

      res.status(200).json({
        success: true,
        data: result,
        message: `Inventory ${dto.adjustmentType}d by ${dto.quantity} units`,
      });
    } catch (error) {
      logger.error(error as Error, "Error in adjustInventory");
      next(error);
    }
  }

  /**
   * POST /inventory/transfer
   * Transfer inventory between warehouses
   * Body:
   *   - productId: string (required)
   *   - fromWarehouseId: string (required)
   *   - toWarehouseId: string (required, must be different from fromWarehouseId)
   *   - quantity: number (required, must be positive)
   *   - reason: string (optional) - Balancing, reorganization, branch movement, etc.
   *   - reference: string (optional) - Transfer order number, etc.
   *   - notes: string (optional)
   */
  async transferInventory(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const dto: TransferInventoryDTO = req.body;

      // Validation
      if (!dto.productId || !dto.fromWarehouseId || !dto.toWarehouseId) {
        throw validationError(
          "Missing required fields: productId, fromWarehouseId, toWarehouseId",
        );
      }
      if (dto.fromWarehouseId === dto.toWarehouseId) {
        throw validationError(
          "Source and destination warehouses must be different",
        );
      }
      if (!dto.quantity || dto.quantity <= 0) {
        throw validationError("quantity must be a positive number");
      }

      logger.debug(
        {
          productId: dto.productId,
          fromWarehouse: dto.fromWarehouseId,
          toWarehouse: dto.toWarehouseId,
          quantity: dto.quantity,
        },
        "POST /inventory/transfer",
      );

      const userId = req.user?.userId;
      if (!userId) {
        throw validationError("Authentication context is missing");
      }
      await this.assertWarehouseInScope(req, dto.fromWarehouseId);
      const result = await this.service.transferInventory(dto, userId);

      res.status(200).json({
        success: true,
        data: result,
        message: `Successfully transferred ${dto.quantity} units from warehouse ${dto.fromWarehouseId} to ${dto.toWarehouseId}`,
      });
    } catch (error) {
      logger.error(error as Error, "Error in transferInventory");
      next(error);
    }
  }

  /**
   * GET /inventory/alerts
   * Retrieve low stock alerts
   */
  async getLowStockAlerts(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const { InventoryAlertService } =
        await import("../services/alert.service");
      const branchId = req.query.branchId as string | undefined;
      const criticalOnly = req.query.critical === "true";

      let alerts;
      if (criticalOnly) {
        alerts = await InventoryAlertService.getCriticalAlerts();
      } else if (branchId) {
        alerts = await InventoryAlertService.getBranchAlerts(branchId);
      } else {
        alerts = await InventoryAlertService.getLowStockAlerts();
      }

      res.json({
        success: true,
        data: alerts,
        message: `Found ${alerts.length} low stock alerts`,
      });
    } catch (error) {
      logger.error(error as Error, "Error in getLowStockAlerts");
      next(error);
    }
  }

  /**
   * POST /inventory/alerts/reorder
   * Create a reorder suggestion for low stock item
   */
  async createReorderSuggestion(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const { productId, branchId } = req.body;

      if (!productId || !branchId) {
        throw validationError("productId and branchId are required");
      }

      const { InventoryAlertService } =
        await import("../services/alert.service");
      const reorderQty = await InventoryAlertService.getSuggestedReorderQty(
        productId,
        branchId,
      );

      res.json({
        success: true,
        data: reorderQty,
        message: "Reorder suggestion calculated successfully",
      });
    } catch (error) {
      logger.error(error as Error, "Error in createReorderSuggestion");
      next(error);
    }
  }

  async requestTransfer(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const dto: RequestTransferDTO = req.body;
      const userId = req.user?.userId;
      if (!userId) {
        throw validationError("Authentication context is missing");
      }

      // Validation
      if (!dto.sourceWarehouseId || !dto.destinationWarehouseId || !dto.items) {
        throw validationError(
          "Missing required fields: sourceWarehouseId, destinationWarehouseId, items",
        );
      }

      const result = await this.service.requestTransfer(userId, dto);
      let approval: unknown = null;
      try {
        if (dto.saveAsDraft) {
          const withActions = await this.withAvailableActions(result, userId);
          res.status(201).json({ success: true, data: { ...withActions, approval } });
          return;
        }
        const src = await prisma.warehouse.findUnique({ where: { id: dto.sourceWarehouseId }, select: { branchId: true } });
        approval = await workflow.start({
          code: "STOCK_TRANSFER",
          entityId: result.id,
          title: `Stock transfer ${result.documentId}`,
          summary: `${dto.items.length} line(s)${dto.notes ? ` — ${dto.notes}` : ""}`,
          branchId: src?.branchId ?? null,
          requestedById: userId,
        });
      } catch (err) {
        logger.error({ err, transferId: result.id }, "Could not start transfer approval");
      }
      const withActions = await this.withAvailableActions(result, userId);
      res.status(201).json({ success: true, data: { ...withActions, approval } });
    } catch (error) {
      next(error);
    }
  }

  async submitTransferDraft(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const transferId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const userId = req.user?.userId;
      if (!userId || !transferId) throw validationError("Authentication context or transfer id is missing");

      const transfer = await this.service.submitTransferDraft(userId, transferId);
      let approval: unknown = null;
      try {
        const source = await prisma.warehouse.findUnique({
          where: { id: transfer.sourceWarehouseId },
          select: { branchId: true },
        });
        approval = await workflow.start({
          code: "STOCK_TRANSFER",
          entityId: transfer.id,
          title: `Stock transfer ${transfer.documentId}`,
          summary: `${transfer.items.length} line(s)${transfer.notes ? ` — ${transfer.notes}` : ""}`,
          branchId: source?.branchId ?? null,
          requestedById: userId,
        });
      } catch (err) {
        logger.error({ err, transferId }, "Could not start transfer approval for submitted draft");
      }

      const withActions = await this.withAvailableActions(transfer, userId);
      res.json({ success: true, data: { ...withActions, approval } });
    } catch (error) {
      next(error);
    }
  }

  async approveTransfer(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const transferId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      const userId = req.user?.userId;
      if (!userId || !transferId) {
        throw validationError(
          "Authentication context or transfer id is missing",
        );
      }
      // Approval is decided from the Approvals page (segregation of duties, delegation,
      // escalation, audit trail). A transfer requested before the engine existed gets a
      // request started here so it shows up there.
      const open = (await workflow.forEntity("STOCK_TRANSFER", transferId)).find((w: any) => w.status === "PENDING");
      let number = (open as any)?.instanceNumber as string | undefined;
      if (!number) {
        const t = await this.service.getTransferById(transferId);
        const started = await workflow.start({
          code: "STOCK_TRANSFER",
          entityId: transferId,
          title: `Stock transfer ${t.documentId}`,
          branchId: t.sourceWarehouse?.branchId ?? null,
          requestedById: t.createdById,
        });
        number = started.instanceNumber;
      }
      throw validationError(`Transfers are approved from the Approvals page (${number}).`);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Stage: Start Picking (APPROVED -> PICKING). No line-item data
   * required — just claims the pick task.
   */
  async startPicking(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const transferId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      const userId = req.user?.userId;
      if (!userId || !transferId) {
        throw validationError(
          "Authentication context or transfer id is missing",
        );
      }
      const dto: StartPickingDTO = req.body;

      const result = await this.service.startPicking(userId, transferId, dto);
      const withActions = await this.withAvailableActions(result, userId);
      res.status(200).json({ success: true, data: withActions });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Stage: Complete Picking (stays in PICKING, sets pickingCompletedAt so
   * the "verify" action becomes available to whoever holds that
   * permission).
   */
  async completePicking(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const transferId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      const userId = req.user?.userId;
      if (!userId || !transferId) {
        throw validationError(
          "Authentication context or transfer id is missing",
        );
      }
      const dto: CompletePickingDTO = req.body;
      if (!dto.items || dto.items.length === 0) {
        throw validationError("items is required");
      }

      const result = await this.service.completePicking(
        userId,
        transferId,
        dto,
      );
      const withActions = await this.withAvailableActions(result, userId);
      res.status(200).json({ success: true, data: withActions });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Stage: Verify (PICKING -> VERIFIED). Deliberately gated on a different
   * permission (inventory.transfer.verify) than picking, so the same
   * person doesn't have to be both picker and verifier.
   */
  async verifyTransfer(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const transferId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      const userId = req.user?.userId;
      if (!userId || !transferId) {
        throw validationError(
          "Authentication context or transfer id is missing",
        );
      }
      const dto: VerifyTransferDTO = req.body;

      const result = await this.service.verifyTransfer(userId, transferId, dto);
      const withActions = await this.withAvailableActions(result, userId);
      res.status(200).json({ success: true, data: withActions });
    } catch (error) {
      next(error);
    }
  }

  async dispatchTransfer(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const transferId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      const userId = req.user?.userId;
      if (!userId || !transferId) {
        throw validationError(
          "Authentication context or transfer id is missing",
        );
      }
      const dto: DispatchTransferDTO = req.body;

      if (!dto.dispatchMode || !["RIDER", "TRUCK"].includes(dto.dispatchMode)) {
        throw validationError("dispatchMode must be 'RIDER' or 'TRUCK'");
      }
      if (!dto.driverId) {
        throw validationError("driverId is required");
      }

      const result = await this.service.dispatchTransfer(
        userId,
        transferId,
        dto,
      );
      const withActions = await this.withAvailableActions(result, userId);
      res.status(200).json({ success: true, data: withActions });
    } catch (error) {
      next(error);
    }
  }

  async receiveTransfer(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const transferId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      const userId = req.user?.userId;
      if (!userId || !transferId) {
        throw validationError(
          "Authentication context or transfer id is missing",
        );
      }
      const dto: ReceiveTransferDTO = req.body;

      const result = await this.service.receiveTransfer(
        userId,
        transferId,
        dto,
      );
      const withActions = await this.withAvailableActions(result, userId);
      res.status(200).json({ success: true, data: withActions });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /inventory/transfers
   * Previously referenced by routes/index.ts but not implemented on this
   * controller (only the service had listTransfers) — this route was
   * throwing "inventoryController.listTransfers is not a function" at
   * runtime.
   */
  async listTransfers(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const status = req.query.status as string | undefined;
      const warehouseId = req.query.warehouseId as string | undefined;
      const userId = req.user?.userId;
      const result = await this.service.listTransfers({
        status,
        warehouseId,
        branchIds: req.authorizedBranchIds,
        onlyOwnedById: req.onlyOwnedRecords ? userId : undefined,
      });
      const withActions = userId
        ? await this.withAvailableActionsList(result, userId)
        : result;
      res.json({ success: true, data: withActions });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /inventory/transfers/:id
   * Same gap as listTransfers above — previously unimplemented on both the
   * controller and the service.
   */
  async getTransfer(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const transferId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      if (!transferId) {
        throw validationError("Transfer id is required");
      }
      const userId = req.user?.userId;
      const result = await this.service.getTransferById(transferId);
      const withActions = userId
        ? await this.withAvailableActions(result, userId)
        : result;
      res.json({ success: true, data: withActions });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /inventory/transfers/:id/issues
   * Raise a dispute/discrepancy against a transfer.
   */
  async raiseIssue(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const transferId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      if (!transferId) throw validationError("Transfer id is required");
      const userId = req.user?.userId;
      if (!userId) throw validationError("User context is required");

      const result = await this.service.raiseTransferIssue(
        userId,
        transferId,
        req.body,
      );
      res.status(201).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /inventory/transfers/issues/:issueId/resolve
   * Resolve or dismiss a transfer issue.
   */
  async resolveIssue(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const issueId = Array.isArray(req.params.issueId)
        ? req.params.issueId[0]
        : req.params.issueId;
      if (!issueId) throw validationError("Issue id is required");
      const userId = req.user?.userId;
      if (!userId) throw validationError("User context is required");

      const result = await this.service.resolveTransferIssue(
        userId,
        issueId,
        req.body,
      );
      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /inventory/transfers/:id/issues
   * List all issues raised against a transfer.
   */
  async getTransferIssues(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const transferId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      if (!transferId) throw validationError("Transfer id is required");

      // Loading the transfer first applies branch isolation: a transfer outside
      // the caller's branches is not found, so its issues are not exposed.
      await this.service.getTransferById(transferId);
      const result = await this.service.getTransferIssues(transferId);
      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /inventory/transfers/:id/audit-logs
   * List all compliance audit logs recorded for a transfer.
   */
  async getTransferAuditLogs(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const transferId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      if (!transferId) throw validationError("Transfer id is required");

      await this.service.getTransferById(transferId);
      const result = await this.service.getTransferAuditLogs(transferId);
      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /inventory/transfers/analytics
   * Get Transfer Analytics & KPI metrics (cycle time, discrepancy rate, dispatch mode split, pending approval aging).
   */
  async getTransferAnalytics(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const result = await this.service.getTransferAnalytics();
      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Alias for legacy PATCH /inventory/:productId/:warehouseId
   *
   * Same contract as POST /inventory/adjust, with productId/warehouseId
   * taken from the URL (URL wins over any ids in the body). Delegates to
   * adjustInventory so it gets the same validation and response shape.
   *
   * This alias previously called the service directly with only
   * { productId, warehouseId, quantity, reason }. Once adjustInventory
   * started requiring `adjustmentType`, that call fell into the service's
   * "decrease" branch for every request (and skipped controller-side
   * validation), so a legacy PATCH always removed stock. Clients must now
   * send adjustmentType ("increase" | "decrease") and a valid reason.
   */
  async updateInventory(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    req.body = {
      ...req.body,
      productId: req.params.productId as string,
      warehouseId: req.params.warehouseId as string,
    };
    return this.adjustInventory(req, res, next);
  }

  /**
   * Alias for legacy GET /inventory/:productId/:warehouseId
   *
   * NOTE: this used to be named `getInventory`, identical to the primary
   * paginated-listing method above — a duplicate method name in the same
   * class, which silently shadowed the real `GET /inventory` handler (the
   * last definition wins in a JS/TS class). That broke the main Inventory
   * page app-wide. Renamed here, and the route wired to it below.
   */
  async getInventoryByProductWarehouseParams(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const productId = req.params.productId as string;
      const warehouseId = req.params.warehouseId as string;
      const result = await this.service.getInventoryByProductAndWarehouse(
        productId,
        warehouseId,
      );
      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }
}
