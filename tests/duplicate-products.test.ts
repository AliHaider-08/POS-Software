import { afterEach, describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DATABASE_VERSION, openDatabase } from "../electron/database";
import { StoreService } from "../electron/service";
import { validateBackup } from "../electron/files";
let s: StoreService;
afterEach(() => {
  if (s?.db.open) s.db.close();
});
function setup(filename = ":memory:") {
  s = new StoreService(openDatabase(filename));
  s.dispatch("setup", {
    name: "Owner",
    username: "owner",
    password: "owner-password",
  });
  const category_id = s.one(
    "SELECT id FROM categories WHERE name='Chicken'",
  ).id;
  const unit_id = s.one("SELECT id FROM units WHERE name='Kilogram'").id;
  const supplier_id = s.dispatch("supplier.save", { name: "Chicken supplier" });
  const product = (overrides = {}) => ({
    name: "Whole chicken",
    category_id,
    unit_id,
    variant: "",
    barcode: "",
    brand: "",
    purchase_price: 50000,
    selling_price: 80000,
    min_stock: 0,
    expiry_tracking: false,
    ...overrides,
  });
  const purchase = (overrides = {}) => ({
    supplier_id,
    date: new Date().toLocaleDateString("en-CA"),
    paid: 0,
    payment_method: "Cash",
    quantity: 20000,
    expiry_date: null,
    request_id: randomUUID(),
    ...overrides,
  });
  return { product, purchase, supplier_id };
}
describe("one product with multiple stock deliveries", () => {
  it("adds repeated barcodeless purchases and opening stock to the original product without changing its selling price", () => {
    const { product, purchase } = setup();
    const id = s.dispatch("product.save", {
      ...product(),
      opening_stock: {
        quantity: 24998,
        expiry_date: null,
        request_id: randomUUID(),
      },
    });
    const input = {
      product: product({ name: "  WHOLE   chicken  ", selling_price: 79986 }),
      purchase: purchase(),
    };
    const saved = s.dispatch("product.purchase", input);
    expect(saved.product_id).toBe(id);
    expect(s.products()).toHaveLength(1);
    expect(s.products()[0]).toMatchObject({
      stock: 44998,
      selling_price: 80000,
    });
    expect(s.all("SELECT received FROM product_batches")).toEqual([
      { received: 24998 },
      { received: 20000 },
    ]);
    expect(s.dispatch("product.purchase", input)).toEqual(saved);
    expect(s.products()[0].stock).toBe(44998);
    const { quantity, expiry_date, ...terms } = purchase();
    const receipt = {
      ...terms,
      items: [
        {
          product: product(),
          quantity: 1000,
          unit_cost: 60000,
          expiry_date: null,
        },
      ],
    };
    const received = s.dispatch("purchase.receive", receipt);
    expect(received.product_ids).toEqual([id]);
    expect(s.products()[0]).toMatchObject({
      stock: 45998,
      selling_price: 80000,
    });
    expect(s.dispatch("product.save", product({ selling_price: 79000 }))).toBe(
      id,
    );
    expect(s.products()[0].selling_price).toBe(80000);
    const pending = s.dispatch("purchase.save", {
      ...receipt,
      request_id: randomUUID(),
    });
    s.dispatch("purchase.stock", pending.id);
    expect(s.products()).toHaveLength(1);
    expect(s.products()[0].stock).toBe(46998);
  });
  it("keeps different brands, sizes and barcodes separate and refuses ambiguous unnamed barcode choices", () => {
    const { product } = setup();
    const id = s.dispatch("product.save", product());
    expect(
      s.dispatch("product.save", product({ brand: "Other farm" })),
    ).not.toBe(id);
    expect(s.dispatch("product.save", product({ variant: "Large" }))).not.toBe(
      id,
    );
    const other = s.one(
      "SELECT id FROM categories WHERE name='Other Products'",
    ).id;
    const soap = product({
      name: "Soap",
      category_id: other,
      barcode: "SOAP-A",
    });
    const first = s.dispatch("product.save", soap);
    const second = s.dispatch("product.save", { ...soap, barcode: "SOAP-B" });
    expect(first).not.toBe(second);
    expect(s.dispatch("product.save", soap)).toBe(first);
    expect(() => s.dispatch("product.save", { ...soap, barcode: "" })).toThrow(
      /Several products match/,
    );
    expect(s.products()).toHaveLength(5);
  });
  it("rolls back a repeated stock purchase if the payment fails", () => {
    const { product, purchase } = setup();
    const id = s.dispatch("product.save", product());
    const before = s.products()[0];
    expect(() =>
      s.dispatch("product.purchase", {
        product: product({ selling_price: 1 }),
        purchase: purchase({ paid: 10000 }),
      }),
    ).toThrow(/Open the cash register/);
    expect(s.products()).toEqual([before]);
    expect(s.one("SELECT COUNT(*) AS n FROM product_batches").n).toBe(0);
    expect(s.one("SELECT balance FROM suppliers").balance).toBe(0);
    expect(s.products()[0].id).toBe(id);
  });
});

