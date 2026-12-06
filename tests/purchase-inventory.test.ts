import { afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DATABASE_VERSION, openDatabase } from "../electron/database";
import { StoreService } from "../electron/service";
import { validateBackup } from "../electron/files";

let store: StoreService;
afterEach(() => store?.db.close());
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
function setup(filename = ":memory:") {
  store = new StoreService(openDatabase(filename));
  const s = store;
  s.dispatch("setup", {
    name: "Owner",
    username: "owner",
    password: "owner-password",
  });
  const supplier = s.dispatch("supplier.save", { name: "Purchase supplier" });
  const product = (overrides: Record<string, unknown> = {}) => ({
    name: "Purchased soap",
    barcode: "PUR-SOAP",
    category_id: s.one("SELECT id FROM categories WHERE name='Household Items'")
      .id,
    unit_id: s.one("SELECT id FROM units WHERE name='Piece'").id,
    purchase_price: 2000,
    selling_price: 3500,
    min_stock: 0,
    expiry_tracking: false,
    ...overrides,
  });
  const line = (overrides: Record<string, unknown> = {}) => ({
    product: product(),
    quantity: 3000,
    unit_cost: 2000,
    expiry_date: null,
    ...overrides,
  });
  const purchase = (
    items = [line()],
    overrides: Record<string, unknown> = {},
  ) => ({
    supplier_id: supplier,
    date: today(),
    paid: 0,
    payment_method: "Cash",
    reference: "SUPPLIER-BILL-1",
    request_id: randomUUID(),
    items,
    ...overrides,
  });
  return { s, supplier, product, line, purchase };
}

