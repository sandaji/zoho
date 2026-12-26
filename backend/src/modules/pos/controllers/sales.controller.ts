// backend/src/modules/sales/sales.controller.ts
import { Request, Response, NextFunction } from "express";
import {
  createSalesDocumentSchema,
  listDocumentsQuerySchema,
  convertDocumentSchema,
  updateDocumentItemsSchema,
  createPOSSaleSchema,
  parkSaleSchema,
  holdSaleSchema,
} from "../sales.validation";
import { SalesDocumentStatus } from "../../../generated/enums";
import { SalesService } from "../services/sales.service";
import { AppError, ErrorCode } from "@core/errors/errors";
import { TokenPayload } from "../../../types";
import { RBACService } from "@core/middleware/rbac.service";
import workflow from "../../workflow/workflow.service";
import { logger } from "@core/utils/logger";
import { PermissionService } from "../../auth/services/permission.service";
import { hasAdminRole } from "@core/utils/role.helper";

interface AuthenticatedRequest extends Request {
  user?: TokenPayload;
  authorizedBranchIds?: string[];
  onlyOwnedRecords?: boolean;
}

/**
 * A salesman never creates an invoice directly: he saves a quotation or a draft, and the
 * invoice is made by converting it (after any payment confirmation or credit approval).
 * Cashiers, managers, finance and admins are not limited by this.
 */
function assertNotSalesmanOnly(user: unknown): void {
  const roles: string[] = ((user as any)?.roles as string[] | undefined) ?? [];
  const salesmanOnly =
    roles.includes("sales_rep") &&
    !hasAdminRole(user as any) &&
    !roles.some((r) =>
      ["cashier", "manager", "branch_manager", "sales_manager", "finance_manager", "branch_finance_manager", "accountant"].includes(r),
    );
  if (salesmanOnly) {
    throw new AppError(
      ErrorCode.FORBIDDEN,
      403,
      "Invoices are not created directly. Save a quotation or draft, then convert it to an invoice.",
    );
  }
}

/**
 * The SalesController handles the request/response cycle for sales document endpoints.
 * It validates incoming data and orchestrates calls to the SalesService.
 */
export class SalesController {
  /**
   * Get available document types
   */
  static async getDocumentTypes(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const documentTypes = [
        {
          value: "DRAFT",
          label: "Draft",
          description: "Temporary document that can be converted to invoice",
        },
        {
          value: "QUOTE",
          label: "Quote",
          description: "Price quotation for customer approval",
        },
        {
          value: "INVOICE",
          label: "Invoice",
          description: "Final sales document with payment tracking",
        },
        {
          value: "CREDIT_NOTE",
          label: "Credit Note",
          description: "Document for returns/refunds",
        },
      ];

      res.status(200).json({ success: true, data: documentTypes });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Create a new sales document (Draft, Quote, Invoice, Credit Note)
   */
  static async createDocument(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const input = createSalesDocumentSchema.parse(req.body);
      const authReq = req as AuthenticatedRequest;
      const userBranchId = authReq.user?.branchId;
      const userId = authReq.user?.userId;

      const branchId = userBranchId || (input as any).branchId;

      if (!branchId || !userId) {
        res
          .status(401)
          .json({ success: false, error: "User context required" });
        return;
      }

      if ((input.type as string) === "INVOICE") assertNotSalesmanOnly(authReq.user);

      // Record-level isolation: Ensure user can only create for authorized branches
      if (req.authorizedBranchIds && req.authorizedBranchIds.length > 0) {
        if (!req.authorizedBranchIds.includes(branchId)) {
          throw new AppError(
            ErrorCode.FORBIDDEN,
            403,
            "Cannot create document for an unauthorized branch",
          );
        }
      }

      // Transform input to match service expectations
      const serviceInput = {
        type: input.type as any,
        status: input.status as SalesDocumentStatus | undefined,
        customerId: input.customerId || undefined,
        discount: input.discount,
        paymentMethod: input.paymentMethod || undefined,
        issueDate: input.issueDate
          ? typeof input.issueDate === "string"
            ? new Date(input.issueDate)
            : input.issueDate
          : new Date(),
        dueDate: input.dueDate
          ? typeof input.dueDate === "string"
            ? new Date(input.dueDate)
            : input.dueDate
          : undefined,
        notes: input.notes,
        allowStockOverride: input.allowStockOverride,
        items: input.items.map((item) => ({
          productId: item.productId,
          description: item.description,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          taxRate: item.taxRate,
          discount: item.discount,
        })),
      };

      // Selling below the catalogue price needs an approved, unused price override
      // (or the sales.price.override permission).
      const rawIds = (req.body as any)?.priceOverrideApprovalIds;
      const overrideIds: string[] = Array.isArray(rawIds)
        ? rawIds.filter((x: unknown): x is string => typeof x === "string")
        : [];
      // A manual discount (on a line or the whole order) is a lower price and needs the same approval.
      const createPerms = await PermissionService.getUserPermissions(userId);
      const createPricesFreely = hasAdminRole(authReq.user as any) ? [...createPerms, "sales.price.override"] : createPerms;
      const overridesUsed = [
        ...(await workflow.checkPriceOverrides(
          userId,
          createPricesFreely,
          serviceInput.items.map((i) => ({
            productId: i.productId,
            unitPrice: Number(i.unitPrice),
            quantity: Number(i.quantity),
            discount: Number(i.discount || 0),
          })),
          overrideIds,
        )),
        ...(await workflow.checkOrderDiscount(userId, createPricesFreely, Number(input.discount || 0), overrideIds)),
      ];

      const document = await SalesService.createDocument(
        serviceInput,
        branchId,
        userId,
      );
      if (overridesUsed.length) {
        await workflow
          .consumePriceOverrides(overridesUsed, userId, String((document as any).documentId ?? (document as any).id))
          .catch((e) => logger.error({ err: e }, "Could not mark price override as used"));
      }
      res.status(201).json({ success: true, data: document });
    } catch (error) {
      next(error);
    }
  }

