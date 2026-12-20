import { Request, Response, NextFunction } from "express";
import { inventoryRepository } from "../../repositories/inventory.repository";
import { purchasingRepository } from "../../repositories/purchasing.repository";
import { StatCardBuilder } from "../../utils/stat-card.builder";
import * as bcrypt from "bcrypt";
import { prisma } from "@/core/database/db";
import { logger } from "@/core/utils/logger";
import { CodeGeneratorService } from "@/shared/code-generator.service";
import { financeAnalytics } from "../finance/services/finance-analytics.service";

type BranchSummary = {
  id: string;
  name: string;
  code: string;
  city: string;
};

type BranchSalesSummary = {
  branchId: string;
  _sum: {
    total: number | null;
    subtotal: number | null;
    tax: number | null;
    discount: number | null;
  };
  _count: { id: number };
};

type BranchBreakdown = {
  branch: BranchSummary;
  revenue: number;
  subtotal: number;
  tax: number;
  discount: number;
  orderCount: number;
};

type TransferSummary = { status: string };

/**
 * Controller for admin-related operations.
 */
export class AdminController {
  /**
   * Gets high-level statistics for the admin dashboard using repositories and StatCardBuilder.
   */
  async getStats(_req: Request, res: Response, next: NextFunction) {
    try {
      const [
        total_branches,
        total_warehouses,
        total_users,
        total_products,
        pending_deliveries,
        low_stock_items,
      ] = await Promise.all([
        prisma.branch.count({ where: { isActive: true } }),
        inventoryRepository.getWarehousesCount(),
        prisma.user.count({ where: { isActive: true } }),
        inventoryRepository.getActiveProductsCount(),
        purchasingRepository.getPendingDeliveriesCount(),
        inventoryRepository.getLowStockItemsCount(),
      ]);

      const cards = {
        branches: StatCardBuilder.create("Total Branches", total_branches)
          .setColor("indigo")
          .build(),
        warehouses: StatCardBuilder.create("Total Warehouses", total_warehouses)
          .setColor("sky")
          .build(),
        users: StatCardBuilder.create("Active Users", total_users)
          .setColor("emerald")
          .build(),
        products: StatCardBuilder.create("Total Products", total_products)
          .setColor("violet")
          .build(),
        deliveries: StatCardBuilder.create(
          "Pending Deliveries",
          pending_deliveries,
        )
          .setColor("amber")
          .build(),
        lowStock: StatCardBuilder.create("Low Stock Items", low_stock_items)
          .setColor("rose")
          .build(),
      };

      res.status(200).json({
        total_branches,
        total_warehouses,
        total_users,
        total_products,
        pending_deliveries,
        low_stock_items,
        cards,
      });
    } catch (error) {
      logger.error(error as Error, "Error in getStats");
      next(error);
    }
  }

  // --- Placeholder methods based on routes/index.ts ---
  // In a real scenario, these would have full implementations.