describe("save supplier purchase before adding inventory", () => {
  it("saves a mixed bill and payment first, then receives stock without charging twice", () => {
    const { s, supplier, product, line, purchase } = setup();
    s.dispatch("cash.open", { opening: 100000 });
    const existing = s.dispatch(
      "product.save",
      product({ name: "Existing rice", barcode: "RICE", unit_id: s.one("SELECT id FROM units WHERE name='Kilogram'").id }),
    );
    const bill = s.dispatch(
      "purchase.save",
      purchase(
        [
          line(),
          line({
            product: undefined,
            product_id: existing,
            quantity: 2500,
            unit_cost: 10000,
          }),
        ],
        { paid: 1000 },
      ),
    );
    expect(bill).toMatchObject({
      inventory_status: "pending",
      total: 31000,
      paid: 1000,
      unpaid: 30000,
      received_at: null,
    });
    expect(bill.items).toHaveLength(2);
    expect(s.products()).toHaveLength(1);
    expect(s.products()[0]).toMatchObject({ stock: 0, purchase_price: 2000 });
    expect(s.dispatch("inventory").batches).toEqual([]);
    expect(s.one("SELECT COUNT(*) AS n FROM inventory_movements").n).toBe(0);
    expect(
      s.one("SELECT balance FROM suppliers WHERE id=?", supplier).balance,
    ).toBe(30000);
    expect(s.dispatch("cash").available).toBe(99000);
    expect(() =>
      s.dispatch("sale.complete", {
        items: [{ product_id: existing, quantity: 1000, unit_price: 3500 }],
        received: 3500,
        payment_method: "Cash",
        request_id: randomUUID(),
      }),
    ).toThrow(/stock/i);
    const received = s.dispatch("purchase.stock", bill.id);
    expect(received).toMatchObject({
      id: bill.id,
      invoice: bill.invoice,
      inventory_status: "received",
      total: 31000,
    });
    expect(received.received_at).toBeTruthy();
    expect(
      s
        .products()
        .map((p) => p.stock)
        .sort(),
    ).toEqual([2500, 3000]);
    expect(
      s
        .dispatch("inventory")
        .batches.every(
          (b: any) => b.purchase_id === bill.id && b.supplier_id === supplier,
        ),
    ).toBe(true);
    s.dispatch("purchase.stock", bill.id);
    expect(s.dispatch("inventory").batches).toHaveLength(2);
    expect(s.one("SELECT COUNT(*) AS n FROM payments").n).toBe(1);
    expect(s.dispatch("cash").available).toBe(99000);
    expect(
      s.one("SELECT balance FROM suppliers WHERE id=?", supplier).balance,
    ).toBe(30000);
  });

  it("retries the same saved bill safely and rejects changed details", () => {
    const { s, purchase } = setup();
    const request = purchase();
    const bill = s.dispatch("purchase.save", request);
    expect(s.dispatch("purchase.save", request)).toEqual(bill);
    expect(() =>
      s.dispatch("purchase.save", { ...request, reference: "Changed" }),
    ).toThrow(/already used/);
    expect(s.dispatch("purchases")).toHaveLength(1);
    s.dispatch("purchase.stock", bill.id);
    expect(s.dispatch("purchase.save", request).inventory_status).toBe(
      "received",
    );
    expect(s.dispatch("purchases")).toHaveLength(1);
    expect(s.one("SELECT balance FROM suppliers").balance).toBe(6000);
  });

  it("rolls back the whole inventory receipt if a later new product conflicts", () => {
    const { s, product, line, purchase } = setup();
    const bill = s.dispatch(
      "purchase.save",
      purchase([
        line(),
        line({ product: product({ name: "Second item", barcode: "SECOND" }) }),
      ]),
    );
    s.dispatch(
      "product.save",
      product({ name: "Conflicting product", barcode: "SECOND" }),
    );
    expect(() => s.dispatch("purchase.stock", bill.id)).toThrow(/barcode/i);
    expect(s.products()).toHaveLength(1);
    expect(s.dispatch("inventory").batches).toEqual([]);
    expect(s.dispatch("purchase.detail", bill.id).inventory_status).toBe(
      "pending",
    );
    expect(s.one("SELECT COUNT(*) AS n FROM inventory_movements").n).toBe(0);
    expect(s.one("SELECT balance FROM suppliers").balance).toBe(12000);
  });

  it("rolls back the bill, supplier balance and payment if cash cannot be recorded", () => {
    const { s, purchase } = setup();
    expect(() =>
      s.dispatch("purchase.save", purchase(undefined, { paid: 1000 })),
    ).toThrow(/register/i);
    expect(s.dispatch("purchases")).toEqual([]);
    expect(s.one("SELECT balance FROM suppliers").balance).toBe(0);
    expect(s.one("SELECT COUNT(*) AS n FROM purchase_documents").n).toBe(0);
    expect(s.one("SELECT COUNT(*) AS n FROM payments").n).toBe(0);
  });

  it("preserves exact chicken cost and fractional quantities through both steps", () => {
    const { s, product, line, purchase } = setup();
    const bill = s.dispatch(
      "purchase.save",
      purchase([
        line({
          product: product({
            name: "Chicken",
            barcode: "",
            category_id: s.one("SELECT id FROM categories WHERE name='Chicken'")
              .id,
            unit_id: s.one("SELECT id FROM units WHERE name='Kilogram'").id,
          }),
          quantity: 3450,
          unit_cost: 0,
          total_cost: 100000,
        }),
      ]),
    );
    expect(bill.total).toBe(100000);
    expect(s.products()).toEqual([]);
    const received = s.dispatch("purchase.stock", bill.id);
    expect(received.items[0]).toMatchObject({
      quantity: 3450,
      unit_cost: 28986,
      total: 100000,
    });
    expect(s.dispatch("inventory").batches[0]).toMatchObject({
      remaining: 3450,
      cost_remaining: 100000,
      unit_cost: 28986,
    });
  });

  it("validates supplier, expiry, barcodes and totals before saving any bill", () => {
    const { s, product, line, purchase } = setup();
    for (const payload of [
      purchase(undefined, { supplier_id: 9999 }),
      purchase([line({ product: product({ expiry_tracking: true }) })]),
      purchase(undefined, { paid: 6001 }),
      purchase([line(), line()]),
      purchase([line({ product: product({ category_id: 99999 }) })]),
    ])
      expect(() => s.dispatch("purchase.save", payload)).toThrow();
    expect(s.dispatch("purchases")).toEqual([]);
    expect(s.products()).toEqual([]);
  });

  it("retains a pending purchase across restart and validates its backup", async () => {
    const filename = join(
      mkdtempSync(join(tmpdir(), "purchase-pending-")),
      "store.db",
    );
    const { s, purchase } = setup(filename);
    const bill = s.dispatch("purchase.save", purchase());
    const backup = join(
      mkdtempSync(join(tmpdir(), "purchase-backup-")),
      "backup.db",
    );
    await s.db.backup(backup);
    expect(() => validateBackup(backup)).not.toThrow();
    s.db.close();
    store = new StoreService(openDatabase(filename));
    store.dispatch("login", { username: "owner", password: "owner-password" });
    expect(store.dispatch("purchase.detail", bill.id).items[0].product).toBe(
      "Purchased soap",
    );
    expect(store.products()).toEqual([]);
    store.dispatch("purchase.stock", bill.id);
    store.dispatch("purchase.stock", bill.id);
    expect(store.products()[0].stock).toBe(3000);
    expect(store.one("SELECT balance FROM suppliers").balance).toBe(6000);
  });

  it("upgrades version 13 purchases as received and accepts legacy backups", () => {
    const filename = join(
      mkdtempSync(join(tmpdir(), "purchase-upgrade-")),
      "store.db",
    );
    const { s, product, purchase } = setup(filename);
    const productId = s.dispatch("product.save", product());
    const id = s.dispatch(
      "purchase.complete",
      purchase([
        {
          product_id: productId,
          quantity: 3000,
          unit_cost: 2000,
          expiry_date: null,
        } as any,
      ]),
    );
    const batches = s.dispatch("inventory").batches;
    s.db.exec(
      "DROP TABLE purchase_documents; ALTER TABLE purchases DROP COLUMN inventory_status; ALTER TABLE purchases DROP COLUMN received_at; DELETE FROM schema_migrations WHERE version>=14;",
    );
    s.db.close();
    expect(() => validateBackup(filename)).not.toThrow();
    store = new StoreService(openDatabase(filename));
    store.dispatch("login", { username: "owner", password: "owner-password" });
    expect(store.dispatch("purchase.detail", id)).toMatchObject({
      inventory_status: "received",
      total: 6000,
    });
    store.dispatch("purchase.stock", id);
    expect(store.dispatch("inventory").batches).toEqual(batches);
    expect(
      store.one("SELECT MAX(version) AS version FROM schema_migrations")
        .version,
    ).toBe(DATABASE_VERSION);
  });

  it("denies saving and receiving purchases to cashiers", () => {
    const { s, purchase } = setup();
    const request = purchase();
    const bill = s.dispatch("purchase.save", request);
    s.dispatch("user.save", {
      name: "Cashier",
      username: "cashier",
      password: "cashier-password",
      role: "cashier",
    });
    s.dispatch("login", { username: "cashier", password: "cashier-password" });
    expect(() => s.dispatch("purchase.save", request)).toThrow(/permission/i);
    expect(() => s.dispatch("purchase.stock", bill.id)).toThrow(/permission/i);
    expect(
      s.one("SELECT inventory_status FROM purchases").inventory_status,
    ).toBe("pending");
  });
});
