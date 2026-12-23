import { prisma } from "@core/database/db";
import { AppError, ErrorCode } from "@core/errors/errors";
import { Prisma } from "../../../src/generated";
import { PurchaseOrderStatus } from "../../../src/generated/enums.js";
import { InventoryService } from "../inventory/services/inventory.service";
import { AccountingService } from "../finance/services/accounting.service";
import { VATService } from "../finance/services/vat.service";
import PDFDocument from "pdfkit";
import { formatCurrency } from "../../utils/money";

// Vendor.paymentTerms is a free-text field ("NET_30", "NET_15", "COD", ...).
// Parse the NET_n convention into a day count for AccountPayable.due_date;
// anything unrecognized (including "COD") defaults to due-on-receipt.
function parsePaymentTermsDays(terms: string | null | undefined): number {
  const match = /NET[_\s-]?(\d+)/i.exec(terms || "");
  return match ? parseInt(match[1], 10) : 0;
}

// ============================================================================
// APPROVAL THRESHOLDS (KSH - Kenyan Shilling)
// ============================================================================
enum ApprovalLevel {
  STANDARD = "standard", // < KSH 10,000
  HIGH_VALUE = "high_value", // KSH 10,000 - 100,000
  EXECUTIVE = "executive", // > KSH 100,000
}

const APPROVAL_THRESHOLDS = {
  STANDARD_MAX: 10000, // KSH 10,000
  HIGH_VALUE_MAX: 100000, // KSH 100,000
  // Above 100k = executive
};

function getApprovalLevel(poTotal: number): ApprovalLevel {
  if (poTotal < APPROVAL_THRESHOLDS.STANDARD_MAX) {
    return ApprovalLevel.STANDARD;
  } else if (poTotal < APPROVAL_THRESHOLDS.HIGH_VALUE_MAX) {
    return ApprovalLevel.HIGH_VALUE;
  } else {
    return ApprovalLevel.EXECUTIVE;
  }
}

// ============================================================================
// VALID STATE TRANSITIONS (State Machine)
// ============================================================================
const VALID_STATE_TRANSITIONS: Record<
  PurchaseOrderStatus,
  PurchaseOrderStatus[]
> = {
  [PurchaseOrderStatus.DRAFT]: [
    PurchaseOrderStatus.SUBMITTED,
    PurchaseOrderStatus.CANCELLED,
  ],
  // Procurement submits to Finance; Finance acknowledges; only then can the
  // MD / admin approve. SUBMITTED -> APPROVED is deliberately NOT allowed.
  [PurchaseOrderStatus.SUBMITTED]: [
    PurchaseOrderStatus.ACKNOWLEDGED,
    PurchaseOrderStatus.DRAFT, // Returned for changes
    PurchaseOrderStatus.CANCELLED,
  ],
  [PurchaseOrderStatus.ACKNOWLEDGED]: [
    PurchaseOrderStatus.APPROVED,
    PurchaseOrderStatus.DRAFT, // Returned for changes
    PurchaseOrderStatus.CANCELLED,
  ],
  [PurchaseOrderStatus.APPROVED]: [
    PurchaseOrderStatus.PARTIALLY_RECEIVED,
    PurchaseOrderStatus.RECEIVED,
    PurchaseOrderStatus.CANCELLED,
  ],
  [PurchaseOrderStatus.PARTIALLY_RECEIVED]: [
    PurchaseOrderStatus.RECEIVED,
    PurchaseOrderStatus.CLOSED,
  ],
  [PurchaseOrderStatus.RECEIVED]: [PurchaseOrderStatus.CLOSED],
  [PurchaseOrderStatus.CLOSED]: [], // Terminal state
  [PurchaseOrderStatus.CANCELLED]: [], // Terminal state
};

export class PurchasingService {
  // ... existing methods ...

