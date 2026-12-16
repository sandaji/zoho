/**
 * POSController - POS Operations using SalesDocument Model
 *
 * This controller handles point-of-sale operations using the modern SalesDocument model.
 * The legacy Sales model has been removed.
 *
 * All operations now use SalesService for unified sales document management.
 */

import { Request, Response, NextFunction } from "express";
import { PosService } from "../services";
import { SalesService } from "../services/sales.service";
import { DocumentService } from "@shared/document.service";
import { prisma, userHasCrossBranchAccess } from "@core/database/db";
import {
  CreateSalesDTO,
  UpdateSalesDTO,
  SalesListQueryDTO,
  DailySummaryDTO,
  ProductSearchDTO,
  ApproveDiscountDTO,
} from "../dtos";
import { validationError, AppError, ErrorCode } from "@core/errors/errors";
import { logger } from "@core/utils/logger";
import { createPosSaleSchema, previewPosSaleSchema } from "../pos-sale.validation";
import { hasAdminRole } from "@core/utils/role.helper";
import workflow from "../../workflow/workflow.service";
import { PermissionService } from "../../auth/services/permission.service";

export class POSController {
  private posService = new PosService();

  /**
   * POST /pos/products/search
   * Search product by SKU or barcode
   *
   * Status: ✅ No migration needed (product search is model-agnostic)
   */
  async searchProduct(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const dto: ProductSearchDTO = req.body;

      if (!dto.search) {
        throw validationError("Search term is required");
      }

      const authUser = req.user;
      if (!authUser) {
        throw new AppError(ErrorCode.UNAUTHORIZED, 401, "Not authenticated");
      }

      const isAdmin = hasAdminRole(authUser);
      const canViewAllBranches =
        isAdmin || (await userHasCrossBranchAccess(authUser.userId));
      const requestedBranchId = dto.branchId?.trim() || undefined;

      if (dto.combinedStock && !canViewAllBranches) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "Company-wide stock search requires cross-branch access",
        );
      }

      if (
        !canViewAllBranches &&
        requestedBranchId &&
        requestedBranchId !== authUser.branchId
      ) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "You can only search stock in your own branch",
        );
      }

      const scopedDto: ProductSearchDTO = {
        ...dto,
        branchId: canViewAllBranches
          ? requestedBranchId || authUser.branchId || undefined
          : authUser.branchId || undefined,
        combinedStock: dto.combinedStock === true && canViewAllBranches,
      };

      if (!scopedDto.combinedStock && !scopedDto.branchId) {
        throw validationError("Select a branch before searching stock");
      }

      const result = await this.posService.searchProduct(scopedDto);

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /pos/sales
   * Create new sales order using SalesDocument model
   *
   * Status: ✅ FULL MIGRATION COMPLETE
   */
  async createSales(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const parsed = createPosSaleSchema.safeParse(req.body);
      if (!parsed.success) {
        const first = parsed.error.issues[0];
        const where = first?.path?.length ? `${first.path.join(".")}: ` : "";
        throw validationError(`${where}${first?.message ?? "Invalid sale"}`);
      }
      const dto = parsed.data;
      const idempotencyKey = req.headers["idempotency-key"] as string | undefined;

      // Identity comes from the token, never from the body.
      const authUser = req.user;
      if (!authUser) {
        throw new AppError(ErrorCode.UNAUTHORIZED, 401, "Not authenticated");
      }
      const isAdmin = hasAdminRole(authUser);
      const userId = authUser.userId;
      const branchId = isAdmin
        ? dto.branchId || authUser.branchId
        : authUser.branchId;
      if (!branchId) {
        throw validationError("No branch is assigned to this user");
      }
      if (!isAdmin && dto.branchId && dto.branchId !== authUser.branchId) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "You can only sell from your own branch",
        );
      }

      // Manual discounts (on a line or on the whole order) need an approved request unless the
      // user may price freely. A retry of a sale that already went through skips this: the first
      // attempt used up its approvals.
      const alreadySold = idempotencyKey
        ? await prisma.salesDocument.findFirst({
            where: { idempotencyKey, branchId, createdById: userId },
            select: { id: true },
          })
        : null;
      let discountApprovals: string[] = [];
      if (!alreadySold) {
        const rawIds = (req.body as any)?.priceOverrideApprovalIds;
        const approvalIds: string[] = Array.isArray(rawIds)
          ? rawIds.filter((x: unknown): x is string => typeof x === "string")
          : [];
        const perms = await PermissionService.getUserPermissions(userId);
        const pricesFreely = isAdmin ? [...perms, "sales.price.override"] : perms;
        const lineApprovals = await workflow.checkPriceOverrides(
          userId,
          pricesFreely,
          dto.items
            .filter((i) => (i.discount ?? 0) > 0)
            .map((i) => ({ productId: i.productId, quantity: i.quantity, discount: i.discount })),
          approvalIds,
        );
        const orderApprovals = await workflow.checkOrderDiscount(userId, pricesFreely, dto.discount || 0, approvalIds);
        discountApprovals = [...lineApprovals, ...orderApprovals];
      }

      // Create using SalesDocument model with idempotency support
      const newSaleDocument = await SalesService.createPOSSale({
        branchId,
        userId,
        items: dto.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          discount: item.discount,
        })),
        paymentMethod: dto.payment_method,
        amountPaid: dto.amount_paid ?? 0,
        paymentReference: dto.payment_reference,
        paymentConfirmed: dto.payment_confirmed,
        notes: dto.notes ?? undefined,
        customerId: dto.customerId ?? undefined,
        idempotencyKey,
        discount: dto.discount || 0,
        requireSession: !isAdmin,
        expectedTotal: dto.expected_total,
      });

      if (discountApprovals.length) {
        await workflow
          .consumePriceOverrides(discountApprovals, userId, String(newSaleDocument.documentId))
          .catch((e) => logger.error({ err: e }, "Could not mark discount approval as used"));
      }

      // Fetch branch details for receipt header
      const branch = await prisma.branch.findUnique({
        where: { id: branchId },
        select: {
          id: true,
          name: true,
          address: true,
          phone: true,
          city: true,
        },
      });

      // Transform to response format
      const response = {
        id: newSaleDocument.id,
        invoice_no: newSaleDocument.documentId,
        status: "confirmed",
        payment_method: dto.payment_method,
        branchId,
        branch: branch
          ? {
              id: branch.id,
              name: branch.name,
              address: branch.address,
              phone: branch.phone,
              city: branch.city,
            }
          : null,
        userId,
        subtotal: newSaleDocument.subtotal,
        total_amount: newSaleDocument.subtotal,
        discount: newSaleDocument.discount,
        tax: newSaleDocument.tax,
        grand_total: newSaleDocument.total,
        amount_paid: newSaleDocument.paidAmount,
        change: newSaleDocument.change,
        sales_items: newSaleDocument.items.map((item: any) => ({
          id: item.id,
          productId: item.productId,
          quantity: item.quantity,
          unit_price: item.unitPrice,
          tax_rate: item.taxRate,
          discount: item.discount,
          discount_percent: 0,
          subtotal: item.subtotal,
          tax_amount: item.taxAmount,
          amount: item.total,
        })),
        created_date: newSaleDocument.createdAt.toISOString(),
      };

      logger.info(
        {
          saleDocumentId: newSaleDocument.id,
          invoice_no: newSaleDocument.documentId,
          branchId,
        },
        "POS sale created using SalesDocument model",
      );

      res.status(201).json({
        success: true,
        data: response,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /pos/sales/preview
   * What a sale would come to (price, VAT, promotions, total), without saving
   * anything. Uses the same pricing code as POST /pos/sales, so the till shows
   * the figure the customer will actually be charged.
   */
  async previewSales(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const parsed = previewPosSaleSchema.safeParse(req.body);
      if (!parsed.success) {
        const first = parsed.error.issues[0];
        const where = first?.path?.length ? `${first.path.join(".")}: ` : "";
        throw validationError(`${where}${first?.message ?? "Invalid sale"}`);
      }
      const dto = parsed.data;

      const authUser = req.user;
      if (!authUser) {
        throw new AppError(ErrorCode.UNAUTHORIZED, 401, "Not authenticated");
      }
      const isAdmin = hasAdminRole(authUser);
      const branchId = isAdmin
        ? dto.branchId || authUser.branchId
        : authUser.branchId;
      if (!branchId) {
        throw validationError("No branch is assigned to this user");
      }
      if (!isAdmin && dto.branchId && dto.branchId !== authUser.branchId) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "You can only price sales for your own branch",
        );
      }

      const preview = await SalesService.previewPOSSale({
        branchId,
        items: dto.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          discount: item.discount,
        })),
        discount: dto.discount || 0,
      });

      res.json({ success: true, data: preview });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /pos/sales/:id
   * Get sales by ID from SalesDocument model
   *
   * Status: ✅ FULL MIGRATION COMPLETE
   */
  async getSalesById(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const { id } = req.params as { id: string };

      if (!id) {
        throw validationError("ID is required");
      }

      // Read from SalesDocument model
      const document = await SalesService.getPOSSaleById(id as string);

      res.json({
        success: true,
        data: document,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /pos/sales
   * List sales with filtering from SalesDocument model
   *
   * Status: ✅ FULL MIGRATION COMPLETE
   */
  async listSales(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const query: SalesListQueryDTO = req.query as any;

      // Get from SalesDocument model only
      const sales = await SalesService.getPOSSales({
        branchId: query.branchId,
        startDate: query.startDate,
        endDate: (query as any).endDate,
        paymentMethod: query.payment_method || undefined,
        status: (query as any).status || undefined,
        limit: query.limit || 50,
        offset: ((query.page || 1) - 1) * (query.limit || 50),
      });

      res.json({
        success: true,
        data: sales,
        pagination: {
          total: sales.length,
          page: query.page || 1,
          limit: query.limit || 20,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /pos/sales/:id
   * Update sales order
   *
   * Status: ✅ MIGRATED TO SalesService
   */
  async updateSales(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const { id } = req.params as { id: string };
      const dto: UpdateSalesDTO = req.body;

      if (!id) {
        throw validationError("ID is required");
      }

      const result = await SalesService.updateDocument(id, {
        status: dto.status as any,
        notes: dto.notes,
        discount: dto.discount,
      });

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /pos/sales/daily-summary
   * Get daily summary for a branch
   *
   * Status: ✅ MIGRATED TO SalesService
   */
  async getDailySummary(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const result = await SalesService.getDailySummary({
        branchId: req.query.branchId as string,
        date: req.query.date as string,
      });

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /pos/sales/:id/receipt
   * Generate receipt for a sale
   *
   * Status: ✅ MIGRATED TO SalesService
   */
  async getReceipt(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const { id } = req.params as { id: string };

      if (!id) {
        throw validationError("Sale ID is required");
      }

      const result = await DocumentService.generateReceipt(id);

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /pos/discount/approve
   * Manager approval for discounts > 10%
   *
   * Status: ✅ MIGRATED TO SalesService
   */
  async approveDiscount(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const dto: ApproveDiscountDTO = req.body;

      if (!dto.salesId || !dto.managerId || !dto.managerPassword) {
        throw validationError(
          "Missing required fields: salesId, managerId, managerPassword",
        );
      }

      await SalesService.approveDiscount(
        dto.salesId,
        dto.managerId,
        dto.managerPassword,
      );

      res.json({
        success: true,
        message: "Discount approved successfully",
      });
    } catch (error) {
      next(error);
    }
  }
}
