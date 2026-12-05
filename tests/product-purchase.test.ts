import { afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { z } from "zod";
import { openDatabase } from "../electron/database";
import { StoreService } from "../electron/service";
import { productPurchase } from "../shared/validation";

type Input = z.infer<typeof productPurchase>;
let store: StoreService | undefined;
const day = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
afterEach(() => store?.db.close());

function setup(filename = ":memory:", register = false) {
  store = new StoreService(openDatabase(filename));
  store.dispatch("setup", {
    username: "owner",
    name: "Owner",
    password: "owner-password",
  });
  if (register) store.dispatch("cash.open", { opening: 1000000 });
  const supplier = store.dispatch("supplier.save", { name: "Stock supplier" });
  const category = store.one(
    "SELECT id FROM categories WHERE name='Household Items'",
  ).id;
  const unit = store.one("SELECT id FROM units WHERE name='Piece'").id;
  const input = (
    product: Partial<Input["product"]> = {},
    purchase: Partial<Input["purchase"]> = {},
  ): Input => ({
    product: {
      name: "Supplier rice",
      variant: "1 kg",
      barcode: "NEW-PURCHASE-RICE",
      category_id: category,
      brand: "Stock Brand",
      unit_id: unit,
      purchase_price: 10000,
      selling_price: 15000,
      min_stock: 0,
      expiry_tracking: false,
      description: "",
      active: true,
      ...product,
    },
    purchase: {
      supplier_id: supplier,
      date: day(),
      paid: 0,
      payment_method: "Cash",
      reference: "SUP-123",
      quantity: 2000,
      expiry_date: null,
      request_id: randomUUID(),
      ...purchase,
    },
  });
  return { s: store, supplier, input };
}

describe("new product with supplier purchase", () => {
  it("saves credit stock as a purchase invoice and supplier payable without touching customer khata or loans", () => {
    const { s, supplier, input } = setup();
    const customer = s.dispatch("customer.save", {
      name: "Retail customer",
      opening_balance: 55000,
    });
    const result = s.dispatch("product.purchase", input());
    expect(result).toMatchObject({
      supplier_name: "Stock supplier",
      total: 20000,
      paid: 0,
      unpaid: 20000,
    });
    expect(result.invoice).toMatch(/^PUR-/);
    expect(s.products().find((p) => p.id === result.product_id)).toMatchObject({
      stock: 2000,
      purchase_price: 10000,
    });
    expect(
      s.one(
        "SELECT * FROM product_batches WHERE product_id=?",
        result.product_id,
      ),
    ).toMatchObject({
      purchase_id: result.purchase_id,
      supplier_id: supplier,
      received: 2000,
      remaining: 2000,
      unit_cost: 10000,
      cost_remaining: 20000,
    });
    expect(
      s.one("SELECT balance FROM suppliers WHERE id=?", supplier).balance,
    ).toBe(20000);
    expect(
      s.one("SELECT balance FROM customers WHERE id=?", customer).balance,
    ).toBe(55000);
    expect(s.one("SELECT COUNT(*) AS n FROM loans").n).toBe(0);
    expect(s.one("SELECT COUNT(*) AS n FROM payments").n).toBe(0);
    expect(s.one("SELECT COUNT(*) AS n FROM cash_movements").n).toBe(0);
    expect(s.all("SELECT type,reference FROM inventory_movements")).toEqual([
      { type: "purchase", reference: result.invoice },
    ]);
    expect(
      s.dispatch("party.ledger", { kind: "supplier", id: supplier })
        .transactions[0],
    ).toMatchObject({
      id: result.purchase_id,
      invoice: result.invoice,
      total: 20000,
      paid: 0,
    });
  });

  it.each([20000, 5000])(
    "records an immediate payment of %i and only the unpaid remainder as company dues",
    (paid) => {
      const { s, supplier, input } = setup(":memory:", true);
      const result = s.dispatch("product.purchase", input({}, { paid }));
      expect(result).toMatchObject({
        total: 20000,
        paid,
        unpaid: 20000 - paid,
      });
      expect(
        s.one("SELECT balance FROM suppliers WHERE id=?", supplier).balance,
      ).toBe(20000 - paid);
      expect(
        s.all(
          "SELECT kind,purchase_id,supplier_id,amount,payment_method FROM payments",
        ),
      ).toEqual([
        {
          kind: "purchase",
          purchase_id: result.purchase_id,
          supplier_id: supplier,
          amount: paid,
          payment_method: "Cash",
        },
      ]);
      expect(s.cashStatus().available).toBe(1000000 - paid);
      expect(s.all("SELECT amount,type,reference FROM cash_movements")).toEqual(
        [{ amount: -paid, type: "purchase", reference: result.invoice }],
      );
    },
  );

  it.each([
    [20000, 1500000, 75000],
    [3000, 10000, 3333],
  ])(
    "preserves exact Chicken purchase cost for %i grams and total %i",
    (quantity, total_cost, rate) => {
      const { s, input } = setup();
      const result = s.dispatch(
        "product.purchase",
        input(
          {
            name: "Fresh chicken",
            variant: "",
            barcode: "",
            brand: "",
            category_id: s.one("SELECT id FROM categories WHERE name='Chicken'")
              .id,
            unit_id: s.one("SELECT id FROM units WHERE name='Kilogram'").id,
            purchase_price: 0,
            selling_price: 120000,
          },
          { quantity, total_cost },
        ),
      );
      expect(result.total).toBe(total_cost);
      expect(
        s.products().find((p) => p.id === result.product_id),
      ).toMatchObject({
        stock: quantity,
        purchase_price: rate,
        selling_price: 120000,
      });
      expect(
        s.one(
          "SELECT received,unit_cost,cost_remaining FROM product_batches WHERE product_id=?",
          result.product_id,
        ),
      ).toEqual({
        received: quantity,
        unit_cost: rate,
        cost_remaining: total_cost,
      });
      expect(
        s.one(
          "SELECT total FROM purchase_items WHERE purchase_id=?",
          result.purchase_id,
        ).total,
      ).toBe(total_cost);
    },
  );

  it("retries the same committed request across restart without duplicate products, purchases or payments", () => {
    const filename = join(
      mkdtempSync(join(tmpdir(), "saleem-product-purchase-")),
      "store.db",
    );
    const { s, input } = setup(filename, true);
    const payload = input({}, { paid: 5000 });
    const original = s.dispatch("product.purchase", payload);
    expect(s.dispatch("product.purchase", payload)).toEqual(original);
    s.db.close();
    store = new StoreService(openDatabase(filename));
    store.dispatch("login", { username: "owner", password: "owner-password" });
    expect(store.dispatch("product.purchase", payload)).toEqual(original);
    for (const table of [
      "products",
      "purchases",
      "purchase_items",
      "product_batches",
      "payments",
      "inventory_movements",
      "cash_movements",
    ])
      expect(store.one(`SELECT COUNT(*) AS n FROM ${table}`).n).toBe(1);
    expect(store.cashStatus().available).toBe(995000);
    expect(() =>
      store!.dispatch("product.purchase", {
        ...payload,
        product: { ...payload.product, name: "Different product" },
      }),
    ).toThrow("already used for different details");
    expect(store.one("SELECT COUNT(*) AS n FROM products").n).toBe(1);
  });

  it.each([1, 2])(
    "rejects request IDs from an unrelated %i-line purchase invoice",
    (lines) => {
      const { s, input } = setup();
      const payload = input();
      const existingProduct = s.dispatch("product.save", payload.product);
      const { quantity, expiry_date, total_cost, ...purchase } =
        payload.purchase;
      s.dispatch("purchase.complete", {
        ...purchase,
        items: Array.from({ length: lines }, () => ({
          product_id: existingProduct,
          quantity,
          expiry_date,
          unit_cost: 10000,
        })),
      });
      expect(() => s.dispatch("product.purchase", payload)).toThrow(
        "already used for different details",
      );
      expect(s.one("SELECT COUNT(*) AS n FROM products").n).toBe(1);
      expect(s.one("SELECT COUNT(*) AS n FROM purchases").n).toBe(1);
      expect(s.one("SELECT COUNT(*) AS n FROM product_batches").n).toBe(lines);
    },
  );

  it.each([
    ["supplier", {}, { supplier_id: 9999999 }, "Supplier not found"],
    ["closed cash register", {}, { paid: 20000 }, "Open the cash register"],
    [
      "payment method",
      {},
      { payment_method: "Unconfigured method" },
      "configured payment method",
    ],
    ["required expiry", { expiry_tracking: true }, {}, "Expiry date required"],
  ] as const)(
    "rolls back the product and all accounting rows after invalid %s",
    (_reason, product, purchase, message) => {
      const { s, input } = setup();
      const auditBefore = s.one("SELECT COUNT(*) AS n FROM audit_logs").n;
      expect(() =>
        s.dispatch("product.purchase", input(product, purchase)),
      ).toThrow(message);
      for (const table of [
        "products",
        "product_families",
        "brands",
        "purchases",
        "purchase_items",
        "product_batches",
        "payments",
        "inventory_movements",
        "cash_movements",
      ])
        expect(s.one(`SELECT COUNT(*) AS n FROM ${table}`).n).toBe(0);
      expect(s.one("SELECT COUNT(*) AS n FROM audit_logs").n).toBe(auditBefore);
      expect(s.one("SELECT balance FROM suppliers").balance).toBe(0);
    },
  );

  it("rejects existing-product and opening-stock payloads and requires administrator access", () => {
    const { s, input } = setup();
    const payload = input();
    expect(() =>
      s.dispatch("product.purchase", {
        ...payload,
        product: { ...payload.product, id: 1 },
      }),
    ).toThrow();
    expect(() =>
      s.dispatch("product.purchase", {
        ...payload,
        product: {
          ...payload.product,
          opening_stock: {
            quantity: 1000,
            expiry_date: null,
            request_id: randomUUID(),
          },
        },
      }),
    ).toThrow();
    expect(s.one("SELECT COUNT(*) AS n FROM products").n).toBe(0);
    s.dispatch("user.save", {
      username: "cashier",
      name: "Cashier",
      password: "cashier-password",
      role: "cashier",
    });
    s.dispatch("logout");
    s.dispatch("login", { username: "cashier", password: "cashier-password" });
    expect(() => s.dispatch("product.purchase", payload)).toThrow(
      "Administrator permission required",
    );
  });
});