  /**
   * Generate PO PDF
   */
  async generatePoPdf(id: string): Promise<Buffer> {
    const po = await this.getPurchaseOrder(id);

    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 50 });
      const buffers: Buffer[] = [];

      doc.on("data", (chunk: Buffer) => buffers.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(buffers)));
      doc.on("error", reject);

      // -- HEADER --
      doc.fontSize(24).text("PURCHASE ORDER", { align: "right" });
      doc.moveDown();

      doc.fontSize(10).text(`PO Number: ${po.poNumber}`, { align: "right" });
      doc.text(`Date: ${po.createdAt.toDateString()}`, { align: "right" });
      doc.text(`Status: ${po.status}`, { align: "right" });
      doc.moveDown();

      // -- VENDOR & BRANCH INFO --
      const startY = doc.y;

      // Vendor (Left)
      doc.fontSize(12).text("Start Vendor:", 50, startY, { underline: true });
      doc.fontSize(10).text(po.vendor.name);
      if (po.vendor.address) doc.text(po.vendor.address);
      if (po.vendor.phone) doc.text(`Phone: ${po.vendor.phone}`);
      if (po.vendor.email) doc.text(`Email: ${po.vendor.email}`);
      if (po.vendor.taxId) doc.text(`Tax ID: ${po.vendor.taxId}`);

      // Branch (Right)
      doc.fontSize(12).text("Ship To:", 300, startY, { underline: true });
      doc.fontSize(10).text(po.branch.name);
      if (po.branch.address) doc.text(po.branch.address);
      if (po.branch.phone) doc.text(`Phone: ${po.branch.phone}`);

      doc.moveDown(4);

      // -- ITEMS TABLE --
      // Headers
      const tableTop = doc.y;
      const itemX = 50;
      const qtyX = 300;
      const priceX = 380;
      const totalX = 460;

      doc.fontSize(10).font("Helvetica-Bold");
      doc.text("Item / Description", itemX, tableTop);
      doc.text("Qty", qtyX, tableTop);
      doc.text("Unit Price", priceX, tableTop);
      doc.text("Total", totalX, tableTop);

      doc
        .moveTo(50, tableTop + 15)
        .lineTo(550, tableTop + 15)
        .stroke();
      doc.font("Helvetica");

      let y = tableTop + 25;

      po.items.forEach((item) => {
        const productName = item.product?.name ?? item.description;
        const subtotal = item.quantity * item.unitPrice;

        doc.text(productName, itemX, y);
        doc.text(item.quantity.toString(), qtyX, y);
        doc.text(formatCurrency(item.unitPrice), priceX, y);
        doc.text(formatCurrency(subtotal), totalX, y);

        y += 20;
      });

      doc.moveTo(50, y).lineTo(550, y).stroke();
      y += 10;

      // -- TOTALS --
      doc.font("Helvetica-Bold");
      doc.text(`Subtotal: ${formatCurrency(po.subtotal)}`, 400, y, {
        align: "right",
      });
      y += 15;
      doc.text(`Tax: ${formatCurrency(po.tax)}`, 400, y, { align: "right" });
      y += 15;
      doc
        .fontSize(12)
        .text(`Total: ${formatCurrency(po.total)}`, 400, y, { align: "right" });

      // -- FOOTER --
      doc.fontSize(10).font("Helvetica");
      doc.text("Authorized Signature", 50, 700);
      doc.moveTo(50, 690).lineTo(200, 690).stroke();

      if (po.notes) {
        doc.moveDown(4);
        doc.text("Notes:", { underline: true });
        doc.text(po.notes);
      }

      doc.end();
    });
  }
  /**
   * Create a new vendor
   */
  async createVendor(data: {
    code: string;
    name: string;
    email?: string;
    phone?: string;
    address?: string;
    taxId?: string;
    website?: string;
    paymentTerms?: string;
    leadTimeDays?: number;
  }) {
    const existing = await prisma.vendor.findUnique({
      where: { code: data.code },
    });

    if (existing) {
      throw new AppError(
        ErrorCode.ALREADY_EXISTS,
        409,
        `Vendor with code "${data.code}" already exists (Name: ${existing.name}). Please use a unique code or update the existing vendor.`,
      );
    }

    return prisma.vendor.create({
      data: {
        code: data.code,
        name: data.name,
        email: data.email,
        phone: data.phone,
        address: data.address,
        taxId: data.taxId,
        website: data.website,
        paymentTerms: data.paymentTerms || "NET_30",
        leadTimeDays: data.leadTimeDays || 7,
      },
    });
  }

  /**
   * Get vendor by ID
   */
  async getVendorById(id: string) {
    const vendor = await prisma.vendor.findUnique({
      where: { id },
    });

    if (!vendor) {
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Vendor not found");
    }

    return vendor;
  }

  /**
   * Update vendor
   */
  async updateVendor(
    id: string,
    data: Partial<{
      name: string;
      email: string;
      phone: string;
      address: string;
      taxId: string;
      website: string;
      paymentTerms: string;
      leadTimeDays: number;
      isActive: boolean;
    }>,
  ) {
    const vendor = await this.getVendorById(id);

    return prisma.vendor.update({
      where: { id },
      data: {
        ...data,
        updatedAt: new Date(),
      },
    });
  }

  /**
   * List vendors
   */
  async listVendors(query: { search?: string; skip?: number; take?: number }) {
    const { search, skip = 0, take = 50 } = query;

    const where: Prisma.VendorWhereInput = {
      isActive: true,
      ...(search && {
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { code: { contains: search, mode: "insensitive" } },
          { email: { contains: search, mode: "insensitive" } },
        ],
      }),
    };

    const [vendors, total] = await Promise.all([
      prisma.vendor.findMany({
        where,
        skip,
        take,
        orderBy: { name: "asc" },
      }),
      prisma.vendor.count({ where }),
    ]);

    return { vendors, total };
  }

  /**
   * Create a Purchase Order
   */
  async createPurchaseOrder(
    userId: string,
    data: {
      vendorId: string;
      warehouseId?: string; // Optional but recommended
      branchId?: string; // If not provided, will be resolved from warehouseId
      items: { productId?: string; description?: string; lineType?: "STOCKED" | "NON_STOCK"; quantity: number; unitPrice: number }[];
      notes?: string;
      expectedDeliveryDate?: string;
      // Only DRAFT and SUBMITTED are legal at creation time — anything
      // further along the workflow (APPROVED, RECEIVED, etc.) has to go
      // through updateStatus so its transition rules (segregation of
      // duties, approval thresholds, vendor-active checks) actually run.
      // Defaults to DRAFT so "Save as Draft" keeps working unchanged.
      status?: PurchaseOrderStatus;
    },
  ) {
    const requestedStatus = data.status ?? PurchaseOrderStatus.DRAFT;
    if (
      requestedStatus !== PurchaseOrderStatus.DRAFT &&
      requestedStatus !== PurchaseOrderStatus.SUBMITTED
    ) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        `A Purchase Order can only be created as DRAFT or SUBMITTED, not ${requestedStatus}.`,
      );
    }

    return prisma.$transaction(
      async (tx) => {
        // 1. Validate Vendor
        const vendor = await tx.vendor.findUnique({
          where: { id: data.vendorId },
        });
        if (!vendor || !vendor.isActive) {
          throw new AppError(ErrorCode.BAD_REQUEST, 400, "Invalid vendor");
        }

        // 1b. Resolve Branch ID from Warehouse if needed
        let resolvedBranchId = data.branchId;
        if (data.warehouseId) {
          const warehouse = await tx.warehouse.findUnique({
            where: { id: data.warehouseId },
            select: { branchId: true },
          });
          if (!warehouse) {
            throw new AppError(
              ErrorCode.NOT_FOUND,
              404,
              "Target warehouse not found",
            );
          }
          resolvedBranchId = warehouse.branchId;
        }

        if (!resolvedBranchId) {
          throw new AppError(
            ErrorCode.BAD_REQUEST,
            400,
            "Branch ID or Warehouse ID is required",
          );
        }

        // 2. Generate PO Number
        const year = new Date().getFullYear();
        const count = await tx.purchaseOrder.count();
        const poNumber = `PO-${year}-${(count + 1).toString().padStart(5, "0")}`;

        // 3. Calculate Totals
        let subtotal = 0;
        const itemsData: Array<{
          productId: string | null;
          description: string;
          lineType: "STOCKED" | "NON_STOCK";
          quantity: number;
          unitPrice: number;
          subtotal: number;
        }> = [];

        for (const item of data.items) {
          const lineType = item.lineType ?? "STOCKED";
          const product = lineType === "STOCKED" && item.productId ? await tx.product.findUnique({ where: { id: item.productId }, select: { vendorId: true, name: true } }) : null;
          if (lineType === "STOCKED" && !product) throw new AppError(ErrorCode.NOT_FOUND, 404, `Product ${item.productId ?? ""} not found`);
          if (product && product.vendorId !== data.vendorId) {
            throw new AppError(
              ErrorCode.VALIDATION_ERROR,
              400,
              `Product "${product.name}" does not belong to the selected vendor. SAP discipline requires all items in a PO to match the vendor.`,
            );
          }

          const itemSubtotal = item.quantity * item.unitPrice;
          subtotal += itemSubtotal;

          itemsData.push({
            productId: lineType === "STOCKED" ? item.productId! : null,
            description: product?.name ?? item.description ?? "Internal-use item",
            lineType,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            subtotal: itemSubtotal,
          });
        }

        // 4. Create PO
        const po = await tx.purchaseOrder.create({
          data: {
            poNumber,
            vendorId: data.vendorId,
            branchId: resolvedBranchId,
            destinationWarehouseId: data.warehouseId || null,
            requestedById: userId,
            status: requestedStatus,
            submittedAt:
              requestedStatus === PurchaseOrderStatus.SUBMITTED
                ? new Date()
                : null,
            subtotal,
            tax: subtotal * 0.16,
            total: subtotal * 1.16,
            notes: data.notes,
            expectedDeliveryDate: data.expectedDeliveryDate
              ? new Date(data.expectedDeliveryDate)
              : null,
            items: {
              create: itemsData,
            },
          },
          include: {
            items: {
              include: { product: true },
            },
            vendor: true,
            requestedBy: true,
          },
        });

        return po;
      },
      {
        timeout: 30000, // 30 seconds transaction timeout
      },
    );
  }

  /**
   * Update a Purchase Order (DRAFT only)
   *
   * Once a PO leaves DRAFT it has already entered the approval workflow —
   * letting it be edited in place after that would mean an approver signs
   * off on different line items/prices than a requester later changes it
   * to. Editing is therefore only legal while status === DRAFT; anything
   * else should be cancelled and recreated instead.
   */
  async updatePurchaseOrder(
    id: string,
    data: {
      vendorId?: string;
      warehouseId?: string;
      items?: { productId?: string; description?: string; lineType?: "STOCKED" | "NON_STOCK"; quantity: number; unitPrice: number }[];
      notes?: string;
      expectedDeliveryDate?: string;
    },
  ) {
    return prisma.$transaction(
      async (tx) => {
        const existing = await tx.purchaseOrder.findUnique({ where: { id } });
        if (!existing) {
          throw new AppError(
            ErrorCode.NOT_FOUND,
            404,
            "Purchase Order not found",
          );
        }

        if (existing.status !== PurchaseOrderStatus.DRAFT) {
          throw new AppError(
            ErrorCode.INVALID_STATUS,
            400,
            `Cannot edit a Purchase Order once it has left DRAFT status (current status: ${existing.status}). Cancel it and create a new one instead.`,
          );
        }

        const vendorId = data.vendorId ?? existing.vendorId;

        // Validate vendor if it's being changed
        if (data.vendorId && data.vendorId !== existing.vendorId) {
          const vendor = await tx.vendor.findUnique({
            where: { id: data.vendorId },
          });
          if (!vendor || !vendor.isActive) {
            throw new AppError(ErrorCode.BAD_REQUEST, 400, "Invalid vendor");
          }
        }

        // Resolve branch from warehouse if the warehouse is being changed
        let resolvedBranchId = existing.branchId;
        let destinationWarehouseId = existing.destinationWarehouseId;
        if (
          data.warehouseId &&
          data.warehouseId !== existing.destinationWarehouseId
        ) {
          const warehouse = await tx.warehouse.findUnique({
            where: { id: data.warehouseId },
            select: { branchId: true },
          });
          if (!warehouse) {
            throw new AppError(
              ErrorCode.NOT_FOUND,
              404,
              "Target warehouse not found",
            );
          }
          resolvedBranchId = warehouse.branchId;
          destinationWarehouseId = data.warehouseId;
        }

        const updateData: Prisma.PurchaseOrderUpdateInput = {
          vendor: { connect: { id: vendorId } },
          branch: { connect: { id: resolvedBranchId } },
          ...(destinationWarehouseId
            ? {
                destinationWarehouse: {
                  connect: { id: destinationWarehouseId },
                },
              }
            : { destinationWarehouse: { disconnect: true } }),
          ...(data.notes !== undefined && { notes: data.notes }),
          ...(data.expectedDeliveryDate !== undefined && {
            expectedDeliveryDate: data.expectedDeliveryDate
              ? new Date(data.expectedDeliveryDate)
              : null,
          }),
          updatedAt: new Date(),
        };

        // Only touch items/totals if the caller actually sent a new items
        // array — this lets a caller update just notes/vendor/warehouse
        // without being forced to resend every line item.
        if (data.items) {
          let subtotal = 0;
          const itemsData: Array<{
            productId: string | null;
            description: string;
            lineType: "STOCKED" | "NON_STOCK";
            quantity: number;
            unitPrice: number;
            subtotal: number;
          }> = [];

          for (const item of data.items) {
            const lineType = item.lineType ?? "STOCKED";
            const product = lineType === "STOCKED" && item.productId ? await tx.product.findUnique({ where: { id: item.productId }, select: { vendorId: true, name: true } }) : null;
            if (lineType === "STOCKED" && !product) throw new AppError(ErrorCode.NOT_FOUND, 404, `Product ${item.productId ?? ""} not found`);
            if (product && product.vendorId !== vendorId) {
              throw new AppError(
                ErrorCode.VALIDATION_ERROR,
                400,
                `Product "${product.name}" does not belong to the selected vendor. SAP discipline requires all items in a PO to match the vendor.`,
              );
            }

            const itemSubtotal = item.quantity * item.unitPrice;
            subtotal += itemSubtotal;

            itemsData.push({
              productId: lineType === "STOCKED" ? item.productId! : null,
              description: product?.name ?? item.description ?? "Internal-use item",
              lineType,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              subtotal: itemSubtotal,
            });
          }

          updateData.subtotal = subtotal;
          updateData.tax = subtotal * 0.16;
          updateData.total = subtotal * 1.16;
          // Replace the line items wholesale rather than diffing — a DRAFT
          // PO has no GRNs or received quantities yet, so there's nothing
          // downstream that depends on the old item rows surviving.
          updateData.items = {
            deleteMany: {},
            create: itemsData,
          };
        }

        const po = await tx.purchaseOrder.update({
          where: { id },
          data: updateData,
          include: {
            items: { include: { product: true } },
            vendor: true,
            requestedBy: true,
          },
        });

        return po;
      },
      {
        timeout: 30000,
      },
    );
  }

  /**
   * Get PO by ID
   */
  async getPurchaseOrder(id: string) {
    const po = await prisma.purchaseOrder.findUnique({
      where: { id },
      include: {
        vendor: true,
        branch: true,
        requestedBy: true,
        approvedBy: true,
        acknowledgedBy: true,
        items: {
          include: {
            product: true,
            grnItems: {
              include: {
                goodsReceiptNote: true,
              },
            },
          },
        },
        grns: {
          include: {
            receivedBy: true,
            items: {
              include: {
                product: true,
                purchaseOrderItem: true,
              },
            },
          },
        },
      },
    });

    if (!po)
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Purchase Order not found");
    return po;
  }

  /**
   * List POs with branch isolation
   */
  async listPurchaseOrders(query: {
    status?: PurchaseOrderStatus;
    vendorId?: string;
    branchId?: string;
    skip?: number;
    take?: number;
    // ✅ NEW: Branch isolation params
    userBranchId?: string;
    userPermissions?: string[];
  }) {
    const {
      status,
      vendorId,
      branchId,
      skip = 0,
      take = 50,
      userBranchId,
      userPermissions = [],
    } = query;

    // ✅ NEW: Branch isolation logic
    const hasViewAll = userPermissions.includes("purchasing.order.view_all");
    // Head-office roles (org.branches.view_all) see every branch by default,
    // so Finance and the MD aren't limited to their own branch's LPOs.
    const crossBranch = userPermissions.includes("org.branches.view_all");
    const filterBranchId = branchId || (crossBranch ? undefined : userBranchId);

    // Prevent viewing other branches without permission
    if (!hasViewAll && !crossBranch && filterBranchId !== userBranchId) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        403,
        "You can only view Purchase Orders from your branch",
      );
    }

    const where: Prisma.PurchaseOrderWhereInput = {
      ...(status && { status }),
      ...(vendorId && { vendorId }),
      ...(filterBranchId && { branchId: filterBranchId }),
    };

    const [orders, total] = await Promise.all([
      prisma.purchaseOrder.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: {
          vendor: true,
          requestedBy: true,
          approvedBy: true,
          _count: {
            select: { items: true },
          },
        },
      }),
      prisma.purchaseOrder.count({ where }),
    ]);

    return { orders, total };
  }

  /**
   * Update PO Status (Submit, Approve, Close, Cancel)
   *
   * Enforces:
   * - State machine transitions
   * - Segregation of duties (no self-approval)
   * - Approval thresholds (KSH-based)
   * - Vendor active status
   */
  async updateStatus(
    id: string,
    status: PurchaseOrderStatus,
    userId: string,
    userPermissions: string[] = [],
  ) {
    const po = await this.getPurchaseOrder(id);

    // Friendlier message than the generic state-machine error: the common
    // mistake is trying to approve before Finance has acknowledged.
    if (
      status === PurchaseOrderStatus.APPROVED &&
      po.status === PurchaseOrderStatus.SUBMITTED
    ) {
      throw new AppError(
        ErrorCode.INVALID_STATUS,
        400,
        "Finance must acknowledge this LPO before it can be approved.",
      );
    }

    // ✅ Validate state transition (State Machine)
    if (!this.isValidStateTransition(po.status, status)) {
      throw new AppError(
        ErrorCode.INVALID_STATUS,
        400,
        `Cannot transition from ${po.status} to ${status}. Valid transitions: ${VALID_STATE_TRANSITIONS[po.status]?.join(", ") || "None"}`,
      );
    }

    // ✅ Who may perform this particular transition
    this.assertCanTransition(po, status, userId, userPermissions);

    // ✅ Prevent self-approval (Segregation of Duties)
    if (status === PurchaseOrderStatus.APPROVED) {
      if (po.requestedById === userId) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "Segregation of Duties Violation: You cannot approve your own Purchase Order. A different user must approve this LPO.",
        );
      }

      // Finance acknowledges, the MD / admin approves — never the same person.
      if (po.acknowledgedById && po.acknowledgedById === userId) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "Segregation of Duties Violation: You acknowledged this LPO, so a different user must approve it.",
        );
      }

      // ✅ Validate approval threshold
      const approvalLevel = getApprovalLevel(po.total);
      const requiredPermission = `purchasing.order.approve_${approvalLevel}`;

      const hasRequiredPermission =
        userPermissions.includes(requiredPermission) ||
        userPermissions.includes("purchasing.order.approve_executive");

      if (!hasRequiredPermission) {
        const thresholdInfo =
          approvalLevel === ApprovalLevel.STANDARD
            ? "KSH 10,000"
            : approvalLevel === ApprovalLevel.HIGH_VALUE
              ? "between KSH 10,000 - 100,000"
              : "above KSH 100,000";

        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          `Insufficient permission to approve this LPO (Amount: KSH ${po.total.toLocaleString()}). ` +
            `This LPO requires '${requiredPermission}' permission (for amounts ${thresholdInfo}).`,
        );
      }

      // ✅ Verify vendor is still active
      const vendor = await prisma.vendor.findUnique({
        where: { id: po.vendorId },
      });
      if (!vendor?.isActive) {
        throw new AppError(
          ErrorCode.BAD_REQUEST,
          400,
          `Cannot approve LPO: Vendor "${vendor?.name || "Unknown"}" has been deactivated. ` +
            `Please contact the Procurement team to reactivate or select a different vendor.`,
        );
      }
    }

    const updateData: Prisma.PurchaseOrderUpdateInput = { status };

    if (status === PurchaseOrderStatus.SUBMITTED) {
      updateData.submittedAt = new Date();
    } else if (status === PurchaseOrderStatus.ACKNOWLEDGED) {
      updateData.acknowledgedBy = { connect: { id: userId } };
      updateData.acknowledgedAt = new Date();
    } else if (status === PurchaseOrderStatus.APPROVED) {
      updateData.approvedBy = { connect: { id: userId } };
      updateData.approvedAt = new Date();
    } else if (status === PurchaseOrderStatus.CLOSED) {
      updateData.closedAt = new Date();
    } else if (status === PurchaseOrderStatus.DRAFT) {
      // Returned for changes: it will go through Finance again, so any earlier
      // submission / acknowledgment no longer applies.
      updateData.submittedAt = null;
      updateData.acknowledgedBy = { disconnect: true };
      updateData.acknowledgedAt = null;
    }

    return prisma.purchaseOrder.update({
      where: { id },
      data: updateData,
      include: {
        vendor: true,
        branch: true,
        requestedBy: true,
        approvedBy: true,
        acknowledgedBy: true,
        items: { include: { product: true } },
      },
    });
  }

  /**
   * The Approvals inbox: LPOs Finance has acknowledged that this user may give
   * final approval to. Mirrors the checks in updateStatus (amount tier, not the
   * requester, not the acknowledger) so nothing appears here that the Approve
   * button would then refuse.
   */
  async listPendingApprovals(
    userId: string,
    userPermissions: string[],
    userBranchId?: string,
  ) {
    const hasExecutive = userPermissions.includes(
      "purchasing.order.approve_executive",
    );
    const canStandard =
      hasExecutive ||
      userPermissions.includes("purchasing.order.approve_standard");
    const canHighValue =
      hasExecutive ||
      userPermissions.includes("purchasing.order.approve_high_value");

    const amountRanges: Prisma.PurchaseOrderWhereInput[] = [];
    if (canStandard) {
      amountRanges.push({ total: { lt: APPROVAL_THRESHOLDS.STANDARD_MAX } });
    }
    if (canHighValue) {
      amountRanges.push({
        total: {
          gte: APPROVAL_THRESHOLDS.STANDARD_MAX,
          lt: APPROVAL_THRESHOLDS.HIGH_VALUE_MAX,
        },
      });
    }
    if (hasExecutive) {
      amountRanges.push({ total: { gte: APPROVAL_THRESHOLDS.HIGH_VALUE_MAX } });
    }
    if (amountRanges.length === 0) return [];

    const seesAllBranches =
      userPermissions.includes("purchasing.order.view_all") ||
      userPermissions.includes("org.branches.view_all");

    const orders = await prisma.purchaseOrder.findMany({
      where: {
        status: PurchaseOrderStatus.ACKNOWLEDGED,
        requestedById: { not: userId },
        AND: [
          // `not` skips NULLs, so an LPO with no acknowledger needs its own arm
          {
            OR: [
              { acknowledgedById: null },
              { acknowledgedById: { not: userId } },
            ],
          },
          { OR: amountRanges },
        ],
        ...(!seesAllBranches && userBranchId && { branchId: userBranchId }),
      },
      include: { vendor: true },
      orderBy: { acknowledgedAt: "asc" },
    });

    return orders.map((po) => ({
      id: po.id,
      purchaseOrderId: po.id,
      currentLevel: getApprovalLevel(po.total),
      createdAt: (po.acknowledgedAt ?? po.submittedAt ?? po.createdAt).toISOString(),
      purchaseOrder: {
        poNumber: po.poNumber,
        totalAmount: po.total,
        vendor: { name: po.vendor.name },
      },
    }));
  }

  /**
   * Approver declines an acknowledged LPO: it goes back to DRAFT (so procurement
   * can fix and resubmit it to Finance) with the reason kept in the notes.
   */
  async rejectPurchaseOrder(
    id: string,
    userId: string,
    userPermissions: string[],
    reason: string,
  ) {
    const po = await this.getPurchaseOrder(id);

    if (po.status !== PurchaseOrderStatus.ACKNOWLEDGED) {
      throw new AppError(
        ErrorCode.INVALID_STATUS,
        400,
        "Only an acknowledged LPO awaiting approval can be rejected.",
      );
    }
    if (
      !userPermissions.some((p) => p.startsWith("purchasing.order.approve_"))
    ) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        403,
        "Only an approver can reject an acknowledged LPO.",
      );
    }

    const updated = await this.updateStatus(
      id,
      PurchaseOrderStatus.DRAFT,
      userId,
      userPermissions,
    );

    await prisma.purchaseOrder.update({
      where: { id },
      data: {
        notes: [po.notes, `Rejected by approver: ${reason}`]
          .filter(Boolean)
          .join("\n\n"),
      },
    });

    return updated;
  }

  /**
   * Who may move a PO into a given status. The generic /status route only
   * checks branch access, so the rules that define the Finance step live here
   * rather than being trusted to the route middleware.
   */
  private assertCanTransition(
    po: { status: PurchaseOrderStatus; requestedById: string },
    target: PurchaseOrderStatus,
    userId: string,
    userPermissions: string[],
  ) {
    const isRequester = po.requestedById === userId;

    // Procurement hands the LPO to Finance.
    if (
      target === PurchaseOrderStatus.SUBMITTED &&
      !userPermissions.includes("purchasing.order.submit")
    ) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        403,
        "Permission denied: purchasing.order.submit",
        { requiredPermission: "purchasing.order.submit" },
      );
    }

    // The requester can withdraw their own LPO before it is approved;
    // cancelling anything else needs the cancel permission.
    if (target === PurchaseOrderStatus.CANCELLED) {
      const requesterWithdraw =
        isRequester &&
        (po.status === PurchaseOrderStatus.DRAFT ||
          po.status === PurchaseOrderStatus.SUBMITTED);
      if (
        !requesterWithdraw &&
        !userPermissions.includes("purchasing.order.cancel")
      ) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "Permission denied: purchasing.order.cancel",
          { requiredPermission: "purchasing.order.cancel" },
        );
      }
    }

    // Stock-in status is driven by the goods-receipt (GRN) flow, never set by hand.
    if (
      target === PurchaseOrderStatus.PARTIALLY_RECEIVED ||
      target === PurchaseOrderStatus.RECEIVED
    ) {
      throw new AppError(
        ErrorCode.INVALID_STATUS,
        400,
        "Receipt status is set automatically when goods are received against the LPO.",
      );
    }

    if (
      target === PurchaseOrderStatus.CLOSED &&
      !userPermissions.includes("purchasing.order.receive")
    ) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        403,
        "Permission denied: purchasing.order.receive",
        { requiredPermission: "purchasing.order.receive" },
      );
    }

    if (target === PurchaseOrderStatus.ACKNOWLEDGED) {
      if (!userPermissions.includes("purchasing.order.acknowledge")) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "Permission denied: purchasing.order.acknowledge",
          { requiredPermission: "purchasing.order.acknowledge" },
        );
      }
      if (isRequester) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "Segregation of Duties Violation: You cannot acknowledge an LPO you raised yourself.",
        );
      }
    }

    // Sending an LPO back from a review stage: the requester can withdraw it,
    // otherwise only someone who reviews LPOs (Finance or an approver) can.
    if (
      target === PurchaseOrderStatus.DRAFT &&
      (po.status === PurchaseOrderStatus.SUBMITTED ||
        po.status === PurchaseOrderStatus.ACKNOWLEDGED)
    ) {
      const isReviewer =
        userPermissions.includes("purchasing.order.acknowledge") ||
        userPermissions.some((p) => p.startsWith("purchasing.order.approve_"));
      if (!isRequester && !isReviewer) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "Only the requester, Finance, or an approver can return an LPO to draft.",
        );
      }
    }
  }

  /**
   * Validates state machine transitions
   */
  private isValidStateTransition(
    currentStatus: PurchaseOrderStatus,
    newStatus: PurchaseOrderStatus,
  ): boolean {
    return VALID_STATE_TRANSITIONS[currentStatus]?.includes(newStatus) ?? false;
  }

  /**
   * Receive Goods
   */
  async receiveGoods(
    id: string,
    userId: string,
    data: {
      warehouseId?: string;
      items: { poItemId: string; quantity: number }[];
      allowOverReceive?: boolean;
      notes?: string;
    },
  ) {
    if (!data || !Array.isArray(data.items) || data.items.length === 0 ||
      data.items.some((item) => !item || typeof item.poItemId !== "string" ||
        !item.poItemId.trim() || !Number.isInteger(item.quantity) || item.quantity <= 0)) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        "Each receipt item requires a poItemId and a positive whole quantity",
      );
    }
    if (new Set(data.items.map((item) => item.poItemId)).size !== data.items.length) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, 400, "Duplicate PO lines in receipt");
    }

    // RBAC: Check warehouse clerk role
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        roles: { include: { role: true } },
      },
    });

    const allowedRoles = ["WAREHOUSE_CLERK", "WAREHOUSE_MANAGER", "ADMIN"];
    const hasPermission = user?.roles.some((r) =>
      allowedRoles.includes(r.role.code.toUpperCase()),
    );

    if (!hasPermission) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        403,
        "Only warehouse staff can receive goods",
      );
    }

    return prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({
        where: { id },
        include: { items: { include: { product: true } }, branch: true, vendor: true },
      });

      if (!po) throw new AppError(ErrorCode.NOT_FOUND, 404, "PO not found");
      if (
        po.status !== PurchaseOrderStatus.APPROVED &&
        po.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED
      ) {
        throw new AppError(
          ErrorCode.INVALID_STATUS,
          400,
          "PO must be APPROVED or PARTIALLY_RECEIVED to receive goods",
        );
      }

      const receivingStock = data.items.some((entry) => {
        const line = po.items.find((item) => item.id === entry.poItemId);
        return line?.lineType === "STOCKED" && entry.quantity > 0;
      });
      if (receivingStock && !data.warehouseId) throw new AppError(ErrorCode.BAD_REQUEST, 400, "Warehouse is required for stocked items");
      if (data.warehouseId) {
        const warehouse = await tx.warehouse.findUnique({ where: { id: data.warehouseId } });
        if (!warehouse) throw new AppError(ErrorCode.NOT_FOUND, 404, "Warehouse not found");
        if (warehouse.branchId !== po.branchId) throw new AppError(ErrorCode.VALIDATION_ERROR, 400, "Warehouse must belong to the PO branch");
      }

      // Generate GRN number
      const lastGRN = await tx.goodsReceiptNote.findFirst({
        orderBy: { createdAt: "desc" as const },
        select: { grnNumber: true },
      });

      const grnNumber =
        "GRN-" +
        (lastGRN
          ? (parseInt(lastGRN.grnNumber.split("-")[1]) + 1)
              .toString()
              .padStart(6, "0")
          : "000001");

      // Create GRN
      const grn = await tx.goodsReceiptNote.create({
        data: {
          grnNumber,
          purchaseOrderId: id,
          receivedById: userId,
          notes: data.notes || "",
          status: "COMPLETED",
        },
      });

      const grnItems = [];
      let billAmount = 0;
      let stockedAmount = 0;
      let nonStockAmount = 0;

      for (const receivedItem of data.items) {
        if (receivedItem.quantity <= 0) continue;

        const poItem = po.items.find((item) => item.id === receivedItem.poItemId);
        if (!poItem) {
          throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            400,
            `PO line ${receivedItem.poItemId} is not in this PO`,
          );
        }

        const remaining = poItem.quantity - poItem.receivedQuantity;
        if (receivedItem.quantity > remaining && !data.allowOverReceive) {
          throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            400,
            `Cannot receive ${receivedItem.quantity} of ${poItem.product?.name ?? poItem.description}. Only ${remaining} units remaining.`,
          );
        }

        const newReceivedQty = poItem.receivedQuantity + receivedItem.quantity;

        // 1. Update PO Item
        await tx.purchaseOrderItem.update({
          where: { id: poItem.id },
          data: { receivedQuantity: newReceivedQty },
        });

        // 2. Create GRN Item
        const grnItem = await tx.gRNItem.create({
          data: {
            grnId: grn.id,
            poItemId: poItem.id,
            productId: poItem.productId,
            qtyReceived: receivedItem.quantity,
          },
        });

        grnItems.push(grnItem);

        // 3. Create a FIFO cost-lot batch + update the Inventory ledger, in
        // one canonical call. Cost basis is the price actually paid on the
        // PO line (poItem.unitPrice), not the product's reference
        // cost_price — this is the real transaction cost the batch should
        // carry for accurate COGS later.
        //
        // NOTE: previously this was a raw `tx.inventory.upsert` that never
        // created a StockBatch at all, meaning nothing purchased through the
        // normal PO → GRN flow had a FIFO cost lot to deplete from — any
        // FIFO-based COGS calculation for that stock would have found zero
        // available batches.
        if (poItem.lineType === "STOCKED" && poItem.productId && data.warehouseId) {
          await InventoryService.receiveStock(tx, {
            productId: poItem.productId,
            warehouseId: data.warehouseId,
            quantity: receivedItem.quantity,
            unitCost: poItem.unitPrice,
            grnItemId: grnItem.id,
            userId,
            reference: `GRN ${grnNumber}`,
          });
        }
        const lineValue = receivedItem.quantity * poItem.unitPrice;
        if (poItem.lineType === "STOCKED") stockedAmount += lineValue;
        else nonStockAmount += lineValue;
        billAmount += lineValue;
      }

      // 4. Update PO Status
      const freshPoItems = await tx.purchaseOrderItem.findMany({ where: { purchaseOrderId: id } });
      const newStatus = freshPoItems.every((item) => item.receivedQuantity >= item.quantity)
          ? PurchaseOrderStatus.RECEIVED
          : PurchaseOrderStatus.PARTIALLY_RECEIVED;

      const updatedPO = await tx.purchaseOrder.update({
        where: { id },
        data: {
          status: newStatus,
          updatedAt: new Date(),
        },
        include: {
          items: {
            include: {
              product: true,
              grnItems: { include: { goodsReceiptNote: true } },
            },
          },
          grns: {
            include: {
              receivedBy: { select: { id: true, email: true, name: true } },
              items: { include: { product: true } },
            },
            orderBy: { createdAt: "desc" as const },
          },
        },
      });

      // 5. Record the vendor bill for the goods actually received in this
      // GRN and update how much is owed to the vendor. Mirrors the AR side
      // (SalesDocument invoice -> Customer.currentBalance): one bill per
      // GRN, due date derived from the vendor's payment terms.
      // The LPO adds VAT on top of the unit prices, so the vendor bill has to as
      // well, and the same figures go to the ledger. Whole shillings, rounded
      // once here so the bill, the ledger entry and the vendor balance agree.
      const vatRate = po.subtotal > 0 ? po.tax / po.subtotal : 0.16;
      const inventoryAmount = Math.round(stockedAmount);
      const nonStockPurchases = Math.round(nonStockAmount);
      const vatAmount = Math.round(billAmount * vatRate);
      const billTotal = inventoryAmount + nonStockPurchases + vatAmount;

      if (billTotal > 0) {
        const dueDate = new Date();
        dueDate.setDate(dueDate.getDate() + parsePaymentTermsDays(po.vendor.paymentTerms));

        await tx.accountPayable.create({
          data: {
            bill_no: grnNumber,
            vendorId: po.vendorId,
            vendor_name: po.vendor.name,
            vendor_email: po.vendor.email,
            vendor_phone: po.vendor.phone,
            branch_id: po.branchId,
            grnId: grn.id,
            total_amount: billTotal,
            balance: billTotal,
            due_date: dueDate,
            notes: `Goods received against PO ${po.poNumber}`,
          },
        });

        await tx.vendor.update({
          where: { id: po.vendorId },
          data: { currentBalance: { increment: billTotal } },
        });

        // Dr Inventory / Non-stock purchases / Input VAT, Cr Accounts Payable.
        // Refuses to post (and so rolls the whole receipt back) when there is no
        // open fiscal period, rather than leaving a bill with no ledger entry.
        await AccountingService.recordGoodsReceipt(tx, {
          grnId: grn.id,
          grnNumber,
          poNumber: po.poNumber,
          vendorName: po.vendor.name,
          branchId: po.branchId,
          userId,
          inventoryAmount,
          nonStockAmount: nonStockPurchases,
          vatAmount,
        });

        // Input VAT register, for the VAT3 return.
        if (vatAmount > 0) {
          await VATService.recordVATTransaction(tx, {
            vatType: "INPUT",
            sourceType: "GRN",
            sourceId: grn.id,
            taxableAmount: new Prisma.Decimal(inventoryAmount + nonStockPurchases),
            vatRate: new Prisma.Decimal(Math.round(vatRate * 10000) / 100),
            vatAmount: new Prisma.Decimal(vatAmount),
            isClaimable: true,
            branchId: po.branchId,
            createdBy: userId,
          });
        }
      }

      return {
        grn,
        grnItems,
        updatedPO,
      };
    });
  }

  /**
   * Soft-Delete (Deactivate) a Vendor
   *
   * Prevents deletion if vendor has active Purchase Orders.
   * Uses soft-delete (isActive = false) for audit trail integrity.
   */
  async deleteVendor(vendorId: string): Promise<Vendor> {
    const vendor = await prisma.vendor.findUnique({
      where: { id: vendorId },
    });

    if (!vendor) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        404,
        `Vendor not found with ID: ${vendorId}`,
      );
    }

    // Check if vendor has active LPOs
    const activePOs = await prisma.purchaseOrder.count({
      where: {
        vendorId,
        status: {
          in: [
            PurchaseOrderStatus.DRAFT,
            PurchaseOrderStatus.SUBMITTED,
            PurchaseOrderStatus.ACKNOWLEDGED,
            PurchaseOrderStatus.APPROVED,
            PurchaseOrderStatus.PARTIALLY_RECEIVED,
          ],
        },
      },
    });

    if (activePOs > 0) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        400,
        `Cannot deactivate vendor "${vendor.name}": ${activePOs} active LPO(s) exist. ` +
          `Please cancel or complete these LPOs before deactivating the vendor.`,
      );
    }

    // Soft delete: Set isActive = false (recommended for audit trail)
    return prisma.vendor.update({
      where: { id: vendorId },
      data: { isActive: false },
    });
  }
}

export type Vendor = Awaited<ReturnType<typeof prisma.vendor.findUnique>>;
