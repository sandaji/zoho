// backend/prisma/seed.ts

import "dotenv/config";
import { execSync } from "child_process";
import bcrypt from "bcrypt";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  AccountType,
  FiscalStatus,
  JournalType,
  PaymentMethod,
  Prisma,
  PrismaClient,
  SalesDocumentType,
} from "../src/generated";
import { DEFAULT_DEFINITIONS } from "../src/modules/workflow/workflow.defaults";

// Use DIRECT_URL when available to bypass connection pooler limits during seeding.
const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;
const pool = new Pool({ connectionString, ssl: { rejectUnauthorized: false } });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

const daysAgo = (days: number): Date => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d;
};

const daysFromNow = (days: number): Date => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
};

async function clearDatabase() {
  const isMissingTableError = (err: unknown) => {
    if (!err || typeof err !== "object") return false;
    const message = (err as { message?: string }).message ?? "";
    const code = (err as { code?: string }).code;
    return (
      code === "P2021" ||
      /table .* does not exist|does not exist in the current database|relation .* does not exist/i.test(
        message,
      )
    );
  };

  const safeDelete = async (modelName: string) => {
    const client = (
      prisma as unknown as Record<
        string,
        { deleteMany?: () => Promise<unknown> }
      >
    )[modelName];
    if (client && typeof client.deleteMany === "function") {
      try {
        await client.deleteMany();
      } catch (err) {
        if (isMissingTableError(err)) return;
        const code = (err as { code?: string }).code;
        if (code === "P1001" || code === "P1002" || code === "P1003") {
          throw err;
        }
        console.warn(`⚠️ Could not delete ${modelName}:`, err);
      }
    } else {
      console.warn(`⚠️ Model ${modelName} does not exist on prisma client`);
    }
  };

  // Strict child-before-parent order across all Prisma models
  const modelsToClear = [
    // Integrations, messaging, M-Pesa
    "webhookDelivery",
    "webhookEndpoint",
    "apiKey",
    "messageOutbox",
    "messageOptOut",
    "messageTemplate",
    "mpesaRequest",
    // Promotions
    "promotionRedemption",
    "promotion",
    // Audit governance & logs (append-only tables: auditLog, auditFindingEvent,
    // workflowEvent cannot be deleted due to DB immutability triggers, so we
    // preserve them and upsert users/branches/warehouses/departments/findings)
    "auditFinding",
    "riskRegisterEntry",
    // Workflow engine & approvals
    "workflowStep",
    "workflowDelegation",
    "workflowInstance",
    "workflowStage",
    "workflowDefinition",
    "approvalStep",
    "approvalRequest",
    // CRM
    "crmTask",
    "crmInteraction",
    "crmOpportunity",
    "crmLead",
    "crmTerritoryMember",
    "crmTerritory",
    "crmSalesTarget",
    // HR & People
    "employmentContract",
    "salaryComponent",
    "salaryStructure",
    "developmentPlan",
    "performanceEvaluation",
    "goal",
    "interview",
    "applicant",
    "jobPosting",
    "leaveRequest",
    "leaveAllocation",
    "leaveType",
    "benefitEnrollment",
    "benefit",
    // Finance & Accounting
    "vATTransaction",
    "journalLine",
    "journalHeader",
    "expenseReportItem",
    "expenseReport",
    "paymentVoucher",
    "pettyCashEntry",
    "pettyCashFund",
    "taxRecord",
    "financialAlert",
    "financialForecast",
    "bankTransaction",
    "bankAccount",
    "aPPayment",
    "accountPayable",
    "aRPayment",
    "accountReceivable",
    "bankStatementLine",
    "bankStatement",
    "budget",
    "journalEntry",
    "fiscalPeriod",
    "fiscalYear",
    "journal",
    "chartOfAccount",
    "financeTransaction",
    "payroll",
    "dailySpendingLimit",
    "savingsGoal",
    // Fleet & Logistics
    "deliveryDispatchNote",
    "delivery",
    "truck",
    // Purchasing & RFQs
    "vendorEvaluation",
    "rfqQuoteLine",
    "rfqQuote",
    "rfqItem",
    "rfq",
    "gRNItem",
    "goodsReceiptNote",
    "purchaseOrderItem",
    "purchaseOrder",
    "purchaseRequisitionItem",
    "purchaseRequisition",
    "vendor",
    // Sales & POS
    "cashierSession",
    "dispatchItem",
    "dispatchNote",
    "sOItem",
    "salesOrder",
    "documentSequence",
    "payment",
    "salesDocumentItem",
    "salesDocument",
    "customerCodeSetting",
    "customer",
    // Inventory, Stock Counts & Transfers
    "stockCountLine",
    "stockCount",
    "stockCountSequence",
    "transferIssue",
    "transferItem",
    "stockTransfer",
    "stockMovement",
    "stockBatch",
    "inventory",
    "branchInventory",
    "productPriceChange",
    "product",
    "subcategory",
    "category",
    "warehouse",
    // Core Org & RBAC (user/branch/warehouse/department/role/permission/module
    // are upserted below to preserve FK integrity with append-only audit_logs)
    "notification",
    "employeeTransfer",
    "roleAssignment",
  ];

  console.log("🧹 Cleaning existing data...");
  for (const model of modelsToClear) {
    await safeDelete(model);
  }
}

