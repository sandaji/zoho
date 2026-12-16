/**
 * Gives an existing user a Department ID + Access ID sign-in.
 * Their password and roles are not changed.
 *
 * Run from backend/:
 *   npx tsx scripts/setup-access-login.ts --email jane@company.com \
 *     --department "Accounts" --prefix AC --code accounts16 \
 *     --modules petty_cash,aging,journal --access-id log16
 *
 * --prefix is only needed when the department does not exist yet.
 * --modules can be left out to keep the department's current list.
 */
import "dotenv/config";
import { prisma } from "../src/core/database/db";
import { DEPARTMENT_MODULES } from "../src/config/department-modules";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1]?.trim();
}

function required(name: string): string {
  const value = arg(name);
  if (!value) throw new Error(`Missing --${name}`);
  return value;
}

async function main() {
  const email = required("email");
  const departmentName = required("department");
  const code = required("code").toLowerCase();
  const accessId = required("access-id").toLowerCase();
  const modules = arg("modules")?.split(",").map((m) => m.trim()).filter(Boolean);

  const unknown = modules?.filter((m) => !DEPARTMENT_MODULES[m]) ?? [];
  if (unknown.length) {
    throw new Error(
      `Unknown module(s): ${unknown.join(", ")}. Choose from: ${Object.keys(DEPARTMENT_MODULES).join(", ")}`,
    );
  }

  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    include: { roles: { include: { role: { select: { code: true } } } } },
  });
  if (!user) throw new Error(`No user with email ${email}`);

  const existing = await prisma.department.findFirst({
    where: { name: { equals: departmentName, mode: "insensitive" } },
  });
  const department = existing
    ? await prisma.department.update({
        where: { id: existing.id },
        data: { code, ...(modules ? { modules } : {}) },
      })
    : await prisma.department.create({
        data: {
          name: departmentName,
          prefix: required("prefix").toUpperCase(),
          code,
          modules: modules ?? [],
        },
      });

  await prisma.user.update({
    where: { id: user.id },
    data: { departmentId: department.id, accessId },
  });

  console.log(`\n${user.name} can now sign in with:`);
  console.log(`  Department ID: ${code}\n  Access ID:     ${accessId}\n  Password:      unchanged`);
  console.log(`  Modules:       ${department.modules.join(", ") || "(not restricted)"}`);
  console.log(
    `  Roles:         ${user.roles.map((r) => r.role.code).join(", ") || "NONE - assign one, or they will see nothing"}`,
  );
}

main()
  .catch((error) => {
    console.error("Failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
