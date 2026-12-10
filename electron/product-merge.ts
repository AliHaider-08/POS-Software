import type Database from "better-sqlite3";
import type { Row } from "../shared/types";
import { productIdentityKey } from "../shared/product-identity";

export function canonicalProductId(db: Database.Database, id: number): number {
  if (!Number.isSafeInteger(id) || id < 1) return id;
  let current = id;
  for (;;) {
    const alias = db
      .prepare("SELECT canonical_id FROM product_aliases WHERE product_id=?")
      .get(current) as Row | undefined;
    if (!alias) return current;
    current = alias.canonical_id;
  }
}

export function mergeDuplicateProducts(db: Database.Database) {
  const products = db
    .prepare(
      `SELECT p.*,COALESCE(b.name,'') AS brand
    FROM products p LEFT JOIN brands b ON b.id=p.brand_id
    WHERE p.active=1 AND p.variant='' AND p.family_id IS NULL
    AND NOT EXISTS(SELECT 1 FROM barcodes WHERE product_id=p.id)
    AND NOT EXISTS(SELECT 1 FROM product_aliases WHERE product_id=p.id)
    ORDER BY p.id`,
    )
    .all() as Row[];
  const groups = new Map<string, Row[]>();
  for (const product of products) {
    const key = productIdentityKey(product);
    groups.set(key, [...(groups.get(key) || []), product]);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const canonical = group[0];
    const ids = group.map((product) => product.id);
    const placeholders = ids.map(() => "?").join(",");
    // Preserve held bills with independently priced duplicate lines. Their
    // quantities and prices must not be silently collapsed during an upgrade.
    if (
      db
        .prepare(
          `SELECT 1 FROM held_sale_items WHERE product_id IN (${placeholders})
      GROUP BY held_sale_id HAVING COUNT(*)>1 LIMIT 1`,
        )
        .get(...ids)
    ) {
      db.prepare(
        "INSERT INTO audit_logs(action,details) VALUES('product_merge_deferred',?)",
      ).run(
        JSON.stringify({
          product_ids: ids,
          reason: "Duplicate lines in a held bill",
        }),
      );
      continue;
    }
    for (const duplicate of group.slice(1)) {
      db.prepare(
        "UPDATE product_batches SET product_id=? WHERE product_id=?",
      ).run(canonical.id, duplicate.id);
      db.prepare(
        "UPDATE purchase_items SET product_id=? WHERE product_id=?",
      ).run(canonical.id, duplicate.id);
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='mobile_purchase_items'",
          )
          .get()
      )
        db.prepare(
          "UPDATE mobile_purchase_items SET product_id=? WHERE product_id=?",
        ).run(canonical.id, duplicate.id);
      db.prepare("UPDATE sale_items SET product_id=? WHERE product_id=?").run(
        canonical.id,
        duplicate.id,
      );
      db.prepare(
        "UPDATE inventory_movements SET product_id=? WHERE product_id=?",
      ).run(canonical.id, duplicate.id);
      db.prepare(
        "UPDATE held_sale_items SET product_id=? WHERE product_id=?",
      ).run(canonical.id, duplicate.id);
      db.prepare(
        "UPDATE purchase_product_links SET product_id=? WHERE product_id=?",
      ).run(canonical.id, duplicate.id);
      db.prepare(
        "UPDATE product_aliases SET canonical_id=? WHERE canonical_id=?",
      ).run(canonical.id, duplicate.id);
      db.prepare(
        "INSERT INTO product_aliases(product_id,canonical_id) VALUES(?,?)",
      ).run(duplicate.id, canonical.id);
      db.prepare("UPDATE products SET active=0 WHERE id=?").run(duplicate.id);
    }
    if (group.some((product) => product.expiry_tracking))
      db.prepare("UPDATE products SET expiry_tracking=1 WHERE id=?").run(
        canonical.id,
      );
    db.prepare(
      "INSERT INTO audit_logs(action,details) VALUES('duplicate_products_combined',?)",
    ).run(
      JSON.stringify({
        product_id: canonical.id,
        merged_product_ids: ids.slice(1),
      }),
    );
  }
}
