import { prisma } from "@core/database/db";
import { AppError, ErrorCode } from "@core/errors/errors";
import { logger } from "@core/utils/logger";
import { InventoryService } from "../../inventory/services/inventory.service";
import { resolveCategory, sameName } from "../category.util";
import { isTrustedImageUrl } from "../cloudinary.util";
import workflow from "../../workflow/workflow.service";

// Costs keep cents (2 decimals). Selling prices are whole shillings and include VAT.
const roundCost = (n: number) => Math.round(n * 100) / 100;

const PRODUCT_TYPES = ["physical", "digital", "service"];
const PRODUCT_STATUSES = ["active", "inactive", "discontinued"];

const badRequest = (message: string) =>
  new AppError(ErrorCode.BAD_REQUEST, 400, message);

/**
 * Validates and normalises a create/update body. The route passes req.body
 * straight through, so nothing here can be assumed to be the right type.
 *  - SKU: trimmed and uppercased (duplicates are compared case-insensitively)
 *  - UPC / barcode: trimmed, empty becomes null
 *  - prices, tax, stock numbers: finite numbers in a sane range
 *  - product_type / status: must be one of the allowed values
 * Returns a copy; throws a 400 describing the first problem.
 */
function cleanProductInput(
  input: Partial<CreateProductDTO>,
  mode: "create" | "update",
): Partial<CreateProductDTO> {
  const data: any = { ...(input ?? {}) };
  const isNum = (v: unknown): v is number =>
    typeof v === "number" && Number.isFinite(v);
  const has = (k: string) => data[k] !== undefined;

  // Required text
  for (const key of ["sku", "name"] as const) {
    if (has(key)) {
      if (typeof data[key] !== "string" || !data[key].trim()) {
        throw badRequest(`${key === "sku" ? "SKU" : "Product name"} is required`);
      }
      data[key] = data[key].trim();
    } else if (mode === "create") {
      throw badRequest(`${key === "sku" ? "SKU" : "Product name"} is required`);
    }
  }
  if (has("sku")) data.sku = data.sku.toUpperCase();

  // Barcodes
  for (const key of ["upc", "barcode"] as const) {
    if (has(key) && data[key] !== null) {
      if (typeof data[key] !== "string") throw badRequest(`${key} must be text`);
      data[key] = data[key].trim() || null;
    }
  }

  // Prices: cost may be 0 (samples), selling price must be above 0
  if (mode === "create" || has("cost_price")) {
    if (!isNum(data.cost_price) || data.cost_price < 0) {
      throw badRequest("Cost price must be a number, 0 or more");
    }
  }
  if (mode === "create" || has("unit_price")) {
    if (!isNum(data.unit_price) || data.unit_price <= 0) {
      throw badRequest("Selling price must be a number greater than 0");
    }
  }

  if (has("tax_rate") && data.tax_rate !== null) {
    if (!isNum(data.tax_rate) || data.tax_rate < 0 || data.tax_rate > 1) {
      throw badRequest(
        "tax_rate must be a fraction between 0 and 1 (for example 0.16 for 16%)",
      );
    }
  }

  // Image link (uploaded to Cloudinary by the browser)
  if (has("image_url") && data.image_url !== null) {
    if (typeof data.image_url !== "string") throw badRequest("image_url must be text");
    data.image_url = data.image_url.trim() || null;
    if (
      data.image_url !== null &&
      (data.image_url.length > 500 || !isTrustedImageUrl(data.image_url))
    ) {
      throw badRequest(
        "image_url must be an https link to an image uploaded through the product form",
      );
    }
  }

  // Whole-number fields
  for (const key of ["quantity", "reorder_level", "reorder_quantity", "lead_time_days"]) {
    if (has(key) && data[key] !== null) {
      if (!isNum(data[key]) || !Number.isInteger(data[key]) || data[key] < 0) {
        throw badRequest(`${key} must be a whole number, 0 or more`);
      }
    }
  }

  // Measurements
  for (const key of ["weight", "length", "width", "height"]) {
    if (has(key) && data[key] !== null) {
      if (!isNum(data[key]) || data[key] < 0) {
        throw badRequest(`${key} must be a number, 0 or more`);
      }
    }
  }

  if (has("product_type") && !PRODUCT_TYPES.includes(data.product_type)) {
    throw badRequest(`product_type must be one of: ${PRODUCT_TYPES.join(", ")}`);
  }
  if (has("status") && !PRODUCT_STATUSES.includes(data.status)) {
    throw badRequest(`status must be one of: ${PRODUCT_STATUSES.join(", ")}`);
  }

  if (mode === "create") {
    if (typeof data.vendorId !== "string" || !data.vendorId) {
      throw badRequest("Vendor is required");
    }
    if (typeof data.branchId !== "string" || !data.branchId) {
      throw badRequest("Branch is required");
    }
  }

  return data;
}

