import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { migrateSecurity } from "./security-migration";
import { categorySubtypeDefaults } from "../shared/subtypes";
import { categoryBrandDefaults } from "../shared/brands";
import { mergeDuplicateProducts } from "./product-merge";
import { migratePermanentDeletion } from "./deletion-migration";
export const DATABASE_VERSION = 22;
export const PRODUCT_FAMILY_TRIGGERS = [
  "guard_product_family_insert",
  "guard_product_family_update",
  "guard_product_family_category_update",
];
export type DB = Database.Database;
export const schema = `
CREATE TABLE roles(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
INSERT INTO roles VALUES(1,'admin'),(2,'cashier');
CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, password_hash TEXT NOT NULL, role_id INTEGER NOT NULL REFERENCES roles(id), active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')));
CREATE TABLE categories(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE brands(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE units(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE products(id INTEGER PRIMARY KEY, name TEXT NOT NULL, category_id INTEGER NOT NULL REFERENCES categories(id), brand_id INTEGER REFERENCES brands(id), unit_id INTEGER NOT NULL REFERENCES units(id), purchase_price INTEGER NOT NULL CHECK(purchase_price>=0), selling_price INTEGER NOT NULL CHECK(selling_price>=0), min_stock INTEGER NOT NULL DEFAULT 0 CHECK(min_stock>=0), expiry_tracking INTEGER NOT NULL DEFAULT 0, description TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')));
CREATE TABLE barcodes(id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id), code TEXT NOT NULL UNIQUE);
CREATE TABLE suppliers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', opening_balance INTEGER NOT NULL DEFAULT 0 CHECK(opening_balance>=0), balance INTEGER NOT NULL DEFAULT 0 CHECK(balance>=0));
CREATE TABLE customers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', opening_balance INTEGER NOT NULL DEFAULT 0 CHECK(opening_balance>=0), balance INTEGER NOT NULL DEFAULT 0 CHECK(balance>=0));
CREATE TABLE purchases(id INTEGER PRIMARY KEY, invoice TEXT NOT NULL UNIQUE, supplier_id INTEGER NOT NULL REFERENCES suppliers(id), date TEXT NOT NULL, total INTEGER NOT NULL, paid INTEGER NOT NULL, reference TEXT NOT NULL DEFAULT '', payment_method TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), request_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')));
CREATE TABLE product_batches(id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id), purchase_id INTEGER REFERENCES purchases(id), batch_number TEXT NOT NULL, purchase_date TEXT NOT NULL, expiry_date TEXT, received INTEGER NOT NULL CHECK(received>0), remaining INTEGER NOT NULL CHECK(remaining>=0), unit_cost INTEGER NOT NULL CHECK(unit_cost>=0), supplier_id INTEGER REFERENCES suppliers(id), status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','quarantine','closed')));
CREATE TABLE purchase_items(id INTEGER PRIMARY KEY, purchase_id INTEGER NOT NULL REFERENCES purchases(id), product_id INTEGER NOT NULL REFERENCES products(id), batch_id INTEGER NOT NULL REFERENCES product_batches(id), quantity INTEGER NOT NULL CHECK(quantity>0), unit_cost INTEGER NOT NULL, total INTEGER NOT NULL);
CREATE TABLE sales(id INTEGER PRIMARY KEY, invoice TEXT NOT NULL UNIQUE, customer_id INTEGER REFERENCES customers(id), user_id INTEGER NOT NULL REFERENCES users(id), subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, total INTEGER NOT NULL, cost INTEGER NOT NULL, paid INTEGER NOT NULL, payment_method TEXT NOT NULL, request_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')));
CREATE TABLE sale_items(id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id), product_id INTEGER NOT NULL REFERENCES products(id), product_name TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0), unit_price INTEGER NOT NULL, discount INTEGER NOT NULL, total INTEGER NOT NULL, cost INTEGER NOT NULL, returned INTEGER NOT NULL DEFAULT 0 CHECK(returned>=0 AND returned<=quantity));
CREATE TABLE sale_allocations(id INTEGER PRIMARY KEY, sale_item_id INTEGER NOT NULL REFERENCES sale_items(id), batch_id INTEGER NOT NULL REFERENCES product_batches(id), quantity INTEGER NOT NULL, cost INTEGER NOT NULL);
CREATE TABLE sale_returns(id INTEGER PRIMARY KEY, invoice TEXT NOT NULL UNIQUE, sale_id INTEGER NOT NULL REFERENCES sales(id), total INTEGER NOT NULL, cost INTEGER NOT NULL, cash_refund INTEGER NOT NULL, credit_refund INTEGER NOT NULL, payment_method TEXT NOT NULL, reason TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')));
CREATE TABLE sale_return_items(id INTEGER PRIMARY KEY, return_id INTEGER NOT NULL REFERENCES sale_returns(id), sale_item_id INTEGER NOT NULL REFERENCES sale_items(id), quantity INTEGER NOT NULL CHECK(quantity>0), refund INTEGER NOT NULL, cost INTEGER NOT NULL, restock INTEGER NOT NULL, batch_id INTEGER REFERENCES product_batches(id));
CREATE TABLE payments(id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('customer','supplier','sale','purchase','refund')), customer_id INTEGER REFERENCES customers(id), supplier_id INTEGER REFERENCES suppliers(id), sale_id INTEGER REFERENCES sales(id), purchase_id INTEGER REFERENCES purchases(id), amount INTEGER NOT NULL CHECK(amount>0), payment_method TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')));
CREATE TABLE inventory_movements(id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id), batch_id INTEGER NOT NULL REFERENCES product_batches(id), quantity INTEGER NOT NULL CHECK(quantity<>0), type TEXT NOT NULL, reference TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')));
CREATE TABLE expenses(id INTEGER PRIMARY KEY, category TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0), date TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', payment_method TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), voided INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')));
CREATE TABLE cash_sessions(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), opening INTEGER NOT NULL CHECK(opening>=0), closing INTEGER, expected INTEGER, difference INTEGER, opened_at TEXT NOT NULL DEFAULT(datetime('now','localtime')), closed_at TEXT);
CREATE UNIQUE INDEX one_open_register ON cash_sessions((1)) WHERE closed_at IS NULL;
CREATE TABLE cash_movements(id INTEGER PRIMARY KEY, session_id INTEGER NOT NULL REFERENCES cash_sessions(id), amount INTEGER NOT NULL, type TEXT NOT NULL, reference TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')));
CREATE TABLE held_sales(id INTEGER PRIMARY KEY, label TEXT NOT NULL, data TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')));
CREATE TABLE audit_logs(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), action TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')));
CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE INDEX idx_products_name ON products(name);
CREATE INDEX idx_batches_fefo ON product_batches(product_id,status,expiry_date);
CREATE INDEX idx_sales_date ON sales(created_at);
CREATE INDEX idx_purchases_date ON purchases(date);
CREATE INDEX idx_movements_batch ON inventory_movements(batch_id,created_at);
CREATE INDEX idx_payments_customer ON payments(customer_id,created_at);
CREATE INDEX idx_payments_supplier ON payments(supplier_id,created_at);
CREATE INDEX idx_returns_sale ON sale_returns(sale_id);
`;
export function openDatabase(filename: string): DB {
  if (filename !== ":memory:")
    mkdirSync(dirname(filename), { recursive: true });
  const db = new Database(filename);
  try {
    db.pragma("journal_mode = WAL");
    db.pragma("synchronous = FULL");
    db.pragma("journal_size_limit = 67108864");
    db.pragma("foreign_keys = ON");
    db.pragma("busy_timeout = 5000");
    db.exec(
      "CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    );
    const current = db
      .prepare("SELECT MAX(version) AS version FROM schema_migrations")
      .get() as { version: number | null };
    if ((current.version || 0) > DATABASE_VERSION) {
      throw new Error(
        `Database belongs to a newer application version (database version ${current.version}; this application supports ${DATABASE_VERSION}).\n\nInstall the latest Saleem Super Store update and open it using the updated shortcut. Your saved records are retained. Do not delete the database or change its version number.`,
      );
    }
    if (
      filename !== ":memory:" &&
      current.version &&
      current.version < DATABASE_VERSION
    ) {
      const folder = join(dirname(filename), "upgrade-backups");
      mkdirSync(folder, { recursive: true });
      db.prepare("VACUUM INTO ?").run(
        join(
          folder,
          `before-v${current.version}-to-v${DATABASE_VERSION}-${randomUUID()}.db`,
        ),
      );
    }
    if (!current.version)
      db.transaction(() => {
        db.exec(schema);
        for (const name of [
          "Grocery Items",
          "Dairy Products",
          "Sweets and Mithai",
          "Snacks",
          "Beverages",
          "Frozen Foods",
          "Bakery Products",
          "Personal Care",
          "Household Items",
          "Cleaning Products",
          "Other Products",
        ])
          db.prepare("INSERT INTO categories(name) VALUES(?)").run(name);
        for (const name of [
          "Piece",
          "Packet",
          "Box",
          "Kilogram",
          "Gram",
          "Litre",
          "Millilitre",
          "Dozen",
          "Carton",
        ])
          db.prepare("INSERT INTO units(name) VALUES(?)").run(name);
        const defaults: Record<string, unknown> = {
          business_name: "Saleem Super Store",
          address: "",
          phone: "",
          currency: "PKR",
          receipt_width: "80",
          receipt_footer: "THANK YOU FOR SHOPPING\nVISIT AGAIN!",
          printer: "",
          payment_methods: ["Cash", "Bank Transfer"],
          expiry_days: 7,
          allow_cashier_discount: false,
          allow_cashier_price: false,
          allow_cashier_credit: false,
          backup_directory: "",
          last_backup: "",
          date_format: "DD/MM/YYYY",
          time_format: "24h",
          default_payment: "Cash",
        };
        for (const [key, value] of Object.entries(defaults))
          db.prepare("INSERT INTO settings VALUES(?,?)").run(
            key,
            JSON.stringify(value),
          );
        db.prepare("INSERT INTO schema_migrations(version) VALUES(1)").run();
      })();
    if ((current.version || 0) < 2)
      db.transaction(() => {
        db.exec(
          "ALTER TABLE sales ADD COLUMN received INTEGER NOT NULL DEFAULT 0; ALTER TABLE sales ADD COLUMN change_due INTEGER NOT NULL DEFAULT 0; UPDATE sales SET received=paid;",
        );
        db.prepare("INSERT INTO settings(key,value) VALUES(?,?)").run(
          "scanner_auto_focus",
          "true",
        );
        db.prepare("INSERT INTO schema_migrations(version) VALUES(2)").run();
      })();
    if ((current.version || 0) < 3)
      db.transaction(() => {
        db.exec(`ALTER TABLE product_batches ADD COLUMN cost_remaining INTEGER NOT NULL DEFAULT 0 CHECK(cost_remaining>=0);
      UPDATE product_batches SET cost_remaining=ROUND(remaining*unit_cost/1000.0);
      ALTER TABLE inventory_movements ADD COLUMN cost_change INTEGER NOT NULL DEFAULT 0;
      UPDATE inventory_movements SET cost_change=ROUND(quantity*(SELECT unit_cost FROM product_batches WHERE id=batch_id)/1000.0);`);
        db.prepare("INSERT INTO schema_migrations(version) VALUES(3)").run();
      })();
    if ((current.version || 0) < 4)
      db.transaction(() => {
        db.exec(`CREATE INDEX idx_sales_customer ON sales(customer_id,created_at);
      CREATE INDEX idx_purchases_supplier ON purchases(supplier_id,date);
      CREATE INDEX idx_returns_date ON sale_returns(created_at);
      CREATE INDEX idx_expenses_date ON expenses(date,voided);`);
        db.prepare("INSERT INTO schema_migrations(version) VALUES(4)").run();
      })();
    if ((current.version || 0) < 5)
      db.transaction(() => {
        db.exec(`CREATE TABLE loans(
        id INTEGER PRIMARY KEY,
        direction TEXT NOT NULL CHECK(direction IN ('given','received')),
        name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
        amount INTEGER NOT NULL CHECK(amount>0),
        date TEXT NOT NULL, due_date TEXT,
        payment_method TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
        user_id INTEGER NOT NULL REFERENCES users(id),
        request_id TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT(datetime('now','localtime'))
      );
      CREATE TABLE loan_repayments(
        id INTEGER PRIMARY KEY, loan_id INTEGER NOT NULL REFERENCES loans(id),
        amount INTEGER NOT NULL CHECK(amount>0), date TEXT NOT NULL,
        payment_method TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
        user_id INTEGER NOT NULL REFERENCES users(id),
        request_id TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT(datetime('now','localtime'))
      );
      CREATE INDEX idx_loan_repayments_loan ON loan_repayments(loan_id,date);`);
        db.prepare("INSERT INTO schema_migrations(version) VALUES(5)").run();
      })();
    if ((current.version || 0) < 6)
      db.transaction(() => {
        // Keep product references intact while replacing the old store categories.
        db.prepare("INSERT OR IGNORE INTO categories(name) VALUES(?)").run(
          "Drinks",
        );
        const drinks = db
          .prepare("SELECT id FROM categories WHERE name=?")
          .get("Drinks") as { id: number };
        const beverages = db
          .prepare(
            "SELECT id FROM categories WHERE lower(trim(name)) IN ('beverage','beverages')",
          )
          .all() as { id: number }[];
        for (const category of beverages) {
          db.prepare(
            "UPDATE products SET category_id=? WHERE category_id=?",
          ).run(drinks.id, category.id);
          db.prepare("DELETE FROM categories WHERE id=?").run(category.id);
        }
        db.prepare("UPDATE categories SET active=1 WHERE id=?").run(drinks.id);
        const groceries = db
          .prepare(
            "SELECT id FROM categories WHERE lower(trim(name)) IN ('grocery','groceries','grocery items')",
          )
          .all() as { id: number }[];
        if (groceries.length) {
          db.prepare("INSERT OR IGNORE INTO categories(name) VALUES(?)").run(
            "Other Products",
          );
          const other = db
            .prepare("SELECT id FROM categories WHERE name=?")
            .get("Other Products") as { id: number };
          for (const category of groceries) {
            db.prepare(
              "UPDATE products SET category_id=? WHERE category_id=?",
            ).run(other.id, category.id);
            db.prepare("DELETE FROM categories WHERE id=?").run(category.id);
          }
        }
        db.prepare("INSERT INTO schema_migrations(version) VALUES(6)").run();
      })();
    if ((current.version || 0) < 7)
      db.transaction(() => {
        db.exec(`ALTER TABLE customers ADD COLUMN monthly_income INTEGER NOT NULL DEFAULT 0 CHECK(monthly_income>=0);
      ALTER TABLE customers ADD COLUMN opening_balance_date TEXT NOT NULL DEFAULT '';
      UPDATE customers SET opening_balance_date=COALESCE(
        (SELECT MIN(day) FROM (SELECT date(created_at) AS day FROM sales WHERE customer_id=customers.id
          UNION ALL SELECT date(created_at) AS day FROM payments WHERE customer_id=customers.id)),date('now','localtime'));
      ALTER TABLE payments ADD COLUMN date TEXT NOT NULL DEFAULT '';
      UPDATE payments SET date=substr(created_at,1,10);
      ALTER TABLE payments ADD COLUMN request_id TEXT;
      CREATE UNIQUE INDEX idx_payment_request ON payments(request_id);
      ALTER TABLE loans ADD COLUMN customer_id INTEGER REFERENCES customers(id);
      CREATE INDEX idx_loan_customer ON loans(customer_id,date);
      CREATE TABLE customer_credit_entries(
        id INTEGER PRIMARY KEY,customer_id INTEGER NOT NULL REFERENCES customers(id),
        amount INTEGER NOT NULL CHECK(amount>0),date TEXT NOT NULL,description TEXT NOT NULL,
        request_id TEXT NOT NULL UNIQUE,user_id INTEGER NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT(datetime('now','localtime'))
      );
      CREATE TABLE khata_collections(
        id INTEGER PRIMARY KEY,customer_id INTEGER NOT NULL REFERENCES customers(id),
        amount INTEGER NOT NULL CHECK(amount>0),date TEXT NOT NULL,payment_method TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',request_id TEXT NOT NULL UNIQUE,user_id INTEGER NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT(datetime('now','localtime'))
      );
      ALTER TABLE payments ADD COLUMN khata_collection_id INTEGER REFERENCES khata_collections(id);
      ALTER TABLE loan_repayments ADD COLUMN khata_collection_id INTEGER REFERENCES khata_collections(id);
      CREATE INDEX idx_customer_credit_date ON customer_credit_entries(customer_id,date);
      CREATE INDEX idx_khata_collection_date ON khata_collections(customer_id,date);`);
        db.prepare("INSERT INTO schema_migrations(version) VALUES(7)").run();
      })();
    db.pragma("trusted_schema = OFF");
    if ((current.version || 0) < 8)
      db.transaction(() => {
        migrateSecurity(db);
        if ((db.pragma("foreign_key_check") as unknown[]).length)
          throw new Error(
            "Database contains invalid references. The upgrade snapshot is retained.",
          );
        db.prepare("INSERT INTO schema_migrations(version) VALUES(8)").run();
      })();
    if ((current.version || 0) < 9)
      db.transaction(() => {
        db.exec(`CREATE TABLE IF NOT EXISTS product_families(
          id INTEGER PRIMARY KEY,name TEXT NOT NULL,
          category_id INTEGER NOT NULL REFERENCES categories(id)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_product_families_category_name
          ON product_families(category_id,name COLLATE NOCASE);`);
        // Some recovery/test fixtures retain newer columns while replaying older
        // migration markers. Preserve those fields and their product identities.
        const columns = db.pragma("table_info(products)") as { name: string }[];
        if (!columns.some((column) => column.name === "family_id"))
          db.exec(
            "ALTER TABLE products ADD COLUMN family_id INTEGER REFERENCES product_families(id)",
          );
        if (!columns.some((column) => column.name === "variant"))
          db.exec(
            "ALTER TABLE products ADD COLUMN variant TEXT NOT NULL DEFAULT ''",
          );
        db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_products_family_variant
          ON products(family_id,variant COLLATE NOCASE) WHERE family_id IS NOT NULL;`);
        const invalid =
          "(NEW.family_id IS NULL AND NEW.variant<>'') OR (NEW.family_id IS NOT NULL AND (length(trim(NEW.variant))=0 OR length(NEW.variant)>80 OR NOT EXISTS(SELECT 1 FROM product_families f WHERE f.id=NEW.family_id AND f.category_id=NEW.category_id)))";
        if (
          db
            .prepare(`SELECT 1 FROM products AS NEW WHERE ${invalid} LIMIT 1`)
            .get()
        )
          throw new Error(
            "Existing product families do not match their categories or subtypes. The upgrade snapshot is retained.",
          );
        for (const operation of ["INSERT", "UPDATE"])
          db.exec(`CREATE TRIGGER IF NOT EXISTS guard_product_family_${operation.toLowerCase()}
            BEFORE ${operation} ON products WHEN ${invalid}
            BEGIN SELECT RAISE(ABORT,'Product family must match its category and subtype.'); END;`);
        db.exec(`CREATE TRIGGER IF NOT EXISTS guard_product_family_category_update
          BEFORE UPDATE OF category_id ON product_families
          WHEN NEW.category_id<>OLD.category_id AND EXISTS(SELECT 1 FROM products p WHERE p.family_id=OLD.id AND p.category_id<>NEW.category_id)
          BEGIN SELECT RAISE(ABORT,'A product family with subtypes cannot change its category.'); END;`);
        if ((db.pragma("foreign_key_check") as unknown[]).length)
          throw new Error(
            "Product family upgrade contains invalid references. The upgrade snapshot is retained.",
          );
        db.prepare("INSERT INTO schema_migrations(version) VALUES(9)").run();
      })();
    if ((current.version || 0) < 10)
      db.transaction(() => {
        const columns = db.pragma("table_info(categories)") as {
          name: string;
        }[];
        if (!columns.some((column) => column.name === "subtype_suggestions")) {
          db.exec(
            "ALTER TABLE categories ADD COLUMN subtype_suggestions TEXT NOT NULL DEFAULT '[]'",
          );
          for (const category of db
            .prepare("SELECT id,name FROM categories")
            .all() as { id: number; name: string }[])
            db.prepare(
              "UPDATE categories SET subtype_suggestions=? WHERE id=?",
            ).run(
              JSON.stringify(categorySubtypeDefaults(category.name)),
              category.id,
            );
        }
        db.prepare("INSERT INTO schema_migrations(version) VALUES(10)").run();
      })();
    if ((current.version || 0) < 11)
      db.transaction(() => {
        // Existing stores may already use this category, with custom sizes or
        // an archived status. Only seed it when it is missing.
        db.prepare(
          "INSERT OR IGNORE INTO categories(name,subtype_suggestions) VALUES(?,?)",
        ).run(
          "Chicken",
          JSON.stringify([
            "Whole chicken",
            "Breast",
            "Leg pieces",
            "Boneless",
            "500 g",
            "1 kg",
          ]),
        );
        db.prepare("INSERT INTO schema_migrations(version) VALUES(11)").run();
      })();
    if ((current.version || 0) < 12)
      db.transaction(() => {
        // Preserve an existing category's custom suggestions and archived status.
        db.prepare(
          "INSERT OR IGNORE INTO categories(name,subtype_suggestions) VALUES(?,?)",
        ).run(
          "Stationery",
          JSON.stringify(categorySubtypeDefaults("Stationery")),
        );
        db.prepare("INSERT INTO schema_migrations(version) VALUES(12)").run();
      })();
    if ((current.version || 0) < 13)
      db.transaction(() => {
        const columns = db.pragma("table_info(categories)") as {
          name: string;
        }[];
        if (!columns.some((column) => column.name === "brand_suggestions")) {
          // NULL keeps the learned company list used by existing categories.
          // An explicit array, including [], is the category's managed list.
          db.exec("ALTER TABLE categories ADD COLUMN brand_suggestions TEXT");
          for (const category of db
            .prepare("SELECT id,name FROM categories")
            .all() as { id: number; name: string }[]) {
            const suggestions = categoryBrandDefaults(category.name);
            if (suggestions !== null)
              db.prepare(
                "UPDATE categories SET brand_suggestions=? WHERE id=?",
              ).run(JSON.stringify(suggestions), category.id);
          }
        }
        db.prepare("INSERT INTO schema_migrations(version) VALUES(13)").run();
      })();
    if ((current.version || 0) < 14)
      db.transaction(() => {
        const columns = db.pragma("table_info(purchases)") as {
          name: string;
        }[];
        if (!columns.some((column) => column.name === "inventory_status"))
          db.exec(
            "ALTER TABLE purchases ADD COLUMN inventory_status TEXT NOT NULL DEFAULT 'received' CHECK(inventory_status IN ('pending','received'))",
          );
        if (!columns.some((column) => column.name === "received_at")) {
          db.exec("ALTER TABLE purchases ADD COLUMN received_at TEXT");
          db.exec(
            "UPDATE purchases SET received_at=created_at WHERE inventory_status='received'",
          );
        }
        db.exec(`CREATE TABLE IF NOT EXISTS purchase_documents(
          purchase_id INTEGER PRIMARY KEY REFERENCES purchases(id),
          fingerprint TEXT NOT NULL,
          data TEXT NOT NULL CHECK(json_valid(data))
        );`);
        db.prepare("INSERT INTO schema_migrations(version) VALUES(14)").run();
      })();
    if ((current.version || 0) < 15)
      db.transaction(() => {
        const columns = db.pragma("table_info(purchase_items)") as {
          name: string;
        }[];
        for (const name of ["product_name", "unit_name"])
          if (!columns.some((column) => column.name === name))
            db.exec(
              `ALTER TABLE purchase_items ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`,
            );
        // Older bills have no original text snapshot. Freeze the best available
        // description at upgrade; never invent a pre-upgrade product name.
        db.exec(`UPDATE purchase_items SET
          product_name=COALESCE((SELECT name FROM products WHERE id=product_id),''),
          unit_name=COALESCE((SELECT u.name FROM products p JOIN units u ON u.id=p.unit_id WHERE p.id=product_id),'')
          WHERE product_name='';
          CREATE TABLE IF NOT EXISTS purchase_product_links(
            identity TEXT PRIMARY KEY,
            description TEXT NOT NULL,
            product_id INTEGER REFERENCES products(id)
          );`);
        db.prepare("INSERT INTO schema_migrations(version) VALUES(15)").run();
      })();
    if ((current.version || 0) < 16)
      db.transaction(() => {
        db.exec(`CREATE TABLE IF NOT EXISTS operation_requests(
          operation TEXT NOT NULL, request_id TEXT NOT NULL,
          fingerprint TEXT NOT NULL, PRIMARY KEY(operation,request_id));
          CREATE TABLE IF NOT EXISTS account_recovery_codes(
          user_id INTEGER PRIMARY KEY REFERENCES users(id), code_hash TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, used_at TEXT);
          CREATE TABLE IF NOT EXISTS managed_backups(
          directory TEXT NOT NULL, filename TEXT NOT NULL, created_at TEXT NOT NULL,
          PRIMARY KEY(directory,filename));`);
        db.prepare("INSERT INTO schema_migrations(version) VALUES(16)").run();
      })();
    if ((current.version || 0) < 17)
      db.transaction(() => {
        db.exec(`CREATE TABLE IF NOT EXISTS product_aliases(
          product_id INTEGER PRIMARY KEY REFERENCES products(id),
          canonical_id INTEGER NOT NULL REFERENCES products(id),
          CHECK(canonical_id < product_id));`);
        mergeDuplicateProducts(db);
        db.prepare("INSERT INTO schema_migrations(version) VALUES(17)").run();
      })();
    if ((current.version || 0) < 18)
      db.transaction(() => {
        db.exec(`ALTER TABLE products ADD COLUMN packet_size INTEGER NOT NULL DEFAULT 0 CHECK(packet_size=0 OR packet_size BETWEEN 2 AND 10000);
          ALTER TABLE products ADD COLUMN packet_price INTEGER NOT NULL DEFAULT 0 CHECK(packet_price>=0);
          ALTER TABLE sale_items ADD COLUMN units_per_sale INTEGER NOT NULL DEFAULT 1 CHECK(units_per_sale>=1);
          ALTER TABLE sale_items ADD COLUMN unit_name TEXT NOT NULL DEFAULT '';
          CREATE TABLE held_sale_items_v18(
            id INTEGER PRIMARY KEY,held_sale_id INTEGER NOT NULL REFERENCES held_sales(id) ON DELETE CASCADE,
            product_id INTEGER NOT NULL REFERENCES products(id),quantity INTEGER NOT NULL CHECK(quantity>0),
            unit_price INTEGER NOT NULL CHECK(unit_price>=0),discount INTEGER NOT NULL DEFAULT 0 CHECK(discount>=0),
            sale_unit TEXT NOT NULL DEFAULT 'base' CHECK(sale_unit IN ('base','packet')),
            packet_size INTEGER NOT NULL DEFAULT 0 CHECK(packet_size>=0),
            UNIQUE(held_sale_id,product_id,sale_unit));
          INSERT INTO held_sale_items_v18(id,held_sale_id,product_id,quantity,unit_price,discount)
            SELECT id,held_sale_id,product_id,quantity,unit_price,discount FROM held_sale_items;
          DROP TABLE held_sale_items;
          ALTER TABLE held_sale_items_v18 RENAME TO held_sale_items;
          DROP INDEX idx_products_family_variant;
          CREATE UNIQUE INDEX idx_products_family_variant ON products(family_id,variant COLLATE NOCASE,COALESCE(brand_id,0)) WHERE family_id IS NOT NULL;`);
        db.prepare(
          "INSERT OR IGNORE INTO categories(name,subtype_suggestions) VALUES(?,?)",
        ).run(
          "Baby Care / Diapers",
          JSON.stringify(categorySubtypeDefaults("Baby Care / Diapers")),
        );
        // Preserve links for pending purchase documents when brand becomes part of subtype identity.
        for (const row of db
          .prepare("SELECT identity,description FROM purchase_product_links")
          .all() as { identity: string; description: string }[]) {
          if (row.identity.startsWith("[")) {
            const identity = JSON.parse(row.identity);
            const description = JSON.parse(row.description);
            if (identity.length === 3)
              db.prepare(
                "UPDATE purchase_product_links SET identity=? WHERE identity=?",
              ).run(
                JSON.stringify([...identity, description[4] || ""]),
                row.identity,
              );
          }
        }
        db.prepare("INSERT INTO schema_migrations(version) VALUES(18)").run();
      })();
    if ((current.version || 0) < 19)
      db.transaction(() => {
        db.exec(`CREATE TABLE mobile_wallets(
          id INTEGER PRIMARY KEY, brand_id INTEGER NOT NULL UNIQUE REFERENCES brands(id),
          balance INTEGER NOT NULL DEFAULT 0 CHECK(balance>=0),
          cost_balance INTEGER NOT NULL DEFAULT 0 CHECK(cost_balance>=0 AND (balance>0 OR cost_balance=0)),
          created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')));
          CREATE TABLE mobile_wallet_movements(
          id INTEGER PRIMARY KEY,wallet_id INTEGER NOT NULL REFERENCES mobile_wallets(id),
          amount INTEGER NOT NULL,cost_change INTEGER NOT NULL DEFAULT 0,kind TEXT NOT NULL CHECK(kind IN ('opening','topup','sale','refund')),
          reference TEXT NOT NULL DEFAULT '',sale_item_id INTEGER REFERENCES sale_items(id),return_item_id INTEGER REFERENCES sale_return_items(id),
          note TEXT NOT NULL DEFAULT '',request_id TEXT NOT NULL UNIQUE,fingerprint TEXT NOT NULL,
          user_id INTEGER NOT NULL REFERENCES users(id),created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')));
          ALTER TABLE products ADD COLUMN service_type TEXT NOT NULL DEFAULT '' CHECK(service_type IN ('','easyload','package'));
          ALTER TABLE products ADD COLUMN mobile_wallet_id INTEGER REFERENCES mobile_wallets(id);
          ALTER TABLE products ADD COLUMN service_debit INTEGER NOT NULL DEFAULT 0 CHECK(service_debit>=0);
          ALTER TABLE sale_items ADD COLUMN service_type TEXT NOT NULL DEFAULT '';
          ALTER TABLE sale_items ADD COLUMN mobile_wallet_id INTEGER REFERENCES mobile_wallets(id);
          ALTER TABLE sale_items ADD COLUMN service_phone TEXT NOT NULL DEFAULT '';
          ALTER TABLE sale_items ADD COLUMN service_value INTEGER NOT NULL DEFAULT 0 CHECK(service_value>=0);
          ALTER TABLE sale_items ADD COLUMN service_reference TEXT NOT NULL DEFAULT '';
          CREATE TABLE held_sale_items_v19(
            id INTEGER PRIMARY KEY,held_sale_id INTEGER NOT NULL REFERENCES held_sales(id) ON DELETE CASCADE,
            product_id INTEGER NOT NULL REFERENCES products(id),quantity INTEGER NOT NULL CHECK(quantity>0),
            unit_price INTEGER NOT NULL CHECK(unit_price>=0),discount INTEGER NOT NULL DEFAULT 0 CHECK(discount>=0),
            sale_unit TEXT NOT NULL DEFAULT 'base' CHECK(sale_unit IN ('base','packet')),
            packet_size INTEGER NOT NULL DEFAULT 0 CHECK(packet_size>=0),line_id TEXT NOT NULL DEFAULT '',
            service_type TEXT NOT NULL DEFAULT '',service_wallet_id INTEGER REFERENCES mobile_wallets(id),
            service_phone TEXT NOT NULL DEFAULT '',service_value INTEGER NOT NULL DEFAULT 0 CHECK(service_value>=0),
            service_reference TEXT NOT NULL DEFAULT '',UNIQUE(held_sale_id,product_id,sale_unit,line_id));
          INSERT INTO held_sale_items_v19(id,held_sale_id,product_id,quantity,unit_price,discount,sale_unit,packet_size)
            SELECT id,held_sale_id,product_id,quantity,unit_price,discount,sale_unit,packet_size FROM held_sale_items;
          DROP TABLE held_sale_items;
          ALTER TABLE held_sale_items_v19 RENAME TO held_sale_items;`);
        db.prepare("INSERT OR IGNORE INTO units(name) VALUES('Service')").run();
        db.prepare(
          "INSERT OR IGNORE INTO categories(name,subtype_suggestions) VALUES(?,?)",
        ).run(
          "Mobile Services",
          JSON.stringify([
            "Easyload",
            "Direct package",
            "Daily",
            "Weekly",
            "Monthly",
          ]),
        );
        db.prepare("INSERT INTO schema_migrations(version) VALUES(19)").run();
      })();
    if ((current.version || 0) < 20)
      db.transaction(() => {
        db.exec(`ALTER TABLE products ADD COLUMN service_variable_price INTEGER NOT NULL DEFAULT 0 CHECK(service_variable_price IN (0,1));
          CREATE TABLE mobile_wallet_movements_v20(
            id INTEGER PRIMARY KEY,wallet_id INTEGER NOT NULL REFERENCES mobile_wallets(id),
            amount INTEGER NOT NULL,cost_change INTEGER NOT NULL DEFAULT 0,
            kind TEXT NOT NULL CHECK(kind IN ('opening','topup','sale','refund','adjustment')),
            reference TEXT NOT NULL DEFAULT '',sale_item_id INTEGER REFERENCES sale_items(id),return_item_id INTEGER REFERENCES sale_return_items(id),
            note TEXT NOT NULL DEFAULT '',request_id TEXT NOT NULL UNIQUE,fingerprint TEXT NOT NULL,
            user_id INTEGER NOT NULL REFERENCES users(id),created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')));
          INSERT INTO mobile_wallet_movements_v20 SELECT * FROM mobile_wallet_movements;
          DROP TABLE mobile_wallet_movements;
          ALTER TABLE mobile_wallet_movements_v20 RENAME TO mobile_wallet_movements;`);
        const category = db
          .prepare(
            "SELECT id,subtype_suggestions FROM categories WHERE name='Mobile Services' COLLATE NOCASE",
          )
          .get() as { id: number; subtype_suggestions: string } | undefined;
        if (
          category &&
          category.subtype_suggestions ===
            JSON.stringify([
              "Easyload",
              "Direct package",
              "Daily",
              "Weekly",
              "Monthly",
            ])
        )
          db.prepare(
            "UPDATE categories SET subtype_suggestions=? WHERE id=?",
          ).run(JSON.stringify(["Easy Load", "Direct Payment"]), category.id);
        db.prepare("INSERT INTO schema_migrations(version) VALUES(20)").run();
      })();
    if ((current.version || 0) < 21)
      db.transaction(() => {
        db.exec(`ALTER TABLE purchase_items ADD COLUMN line_index INTEGER NOT NULL DEFAULT 0 CHECK(line_index>=0);
          UPDATE purchase_items SET line_index=(SELECT COUNT(*) FROM purchase_items previous WHERE previous.purchase_id=purchase_items.purchase_id AND previous.id<purchase_items.id);
          CREATE TABLE mobile_purchase_items(
            id INTEGER PRIMARY KEY,purchase_id INTEGER NOT NULL REFERENCES purchases(id),
            product_id INTEGER NOT NULL REFERENCES products(id),wallet_id INTEGER NOT NULL REFERENCES mobile_wallets(id),
            line_index INTEGER NOT NULL CHECK(line_index>=0),quantity INTEGER NOT NULL CHECK(quantity=1000),
            unit_cost INTEGER NOT NULL CHECK(unit_cost>=0),total INTEGER NOT NULL CHECK(total=unit_cost),
            service_value INTEGER NOT NULL CHECK(service_value>0),product_name TEXT NOT NULL,unit_name TEXT NOT NULL DEFAULT 'Service',
            UNIQUE(purchase_id,line_index));
          CREATE INDEX idx_mobile_purchase_items_product ON mobile_purchase_items(product_id);`);
        db.prepare("INSERT INTO schema_migrations(version) VALUES(21)").run();
      })();
    if ((current.version || 0) < 22) migratePermanentDeletion(db);
    if (db.pragma("integrity_check(1)", { simple: true }) !== "ok")
      throw new Error(
        "Database integrity check failed. Preserve this database and restore a verified backup.",
      );
    if ((db.pragma("foreign_key_check") as unknown[]).length)
      throw new Error(
        "Database contains broken record references. Preserve this database and restore a verified backup before using the store.",
      );
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
