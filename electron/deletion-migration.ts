import type { DB } from "./database";

/** Keep historical bill snapshots while allowing the live master record to be removed. */
export function migratePermanentDeletion(db: DB) {
  const triggers = db
    .prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger'")
    .all() as { name: string; sql: string }[];
  const tables: Record<string, string | null> = {
    products: null,
    customers: null,
    suppliers: null,
    purchases: "supplier_id",
    product_batches: "product_id",
    purchase_items: "product_id",
    sale_items: "product_id",
    inventory_movements: "product_id",
    mobile_purchase_items: "product_id",
    customer_credit_entries: "customer_id",
    khata_collections: "customer_id",
  };
  db.pragma("foreign_keys = OFF");
  try {
    db.transaction(() => {
      for (const [table, column, definition] of [
        ["sales", "customer_name", "TEXT NOT NULL DEFAULT ''"],
        ["purchases", "supplier_name", "TEXT NOT NULL DEFAULT ''"],
        ["payments", "party_name", "TEXT NOT NULL DEFAULT ''"],
        ["inventory_movements", "product_name", "TEXT NOT NULL DEFAULT ''"],
        ["sale_items", "product_reference", "INTEGER"],
        ["sale_items", "category_reference", "INTEGER"],
        ["sale_items", "category_name", "TEXT NOT NULL DEFAULT ''"],
      ]) {
        const columns = db.pragma(`table_info(${table})`) as { name: string }[];
        if (!columns.some((item) => item.name === column))
          db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
      }
      db.exec(`UPDATE sales SET customer_name=COALESCE((SELECT name FROM customers WHERE id=customer_id),'') WHERE customer_name='';
        UPDATE purchases SET supplier_name=COALESCE((SELECT name FROM suppliers WHERE id=supplier_id),'');
        UPDATE payments SET party_name=COALESCE((SELECT name FROM customers WHERE id=customer_id),(SELECT name FROM suppliers WHERE id=supplier_id),'');
        UPDATE inventory_movements SET product_name=COALESCE((SELECT name FROM products WHERE id=product_id),'');
        UPDATE sale_items SET product_reference=product_id,
          category_reference=(SELECT category_id FROM products WHERE id=product_id),
          category_name=COALESCE((SELECT c.name FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id=product_id),'');`);
      for (const trigger of triggers) db.exec(`DROP TRIGGER "${trigger.name}"`);
      for (const [table, nullable] of Object.entries(tables)) {
        const definition = db
          .prepare(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name=?",
          )
          .get(table) as { sql: string };
        const indexes = db
          .prepare(
            "SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name=? AND sql IS NOT NULL",
          )
          .all(table) as { sql: string }[];
        let sql = definition.sql.replace(
          new RegExp(`CREATE TABLE ["\x60]?${table}["\x60]?`, "i"),
          `CREATE TABLE ${table}_delete_ready`,
        );
        if (nullable)
          sql = sql.replace(
            new RegExp(`\\b${nullable} INTEGER NOT NULL`, "i"),
            `${nullable} INTEGER`,
          );
        if (
          ["products", "customers", "suppliers", "purchases"].includes(table) &&
          !/PRIMARY KEY AUTOINCREMENT/i.test(sql)
        )
          sql = sql.replace(
            /\bid INTEGER PRIMARY KEY\b/i,
            "id INTEGER PRIMARY KEY AUTOINCREMENT",
          );
        db.exec(
          `${sql}; INSERT INTO ${table}_delete_ready SELECT * FROM ${table}; DROP TABLE ${table}; ALTER TABLE ${table}_delete_ready RENAME TO ${table};`,
        );
        for (const index of indexes) db.exec(index.sql);
      }
      for (const trigger of triggers)
        db.exec(
          trigger.sql
            .replaceAll(
              "b.product_id=NEW.product_id",
              "b.product_id IS NEW.product_id",
            )
            .replaceAll(
              "i.product_id=b.product_id",
              "i.product_id IS b.product_id",
            ),
        );
      if ((db.pragma("foreign_key_check") as unknown[]).length)
        throw new Error(
          "Permanent deletion upgrade found broken record references.",
        );
      db.prepare("INSERT INTO schema_migrations(version) VALUES(22)").run();
    })();
  } finally {
    db.pragma("foreign_keys = ON");
  }
}
