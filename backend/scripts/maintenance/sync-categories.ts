/**
 * One-time clean-up: make the category tables and products.category /
 * products.subcategory agree, in Title Case.
 *
 *   npx tsx scripts/maintenance/sync-categories.ts --dry-run   (shows what it would do)
 *   npx tsx scripts/maintenance/sync-categories.ts             (applies it)
 *
 * What it does:
 *  1. Renames existing Category / Subcategory rows to Title Case (skipped and
 *     reported if the new name would collide with another row).
 *  2. Creates a Category / Subcategory row for every value products already use.
 *  3. Rewrites products.category / products.subcategory to the canonical names,
 *     so "LIGHTING" and "Lighting" become one "Lighting".
 *
 * Safe to run more than once. Products with no category are left alone.
 */
import "dotenv/config";
import { prisma } from "../../src/core/database/db";
import { toTitleCase } from "../../src/modules/products/category.util";

const DRY = process.argv.includes("--dry-run");
const key = (s: string) => s.trim().toLowerCase();

async function main() {
  console.log(DRY ? "🔍 DRY RUN - nothing will be written" : "🛠  Syncing categories...");

  const stats = {
    categoriesRenamed: 0,
    categoriesCreated: 0,
    subcategoriesRenamed: 0,
    subcategoriesCreated: 0,
    productsUpdated: 0,
  };
  const problems: string[] = [];

  // ---- 1. Normalise existing rows --------------------------------------
  const existing = await prisma.category.findMany({ include: { subcategories: true } });
  const catByKey = new Map<string, { id: string; name: string; subs: Map<string, { id: string; name: string }> }>();

  for (const c of existing) {
    const canonical = toTitleCase(c.name);
    const k = key(canonical);
    const clash = catByKey.get(k);
    if (clash) {
      problems.push(
        `Categories "${clash.name}" and "${c.name}" are the same name apart from case. Merge them by hand (move products, then delete one).`,
      );
      continue;
    }
    let name = c.name;
    if (c.name !== canonical) {
      console.log(`  rename category "${c.name}" -> "${canonical}"`);
      if (!DRY) await prisma.category.update({ where: { id: c.id }, data: { name: canonical } });
      stats.categoriesRenamed++;
      name = canonical;
    }
    const subs = new Map<string, { id: string; name: string }>();
    for (const s of c.subcategories) {
      const sCanon = toTitleCase(s.name);
      const sk = key(sCanon);
      if (subs.has(sk)) {
        problems.push(`Subcategories "${subs.get(sk)!.name}" and "${s.name}" in "${name}" differ only by case. Merge by hand.`);
        continue;
      }
      let sName = s.name;
      if (s.name !== sCanon) {
        console.log(`  rename subcategory "${s.name}" -> "${sCanon}" (in ${name})`);
        if (!DRY) await prisma.subcategory.update({ where: { id: s.id }, data: { name: sCanon } });
        stats.subcategoriesRenamed++;
        sName = sCanon;
      }
      subs.set(sk, { id: s.id, name: sName });
    }
    catByKey.set(k, { id: c.id, name, subs });
  }

  // ---- 2 + 3. Make sure every value used by a product has a row, then rewrite products ----
  const pairs = await prisma.product.groupBy({
    by: ["category", "subcategory"],
    _count: { _all: true },
  });

  for (const p of pairs) {
    const rawCat = p.category?.trim();
    if (!rawCat) {
      if (p.subcategory?.trim()) {
        problems.push(`${p._count._all} product(s) have subcategory "${p.subcategory}" but no category. Left as is.`);
      }
      continue;
    }

    const catCanon = toTitleCase(rawCat);
    let cat = catByKey.get(key(catCanon));
    if (!cat) {
      console.log(`  create category "${catCanon}"`);
      let id = "(dry-run)";
      if (!DRY) {
        const created = await prisma.category.create({ data: { name: catCanon } });
        id = created.id;
      }
      cat = { id, name: catCanon, subs: new Map() };
      catByKey.set(key(catCanon), cat);
      stats.categoriesCreated++;
    }

    let subCanon: string | null = null;
    const rawSub = p.subcategory?.trim();
    if (rawSub) {
      subCanon = toTitleCase(rawSub);
      if (!cat.subs.has(key(subCanon))) {
        console.log(`  create subcategory "${subCanon}" in "${cat.name}"`);
        let id = "(dry-run)";
        if (!DRY) {
          const created = await prisma.subcategory.create({
            data: { name: subCanon, categoryId: cat.id },
          });
          id = created.id;
        }
        cat.subs.set(key(subCanon), { id, name: subCanon });
        stats.subcategoriesCreated++;
      }
    }

    const alreadyCanonical = p.category === cat.name && (p.subcategory ?? null) === subCanon;
    if (alreadyCanonical) continue;

    console.log(
      `  ${p._count._all} product(s): "${p.category}"/"${p.subcategory ?? ""}" -> "${cat.name}"/"${subCanon ?? ""}"`,
    );
    if (!DRY) {
      await prisma.product.updateMany({
        where: { category: p.category, subcategory: p.subcategory },
        data: { category: cat.name, subcategory: subCanon },
      });
    }
    stats.productsUpdated += p._count._all;
  }

  console.log("\nSummary", stats);
  if (problems.length) {
    console.log("\n⚠️  Needs a human:");
    for (const m of problems) console.log("  - " + m);
  }
  console.log(DRY ? "\nDry run only. Run again without --dry-run to apply." : "\n✅ Done.");
}

main()
  .catch((e) => {
    console.error("❌ Error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
