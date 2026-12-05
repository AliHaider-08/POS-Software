import { afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../electron/database";
import { StoreService } from "../electron/service";

let store: StoreService | undefined;
afterEach(() => store?.db.close());
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

function setup(filename = ":memory:") {
  store = new StoreService(openDatabase(filename));
  store.dispatch("setup", {
    name: "Owner",
    username: "owner",
    password: "owner-password",
  });
  const supplier = store.dispatch("supplier.save", {
    name: "Delivery supplier",
  });
  const category = store.one(
    "SELECT id FROM categories WHERE name='Household Items'",
  ).id;
  const piece = store.one("SELECT id FROM units WHERE name='Piece'").id;
  const product = (overrides: Record<string, unknown> = {}) => ({
    name: "New rice",
    variant: "",
    barcode: "",
    category_id: category,
    unit_id: piece,
    brand: "",
    purchase_price: 10000,
    selling_price: 15000,
    min_stock: 0,
    expiry_tracking: false,
    active: true,
    description: "",
    ...overrides,
  });
  const line = (overrides: Record<string, unknown> = {}) => ({
    product: product(),
    quantity: 2000,
    unit_cost: 10000,
    expiry_date: null,
    ...overrides,
  });
  const receipt = (
    items: unknown[] = [line()],
    overrides: Record<string, unknown> = {},
  ) => ({
    supplier_id: supplier,
    date: today(),
    paid: 0,
    payment_method: "Cash",
    reference: "DELIVERY-1",
    request_id: randomUUID(),
    items,
    ...overrides,
  });
  return { s: store, supplier, product, line, receipt };
}

describe("receive stock before creating catalog products", () => {
  it("creates two new products and one supplier invoice from an empty catalog", () => {
    const { s, supplier, product, line, receipt } = setup();
    expect(s.products()).toEqual([]);
    const result = s.dispatch(
      "purchase.receive",
      receipt([
        line({ product: product({ name: "Rice", barcode: "RECEIVE-RICE" }) }),
        line({
          product: product({ name: "Soap", barcode: "RECEIVE-SOAP" }),
          quantity: 5000,
          unit_cost: 2000,
        }),
      ]),
    );
    expect(result).toMatchObject({ total: 30000, paid: 0, unpaid: 30000 });
    expect(result.invoice).toMatch(/^PUR-/);
    expect(result.product_ids).toHaveLength(2);
    expect(new Set(result.product_ids).size).toBe(2);
    expect(s.one("SELECT COUNT(*) AS n FROM purchases").n).toBe(1);
    expect(
      s.all(
        "SELECT purchase_id,supplier_id,remaining,cost_remaining FROM product_batches ORDER BY id",
      ),
    ).toEqual([
      {
        purchase_id: result.purchase_id,
        supplier_id: supplier,
        remaining: 2000,
        cost_remaining: 20000,
      },
      {
        purchase_id: result.purchase_id,
        supplier_id: supplier,
        remaining: 5000,
        cost_remaining: 10000,
      },
    ]);
    expect(s.products().find((p) => p.name === "Soap")).toMatchObject({
      purchase_price: 2000,
      stock: 5000,
    });
    expect(
      s.one("SELECT balance FROM suppliers WHERE id=?", supplier).balance,
    ).toBe(30000);
    expect(s.all("SELECT type,reference FROM inventory_movements")).toEqual([
      { type: "purchase", reference: result.invoice },
      { type: "purchase", reference: result.invoice },
    ]);
    expect(s.one("SELECT COUNT(*) AS n FROM payments").n).toBe(0);
    expect(s.one("SELECT COUNT(*) AS n FROM loans").n).toBe(0);
    expect(s.one("SELECT COUNT(*) AS n FROM customers").n).toBe(0);
  });

  it.each([11000, 5000])(
    "mixes existing and new products with an immediate payment of %i",
    (paid) => {
      const { s, supplier, product, line, receipt } = setup();
      s.dispatch("cash.open", { opening: 1000000 });
      const existing = s.dispatch(
        "product.save",
        product({ name: "Existing item", barcode: "KEEP-CODE" }),
      );
      const result = s.dispatch(
        "purchase.receive",
        receipt(
          [
            {
              product_id: existing,
              quantity: 2000,
              unit_cost: 4000,
              expiry_date: null,
            },
            line({
              product: product({ name: "New item" }),
              quantity: 3000,
              unit_cost: 1000,
            }),
          ],
          { paid },
        ),
      );
      expect(result).toMatchObject({
        total: 11000,
        paid,
        unpaid: 11000 - paid,
      });
      expect(result.product_ids[0]).toBe(existing);
      expect(s.products().find((p) => p.id === existing)).toMatchObject({
        name: "Existing item",
        barcode: "KEEP-CODE",
        purchase_price: 4000,
        stock: 2000,
      });
      expect(
        s.one("SELECT balance FROM suppliers WHERE id=?", supplier).balance,
      ).toBe(11000 - paid);
      expect(
        s.all("SELECT kind,supplier_id,purchase_id,amount FROM payments"),
      ).toEqual([
        {
          kind: "purchase",
          supplier_id: supplier,
          purchase_id: result.purchase_id,
          amount: paid,
        },
      ]);
      expect(s.dispatch("cash").available).toBe(1000000 - paid);
    },
  );

  it("receives Chicken by kg with exact total costs including rounding remainders", () => {
    const { s, product, line, receipt } = setup();
    const category = s.one("SELECT id FROM categories WHERE name='Chicken'").id;
    const kilogram = s.one("SELECT id FROM units WHERE name='Kilogram'").id;
    for (const [quantity, total, rate] of [
      [20000, 1500000, 75000],
      [3000, 10000, 3333],
    ]) {
      const result = s.dispatch(
        "purchase.receive",
        receipt([
          line({
            product: product({
              name: `Chicken ${quantity}`,
              category_id: category,
              unit_id: kilogram,
              purchase_price: 0,
              selling_price: 100000,
            }),
            quantity,
            unit_cost: 0,
            total_cost: total,
          }),
        ]),
      );
      expect(result).toMatchObject({ total, unpaid: total });
      expect(
        s.products().find((p) => p.id === result.product_ids[0]),
      ).toMatchObject({
        unit: "Kilogram",
        stock: quantity,
        purchase_price: rate,
        selling_price: 100000,
      });
      expect(
        s.one(
          "SELECT remaining,unit_cost,cost_remaining FROM product_batches WHERE purchase_id=?",
          result.purchase_id,
        ),
      ).toEqual({
        remaining: quantity,
        unit_cost: rate,
        cost_remaining: total,
      });
    }
  });

  it("rolls back every staged product and stock row if any item or payment fails", () => {
    const { s, product, line, receipt } = setup();
    const beforeAudit = s.one("SELECT COUNT(*) AS n FROM audit_logs").n;
    const valid = receipt([line()], { paid: 10000 });
    const failedInputs = [
      { ...valid, supplier_id: 999999 },
      { ...valid, payment_method: "Unknown payment method" },
      { ...valid, paid: 20001 },
      valid, // Cash register is closed.
      receipt([
        line({ product: product({ barcode: "DUPLICATE" }) }),
        line({ product: product({ name: "Other", barcode: "DUPLICATE" }) }),
      ]),
      receipt([
        line(),
        line({
          product: product({ name: "Tracked item", expiry_tracking: true }),
        }),
      ]),
      receipt([
        line(),
        {
          product_id: 999999,
          quantity: 1000,
          unit_cost: 1000,
          expiry_date: null,
        },
      ]),
    ];
    for (const payload of failedInputs) {
      expect(() => s.dispatch("purchase.receive", payload)).toThrow();
      for (const table of [
        "products",
        "product_families",
        "brands",
        "purchases",
        "purchase_items",
        "product_batches",
        "inventory_movements",
        "payments",
        "cash_movements",
      ])
        expect(s.one(`SELECT COUNT(*) AS n FROM ${table}`).n, table).toBe(0);
      expect(s.one("SELECT COUNT(*) AS n FROM audit_logs").n).toBe(beforeAudit);
      expect(s.dispatch("suppliers")[0].balance).toBe(0);
    }
    s.dispatch("cash.open", { opening: 100000 });
    const saved = s.dispatch("purchase.receive", valid);
    expect(saved).toMatchObject({ total: 20000, paid: 10000, unpaid: 10000 });
    expect(s.products()).toHaveLength(1);
  });

  it("retries safely after restart and rejects conflicting or unrelated request ids", () => {
    const filename = join(
      mkdtempSync(join(tmpdir(), "saleem-receive-stock-")),
      "store.db",
    );
    const { s, product, line, receipt } = setup(filename);
    const input = receipt([
      line(),
      line({ product: product({ name: "Second product" }), quantity: 1000 }),
    ]);
    const first = s.dispatch("purchase.receive", input);
    expect(s.dispatch("purchase.receive", input)).toEqual(first);
    s.db.close();
    store = new StoreService(openDatabase(filename));
    store.dispatch("login", { username: "owner", password: "owner-password" });
    expect(store.dispatch("purchase.receive", input)).toEqual(first);
    expect(store.products()).toHaveLength(2);
    expect(store.one("SELECT COUNT(*) AS n FROM purchases").n).toBe(1);
    expect(() =>
      store!.dispatch("purchase.receive", { ...input, reference: "Different" }),
    ).toThrow("different details");
    const unrelatedId = randomUUID();
    store.dispatch("purchase.complete", {
      ...receipt(),
      request_id: unrelatedId,
      items: [
        {
          product_id: first.product_ids[0],
          quantity: 1000,
          unit_cost: 1000,
          expiry_date: null,
        },
      ],
    });
    expect(() =>
      store!.dispatch("purchase.receive", {
        ...input,
        request_id: unrelatedId,
      }),
    ).toThrow("different details");
    expect(store.one("SELECT COUNT(*) AS n FROM purchases").n).toBe(2);
  });

  it("validates product choice and forbids creation payloads with ids or opening stock", () => {
    const { s, product, line, receipt } = setup();
    for (const badLine of [
      { quantity: 1000, unit_cost: 1000, expiry_date: null },
      line({ product_id: 1 }),
      line({ product: product({ id: 1 }) }),
      line({
        product: product({
          opening_stock: {
            quantity: 1000,
            expiry_date: null,
            request_id: randomUUID(),
          },
        }),
      }),
      line({ quantity: 0 }),
    ])
      expect(() =>
        s.dispatch(
          "purchase.receive",
          receipt([badLine as ReturnType<typeof line>]),
        ),
      ).toThrow();
    expect(s.products()).toEqual([]);
    const category = s.one("SELECT id FROM categories WHERE name='Chicken'").id;
    expect(() =>
      s.dispatch(
        "purchase.receive",
        receipt([line({ product: product({ category_id: category }) })]),
      ),
    ).toThrow("must use Kilogram");
    s.dispatch("user.save", {
      name: "Counter cashier",
      username: "cashier",
      password: "cashier-password",
      role: "cashier",
    });
    s.dispatch("logout");
    s.dispatch("login", { username: "cashier", password: "cashier-password" });
    expect(() => s.dispatch("purchase.receive", receipt())).toThrow(
      /permission/i,
    );
  });
});