describe("legacy duplicate reconciliation", () => {
  it("combines stock, keeps the original selling rate, and preserves bills, returns, held lines and retry safety", async () => {
    const root = mkdtempSync(join(tmpdir(), "pos-duplicate-upgrade-"));
    const filename = join(root, "store.db");
    const { product, purchase } = setup(filename);
    s.dispatch("cash.open", { opening: 100000 });
    const original = s.dispatch("product.purchase", {
      product: product(),
      purchase: purchase({ quantity: 24998 }),
    });
    const legacyInput = {
      product: product({ name: "Legacy duplicate", selling_price: 79986 }),
      purchase: purchase({ quantity: 20002 }),
    };
    const duplicate = s.dispatch("product.purchase", legacyInput);
    s.run(
      "UPDATE products SET name='Whole chicken' WHERE id=?",
      duplicate.product_id,
    );
    const sale = s.dispatch("sale.complete", {
      items: [
        {
          product_id: duplicate.product_id,
          quantity: 2,
          unit_price: 79986,
          discount: 0,
        },
      ],
      received: 160,
      payment_method: "Cash",
      request_id: randomUUID(),
    });
    s.dispatch("held.save", {
      label: "Preserved held bill",
      items: [
        {
          product_id: duplicate.product_id,
          quantity: 1000,
          unit_price: 79986,
          discount: 0,
        },
      ],
      discount: 0,
      customer_id: null,
    });
    const { quantity, expiry_date, ...terms } = purchase();
    const pending = s.dispatch("purchase.save", {
      ...terms,
      request_id: randomUUID(),
      items: [
        {
          product_id: duplicate.product_id,
          quantity: 1000,
          unit_cost: 50000,
          expiry_date: null,
        },
      ],
    });
    const financialTables = [
      "purchases",
      "payments",
      "suppliers",
      "cash_movements",
    ];
    const financial = financialTables.map((table) =>
      s.all(`SELECT * FROM ${table} ORDER BY id`),
    );
    const batches = s.all(
      "SELECT id,received,remaining,unit_cost,cost_remaining FROM product_batches ORDER BY id",
    );
    s.db.exec(
      "DROP TABLE product_aliases; DELETE FROM schema_migrations WHERE version=17",
    );
    s.db.close();
    expect(validateBackup(filename)).toBe(true);
    s = new StoreService(openDatabase(filename));
    s.dispatch("login", { username: "owner", password: "owner-password" });
    expect(s.products()).toHaveLength(1);
    expect(s.products()[0]).toMatchObject({
      id: original.product_id,
      stock: 44998,
      selling_price: 80000,
    });
    expect(
      s.all(
        "SELECT id,received,remaining,unit_cost,cost_remaining FROM product_batches ORDER BY id",
      ),
    ).toEqual(batches);
    expect(
      financialTables.map((table) =>
        s.all(`SELECT * FROM ${table} ORDER BY id`),
      ),
    ).toEqual(financial);
    expect(s.dispatch("product.purchase", legacyInput).product_id).toBe(
      original.product_id,
    );
    expect(s.products()[0].stock).toBe(44998);
    expect(s.dispatch("held.list")[0].data.items).toEqual([
      {
        product_id: original.product_id,
        quantity: 1000,
        unit_price: 79986,
        discount: 0,
      },
    ]);
    const restoredSale = s.dispatch("sale.detail", sale.id);
    expect(restoredSale.items[0]).toMatchObject({
      product_id: original.product_id,
      product_name: sale.items[0].product_name,
      unit_price: 79986,
      total: 160,
      cost: sale.items[0].cost,
    });
    s.dispatch("return.complete", {
      sale_id: sale.id,
      items: [{ sale_item_id: sale.items[0].id, quantity: 2, restock: true }],
      payment_method: "Cash",
      reason: "Migration return check",
    });
    expect(s.products()[0].stock).toBe(45000);
    s.dispatch("purchase.stock", pending.id);
    expect(s.products()[0].stock).toBe(46000);
    expect(s.db.pragma("foreign_key_check")).toEqual([]);
    expect(s.db.pragma("integrity_check", { simple: true })).toBe("ok");
    expect(
      s.one("SELECT MAX(version) AS version FROM schema_migrations").version,
    ).toBe(DATABASE_VERSION);
    const recovery = readdirSync(join(root, "upgrade-backups"));
    expect(recovery).toHaveLength(1);
    expect(validateBackup(join(root, "upgrade-backups", recovery[0]))).toBe(
      true,
    );
  }, 45000);

  it("rolls back every reassigned record if reconciliation fails", () => {
    const root = mkdtempSync(join(tmpdir(), "pos-duplicate-rollback-"));
    const filename = join(root, "store.db");
    const { product, purchase } = setup(filename);
    const original = s.dispatch("product.purchase", {
      product: product(),
      purchase: purchase(),
    });
    const duplicate = s.dispatch("product.purchase", {
      product: product({ name: "Legacy duplicate" }),
      purchase: purchase(),
    });
    s.run(
      "UPDATE products SET name='Whole chicken' WHERE id=?",
      duplicate.product_id,
    );
    s.db
      .exec(`DROP TABLE product_aliases; DELETE FROM schema_migrations WHERE version=17;
      CREATE TRIGGER fail_merge BEFORE UPDATE ON purchase_items BEGIN SELECT RAISE(ABORT,'merge blocked'); END`);
    s.db.close();
    expect(() => openDatabase(filename)).toThrow(/merge blocked/);
    const db = new Database(filename);
    try {
      expect(
        db
          .prepare("SELECT MAX(version) AS version FROM schema_migrations")
          .get(),
      ).toEqual({ version: 16 });
      expect(
        db.prepare("SELECT product_id FROM product_batches ORDER BY id").all(),
      ).toEqual([
        { product_id: original.product_id },
        { product_id: duplicate.product_id },
      ]);
      expect(
        db.prepare("SELECT active FROM products ORDER BY id").all(),
      ).toEqual([{ active: 1 }, { active: 1 }]);
      expect(db.pragma("foreign_key_check")).toEqual([]);
    } finally {
      db.close();
    }
  });
});
