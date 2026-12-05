import { afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { openDatabase } from "../electron/database";
import { StoreService } from "../electron/service";
import { chickenWeightForAmount } from "../shared/chicken";
import { rounded } from "../shared/validation";
import { receiptHTML } from "../electron/files";

describe("chicken weight and price", () => {
  it("calculates whole grams within the customer's budget", () => {
    expect(chickenWeightForAmount(100000, 150000)).toBe(666);
    expect(chickenWeightForAmount(112500, 150000)).toBe(750);
    for (const rate of [1, 3333, 125000, 150000, 99999999]) {
      for (const amount of [1, 99, 100000, 2500000]) {
        const weight = chickenWeightForAmount(amount, rate);
        if (!weight) continue;
        expect(rounded(rate, weight)).toBeLessThanOrEqual(amount);
        expect(BigInt(weight + 1) * BigInt(rate)).toBeGreaterThan(
          BigInt(amount) * 1000n,
        );
      }
    }
    for (const bad of [0, -1, NaN, Infinity, 1.5]) {
      expect(chickenWeightForAmount(10000, bad)).toBe(0);
      expect(chickenWeightForAmount(bad, 10000)).toBe(0);
    }
  });
});

describe("daily chicken inventory", () => {
  let store: StoreService | undefined;
  afterEach(() => store?.db.close());
  function setup() {
    store = new StoreService(openDatabase(":memory:"));
    store.dispatch("setup", {
      username: "owner",
      name: "Owner",
      password: "owner-password",
    });
    const category = store.one(
      "SELECT id FROM categories WHERE name='Chicken'",
    ).id;
    const unit = store.one("SELECT id FROM units WHERE name='Kilogram'").id;
    const product = store.dispatch("product.save", {
      name: "Fresh chicken",
      category_id: category,
      unit_id: unit,
      purchase_price: 0,
      selling_price: 150000,
      min_stock: 0,
      expiry_tracking: false,
    });
    const supplier = store.dispatch("supplier.save", {
      name: "Daily chicken supplier",
    });
    const purchase = (weight: number, cost: number) => ({
      supplier_id: supplier,
      date: new Date().toLocaleDateString("en-CA"),
      paid: 0,
      payment_method: "Cash",
      request_id: randomUUID(),
      items: [
        {
          product_id: product,
          quantity: weight,
          unit_cost: 0,
          total_cost: cost,
          expiry_date: null,
        },
      ],
    });
    const sell = (quantity: number) =>
      store!.dispatch("sale.complete", {
        items: [
          { product_id: product, quantity, unit_price: 150000, discount: 0 },
        ],
        received: rounded(150000, quantity),
        payment_method: "Bank transfer",
        request_id: randomUUID(),
      });
    // Use a configured noncash method to test without changing a cash register.
    store.run(
      "UPDATE settings SET value=? WHERE key='payment_methods'",
      JSON.stringify(["Cash", "Bank transfer"]),
    );
    return { s: store, product, supplier, purchase, sell };
  }
  it("receives 20 kg for PKR 15,000 and calculates PKR 750 per kg without changing the selling rate", () => {
    const { s, product, supplier, purchase, sell } = setup();
    const payload = purchase(20000, 1500000);
    const id = s.dispatch("purchase.complete", payload);
    expect(s.dispatch("purchase.complete", payload)).toBe(id);
    expect(s.products().find((p) => p.id === product)).toMatchObject({
      stock: 20000,
      purchase_price: 75000,
      selling_price: 150000,
    });
    expect(
      s.one("SELECT balance FROM suppliers WHERE id=?", supplier).balance,
    ).toBe(1500000);
    const sale = sell(750);
    expect(sale).toMatchObject({ total: 112500, cost: 56250 });
    expect(receiptHTML(sale)).toContain("0.75 kg &times; 1,500.00");
    expect(s.products().find((p) => p.id === product)?.stock).toBe(19250);
    expect(
      s.one("SELECT SUM(cost_remaining) AS cost FROM product_batches").cost,
    ).toBe(1443750);
    expect(s.dispatch("purchase.detail", id).items[0]).toMatchObject({
      quantity: 20000,
      unit_cost: 75000,
      total: 1500000,
    });
  });
  it.each([
    { quantity: 20000, total: 1500000, rate: 75000 },
    { quantity: 3000, total: 10000, rate: 3333 },
  ])(
    "records exact opening chicken cost and kilograms (total: $total, quantity: $quantity)",
    ({ quantity, total, rate }) => {
      const { s, product } = setup();
      const original = s.products().find((p) => p.id === product)!;
      const payload = {
        name: "Opening chicken",
        category_id: original.category_id,
        unit_id: original.unit_id,
        purchase_price: 1,
        selling_price: 150000,
        min_stock: 0,
        expiry_tracking: false,
        opening_stock: {
          quantity,
          total_cost: total,
          expiry_date: null,
          request_id: randomUUID(),
        },
      };
      const id = s.dispatch("product.save", payload);
      expect(s.dispatch("product.save", payload)).toBe(id);
      expect(s.products().find((p) => p.id === id)).toMatchObject({
        unit: "Kilogram",
        purchase_price: rate,
        selling_price: 150000,
        stock: quantity,
      });
      expect(
        s.one(
          "SELECT received,remaining,unit_cost,cost_remaining FROM product_batches WHERE product_id=?",
          id,
        ),
      ).toEqual({
        received: quantity,
        remaining: quantity,
        unit_cost: rate,
        cost_remaining: total,
      });
      expect(
        s.one(
          "SELECT COUNT(*) AS n,SUM(cost_change) AS cost FROM inventory_movements WHERE product_id=? AND type='opening'",
          id,
        ),
      ).toEqual({ n: 1, cost: total });
      for (const table of ["purchases", "payments", "cash_movements"])
        expect(s.one(`SELECT COUNT(*) AS n FROM ${table}`).n).toBe(0);
      const sellOpening = (weight: number) =>
        s.dispatch("sale.complete", {
          items: [
            {
              product_id: id,
              quantity: weight,
              unit_price: 150000,
              discount: 0,
            },
          ],
          received: rounded(150000, weight),
          payment_method: "Bank transfer",
          request_id: randomUUID(),
        });
      const first = sellOpening(1000);
      const rest = sellOpening(quantity - 1000);
      expect(first.cost + rest.cost).toBe(total);
      expect(
        s.one(
          "SELECT remaining,cost_remaining FROM product_batches WHERE product_id=?",
          id,
        ),
      ).toEqual({ remaining: 0, cost_remaining: 0 });
    },
  );
  it("rejects invalid opening totals and non-kg chicken without changing existing stock units", () => {
    const { s, product, purchase } = setup();
    const original = s.products().find((p) => p.id === product)!;
    const piece = s.one("SELECT id FROM units WHERE name='Piece'").id;
    const otherCategory = s.one(
      "SELECT id FROM categories WHERE name='Other Products'",
    ).id;
    const details = {
      name: "Opening chicken",
      category_id: original.category_id,
      unit_id: original.unit_id,
      purchase_price: 0,
      selling_price: 150000,
      min_stock: 0,
      expiry_tracking: false,
      opening_stock: {
        quantity: 20000,
        total_cost: 1500000,
        expiry_date: null,
        request_id: randomUUID(),
      },
    };
    expect(() =>
      s.dispatch("product.save", { ...details, unit_id: piece }),
    ).toThrow("Chicken products must use Kilogram");
    expect(() =>
      s.dispatch("product.save", { ...details, category_id: otherCategory }),
    ).toThrow("requires a Chicken product sold by Kilogram");
    for (const total_cost of [-1, 1.5, Number.NaN, 100_000_000_001])
      expect(() =>
        s.dispatch("product.save", {
          ...details,
          opening_stock: { ...details.opening_stock, total_cost },
        }),
      ).toThrow();
    expect(() =>
      s.dispatch("product.save", {
        ...details,
        opening_stock: { ...details.opening_stock, quantity: 0 },
      }),
    ).toThrow();
    expect(s.one("SELECT COUNT(*) AS n FROM products").n).toBe(1);
    expect(s.one("SELECT COUNT(*) AS n FROM product_batches").n).toBe(0);
    s.dispatch("purchase.complete", purchase(20000, 1500000));
    expect(() =>
      s.dispatch("product.save", {
        ...details,
        id: product,
        unit_id: piece,
        opening_stock: undefined,
      }),
    ).toThrow("Chicken products must use Kilogram");
    expect(s.products().find((p) => p.id === product)).toMatchObject({
      unit: "Kilogram",
      stock: 20000,
      purchase_price: 75000,
    });
    // Historical stock expressed in another unit cannot be reinterpreted as kg.
    s.run("UPDATE products SET unit_id=? WHERE id=?", piece, product);
    expect(() =>
      s.dispatch("product.save", {
        ...details,
        id: product,
        opening_stock: undefined,
      }),
    ).toThrow("stock history must keep its selling unit");
    expect(
      s.one("SELECT unit_id FROM products WHERE id=?", product).unit_id,
    ).toBe(piece);
    const nonKgPurchase = purchase(1000, 10000);
    const { total_cost, ...rateOnly } = nonKgPurchase.items[0];
    expect(() =>
      s.dispatch("purchase.complete", { ...nonKgPurchase, items: [rateOnly] }),
    ).toThrow("sold by Kilogram");
    expect(s.one("SELECT COUNT(*) AS n FROM purchases").n).toBe(1);
  });
  it("retains exact invoice and stock cost when the cost per kg has a rounding remainder", () => {
    const { s, purchase, sell } = setup();
    const id = s.dispatch("purchase.complete", purchase(3000, 10000));
    expect(s.one("SELECT total FROM purchases WHERE id=?", id).total).toBe(
      10000,
    );
    expect(s.one("SELECT unit_cost,total FROM purchase_items")).toEqual({
      unit_cost: 3333,
      total: 10000,
    });
    const first = sell(1000);
    const rest = sell(2000);
    expect(first.cost + rest.cost).toBe(10000);
    expect(
      s.one("SELECT SUM(cost_remaining) AS cost FROM product_batches").cost,
    ).toBe(0);
  });
  it("keeps daily batch costs and rejects stock overselling and invalid total entries", () => {
    const { s, product, purchase, sell } = setup();
    s.dispatch("purchase.complete", purchase(2000, 100000));
    s.dispatch("purchase.complete", purchase(2000, 200000));
    expect(sell(3000).cost).toBe(200000);
    expect(() => sell(1001)).toThrow();
    expect(s.products().find((p) => p.id === product)?.stock).toBe(1000);
    const bad = purchase(1000, -100);
    expect(() => s.dispatch("purchase.complete", bad)).toThrow();
    const overpaid = { ...purchase(1000, 10000), paid: 10001 };
    expect(() => s.dispatch("purchase.complete", overpaid)).toThrow(
      "Paid amount exceeds purchase total",
    );
    s.run(
      "UPDATE products SET unit_id=(SELECT id FROM units WHERE name='Piece') WHERE id=?",
      product,
    );
    expect(() =>
      s.dispatch("purchase.complete", purchase(1000, 10000)),
    ).toThrow("sold by Kilogram");
    expect(s.one("SELECT COUNT(*) AS n FROM purchases").n).toBe(2);
  });
});
