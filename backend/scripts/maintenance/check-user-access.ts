// Read-only: shows what one user is allowed to do. Changes nothing.
// Usage (from backend/): npx tsx scripts/maintenance/check-user-access.ts cashier@swift.com
import "dotenv/config";
import { prisma } from "../../src/core/database/db";
import { PermissionService } from "../../src/modules/auth/services/permission.service";

async function main() {
  const email = process.argv[2];
  if (!email) throw new Error("Give the user's email address");

  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: {
      id: true,
      role: true,
      branchId: true,
      department: { select: { code: true, modules: true } },
    },
  });
  if (!user) throw new Error(`No user with email ${email}`);

  const assignments = await prisma.roleAssignment.findMany({
    where: { userId: user.id },
    select: {
      role: {
        select: {
          code: true,
          permissions: { select: { scope: true, permission: { select: { code: true } } } },
        },
      },
    },
  });

  console.log("Primary role:", user.role);
  console.log("Branch:", user.branchId ?? "NONE");
  console.log("Department:", user.department?.code ?? "NONE", user.department?.modules ?? []);
  for (const { role } of assignments) {
    console.log(`Granted to role "${role.code}":`);
    for (const p of role.permissions) console.log(`  ${p.permission.code} (${p.scope})`);
  }
  const effective = await PermissionService.getUserPermissions(user.id);
  console.log("Has sales.order.view_own:", effective.includes("sales.order.view_own"));
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