/** SKU duplicates are compared case-insensitively. */
async function assertSkuFree(sku: string, excludeId?: string) {
  const clash = await prisma.product.findFirst({
    where: {
      sku: { equals: sku, mode: "insensitive" },
      ...(excludeId && { id: { not: excludeId } }),
    },
    select: { sku: true },
  });
  if (clash) {
    throw new AppError(
      ErrorCode.ALREADY_EXISTS,
      409,
      `Product with SKU "${clash.sku}" already exists`,
    );
  }
}

/**
 * A UPC or barcode may belong to one product only, and the two columns are
 * checked against each other, so a barcode cannot equal another product's UPC.
 */
async function assertCodesFree(
  codes: Array<string | null | undefined>,
  excludeId?: string,
) {
  const wanted = Array.from(new Set(codes.filter((c): c is string => !!c)));
  if (wanted.length === 0) return;
  const clash = await prisma.product.findFirst({
    where: {
      ...(excludeId && { id: { not: excludeId } }),
      OR: [{ upc: { in: wanted } }, { barcode: { in: wanted } }],
    },
    select: { sku: true, upc: true, barcode: true },
  });
  if (clash) {
    const code = wanted.find((c) => c === clash.upc || c === clash.barcode) ?? wanted[0];
    throw new AppError(
      ErrorCode.ALREADY_EXISTS,
      409,
      `Barcode/UPC "${code}" is already used by product ${clash.sku}`,
    );
  }
}

interface CreateProductDTO {
  sku: string;
  upc?: string | null;
  barcode?: string | null;
  name: string;
  description?: string | null;
  category?: string | null;
  subcategory?: string | null;
  product_type?: "physical" | "digital" | "service";
  cost_price: number;
  unit_price: number;
  tax_rate?: number;
  unit_of_measurement?: string;
  weight?: number | null;
  weight_unit?: string | null;
  length?: number | null;
  width?: number | null;
  height?: number | null;
  dimension_unit?: string | null;
  image_url?: string | null;
  vendorId: string; // Mandatory vendor assignment
  supplier_part_number?: string | null;
  lead_time_days?: number | null;
  status?: "active" | "inactive" | "discontinued";
  // Branch & Warehouse inventory (moved to BranchInventory)
  branchId: string; // Required: which branch this product is being added to
  quantity?: number; // Initial quantity for this branch
  reorder_level?: number; // Branch-specific reorder level
  reorder_quantity?: number; // Branch-specific reorder quantity
  // Optional: warehouse (inside the chosen branch) that receives the opening stock.
  warehouseId?: string;
}

interface GetProductsQuery {
  page: number;
  limit: number;
  search?: string;
  category?: string;
  status?: string;
  branchId?: string; // Branch-specific inventory filtering
  vendorId?: string; // Vendor-specific filtering
  showInactive?: boolean; // true = list deactivated products only
  stockedHere?: boolean; // with branchId: only products that have a record at that branch
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

export class ProductService {
  /**
   * Get the main warehouse (first warehouse by creation date)
   */
  private async getMainWarehouse() {
    const mainWarehouse = await prisma.warehouse.findFirst({
      where: { isActive: true },
      orderBy: { createdAt: "asc" },
    });

    if (!mainWarehouse) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        404,
        "No active warehouse found. Please create a warehouse first.",
      );
    }

