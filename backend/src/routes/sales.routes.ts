// backend/src/modules/sales/sales.routes.ts
import { Router, Request, Response, NextFunction } from "express";
import { SalesController } from "../modules/pos/controllers/sales.controller";
import { PDFController } from "../modules/pos/controllers/pdf.controller";
import { authMiddleware } from "@core/middleware/auth";
import { requirePermission, hasAnyPermission } from "../middleware/rbac.middleware";
import { PrefixedDocumentController } from "../modules/pos/controllers/prefixed-document.controller";
import { SalesPerformanceController } from "../modules/pos/controllers/sales-performance.controller";
import { PermissionService } from "../modules/auth/services/permission.service";
import { AppError, ErrorCode } from "@core/errors/errors";
import { hasAdminRole } from "@core/utils/role.helper";
import { TokenPayload } from "../types";

const router = Router();

// No sales route is guarded by the fiscal period. A customer is always served, whatever the
// state of the books: if the ledger cannot be posted (no open period), the sale still goes
// through, the gap is logged as "LEDGER GAP", flagged on the finance dashboards and posted
// later with the backfill scripts (npm run backfill:sale-journals, backfill:payment-journals).

// Use authMiddleware (canonical) consistently across all routes
const authenticate = authMiddleware;
const prefixedCtrl = new PrefixedDocumentController();
const performanceCtrl = new SalesPerformanceController();

interface AuthenticatedSalesRequest extends Request {
  user?: TokenPayload;
  authorizedBranchIds?: string[];
  onlyOwnedRecords?: boolean;
}

const requireDocumentView = async (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  try {
    const authReq = req as AuthenticatedSalesRequest;
    if (!authReq.user) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 401, "User not authenticated");
    }

    if (hasAdminRole(authReq.user)) {
      return requirePermission("sales.order.view_all")(req, _res, next);
    }

    const permissions = await PermissionService.getUserPermissions(
      authReq.user.userId,
    );
    if (permissions.includes("sales.order.view_all")) {
      return requirePermission("sales.order.view_all")(req, _res, next);
    }

    if (
      !permissions.includes("sales.order.view_own") ||
      !authReq.user.branchId
    ) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        403,
        "Permission denied: sales.order.view_own",
        { requiredPermission: "sales.order.view_own" },
      );
    }

    authReq.onlyOwnedRecords = true;
    authReq.authorizedBranchIds = [authReq.user.branchId];
    next();
  } catch (error) {
    next(error);
  }
};

// Get available document types
router.get("/documents/types", authenticate, SalesController.getDocumentTypes);

router.post(
  "/documents",
  authenticate,
  requirePermission("sales.order.create"),
  SalesController.createDocument,
);

router.get(
  "/documents",
  authenticate,
  requireDocumentView,
  SalesController.listDocuments,
);

router.get(
  "/documents/:id",
  authenticate,
  requireDocumentView,
  SalesController.getDocumentById,
);

router.post(
  "/documents/:id/convert",
  authenticate,
  requirePermission("sales.order.manage"),
  SalesController.convertDocument,
);

// Edit a saved Draft/Quote's line items (full replace + recalculation)
router.patch(
  "/documents/:id/items",
  authenticate,
  requirePermission("sales.order.create"),
  SalesController.updateDocumentItems,
);

router.post(
  "/documents/:id/void",
  authenticate,
  requirePermission("sales.order.manage"),
  SalesController.voidDocument,
);

router.post(
  "/documents/:id/payments",
  authenticate,
  requirePermission("finance.payment.record"),
  SalesController.recordPayment,
);

// Credit notes
router.post(
  "/invoices/:invoiceId/credit-notes",
  authenticate,
  hasAnyPermission(["sales.order.manage", "sales.refund.request"]),
  SalesController.createCreditNote,
);

router.post(
  "/documents/:id/approve",
  authenticate,
  requirePermission("sales.order.manage"),
  SalesController.approveCreditNote,
);

// POS-specific routes
router.post(
  "/pos/sales",
  authenticate,
  requirePermission("sales.order.create"),
  SalesController.createPOSSale,
);

router.get(
  "/pos/sales",
  authenticate,
  requirePermission("sales.order.view_all"),
  SalesController.getPOSSales,
);

router.get(
  "/pos/sales/:id",
  authenticate,
  requirePermission("sales.order.view_all"),
  SalesController.getPOSSaleById,
);

// Park Sale Route
router.post(
  "/sales/park",
  authenticate,
  requirePermission("sales.order.create"),
  SalesController.parkSale,
);

// Hold Sale Route
router.post(
  "/sales/hold",
  authenticate,
  requirePermission("sales.order.create"),
  SalesController.holdSale,
);

// PDF Generation Routes
router.get(
  "/documents/:id/pdf",
  authenticate,
  requirePermission("sales.order.view_all"),
  PDFController.generatePDF,
);

router.get(
  "/documents/:id/preview",
  authenticate,
  requirePermission("sales.order.view_all"),
  PDFController.previewDocument,
);

// ── Prefixed document routes ──────────────────────────────────────────────────
// POST /sales-documents/invoices/prefixed — create invoice with user prefix numbering
router.post(
  "/invoices/prefixed",
  authenticate,
  requirePermission("sales.order.create"),
  (req, res, next) => prefixedCtrl.createPrefixedInvoice(req, res, next),
);

// POST /sales-documents/quotations/prefixed — create quotation with user prefix numbering
router.post(
  "/quotations/prefixed",
  authenticate,
  requirePermission("sales.order.create"),
  (req, res, next) => prefixedCtrl.createPrefixedQuotation(req, res, next),
);

// GET /sales-documents/invoices/prefixed/preview — preview next invoice ID without consuming it
router.get("/invoices/prefixed/preview", authenticate, (req, res, next) =>
  prefixedCtrl.previewNextId(req, res, next),
);

// PATCH /sales-documents/users/:userId/prefix — set/update a user's sales prefix
router.patch(
  "/users/:userId/prefix",
  authenticate,
  requirePermission("admin.user.manage"),
  (req, res, next) => prefixedCtrl.setUserPrefix(req, res, next),
);

// ── Sales performance analytics ───────────────────────────────────────────────
// GET /sales-documents/performance — aggregated stats by item, day, salesman
router.get(
  "/performance",
  authenticate,
  requirePermission("sales.order.view_all"),
  (req, res, next) => performanceCtrl.getSalesPerformance(req, res, next),
);

export default router;