  /**
   * List all sales documents with optional filters
   */
  static async listDocuments(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const query = listDocumentsQuerySchema.parse(req.query);
      const authReq = req as AuthenticatedRequest;
      const userBranchId = authReq.user?.branchId;
      const salespersonId = authReq.user?.userId;

      let branchIdFilter = query.branchId || userBranchId;

      // Record-level isolation: Enforce authorized branches
      if (
        authReq.authorizedBranchIds &&
        authReq.authorizedBranchIds.length > 0
      ) {
        // If they requested a specific branch, check if it's authorized
        if (
          query.branchId &&
          !authReq.authorizedBranchIds.includes(query.branchId)
        ) {
          throw new AppError(
            ErrorCode.FORBIDDEN,
            403,
            "Unauthorized branch access",
          );
        }
        // Force the filter to be restricted to authorized branches
        branchIdFilter = query.branchId || authReq.authorizedBranchIds[0]; // Simplification for now, or we could pass the whole array to service if it supported it.
      }
      if (authReq.onlyOwnedRecords && userBranchId) {
        branchIdFilter = userBranchId;
      }

      const documents = await SalesService.listDocuments({
        ...query,
        branchId: (branchIdFilter || undefined) as string | undefined,
        salespersonId:
          query.salespersonOnly || authReq.onlyOwnedRecords
            ? salespersonId
            : undefined,
      });
      res.status(200).json({ success: true, data: documents });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get a single sales document by ID
   */
  static async getDocumentById(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const id = req.params.id as string;
      if (!id) {
        res
          .status(400)
          .json({ success: false, error: "Document ID is required" });
        return;
      }

      const document = await SalesService.getDocumentById(id);
      if (!document) {
        res.status(404).json({ success: false, error: "Document not found" });
        return;
      }

      const authReq = req as AuthenticatedRequest;
      if (
        authReq.onlyOwnedRecords &&
        (document.createdById !== authReq.user?.userId ||
          document.branchId !== authReq.user?.branchId)
      ) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "Permission denied: You can only view your own sales documents",
        );
      }
      if (
        authReq.authorizedBranchIds?.length &&
        !authReq.authorizedBranchIds.includes(document.branchId)
      ) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "Unauthorized branch access",
        );
      }
      res.status(200).json({ success: true, data: document });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Convert a document from one type to another (e.g., Quote to Invoice)
   */
  static async convertDocument(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const id = req.params.id as string;
      if (!id) {
        res
          .status(400)
          .json({ success: false, error: "Document ID is required" });
        return;
      }

      // Validate conversion options; conversion always creates an invoice.
      const conversion = convertDocumentSchema.parse(req.body);
      const authReq = req as AuthenticatedRequest;
      const branchId = authReq.user?.branchId;
      const userId = authReq.user?.userId;

      if (!branchId || !userId) {
        res
          .status(401)
          .json({ success: false, error: "User context required" });
        return;
      }

      // Isolation check
      const source = await SalesService.getDocumentById(id);
      if (!source) {
        throw new AppError(
          ErrorCode.NOT_FOUND,
          404,
          "Source document not found",
        );
      }

      if (
        authReq.authorizedBranchIds &&
        authReq.authorizedBranchIds.length > 0
      ) {
        if (!authReq.authorizedBranchIds.includes(source.branchId)) {
          throw new AppError(
            ErrorCode.FORBIDDEN,
            403,
            "Cannot convert document from another branch",
          );
        }
      }

      // Who has to sign off before this becomes an invoice?
      //  - A salesman cannot confirm a bank transfer, cheque, M-Pesa or card payment himself:
      //    accounts confirm it has reflected in the bank.
      //  - A credit sale over the customer's limit, or to a customer with overdue invoices,
      //    needs a manager.
      const callerRoles: string[] = ((authReq.user as any)?.roles as string[] | undefined) ?? [];
      const isAdmin = hasAdminRole(authReq.user as any);
      const hasRole = (list: string[]) => callerRoles.some((r) => list.includes(r));
      const canConfirmPayment = isAdmin || hasRole(["finance_manager", "branch_finance_manager", "accountant"]);
      const canApproveCredit = isAdmin || hasRole(["sales_manager", "manager", "branch_manager"]);
      const assessment = await SalesService.assessInvoicing(id, conversion);
      const needsPaymentConfirmation =
        assessment.externalPayment && hasRole(["sales_rep"]) && !canConfirmPayment && !canApproveCredit;
      const needsCreditApproval = assessment.needsCreditApproval && !canApproveCredit;

      if (needsPaymentConfirmation || needsCreditApproval) {
        if (needsPaymentConfirmation && !conversion.paymentReference?.trim()) {
          throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            400,
            "Enter the payment reference so accounts can find the payment",
          );
        }
        const ref = String((source as any).documentId ?? id);
        const kes = (n: number) => `KSh ${Math.floor(n).toLocaleString("en-KE")}`;
        const approval = needsPaymentConfirmation
          ? await workflow.start({
              code: "PAYMENT_CONFIRMATION",
              entityId: id,
              title: `Confirm ${conversion.paymentMethod} payment of ${kes(assessment.paid)} for ${ref}`,
              summary: `Reference ${conversion.paymentReference?.trim()}. The invoice is created once accounts confirm the payment has reflected.`,
              amount: assessment.paid,
              branchId: (source as any).branchId ?? branchId,
              requestedById: userId,
              payload: {
                options: conversion,
                needsCreditApproval,
                creditReasons: assessment.creditReasons,
                balance: assessment.balance,
              },
            })
          : await workflow.start({
              code: "CREDIT_SALE_APPROVAL",
              entityId: id,
              title: `Credit sale ${ref}: ${kes(assessment.balance)} on account`,
              summary: assessment.creditReasons.join(". "),
              amount: assessment.balance,
              branchId: (source as any).branchId ?? branchId,
              requestedById: userId,
              payload: { options: conversion, balance: assessment.balance },
            });

        res.status(202).json({
          success: true,
          data: null,
          pendingApproval: {
            kind: needsPaymentConfirmation ? "PAYMENT_CONFIRMATION" : "CREDIT_SALE_APPROVAL",
            reasons: needsPaymentConfirmation
              ? ["Accounts must confirm the payment has reflected in the bank"]
              : assessment.creditReasons,
            approval,
          },
          message: needsPaymentConfirmation
            ? "Sent to accounts to confirm the payment. The invoice is created once they confirm."
            : "Sent to a manager for approval. The invoice is created once they approve.",
        });
        return;
      }

      const convertedDocument = await SalesService.convertToInvoice(
        id,
        branchId as string,
        userId,
        conversion,
      );
      res.status(201).json({ success: true, data: convertedDocument });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Update the line items of a saved Draft or Quote (full replace + recalculation).
   * Invoices and credit notes are immutable once created — they aren't
   * accepted by this endpoint.
   */
  static async updateDocumentItems(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const id = req.params.id as string;
      if (!id) {
        res
          .status(400)
          .json({ success: false, error: "Document ID is required" });
        return;
      }

      const input = updateDocumentItemsSchema.parse(req.body);
      const authReq = req as AuthenticatedRequest;
      const branchId = authReq.user?.branchId;
      const userId = authReq.user?.userId;

      if (!branchId || !userId) {
        res
          .status(401)
          .json({ success: false, error: "User context required" });
        return;
      }

      // Isolation check
      const source = await SalesService.getDocumentById(id);
      if (!source) {
        throw new AppError(ErrorCode.NOT_FOUND, 404, "Document not found");
      }
      if (
        authReq.authorizedBranchIds &&
        authReq.authorizedBranchIds.length > 0
      ) {
        if (!authReq.authorizedBranchIds.includes(source.branchId)) {
          throw new AppError(
            ErrorCode.FORBIDDEN,
            403,
            "Cannot edit a document from another branch",
          );
        }
      }

      // Same price-override rule as creating a document, applied only to lines that
      // are new, cheaper or larger than what is already saved (re-saving an
      // already-approved discount must not ask again).
      const rawOverrideIds = (req.body as any)?.priceOverrideApprovalIds;
      const overrideIds: string[] = Array.isArray(rawOverrideIds)
        ? rawOverrideIds.filter((x: unknown): x is string => typeof x === "string")
        : [];
      // What the customer pays per unit after the line discount, saved vs submitted.
      const netPerUnit = (price: number, qty: number, discount: number) =>
        qty > 0 ? (Math.floor(qty * price) - Math.max(0, Math.floor(discount))) / qty : 0;
      const saved = new Map<string, { net: number; qty: number }>();
      let savedLineDiscounts = 0;
      for (const it of ((source as any).items ?? []) as any[]) {
        savedLineDiscounts += Number(it.discount || 0);
        saved.set(it.productId, {
          net: netPerUnit(Number(it.unitPrice), Number(it.quantity), Number(it.discount || 0)),
          qty: Number(it.quantity),
        });
      }
      const changedLines = input.items
        .filter((i) => {
          const prev = saved.get(i.productId);
          return (
            !prev ||
            netPerUnit(Number(i.unitPrice), Number(i.quantity), Number(i.discount || 0)) < prev.net - 0.005 ||
            Number(i.quantity) > prev.qty
          );
        })
        .map((i) => ({
          productId: i.productId,
          unitPrice: Number(i.unitPrice),
          quantity: Number(i.quantity),
          discount: Number(i.discount || 0),
        }));
      const updatePerms = await PermissionService.getUserPermissions(userId);
      const updatePricesFreely = hasAdminRole(authReq.user as any) ? [...updatePerms, "sales.price.override"] : updatePerms;
      // Order discount: only an increase over what is already saved needs approval.
      const savedOrderDiscount = Math.max(0, Number((source as any).discount || 0) - savedLineDiscounts);
      const newOrderDiscount = input.discount === undefined ? 0 : Number(input.discount || 0);
      const overridesUsed = [
        ...(await workflow.checkPriceOverrides(userId, updatePricesFreely, changedLines, overrideIds)),
        ...(newOrderDiscount > savedOrderDiscount + 0.5
          ? await workflow.checkOrderDiscount(userId, updatePricesFreely, newOrderDiscount, overrideIds)
          : []),
      ];

      const updated = await SalesService.updateDocumentItems(
        id,
        branchId,
        userId,
        {
          customerId: input.customerId,
          notes: input.notes,
          discount: input.discount,
          allowStockOverride: input.allowStockOverride,
          items: input.items.map((item) => ({
            productId: item.productId,
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            taxRate: item.taxRate,
            discount: item.discount,
          })),
        },
      );

      if (overridesUsed.length) {
        await workflow
          .consumePriceOverrides(overridesUsed, userId, String((source as any).documentId ?? id))
          .catch((e) => logger.error({ err: e }, "Could not mark price override as used"));
      }
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Create a POS sale (simplified invoice creation for retail)
   */
  static async createPOSSale(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const input = createPOSSaleSchema.parse(req.body);
      const authReq = req as AuthenticatedRequest;
      const branchId = authReq.user?.branchId || input.branchId;
      const userId = authReq.user?.userId || input.userId;

      if (!branchId || !userId) {
        res
          .status(401)
          .json({ success: false, error: "User context required" });
        return;
      }

      // Record-level isolation
      if (
        authReq.authorizedBranchIds &&
        authReq.authorizedBranchIds.length > 0
      ) {
        if (!authReq.authorizedBranchIds.includes(branchId)) {
          throw new AppError(
            ErrorCode.FORBIDDEN,
            403,
            "Cannot create POS sale for an unauthorized branch",
          );
        }
      }

      assertNotSalesmanOnly(authReq.user);

      // Transform input to match service expectations
      const sale = await SalesService.createPOSSale({
        branchId,
        userId,
        items: input.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unit_price,
          taxRate: item.tax_rate,
          discount: item.discount,
        })),
        paymentMethod: input.payment_method,
        amountPaid: input.amount_paid,
        paymentReference: input.payment_reference,
        paymentConfirmed: input.payment_confirmed,
        notes: input.notes,
        customerId: input.customerId,
        discount: input.discount || 0,
      });

      res.status(201).json({
        success: true,
        data: sale,
        message: "Sale completed successfully",
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get POS sales history
   */
  static async getPOSSales(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const { date, payment_method, limit = "50", offset = "0" } = req.query;
      let branchIdFilter =
        (authReq.user?.branchId as string) || (req.query.branchId as string);

      if (
        authReq.authorizedBranchIds &&
        authReq.authorizedBranchIds.length > 0
      ) {
        if (
          req.query.branchId &&
          !authReq.authorizedBranchIds.includes(req.query.branchId as string)
        ) {
          throw new AppError(
            ErrorCode.FORBIDDEN,
            403,
            "Unauthorized branch access",
          );
        }
        branchIdFilter =
          (req.query.branchId as string) ||
          authReq.authorizedBranchIds?.[0] ||
          "";
      }

      if (!branchIdFilter) {
        throw new AppError(ErrorCode.BAD_REQUEST, 400, "Branch ID is required");
      }

      const sales = await SalesService.getPOSSales({
        branchId: branchIdFilter as string,
        startDate: date as string,
        endDate: date as string,
        paymentMethod: payment_method as string,
        limit: parseInt(limit as string),
        offset: parseInt(offset as string),
      });

      res.status(200).json({ success: true, data: sales });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get a single POS sale by ID
   */
  static async getPOSSaleById(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const id = req.params.id as string;
      if (!id) {
        res.status(400).json({ success: false, error: "Sale ID is required" });
        return;
      }

      const sale = await SalesService.getPOSSaleById(id);

      if (!sale) {
        res.status(404).json({ success: false, error: "Sale not found" });
        return;
      }

      res.status(200).json({ success: true, data: sale });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Void/cancel a sales document
   */
  static async voidDocument(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const id = req.params.id as string;
      if (!id) {
        res
          .status(400)
          .json({ success: false, error: "Document ID is required" });
        return;
      }

      const { reason } = req.body;
      const authReq = req as AuthenticatedRequest;

      // Record-level isolation, as on the other document endpoints.
      const existing = await SalesService.getDocumentById(id);
      if (!existing) {
        throw new AppError(ErrorCode.NOT_FOUND, 404, "Document not found");
      }
      if (
        authReq.authorizedBranchIds &&
        authReq.authorizedBranchIds.length > 0 &&
        !authReq.authorizedBranchIds.includes(existing.branchId)
      ) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "Cannot void a document from another branch",
        );
      }

      const document = await SalesService.voidDocument(
        id,
        reason,
        authReq.user?.userId,
      );
      res.status(200).json({ success: true, data: document });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Create a credit note from an invoice
   */
  static async createCreditNote(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const invoiceId = req.params.invoiceId as string;
      if (!invoiceId) {
        res
          .status(400)
          .json({ success: false, error: "Invoice ID is required" });
        return;
      }

      const authReq = req as AuthenticatedRequest;
      const items = req.body.items;
      const reason = req.body.reason;
      if (!Array.isArray(items) || items.length === 0) {
        throw new AppError(ErrorCode.VALIDATION_ERROR, 400, "Select at least one item to credit");
      }
      const settlementRaw = req.body.settlement;
      const settlement =
        settlementRaw === "ACCOUNT" || settlementRaw === "CASH" || settlementRaw === "GOODS"
          ? (settlementRaw as "ACCOUNT" | "CASH" | "GOODS")
          : undefined;
      if (settlementRaw !== undefined && !settlement) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          400,
          "Settlement must be ACCOUNT, CASH or GOODS",
        );
      }
      // A salesman can only credit invoices they made; managers, finance and admins are not limited.
      const callerRoles: string[] = ((authReq.user as any)?.roles as string[] | undefined) ?? [];
      const restrictToOwn =
        callerRoles.includes("sales_rep") &&
        !hasAdminRole(authReq.user as any) &&
        !callerRoles.some((r) =>
          ["manager", "branch_manager", "sales_manager", "finance_manager", "branch_finance_manager", "accountant"].includes(r),
        );
      // branchId may be null for admins viewing "All Branches" — resolved from invoice in service
      const branchId = authReq.user?.branchId ?? null;
      const userId = authReq.user?.userId;

      // Only userId is strictly required; branchId falls back to the invoice's branch
      if (!userId) {
        res
          .status(401)
          .json({ success: false, error: "User context required" });
        return;
      }

      const creditNote = await SalesService.createCreditNote({
        invoiceId,
        items: items.map((item: any) => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          taxRate: item.taxRate,
          discount: item.discount,
        })),
        reason,
        settlement,
        restrictToOwn,
        branchId,
        userId,
      });

      // Refunds go through the approval workflow (branch manager, then finance).
      // The credit note stays a DRAFT — no stock moves — until the last stage approves.
      let approval: unknown = null;
      let workflowError: string | undefined;
      try {
        const cn = creditNote as any;
        approval = await workflow.start({
          code: "CUSTOMER_REFUND",
          entityId: cn.id,
          title: `Refund ${cn.documentId ?? "credit note"} — KES ${Math.round(Math.abs(cn.total ?? 0)).toLocaleString("en-KE")}`,
          summary: reason,
          amount: Math.abs(cn.total ?? 0),
          branchId: cn.branchId ?? branchId,
          requestedById: userId,
          payload: { invoiceId, reason, settlement: (creditNote as any).settlement },
        });
      } catch (e) {
        workflowError = e instanceof Error ? e.message : "Could not start the approval";
        logger.error({ err: e }, "Refund approval could not be started");
      }

      res.status(201).json({ success: true, data: creditNote, approval, workflowError });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Record a payment for an invoice
   */
  static async recordPayment(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const id = req.params.id as string;
      if (!id) {
        res
          .status(400)
          .json({ success: false, error: "Document ID is required" });
        return;
      }

      const authReq = req as AuthenticatedRequest;
      const { amount, payment_method, reference } = req.body;
      const userId = authReq.user?.userId;

      if (!userId) {
        res
          .status(401)
          .json({ success: false, error: "User context required" });
        return;
      }

      // Record-level isolation, as on the other document endpoints.
      const existing = await SalesService.getDocumentById(id);
      if (!existing) {
        throw new AppError(ErrorCode.NOT_FOUND, 404, "Document not found");
      }
      if (
        authReq.authorizedBranchIds &&
        authReq.authorizedBranchIds.length > 0 &&
        !authReq.authorizedBranchIds.includes(existing.branchId)
      ) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "Cannot record a payment on a document from another branch",
        );
      }

      // A retried request (double click, flaky network) with the same key returns the
      // payment already recorded instead of taking the money twice.
      const idempotencyKey =
        (req.header("Idempotency-Key") || req.body.idempotencyKey || "")
          .toString()
          .trim() || undefined;

      const payment = await SalesService.recordPayment({
        documentId: id,
        amount: Number(amount),
        paymentMethod: payment_method,
        reference,
        userId,
        idempotencyKey,
      });

      res.status(201).json({ success: true, data: payment });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Approve/Close a credit note
   */
  static async approveCreditNote(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const id = req.params.id as string;
      const authReq = req as AuthenticatedRequest;
      const user = authReq.user;

      if (!id) {
        res
          .status(400)
          .json({ success: false, error: "Document ID is required" });
        return;
      }

      if (!user) {
        res
          .status(401)
          .json({ success: false, error: "User context required" });
        return;
      }

      // RBAC check: Use permission-based authorization instead of inline role check
      // This should be enforced via requirePermission middleware at the route level
      // For now, keeping the check inline but using proper permission check
      // A refund under an approval workflow is decided there, not here.
      await workflow.assertNotGoverned("CREDIT_NOTE", id);

      const hasPermission = await RBACService.hasPermission(
        user.userId,
        "sales.credit_note.approve",
      );

      if (!hasPermission) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "Insufficient permissions to approve credit notes",
        );
      }

      const document = await SalesService.approveCreditNote(id, user.userId);
      res.status(200).json({
        success: true,
        data: document,
        message: "Credit note approved and closed successfully",
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Park a sale (temporary hold without payment)
   */
  static async parkSale(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const input = parkSaleSchema.parse(req.body);
      const authReq = req as AuthenticatedRequest;
      const branchId = authReq.user?.branchId || input.branchId;
      const userId = authReq.user?.userId || input.userId;

      if (!branchId || !userId) {
        res
          .status(401)
          .json({ success: false, error: "User context required" });
        return;
      }

      // Record-level isolation
      if (
        authReq.authorizedBranchIds &&
        authReq.authorizedBranchIds.length > 0
      ) {
        if (!authReq.authorizedBranchIds.includes(branchId)) {
          throw new AppError(
            ErrorCode.FORBIDDEN,
            403,
            "Cannot park sale for an unauthorized branch",
          );
        }
      }

      const sale = await SalesService.parkSale({
        branchId,
        userId,
        items: input.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unit_price,
          taxRate: item.tax_rate,
          discount: item.discount,
        })),
        discount: input.discount,
        paymentMethod: input.payment_method,
        customerId: input.customerId,
        notes: input.notes,
      });

      res.status(201).json({
        success: true,
        data: sale,
        message: "Sale parked successfully",
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Hold a sale (temporary hold without payment)
   */
  static async holdSale(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const input = holdSaleSchema.parse(req.body);
      const authReq = req as AuthenticatedRequest;
      const branchId = authReq.user?.branchId || input.branchId;
      const userId = authReq.user?.userId || input.userId;

      if (!branchId || !userId) {
        res
          .status(401)
          .json({ success: false, error: "User context required" });
        return;
      }

      // Record-level isolation
      if (
        authReq.authorizedBranchIds &&
        authReq.authorizedBranchIds.length > 0
      ) {
        if (!authReq.authorizedBranchIds.includes(branchId)) {
          throw new AppError(
            ErrorCode.FORBIDDEN,
            403,
            "Cannot hold sale for an unauthorized branch",
          );
        }
      }

      const sale = await SalesService.holdSale({
        branchId,
        userId,
        items: input.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unit_price,
          taxRate: item.tax_rate,
          discount: item.discount,
        })),
        discount: input.discount,
        paymentMethod: input.payment_method,
        customerId: input.customerId,
        notes: input.notes,
      });

      res.status(201).json({
        success: true,
        data: sale,
        message: "Sale held successfully",
      });
    } catch (error) {
      next(error);
    }
  }
}