    return mainWarehouse;
  }

  /**
   * Create a new product
   */
  async createProduct(input: CreateProductDTO) {
    try {
      const data = cleanProductInput(input, "create") as CreateProductDTO;
      // --- Pre-flight checks (outside transaction to minimise tx duration) ---

      await assertSkuFree(data.sku);
      await assertCodesFree([data.upc, data.barcode]);

      const vendor = await prisma.vendor.findUnique({
        where: { id: data.vendorId },
        select: { id: true },
      });
      if (!vendor) {
        throw new AppError(ErrorCode.NOT_FOUND, 404, "Specified vendor not found");
      }

      // Category / subcategory must exist in the category tables; store the canonical names.
      const resolvedCategory = await resolveCategory(
        prisma,
        data.category,
        data.subcategory,
        { create: false },
      );
      data.category = resolvedCategory.category;
      data.subcategory = resolvedCategory.subcategory;

      // Verify branch and its warehouses exist
      const branch = await prisma.branch.findUnique({
        where: { id: data.branchId },
        // Oldest first, so "the branch's first warehouse" is predictable.
        include: {
          warehouses: { where: { isActive: true }, orderBy: { createdAt: "asc" } },
        },
      });
      if (!branch) {
        throw new AppError(
          ErrorCode.NOT_FOUND,
          404,
          "Specified branch not found",
        );
      }
      if (branch.warehouses.length === 0) {
        throw new AppError(
          ErrorCode.NOT_FOUND,
          404,
          "Branch has no active warehouses",
        );
      }

      // Opening stock goes to the warehouse the user chose, which must belong to
      // the chosen branch. If none was chosen, use the branch's oldest active warehouse.
      let targetWarehouse = branch.warehouses[0]!;
      if (data.warehouseId) {
        const chosen = branch.warehouses.find((w) => w.id === data.warehouseId);
        if (!chosen) {
          throw new AppError(
            ErrorCode.BAD_REQUEST,
            400,
            "The selected warehouse does not belong to the selected branch (or is inactive)",
          );
        }
        targetWarehouse = chosen;
      }

      if (
        data.tax_rate !== undefined &&
        data.tax_rate !== null &&
        (typeof data.tax_rate !== "number" || data.tax_rate < 0 || data.tax_rate > 1)
      ) {
        throw new AppError(
          ErrorCode.BAD_REQUEST,
          400,
          "tax_rate must be a fraction between 0 and 1 (for example 0.16 for 16%)",
        );
      }

      // ?? (not ||) so an explicit 0 is kept: 0 stock, 0 reorder level, 0% tax.
      const initialQuantity = data.quantity ?? 0;
      const reorderLevel = data.reorder_level ?? 10;
      const reorderQuantity = data.reorder_quantity ?? 20;

      // Determine inventory status based on quantity
      let inventoryStatus: "in_stock" | "low_stock" | "out_of_stock" =
        "in_stock";
      if (initialQuantity === 0) {
        inventoryStatus = "out_of_stock";
      } else if (initialQuantity < reorderLevel) {
        inventoryStatus = "low_stock";
      }

      // Create the product and branch inventory in a transaction
      // Timeout raised to 15s — remote DB + audit log middleware adds latency
      const result = await prisma.$transaction(
        async (tx) => {
          // 1. Create the master product
          const product = await tx.product.create({
            data: {
              sku: data.sku,
              upc: data.upc || null,
              barcode: data.barcode || null,
              name: data.name,
              description: data.description || null,
              category: data.category || null,
              subcategory: data.subcategory || null,
              product_type: data.product_type || "physical",
              // Cost keeps cents; selling price is whole shillings (includes VAT).
              cost_price: roundCost(data.cost_price),
              unit_price: Math.round(data.unit_price),
              tax_rate: data.tax_rate ?? 0.16, // 0 is valid (zero-rated / exempt)
              unit_of_measurement: data.unit_of_measurement || "pcs",
              weight: data.weight || null,
              weight_unit: data.weight_unit || null,
              length: data.length || null,
              width: data.width || null,
              height: data.height || null,
              dimension_unit: data.dimension_unit || null,
              image_url: data.image_url || null,
              vendorId: data.vendorId,
              supplier_part_number: data.supplier_part_number || null,
              lead_time_days: data.lead_time_days || null,
              status: data.status || "active",
            },
          });

          // 2. Create BranchInventory record for localised inventory
          await tx.branchInventory.create({
            data: {
              productId: product.id,
              branchId: data.branchId,
              quantity: initialQuantity,
              reorder_level: reorderLevel,
              reorder_quantity: reorderQuantity,
              reserved: 0,
              available: initialQuantity,
              status: inventoryStatus,
              last_counted: new Date(),
            },
          });

          // 3. Create warehouse-level stock. Initial stock with quantity > 0
          // must go through InventoryService.receiveStock — it's the only
          // path that also creates a StockBatch cost lot, which is what FIFO
          // depletion (every POS sale) actually reads from. A bare
          // tx.inventory.create() here made Inventory.quantity look correct
          // everywhere in the UI while leaving zero StockBatch rows behind,
          // so the very first sale of a newly-added product failed with
          // "Insufficient stock: ... available 0" despite the product page
          // showing full stock. receiveStock also re-syncs BranchInventory
          // itself, so the row created in step 2 above gets its
          // quantity/available/status recalculated from the real ledger
          // while keeping the reorder_level/reorder_quantity just set on it.
          const primaryWarehouse = targetWarehouse;
          if (initialQuantity > 0) {
            await InventoryService.receiveStock(tx, {
              productId: product.id,
              warehouseId: primaryWarehouse!.id,
              quantity: initialQuantity,
              unitCost: roundCost(data.cost_price),
              reference: "Initial stock on product creation",
            });
          } else {
            await tx.inventory.create({
              data: {
                productId: product.id,
                warehouseId: primaryWarehouse!.id,
                quantity: 0,
                reserved: 0,
                available: 0,
                status: "out_of_stock",
                last_counted: new Date(),
              },
            });
          }

          return product;
        },
        {
          timeout: 15000, // 15s — accommodates remote DB latency + audit log writes
        },
      );

      logger.info(
        {
          productId: result.id,
          productName: result.name,
          branchId: data.branchId,
          initialQuantity,
        },
        `Product created and allocated to branch`,
      );

      return result;
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      // Two requests racing past the checks hit the database unique index.
      if ((error as { code?: string })?.code === "P2002") {
        throw new AppError(
          ErrorCode.ALREADY_EXISTS,
          409,
          "A product with this SKU or UPC already exists",
        );
      }
      logger.error(error as Error, "Error creating product");
      throw new AppError(
        ErrorCode.INTERNAL_ERROR,
        500,
        "Failed to create product",
      );
    }
  }

  /**
   * Bulk-import products from a parsed spreadsheet (e.g. the Product
   * Catalogue export re-uploaded, or any file with the same columns:
   * SKU, Name, Category, Quantity, Cost Price, Selling Price, Status,
   * Reorder Level).
   *
   * The export/import round trip never includes vendorId or branchId
   * (they aren't columns in the spreadsheet), but both are mandatory on
   * every product in this system — see createProduct()'s vendorId/branchId
   * comments. So the caller picks ONE branch and ONE vendor for the whole
   * batch up front, and every row in the file is created under that
   * branch/vendor pair.
   *
   * Unlike createProduct(), a single bad row must not fail the whole
   * import — each row gets its own try/catch and its own transaction, so
   * one duplicate SKU or missing price doesn't block the other 500 rows.
   * The branch/vendor existence check happens once, up front, since it's
   * the same for every row.
   */
  async bulkImportProducts(input: {
    branchId: string;
    vendorId: string;
    products: Array<{
      sku: string;
      name: string;
      category?: string | null;
      quantity?: number;
      cost_price: number;
      unit_price: number;
      status?: string;
      reorder_level?: number;
    }>;
  }) {
    const { branchId, vendorId, products } = input;

    // Validate branch + vendor once for the whole batch
    const branch = await prisma.branch.findUnique({
      where: { id: branchId },
      include: {
        warehouses: { where: { isActive: true }, orderBy: { createdAt: "asc" } },
      },
    });
    if (!branch) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        404,
        "Specified branch not found",
      );
    }
    if (branch.warehouses.length === 0) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        404,
        "Branch has no active warehouses",
      );
    }

    const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        404,
        "Specified vendor not found",
      );
    }

    const primaryWarehouse = branch.warehouses[0]!;
    const validStatuses = ["active", "inactive", "discontinued"];

    const results = {
      total: products.length,
      created: 0,
      failed: 0,
      errors: [] as Array<{ row: number; sku?: string; message: string }>,
    };

    for (let i = 0; i < products.length; i++) {
      const row = products[i]!;
      // +2 accounts for the header row and 1-based spreadsheet row numbering,
      // so the row number reported here matches what the user sees in Excel.
      const rowNum = i + 2;

      try {
        const sku = row.sku?.toString().trim().toUpperCase();
        const name = row.name?.toString().trim();
        // Cost keeps cents; the selling price is whole shillings and includes VAT.
        const costPrice = roundCost(Number(row.cost_price));
        const unitPrice = Math.round(Number(row.unit_price));

        if (!sku) throw new Error("SKU is required");
        if (!name) throw new Error("Product name is required");
        if (
          row.cost_price === undefined ||
          row.cost_price === null ||
          row.cost_price === ("" as any) ||
          isNaN(costPrice) ||
          costPrice < 0
        ) {
          throw new Error("Valid cost price is required");
        }
        if (
          row.unit_price === undefined ||
          row.unit_price === null ||
          row.unit_price === ("" as any) ||
          isNaN(unitPrice) ||
          unitPrice < 0
        ) {
          throw new Error("Valid selling price is required");
        }

        const existingSKU = await prisma.product.findFirst({
          where: { sku: { equals: sku, mode: "insensitive" } },
          select: { id: true },
        });
        if (existingSKU) {
          throw new Error(`SKU "${sku}" already exists`);
        }

        const initialQuantity =
          row.quantity !== undefined &&
          !isNaN(Number(row.quantity)) &&
          Number(row.quantity) > 0
            ? Math.floor(Number(row.quantity))
            : 0;
        const reorderLevel =
          row.reorder_level !== undefined &&
          !isNaN(Number(row.reorder_level)) &&
          Number(row.reorder_level) >= 0
            ? Math.floor(Number(row.reorder_level))
            : 10;
        const reorderQuantity = Math.max(reorderLevel * 2, 20);

        // Bulk import creates missing categories (Title Case) instead of failing the row.
        const resolvedCategory = await resolveCategory(
          prisma,
          row.category?.toString(),
          null,
          { create: true },
        );

        const statusValue = row.status?.toString().trim().toLowerCase();
        const status = validStatuses.includes(statusValue || "")
          ? (statusValue as "active" | "inactive" | "discontinued")
          : "active";

        let inventoryStatus: "in_stock" | "low_stock" | "out_of_stock" =
          "in_stock";
        if (initialQuantity === 0) inventoryStatus = "out_of_stock";
        else if (initialQuantity < reorderLevel) inventoryStatus = "low_stock";

        await prisma.$transaction(
          async (tx) => {
            const product = await tx.product.create({
              data: {
                sku,
                name,
                category: resolvedCategory.category,
                cost_price: costPrice,
                unit_price: unitPrice,
                tax_rate: 0.16,
                unit_of_measurement: "pcs",
                vendorId,
                status,
              },
            });

            await tx.branchInventory.create({
              data: {
                productId: product.id,
                branchId,
                quantity: initialQuantity,
                reorder_level: reorderLevel,
                reorder_quantity: reorderQuantity,
                reserved: 0,
                available: initialQuantity,
                status: inventoryStatus,
                last_counted: new Date(),
              },
            });

            // See createProduct()'s comment above — quantity > 0 must go
            // through receiveStock to create a StockBatch, or FIFO sales
            // depletion later fails with "available 0" despite this row
            // showing stock in the Products/Inventory UI.
            if (initialQuantity > 0) {
              await InventoryService.receiveStock(tx, {
                productId: product.id,
                warehouseId: primaryWarehouse.id,
                quantity: initialQuantity,
                unitCost: costPrice,
                reference: "Initial stock via bulk import",
              });
            } else {
              await tx.inventory.create({
                data: {
                  productId: product.id,
                  warehouseId: primaryWarehouse.id,
                  quantity: 0,
                  reserved: 0,
                  available: 0,
                  status: "out_of_stock",
                  last_counted: new Date(),
                },
              });
            }
          },
          { timeout: 15000 },
        );

        results.created++;
      } catch (err) {
        results.failed++;
        results.errors.push({
          row: rowNum,
          sku: row?.sku?.toString(),
          message: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }

    logger.info(
      {
        branchId,
        vendorId,
        total: results.total,
        created: results.created,
        failed: results.failed,
      },
      "Bulk product import completed",
    );

    return results;
  }

  /**
   * Get products with pagination and filters
   * Now supports branch-specific inventory queries
   */
  async getProducts(query: GetProductsQuery) {
    try {
      const { page, limit, search, category, status, branchId, vendorId } =
        query;
      const showInactive = query.showInactive === true;
      const skip = (page - 1) * limit;

      // Build filter conditions for products table
      // Deactivated products are hidden unless asked for (so they can be restored).
      const where: any = {
        isActive: !showInactive,
      };

      if (search) {
        where.OR = [
          { name: { contains: search, mode: "insensitive" } },
          { sku: { contains: search, mode: "insensitive" } },
          { barcode: { contains: search, mode: "insensitive" } },
          { upc: { contains: search, mode: "insensitive" } },
          { category: { contains: search, mode: "insensitive" } },
          { subcategory: { contains: search, mode: "insensitive" } },
          { description: { contains: search, mode: "insensitive" } },
        ];
      }

      if (branchId && query.stockedHere === true) {
        where.branchInventory = { some: { branchId } };
      }

      if (category) {
        where.category = category;
      }

      if (status) {
        where.status = status;
      }

      if (vendorId) {
        where.vendorId = vendorId;
      }

      // Sort by an allowed column only, with id as a tie-breaker so pages stay
      // stable. Anything else falls back to newest first.
      const SORT_COLUMNS: Record<string, string> = {
        name: "name",
        sku: "sku",
        category: "category",
        cost_price: "cost_price",
        price: "unit_price",
        createdAt: "createdAt",
      };
      const sortColumn = query.sortBy ? SORT_COLUMNS[query.sortBy] : undefined;
      const orderBy: any[] = sortColumn
        ? [{ [sortColumn]: query.sortOrder === "desc" ? "desc" : "asc" }, { id: "asc" }]
        : [{ createdAt: "desc" }, { id: "asc" }];

      // Get products and total count
      const [products, total] = await Promise.all([
        prisma.product.findMany({
          where,
          skip,
          take: limit,
          orderBy,
          include: {
            branchInventory: branchId
              ? {
                  where: { branchId },
                  include: { branch: true },
                }
              : {
                  include: { branch: true },
                },
          },
        }),
        prisma.product.count({ where }),
      ]);

      return {
        products,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      };
    } catch (error) {
      logger.error(error as Error, "Error fetching products");
      throw new AppError(
        ErrorCode.INTERNAL_ERROR,
        500,
        "Failed to fetch products",
      );
    }
  }

  /**
   * Get product by ID
   */
  async getProductById(id: string) {
    try {
      const product = await prisma.product.findUnique({
        where: { id },
        include: {
          inventory: {
            include: {
              warehouse: true,
            },
          },
        },
      });

      return product;
    } catch (error) {
      logger.error(error as Error, `Error fetching product ${id}`);
      throw new AppError(
        ErrorCode.INTERNAL_ERROR,
        500,
        "Failed to fetch product",
      );
    }
  }

  /**
   * Update product
   */
  async updateProduct(
    id: string,
    input: Partial<CreateProductDTO>,
    changedById?: string,
  ) {
    try {
      const data = cleanProductInput(input, "update");
      // Check if product exists
      const existing = await prisma.product.findUnique({
        where: { id },
        include: { branchInventory: true },
      });

      if (!existing) {
        throw new AppError(ErrorCode.NOT_FOUND, 404, "Product not found");
      }

      if (data.sku && data.sku !== existing.sku) {
        await assertSkuFree(data.sku, id);
      }
      if (data.upc || data.barcode) {
        await assertCodesFree([data.upc, data.barcode], id);
      }

      // Category changes are checked against the category tables. A value the
      // product already has is left alone, so older products with free-text
      // categories can still be edited before the sync script has been run.
      if (data.category !== undefined || data.subcategory !== undefined) {
        const nextCategory =
          data.category !== undefined ? data.category : existing.category;
        const categoryChanged =
          data.category !== undefined && !sameName(data.category, existing.category);
        const nextSubcategory =
          data.subcategory !== undefined
            ? data.subcategory
            : categoryChanged
              ? null
              : existing.subcategory;

        const unchanged =
          sameName(nextCategory, existing.category) &&
          sameName(nextSubcategory, existing.subcategory);

        if (unchanged) {
          delete data.category;
          delete data.subcategory;
        } else {
          const resolved = await resolveCategory(
            prisma,
            nextCategory,
            nextSubcategory,
            { create: false },
          );
          data.category = resolved.category;
          data.subcategory = resolved.subcategory;
        }
      }

      // VENDOR LOCKING: Changes to vendorId require approval
      if (data.vendorId && data.vendorId !== existing.vendorId) {
        // Here we would normally create an approval request instead of updating.
        // For discipline, this should be approved by an administrator.
        // However, the service doesn't have the user context.
        // We'll throw an error if a non-approved change is attempted
        // AND provide a method to create approval requests.

        throw new AppError(
          ErrorCode.FORBIDDEN,
          403,
          "Direct vendor changes are blocked. Please create an approval request.",
        );
      }

      // Work out whether cost or selling price actually changes, so it can be logged.
      const newCost =
        data.cost_price !== undefined ? roundCost(data.cost_price) : existing.cost_price;
      const newPrice =
        data.unit_price !== undefined ? Math.round(data.unit_price) : existing.unit_price;
      const priceChanged =
        newCost !== existing.cost_price || newPrice !== existing.unit_price;

      // Update the product (and log a price change in the same transaction)
      const product = await prisma.$transaction(async (tx) => {
        const updated = await tx.product.update({
        where: { id },
        data: {
          ...(data.sku && { sku: data.sku }),
          ...(data.upc !== undefined && { upc: data.upc }),
          ...(data.barcode !== undefined && { barcode: data.barcode }),
          ...(data.name && { name: data.name }),
          ...(data.description !== undefined && {
            description: data.description,
          }),
          ...(data.category !== undefined && { category: data.category }),
          ...(data.subcategory !== undefined && {
            subcategory: data.subcategory,
          }),
          ...(data.product_type && { product_type: data.product_type }),
          ...(data.cost_price !== undefined && {
            cost_price: roundCost(data.cost_price),
          }),
          ...(data.unit_price !== undefined && {
            unit_price: Math.round(data.unit_price),
          }),
          ...(data.tax_rate !== undefined && { tax_rate: data.tax_rate }),
          // quantity, reorder_level, reorder_quantity are managed via BranchInventory table
          ...(data.unit_of_measurement && {
            unit_of_measurement: data.unit_of_measurement,
          }),
          ...(data.weight !== undefined && { weight: data.weight }),
          ...(data.weight_unit !== undefined && {
            weight_unit: data.weight_unit,
          }),
          ...(data.length !== undefined && { length: data.length }),
          ...(data.width !== undefined && { width: data.width }),
          ...(data.height !== undefined && { height: data.height }),
          ...(data.dimension_unit !== undefined && {
            dimension_unit: data.dimension_unit,
          }),
          ...(data.image_url !== undefined && { image_url: data.image_url }),
          ...(data.supplier_part_number !== undefined && {
            supplier_part_number: data.supplier_part_number,
          }),
          ...(data.lead_time_days !== undefined && {
            lead_time_days: data.lead_time_days,
          }),
          ...(data.status && { status: data.status }),
        },
        });

        if (priceChanged) {
          await tx.productPriceChange.create({
            data: {
              productId: id,
              oldCost: existing.cost_price,
              newCost,
              oldPrice: existing.unit_price,
              newPrice,
              changedById: changedById ?? null,
            },
          });
        }
        return updated;
      });

      logger.info(`Product updated: ${product.id} - ${product.name}`);

      // Stock is deliberately NOT written here. Quantities change only through
      // InventoryService (adjustments, receiving, transfers, sales) so the
      // StockBatch / StockMovement ledger stays correct. If a caller still sends
      // quantity/branchId (older clients), they are ignored. Reorder levels have
      // their own method: updateReorderLevels().
      if (data.quantity !== undefined) {
        logger.warn(
          { productId: id },
          "updateProduct ignored a 'quantity' value; use stock adjustment instead",
        );
      }

      return product;
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      if ((error as { code?: string })?.code === "P2002") {
        throw new AppError(
          ErrorCode.ALREADY_EXISTS,
          409,
          "A product with this SKU or UPC already exists",
        );
      }
      logger.error(error as Error, `Error updating product ${id}`);
      throw new AppError(
        ErrorCode.INTERNAL_ERROR,
        500,
        "Failed to update product",
      );
    }
  }

  /**
   * Change a branch's reorder level / reorder quantity for a product.
   * Touches thresholds only, never stock quantities.
   */
  async updateReorderLevels(
    productId: string,
    input: {
      branchId: string;
      reorder_level?: number;
      reorder_quantity?: number;
    },
  ) {
    const { branchId, reorder_level, reorder_quantity } = input;

    if (!branchId) {
      throw new AppError(ErrorCode.BAD_REQUEST, 400, "branchId is required");
    }
    const isCount = (v: unknown) =>
      typeof v === "number" && Number.isInteger(v) && v >= 0;
    if (reorder_level === undefined && reorder_quantity === undefined) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "Provide reorder_level and/or reorder_quantity",
      );
    }
    if (reorder_level !== undefined && !isCount(reorder_level)) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "reorder_level must be a whole number, 0 or more",
      );
    }
    if (reorder_quantity !== undefined && !isCount(reorder_quantity)) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "reorder_quantity must be a whole number, 0 or more",
      );
    }

    const existing = await prisma.branchInventory.findUnique({
      where: { productId_branchId: { productId, branchId } },
    });
    if (!existing) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        404,
        "This product has no stock record at that branch",
      );
    }

    // Status follows the new threshold, using the stock already recorded.
    const level = reorder_level ?? existing.reorder_level;
    const status =
      existing.quantity === 0
        ? "out_of_stock"
        : existing.quantity <= level
          ? "low_stock"
          : "in_stock";

    return prisma.branchInventory.update({
      where: { productId_branchId: { productId, branchId } },
      data: {
        ...(reorder_level !== undefined && { reorder_level }),
        ...(reorder_quantity !== undefined && { reorder_quantity }),
        status,
      },
    });
  }

  /**
   * Search products with stock information for POS
   * Returns products with available stock in the specified branch
   */
  async searchProductsForPOS(query: {
    search: string;
    branchId: string;
    limit?: number;
  }) {
    try {
      const { search, branchId, limit = 20 } = query;

      // Get warehouse for the branch
      const warehouse = await prisma.warehouse.findFirst({
        where: { branchId, isActive: true },
      });

      if (!warehouse) {
        return [];
      }

      // Search products
      const products = await prisma.product.findMany({
        where: {
          AND: [
            {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { sku: { contains: search, mode: "insensitive" } },
                { barcode: { contains: search, mode: "insensitive" } },
                { upc: { contains: search, mode: "insensitive" } },
              ],
            },
            { status: "active" },
            { isActive: true },
          ],
        },
        include: {
          inventory: {
            where: {
              warehouseId: warehouse.id,
            },
          },
        },
        take: limit,
        orderBy: [{ name: "asc" }],
      });

      // Format response with stock information
      return products.map((product) => {
        const inventory = product.inventory[0];
        return {
          id: product.id,
          sku: product.sku,
          name: product.name,
          description: product.description,
          unit_price: product.unit_price,
          tax_rate: product.tax_rate,
          category: product.category,
          unit_of_measurement: product.unit_of_measurement,
          image_url: product.image_url,
          // Stock information
          quantity: inventory?.quantity || 0,
          available: inventory?.available || 0,
          reserved: inventory?.reserved || 0,
          status: inventory?.status || "out_of_stock",
          reorder_level: 10,
        };
      });
    } catch (error) {
      logger.error(error as Error, "Error searching products for POS");
      throw new AppError(
        ErrorCode.INTERNAL_ERROR,
        500,
        "Failed to search products",
      );
    }
  }

  /**
   * Delete product
   */
  async deleteProduct(id: string) {
    try {
      // Check if product exists
      const existing = await prisma.product.findUnique({
        where: { id },
      });

      if (!existing) {
        throw new AppError(ErrorCode.NOT_FOUND, 404, "Product not found");
      }

      if (!existing.isActive) {
        return; // already deactivated
      }

      // A product can only be retired when nothing still depends on it.
      const blockers: string[] = [];

      const stock = await prisma.inventory.aggregate({
        where: { productId: id },
        _sum: { quantity: true },
      });
      const onHand = stock._sum.quantity ?? 0;
      if (onHand > 0) {
        blockers.push(`${onHand} unit(s) still in stock`);
      }

      const [openSalesOrders, openPOs, openTransfers, openRequisitions] =
        await Promise.all([
          prisma.sOItem.count({
            where: {
              productId: id,
              salesOrder: {
                status: { in: ["DRAFT", "APPROVED", "DISPATCHED", "DELIVERY_FAILED"] as any },
              },
            },
          }),
          prisma.purchaseOrderItem.count({
            where: {
              productId: id,
              purchaseOrder: {
                status: {
                  in: ["DRAFT", "SUBMITTED", "ACKNOWLEDGED", "APPROVED", "PARTIALLY_RECEIVED"] as any,
                },
              },
            },
          }),
          prisma.transferItem.count({
            where: {
              productId: id,
              transfer: {
                status: {
                  in: [
                    "DRAFT",
                    "PENDING_APPROVAL",
                    "APPROVED",
                    "PICKING",
                    "VERIFIED",
                    "DISPATCHED",
                    "PARTIALLY_RECEIVED",
                    "DISCREPANCY",
                  ] as any,
                },
              },
            },
          }),
          prisma.purchaseRequisitionItem.count({
            where: {
              productId: id,
              purchaseRequisition: {
                status: { in: ["DRAFT", "SUBMITTED", "APPROVED"] as any },
              },
            },
          }),
        ]);

      if (openSalesOrders > 0) blockers.push(`${openSalesOrders} open sales order line(s)`);
      if (openPOs > 0) blockers.push(`${openPOs} open purchase order line(s)`);
      if (openTransfers > 0) blockers.push(`${openTransfers} open stock transfer line(s)`);
      if (openRequisitions > 0) blockers.push(`${openRequisitions} open requisition line(s)`);

      if (blockers.length > 0) {
        throw new AppError(
          ErrorCode.INVALID_STATUS,
          409,
          `Cannot deactivate "${existing.name}": ${blockers.join("; ")}. Clear these first.`,
        );
      }

      // Soft delete: hidden from lists and POS, history kept, can be restored.
      await prisma.product.update({
        where: { id },
        data: {
          status: "inactive",
          isActive: false,
        },
      });

      logger.info(`Product deactivated: ${id}`);
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      logger.error(error as Error, `Error deleting product ${id}`);
      throw new AppError(
        ErrorCode.INTERNAL_ERROR,
        500,
        "Failed to delete product",
      );
    }
  }
  /**
   * Recent cost / selling price changes for a product, newest first.
   */
  async getPriceHistory(productId: string, limit = 50) {
    const rows = await prisma.productPriceChange.findMany({
      where: { productId },
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(limit, 1), 200),
    });
    const userIds = Array.from(
      new Set(rows.map((r) => r.changedById).filter((v): v is string => !!v)),
    );
    const users = userIds.length
      ? await prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true },
        })
      : [];
    const nameById = new Map(users.map((u) => [u.id, u.name]));
    return rows.map((r) => ({
      id: r.id,
      oldCost: r.oldCost,
      newCost: r.newCost,
      oldPrice: r.oldPrice,
      newPrice: r.newPrice,
      changedBy: r.changedById ? (nameById.get(r.changedById) ?? "Unknown user") : "System",
      createdAt: r.createdAt,
    }));
  }

  /**
   * Bring a deactivated product back.
   */
  async restoreProduct(id: string) {
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Product not found");
    }
    if (existing.isActive) {
      return existing;
    }
    // SKU / barcodes are still unique in the table, so no clash is possible.
    const restored = await prisma.product.update({
      where: { id },
      data: { isActive: true, status: "active" },
    });
    logger.info(`Product restored: ${id}`);
    return restored;
  }

  /**
   * Ask for a vendor change. Goes through the approval workflow (VENDOR_CHANGE);
   * the product's vendor changes only when someone else approves it.
   */
  async requestVendorChange(
    userId: string,
    branchId: string | null,
    productId: string,
    newVendorId: string,
    notes?: string,
  ) {
    if (typeof newVendorId !== "string" || !newVendorId) {
      throw new AppError(ErrorCode.BAD_REQUEST, 400, "Choose the new vendor");
    }
    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, name: true, sku: true, vendorId: true, isActive: true },
    });
    if (!product)
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Product not found");
    if (!product.isActive)
      throw new AppError(ErrorCode.INVALID_STATUS, 409, "Restore the product before changing its vendor");
    if (product.vendorId === newVendorId)
      throw new AppError(ErrorCode.BAD_REQUEST, 400, "That is already the product's vendor");

    const [oldVendor, newVendor] = await Promise.all([
      product.vendorId
        ? prisma.vendor.findUnique({ where: { id: product.vendorId }, select: { id: true, name: true } })
        : Promise.resolve(null),
      prisma.vendor.findUnique({ where: { id: newVendorId }, select: { id: true, name: true } }),
    ]);
    if (!newVendor)
      throw new AppError(ErrorCode.NOT_FOUND, 404, "Vendor not found");

    return workflow.start({
      code: "VENDOR_CHANGE",
      entityId: product.id,
      title: `Vendor change: ${product.sku} ${product.name} → ${newVendor.name}`,
      summary:
        notes?.trim() ||
        `Change vendor for ${product.name} from ${oldVendor?.name ?? "(none)"} to ${newVendor.name}`,
      branchId,
      requestedById: userId,
      payload: {
        productId: product.id,
        productName: product.name,
        oldVendorId: product.vendorId,
        newVendorId,
      },
    });
  }

  /**
   * Process an approval request (Admin/SuperAdmin only)
   */
  async processApproval(
    userId: string,
    approvalId: string,
    status: "APPROVED" | "REJECTED",
    adminNotes?: string,
  ) {
    return prisma.$transaction(async (tx) => {
      const request = await tx.approvalRequest.findUnique({
        where: { id: approvalId },
      });
      if (!request)
        throw new AppError(
          ErrorCode.NOT_FOUND,
          404,
          "Approval request not found",
        );
      if (request.status !== "PENDING")
        throw new AppError(
          ErrorCode.INVALID_STATUS,
          400,
          "Request already processed",
        );

      const updatedRequest = await tx.approvalRequest.update({
        where: { id: approvalId },
        data: {
          status: status,
          approvedById: userId,
          notes: adminNotes
            ? `${request.notes} | Admin Note: ${adminNotes}`
            : request.notes,
        },
      });

      if (status === "APPROVED") {
        const data = request.data as any;
        if (request.type === "VENDOR_CHANGE") {
          await tx.product.update({
            where: { id: request.referenceId! },
            data: { vendorId: data.newVendorId },
          });
        }
      }

      return updatedRequest;
    });
  }
}
