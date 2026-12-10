import { z } from "zod";
import * as V from "../shared/validation";
import type { DB } from "./database";
import type { Row } from "../shared/types";

export function migrateSecurity(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS auth_throttles(
    key TEXT PRIMARY KEY, failed_count INTEGER NOT NULL CHECK(failed_count>=0),
    window_started_at INTEGER NOT NULL, locked_until INTEGER NOT NULL CHECK(locked_until>=0)
  );
  CREATE INDEX IF NOT EXISTS idx_auth_throttles_expiry ON auth_throttles(window_started_at);`);
  const legacyHeld = (db.pragma("table_info(held_sales)") as Row[]).some(
    (c) => c.name === "data",
  );
  if (legacyHeld) {
    const rows = db
      .prepare("SELECT * FROM held_sales ORDER BY id")
      .all() as Row[];
    const schema = z.object({
      items: V.sale.shape.items,
      discount: V.money.default(0),
      customer_id: V.id.nullable().default(null),
      pay_later: z.boolean().default(false),
    });
    const parsed = rows.map((row) => {
      try {
        return {
          id: row.id,
          label: row.label,
          user_id: row.user_id,
          created_at: row.created_at,
          bill: schema.parse(JSON.parse(row.data)),
        };
      } catch {
        throw new Error(
          `Held bill ${row.id} cannot be migrated. The original database and upgrade snapshot are retained.`,
        );
      }
    });
    db.exec(`ALTER TABLE held_sales RENAME TO held_sales_legacy;
      CREATE TABLE held_sales(
        id INTEGER PRIMARY KEY,label TEXT NOT NULL,user_id INTEGER NOT NULL REFERENCES users(id),
        customer_id INTEGER REFERENCES customers(id), discount INTEGER NOT NULL DEFAULT 0 CHECK(discount>=0),
        pay_later INTEGER NOT NULL DEFAULT 0 CHECK(pay_later IN (0,1)),
        created_at TEXT NOT NULL DEFAULT(datetime('now','localtime'))
      );
      CREATE TABLE held_sale_items(
        id INTEGER PRIMARY KEY,held_sale_id INTEGER NOT NULL REFERENCES held_sales(id) ON DELETE CASCADE,
        product_id INTEGER NOT NULL REFERENCES products(id),quantity INTEGER NOT NULL CHECK(quantity>0),
        unit_price INTEGER NOT NULL CHECK(unit_price>=0),discount INTEGER NOT NULL DEFAULT 0 CHECK(discount>=0),
        UNIQUE(held_sale_id,product_id)
      );`);
    const header = db.prepare(
      "INSERT INTO held_sales(id,label,user_id,customer_id,discount,pay_later,created_at) VALUES(?,?,?,?,?,?,?)",
    );
    const line = db.prepare(
      "INSERT INTO held_sale_items(held_sale_id,product_id,quantity,unit_price,discount) VALUES(?,?,?,?,?)",
    );
    for (const row of parsed) {
      header.run(
        row.id,
        row.label,
        row.user_id,
        row.bill.customer_id,
        row.bill.discount,
        Number(row.bill.pay_later),
        row.created_at,
      );
      for (const item of row.bill.items)
        line.run(
          row.id,
          item.product_id,
          item.quantity,
          item.unit_price,
          item.discount,
        );
    }
    db.exec("DROP TABLE held_sales_legacy");
  }
  // A brand is an entity, so casing alone must not create another company name.
  db.exec(`UPDATE products SET brand_id=(
    SELECT MIN(b2.id) FROM brands b1 JOIN brands b2 ON b2.name=b1.name COLLATE NOCASE WHERE b1.id=products.brand_id
  ) WHERE brand_id IS NOT NULL;
  DELETE FROM brands WHERE id NOT IN (SELECT MIN(id) FROM brands GROUP BY name COLLATE NOCASE);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_brands_name_nocase ON brands(name COLLATE NOCASE);
  CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
  CREATE INDEX IF NOT EXISTS idx_allocations_item ON sale_allocations(sale_item_id);
  CREATE INDEX IF NOT EXISTS idx_allocations_batch ON sale_allocations(batch_id);
  CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);
  CREATE INDEX IF NOT EXISTS idx_purchase_items_batch ON purchase_items(batch_id);
  CREATE INDEX IF NOT EXISTS idx_batches_purchase ON product_batches(purchase_id);
  CREATE INDEX IF NOT EXISTS idx_batches_supplier ON product_batches(supplier_id);
  CREATE INDEX IF NOT EXISTS idx_cash_movements_session ON cash_movements(session_id);
  CREATE INDEX IF NOT EXISTS idx_held_sales_user ON held_sales(user_id);`);
  const guards = [
    {
      name: "purchase_item_batch",
      table: "purchase_items",
      invalid:
        "NOT EXISTS(SELECT 1 FROM product_batches b WHERE b.id=NEW.batch_id AND b.product_id IS NEW.product_id AND b.purchase_id=NEW.purchase_id)",
      message: "Purchase line does not match its stock batch.",
    },
    {
      name: "allocation_product",
      table: "sale_allocations",
      invalid:
        "NEW.quantity<=0 OR NEW.cost<0 OR NOT EXISTS(SELECT 1 FROM product_batches b JOIN sale_items i ON i.product_id IS b.product_id WHERE b.id=NEW.batch_id AND i.id=NEW.sale_item_id)",
      message: "Sale allocation does not match its product batch.",
    },
    {
      name: "movement_product",
      table: "inventory_movements",
      invalid:
        "NOT EXISTS(SELECT 1 FROM product_batches b WHERE b.id=NEW.batch_id AND b.product_id IS NEW.product_id)",
      message: "Stock movement does not match its product batch.",
    },
    {
      name: "return_sale",
      table: "sale_return_items",
      invalid:
        "NOT EXISTS(SELECT 1 FROM sale_items i JOIN sale_returns r ON r.sale_id=i.sale_id WHERE i.id=NEW.sale_item_id AND r.id=NEW.return_id)",
      message: "Return line does not belong to this sale.",
    },
    {
      name: "sale_totals",
      table: "sales",
      invalid:
        "NEW.subtotal<0 OR NEW.discount<0 OR NEW.discount>NEW.subtotal OR NEW.total<>NEW.subtotal-NEW.discount OR NEW.paid<0 OR NEW.paid>NEW.total OR NEW.cost<0",
      message: "Invalid sale totals.",
    },
    {
      name: "purchase_totals",
      table: "purchases",
      invalid: "NEW.total<0 OR NEW.paid<0 OR NEW.paid>NEW.total",
      message: "Invalid purchase totals.",
    },
  ];
  for (const guard of guards) {
    if (
      db
        .prepare(
          `SELECT 1 FROM ${guard.table} AS NEW WHERE ${guard.invalid} LIMIT 1`,
        )
        .get()
    )
      throw new Error(
        `Existing ${guard.table} records failed an integrity check. The original database and upgrade snapshot are retained.`,
      );
    for (const operation of ["INSERT", "UPDATE"]) {
      db.exec(`CREATE TRIGGER IF NOT EXISTS guard_${guard.name}_${operation.toLowerCase()}
        BEFORE ${operation} ON ${guard.table} WHEN ${guard.invalid}
        BEGIN SELECT RAISE(ABORT,'${guard.message}'); END;`);
    }
  }
}
