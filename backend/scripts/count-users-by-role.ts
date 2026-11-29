/**
 * Read-only: how many users the system has, by role.
 * It changes nothing and prints no emails or passwords.
 *
 * Run from backend/:
 *   npx tsx scripts/count-users-by-role.ts
 */
import "dotenv/config";
import { prisma } from "../src/core/database/db";

async function main() {
  const [total, active, withSystemAccess, withoutRoleAssignment] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { isActive: true } }),
    prisma.user.count({ where: { hasSystemAccess: true } }),
    prisma.user.count({ where: { roles: { none: {} } } }),
  ]);

  console.log("\n=== Users ===");
  console.table({
    "Total users": total,
    "Active": active,
    "Inactive": total - active,
    "hasSystemAccess flag set (NOT enforced at login)": withSystemAccess,
    "No role assignment": withoutRoleAssignment,
  });

  // 1. Roles assigned through the Roles screen (the permission system).
  const roles = await prisma.role.findMany({
    select: { name: true, code: true, _count: { select: { users: true } } },
    orderBy: { name: "asc" },
  });
  console.log("\n=== Users per assigned role (RBAC roles) ===");
  console.table(
    roles.map((role) => ({
      role: role.name,
      code: role.code,
      users: role._count.users,
    }))
  );

  // 2. The older single "role" column on each user, for active users and all users.
  const [allByColumn, activeByColumn] = await Promise.all([
    prisma.user.groupBy({ by: ["role"], _count: { _all: true } }),
    prisma.user.groupBy({ by: ["role"], where: { isActive: true }, _count: { _all: true } }),
  ]);
  const activeCounts = new Map(activeByColumn.map((row) => [row.role, row._count._all]));
  console.log('\n=== Users per "role" column on the user record ===');
  console.table(
    allByColumn
      .map((row) => ({
        role: row.role,
        users: row._count._all,
        active: activeCounts.get(row.role) ?? 0,
      }))
      .sort((a, b) => b.users - a.users)
  );

  // 3. Every user, so you can see exactly who holds which role (no emails or passwords).
  const users = await prisma.user.findMany({
    select: {
      name: true,
      role: true,
      isActive: true,
      hasSystemAccess: true,
      branch: { select: { name: true } },
      roles: { select: { role: { select: { name: true } } } },
    },
    orderBy: { name: "asc" },
  });
  console.log("\n=== Who is who ===");
  console.table(
    users.map((user) => ({
      name: user.name,
      "role column": user.role,
      "assigned roles": user.roles.map((entry) => entry.role.name).join(", ") || "(none)",
      "hasSystemAccess flag": user.hasSystemAccess ? "yes" : "no",
      active: user.isActive ? "yes" : "no",
      branch: user.branch?.name ?? "(none)",
    }))
  );
}

main()
  .catch((error) => {
    console.error("Failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
