/**
 * Product Routes
 * /products
 */

import { Router } from "express";
import { ProductService } from "../services/product.service";
import { authMiddleware as authenticate } from '@core/middleware/auth';
import { requirePermission } from "../../../middleware/rbac.middleware";
import { AppError, ErrorCode } from '@core/errors/errors';
import { toTitleCase } from "../category.util";
import { createUploadSignature } from "../cloudinary.util";

const router = Router();
const productService = new ProductService();

// Create new product
router.post("/", authenticate, requirePermission('inventory.product.manage'), async (req, res, next) => {
  try {
    const product = await productService.createProduct(req.body);
    res.status(201).json({
      success: true,
      data: product,
    });
  } catch (error) {
    next(error);
  }
});

// Signed parameters so the browser can upload a product image straight to Cloudinary.
router.post("/image-signature", authenticate, requirePermission('inventory.product.manage'), (_req, res, next) => {
  try {
    res.json({ success: true, data: createUploadSignature() });
  } catch (error) {
    next(error);
  }
});

// Bulk-import products from a parsed spreadsheet (Import Products dialog).
// Body: { branchId, vendorId, products: [{ sku, name, category?, quantity?, cost_price, unit_price, status?, reorder_level? }] }
// Partial success is expected — a bad row is reported per-row, not a 4xx for the whole batch.
router.post("/bulk-import", authenticate, requirePermission('inventory.product.manage'), async (req, res, next) => {
  try {
    const { branchId, vendorId, products } = req.body;

    if (!branchId || !vendorId) {
      throw new AppError(ErrorCode.BAD_REQUEST, 400, "branchId and vendorId are required");
    }
    if (!Array.isArray(products) || products.length === 0) {
      throw new AppError(ErrorCode.BAD_REQUEST, 400, "products array is required and must not be empty");
    }
    if (products.length > 2000) {
      throw new AppError(ErrorCode.BAD_REQUEST, 400, "Maximum 2000 products per import — split the file into smaller batches");
    }

    const result = await productService.bulkImportProducts({ branchId, vendorId, products });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

// Get all products with pagination and filters
router.get("/", authenticate, requirePermission('inventory.product.view'), async (req, res, next) => {
  try {
    const { page = "1", limit = "50", search, category, status, branchId, vendorId, showInactive, stockedHere, sortBy, sortOrder } = req.query;

    const result = await productService.getProducts({
      page: parseInt(page as string),
      limit: parseInt(limit as string),
      search: search as string,
      category: category as string,
      status: status as string,
      branchId: branchId as string,
      vendorId: vendorId as string,
      showInactive: showInactive === "true",
      stockedHere: stockedHere === "true",
      // The service only accepts a fixed list of sortable columns.
      sortBy: typeof sortBy === "string" ? sortBy : undefined,
      sortOrder: sortOrder === "desc" ? "desc" : "asc",
    });

    res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

// Get all categories
// NOTE: must be registered BEFORE router.get("/:id") below. Express matches routes
// in registration order, so if "/:id" comes first it swallows "/categories"
// (id = "categories") and this handler is never reached.
router.get("/categories", authenticate, requirePermission('inventory.product.view'), async (req, res, next) => {
  try {
    const { prisma } = await import('@core/database/db');

    // Get all categories with their subcategories
    const categories = await prisma.category.findMany({
      include: {
        subcategories: {
          orderBy: { name: 'asc' }
        }
      },
      orderBy: { name: 'asc' }
    });

    res.json({
      success: true,
      data: { categories }
    });
  } catch (error) {
    next(error);
  }
});

// Get product by ID
router.get("/:id", authenticate, requirePermission('inventory.product.view'), async (req, res, next) => {
  try {
    const product = await productService.getProductById(req.params.id as string);

    if (!product) {
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Product not found");
    }

    res.json({
      success: true,
      data: product,
    });
  } catch (error) {
    next(error);
  }
});

// Update product (PUT - full replacement)
router.put("/:id", authenticate, requirePermission('inventory.product.manage'), async (req, res, next) => {
  try {
    const product = await productService.updateProduct(req.params.id as string, req.body, (req as any).user?.userId);
    res.json({
      success: true,
      data: product,
    });
  } catch (error) {
    next(error);
  }
});

// Update product (PATCH - partial update)
router.patch("/:id", authenticate, requirePermission('inventory.product.manage'), async (req, res, next) => {
  try {
    const product = await productService.updateProduct(req.params.id as string, req.body, (req as any).user?.userId);
    res.json({
      success: true,
      data: product,
    });
  } catch (error) {
    next(error);
  }
});

// Cost / selling price change log for one product
router.get("/:id/price-history", authenticate, requirePermission('inventory.product.view'), async (req, res, next) => {
  try {
    const history = await productService.getPriceHistory(req.params.id as string);
    res.json({ success: true, data: history });
  } catch (error) {
    next(error);
  }
});

// Ask for a vendor change. Needs approval (Approvals page) before the vendor actually changes.
router.post("/:id/vendor-change", authenticate, requirePermission('inventory.product.manage'), async (req, res, next) => {
  try {
    const user = (req as any).user;
    const { vendorId, notes } = req.body ?? {};
    const request = await productService.requestVendorChange(
      user?.userId,
      user?.branchId ?? null,
      req.params.id as string,
      vendorId,
      typeof notes === "string" ? notes : undefined,
    );
    res.status(201).json({ success: true, data: request });
  } catch (error) {
    next(error);
  }
});

// Change reorder level / reorder quantity for one branch (no stock change).
router.patch("/:id/reorder-levels", authenticate, requirePermission('inventory.product.manage'), async (req, res, next) => {
  try {
    const { branchId, reorder_level, reorder_quantity } = req.body ?? {};
    const record = await productService.updateReorderLevels(req.params.id as string, {
      branchId,
      reorder_level,
      reorder_quantity,
    });
    res.json({ success: true, data: record });
  } catch (error) {
    next(error);
  }
});

// Search products for POS with stock information
router.get("/search/pos", authenticate, requirePermission('inventory.product.view'), async (req, res, next) => {
  try {
    const { q, branchId, limit = "20" } = req.query;

    if (!q || !branchId) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "Search query (q) and branchId are required"
      );
    }

    const products = await productService.searchProductsForPOS({
      search: q as string,
      branchId: branchId as string,
      limit: parseInt(limit as string),
    });

    res.json({
      success: true,
      data: products,
    });
  } catch (error) {
    next(error);
  }
});

// Restore a deactivated product
router.post("/:id/restore", authenticate, requirePermission('inventory.product.manage'), async (req, res, next) => {
  try {
    const product = await productService.restoreProduct(req.params.id as string);
    res.json({ success: true, data: product });
  } catch (error) {
    next(error);
  }
});

// Deactivate product (soft delete). Refused while it has stock or open documents.
router.delete("/:id", authenticate, requirePermission('inventory.product.manage'), async (req, res, next) => {
  try {
    await productService.deleteProduct(req.params.id as string);
    res.json({
      success: true,
      message: "Product deactivated",
    });
  } catch (error) {
    next(error);
  }
});

// Create category
router.post("/categories", authenticate, requirePermission('inventory.product.manage'), async (req, res, next) => {
  try {
    const { prisma } = await import('@core/database/db');
    const { name: rawName } = req.body;
    // Stored in Title Case; "LIGHTING" and "Lighting" are the same category.
    const name = typeof rawName === "string" ? toTitleCase(rawName) : "";

    if (!name) {
      throw new AppError(ErrorCode.BAD_REQUEST, 400, "Category name is required");
    }

    const duplicate = await prisma.category.findFirst({
      where: { name: { equals: name, mode: "insensitive" } },
      select: { name: true },
    });
    if (duplicate) {
      throw new AppError(ErrorCode.ALREADY_EXISTS, 409, `Category "${duplicate.name}" already exists`);
    }

    const category = await prisma.category.create({
      data: { name }
    });

    res.status(201).json({
      success: true,
      data: category
    });
  } catch (error) {
    next(error);
  }
});

// Delete category
router.delete("/categories/:id", authenticate, requirePermission('inventory.product.manage'), async (req, res, next) => {
  try {
    const { prisma } = await import('@core/database/db');
    
    // Refuse while any product (active or deactivated) still uses this category.
    const categoryToDelete = await prisma.category.findUnique({
      where: { id: req.params.id as string },
      select: { name: true },
    });
    if (!categoryToDelete) {
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Category not found");
    }
    const productsUsingCategory = await prisma.product.count({
      where: { category: { equals: categoryToDelete.name, mode: "insensitive" } },
    });
    if (productsUsingCategory > 0) {
      throw new AppError(
        ErrorCode.INVALID_STATUS,
        409,
        `${productsUsingCategory} product(s) use "${categoryToDelete.name}". Move them to another category first.`,
      );
    }

    // Delete subcategories first
    await prisma.subcategory.deleteMany({
      where: { categoryId: req.params.id as string }
    });

    // Delete category
    await prisma.category.delete({
      where: { id: req.params.id as string }
    });

    res.json({
      success: true,
      message: "Category deleted successfully"
    });
  } catch (error) {
    next(error);
  }
});

// Create subcategory
router.post("/categories/:categoryId/subcategories", authenticate, requirePermission('inventory.product.manage'), async (req, res, next) => {
  try {
    const { prisma } = await import('@core/database/db');
    const { name: rawName } = req.body;
    const name = typeof rawName === "string" ? toTitleCase(rawName) : "";
    const categoryId = req.params.categoryId as string;

    if (!name) {
      throw new AppError(ErrorCode.BAD_REQUEST, 400, "Subcategory name is required");
    }

    const parent = await prisma.category.findUnique({
      where: { id: categoryId },
      select: { id: true },
    });
    if (!parent) {
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Category not found");
    }
    const duplicateSub = await prisma.subcategory.findFirst({
      where: { categoryId, name: { equals: name, mode: "insensitive" } },
      select: { name: true },
    });
    if (duplicateSub) {
      throw new AppError(ErrorCode.ALREADY_EXISTS, 409, `Subcategory "${duplicateSub.name}" already exists in this category`);
    }

    const subcategory = await prisma.subcategory.create({
      data: { 
        name,
        categoryId 
      }
    });

    res.status(201).json({
      success: true,
      data: subcategory
    });
  } catch (error) {
    next(error);
  }
});

// Delete subcategory
router.delete("/categories/:categoryId/subcategories/:subcategoryId", authenticate, requirePermission('inventory.product.manage'), async (req, res, next) => {
  try {
    const { prisma } = await import('@core/database/db');
    
    const subToDelete = await prisma.subcategory.findUnique({
      where: { id: req.params.subcategoryId as string },
      include: { category: { select: { name: true } } },
    });
    if (!subToDelete) {
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Subcategory not found");
    }
    const productsUsingSub = await prisma.product.count({
      where: {
        category: { equals: subToDelete.category.name, mode: "insensitive" },
        subcategory: { equals: subToDelete.name, mode: "insensitive" },
      },
    });
    if (productsUsingSub > 0) {
      throw new AppError(
        ErrorCode.INVALID_STATUS,
        409,
        `${productsUsingSub} product(s) use "${subToDelete.name}". Move them to another subcategory first.`,
      );
    }

    await prisma.subcategory.delete({
      where: { id: req.params.subcategoryId as string }
    });

    res.json({
      success: true,
      message: "Subcategory deleted successfully"
    });
  } catch (error) {
    next(error);
  }
});

export default router;