async function main() {
  console.log("🌱 Starting comprehensive SwiftPos ERP seed...");
  await clearDatabase();

  // =========================================================================
  // 1. Branches & Warehouses
  // =========================================================================
  console.log("🏢 Creating/updating branches and warehouses...");
  const mainBranch = await prisma.branch.upsert({
    where: { code: "WH-001" },
    update: {
      name: "Main Warehouse",
      city: "Nairobi",
      address: "Enterprise Road, Industrial Area, Nairobi",
      phone: "+254 722 111 000",
      isActive: true,
    },
    create: {
      code: "WH-001",
      name: "Main Warehouse",
      city: "Nairobi",
      address: "Enterprise Road, Industrial Area, Nairobi",
      phone: "+254 722 111 000",
    },
  });
  const westlandsBranch = await prisma.branch.upsert({
    where: { code: "WL-001" },
    update: {
      name: "Westlands Branch",
      city: "Nairobi",
      address: "Woodvale Grove, Westlands, Nairobi",
      phone: "+254 722 111 001",
      isActive: true,
    },
    create: {
      code: "WL-001",
      name: "Westlands Branch",
      city: "Nairobi",
      address: "Woodvale Grove, Westlands, Nairobi",
      phone: "+254 722 111 001",
    },
  });
  const mombasaBranch = await prisma.branch.upsert({
    where: { code: "MSA-001" },
    update: {
      name: "Mombasa Branch",
      city: "Mombasa",
      address: "Links Road, Nyali, Mombasa",
      phone: "+254 722 111 002",
      isActive: true,
    },
    create: {
      code: "MSA-001",
      name: "Mombasa Branch",
      city: "Mombasa",
      address: "Links Road, Nyali, Mombasa",
      phone: "+254 722 111 002",
    },
  });
  const branches = [mainBranch, westlandsBranch, mombasaBranch];

  const mainWarehouse = await prisma.warehouse.upsert({
    where: { code: "WH-MAIN" },
    update: {
      name: "Main Storage",
      location: "Industrial Area, Nairobi",
      capacity: 2500,
      branchId: mainBranch.id,
      isActive: true,
    },
    create: {
      code: "WH-MAIN",
      name: "Main Storage",
      location: "Industrial Area, Nairobi",
      capacity: 2500,
      branchId: mainBranch.id,
    },
  });
  const westlandsWarehouse = await prisma.warehouse.upsert({
    where: { code: "WH-WL" },
    update: {
      name: "Westlands Storage",
      location: "Westlands, Nairobi",
      capacity: 900,
      branchId: westlandsBranch.id,
      isActive: true,
    },
    create: {
      code: "WH-WL",
      name: "Westlands Storage",
      location: "Westlands, Nairobi",
      capacity: 900,
      branchId: westlandsBranch.id,
    },
  });
  const mombasaWarehouse = await prisma.warehouse.upsert({
    where: { code: "WH-MSA" },
    update: {
      name: "Mombasa Storage",
      location: "Nyali, Mombasa",
      capacity: 1100,
      branchId: mombasaBranch.id,
      isActive: true,
    },
    create: {
      code: "WH-MSA",
      name: "Mombasa Storage",
      location: "Nyali, Mombasa",
      capacity: 1100,
      branchId: mombasaBranch.id,
    },
  });

  // =========================================================================
  // 2. RBAC (Single Source of Truth)
  // =========================================================================
  console.log("🛡️ Seeding RBAC via scripts/maintenance/update-rbac.ts...");
  execSync("npx tsx scripts/maintenance/update-rbac.ts", {
    stdio: "inherit",
    cwd: process.cwd(),
    env: process.env,
  });

  const roleIdByCode = new Map<string, string>();
  for (const r of await prisma.role.findMany({
    select: { id: true, code: true },
  })) {
    roleIdByCode.set(r.code, r.id);
  }

  // =========================================================================
  // 3. Departments (Department ID login + cost centres + module restrictions)
  // =========================================================================
  console.log("🏬 Creating departments...");
  const deptDefs = [
    {
      name: "Administration",
      prefix: "AD",
      code: "admin01",
      modules: [
        "administration",
        "sales",
        "inventory",
        "procurement",
        "hr",
        "petty_cash",
        "aging",
        "journal",
        "payments",
        "expenses",
        "finance_settings",
      ],
    },
    {
      name: "Sales & POS",
      prefix: "SL",
      code: "sales01",
      modules: ["sales"],
    },
    {
      name: "Accounts & Finance",
      prefix: "AC",
      code: "accounts01",
      modules: [
        "petty_cash",
        "aging",
        "journal",
        "payments",
        "expenses",
        "finance_settings",
      ],
    },
    {
      name: "Warehouse & Logistics",
      prefix: "WH",
      code: "ops01",
      modules: ["inventory"],
    },
    {
      name: "Procurement",
      prefix: "PR",
      code: "proc01",
      modules: ["procurement"],
    },
    {
      name: "Human Resources",
      prefix: "HR",
      code: "hr01",
      modules: ["hr"],
    },
  ];

  const deptByCode = new Map<string, { id: string; prefix: string }>();
  for (const d of deptDefs) {
    const existingDept = await prisma.department.findFirst({
      where: { OR: [{ prefix: d.prefix }, { code: d.code }, { name: d.name }] },
    });
    const dept = existingDept
      ? await prisma.department.update({
          where: { id: existingDept.id },
          data: {
            name: d.name,
            prefix: d.prefix,
            code: d.code,
            modules: d.modules,
            isActive: true,
          },
        })
      : await prisma.department.create({ data: d });
    deptByCode.set(d.code, dept);
  }

  // =========================================================================
  // 4. Users & Role Assignments
  // =========================================================================
  console.log("👤 Creating users...");
  const isProduction = process.env.NODE_ENV === "production";
  const seedPassword = process.env.SEED_DEFAULT_PASSWORD?.trim();
  if (isProduction && !seedPassword) {
    throw new Error(
      "SEED_DEFAULT_PASSWORD must be set when running seed.ts in production.",
    );
  }
  const effectiveSeedPassword = seedPassword || "123456";
  const resetPasswords = process.env.SEED_RESET_PASSWORDS === "true";
  const hashedPassword = await bcrypt.hash(effectiveSeedPassword, 10);
  if (!seedPassword) {
    console.warn(
      "⚠️ SEED_DEFAULT_PASSWORD is not set; using dev fallback password for newly created users.",
    );
  }

  const seedUsers: Array<{
    email: string;
    name: string;
    phone: string;
    role: string;
    branchId: string;
    deptCode: string;
    accessId: string | null;
    employeeCode: string;
    hasSystemAccess: boolean;
    salesPrefix?: string;
    assignRole?: boolean;
  }> = [
    {
      email: "admin@swift.com",
      name: "Ijamy Vincent",
      phone: "+254 711 100 001",
      role: "admin",
      branchId: mainBranch.id,
      deptCode: "admin01",
      accessId: "adm01",
      employeeCode: "AD001",
      hasSystemAccess: true,
      salesPrefix: "IJV",
    },
    {
      email: "ceo@swift.com",
      name: "Grace Wanjiku",
      phone: "+254 711 100 002",
      role: "ceo",
      branchId: mainBranch.id,
      deptCode: "admin01",
      accessId: "ceo01",
      employeeCode: "AD002",
      hasSystemAccess: true,
    },
    {
      email: "auditor@swift.com",
      name: "Daniel Kiprop",
      phone: "+254 711 100 003",
      role: "auditor",
      branchId: mainBranch.id,
      deptCode: "admin01",
      accessId: "aud01",
      employeeCode: "AD003",
      hasSystemAccess: true,
    },
    {
      email: "manager@swift.com",
      name: "SwiftPos Sandaji",
      phone: "+254 711 200 001",
      role: "branch_manager",
      branchId: westlandsBranch.id,
      deptCode: "sales01",
      accessId: "mgr01",
      employeeCode: "SL001",
      hasSystemAccess: true,
      salesPrefix: "SWS",
    },
    {
      email: "cashier@swift.com",
      name: "Alice Mideva",
      phone: "+254 711 200 002",
      role: "cashier",
      branchId: westlandsBranch.id,
      deptCode: "sales01",
      accessId: "csh01",
      employeeCode: "SL002",
      hasSystemAccess: true,
      salesPrefix: "ALM",
    },
    {
      email: "sales@swift.com",
      name: "David Rodriguez",
      phone: "+254 711 200 003",
      role: "sales_rep",
      branchId: westlandsBranch.id,
      deptCode: "sales01",
      accessId: "sls01",
      employeeCode: "SL003",
      hasSystemAccess: true,
      salesPrefix: "DAR",
    },
    {
      email: "sales.msa@swift.com",
      name: "Faith Mutua",
      phone: "+254 711 200 004",
      role: "sales_rep",
      branchId: mombasaBranch.id,
      deptCode: "sales01",
      accessId: "sls02",
      employeeCode: "SL004",
      hasSystemAccess: true,
      salesPrefix: "FAM",
    },
    {
      email: "finance@swift.com",
      name: "James Donovan",
      phone: "+254 711 300 001",
      role: "finance_manager",
      branchId: mainBranch.id,
      deptCode: "accounts01",
      accessId: "fin01",
      employeeCode: "AC001",
      hasSystemAccess: true,
    },
    {
      email: "custodian@swift.com",
      name: "Beatrice Achieng",
      phone: "+254 711 300 002",
      role: "petty_cash_custodian",
      branchId: westlandsBranch.id,
      deptCode: "accounts01",
      accessId: "pty01",
      employeeCode: "AC002",
      hasSystemAccess: true,
    },
    {
      email: "max@swift.com",
      name: "Maxwell Omenya",
      phone: "+254 711 400 001",
      role: "store_clerk",
      branchId: mainBranch.id,
      deptCode: "ops01",
      accessId: "whs01",
      employeeCode: "WH001",
      hasSystemAccess: true,
    },
    {
      email: "warehouse@swift.com",
      name: "Peter Kamau",
      phone: "+254 711 400 002",
      role: "warehouse_manager",
      branchId: mainBranch.id,
      deptCode: "ops01",
      accessId: "whm01",
      employeeCode: "WH002",
      hasSystemAccess: true,
    },
    {
      email: "driver@swift.com",
      name: "Michael Brown",
      phone: "+254 711 400 003",
      role: "driver",
      branchId: westlandsBranch.id,
      deptCode: "ops01",
      accessId: null,
      employeeCode: "WH003",
      hasSystemAccess: false,
      assignRole: false,
    },
    {
      email: "procurement@swift.com",
      name: "Priya Patel",
      phone: "+254 711 500 001",
      role: "purchasing_officer",
      branchId: mainBranch.id,
      deptCode: "proc01",
      accessId: "prc01",
      employeeCode: "PR001",
      hasSystemAccess: true,
    },
    {
      email: "hr@swift.com",
      name: "Sarah Jenkins",
      phone: "+254 711 600 001",
      role: "hr_manager",
      branchId: mainBranch.id,
      deptCode: "hr01",
      accessId: "hrm01",
      employeeCode: "HR001",
      hasSystemAccess: true,
    },
  ];

  const usersByEmail = new Map<
    string,
    { id: string; name: string; email: string; branchId: string | null }
  >();
  const deptCounts = new Map<string, number>();

  for (const u of seedUsers) {
    const dept = deptByCode.get(u.deptCode)!;
    deptCounts.set(dept.id, (deptCounts.get(dept.id) ?? 0) + 1);

    // Clear unique fields if held by a different legacy account
    await prisma.user.updateMany({
      where: {
        email: { not: u.email },
        OR: [
          ...(u.accessId ? [{ accessId: u.accessId }] : []),
          { employeeCode: u.employeeCode },
          ...(u.salesPrefix ? [{ salesPrefix: u.salesPrefix }] : []),
        ],
      },
      data: {
        accessId: null,
        employeeCode: null,
        salesPrefix: null,
      },
    });

    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: {
        name: u.name,
        phone: u.phone,
        role: u.role,
        ...(resetPasswords ? { passwordHash: hashedPassword } : {}),
        branchId: u.branchId,
        departmentId: dept.id,
        accessId: u.accessId,
        employeeCode: u.employeeCode,
        hasSystemAccess: u.hasSystemAccess,
        salesPrefix: u.salesPrefix ?? null,
        isActive: true,
      },
      create: {
        email: u.email,
        name: u.name,
        phone: u.phone,
        role: u.role,
        passwordHash: hashedPassword,
        branchId: u.branchId,
        departmentId: dept.id,
        accessId: u.accessId,
        employeeCode: u.employeeCode,
        hasSystemAccess: u.hasSystemAccess,
        salesPrefix: u.salesPrefix ?? null,
      },
    });
    usersByEmail.set(u.email, user);

    if (u.assignRole === false) continue;
    const roleId = roleIdByCode.get(u.role);
    if (!roleId) {
      console.warn(`⚠️ Role ${u.role} not found; ${u.email} has no assignment`);
      continue;
    }
    await prisma.roleAssignment.create({ data: { userId: user.id, roleId } });
  }

  for (const [deptId, count] of deptCounts.entries()) {
    await prisma.department.update({
      where: { id: deptId },
      data: { nextNumber: count + 1 },
    });
  }

  const adminUser = usersByEmail.get("admin@swift.com")!;
  const ceoUser = usersByEmail.get("ceo@swift.com")!;
  const auditorUser = usersByEmail.get("auditor@swift.com")!;
  const managerUser = usersByEmail.get("manager@swift.com")!;
  const cashierUser = usersByEmail.get("cashier@swift.com")!;
  const salesUser = usersByEmail.get("sales@swift.com")!;
  const salesMsaUser = usersByEmail.get("sales.msa@swift.com")!;
  const financeUser = usersByEmail.get("finance@swift.com")!;
  const custodianUser = usersByEmail.get("custodian@swift.com")!;
  const clerkUser = usersByEmail.get("max@swift.com")!;
  const warehouseMgrUser = usersByEmail.get("warehouse@swift.com")!;
  const driverUser = usersByEmail.get("driver@swift.com")!;
  const procurementUser = usersByEmail.get("procurement@swift.com")!;
  const hrUser = usersByEmail.get("hr@swift.com")!;

  // =========================================================================
  // 5. Categories, Subcategories, Vendors, Products, Stock & BranchInventory
  // =========================================================================
  console.log("🗂️ Creating product categories and vendors...");
  const categoryData = [
    {
      name: "ACCESSORIES",
      subs: ["Sockets & Switches", "Ceiling Accessories", "Junction Boxes"],
    },
    {
      name: "Extensions & Adaptors",
      subs: ["Copper Extensions", "Power Reels"],
    },
    { name: "Switch Gear", subs: ["MCCB & Breakers", "Distribution Boards"] },
    { name: "Protection Device", subs: ["Timers", "Surge Protectors"] },
    { name: "FLOODLIGHTS", subs: ["Solar Floodlights", "LED Floodlights"] },
    { name: "GUARDS", subs: ["Fridge Guards", "TV Guards"] },
    { name: "LIGHTING", subs: ["LED Tubes", "LED Bulbs", "Downlights"] },
    { name: "APPLIANCES", subs: ["Irons", "Kettles"] },
  ];

  for (const cat of categoryData) {
    const createdCat = await prisma.category.create({
      data: { name: cat.name },
    });
    for (const sub of cat.subs) {
      await prisma.subcategory.create({
        data: { name: sub, categoryId: createdCat.id },
      });
    }
  }

  const vendorTronic = await prisma.vendor.create({
    data: {
      code: "VND-TRONIC",
      name: "Tronic Kenya Ltd",
      email: "orders@tronic.co.ke",
      phone: "+254 700 100 111",
      address: "Mombasa Road, Nairobi",
      taxId: "P051234567A",
      paymentTerms: "NET_30",
      leadTimeDays: 5,
    },
  });
  const vendorPhilips = await prisma.vendor.create({
    data: {
      code: "VND-PHILIPS",
      name: "Philips East Africa",
      email: "sales@philips.co.ke",
      phone: "+254 700 200 222",
      address: "Westlands, Nairobi",
      taxId: "P051234568B",
      paymentTerms: "NET_30",
      leadTimeDays: 7,
    },
  });
  const vendorSchneider = await prisma.vendor.create({
    data: {
      code: "VND-SCHNEIDER",
      name: "Schneider Electric EA",
      email: "ea.orders@se.com",
      phone: "+254 700 300 333",
      address: "Riverside Drive, Nairobi",
      taxId: "P051234569C",
      paymentTerms: "NET_45",
      leadTimeDays: 10,
    },
  });

  console.log(
    "🛍️ Creating products, warehouse inventory, batches, and branch inventory...",
  );
  const VAT = 0.16;
  const productSeeds = [
    {
      sku: "TRK 5213",
      barcode: "123456789001",
      name: "TRONIC TWIN SOCKET",
      description: "13A 2G Switched Socket",
      category: "ACCESSORIES",
      subcategory: "Sockets & Switches",
      unit_price: 350,
      cost_price: 285,
      vendorId: vendorTronic.id,
      reorderLevel: 120,
      reorderQty: 300,
      bin: "A-01-01",
      stock: { main: 3200, wl: 1400, msa: 1400 },
    },
    {
      sku: "TRK 7864",
      barcode: "123456788901",
      name: "Socket White 1.25mm Copper Cable",
      description: "1.25mm Copper Cable Extension",
      category: "Extensions & Adaptors",
      subcategory: "Copper Extensions",
      unit_price: 1545,
      cost_price: 735,
      vendorId: vendorTronic.id,
      reorderLevel: 50,
      reorderQty: 150,
      bin: "A-02-04",
      stock: { main: 420, wl: 160, msa: 120 },
    },
    {
      sku: "MG 100L-0063-04",
      barcode: "123454689001",
      name: "MCCB 63A 4-Pole",
      description: "MCCB 63A 4-Pole Industrial Circuit Breaker",
      category: "Switch Gear",
      subcategory: "MCCB & Breakers",
      unit_price: 4860,
      cost_price: 3500,
      vendorId: vendorSchneider.id,
      reorderLevel: 20,
      reorderQty: 40,
      bin: "B-01-02",
      // Intentionally low stock at Westlands (12 <= 20) and out of stock at Mombasa (0)
      stock: { main: 48, wl: 12, msa: 0 },
    },
    {
      sku: "EM T18H",
      barcode: "1208454723401",
      name: "Mechanical Timer",
      description: "Mechanical Timer Switch 16Amps",
      category: "Protection Device",
      subcategory: "Timers",
      unit_price: 650,
      cost_price: 380,
      vendorId: vendorSchneider.id,
      reorderLevel: 40,
      reorderQty: 100,
      bin: "B-02-01",
      stock: { main: 2800, wl: 950, msa: 850 },
    },
    {
      sku: "EST EMGR-03",
      barcode: "123456789981",
      name: "Emergency Solar Floodlight",
      description: "ESTIA Solar LED Emergency Flood Light 100W",
      category: "FLOODLIGHTS",
      subcategory: "Solar Floodlights",
      unit_price: 3100,
      cost_price: 1400,
      vendorId: vendorPhilips.id,
      reorderLevel: 35,
      reorderQty: 80,
      bin: "C-01-03",
      // Low stock at Westlands (24 <= 35)
      stock: { main: 210, wl: 24, msa: 75 },
    },
    {
      sku: "VP FG13-BS",
      barcode: "123456789002",
      name: "TRONIC 13A FRIDGE GUARD",
      description: "13A Automatic Voltage Fridge Guard",
      category: "GUARDS",
      subcategory: "Fridge Guards",
      unit_price: 2200,
      cost_price: 1070,
      vendorId: vendorTronic.id,
      reorderLevel: 60,
      reorderQty: 150,
      bin: "C-02-01",
      stock: { main: 1500, wl: 580, msa: 500 },
    },
    {
      sku: "VP TG13-BS",
      barcode: "123489789002",
      name: "TRONIC 13A TV GUARD",
      description: "13A Surge & Voltage TV Guard",
      category: "GUARDS",
      subcategory: "TV Guards",
      unit_price: 2200,
      cost_price: 1070,
      vendorId: vendorTronic.id,
      reorderLevel: 50,
      reorderQty: 120,
      bin: "C-02-02",
      stock: { main: 340, wl: 140, msa: 100 },
    },
    {
      sku: "LE T818-GL-DL",
      barcode: "190473789002",
      name: "LED 4FT 6500K TUBE",
      description: "180V-260V 4FT Slim LED Tube Light 18W",
      category: "LIGHTING",
      subcategory: "LED Tubes",
      unit_price: 300,
      cost_price: 191,
      vendorId: vendorPhilips.id,
      reorderLevel: 300,
      reorderQty: 1000,
      bin: "D-01-01",
      stock: { main: 28000, wl: 15000, msa: 15000 },
    },
    {
      sku: "LE T809-GL-DL",
      barcode: "1234875789002",
      name: "LED 2FT 6500K TUBE",
      description: "180V-260V 2FT Slim LED Tube Light 9W",
      category: "LIGHTING",
      subcategory: "LED Tubes",
      unit_price: 250,
      cost_price: 144,
      vendorId: vendorPhilips.id,
      reorderLevel: 200,
      reorderQty: 600,
      bin: "D-01-02",
      stock: { main: 3000, wl: 1100, msa: 900 },
    },
    {
      sku: "TRK 0619",
      barcode: "1234125789002",
      name: "CEILING ROSE",
      description: "Heavy Duty Ceiling Rose TRONIC",
      category: "ACCESSORIES",
      subcategory: "Ceiling Accessories",
      unit_price: 250,
      cost_price: 195,
      vendorId: vendorTronic.id,
      reorderLevel: 300,
      reorderQty: 1000,
      bin: "A-01-05",
      stock: { main: 30000, wl: 14000, msa: 14000 },
    },
    {
      sku: "PHL 9W-E27",
      barcode: "8718696482121",
      name: "PHILIPS LED Bulb 9W",
      description: "9W E27 Cool Daylight LED Bulb",
      category: "LIGHTING",
      subcategory: "LED Bulbs",
      unit_price: 450,
      cost_price: 280,
      vendorId: vendorPhilips.id,
      reorderLevel: 150,
      reorderQty: 500,
      bin: "D-02-01",
      stock: { main: 7200, wl: 2600, msa: 2200 },
    },
    {
      sku: "TRK 45A-DP",
      barcode: "1234125789111",
      name: "TRONIC 45A DP SWITCH",
      description: "45A Double Pole Switch for Water Heaters/Cookers",
      category: "ACCESSORIES",
      subcategory: "Sockets & Switches",
      unit_price: 850,
      cost_price: 520,
      vendorId: vendorTronic.id,
      reorderLevel: 80,
      reorderQty: 200,
      bin: "A-01-02",
      stock: { main: 2100, wl: 750, msa: 650 },
    },
    {
      sku: "PHL 12W-DL",
      barcode: "8718696482122",
      name: "PHILIPS Downlight 12W",
      description: "12W Recessed LED Downlight 6500K",
      category: "LIGHTING",
      subcategory: "Downlights",
      unit_price: 1100,
      cost_price: 700,
      vendorId: vendorPhilips.id,
      reorderLevel: 100,
      reorderQty: 250,
      bin: "D-03-01",
      stock: { main: 2400, wl: 950, msa: 850 },
    },
    {
      sku: "TRK EXT-5M",
      barcode: "1234125789222",
      name: "TRONIC Extension Cable 5M",
      description: "4-Way Extension Reel with 5-Meter Cable",
      category: "Extensions & Adaptors",
      subcategory: "Power Reels",
      unit_price: 2100,
      cost_price: 1250,
      vendorId: vendorTronic.id,
      reorderLevel: 40,
      reorderQty: 100,
      bin: "A-02-05",
      stock: { main: 510, wl: 190, msa: 150 },
    },
    {
      sku: "TRK JB-30",
      barcode: "1234125789333",
      name: "TRONIC Junction Box 30A",
      description: "Heavy Duty 30A Junction Box 3 Terminal",
      category: "ACCESSORIES",
      subcategory: "Junction Boxes",
      unit_price: 180,
      cost_price: 110,
      vendorId: vendorTronic.id,
      reorderLevel: 150,
      reorderQty: 400,
      bin: "A-03-01",
      stock: { main: 4800, wl: 1700, msa: 1500 },
    },
    {
      sku: "PHL IRN-100",
      barcode: "8718696482123",
      name: "PHILIPS Dry Iron 1000W",
      description: "Classic Dry Iron Box with Non-Stick Soleplate",
      category: "APPLIANCES",
      subcategory: "Irons",
      unit_price: 2800,
      cost_price: 1850,
      vendorId: vendorPhilips.id,
      reorderLevel: 25,
      reorderQty: 60,
      bin: "E-01-01",
      stock: { main: 180, wl: 65, msa: 55 },
    },
  ];

  const productsBySku = new Map<
    string,
    Awaited<ReturnType<typeof prisma.product.create>>
  >();

  for (const p of productSeeds) {
    const prod = await prisma.product.create({
      data: {
        sku: p.sku,
        barcode: p.barcode,
        name: p.name,
        description: p.description,
        category: p.category,
        subcategory: p.subcategory,
        unit_price: p.unit_price,
        cost_price: p.cost_price,
        tax_rate: VAT,
        unit_of_measurement: "pcs",
        lead_time_days: 5,
        vendorId: p.vendorId,
      },
    });
    productsBySku.set(p.sku, prod);

    const branchStocks = [
      { branch: mainBranch, warehouse: mainWarehouse, qty: p.stock.main },
      {
        branch: westlandsBranch,
        warehouse: westlandsWarehouse,
        qty: p.stock.wl,
      },
      { branch: mombasaBranch, warehouse: mombasaWarehouse, qty: p.stock.msa },
    ];

    for (const s of branchStocks) {
      const invStatus =
        s.qty === 0
          ? "out_of_stock"
          : s.qty <= p.reorderLevel
            ? "low_stock"
            : "in_stock";

      await prisma.inventory.create({
        data: {
          productId: prod.id,
          warehouseId: s.warehouse.id,
          quantity: s.qty,
          reserved: 0,
          available: s.qty,
          status: invStatus,
          last_counted: daysAgo(7),
        },
      });

      await prisma.branchInventory.create({
        data: {
          productId: prod.id,
          branchId: s.branch.id,
          quantity: s.qty,
          reserved: 0,
          available: s.qty,
          reorder_level: p.reorderLevel,
          reorder_quantity: p.reorderQty,
          status: invStatus,
          bin_location: p.bin,
          last_counted: daysAgo(7),
        },
      });

      if (s.qty > 0) {
        await prisma.stockBatch.create({
          data: {
            productId: prod.id,
            warehouseId: s.warehouse.id,
            initialQuantity: s.qty,
            currentQuantity: s.qty,
            unitCost: new Prisma.Decimal(p.cost_price),
            receivedAt: daysAgo(25),
          },
        });
      }
    }
  }

  // Record 2 historical price changes so Product Price History tab is populated
  await prisma.productPriceChange.createMany({
    data: [
      {
        productId: productsBySku.get("PHL 9W-E27")!.id,
        oldCost: 260,
        newCost: 280,
        oldPrice: 420,
        newPrice: 450,
        changedById: adminUser.id,
        createdAt: daysAgo(18),
      },
      {
        productId: productsBySku.get("TRK 45A-DP")!.id,
        oldCost: 490,
        newCost: 520,
        oldPrice: 800,
        newPrice: 850,
        changedById: adminUser.id,
        createdAt: daysAgo(10),
      },
    ],
  });

  // =========================================================================
  // 6. Customers, CustomerCodeSetting & DocumentSequences
  // =========================================================================
  console.log("🧑‍🤝‍🧑 Creating customers and document sequences...");
  await prisma.customerCodeSetting.create({
    data: { prefix: "CU", nextNumber: 7 },
  });

  const customerWalkIn = await prisma.customer.create({
    data: {
      code: "CU000001",
      name: "Walk-in Cash Customer",
      customerType: "RETAIL",
      creditLimit: new Prisma.Decimal(0),
      currentBalance: new Prisma.Decimal(0),
      salesmanId: cashierUser.id,
    },
  });
  const customerKilimani = await prisma.customer.create({
    data: {
      code: "CU000002",
      name: "Kilimani Hardware & Electricals Ltd",
      email: "accounts@kilimanihardware.co.ke",
      phone: "+254 720 345 678",
      address: "Argwings Kodhek Rd, Kilimani, Nairobi",
      taxId: "P051908123K",
      customerType: "WHOLESALE",
      creditLimit: new Prisma.Decimal(300000),
      currentBalance: new Prisma.Decimal(46400),
      salesmanId: salesUser.id,
    },
  });
  const customerAthiRiver = await prisma.customer.create({
    data: {
      code: "CU000003",
      name: "Athi River Construction Co.",
      email: "procurement@athiconstruction.co.ke",
      phone: "+254 721 555 210",
      address: "Mombasa Road, Athi River",
      taxId: "P051442211M",
      customerType: "WHOLESALE",
      creditLimit: new Prisma.Decimal(500000),
      currentBalance: new Prisma.Decimal(0),
      salesmanId: salesUser.id,
    },
  });
  const customerCoastal = await prisma.customer.create({
    data: {
      code: "CU000004",
      name: "Mombasa Coastal Builders",
      email: "supply@coastalbuilders.co.ke",
      phone: "+254 733 412 890",
      address: "Nyerere Avenue, Mombasa",
      taxId: "P051778899R",
      customerType: "WHOLESALE",
      creditLimit: new Prisma.Decimal(250000),
      currentBalance: new Prisma.Decimal(0),
      salesmanId: salesMsaUser.id,
    },
  });
  const customerWestgate = await prisma.customer.create({
    data: {
      code: "CU000005",
      name: "Westgate Interiors Ltd",
      email: "projects@westgateinteriors.co.ke",
      phone: "+254 722 890 112",
      address: "Mwanzi Road, Westlands, Nairobi",
      taxId: "P051332244D",
      customerType: "CORPORATE",
      creditLimit: new Prisma.Decimal(200000),
      currentBalance: new Prisma.Decimal(0),
      salesmanId: managerUser.id,
    },
  });
  const customerKibera = await prisma.customer.create({
    data: {
      code: "CU000006",
      name: "Kibera Community Clinic",
      email: "admin@kiberaclinic.or.ke",
      phone: "+254 712 654 321",
      address: "Kibera Drive, Nairobi",
      customerType: "RETAIL",
      creditLimit: new Prisma.Decimal(50000),
      currentBalance: new Prisma.Decimal(0),
      salesmanId: salesUser.id,
    },
  });

  const seqTypes: Array<{ type: SalesDocumentType; prefix: string }> = [
    { type: SalesDocumentType.DRAFT, prefix: "DRF" },
    { type: SalesDocumentType.QUOTE, prefix: "QTN" },
    { type: SalesDocumentType.OPEN_INVOICE, prefix: "INV" },
    { type: SalesDocumentType.CLOSED_INVOICE, prefix: "INV" },
    { type: SalesDocumentType.INVOICE, prefix: "INV" },
    { type: SalesDocumentType.CREDIT_NOTE, prefix: "CRN" },
  ];
  for (const br of branches) {
    for (const st of seqTypes) {
      await prisma.documentSequence.create({
        data: {
          branchId: br.id,
          type: st.type,
          prefix: st.prefix,
          nextNumber: br.id === westlandsBranch.id ? 10 : 5,
        },
      });
    }
  }

  // =========================================================================
  // 7. Finance Foundations: Fiscal Year, Periods, Journals, Chart of Accounts
  // =========================================================================
  console.log("📒 Creating Fiscal Year, Journals, and Chart of Accounts...");
  const currentYear = new Date().getFullYear();
  const fiscalYear = await prisma.fiscalYear.create({
    data: {
      name: String(currentYear),
      startDate: new Date(currentYear, 0, 1),
      endDate: new Date(currentYear, 11, 31, 23, 59, 59),
      status: FiscalStatus.open,
    },
  });

  const periods: Array<{ id: string; month: number; name: string }> = [];
  for (let month = 0; month < 12; month++) {
    const pStart = new Date(currentYear, month, 1);
    const pEnd = new Date(currentYear, month + 1, 0, 23, 59, 59);
    const p = await prisma.fiscalPeriod.create({
      data: {
        fiscalYearId: fiscalYear.id,
        name: pStart.toLocaleString("en-US", {
          month: "short",
          year: "numeric",
        }),
        startDate: pStart,
        endDate: pEnd,
        status: FiscalStatus.open,
      },
    });
    periods.push({ id: p.id, month, name: p.name });
  }
  const currentPeriod = periods[new Date().getMonth()] ?? periods[0];

  const journalSale = await prisma.journal.create({
    data: { code: "SALE", name: "Sales Journal", type: JournalType.sale },
  });
  const journalPurchase = await prisma.journal.create({
    data: {
      code: "PURCH",
      name: "Purchases Journal",
      type: JournalType.purchase,
    },
  });
  const journalCash = await prisma.journal.create({
    data: {
      code: "CASH",
      name: "Cash Receipts & Disbursements",
      type: JournalType.cash,
    },
  });
  const journalBank = await prisma.journal.create({
    data: {
      code: "BANK",
      name: "Bank & M-Pesa Journal",
      type: JournalType.bank,
    },
  });
  const journalGeneral = await prisma.journal.create({
    data: { code: "GEN", name: "General Journal", type: JournalType.general },
  });

  const coaDefs: Array<{
    code: string;
    name: string;
    type: AccountType;
    category: string;
    isSystem: boolean;
  }> = [
    {
      code: "1001",
      name: "Cash on Hand",
      type: AccountType.asset,
      category: "Current Assets",
      isSystem: true,
    },
    {
      code: "1002",
      name: "Bank Account",
      type: AccountType.asset,
      category: "Current Assets",
      isSystem: true,
    },
    {
      code: "1003",
      name: "Mobile Money (M-Pesa)",
      type: AccountType.asset,
      category: "Current Assets",
      isSystem: true,
    },
    {
      code: "1004",
      name: "Petty Cash",
      type: AccountType.asset,
      category: "Current Assets",
      isSystem: true,
    },
    {
      code: "1100",
      name: "Accounts Receivable",
      type: AccountType.asset,
      category: "Current Assets",
      isSystem: true,
    },
    {
      code: "1200",
      name: "Inventory Asset",
      type: AccountType.asset,
      category: "Current Assets",
      isSystem: true,
    },
    {
      code: "2001",
      name: "Sales Tax Payable",
      type: AccountType.liability,
      category: "Current Liabilities",
      isSystem: true,
    },
    {
      code: "2100",
      name: "Accounts Payable",
      type: AccountType.liability,
      category: "Current Liabilities",
      isSystem: true,
    },
    {
      code: "3001",
      name: "Owner's Equity",
      type: AccountType.equity,
      category: "Equity",
      isSystem: true,
    },
    {
      code: "4001",
      name: "Sales Revenue",
      type: AccountType.revenue,
      category: "Revenue",
      isSystem: true,
    },
    {
      code: "5001",
      name: "Cost of Goods Sold",
      type: AccountType.expense,
      category: "Direct Costs",
      isSystem: true,
    },
    {
      code: "6001",
      name: "Rent & Premises",
      type: AccountType.expense,
      category: "Operating Expenses",
      isSystem: false,
    },
    {
      code: "6002",
      name: "Utilities & Internet",
      type: AccountType.expense,
      category: "Operating Expenses",
      isSystem: false,
    },
    {
      code: "6003",
      name: "Salaries & Wages",
      type: AccountType.expense,
      category: "Operating Expenses",
      isSystem: false,
    },
    {
      code: "6004",
      name: "Transport & Fuel",
      type: AccountType.expense,
      category: "Operating Expenses",
      isSystem: false,
    },
    {
      code: "6900",
      name: "General Operating Expenses",
      type: AccountType.expense,
      category: "Operating Expenses",
      isSystem: true,
    },
  ];

  const coaByCode = new Map<
    string,
    { id: string; account_code: string; account_type: AccountType }
  >();
  for (const acc of coaDefs) {
    const created = await prisma.chartOfAccount.create({
      data: {
        account_code: acc.code,
        account_name: acc.name,
        account_type: acc.type,
        category: acc.category,
        is_system: acc.isSystem,
        is_active: true,
        current_balance: 0,
      },
    });
    coaByCode.set(acc.code, created);
  }

  let jeCounter = 0;
  const postBalancedJournal = async (opts: {
    entryDate: Date;
    journalId: string;
    branchId: string;
    description: string;
    sourceType: string;
    sourceId: string;
    createdBy: string;
    lines: Array<{
      accountCode: string;
      debit: number;
      credit: number;
      description?: string;
    }>;
  }) => {
    jeCounter += 1;
    const entryNo = `JE-${currentYear}-${String(jeCounter).padStart(6, "0")}`;
    const totalDebit = opts.lines.reduce((s, l) => s + Math.round(l.debit), 0);
    const totalCredit = opts.lines.reduce(
      (s, l) => s + Math.round(l.credit),
      0,
    );
    if (totalDebit !== totalCredit || totalDebit <= 0) {
      throw new Error(
        `Unbalanced seed journal ${entryNo}: DR ${totalDebit} CR ${totalCredit}`,
      );
    }

    const period = periods[opts.entryDate.getMonth()] ?? currentPeriod;
    const header = await prisma.journalHeader.create({
      data: {
        entry_no: entryNo,
        entry_date: opts.entryDate,
        period_id: period.id,
        journal_id: opts.journalId,
        branch_id: opts.branchId,
        description: opts.description,
        total_debit: new Prisma.Decimal(totalDebit),
        total_credit: new Prisma.Decimal(totalCredit),
        source_type: opts.sourceType,
        source_id: opts.sourceId,
        created_by: opts.createdBy,
      },
    });

    for (let i = 0; i < opts.lines.length; i++) {
      const l = opts.lines[i];
      const acc = coaByCode.get(l.accountCode)!;
      const dr = Math.round(l.debit);
      const cr = Math.round(l.credit);
      await prisma.journalLine.create({
        data: {
          header_id: header.id,
          account_id: acc.id,
          line_no: i + 1,
          description: l.description ?? opts.description,
          debit: new Prisma.Decimal(dr),
          credit: new Prisma.Decimal(cr),
        },
      });
      const isNormalDebit =
        acc.account_type === AccountType.asset ||
        acc.account_type === AccountType.expense;
      const delta = isNormalDebit ? dr - cr : cr - dr;
      await prisma.chartOfAccount.update({
        where: { id: acc.id },
        data: { current_balance: { increment: delta } },
      });
    }
    return header;
  };

  // Opening Balances: Inventory Value + Cash + Bank + M-Pesa = Owner's Equity
  const totalInventoryVal = Math.round(
    productSeeds.reduce(
      (sum, p) =>
        sum + p.cost_price * (p.stock.main + p.stock.wl + p.stock.msa),
      0,
    ),
  );
  const openingCash = 185000;
  const openingBank = 1450000;
  const openingMpesa = 240000;
  const openingEquity =
    totalInventoryVal + openingCash + openingBank + openingMpesa;

  await postBalancedJournal({
    entryDate: daysAgo(30),
    journalId: journalGeneral.id,
    branchId: mainBranch.id,
    description: "Opening balances — Inventory, Cash, Bank & Owner's Equity",
    sourceType: "OPENING_BALANCE",
    sourceId: "OPEN-2026",
    createdBy: financeUser.id,
    lines: [
      {
        accountCode: "1200",
        debit: totalInventoryVal,
        credit: 0,
        description: "Opening stock valuation",
      },
      {
        accountCode: "1001",
        debit: openingCash,
        credit: 0,
        description: "Opening cash float",
      },
      {
        accountCode: "1002",
        debit: openingBank,
        credit: 0,
        description: "Opening bank balance",
      },
      {
        accountCode: "1003",
        debit: openingMpesa,
        credit: 0,
        description: "Opening M-Pesa paybill balance",
      },
      {
        accountCode: "3001",
        debit: 0,
        credit: openingEquity,
        description: "Opening capital & retained earnings",
      },
    ],
  });

  // =========================================================================
  // 8. Bank Accounts, Treasury & Petty Cash
  // =========================================================================
  console.log("🏦 Creating bank accounts and petty cash fund...");
  const kcbBank = await prisma.bankAccount.create({
    data: {
      account_name: "KCB Industrial Area Operating",
      account_number: "1104829100",
      bank_name: "KCB Bank Kenya",
      branch: "Industrial Area",
      branchId: mainBranch.id,
      account_type: "checking",
      currency: "KES",
      current_balance: 1450000,
      available_balance: 1450000,
    },
  });
  const equityBank = await prisma.bankAccount.create({
    data: {
      account_name: "Equity Westlands Till Settlement",
      account_number: "0291847502",
      bank_name: "Equity Bank Kenya",
      branch: "Westlands",
      branchId: westlandsBranch.id,
      account_type: "checking",
      currency: "KES",
      current_balance: 425000,
      available_balance: 425000,
    },
  });

  await prisma.bankTransaction.createMany({
    data: [
      {
        transaction_no: "BNK-2026-0001",
        bank_account_id: kcbBank.id,
        branchId: mainBranch.id,
        transaction_type: "income",
        amount: 1450000,
        balance_after: 1450000,
        description: "Opening bank balance transfer",
        reference_no: "OPEN-KCB",
        category: "Opening Balance",
        is_reconciled: true,
        reconciled_date: daysAgo(29),
        transaction_date: daysAgo(30),
      },
      {
        transaction_no: "BNK-2026-0002",
        bank_account_id: equityBank.id,
        branchId: westlandsBranch.id,
        transaction_type: "income",
        amount: 425000,
        balance_after: 425000,
        description: "Westlands M-Pesa & card settlement",
        reference_no: "EQ-SET-01",
        category: "Sales Settlement",
        is_reconciled: true,
        reconciled_date: daysAgo(4),
        transaction_date: daysAgo(5),
      },
    ],
  });

  const pettyFund = await prisma.pettyCashFund.create({
    data: {
      name: "Westlands Branch Petty Cash",
      branchId: westlandsBranch.id,
      custodianId: custodianUser.id,
      imprestAmount: 30000,
      maxPerTransaction: 5000,
      balance: 23500,
      createdById: financeUser.id,
    },
  });

  const pettyTopupJe = await postBalancedJournal({
    entryDate: daysAgo(15),
    journalId: journalCash.id,
    branchId: westlandsBranch.id,
    description: "Petty cash imprest float top-up — Westlands",
    sourceType: "PETTY_CASH",
    sourceId: pettyFund.id,
    createdBy: financeUser.id,
    lines: [
      { accountCode: "1004", debit: 30000, credit: 0 },
      { accountCode: "1002", debit: 0, credit: 30000 },
    ],
  });
  const pettyDisb1Je = await postBalancedJournal({
    entryDate: daysAgo(8),
    journalId: journalCash.id,
    branchId: westlandsBranch.id,
    description: "Petty cash disbursement — Dispatch boda courier",
    sourceType: "PETTY_CASH",
    sourceId: pettyFund.id,
    createdBy: custodianUser.id,
    lines: [
      { accountCode: "6004", debit: 2500, credit: 0 },
      { accountCode: "1004", debit: 0, credit: 2500 },
    ],
  });
  const pettyDisb2Je = await postBalancedJournal({
    entryDate: daysAgo(3),
    journalId: journalCash.id,
    branchId: westlandsBranch.id,
    description: "Petty cash disbursement — Office tea & stationery",
    sourceType: "PETTY_CASH",
    sourceId: pettyFund.id,
    createdBy: custodianUser.id,
    lines: [
      { accountCode: "6900", debit: 4000, credit: 0 },
      { accountCode: "1004", debit: 0, credit: 4000 },
    ],
  });

  await prisma.pettyCashEntry.createMany({
    data: [
      {
        entryNumber: "PC-2026-0001",
        fundId: pettyFund.id,
        type: "TOPUP",
        amount: 30000,
        balanceAfter: 30000,
        payee: "Beatrice Achieng",
        category: "Float Top-Up",
        description: "Initial monthly petty cash imprest",
        receiptRef: "KCB-TRF-881",
        entryDate: daysAgo(15),
        counterAccountId: coaByCode.get("1002")!.id,
        journalHeaderId: pettyTopupJe.id,
        recordedById: financeUser.id,
      },
      {
        entryNumber: "PC-2026-0002",
        fundId: pettyFund.id,
        type: "DISBURSEMENT",
        amount: 2500,
        balanceAfter: 27500,
        payee: "QuickRide Courier",
        category: "Transport & Fuel",
        description: "Urgent customer parcel delivery to Kilimani",
        receiptRef: "RCP-441",
        entryDate: daysAgo(8),
        counterAccountId: coaByCode.get("6004")!.id,
        journalHeaderId: pettyDisb1Je.id,
        recordedById: custodianUser.id,
      },
      {
        entryNumber: "PC-2026-0003",
        fundId: pettyFund.id,
        type: "DISBURSEMENT",
        amount: 4000,
        balanceAfter: 23500,
        payee: "Text Book Centre",
        category: "Office Supplies",
        description: "Thermal receipt rolls and printer toner",
        receiptRef: "TBC-9920",
        entryDate: daysAgo(3),
        counterAccountId: coaByCode.get("6900")!.id,
        journalHeaderId: pettyDisb2Je.id,
        recordedById: custodianUser.id,
      },
    ],
  });

  // =========================================================================
  // 9. Promotions, Cashier Sessions, Sales Documents, Payments, AR & M-Pesa
  // =========================================================================
  console.log("🧾 Creating promotions, cashier sessions, sales & AR...");
  const promoLighting = await prisma.promotion.create({
    data: {
      code: "LIGHT10",
      name: "10% Off All LED Lighting",
      description: "Seasonal discount on Philips & Tronic LED lighting range",
      type: "PERCENT_OFF",
      value: 10,
      scope: "CATEGORY",
      categories: ["LIGHTING"],
      productIds: [],
      branchIds: [westlandsBranch.id, mombasaBranch.id],
      minQuantity: 5,
      startsAt: daysAgo(14),
      endsAt: daysFromNow(30),
      status: "ACTIVE",
      createdById: managerUser.id,
      activatedById: adminUser.id,
      activatedAt: daysAgo(14),
    },
  });
  await prisma.promotion.create({
    data: {
      code: "SOCKET10P1",
      name: "Buy 10 Tronic Twin Sockets Get 1 Free",
      description: "Bulk contractor promotion on Tronic 13A twin sockets",
      type: "BUY_X_GET_Y",
      value: 0,
      buyQty: 10,
      getQty: 1,
      scope: "PRODUCT",
      categories: [],
      productIds: [productsBySku.get("TRK 5213")!.id],
      branchIds: [],
      minQuantity: 10,
      startsAt: daysAgo(7),
      endsAt: daysFromNow(45),
      status: "ACTIVE",
      createdById: salesUser.id,
      activatedById: managerUser.id,
      activatedAt: daysAgo(7),
    },
  });

  const closedSession = await prisma.cashierSession.create({
    data: {
      sessionNo: "SES-WL-0001",
      userId: cashierUser.id,
      branchId: westlandsBranch.id,
      openingBalance: 10000,
      closingBalance: 44800,
      expectedCash: 44800,
      actualCash: 44800,
      cashVariance: 0,
      totalSalesCount: 2,
      totalSalesAmount: 69600,
      totalCashReceived: 34800,
      totalCardReceived: 0,
      totalMpesaReceived: 34800,
      openedAt: daysAgo(2),
      closedAt: daysAgo(1),
      reconciledAt: daysAgo(1),
      status: "RECONCILED",
      notes: "End-of-day shift balanced cleanly",
    },
  });

  const openSession = await prisma.cashierSession.create({
    data: {
      sessionNo: "SES-WL-0002",
      userId: cashierUser.id,
      branchId: westlandsBranch.id,
      openingBalance: 10000,
      totalSalesCount: 0,
      totalSalesAmount: 0,
      openedAt: new Date(),
      status: "OPEN",
      notes: "Active till session",
    },
  });

  // Sale 1: Paid POS Cash Sale (Walk-in, Westlands) -> Net 30,000 + VAT 4,800 = 34,800
  const prodBulb = productsBySku.get("PHL 9W-E27")!;
  const prodSocket = productsBySku.get("TRK 5213")!;
  const sale1Sub = 30000;
  const sale1Tax = 4800;
  const sale1Tot = 34800;
  const sale1Cogs = 50 * prodBulb.cost_price + 20 * prodSocket.cost_price;

  const sale1Doc = await prisma.salesDocument.create({
    data: {
      documentId: "INV-ALM-0001",
      invoiceNumber: "INV-ALM-0001",
      type: "CLOSED_INVOICE",
      status: "PAID",
      branchId: westlandsBranch.id,
      customerId: customerWalkIn.id,
      createdById: cashierUser.id,
      invoicedById: cashierUser.id,
      closedById: cashierUser.id,
      closedAt: daysAgo(2),
      sessionId: closedSession.id,
      subtotal: sale1Sub,
      discount: 0,
      tax: sale1Tax,
      total: sale1Tot,
      paymentStatus: "PAID",
      paidAmount: sale1Tot,
      balance: 0,
      issueDate: daysAgo(2),
      items: {
        create: [
          {
            productId: prodBulb.id,
            description: prodBulb.name,
            quantity: 50,
            unitPrice: 450,
            taxRate: VAT,
            subtotal: 22500,
            taxAmount: 3600,
            total: 26100,
          },
          {
            productId: prodSocket.id,
            description: prodSocket.name,
            quantity: 20,
            unitPrice: 350,
            taxRate: VAT,
            subtotal: 7000,
            taxAmount: 1120,
            total: 8120,
          },
          {
            productId: productsBySku.get("LE T809-GL-DL")!.id,
            description: "LED 2FT 6500K TUBE",
            quantity: 2,
            unitPrice: 250,
            taxRate: VAT,
            subtotal: 500,
            taxAmount: 80,
            total: 580,
          },
        ],
      },
      payments: {
        create: {
          customerId: customerWalkIn.id,
          amount: sale1Tot,
          paymentDate: daysAgo(2),
          method: PaymentMethod.cash,
          reference: "POS-CASH-001",
          createdById: cashierUser.id,
        },
      },
    },
  });

  await prisma.promotionRedemption.create({
    data: {
      promotionId: promoLighting.id,
      salesDocumentId: sale1Doc.id,
      productId: prodBulb.id,
      branchId: westlandsBranch.id,
      quantity: 50,
      amount: 2250,
    },
  });

  await postBalancedJournal({
    entryDate: daysAgo(2),
    journalId: journalSale.id,
    branchId: westlandsBranch.id,
    description: "POS Cash Sale INV-ALM-0001",
    sourceType: "SALES_DOCUMENT",
    sourceId: sale1Doc.id,
    createdBy: cashierUser.id,
    lines: [
      { accountCode: "1001", debit: sale1Tot, credit: 0 },
      { accountCode: "4001", debit: 0, credit: sale1Sub },
      { accountCode: "2001", debit: 0, credit: sale1Tax },
    ],
  });
  await postBalancedJournal({
    entryDate: daysAgo(2),
    journalId: journalSale.id,
    branchId: westlandsBranch.id,
    description: "COGS for INV-ALM-0001",
    sourceType: "SALES_COGS",
    sourceId: sale1Doc.id,
    createdBy: cashierUser.id,
    lines: [
      { accountCode: "5001", debit: sale1Cogs, credit: 0 },
      { accountCode: "1200", debit: 0, credit: sale1Cogs },
    ],
  });

  // Sale 2: M-Pesa Sale (Westgate Interiors) -> Net 30,000 + VAT 4,800 = 34,800
  const prodDownlight = productsBySku.get("PHL 12W-DL")!;
  const prodExt = productsBySku.get("TRK EXT-5M")!;
  const sale2Sub = 30000;
  const sale2Tax = 4800;
  const sale2Tot = 34800;

  const sale2Doc = await prisma.salesDocument.create({
    data: {
      documentId: "INV-ALM-0002",
      invoiceNumber: "INV-ALM-0002",
      type: "CLOSED_INVOICE",
      status: "PAID",
      branchId: westlandsBranch.id,
      customerId: customerWestgate.id,
      createdById: cashierUser.id,
      invoicedById: cashierUser.id,
      closedById: cashierUser.id,
      closedAt: daysAgo(2),
      sessionId: closedSession.id,
      subtotal: sale2Sub,
      discount: 0,
      tax: sale2Tax,
      total: sale2Tot,
      paymentStatus: "PAID",
      paidAmount: sale2Tot,
      balance: 0,
      issueDate: daysAgo(2),
      items: {
        create: [
          {
            productId: prodDownlight.id,
            description: prodDownlight.name,
            quantity: 12,
            unitPrice: 1100,
            taxRate: VAT,
            subtotal: 13200,
            taxAmount: 2112,
            total: 15312,
          },
          {
            productId: prodExt.id,
            description: prodExt.name,
            quantity: 8,
            unitPrice: 2100,
            taxRate: VAT,
            subtotal: 16800,
            taxAmount: 2688,
            total: 19488,
          },
        ],
      },
      payments: {
        create: {
          customerId: customerWestgate.id,
          amount: sale2Tot,
          paymentDate: daysAgo(2),
          method: PaymentMethod.mpesa,
          reference: "SLJ94K82MP",
          createdById: cashierUser.id,
        },
      },
    },
  });

  await prisma.mpesaRequest.createMany({
    data: [
      {
        checkoutRequestId: "ws_CO_1512202611223344",
        merchantRequestId: "29115-34620561-1",
        phone: "254722890112",
        amount: sale2Tot,
        accountReference: "INV-ALM-0002",
        description: "Payment for Westgate Interiors Ltd",
        branchId: westlandsBranch.id,
        salesDocumentId: sale2Doc.id,
        status: "SUCCESS",
        resultCode: 0,
        resultDesc: "The service request is processed successfully.",
        receiptNumber: "SLJ94K82MP",
        paidAmount: sale2Tot,
        transactionDate: daysAgo(2),
        createdById: cashierUser.id,
      },
      {
        checkoutRequestId: "ws_CO_1712202609112233",
        merchantRequestId: "29115-34620999-2",
        phone: "254720345678",
        amount: 46400,
        accountReference: "INV-DAR-0001",
        description: "Balance settlement STK push",
        branchId: westlandsBranch.id,
        status: "PENDING",
        createdById: salesUser.id,
      },
    ],
  });

  await postBalancedJournal({
    entryDate: daysAgo(2),
    journalId: journalSale.id,
    branchId: westlandsBranch.id,
    description: "POS M-Pesa Sale INV-ALM-0002",
    sourceType: "SALES_DOCUMENT",
    sourceId: sale2Doc.id,
    createdBy: cashierUser.id,
    lines: [
      { accountCode: "1003", debit: sale2Tot, credit: 0 },
      { accountCode: "4001", debit: 0, credit: sale2Sub },
      { accountCode: "2001", debit: 0, credit: sale2Tax },
    ],
  });

  // Sale 3: B2B Open Credit Invoice (Kilimani Hardware) -> Net 80,000 + VAT 12,800 = 92,800; Half paid (46,400)
  const prodFridge = productsBySku.get("VP FG13-BS")!;
  const prodTube4 = productsBySku.get("LE T818-GL-DL")!;
  const sale3Sub = 80000;
  const sale3Tax = 12800;
  const sale3Tot = 92800;
  const sale3Paid = 46400;
  const sale3Bal = 46400;

  const sale3Doc = await prisma.salesDocument.create({
    data: {
      documentId: "INV-DAR-0001",
      invoiceNumber: "INV-DAR-0001",
      type: "OPEN_INVOICE",
      status: "PARTIALLY_PAID",
      branchId: westlandsBranch.id,
      customerId: customerKilimani.id,
      createdById: salesUser.id,
      invoicedById: salesUser.id,
      subtotal: sale3Sub,
      discount: 0,
      tax: sale3Tax,
      total: sale3Tot,
      paymentStatus: "PARTIALLY_PAID",
      paidAmount: sale3Paid,
      balance: sale3Bal,
      issueDate: daysAgo(12),
      dueDate: daysFromNow(18),
      terms: "NET 30 Days",
      items: {
        create: [
          {
            productId: prodFridge.id,
            description: prodFridge.name,
            quantity: 25,
            unitPrice: 2200,
            taxRate: VAT,
            subtotal: 55000,
            taxAmount: 8800,
            total: 63800,
          },
          {
            productId: prodTube4.id,
            description: prodTube4.name,
            quantity: 83,
            unitPrice: 300,
            taxRate: VAT,
            subtotal: 24900,
            taxAmount: 3984,
            total: 28884,
          },
          {
            productId: productsBySku.get("TRK JB-30")!.id,
            description: "Adjustment / Connectors",
            quantity: 1,
            unitPrice: 100,
            taxRate: VAT,
            subtotal: 100,
            taxAmount: 16,
            total: 116,
          },
        ],
      },
      payments: {
        create: {
          customerId: customerKilimani.id,
          amount: sale3Paid,
          paymentDate: daysAgo(5),
          method: PaymentMethod.bank_transfer,
          reference: "EFT-KIL-5512",
          createdById: financeUser.id,
        },
      },
    },
  });

  const arRecord = await prisma.accountReceivable.create({
    data: {
      invoice_no: "INV-DAR-0001",
      customer_name: customerKilimani.name,
      customer_email: customerKilimani.email,
      customer_phone: customerKilimani.phone,
      branch_id: westlandsBranch.id,
      total_amount: sale3Tot,
      paid_amount: sale3Paid,
      balance: sale3Bal,
      invoice_date: daysAgo(12),
      due_date: daysFromNow(18),
      status: "partial",
      aging_days: 12,
    },
  });
  await prisma.aRPayment.create({
    data: {
      payment_no: "ARP-2026-0001",
      ar_id: arRecord.id,
      amount: sale3Paid,
      payment_method: PaymentMethod.bank_transfer,
      payment_date: daysAgo(5),
      bank_name: "Equity Bank Kenya",
      transaction_id: "EFT-KIL-5512",
      notes: "50% deposit on wholesale invoice",
    },
  });

  await postBalancedJournal({
    entryDate: daysAgo(12),
    journalId: journalSale.id,
    branchId: westlandsBranch.id,
    description: "Wholesale Invoice INV-DAR-0001 — Kilimani Hardware",
    sourceType: "SALES_DOCUMENT",
    sourceId: sale3Doc.id,
    createdBy: salesUser.id,
    lines: [
      { accountCode: "1100", debit: sale3Tot, credit: 0 },
      { accountCode: "4001", debit: 0, credit: sale3Sub },
      { accountCode: "2001", debit: 0, credit: sale3Tax },
    ],
  });
  await postBalancedJournal({
    entryDate: daysAgo(5),
    journalId: journalBank.id,
    branchId: westlandsBranch.id,
    description: "AR Receipt EFT-KIL-5512 — Kilimani Hardware",
    sourceType: "AR_PAYMENT",
    sourceId: arRecord.id,
    createdBy: financeUser.id,
    lines: [
      { accountCode: "1002", debit: sale3Paid, credit: 0 },
      { accountCode: "1100", debit: 0, credit: sale3Paid },
    ],
  });

  // Sale 4: Sent Quotation (Athi River Construction)
  const prodMccb = productsBySku.get("MG 100L-0063-04")!;
  const quoteDoc = await prisma.salesDocument.create({
    data: {
      documentId: "QTN-DAR-0001",
      quoteNumber: "QTN-DAR-0001",
      type: "QUOTE",
      status: "SENT",
      branchId: westlandsBranch.id,
      customerId: customerAthiRiver.id,
      createdById: salesUser.id,
      subtotal: 48600,
      discount: 0,
      tax: 7776,
      total: 56376,
      balance: 56376,
      issueDate: daysAgo(3),
      dueDate: daysFromNow(14),
      notes: "Phase 2 switchgear quotation for Athi River warehouse",
      items: {
        create: {
          productId: prodMccb.id,
          description: prodMccb.name,
          quantity: 10,
          unitPrice: 4860,
          taxRate: VAT,
          subtotal: 48600,
          taxAmount: 7776,
          total: 56376,
        },
      },
    },
  });

  // =========================================================================
  // 10. Sales Orders, Dispatch Notes, Fleet Trucks & Deliveries
  // =========================================================================
  console.log(
    "🚚 Creating fleet trucks, sales orders, dispatch notes & deliveries...",
  );
  const truck1 = await prisma.truck.create({
    data: {
      registration: "KCA 123A",
      model: "ASHOK LEYLAND",
      capacity: 2500,
      license_plate: "KCA-123A",
      vehicle_type: "Box Truck",
    },
  });
  await prisma.truck.create({
    data: {
      registration: "KDK 482M",
      model: "ISUZU NQR",
      capacity: 4000,
      license_plate: "KDK-482M",
      vehicle_type: "Flatbed Lorry",
    },
  });

  const so1 = await prisma.salesOrder.create({
    data: {
      soNumber: "SO-2026-0001",
      customerId: customerAthiRiver.id,
      branchId: mainBranch.id,
      status: "DISPATCHED",
      subtotal: 62000,
      tax: 9920,
      totalAmount: 71920,
      notes: "Solar floodlights for perimeter lighting",
      createdById: salesUser.id,
    },
  });
  const soItem1 = await prisma.sOItem.create({
    data: {
      salesOrderId: so1.id,
      productId: productsBySku.get("EST EMGR-03")!.id,
      qtyRequested: 20,
      qtyDispatched: 20,
      unitPrice: 3100,
    },
  });
  const dn1 = await prisma.dispatchNote.create({
    data: {
      dnNumber: "DN-2026-0001",
      salesOrderId: so1.id,
      dispatchedById: clerkUser.id,
      dispatchedAt: daysAgo(1),
    },
  });
  await prisma.dispatchItem.create({
    data: {
      dispatchNoteId: dn1.id,
      soItemId: soItem1.id,
      productId: productsBySku.get("EST EMGR-03")!.id,
      qtyDispatched: 20,
      totalCogs: new Prisma.Decimal(20 * 1400),
    },
  });

  const delivery1 = await prisma.delivery.create({
    data: {
      deliveryNo: "DEL-2026-0001",
      status: "in_transit",
      driverId: driverUser.id,
      truckId: truck1.id,
      destination: "Mombasa Road, Athi River",
      estimatedKm: 28,
      scheduledDate: new Date(),
      pickedUpAt: daysAgo(1),
      notes: "Call site engineer on arrival",
    },
  });
  await prisma.deliveryDispatchNote.create({
    data: { deliveryId: delivery1.id, dispatchNoteId: dn1.id },
  });

  // =========================================================================
  // 11. Purchasing: Requisitions, LPOs, GRNs, Accounts Payable, RFQs, Evaluations
  // =========================================================================
  console.log(
    "📦 Creating requisitions, LPOs, GRNs, AP, RFQs & vendor evaluations...",
  );
  const req1 = await prisma.purchaseRequisition.create({
    data: {
      requisitionNumber: "PRQ-2026-0001",
      status: "CONVERTED",
      requestedById: warehouseMgrUser.id,
      branchId: mainBranch.id,
      departmentId: deptByCode.get("ops01")!.id,
      estimatedTotal: 285000,
      notes: "Restock fast-moving Tronic sockets & fridge guards",
      submittedAt: daysAgo(14),
      approvedById: adminUser.id,
      approvedAt: daysAgo(13),
      items: {
        create: [
          {
            productId: prodSocket.id,
            description: prodSocket.name,
            quantity: 500,
            estimatedUnitCost: 285,
            estimatedSubtotal: 142500,
          },
          {
            productId: prodFridge.id,
            description: prodFridge.name,
            quantity: 100,
            estimatedUnitCost: 1070,
            estimatedSubtotal: 107000,
          },
        ],
      },
    },
  });

  await prisma.purchaseRequisition.create({
    data: {
      requisitionNumber: "PRQ-2026-0002",
      status: "SUBMITTED",
      requestedById: managerUser.id,
      branchId: westlandsBranch.id,
      departmentId: deptByCode.get("sales01")!.id,
      estimatedTotal: 70000,
      notes: "Urgent replenishment for Westlands MCCB 63A & Floodlights",
      submittedAt: daysAgo(1),
      items: {
        create: [
          {
            productId: prodMccb.id,
            description: prodMccb.name,
            quantity: 10,
            estimatedUnitCost: 3500,
            estimatedSubtotal: 35000,
          },
          {
            productId: productsBySku.get("EST EMGR-03")!.id,
            description: "Emergency Solar Floodlight",
            quantity: 25,
            estimatedUnitCost: 1400,
            estimatedSubtotal: 35000,
          },
        ],
      },
    },
  });

  // LPO 1: Received + GRN + AP Bill (Tronic Kenya Ltd) -> Sub 249,500 + VAT 39,920 = 289,420
  const po1Sub = 249500;
  const po1Tax = 39920;
  const po1Tot = 289420;
  const po1 = await prisma.purchaseOrder.create({
    data: {
      poNumber: "LPO-2026-0001",
      status: "RECEIVED",
      vendorId: vendorTronic.id,
      branchId: mainBranch.id,
      requestedById: procurementUser.id,
      approvedById: ceoUser.id,
      acknowledgedById: financeUser.id,
      destinationWarehouseId: mainWarehouse.id,
      departmentId: deptByCode.get("ops01")!.id,
      sourceRequisitionId: req1.id,
      subtotal: po1Sub,
      tax: po1Tax,
      total: po1Tot,
      expectedDeliveryDate: daysAgo(9),
      submittedAt: daysAgo(12),
      acknowledgedAt: daysAgo(12),
      approvedAt: daysAgo(11),
      notes: "Delivered to Main Storage bay 2",
    },
  });
  const po1Item1 = await prisma.purchaseOrderItem.create({
    data: {
      purchaseOrderId: po1.id,
      productId: prodSocket.id,
      description: prodSocket.name,
      lineType: "STOCKED",
      quantity: 500,
      unitPrice: 285,
      subtotal: 142500,
      receivedQuantity: 500,
    },
  });
  const po1Item2 = await prisma.purchaseOrderItem.create({
    data: {
      purchaseOrderId: po1.id,
      productId: prodFridge.id,
      description: prodFridge.name,
      lineType: "STOCKED",
      quantity: 100,
      unitPrice: 1070,
      subtotal: 107000,
      receivedQuantity: 100,
    },
  });

  const grn1 = await prisma.goodsReceiptNote.create({
    data: {
      grnNumber: "GRN-2026-0001",
      purchaseOrderId: po1.id,
      receivedById: clerkUser.id,
      status: "COMPLETED",
      receivedAt: daysAgo(9),
      notes: "All boxes intact and sealed",
      items: {
        create: [
          { poItemId: po1Item1.id, productId: prodSocket.id, qtyReceived: 500 },
          { poItemId: po1Item2.id, productId: prodFridge.id, qtyReceived: 100 },
        ],
      },
    },
  });

  const apBill1 = await prisma.accountPayable.create({
    data: {
      bill_no: "BILL-TRONIC-401",
      vendorId: vendorTronic.id,
      vendor_name: vendorTronic.name,
      vendor_email: vendorTronic.email,
      vendor_phone: vendorTronic.phone,
      branch_id: mainBranch.id,
      grnId: grn1.id,
      total_amount: po1Tot,
      paid_amount: 150000,
      balance: po1Tot - 150000,
      bill_date: daysAgo(9),
      due_date: daysFromNow(21),
      status: "partial",
      aging_days: 9,
    },
  });
  await prisma.vendor.update({
    where: { id: vendorTronic.id },
    data: { currentBalance: new Prisma.Decimal(po1Tot - 150000) },
  });
  await prisma.aPPayment.create({
    data: {
      payment_no: "APP-2026-0001",
      ap_id: apBill1.id,
      amount: 150000,
      payment_method: PaymentMethod.bank_transfer,
      payment_date: daysAgo(4),
      bank_name: "KCB Bank Kenya",
      transaction_id: "RTGS-TRN-221",
      notes: "First tranche settlement",
    },
  });

  await postBalancedJournal({
    entryDate: daysAgo(9),
    journalId: journalPurchase.id,
    branchId: mainBranch.id,
    description: "GRN-2026-0001 Inventory receipt — Tronic Kenya Ltd",
    sourceType: "GRN",
    sourceId: grn1.id,
    createdBy: financeUser.id,
    lines: [
      { accountCode: "1200", debit: po1Sub, credit: 0 },
      { accountCode: "2001", debit: po1Tax, credit: 0 },
      { accountCode: "2100", debit: 0, credit: po1Tot },
    ],
  });
  await postBalancedJournal({
    entryDate: daysAgo(4),
    journalId: journalBank.id,
    branchId: mainBranch.id,
    description: "AP Payment RTGS-TRN-221 — Tronic Kenya Ltd",
    sourceType: "AP_PAYMENT",
    sourceId: apBill1.id,
    createdBy: financeUser.id,
    lines: [
      { accountCode: "2100", debit: 150000, credit: 0 },
      { accountCode: "1002", debit: 0, credit: 150000 },
    ],
  });

  // LPO 2: Approved open LPO awaiting delivery (Philips East Africa)
  await prisma.purchaseOrder.create({
    data: {
      poNumber: "LPO-2026-0002",
      status: "APPROVED",
      vendorId: vendorPhilips.id,
      branchId: mainBranch.id,
      requestedById: procurementUser.id,
      approvedById: ceoUser.id,
      acknowledgedById: financeUser.id,
      destinationWarehouseId: mainWarehouse.id,
      departmentId: deptByCode.get("ops01")!.id,
      subtotal: 140000,
      tax: 22400,
      total: 162400,
      expectedDeliveryDate: daysFromNow(4),
      submittedAt: daysAgo(3),
      acknowledgedAt: daysAgo(2),
      approvedAt: daysAgo(2),
      items: {
        create: {
          productId: prodBulb.id,
          description: prodBulb.name,
          lineType: "STOCKED",
          quantity: 500,
          unitPrice: 280,
          subtotal: 140000,
        },
      },
    },
  });

  // RFQ & Vendor Evaluations
  const rfq1 = await prisma.rfq.create({
    data: {
      rfqNumber: "RFQ-2026-0001",
      title: "Q1 2027 Lighting & Switchgear Bulk Replenishment",
      branchId: mainBranch.id,
      warehouseId: mainWarehouse.id,
      status: "SENT",
      closingDate: daysFromNow(10),
      createdById: procurementUser.id,
      sentAt: daysAgo(2),
      notes: "Compare lead times and credit terms across suppliers",
    },
  });
  const rfqItem1 = await prisma.rfqItem.create({
    data: {
      rfqId: rfq1.id,
      productId: prodMccb.id,
      description: prodMccb.name,
      quantity: 50,
    },
  });
  const rfqQuote1 = await prisma.rfqQuote.create({
    data: {
      rfqId: rfq1.id,
      vendorId: vendorSchneider.id,
      status: "SUBMITTED",
      leadTimeDays: 7,
      paymentTerms: "NET_45",
      validUntil: daysFromNow(20),
      submittedAt: daysAgo(1),
      enteredById: procurementUser.id,
    },
  });
  await prisma.rfqQuoteLine.create({
    data: { quoteId: rfqQuote1.id, itemId: rfqItem1.id, unitPrice: 3420 },
  });
  await prisma.rfqQuote.create({
    data: {
      rfqId: rfq1.id,
      vendorId: vendorTronic.id,
      status: "INVITED",
    },
  });

  const evalPeriod = `${currentYear}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
  await prisma.vendorEvaluation.createMany({
    data: [
      {
        vendorId: vendorTronic.id,
        evaluatorId: procurementUser.id,
        period: evalPeriod,
        delivery: 5,
        quality: 4,
        price: 5,
        service: 4,
        overall: 4.5,
        comments: "Consistent stock availability and fast Nairobi dispatch",
      },
      {
        vendorId: vendorPhilips.id,
        evaluatorId: procurementUser.id,
        period: evalPeriod,
        delivery: 4,
        quality: 5,
        price: 4,
        service: 5,
        overall: 4.5,
        comments: "Zero defect rate on LED range",
      },
    ],
  });

  // =========================================================================
  // 12. Stock Transfers, Stock Movements & Stock Counts
  // =========================================================================
  console.log("🔄 Creating stock transfer and cycle stock count...");
  const transfer1 = await prisma.stockTransfer.create({
    data: {
      documentId: "IBT-2026-0001",
      status: "DISPATCHED",
      sourceWarehouseId: mainWarehouse.id,
      destinationWarehouseId: westlandsWarehouse.id,
      dispatchMode: "TRUCK",
      truckId: truck1.id,
      driverId: driverUser.id,
      vehicleRegistration: "KCA 123A",
      createdById: clerkUser.id,
      approvedById: warehouseMgrUser.id,
      approvedAt: daysAgo(1),
      pickedById: clerkUser.id,
      pickedAt: daysAgo(1),
      pickingCompletedAt: daysAgo(1),
      dispatchedAt: daysAgo(1),
      notes: "Replenish Westlands MCCB & LED stock",
      items: {
        create: [
          {
            productId: prodMccb.id,
            requested_qty: 10,
            pickedQty: 10,
            dispatched_qty: 10,
            unitCost: new Prisma.Decimal(3500),
          },
          {
            productId: productsBySku.get("EST EMGR-03")!.id,
            requested_qty: 20,
            pickedQty: 20,
            dispatched_qty: 20,
            unitCost: new Prisma.Decimal(1400),
          },
        ],
      },
    },
  });

  await prisma.stockMovement.create({
    data: {
      type: "TRANSFER_OUT",
      quantity: 10,
      productId: prodMccb.id,
      warehouseId: mainWarehouse.id,
      transferId: transfer1.id,
      reference: "IBT-2026-0001",
      createdById: clerkUser.id,
      createdAt: daysAgo(1),
    },
  });

  await prisma.stockCountSequence.create({
    data: { year: currentYear, nextNumber: 2 },
  });
  const count1 = await prisma.stockCount.create({
    data: {
      countNumber: `SC-${currentYear}-0001`,
      warehouseId: westlandsWarehouse.id,
      branchId: westlandsBranch.id,
      type: "CYCLE",
      status: "POSTED",
      blind: true,
      category: "ACCESSORIES",
      notes: "Weekly cycle count — accessories aisle A",
      createdById: warehouseMgrUser.id,
      startedAt: daysAgo(7),
      submittedAt: daysAgo(7),
      submittedById: clerkUser.id,
      postedAt: daysAgo(6),
      totalVarianceValue: 0,
    },
  });
  await prisma.stockCountLine.create({
    data: {
      countId: count1.id,
      productId: prodSocket.id,
      productName: prodSocket.name,
      sku: prodSocket.sku,
      unitCost: prodSocket.cost_price,
      systemQty: 1400,
      countedQty: 1400,
      countedById: clerkUser.id,
      countedAt: daysAgo(7),
      appliedAt: daysAgo(6),
    },
  });

  // =========================================================================
  // 13. CRM: Territories, Leads, Opportunities, Interactions, Tasks, Targets
  // =========================================================================
  console.log("📈 Creating CRM pipeline data...");
  const terrWestlands = await prisma.crmTerritory.create({
    data: {
      name: "Nairobi Westlands & CBD",
      description:
        "Commercial contractors, offices and hardware retailers in Westlands/CBD",
      branchId: westlandsBranch.id,
    },
  });
  const terrMombasa = await prisma.crmTerritory.create({
    data: {
      name: "Mombasa Coastal",
      description: "Coast region hospitality & residential projects",
      branchId: mombasaBranch.id,
    },
  });

  await prisma.crmTerritoryMember.createMany({
    data: [
      { territoryId: terrWestlands.id, userId: salesUser.id },
      { territoryId: terrWestlands.id, userId: managerUser.id },
      { territoryId: terrMombasa.id, userId: salesMsaUser.id },
    ],
  });

  const lead1 = await prisma.crmLead.create({
    data: {
      leadNumber: "LD-2026-0001",
      name: "Eng. Kevin Mwangi",
      company: "Savannah Solar & Power Ltd",
      email: "kmwangi@savannahsolar.co.ke",
      phone: "+254 722 901 345",
      address: "Ngong Road, Nairobi",
      source: "REFERRAL",
      status: "QUALIFIED",
      territoryId: terrWestlands.id,
      branchId: westlandsBranch.id,
      ownerId: salesUser.id,
      notes: "Needs 200 solar floodlights & MCCB panels for Q1 estate project",
    },
  });
  const lead2 = await prisma.crmLead.create({
    data: {
      leadNumber: "LD-2026-0002",
      name: "Amina Hassan",
      company: "Nyali Beach Suites",
      email: "procurement@nyalisuites.co.ke",
      phone: "+254 733 778 899",
      address: "Nyali, Mombasa",
      source: "WEBSITE",
      status: "NEW",
      territoryId: terrMombasa.id,
      branchId: mombasaBranch.id,
      ownerId: salesMsaUser.id,
    },
  });
  const leadConverted = await prisma.crmLead.create({
    data: {
      leadNumber: "LD-2026-0003",
      name: "David Njoroge",
      company: customerAthiRiver.name,
      email: customerAthiRiver.email,
      phone: customerAthiRiver.phone,
      source: "WALK_IN",
      status: "CONVERTED",
      territoryId: terrWestlands.id,
      branchId: westlandsBranch.id,
      ownerId: salesUser.id,
      customerId: customerAthiRiver.id,
      convertedAt: daysAgo(20),
    },
  });

  const opp1 = await prisma.crmOpportunity.create({
    data: {
      opportunityNumber: "OPP-2026-0001",
      title: "Athi River Phase 2 Switchgear Supply",
      leadId: leadConverted.id,
      customerId: customerAthiRiver.id,
      customerName: customerAthiRiver.name,
      salesDocumentId: quoteDoc.id,
      stage: "PROPOSAL",
      value: 56376,
      probability: 60,
      expectedCloseDate: daysFromNow(10),
      territoryId: terrWestlands.id,
      branchId: westlandsBranch.id,
      ownerId: salesUser.id,
      notes: "Quotation QTN-DAR-0001 sent; awaiting site engineer sign-off",
    },
  });
  await prisma.crmOpportunity.create({
    data: {
      opportunityNumber: "OPP-2026-0002",
      title: "Savannah Solar Estate Lighting Rollout",
      leadId: lead1.id,
      stage: "QUALIFICATION",
      value: 620000,
      probability: 40,
      expectedCloseDate: daysFromNow(25),
      territoryId: terrWestlands.id,
      branchId: westlandsBranch.id,
      ownerId: salesUser.id,
    },
  });

  await prisma.crmInteraction.create({
    data: {
      type: "CALL",
      subject: "Follow-up on Phase 2 Switchgear quote",
      notes: "Confirmed stock arrival date for 63A MCCBs",
      interactionDate: daysAgo(1),
      opportunityId: opp1.id,
      customerId: customerAthiRiver.id,
      createdById: salesUser.id,
    },
  });
  await prisma.crmTask.create({
    data: {
      title: "Send revised proforma for Savannah Solar",
      notes: "Include 10% LED lighting promo pricing",
      dueDate: daysFromNow(2),
      status: "OPEN",
      leadId: lead1.id,
      assignedToId: salesUser.id,
      createdById: managerUser.id,
    },
  });
  await prisma.crmSalesTarget.createMany({
    data: [
      {
        userId: salesUser.id,
        territoryId: terrWestlands.id,
        periodStart: new Date(currentYear, new Date().getMonth(), 1),
        periodEnd: new Date(currentYear, new Date().getMonth() + 1, 0),
        targetAmount: 750000,
        createdById: managerUser.id,
      },
      {
        userId: salesMsaUser.id,
        territoryId: terrMombasa.id,
        periodStart: new Date(currentYear, new Date().getMonth(), 1),
        periodEnd: new Date(currentYear, new Date().getMonth() + 1, 0),
        targetAmount: 500000,
        createdById: adminUser.id,
      },
    ],
  });

  // =========================================================================
  // 14. HR & People: Leave, Benefits, Salary Structures, Contracts, Payroll
  // =========================================================================
  console.log(
    "👥 Creating HR leave types, benefits, salary structures & contracts...",
  );
  const leaveAnnual = await prisma.leaveType.create({
    data: {
      name: "Annual Leave",
      description: "Statutory paid annual leave",
      daysAllowed: 21,
      carryOver: true,
    },
  });
  const leaveSick = await prisma.leaveType.create({
    data: {
      name: "Sick Leave",
      description: "Paid medical & sick leave",
      daysAllowed: 14,
      carryOver: false,
    },
  });
  await prisma.leaveType.create({
    data: {
      name: "Compassionate Leave",
      description: "Bereavement & family emergency",
      daysAllowed: 5,
      carryOver: false,
    },
  });

  for (const [, usr] of usersByEmail) {
    await prisma.leaveAllocation.createMany({
      data: [
        {
          userId: usr.id,
          leaveTypeId: leaveAnnual.id,
          year: currentYear,
          allocated: 21,
          used: usr.id === salesUser.id ? 3 : 0,
        },
        {
          userId: usr.id,
          leaveTypeId: leaveSick.id,
          year: currentYear,
          allocated: 14,
          used: 0,
        },
      ],
    });
  }

  await prisma.leaveRequest.createMany({
    data: [
      {
        userId: salesUser.id,
        leaveTypeId: leaveAnnual.id,
        startDate: daysAgo(20),
        endDate: daysAgo(18),
        days: 3,
        reason: "Family travel",
        status: "APPROVED",
        processedBy: hrUser.id,
        processedAt: daysAgo(22),
      },
      {
        userId: cashierUser.id,
        leaveTypeId: leaveAnnual.id,
        startDate: daysFromNow(12),
        endDate: daysFromNow(14),
        days: 3,
        reason: "Upcountry visit",
        status: "PENDING",
      },
    ],
  });

  const benMedical = await prisma.benefit.create({
    data: {
      name: "SHIF & Outpatient Medical Cover",
      type: "HEALTH",
      provider: "Jubilee Insurance",
      description: "Inpatient & outpatient cover for staff + 2 dependants",
    },
  });
  const benPension = await prisma.benefit.create({
    data: {
      name: "NSSF & Staff Pension Scheme",
      type: "RETIREMENT",
      provider: "NSSF / ICEA Lion",
      description: "Tier I & II statutory + employer match",
    },
  });
  for (const u of [
    adminUser,
    managerUser,
    cashierUser,
    salesUser,
    financeUser,
    hrUser,
    procurementUser,
  ]) {
    await prisma.benefitEnrollment.createMany({
      data: [
        { userId: u.id, benefitId: benMedical.id, status: "ACTIVE" },
        { userId: u.id, benefitId: benPension.id, status: "ACTIVE" },
      ],
    });
  }

  const structMgmt = await prisma.salaryStructure.create({
    data: {
      code: "MGMT",
      name: "Management & Heads",
      description: "Branch managers, finance, HR and department heads",
      minSalary: 90000,
      maxSalary: 250000,
    },
  });
  await prisma.salaryComponent.createMany({
    data: [
      {
        structureId: structMgmt.id,
        name: "House Allowance",
        kind: "ALLOWANCE",
        calc: "PERCENT_OF_BASE",
        value: 15,
        sortOrder: 1,
      },
      {
        structureId: structMgmt.id,
        name: "Transport Allowance",
        kind: "ALLOWANCE",
        calc: "FIXED",
        value: 12000,
        sortOrder: 2,
      },
      {
        structureId: structMgmt.id,
        name: "PAYE & Statutory Deductions",
        kind: "DEDUCTION",
        calc: "PERCENT_OF_BASE",
        value: 22,
        sortOrder: 3,
      },
    ],
  });

  const structOps = await prisma.salaryStructure.create({
    data: {
      code: "OPS",
      name: "Sales, Cashiers & Warehouse",
      description: "Frontline retail, warehouse and logistics staff",
      minSalary: 30000,
      maxSalary: 90000,
    },
  });
  await prisma.salaryComponent.createMany({
    data: [
      {
        structureId: structOps.id,
        name: "Commuter Allowance",
        kind: "ALLOWANCE",
        calc: "FIXED",
        value: 6000,
        sortOrder: 1,
      },
      {
        structureId: structOps.id,
        name: "Statutory Deductions (PAYE/SHIF/NSSF)",
        kind: "DEDUCTION",
        calc: "PERCENT_OF_BASE",
        value: 14,
        sortOrder: 2,
      },
    ],
  });

  const contractSeeds = [
    {
      user: managerUser,
      code: "EMP-2026-001",
      title: "Branch Manager — Westlands",
      base: 140000,
      struct: structMgmt.id,
    },
    {
      user: financeUser,
      code: "EMP-2026-002",
      title: "Finance Manager",
      base: 165000,
      struct: structMgmt.id,
    },
    {
      user: hrUser,
      code: "EMP-2026-003",
      title: "HR Manager",
      base: 135000,
      struct: structMgmt.id,
    },
    {
      user: procurementUser,
      code: "EMP-2026-004",
      title: "Purchasing Officer",
      base: 85000,
      struct: structOps.id,
    },
    {
      user: salesUser,
      code: "EMP-2026-005",
      title: "Sales Representative",
      base: 65000,
      struct: structOps.id,
    },
    {
      user: cashierUser,
      code: "EMP-2026-006",
      title: "POS Cashier",
      base: 45000,
      struct: structOps.id,
    },
    {
      user: clerkUser,
      code: "EMP-2026-007",
      title: "Store Clerk",
      base: 42000,
      struct: structOps.id,
    },
  ];
  for (const c of contractSeeds) {
    await prisma.employmentContract.create({
      data: {
        contractNumber: c.code,
        userId: c.user.id,
        type: "PERMANENT",
        status: "ACTIVE",
        jobTitle: c.title,
        startDate: new Date(currentYear, 0, 1),
        baseSalary: c.base,
        salaryStructureId: c.struct,
        signedAt: new Date(currentYear, 0, 2),
        createdById: hrUser.id,
      },
    });
  }

  // Last month's paid payroll sample for Finance/HR dashboards
  const prevMonthStart = new Date(
    currentYear,
    Math.max(0, new Date().getMonth() - 1),
    1,
  );
  const prevMonthEnd = new Date(
    currentYear,
    Math.max(0, new Date().getMonth() - 1) + 1,
    0,
  );
  await prisma.payroll.createMany({
    data: [
      {
        payroll_no: `PAY-${currentYear}-11-001`,
        status: "paid",
        userId: managerUser.id,
        base_salary: 140000,
        allowances: 33000,
        deductions: 30800,
        net_salary: 142200,
        period_start: prevMonthStart,
        period_end: prevMonthEnd,
        paid_date: prevMonthEnd,
      },
      {
        payroll_no: `PAY-${currentYear}-11-002`,
        status: "paid",
        userId: cashierUser.id,
        base_salary: 45000,
        allowances: 6000,
        deductions: 6300,
        net_salary: 44700,
        period_start: prevMonthStart,
        period_end: prevMonthEnd,
        paid_date: prevMonthEnd,
      },
    ],
  });

  const job1 = await prisma.jobPosting.create({
    data: {
      title: "Counter Sales Representative — Mombasa",
      description:
        "Electrical accessories & lighting counter sales and POS billing",
      department: "Sales & POS",
      location: "Nyali, Mombasa",
      type: "FULL_TIME",
      status: "PUBLISHED",
    },
  });
  const app1 = await prisma.applicant.create({
    data: {
      name: "Brian Omondi",
      email: "brian.omondi@example.co.ke",
      phone: "+254 714 223 344",
      status: "INTERVIEWING",
      jobPostingId: job1.id,
      notes: "4 years electrical wholesale experience",
    },
  });
  await prisma.interview.create({
    data: {
      applicantId: app1.id,
      interviewerId: hrUser.id,
      scheduledAt: daysFromNow(3),
      status: "SCHEDULED",
    },
  });

  await prisma.goal.create({
    data: {
      userId: salesUser.id,
      title: "Grow Westlands B2B Contractor Accounts by 20%",
      description: "Onboard 10 active wholesale electrical contractors in Q4",
      targetDate: daysFromNow(14),
      progress: 75,
      status: "IN_PROGRESS",
    },
  });
  await prisma.performanceEvaluation.create({
    data: {
      userId: cashierUser.id,
      evaluatorId: managerUser.id,
      period: `Q4 ${currentYear}`,
      ratings: { accuracy: 5, speed: 4, customerService: 5 },
      comments: "Zero till variance across the quarter.",
    },
  });
  await prisma.developmentPlan.create({
    data: {
      userId: clerkUser.id,
      title: "Inventory Cycle Count & FIFO Training",
      description:
        "Complete warehouse barcode scanning and variance resolution certification",
      status: "ACTIVE",
    },
  });

  // =========================================================================
  // 15. Workflows, Expense Reports, Payment Vouchers, Budgets, Alerts, Tax
  // =========================================================================
  console.log(
    "⚙️ Creating workflows, expenses, vouchers, budgets & tax records...",
  );
  for (const def of DEFAULT_DEFINITIONS) {
    const createdDef = await prisma.workflowDefinition.create({
      data: {
        code: def.code,
        name: def.name,
        description: def.description,
        entityType: def.entityType,
      },
    });
    await prisma.workflowStage.createMany({
      data: def.stages.map((s) => ({
        definitionId: createdDef.id,
        order: s.order,
        name: s.name,
        approverPermission: s.approverPermission,
        branchScoped: s.branchScoped ?? false,
        minAmount: s.minAmount ?? null,
        maxAmount: s.maxAmount ?? null,
        escalateAfterHours: s.escalateAfterHours ?? null,
        escalateToPermission: s.escalateToPermission ?? null,
      })),
    });
  }

  // Expense reports
  await prisma.expenseReport.create({
    data: {
      expenseNumber: "EXP-2026-0001",
      status: "POSTED",
      employeeId: salesUser.id,
      branchId: westlandsBranch.id,
      departmentId: deptByCode.get("sales01")!.id,
      totalAmount: 8500,
      notes: "Client site visits — Athi River & Kilimani",
      submittedAt: daysAgo(6),
      approvedById: managerUser.id,
      approvedAt: daysAgo(5),
      postedAt: daysAgo(4),
      items: {
        create: [
          {
            expenseDate: daysAgo(7),
            vendor: "TotalEnergies Westlands",
            category: "Transport & Fuel",
            amount: 5500,
            description: "Field visit fuel",
          },
          {
            expenseDate: daysAgo(6),
            vendor: "Java House Kilimani",
            category: "Meals & Client Entertainment",
            amount: 3000,
            description: "Contractor review meeting",
          },
        ],
      },
    },
  });
  await prisma.expenseReport.create({
    data: {
      expenseNumber: "EXP-2026-0002",
      status: "SUBMITTED",
      employeeId: driverUser.id,
      branchId: westlandsBranch.id,
      departmentId: deptByCode.get("ops01")!.id,
      totalAmount: 6200,
      notes: "Truck KCA 123A diesel & expressway toll",
      submittedAt: daysAgo(1),
      items: {
        create: {
          expenseDate: daysAgo(1),
          vendor: "Rubis Mombasa Road",
          category: "Transport & Fuel",
          amount: 6200,
          description: "Diesel refill + Nairobi Expressway toll",
        },
      },
    },
  });

  // Payment vouchers + matching GL entry
  const voucher1 = await prisma.paymentVoucher.create({
    data: {
      voucherNumber: "PV-2026-0001",
      status: "PAID",
      payeeName: "Westlands Plaza Properties Ltd",
      category: "Rent & Premises",
      description: "December 2026 Westlands showroom rent",
      amount: 120000,
      paymentMethod: PaymentMethod.bank_transfer,
      referenceNo: "KCB-RENT-12",
      paymentDate: daysAgo(10),
      expenseAccountId: coaByCode.get("6001")!.id,
      branchId: westlandsBranch.id,
      requestedById: financeUser.id,
      submittedAt: daysAgo(11),
      approvedById: ceoUser.id,
      approvedAt: daysAgo(10),
      paidById: financeUser.id,
      paidAt: daysAgo(10),
    },
  });
  await postBalancedJournal({
    entryDate: daysAgo(10),
    journalId: journalBank.id,
    branchId: westlandsBranch.id,
    description: "Payment Voucher PV-2026-0001 — Westlands Rent",
    sourceType: "PAYMENT_VOUCHER",
    sourceId: voucher1.id,
    createdBy: financeUser.id,
    lines: [
      { accountCode: "6001", debit: 120000, credit: 0 },
      { accountCode: "1002", debit: 0, credit: 120000 },
    ],
  });

  await prisma.paymentVoucher.create({
    data: {
      voucherNumber: "PV-2026-0002",
      status: "SUBMITTED",
      payeeName: "Safaricom Business Fibre",
      category: "Utilities & Internet",
      description: "Monthly branch fibre & M-Pesa API link",
      amount: 18500,
      paymentMethod: PaymentMethod.mpesa,
      paymentDate: new Date(),
      expenseAccountId: coaByCode.get("6002")!.id,
      branchId: mainBranch.id,
      requestedById: financeUser.id,
      submittedAt: daysAgo(1),
    },
  });

  // Finance dashboard transactions, savings goals, daily spending limit
  await prisma.financeTransaction.createMany({
    data: [
      {
        type: "income",
        reference_no: "FT-2026-0001",
        description: "POS Sales Settlement — Westlands",
        amount: 69600,
        branchId: westlandsBranch.id,
        payment_method: "mpesa",
        category: "sales",
        transactionDate: daysAgo(2),
      },
      {
        type: "income",
        reference_no: "FT-2026-0002",
        description: "Kilimani Hardware AR Deposit",
        amount: 46400,
        branchId: westlandsBranch.id,
        payment_method: "bank_transfer",
        category: "income",
        transactionDate: daysAgo(5),
      },
      {
        type: "expense",
        reference_no: "FT-2026-0003",
        description: "Westlands Showroom Rent",
        amount: 120000,
        branchId: westlandsBranch.id,
        payment_method: "bank_transfer",
        category: "rent",
        transactionDate: daysAgo(10),
      },
      {
        type: "expense",
        reference_no: "FT-2026-0004",
        description: "Sales Field Visit Expenses",
        amount: 8500,
        branchId: westlandsBranch.id,
        payment_method: "cash",
        category: "transport",
        transactionDate: daysAgo(4),
      },
    ],
  });

  await prisma.savingsGoal.createMany({
    data: [
      {
        name: "Emergency Operating Reserve",
        description: "6 months branch operating runway",
        targetAmount: 1500000,
        currentAmount: 850000,
        deadline: daysFromNow(180),
        status: "active",
      },
      {
        name: "Mombasa Cold-Chain & Delivery Van",
        description: "Second coastal delivery vehicle deposit",
        targetAmount: 900000,
        currentAmount: 420000,
        deadline: daysFromNow(120),
        status: "active",
      },
    ],
  });

  const todayMidnight = new Date();
  todayMidnight.setHours(0, 0, 0, 0);
  await prisma.dailySpendingLimit.create({
    data: { date: todayMidnight, spent: 18500, limit: 100000 },
  });

  await prisma.budget.create({
    data: {
      budget_name: "Westlands Premises Rent — Dec",
      fiscal_year: currentYear,
      account_id: coaByCode.get("6001")!.id,
      branch_id: westlandsBranch.id,
      period_type: "monthly",
      period_start: new Date(currentYear, new Date().getMonth(), 1),
      period_end: new Date(currentYear, new Date().getMonth() + 1, 0),
      budgeted_amount: 125000,
      actual_amount: 120000,
      variance: 5000,
      variance_percent: 4,
      status: "active",
      created_by: financeUser.id,
      approved_by: ceoUser.id,
      approved_date: daysAgo(20),
    },
  });

  await prisma.taxRecord.create({
    data: {
      tax_type: "vat",
      tax_period: `${currentYear}-${String(new Date().getMonth() + 1).padStart(2, "0")}`,
      branch_id: westlandsBranch.id,
      taxable_amount: 140000,
      tax_rate: 16,
      tax_amount: 22400,
      status: "pending",
      due_date: daysFromNow(20),
    },
  });

  await prisma.vATTransaction.create({
    data: {
      transaction_no: "VAT-2026-0001",
      vat_type: "OUTPUT",
      source_type: "SALES_DOCUMENT",
      source_id: sale1Doc.id,
      taxable_amount: new Prisma.Decimal(sale1Sub),
      vat_rate: new Prisma.Decimal(16),
      vat_amount: new Prisma.Decimal(sale1Tax),
      branch_id: westlandsBranch.id,
      created_by: cashierUser.id,
    },
  });

  // =========================================================================
  // 16. Messaging Templates & Audit Governance
  // =========================================================================
  console.log("✉️ Creating message templates & audit governance records...");
  await prisma.messageTemplate.createMany({
    data: [
      {
        code: "SALE_RECEIPT_SMS",
        name: "Sale receipt (SMS)",
        channel: "SMS",
        body: "Thank you {{customer}}. Receipt {{number}} dated {{date}}: total KSh {{total}}, paid KSh {{paid}}{{balanceLine}}. {{shop}}",
      },
      {
        code: "SALE_RECEIPT_WHATSAPP",
        name: "Sale receipt (WhatsApp)",
        channel: "WHATSAPP",
        body: "Hello {{customer}}, thank you for shopping with {{shop}}.\nReceipt {{number}} ({{date}})\nTotal: KSh {{total}}\nPaid: KSh {{paid}}{{balanceLine}}",
      },
      {
        code: "SALE_RECEIPT_EMAIL",
        name: "Sale receipt (Email)",
        channel: "EMAIL",
        subject: "Your receipt {{number}} from {{shop}}",
        body: "Hello {{customer}},\n\nThank you for shopping with {{shop}}.\n\nReceipt: {{number}}\nDate: {{date}}\nTotal: KSh {{total}}\nPaid: KSh {{paid}}{{balanceLine}}\n\nRegards,\n{{shop}}",
      },
      {
        code: "PAYMENT_REMINDER_SMS",
        name: "Payment reminder (SMS)",
        channel: "SMS",
        body: "Dear {{customer}}, invoice {{number}} has an outstanding balance of KSh {{balance}}. Kindly pay at your earliest convenience. {{shop}}",
      },
    ],
  });

  await prisma.messageOutbox.create({
    data: {
      channel: "SMS",
      category: "TRANSACTIONAL",
      recipient: "+254722890112",
      body: "Thank you Westgate Interiors Ltd. Receipt INV-ALM-0002: total KSh 34,800, paid KSh 34,800. SwiftPos ERP",
      status: "SENT",
      attempts: 1,
      provider: "CONSOLE",
      templateCode: "SALE_RECEIPT_SMS",
      relatedType: "SALES_DOCUMENT",
      relatedId: sale2Doc.id,
      createdById: cashierUser.id,
      sentAt: daysAgo(2),
    },
  });

  const risk1 = await prisma.riskRegisterEntry.create({
    data: {
      riskNumber: "RSK-2026-0001",
      title: "Stock-out on industrial 63A MCCBs at regional branches",
      description:
        "Westlands and Mombasa branches below reorder point for MG 100L-0063-04",
      category: "OPERATIONAL",
      likelihood: 4,
      impact: 4,
      score: 16,
      rating: "CRITICAL",
      status: "MITIGATING",
      ownerId: warehouseMgrUser.id,
      mitigation:
        "Inter-branch transfer IBT-2026-0001 dispatched and RFQ-2026-0001 open",
      reviewDate: daysFromNow(14),
      createdById: auditorUser.id,
    },
  });
  const finding1 = await prisma.auditFinding.create({
    data: {
      findingNumber: "AUD-2026-0001",
      title: "Unreconciled M-Pesa STK push pending > 24h",
      description:
        "Verify customer callback timeout handling on Westlands till",
      severity: "MEDIUM",
      category: "CONTROL",
      status: "IN_REMEDIATION",
      branchId: westlandsBranch.id,
      riskId: risk1.id,
      raisedById: auditorUser.id,
      ownerId: financeUser.id,
      dueDate: daysFromNow(7),
      managementResponse:
        "Automated callback retry & manual status check enabled.",
    },
  });
  const existingEvents = await prisma.auditFindingEvent.count({
    where: { findingId: finding1.id },
  });
  if (existingEvents === 0) {
    await prisma.auditFindingEvent.create({
      data: {
        findingId: finding1.id,
        action: "RAISED",
        actorId: auditorUser.id,
        comment: "Flagged during Q4 cash & mobile money audit.",
      },
    });
  }

  await prisma.auditLog.create({
    data: {
      entityType: "FiscalYear",
      entityId: fiscalYear.id,
      action: "CREATE",
      userId: adminUser.id,
      changes: { name: fiscalYear.name, status: "open" },
    },
  });

  // =========================================================================
  // Summary
  // =========================================================================
  console.log("\n✅ Comprehensive seed completed!");
  console.log(
    `🔑 Seed password source: ${seedPassword ? "SEED_DEFAULT_PASSWORD (.env)" : "dev fallback (123456)"}`,
  );
  console.log(
    `   Existing user passwords on re-seed: ${resetPasswords ? "RESET (SEED_RESET_PASSWORDS=true)" : "preserved"}\n`,
  );
  console.log("📋 Department ID + Access ID sign-in accounts:");
  for (const u of seedUsers) {
    if (!u.hasSystemAccess) continue;
    console.log(
      `   • ${u.role.padEnd(20)} | Dept: ${u.deptCode.padEnd(10)} | Access ID: ${String(u.accessId).padEnd(6)} | Email: ${u.email}`,
    );
  }
  console.log(
    "   • (no login) driver  | Dept: ops01      | Access ID: -      | Email: driver@swift.com",
  );
}

main()
  .catch((e) => {
    console.error("\n❌ Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
