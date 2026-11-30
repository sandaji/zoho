/**
 * Navigation badges
 * GET /v1/navigation/stats
 *
 * The small counts shown next to sidebar items (low stock, pending deliveries).
 * Unlike /v1/admin/stats this needs no admin permission: each count is returned
 * only to people who hold a permission that lets them act on it.
 *
 * The underlying counts are company-wide, so they are sent only to people who
 * can see every branch (head-office roles, and admins who have not switched to
 * a single branch). Branch-limited users get no badge rather than a number that
 * would not match what their screens show.
 */

import { Router, Request, Response, NextFunction } from "express";
import { authMiddleware } from "@core/middleware/auth";
import { userHasCrossBranchAccess } from "@core/database/db";
import { hasAdminRole } from "@core/utils/role.helper";
import { PermissionService } from "../auth/services/permission.service";
import { inventoryRepository } from "../../repositories/inventory.repository";
import { purchasingRepository } from "../../repositories/purchasing.repository";

const router = Router();

const LOW_STOCK_PERMISSIONS = [
  "inventory.product.view",
  "inventory.product.manage",
  "inventory.stock.adjust",
  "inventory.count.view",
  "admin.branch.manage",
];

const PENDING_DELIVERY_PERMISSIONS = [
  "sales.order.view_all",
  "sales.order.manage",
  "admin.branch.manage",
];

router.get(
  "/stats",
  authMiddleware,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user;
      if (!user) {
        res.status(401).json({ success: false, error: "User not authenticated" });
        return;
      }

      const isAdmin = hasAdminRole(user);
      const permissions = isAdmin
        ? []
        : await PermissionService.getUserPermissions(user.userId);
      const can = (codes: string[]) =>
        isAdmin || codes.some((code) => permissions.includes(code));

      const seesAllBranches = isAdmin
        ? !user.branchId
        : await userHasCrossBranchAccess(user.userId);

      const data: { lowStockItems?: number; pendingDeliveries?: number } = {};

      if (seesAllBranches) {
        const [lowStockItems, pendingDeliveries] = await Promise.all([
          can(LOW_STOCK_PERMISSIONS)
            ? inventoryRepository.getLowStockItemsCount()
            : undefined,
          can(PENDING_DELIVERY_PERMISSIONS)
            ? purchasingRepository.getPendingDeliveriesCount()
            : undefined,
        ]);
        if (lowStockItems !== undefined) data.lowStockItems = lowStockItems;
        if (pendingDeliveries !== undefined) data.pendingDeliveries = pendingDeliveries;
      }

      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
