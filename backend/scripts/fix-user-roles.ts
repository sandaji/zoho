/**
 * Fixes the user/role mismatches found on 29 Nov 2026:
 *   1. Branice Angei  -> role column "accountant" becomes "procurement_officer"
 *                        (her assigned role is already Procurement Officer)
 *   2. maxwell Omenya -> assigned role Warehouse Staff is replaced by Cashier
 *                        (his role column is already "cashier")
 *   3. --grant-access  -> sets hasSystemAccess = true for every user whose role
 *                        column is not "driver" (drivers stay as names only)
 *
 * It only PREVIEWS unless you pass --apply.
 *
 * Run from backend/:
 *   npx tsx scripts/fix-user-roles.ts                          # preview
 *   npx tsx scripts/fix-user-roles.ts --apply                  # fix 1 and 2
 *   npx tsx scripts/fix-user-roles.ts --apply --grant-access   # fix 1, 2 and 3
 *
 * People whose roles change must sign out and back in to pick up the change.
 */
import "dotenv/config";
import { prisma } from "../src/core/database/db";

const APPLY = process.argv.includes("--apply");
const GRANT_ACCESS = process.argv.includes("--grant-access");

async function findOneUser(name: string) {
  const matches = await prisma.user.findMany({
    where: { name: { equals: name, mode: "insensitive" } },
    select: {
      id: true,
      name: true,
      role: true,
      roles: { select: { roleId: true, role: { select: { code: true, name: true } } } },
    },
  });
  if (matches.length !== 1) {
    throw new Error(`Expected exactly one user named "${name}" but found ${matches.length}.`);
  }
  return matches[0]!;
}

async function findRole(code: string) {
  const role = await prisma.role.findUnique({
    where: { code },
    select: { id: true, code: true, name: true },
  });
  if (!role) throw new Error(`Role with code "${code}" does not exist.`);
  return role;
}

async function main() {
  console.log(APPLY ? "\nAPPLYING changes\n" : "\nPREVIEW only (add --apply to make the changes)\n");

  const actions: Array<{ description: string; run: () => Promise<unknown> }> = [];

  // 1. Branice Angei: role column
  const branice = await findOneUser("Branice Angei");
  if (branice.role !== "procurement_officer") {
    actions.push({
      description: `Branice Angei: role column "${branice.role}" -> "procurement_officer"`,
      run: () =>
        prisma.user.update({ where: { id: branice.id }, data: { role: "procurement_officer" } }),
    });
  } else {
    console.log("Branice Angei: role column already correct.");
  }

  // 2. maxwell Omenya: assigned role
  const maxwell = await findOneUser("maxwell Omenya");
  const cashierRole = await findRole("cashier");
  const warehouseStaffRole = await findRole("warehouse_staff");
  const hasWarehouseStaff = maxwell.roles.some((entry) => entry.roleId === warehouseStaffRole.id);
  const hasCashier = maxwell.roles.some((entry) => entry.roleId === cashierRole.id);

  if (hasWarehouseStaff) {
    actions.push({
      description: `maxwell Omenya: remove assigned role "${warehouseStaffRole.name}"`,
      run: () =>
        prisma.roleAssignment.deleteMany({
          where: { userId: maxwell.id, roleId: warehouseStaffRole.id },
        }),
    });
  }
  if (!hasCashier) {
    actions.push({
      description: `maxwell Omenya: add assigned role "${cashierRole.name}"`,
      run: () =>
        prisma.roleAssignment.create({
          data: { userId: maxwell.id, roleId: cashierRole.id },
        }),
    });
  }
  if (maxwell.role !== "cashier") {
    actions.push({
      description: `maxwell Omenya: role column "${maxwell.role}" -> "cashier"`,
      run: () => prisma.user.update({ where: { id: maxwell.id }, data: { role: "cashier" } }),
    });
  }
  if (!hasWarehouseStaff && hasCashier && maxwell.role === "cashier") {
    console.log("maxwell Omenya: already correct.");
  }

  // 3. Optional: system access flag for everyone except drivers
  if (GRANT_ACCESS) {
    const toGrant = await prisma.user.findMany({
      where: { role: { not: "driver" }, hasSystemAccess: false },
      select: { name: true, role: true },
      orderBy: { name: "asc" },
    });
    if (toGrant.length > 0) {
      actions.push({
        description:
          `Set hasSystemAccess = true for ${toGrant.length} user(s): ` +
          toGrant.map((user) => `${user.name} (${user.role})`).join(", "),
        run: () =>
          prisma.user.updateMany({
            where: { role: { not: "driver" }, hasSystemAccess: false },
            data: { hasSystemAccess: true },
          }),
      });
    } else {
      console.log("hasSystemAccess: nothing to change.");
    }
  }

  if (actions.length === 0) {
    console.log("\nNothing to do.");
    return;
  }

  console.log("\nPlanned changes:");
  actions.forEach((action, index) => console.log(`  ${index + 1}. ${action.description}`));

  if (!APPLY) {
    console.log("\nNothing was changed. Re-run with --apply to make these changes.");
    return;
  }

  // Not one transaction: if a step fails the script stops and reports it. The
  // steps are small and safe to repeat, so just fix the cause and re-run.
  for (const action of actions) {
    await action.run();
    console.log(`  done: ${action.description}`);
  }
  console.log("\nAll changes applied. Affected users should sign out and back in.");
}

main()
  .catch((error) => {
    console.error("Failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
