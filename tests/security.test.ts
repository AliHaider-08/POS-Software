import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID, scryptSync } from "node:crypto";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { DATABASE_VERSION, openDatabase } from "../electron/database";
import {
  StoreService,
  hashPassword,
  verifyPassword,
} from "../electron/service";
import { validateBackup } from "../electron/files";
import type { Row } from "../shared/types";

let s: StoreService;
let filename: string;
const credentials = { username: "owner", password: "owner-password" };
beforeEach(() => {
  filename = join(mkdtempSync(join(tmpdir(), "saleem-security-")), "store.db");
  s = new StoreService(openDatabase(filename));
  s.dispatch("setup", { ...credentials, name: "Owner" });
});
afterEach(() => {
  vi.restoreAllMocks();
  if (s.db.open) s.db.close();
});
const product = (extra: Row = {}) =>
  s.dispatch("product.save", {
    name: "Milk",
    category_id: 2,
    unit_id: 1,
    purchase_price: 10000,
    selling_price: 20000,
    min_stock: 0,
    expiry_tracking: false,
    ...extra,
  });
const held = (id: number) => ({
  label: "Customer waiting",
  customer_id: null,
  discount: 50,
  pay_later: true,
  items: [{ product_id: id, quantity: 1250, unit_price: 20000, discount: 100 }],
});

function downgradeHeldToV7() {
  const bills = s.dispatch("held.list");
  s.db.transaction(() => {
    for (const trigger of s.all(
      "SELECT name FROM sqlite_master WHERE type='trigger'",
    ))
      s.db.exec(`DROP TRIGGER "${trigger.name}"`);
    s.db.exec(`DROP TABLE held_sale_items; DROP TABLE held_sales;
      CREATE TABLE held_sales(id INTEGER PRIMARY KEY,label TEXT NOT NULL,data TEXT NOT NULL,user_id INTEGER NOT NULL REFERENCES users(id),created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')));
      DROP TABLE auth_throttles; DROP INDEX idx_brands_name_nocase; DELETE FROM schema_migrations WHERE version>=8;`);
    for (const bill of bills)
      s.run(
        "INSERT INTO held_sales(id,label,data,user_id,created_at) VALUES(?,?,?,?,?)",
        bill.id,
        bill.label,
        JSON.stringify(bill.data),
        bill.user_id,
        bill.created_at,
      );
  })();
}

describe("authentication and session boundaries", () => {
  it("uses versioned salted scrypt hashes and upgrades a legacy password without forcing a reset", () => {
    const first = hashPassword("a long secret passphrase");
    const second = hashPassword("a long secret passphrase");
    expect(first).toMatch(/^scrypt\$32768\$8\$3\$/);
    expect(second).not.toBe(first);
    expect(verifyPassword("a long secret passphrase", first)).toBe(true);
    for (const invalid of [
      "",
      "bad:hash",
      "scrypt$999999999$8$3$x$y",
      first.replace("scrypt$", "invalid$"),
    ])
      expect(verifyPassword("anything", invalid)).toBe(false);
    const salt = "1234567890abcdef1234567890abcdef";
    const legacy = `${salt}:${scryptSync("old-secret", salt, 64).toString("hex")}`;
    s.run("UPDATE users SET password_hash=? WHERE username='owner'", legacy);
    s.dispatch("login", { username: "owner", password: "old-secret" });
    const updated = s.one(
      "SELECT password_hash FROM users WHERE username='owner'",
    ).password_hash;
    expect(updated).toMatch(/^scrypt\$/);
    expect(verifyPassword("old-secret", updated)).toBe(true);
    expect(() =>
      s.dispatch("password.change", {
        current: "old-secret",
        password: "password1234",
      }),
    ).toThrow("less predictable");
  });
  it("keeps failed sign-in throttles across reopening the database and clears them after a successful login", () => {
    for (let n = 0; n < 5; n++)
      expect(() =>
        s.dispatch("login", { username: "OWNER", password: "wrong-secret" }),
      ).toThrow("Incorrect username or password");
    s.db.close();
    s = new StoreService(openDatabase(filename));
    expect(() => s.dispatch("login", credentials)).toThrow(
      "temporarily locked",
    );
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 61_000);
    s.dispatch("login", credentials);
    expect(s.all("SELECT * FROM auth_throttles")).toEqual([]);
    expect(JSON.stringify(s.dispatch("audit"))).not.toContain("wrong-secret");
  });
  it("throttles current-password guessing without changing the account or signing out the session", () => {
    for (let n = 0; n < 5; n++)
      expect(() =>
        s.dispatch("password.change", {
          current: "wrong",
          password: "new secure passphrase",
        }),
      ).toThrow("Current password is incorrect");
    expect(() =>
      s.dispatch("password.change", {
        current: credentials.password,
        password: "new secure passphrase",
      }),
    ).toThrow("Too many attempts");
    expect(s.dispatch("status").user.username).toBe("owner");
    expect(() =>
      s.dispatch("finance.password.set", {
        administrator_password: credentials.password,
        privacy_password: "private strong passphrase",
      }),
    ).toThrow("Too many attempts");
    expect(
      verifyPassword(
        credentials.password,
        s.one("SELECT password_hash FROM users").password_hash,
      ),
    ).toBe(true);
  });
  it("locks idle sessions, revokes privacy grants and enforces the absolute session lifetime", () => {
    s.dispatch("finance.password.set", {
      administrator_password: credentials.password,
      privacy_password: "private secure passphrase",
    });
    const access = s.dispatch("finance.unlock", {
      password: "private secure passphrase",
    });
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start + 15 * 60_000);
    expect(() => s.dispatch("catalog")).toThrow("Session expired");
    expect(s.dispatch("status").user).toBeNull();
    expect(() =>
      s.dispatch("finance.summary", {
        token: access.token,
        date: "2026-11-30",
        period: "daily",
      }),
    ).toThrow("sign in");
    clock.mockReturnValue(start);
    s.dispatch("login", credentials);
    for (let minute = 10; minute < 480; minute += 10) {
      clock.mockReturnValue(start + minute * 60_000);
      s.dispatch("session.touch");
    }
    clock.mockReturnValue(start + 480 * 60_000);
    expect(() => s.dispatch("session.touch")).toThrow("Session expired");
  });
  it("revokes another session when its account password is changed", () => {
    const other = new StoreService(s.db);
    other.dispatch("login", credentials);
    s.dispatch("password.change", {
      current: credentials.password,
      password: "replacement passphrase",
    });
    expect(() => other.dispatch("catalog")).toThrow("Session expired");
    expect(s.dispatch("catalog").products).toEqual([]);
  });
  it("locks even when the audit write fails", () => {
    vi.spyOn(s, "run").mockImplementationOnce(() => {
      throw new Error("disk full");
    });
    s.dispatch("session.lock");
    expect(s.dispatch("status").user).toBeNull();
    expect(() => s.dispatch("catalog")).toThrow("sign in");
  });
});