  async listBranches(_req: Request, res: Response, next: NextFunction) {
    try {
      const branches = await prisma.branch.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
      });
      res.json({
        success: true,
        data: { branches },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Create a new branch. `code` must be unique (it's used as the branch's
   * document-sequence/reporting key elsewhere in the app).
   */
  async createBranch(req: Request, res: Response, next: NextFunction) {
    try {
      const { code, name, city, address, phone } = req.body;

      if (!code || !name || !city) {
        res.status(400).json({
          success: false,
          error: "code, name and city are required",
        });
        return;
      }

      const existing = await prisma.branch.findUnique({ where: { code } });
      if (existing) {
        res.status(409).json({
          success: false,
          error: `A branch with code "${code}" already exists`,
        });
        return;
      }

      const branch = await prisma.branch.create({
        data: {
          code,
          name,
          city,
          address: address || null,
          phone: phone || null,
        },
      });

      res.status(201).json({ success: true, data: branch });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Update an existing branch's details, or toggle isActive.
   */
  async updateBranch(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const { name, city, address, phone, isActive } = req.body;

      const existing = await prisma.branch.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ success: false, error: "Branch not found" });
        return;
      }

      const branch = await prisma.branch.update({
        where: { id },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(city !== undefined ? { city } : {}),
          ...(address !== undefined ? { address } : {}),
          ...(phone !== undefined ? { phone } : {}),
          ...(isActive !== undefined ? { isActive } : {}),
        },
      });

      res.status(200).json({ success: true, data: branch });
    } catch (error) {
      next(error);
    }
  }

  async listWarehouses(req: Request, res: Response, next: NextFunction) {
    try {
      const { branchId } = req.query;
      const warehouses = await prisma.warehouse.findMany({
        where: {
          isActive: true,
          ...(branchId ? { branchId: branchId as string } : {}),
        },
        include: { branch: { select: { name: true } } },
        orderBy: { name: "asc" },
      });
      res.json({
        success: true,
        data: warehouses,
      });
    } catch (error) {
      next(error);
    }
  }

  async listUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const { role, branchId, includeDrivers } = req.query;
      const roleStr = Array.isArray(role)
        ? (role[0] as string)
        : (role as string | undefined);
      const branchIdStr = Array.isArray(branchId)
        ? (branchId[0] as string)
        : (branchId as string | undefined);
      // ?includeDrivers=true → also return employees whose role is "driver" even
      // if they have no system login. Used by the transfer dispatch dialog:
      // a driver is assigned to a dispatch, he doesn't need to sign in.
      const includeDriversFlag = includeDrivers === "true";

      const users = await prisma.user.findMany({
        where: {
          isActive: true,
          // Only system users by default
          ...(includeDriversFlag
            ? {
                OR: [
                  { hasSystemAccess: true },
                  { role: { equals: "driver", mode: "insensitive" as const } },
                ],
              }
            : { hasSystemAccess: true }),
          ...(roleStr ? { role: roleStr } : {}),
          ...(branchIdStr ? { branchId: branchIdStr } : {}),
        },
        select: {
          id: true,
          email: true,
          name: true,
          phone: true,
          role: true,
          branchId: true,
          branch: { select: { name: true, code: true } },
          isActive: true,
          hasSystemAccess: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { name: "asc" },
      });
      res.json({
        success: true,
        data: users,
      });
    } catch (error) {
      next(error);
    }
  }

  // --- New Methods for System Access ---

  async listEligibleEmployees(req: Request, res: Response, next: NextFunction) {
    try {
      // Returns active employees who do NOT have system access yet
      const employees = await prisma.user.findMany({
        where: {
          isActive: true,
          hasSystemAccess: false,
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          branchId: true,
        },
        orderBy: { name: "asc" },
      });
      res.json({
        success: true,
        data: employees,
      });
    } catch (error) {
      next(error);
    }
  }

  async grantSystemAccess(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const id = req.params.id as string;
      const { password, role } = req.body;

      if (!password || !role) {
        res
          .status(400)
          .json({ error: "Password and Role are required to grant access." });
        return;
      }

      // Ensure the user exists and doesn't already have access
      const employee = await prisma.user.findUnique({ where: { id } });
      if (!employee) {
        res.status(404).json({ error: "Employee not found." });
        return;
      }
      if (employee.hasSystemAccess) {
        res
          .status(400)
          .json({ error: "This employee already has system access." });
        return;
      }

      // Hash the real password
      const passwordHash = await bcrypt.hash(password, 10);

      const updatedUser = await prisma.user.update({
        where: { id },
        data: {
          hasSystemAccess: true,
          // Prisma field is passwordHash (mapped to the "password" column)
          passwordHash,
          role,
        },
        select: {
          id: true,
          email: true,
          name: true,
          phone: true,
          role: true,
          branchId: true,
          branch: { select: { name: true, code: true } },
          isActive: true,
          hasSystemAccess: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      res.status(200).json({
        success: true,
        data: updatedUser,
        message: "System access granted successfully.",
      });
    } catch (error) {
      next(error);
    }
  }

  async listProducts(_req: Request, res: Response, next: NextFunction) {
    try {
      const products = await prisma.product.findMany({
        where: { isActive: true },
        include: {
          branchInventory: true,
        },
        orderBy: { name: "asc" },
      });

      // Aggregate quantities across branches for global admin view
      const mappedProducts = products.map((p: any) => {
        const quantity =
          p.branchInventory?.reduce(
            (sum: number, inv: any) => sum + (inv.quantity || 0),
            0,
          ) || 0;
        // Use the highest reorder level found among branches as the global reference
        const reorder_level =
          p.branchInventory?.reduce(
            (max: number, inv: any) => Math.max(max, inv.reorder_level || 10),
            0,
          ) || 10;

        return {
          ...p,
          quantity,
          reorder_level,
        };
      });

      res.json({
        success: true,
        data: mappedProducts,
      });
    } catch (error) {
      next(error);
    }
  }

  async listDeliveries(_req: Request, res: Response, next: NextFunction) {
    try {
      const deliveries = (await prisma.delivery.findMany({
        include: {
          truck: { select: { registration: true } },
          driver: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      })) as any[];
      res.json({
        success: true,
        data: deliveries,
      });
    } catch (error) {
      next(error);
    }
  }
  async listFinanceTransactions(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const { branchId, type, limit = "50" } = req.query;
      // FinanceTransaction has no direct branchId — join via Payroll→User→Branch if needed
      const transactions = await prisma.financeTransaction.findMany({
        where: {
          ...(type ? { type: type as any } : {}),
        },
        include: {
          payroll: { include: { user: { select: { branchId: true } } } },
        },
        orderBy: { createdAt: "desc" },
        take: Math.min(parseInt(limit as string), 200),
      });
      res.json({ success: true, data: transactions });
    } catch (error) {
      next(error);
    }
  }

  async listPayroll(req: Request, res: Response, next: NextFunction) {
    try {
      const { branchId, status } = req.query;
      const branchFilter = req.authorizedBranchIds?.length
        ? { in: req.authorizedBranchIds }
        : branchId
          ? (branchId as string)
          : undefined;
      const payrolls = await prisma.payroll.findMany({
        where: {
          ...(status ? { status: status as any } : {}),
          ...(branchFilter ? { user: { branchId: branchFilter } } : {}),
        },
        include: {
          user: {
            select: { id: true, name: true, email: true, branchId: true },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      res.json({ success: true, data: payrolls });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Global financials aggregator.
   *
   * Revenue is the sum of paid / partially paid / closed invoices across
   * branches (VAT-inclusive). Internal stock transfers move stock between our
   * own warehouses and never generate invoices, so there is nothing to deduct
   * from revenue — `internal_transfers` is only a count of received transfers.
   * Expenses come from the general ledger (same source as the finance
   * dashboard) so Net Profit includes payroll and anything posted to the GL.
   */
  async getGlobalFinancials(req: Request, res: Response, next: NextFunction) {
    try {
      const { branchId, period = "30" } = req.query;
      const days = Math.min(parseInt(period as string) || 30, 365);
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

      const branchFilter =
        branchId && branchId !== "all" ? { branchId: branchId as string } : {};

      // Aggregate sales per branch from SalesDocument (INVOICE + PAID/PARTIALLY_PAID only)
      const [branchSales, internalTransferTotal, branches] = await Promise.all([
        prisma.salesDocument.groupBy({
          by: ["branchId"],
          where: {
            type: "INVOICE",
            status: { in: ["PAID", "PARTIALLY_PAID", "CLOSED"] },
            issueDate: { gte: since },
            ...branchFilter,
          },
          _sum: { total: true, tax: true, discount: true, subtotal: true },
          _count: { id: true },
        }),
        // Internal transfers — stock movements classified as TRANSFER_OUT to prevent double-count
        prisma.stockTransfer.aggregate({
          where: {
            status: "RECEIVED",
            createdAt: { gte: since },
          },
          _count: { id: true },
        }),
        prisma.branch.findMany({
          where: { isActive: true },
          select: { id: true, name: true, code: true, city: true },
        }),
      ]);

      // Build branch-keyed map
      const branchMap = Object.fromEntries(
        (branches as BranchSummary[]).map((b: BranchSummary) => [b.id, b]),
      ) as Record<string, BranchSummary>;

      const branchBreakdown: BranchBreakdown[] = (
        branchSales as BranchSalesSummary[]
      ).map((s: BranchSalesSummary) => ({
        branch: branchMap[s.branchId] || {
          id: s.branchId,
          name: "Unknown",
          code: "-",
          city: "-",
        },
        revenue: s._sum.total || 0,
        subtotal: s._sum.subtotal || 0,
        tax: s._sum.tax || 0,
        discount: s._sum.discount || 0,
        orderCount: s._count.id,
      }));

      const grossRevenue = branchBreakdown.reduce(
        (a: number, b: BranchBreakdown) => a + b.revenue,
        0,
      );
      const totalTax = branchBreakdown.reduce(
        (a: number, b: BranchBreakdown) => a + b.tax,
        0,
      );
      const totalDiscount = branchBreakdown.reduce(
        (a: number, b: BranchBreakdown) => a + b.discount,
        0,
      );
      const totalOrders = branchBreakdown.reduce(
        (a: number, b: BranchBreakdown) => a + b.orderCount,
        0,
      );
      const internalTransfers = internalTransferTotal._count.id;

      // Expenses: GL first (honours the branch filter), falling back to the
      // legacy FinanceTransaction table if the ledger query fails.
      let totalExpenses = 0;
      try {
        const gl = await financeAnalytics.getFinancialSummary(
          { startDate: since, endDate: new Date() },
          branchId && branchId !== "all" ? (branchId as string) : undefined,
        );
        totalExpenses = gl.expenses;
      } catch (glError) {
        logger.warn(
          { error: glError },
          "GL expense lookup failed; falling back to FinanceTransaction",
        );
        const expenses = await prisma.financeTransaction.aggregate({
          where: { type: "expense", createdAt: { gte: since } },
          _sum: { amount: true },
        });
        totalExpenses = expenses._sum.amount || 0;
      }

      res.json({
        success: true,
        data: {
          period_days: days,
          gross_revenue: grossRevenue,
          net_global_revenue: grossRevenue, // kept for API compatibility; equals gross_revenue
          total_tax: totalTax,
          total_discount: totalDiscount,
          total_expenses: totalExpenses,
          net_profit: grossRevenue - totalExpenses,
          total_orders: totalOrders,
          internal_transfers: internalTransfers,
          branch_breakdown: branchBreakdown,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Inter-Branch Transfer monitor — transfers still in flight or needing
   * attention (not yet RECEIVED/CANCELLED/DRAFT).
   *
   * Previously filtered on TransferStatus values ('PENDING', 'IN_TRANSIT',
   * 'PENDING_RECEIPT') that don't exist in the real TransferStatus enum
   * (DRAFT/PENDING_APPROVAL/APPROVED/DISPATCHED/PARTIALLY_RECEIVED/
   * RECEIVED/CANCELLED/DISCREPANCY), and included a `targetWarehouse`
   * relation that doesn't exist on StockTransfer (the real relation is
   * `destinationWarehouse`) — this endpoint would throw on every call.
   */
  async getIBTMonitor(req: Request, res: Response, next: NextFunction) {
    try {
      const transferRefs = await prisma.stockTransfer.findMany({
        where: {
          status: {
            in: [
              "PENDING_APPROVAL",
              "APPROVED",
              "DISPATCHED",
              "PARTIALLY_RECEIVED",
              "DISCREPANCY",
            ],
          },
        },
        select: { id: true, status: true },
        orderBy: { createdAt: "desc" },
        take: 50,
      });

      if (transferRefs.length === 0) {
        res.json({
          success: true,
          data: {
            summary: {
              pending_approval: 0,
              approved: 0,
              in_transit: 0,
              partially_received: 0,
              discrepancy: 0,
            },
            transfers: [],
          },
        });
        return;
      }

      const transfers = await prisma.stockTransfer.findMany({
        where: { id: { in: transferRefs.map((t) => t.id) } },
        include: {
          sourceWarehouse: {
            include: {
              branch: { select: { id: true, name: true, code: true } },
            },
          },
          destinationWarehouse: {
            include: {
              branch: { select: { id: true, name: true, code: true } },
            },
          },
          items: {
            include: {
              product: { select: { id: true, name: true, sku: true } },
            },
          },
          createdBy: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
      });

      const summary = {
        pending_approval: transfers.filter(
          (t: TransferSummary) => t.status === "PENDING_APPROVAL",
        ).length,
        approved: transfers.filter(
          (t: TransferSummary) => t.status === "APPROVED",
        ).length,
        in_transit: transfers.filter(
          (t: TransferSummary) => t.status === "DISPATCHED",
        ).length,
        partially_received: transfers.filter(
          (t: TransferSummary) => t.status === "PARTIALLY_RECEIVED",
        ).length,
        discrepancy: transfers.filter(
          (t: TransferSummary) => t.status === "DISCREPANCY",
        ).length,
      };

      res.json({ success: true, data: { summary, transfers } });
    } catch (error) {
      next(error);
    }
  }

  /**
   * System health snapshot — sessions, deliveries, low stock, pending approvals
   */
  async getSystemHealth(req: Request, res: Response, next: NextFunction) {
    try {
      const [
        openSessions,
        pendingDeliveries,
        lowStockItems,
        pendingApprovals,
        activeUsers,
        activeBranches,
      ] = await Promise.all([
        prisma.cashierSession.count({ where: { status: "OPEN" } }),
        prisma.delivery.count({
          where: { status: { in: ["pending", "assigned", "in_transit"] } },
        }),
        prisma.branchInventory.count({ where: { status: "low_stock" } }),
        prisma.approvalRequest.count({ where: { status: "PENDING" } }),
        prisma.user.count({ where: { isActive: true, hasSystemAccess: true } }),
        prisma.branch.count({ where: { isActive: true } }),
      ]);

      // Compute overall health score (0–100)
      const healthScore = Math.max(
        0,
        100 -
          (pendingDeliveries > 10 ? 15 : pendingDeliveries > 5 ? 8 : 0) -
          (lowStockItems > 20 ? 20 : lowStockItems > 10 ? 10 : 0) -
          (pendingApprovals > 5 ? 10 : 0),
      );

      res.json({
        success: true,
        data: {
          health_score: healthScore,
          open_sessions: openSessions,
          pending_deliveries: pendingDeliveries,
          low_stock_items: lowStockItems,
          pending_approvals: pendingApprovals,
          active_users: activeUsers,
          active_branches: activeBranches,
          api_status: "operational",
          checked_at: new Date().toISOString(),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get the current customer code setting (2-letter prefix + next number preview).
   */
  async getCustomerCodeSetting(
    _req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const setting = await CodeGeneratorService.getCustomerCodeSetting();
      res.json({
        success: true,
        data: {
          prefix: setting.prefix,
          nextCode: `${setting.prefix}${String(setting.nextNumber).padStart(6, "0")}`,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Admin sets/changes the 2-letter customer code prefix.
   * Body: { prefix: "AB" }
   */
  async updateCustomerCodePrefix(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const { prefix } = req.body;
      const setting = await CodeGeneratorService.setCustomerCodePrefix(prefix);
      res.json({
        success: true,
        data: {
          prefix: setting.prefix,
          nextCode: `${setting.prefix}${String(setting.nextNumber).padStart(6, "0")}`,
        },
        message: "Customer code prefix updated",
      });
    } catch (error) {
      next(error);
    }
  }
}
