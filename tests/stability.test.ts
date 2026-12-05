import { afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase, DATABASE_VERSION } from "../electron/database";
import { StoreService } from "../electron/service";
import { validateBackup } from "../electron/files";

let s: StoreService;
afterEach(() => s?.db.close());
function setup(filename = ":memory:") {
  s = new StoreService(openDatabase(filename));
  s.dispatch("setup", {
    name: "Owner",
    username: "owner",
    password: "owner-password",
  });
  const supplier = s.dispatch("supplier.save", {
    name: "Supplier",
    opening_balance: 100000,
  });
  const product = (overrides: Record<string, unknown> = {}) => ({
    name: "Audit widget",
    barcode: "STABLE-1",
    category_id: s.one("SELECT id FROM categories WHERE name='Household Items'")
      .id,
    unit_id: s.one("SELECT id FROM units WHERE name='Piece'").id,
    purchase_price: 1000,
    selling_price: 2000,
    min_stock: 0,
    expiry_tracking: false,
    ...overrides,
  });
  const bill = (
    draft = product(),
    overrides: Record<string, unknown> = {},
  ) => ({
    supplier_id: supplier,
    date: "2024-01-15",
    paid: 0,
    payment_method: "Bank Transfer",
    request_id: randomUUID(),
    items: [
      { product: draft, quantity: 5000, unit_cost: 1000, expiry_date: null },
    ],
    ...overrides,
  });
  return { supplier, product, bill };
}
describe("release stability regressions", () => {
  it.each([true, false])(
    "reuses a new pending SKU without changing financials (barcode=%s)",
    (barcode) => {
      const { product, bill } = setup();
      const draft = product(barcode ? {} : { barcode: "", variant: "Small" });
      const first = s.dispatch("purchase.save", bill(draft));
      const secondRequest = bill({ ...draft, selling_price: 2500 });
      const second = s.dispatch("purchase.save", secondRequest);
      s.dispatch("purchase.stock", first.id);
      const existing = s.products()[0];
      s.dispatch("product.save", {
        ...draft,
        id: existing.id,
        name: "Renamed widget",
        selling_price: 3000,
      });
      s.dispatch("purchase.stock", second.id);
      s.dispatch("purchase.stock", second.id);
      expect(s.products()).toHaveLength(1);
      expect(s.products()[0]).toMatchObject({
        stock: 10000,
        selling_price: 3000,
      });
      expect(s.one("SELECT balance FROM suppliers").balance).toBe(110000);
      expect(s.one("SELECT COUNT(*) AS n FROM payments").n).toBe(0);
      expect(s.dispatch("purchase.save", secondRequest).inventory_status).toBe(
        "received",
      );
      expect(s.dispatch("purchase.detail", second.id).items[0].product).toBe(
        barcode ? "Audit widget" : "Audit widget · Small",
      );
    },
  );
  it("rejects conflicting pending identities before saving the second liability", () => {
    const { product, bill } = setup();
    s.dispatch("purchase.save", bill());
    expect(() =>
      s.dispatch("purchase.save", bill(product({ name: "Different item" }))),
    ).toThrow(/different product details/i);
    expect(s.dispatch("purchases")).toHaveLength(1);
    expect(s.one("SELECT balance FROM suppliers").balance).toBe(105000);
    expect(s.products()).toEqual([]);
  });
  it("resolves blocked pending lines explicitly while preserving the bill and its retry fingerprint", () => {
    const { product, bill } = setup();
    const request = bill();
    const saved = s.dispatch("purchase.save", request);
    const conflicting = s.dispatch(
      "product.save",
      product({ name: "A different catalog description" }),
    );
    expect(() => s.dispatch("purchase.stock", saved.id)).toThrow(
      /different product/i,
    );
    expect(s.dispatch("inventory").batches).toEqual([]);
    const wrongUnit = s.dispatch(
      "product.save",
      product({
        name: "Loose",
        barcode: "LOOSE",
        unit_id: s.one("SELECT id FROM units WHERE name='Kilogram'").id,
      }),
    );
    expect(() =>
      s.dispatch("purchase.resolve", {
        purchase_id: saved.id,
        line_index: 0,
        product_id: wrongUnit,
      }),
    ).toThrow(/same selling unit/i);
    expect(() =>
      s.dispatch("purchase.resolve", {
        purchase_id: saved.id,
        line_index: 10,
        product_id: conflicting,
      }),
    ).toThrow();
    s.dispatch("purchase.resolve", {
      purchase_id: saved.id,
      line_index: 0,
      product_id: conflicting,
    });
    expect(s.dispatch("purchase.save", request).items[0].product).toBe(
      "Audit widget",
    );
    const received = s.dispatch("purchase.stock", saved.id);
    expect(received.items[0]).toMatchObject({
      product: "Audit widget",
      product_id: conflicting,
      quantity: 5000,
      total: 5000,
    });
    expect(s.one("SELECT balance FROM suppliers").balance).toBe(105000);
    expect(
      s.one(
        "SELECT COUNT(*) AS n FROM audit_logs WHERE action='purchase_product_resolved'",
      ).n,
    ).toBe(1);
    expect(() =>
      s.dispatch("purchase.resolve", {
        purchase_id: saved.id,
        line_index: 0,
        product_id: conflicting,
      }),
    ).toThrow(/pending/i);
    s.dispatch("user.save", {
      name: "Cashier",
      username: "cashier",
      password: "cashier-password",
      role: "cashier",
    });
    s.dispatch("login", { username: "cashier", password: "cashier-password" });
    expect(() =>
      s.resolvePurchaseProduct({
        purchase_id: saved.id,
        line_index: 0,
        product_id: conflicting,
      }),
    ).toThrow(/permission/i);
  });
  it("keeps one-step purchase descriptions unchanged after a product rename", () => {
    const { product, bill } = setup();
    const id = s.dispatch("product.save", product());
    const request = bill();
    const result = s.dispatch("purchase.receive", {
      ...request,
      items: [{ ...request.items[0], product: undefined, product_id: id }],
    });
    s.dispatch("product.save", product({ id, name: "New name" }));
    expect(
      s.dispatch("purchase.detail", result.purchase_id).items[0],
    ).toMatchObject({ product: "Audit widget", unit: "Piece" });
  });
  it("filters supplier, customer and payment-method reports by transaction date", () => {
    const { supplier, product, bill } = setup();
    const customer = s.dispatch("customer.save", {
      name: "Customer",
      opening_balance: 100000,
      opening_balance_date: "2024-01-01",
    });
    s.dispatch("payment.record", {
      kind: "supplier",
      party_id: supplier,
      amount: 1200,
      payment_method: "Bank Transfer",
      date: "2024-01-15",
    });
    s.dispatch("payment.record", {
      kind: "customer",
      party_id: customer,
      amount: 2500,
      payment_method: "Bank Transfer",
      date: "2024-01-15",
    });
    // Purchase-time payments must use the bill date too.
    s.dispatch("purchase.save", bill(product(), { paid: 1000 }));
    const range = { from: "2024-01-15", to: "2024-01-15" };
    expect(
      s.dispatch("reports", { type: "supplier-payments", ...range }),
    ).toMatchObject([
      { date: "2024-01-15", amount: 1000 },
      { date: "2024-01-15", amount: 1200 },
    ]);
    expect(
      s.dispatch("reports", { type: "customer-payments", ...range }),
    ).toMatchObject([{ date: "2024-01-15", amount: 2500 }]);
    expect(
      s.dispatch("reports", { type: "payment-methods", ...range }),
    ).toEqual([{ payment_method: "Bank Transfer", net_amount: 300 }]);
    expect(
      s.dispatch("reports", {
        type: "supplier-payments",
        from: "2024-01-16",
        to: "2099-01-01",
      }),
    ).toEqual([]);
    // Legacy rows may contain an empty date, rather than NULL.
    s.run(
      "UPDATE payments SET date='',created_at='2024-02-01 12:00:00' WHERE kind='customer'",
    );
    expect(
      s.dispatch("reports", {
        type: "customer-payments",
        from: "2024-02-01",
        to: "2024-02-01",
      }),
    ).toHaveLength(1);
  });
  it.each(["Piece", "Packet", "Box", "Carton", "Dozen"])(
    "rejects fractional %s checkout atomically",
    (unit) => {
      const { product } = setup();
      const id = s.dispatch(
        "product.save",
        product({
          unit_id: s.one("SELECT id FROM units WHERE name=?", unit).id,
          opening_stock: {
            quantity: 5000,
            expiry_date: null,
            request_id: randomUUID(),
          },
        }),
      );
      expect(() =>
        s.dispatch("sale.complete", {
          items: [{ product_id: id, quantity: 1250, unit_price: 2000 }],
          received: 2500,
          payment_method: "Bank Transfer",
          request_id: randomUUID(),
        }),
      ).toThrow(/whole number|half-dozen/i);
      expect(s.products()[0].stock).toBe(5000);
      expect(s.dispatch("sales")).toEqual([]);
      expect(s.one("SELECT COUNT(*) AS n FROM payments").n).toBe(0);
    },
  );
  it.each(["Kilogram", "Litre", "Gram", "Millilitre", "Dozen"])(
    "retains valid measured or half-dozen sales: %s",
    (unit) => {
      const { product } = setup();
      const id = s.dispatch(
        "product.save",
        product({
          unit_id: s.one("SELECT id FROM units WHERE name=?", unit).id,
          opening_stock: {
            quantity: 5000,
            expiry_date: null,
            request_id: randomUUID(),
          },
        }),
      );
      const quantity = unit === "Dozen" ? 1500 : 1250;
      const sale = s.dispatch("sale.complete", {
        items: [{ product_id: id, quantity, unit_price: 2000 }],
        received: quantity * 2,
        payment_method: "Bank Transfer",
        request_id: randomUUID(),
      });
      expect(sale.items[0].quantity).toBe(quantity);
    },
  );
  it("upgrades a version-14 store with an automatic recovery snapshot and accepts its old backup", () => {
    const root = mkdtempSync(join(tmpdir(), "pos-stability-upgrade-"));
    const filename = join(root, "store.db");
    const { product, bill } = setup(filename);
    const id = s.dispatch("product.save", product());
    const request = bill();
    const purchase = s.dispatch("purchase.receive", {
      ...request,
      items: [{ ...request.items[0], product: undefined, product_id: id }],
    });
    s.db.exec(
      "ALTER TABLE purchase_items DROP COLUMN product_name; ALTER TABLE purchase_items DROP COLUMN unit_name; DROP TABLE purchase_product_links; DELETE FROM schema_migrations WHERE version>14",
    );
    expect(validateBackup(filename)).toBe(true);
    s.db.close();
    s = new StoreService(openDatabase(filename));
    expect(
      s.one("SELECT MAX(version) AS version FROM schema_migrations").version,
    ).toBe(DATABASE_VERSION);
    expect(readdirSync(join(root, "upgrade-backups"))).toHaveLength(1);
    s.dispatch("login", { username: "owner", password: "owner-password" });
    s.dispatch("product.save", product({ id, name: "Renamed after upgrade" }));
    expect(
      s.dispatch("purchase.detail", purchase.purchase_id).items[0].product,
    ).toBe("Audit widget");
    expect(validateBackup(filename)).toBe(true);
  });
});