describe("normalization, migrations and integrity", () => {
  it("rejects a newer database with update instructions and preserves its records and version", () => {
    s.run(
      "INSERT INTO schema_migrations(version) VALUES(?)",
      DATABASE_VERSION + 1,
    );
    const owner = s.one("SELECT * FROM users WHERE username='owner'");
    s.db.close();
    expect(() => openDatabase(filename)).toThrow(
      `database version ${DATABASE_VERSION + 1}; this application supports ${DATABASE_VERSION}`,
    );
    expect(() => openDatabase(filename)).toThrow(
      "Install the latest Saleem Super Store update",
    );
    const saved = new Database(filename, { readonly: true });
    try {
      expect(
        saved.prepare("SELECT * FROM users WHERE username='owner'").get(),
      ).toEqual(owner);
      expect(
        saved
          .prepare("SELECT MAX(version) AS version FROM schema_migrations")
          .get(),
      ).toEqual({ version: DATABASE_VERSION + 1 });
    } finally {
      saved.close();
    }
  });
  it("normalizes held bills, retains ownership and rolls back invalid line changes", () => {
    const id = product();
    s.dispatch("held.save", held(id));
    const bill = s.dispatch("held.list")[0];
    expect(bill.data).toEqual({
      customer_id: null,
      discount: 50,
      pay_later: true,
      items: held(id).items,
    });
    expect(
      (s.db.pragma("table_info(held_sales)") as Row[]).some(
        (column) => column.name === "data",
      ),
    ).toBe(false);
    expect(() =>
      s.dispatch("held.save", {
        ...held(id),
        id: bill.id,
        items: [{ ...held(id).items[0], product_id: 999999 }],
      }),
    ).toThrow();
    expect(s.dispatch("held.list")[0].data.items[0].product_id).toBe(id);
    s.dispatch("user.save", {
      username: "cashier",
      name: "Cashier",
      password: "cashier-password",
      role: "cashier",
    });
    s.dispatch("login", { username: "cashier", password: "cashier-password" });
    expect(() => s.dispatch("held.save", { ...held(id), id: bill.id })).toThrow(
      "another cashier",
    );
    s.dispatch("login", credentials);
    s.dispatch("held.delete", bill.id);
    expect(s.all("SELECT * FROM held_sale_items")).toHaveLength(0);
  });
  it("migrates version-7 held bills and duplicate brand names with a verified recovery snapshot", () => {
    const id = product({ brand: "Dairy" });
    s.dispatch("held.save", held(id));
    downgradeHeldToV7();
    const duplicate = Number(
      s.run("INSERT INTO brands(name) VALUES('DAIRY')").lastInsertRowid,
    );
    s.run("UPDATE products SET brand_id=? WHERE id=?", duplicate, id);
    expect(validateBackup(filename)).toBe(true);
    s.db.close();
    s = new StoreService(openDatabase(filename));
    s.dispatch("login", credentials);
    expect(
      s.one("SELECT MAX(version) AS version FROM schema_migrations").version,
    ).toBe(DATABASE_VERSION);
    expect(s.dispatch("held.list")[0].data.items).toEqual(held(id).items);
    expect(s.all("SELECT * FROM brands")).toHaveLength(1);
    expect(s.db.pragma("foreign_key_check")).toEqual([]);
    const backups = readdirSync(join(filename, "..", "upgrade-backups"));
    expect(backups).toHaveLength(1);
    expect(
      validateBackup(join(filename, "..", "upgrade-backups", backups[0])),
    ).toBe(true);
    expect(s.db.pragma("synchronous", { simple: true })).toBe(2);
  });
  it("rolls back an invalid legacy bill migration without discarding the original data", () => {
    const id = product();
    s.dispatch("held.save", held(id));
    downgradeHeldToV7();
    s.run("UPDATE held_sales SET data='broken-json'");
    s.db.close();
    expect(() => openDatabase(filename)).toThrow(
      "original database and upgrade snapshot are retained",
    );
    const original = new Database(filename, { readonly: true });
    try {
      expect(
        (original.prepare("SELECT data FROM held_sales").get() as Row).data,
      ).toBe("broken-json");
      expect(
        (
          original
            .prepare("SELECT MAX(version) AS version FROM schema_migrations")
            .get() as Row
        ).version,
      ).toBe(7);
    } finally {
      original.close();
    }
    expect(readdirSync(join(filename, "..", "upgrade-backups"))).toHaveLength(
      1,
    );
  });
  it("blocks cross-product allocations, movements and inconsistent invoice totals in SQLite", () => {
    const milk = product();
    const soap = product({ name: "Soap" });
    const supplier = s.dispatch("supplier.save", { name: "Company" });
    const purchase = s.dispatch("purchase.complete", {
      supplier_id: supplier,
      date: new Date().toLocaleDateString("en-CA"),
      paid: 0,
      payment_method: "Cash",
      request_id: randomUUID(),
      items: [
        {
          product_id: milk,
          quantity: 3000,
          unit_cost: 10000,
          batch_number: "A",
          expiry_date: null,
        },
        {
          product_id: soap,
          quantity: 3000,
          unit_cost: 10000,
          batch_number: "B",
          expiry_date: null,
        },
      ],
    });
    const batches = s.batches();
    const milkBatch = batches.find((b) => b.product_id === milk)!.id;
    const soapBatch = batches.find((b) => b.product_id === soap)!.id;
    expect(() =>
      s.run(
        "UPDATE purchase_items SET batch_id=? WHERE product_id=?",
        soapBatch,
        milk,
      ),
    ).toThrow("does not match");
    expect(() =>
      s.run("UPDATE purchases SET paid=total+1 WHERE id=?", purchase),
    ).toThrow("Invalid purchase totals");
    s.dispatch("cash.open", { opening: 100000 });
    const sale = s.dispatch("sale.complete", {
      items: [{ product_id: milk, quantity: 1000, unit_price: 20000 }],
      received: 20000,
      payment_method: "Cash",
      request_id: randomUUID(),
    });
    expect(() =>
      s.run(
        "UPDATE sale_allocations SET batch_id=? WHERE sale_item_id=?",
        soapBatch,
        sale.items[0].id,
      ),
    ).toThrow("does not match");
    expect(() =>
      s.run(
        "UPDATE inventory_movements SET product_id=? WHERE batch_id=?",
        soap,
        milkBatch,
      ),
    ).toThrow("does not match");
    expect(() => s.run("UPDATE sales SET total=1 WHERE id=?", sale.id)).toThrow(
      "Invalid sale totals",
    );
    expect(s.saleDetail(sale.id).total).toBe(20000);
  });
  it("rejects backups with missing guards or weakened foreign keys before restore", async () => {
    const missing = join(filename, "..", "missing-guard.db");
    await s.db.backup(missing);
    const tampered = new Database(missing);
    tampered.exec("DROP TRIGGER guard_sale_totals_insert");
    tampered.close();
    expect(() => validateBackup(missing)).toThrow(
      "missing database integrity guards",
    );
    const weakened = join(filename, "..", "weakened.db");
    await s.db.backup(weakened);
    const altered = new Database(weakened);
    altered.exec(
      "PRAGMA foreign_keys=OFF; ALTER TABLE barcodes RENAME TO previous_barcodes; CREATE TABLE barcodes(id INTEGER PRIMARY KEY,product_id INTEGER NOT NULL,code TEXT NOT NULL UNIQUE); INSERT INTO barcodes SELECT * FROM previous_barcodes; DROP TABLE previous_barcodes;",
    );
    altered.close();
    expect(() => validateBackup(weakened)).toThrow(
      "foreign key schema is invalid",
    );
    const predicate = join(filename, "..", "wrong-register-constraint.db");
    await s.db.backup(predicate);
    const wrong = new Database(predicate);
    wrong.exec(
      "DROP INDEX one_open_register; CREATE UNIQUE INDEX one_open_register ON cash_sessions((1)) WHERE closed_at IS NOT NULL",
    );
    wrong.close();
    expect(() => validateBackup(predicate)).toThrow(
      "unique constraints are missing",
    );
  });
});
