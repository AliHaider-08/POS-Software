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
  it("receives 20 kg for PKR 25,000 and sells by weight without changing the selling rate", () => {
    const { s, product, supplier, purchase, sell } = setup();
    const payload = purchase(20000, 2500000);
    const id = s.dispatch("purchase.complete", payload);
    expect(s.dispatch("purchase.complete", payload)).toBe(id);
    expect(s.products().find((p) => p.id === product)).toMatchObject({
      stock: 20000,
      purchase_price: 125000,
      selling_price: 150000,
    });
    expect(
      s.one("SELECT balance FROM suppliers WHERE id=?", supplier).balance,
    ).toBe(2500000);
    const sale = sell(750);
    expect(sale).toMatchObject({ total: 112500, cost: 93750 });
    expect(receiptHTML(sale)).toContain("0.75 kg &times; 1,500.00");
    expect(s.products().find((p) => p.id === product)?.stock).toBe(19250);
    expect(
      s.one("SELECT SUM(cost_remaining) AS cost FROM product_batches").cost,
    ).toBe(2406250);
    expect(s.dispatch("purchase.detail", id).items[0]).toMatchObject({
      quantity: 20000,
      unit_cost: 125000,
      total: 2500000,
    });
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
