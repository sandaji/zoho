/**
 * Category helpers shared by the product service, the category routes and the
 * one-time sync script.
 *
 * Category and subcategory names are stored in Title Case, and compared
 * case-insensitively, so "LIGHTING", "lighting" and "Lighting" are one category.
 * Known limit: acronyms become "Led", "Pvc" etc. Rename the category once in
 * Manage Categories if you want it spelled differently.
 */

import { AppError, ErrorCode } from "@core/errors/errors";

/** "ACCESSORIES" -> "Accessories", "extensions & adaptors" -> "Extensions & Adaptors" */
export function toTitleCase(input: string): string {
  return input
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/(^|[\s\-\/(])([a-z])/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

const sameName = (a?: string | null, b?: string | null) =>
  (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

export { sameName };

/**
 * Turns the category / subcategory a caller typed into the canonical names from
 * the category tables.
 *  - create=false: the category (and subcategory) must already exist, otherwise 400.
 *  - create=true:  missing ones are created in Title Case (used by bulk import).
 * `client` is the Prisma client or a transaction.
 */
export async function resolveCategory(
  client: any,
  category: string | null | undefined,
  subcategory: string | null | undefined,
  opts: { create: boolean },
): Promise<{ category: string | null; subcategory: string | null }> {
  const catName = typeof category === "string" ? category.trim() : "";
  const subName = typeof subcategory === "string" ? subcategory.trim() : "";

  if (!catName) {
    if (subName) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        "A subcategory needs a category",
      );
    }
    return { category: null, subcategory: null };
  }

  let cat = await client.category.findFirst({
    where: { name: { equals: catName, mode: "insensitive" } },
    include: { subcategories: true },
  });

  if (!cat) {
    if (!opts.create) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        `Category "${catName}" does not exist. Create it in Manage Categories first.`,
      );
    }
    cat = await client.category.create({
      data: { name: toTitleCase(catName) },
      include: { subcategories: true },
    });
  }

  if (!subName) return { category: cat.name, subcategory: null };

  let sub = (cat.subcategories as Array<{ id: string; name: string }>).find((s) =>
    sameName(s.name, subName),
  );
  if (!sub) {
    if (!opts.create) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        400,
        `Subcategory "${subName}" does not exist under "${cat.name}". Create it in Manage Categories first.`,
      );
    }
    sub = await client.subcategory.create({
      data: { name: toTitleCase(subName), categoryId: cat.id },
    });
  }

  return { category: cat.name, subcategory: sub!.name };
}
