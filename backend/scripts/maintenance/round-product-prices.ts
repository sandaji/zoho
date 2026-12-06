import "dotenv/config";
import { prisma } from "../../src/core/database/db";

/**
 * One-off: round every stored product price to a whole shilling.
 *
 *   products.unit_price (selling price, VAT-inclusive)
 *   products.cost_price
 *   branch_inventory.local_price (branch override, when set)
 *
 * Dry run by default - it only prints what would change. Re-run with --apply
 * to write the changes:
 *
 *   npx tsx scripts/maintenance/round-product-prices.ts
 *   npx tsx scripts/maintenance/round-product-prices.ts --apply
 *
 * Old invoices are untouched: they keep the prices they were sold at.
 */
async function main() {
  const apply = process.argv.includes("--apply");

  const products = await prisma.product.findMany({
    select: { id: true, sku: true, name: true, unit_price: true, cost_price: true },
  });
  const changed = products.filter(
    (p) =>
      p.unit_price !== Math.round(p.unit_price) ||
      p.cost_price !== Math.round(p.cost_price),
  );

  const branchRows = await prisma.branchInventory.findMany({
    where: { local_price: { not: null } },
    select: { id: true, local_price: true },
  });
  const changedBranchRows = branchRows.filter(
    (r) => r.local_price !== null && r.local_price !== Math.round(r.local_price),
  );

  console.log(
    `${changed.length} of ${products.length} products and ${changedBranchRows.length} branch prices have decimals.`,
  );
  for (const p of changed.slice(0, 20)) {
    console.log(
      `  ${p.sku} ${p.name}: price ${p.unit_price} -> ${Math.round(p.unit_price)}, cost ${p.cost_price} -> ${Math.round(p.cost_price)}`,
    );
  }
  if (changed.length > 20) console.log(`  ...and ${changed.length - 20} more`);

  if (!apply) {
    console.log("Dry run only. Re-run with --apply to round them.");
    return;
  }

  await prisma.$transaction(
    async (tx) => {
      for (const p of changed) {
        await tx.product.update({
          where: { id: p.id },
          data: {
            unit_price: Math.round(p.unit_price),
            cost_price: Math.round(p.cost_price),
          },
        });
      }
      for (const r of changedBranchRows) {
        await tx.branchInventory.update({
          where: { id: r.id },
          data: { local_price: Math.round(r.local_price as number) },
        });
      }
    },
    { timeout: 120000 },
  );
  console.log("Done: prices rounded to whole shillings.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
