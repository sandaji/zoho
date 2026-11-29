// backend/src/modules/customers/customers.routes.ts
import { Router } from "express";
import { CustomersController } from "./customers.controller";
import { authMiddleware } from '@core/middleware/auth';
import { requirePermission, hasAnyPermission } from "../../middleware/rbac.middleware";

const router = Router();

// All routes require authentication
router.use(authMiddleware);

// RBAC: Administrators, branch managers, and sales reps can access customers.
// Quick search for POS (before :id route to avoid conflict)
router.get(
  "/search",
  hasAnyPermission(['sales.customer.view', 'sales.customer.manage']),
  CustomersController.search
);

router.get(
  "/salesmen",
  hasAnyPermission(['sales.customer.view', 'sales.customer.manage']),
  CustomersController.salesmen
);
router.post(
  "/assign-salesman",
  hasAnyPermission(['sales.customer.manage']),
  CustomersController.assignSalesman
);
router.get(
  "/:id/statement",
  hasAnyPermission(['sales.customer.view', 'sales.customer.manage']),
  CustomersController.statement
);
router.get(
  "/:id/statement.csv",
  hasAnyPermission(['sales.customer.view', 'sales.customer.manage']),
  CustomersController.statementCsv
);

// CRUD routes with specific RBAC requirements
router.post(
  "/",
  hasAnyPermission(['sales.customer.manage']),
  CustomersController.create
);

router.get(
  "/",
  hasAnyPermission(['sales.customer.view', 'sales.customer.manage']),
  CustomersController.findAll
);

router.get(
  "/:id",
  hasAnyPermission(['sales.customer.view', 'sales.customer.manage']),
  CustomersController.findById
);

router.put(
  "/:id",
  hasAnyPermission(['sales.customer.manage']),
  CustomersController.update
);

router.delete(
  "/:id",
  hasAnyPermission(['sales.customer.manage']),
  CustomersController.delete
);

export default router;
