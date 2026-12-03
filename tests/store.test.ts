import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { openDatabase } from "../electron/database";
import { StoreService, verifyPassword } from "../electron/service";
import type { Row } from "../shared/types";
let s: StoreService;
const iso = (days = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
beforeEach(() => {
  s = new StoreService(openDatabase(":memory:"));
  s.dispatch("setup", {
    username: "admin",
    name: "Store owner",
    password: "secure-password",
  });
  s.dispatch("cash.open", { opening: 10000000 });
});
afterEach(() => s.db.close());
function product(expiry = true) {
  return s.dispatch("product.save", {
    name: "Milk",
    barcode: "8961000012345",
    category_id: 2,
    brand: "Local Dairy",
    unit_id: 6,
    purchase_price: 15000,
    selling_price: 20000,
    min_stock: 2000,
    expiry_tracking: expiry,
  });
}
function supplier() {
  return s.dispatch("supplier.save", {
    name: "Dairy supplier",
    opening_balance: 0,
  });
}
function receive(
  product_id: number,
  supplier_id: number,
  qty = 10000,
  cost = 15000,
  expiry: string | null = iso(7),
) {
  return s.dispatch("purchase.complete", {
    supplier_id,
    date: iso(),
    paid: 0,
    payment_method: "Cash",
    items: [
      {
        product_id,
        quantity: qty,
        unit_cost: cost,
        batch_number: randomUUID(),
        expiry_date: expiry,
      },
    ],
    request_id: randomUUID(),
  });
}
function sell(product_id: number, qty = 1000, extra: Row = {}) {
  return s.dispatch("sale.complete", {
    items: [{ product_id, quantity: qty, unit_price: 20000, discount: 0 }],
    discount: 0,
    received: 100000,
    payment_method: "Cash",
    request_id: randomUUID(),
    ...extra,
  });
}
function financeToken() {
  if (!s.financeStatus().configured)
    s.setFinancePassword({
      administrator_password: "secure-password",
      privacy_password: "private-finances-123",
    });
  return s.unlockFinance({ password: "private-finances-123" }).token;
}
function privateProfit() {
  const token = financeToken();
  try {
    return s.financeSummary({ token, period: "daily", date: iso() });
  } finally {
    s.dispatch("finance.lock", { token });
  }
}
describe("phases 1–3: migrations, authentication and permissions", () => {
  it("initializes every required table and genuine empty statistics", () => {
    expect(
      s.all("SELECT name FROM sqlite_master WHERE type='table'").length,
    ).toBeGreaterThanOrEqual(26);
    expect(s.dashboard().sales).toBe(0);
    expect(s.dashboard().products).toBe(0);
    expect(s.db.pragma("foreign_keys", { simple: true })).toBe(1);
    expect(s.settings().address).toBe("");
    const names = s
      .dispatch("catalog")
      .categories.map((category: Row) => category.name);
    expect(names).toContain("Drinks");
    expect(names).not.toContain("Grocery Items");
    expect(names).not.toContain("Beverages");
  });
  it("hashes credentials, rejects wrong passwords and requires login", () => {
    const row = s.one("SELECT * FROM users");
    expect(row.password_hash).not.toContain("secure-password");
    expect(verifyPassword("secure-password", row.password_hash)).toBe(true);
    s.dispatch("logout");
    expect(() =>
      s.dispatch("login", { username: "admin", password: "wrong" }),
    ).toThrow();
    expect(() => s.dispatch("products")).toThrow("sign in");
    s.dispatch("login", { username: "admin", password: "secure-password" });
    expect(s.user?.role).toBe("admin");
  });
  it("enforces cashier permissions and disabled accounts", () => {
    s.dispatch("user.save", {
      username: "cashier",
      name: "Cashier",
      password: "cashier-password",
      role: "cashier",
    });
    s.dispatch("login", { username: "cashier", password: "cashier-password" });
    expect(() => product()).toThrow("Administrator");
    expect(() => s.dispatch("dashboard")).toThrow("Administrator");
    expect(s.dispatch("catalog").products).toHaveLength(0);
    s.run("UPDATE users SET active=0 WHERE username=?", "cashier");
    expect(() => s.dispatch("cash")).toThrow("disabled");
  });
});
describe("phases 4–12: catalog, billing, purchases, batches and FEFO", () => {
  it("requires received stock before selling and keeps purchases from different companies separate", () => {
    const milk = product(false);
    const soap = s.dispatch("product.save", {
      name: "Soap",
      barcode: "SOAP-01",
      category_id: 2,
      unit_id: 1,
      purchase_price: 6000,
      selling_price: 10000,
      min_stock: 0,
      expiry_tracking: false,
    });
    expect(s.products().every((p) => p.stock === 0)).toBe(true);
    expect(s.dashboard().stocked_products).toBe(0);
    expect(() => sell(milk)).toThrow("Insufficient eligible stock");
    expect(s.all("SELECT * FROM sales")).toHaveLength(0);
    expect(s.all("SELECT * FROM inventory_movements")).toHaveLength(0);
    const dairy = s.dispatch("supplier.save", {
      name: "First supplier company",
    });
    const wholesale = s.dispatch("supplier.save", {
      name: "Second supplier company",
    });
    const purchase = {
      supplier_id: dairy,
      date: iso(),
      paid: 20000,
      payment_method: "Cash",
      reference: "COMPANY-A-101",
      items: [
        {
          product_id: milk,
          quantity: 4000,
          unit_cost: 15000,
          batch_number: "A-MILK",
          expiry_date: null,
        },
        {
          product_id: soap,
          quantity: 10000,
          unit_cost: 6000,
          batch_number: "A-SOAP",
          expiry_date: null,
        },
      ],
      request_id: randomUUID(),
    };
    const id = s.dispatch("purchase.complete", purchase);
    expect(s.dispatch("purchase.complete", purchase)).toBe(id);
    receive(milk, wholesale, 3000, 17000, null);
    const detail = s.dispatch("purchase.detail", id);
    expect(detail).toMatchObject({
      supplier: "First supplier company",
      total: 120000,
      paid: 20000,
    });
    expect(detail.items.map((i: Row) => i.product)).toEqual(["Milk", "Soap"]);
    expect(detail.items.every((i: Row) => typeof i.unit === "string")).toBe(
      true,
    );
    expect(
      s
        .batches()
        .filter((b) => b.product_id === milk)
        .map((b) => b.supplier_id),
    ).toEqual([dairy, wholesale]);
    expect(s.dashboard().stocked_products).toBe(2);
    const sale = s.dispatch("sale.complete", {
      items: [
        { product_id: milk, quantity: 5000, unit_price: 20000 },
        { product_id: soap, quantity: 2000, unit_price: 10000 },
      ],
      received: 120000,
      payment_method: "Cash",
      request_id: randomUUID(),
    });
    expect(sale).toMatchObject({ total: 120000, paid: 120000, cost: 89000 });
    expect(s.products().find((p) => p.id === milk)?.sellable_stock).toBe(2000);
    expect(s.products().find((p) => p.id === soap)?.sellable_stock).toBe(8000);
    expect(
      s.one("SELECT balance FROM suppliers WHERE id=?", dairy).balance,
    ).toBe(100000);
    expect(
      s.one("SELECT balance FROM suppliers WHERE id=?", wholesale).balance,
    ).toBe(51000);
    expect(s.cashStatus().available).toBe(10100000);
    expect(s.all("SELECT * FROM inventory_movements")).toHaveLength(6);
    expect(() =>
      s.dispatch("sale.complete", {
        items: [
          { product_id: soap, quantity: 1000, unit_price: 10000 },
          { product_id: milk, quantity: 3000, unit_price: 20000 },
        ],
        received: 70000,
        payment_method: "Cash",
        request_id: randomUUID(),
      }),
    ).toThrow("Insufficient eligible stock");
    expect(s.all("SELECT * FROM sales")).toHaveLength(1);
    expect(s.products().find((p) => p.id === soap)?.sellable_stock).toBe(8000);
    expect(s.all("SELECT * FROM inventory_movements")).toHaveLength(6);
  });
  it("preserves unique barcodes and rejects invalid product edits atomically", () => {
    const p = product();
    expect(s.products()[0].barcode).toBe("8961000012345");
    expect(() =>
      s.saveProduct({
        name: "Duplicate",
        barcode: "8961000012345",
        category_id: 2,
        unit_id: 1,
        purchase_price: 0,
        selling_price: 0,
        min_stock: 0,
        expiry_tracking: false,
      }),
    ).toThrow();
    expect(s.products()).toHaveLength(1);
    expect(s.products()[0].id).toBe(p);
  });
  it("preserves leading zeros in inventory barcodes and rolls back conflicting edits, including archived codes", () => {
    const first = product(false);
    const payload = {
      name: "Soap",
      barcode: " 0012345678905 ",
      category_id: 2,
      unit_id: 1,
      purchase_price: 3000,
      selling_price: 5000,
      min_stock: 0,
      expiry_tracking: false,
      opening_stock: {
        quantity: 3000,
        expiry_date: null,
        request_id: randomUUID(),
      },
    };
    const second = s.saveProduct(payload);
    const before = s.products().find((p) => p.id === second);
    expect(before?.barcode).toBe("0012345678905");
    const inventory = s.dispatch("inventory");
    expect(
      inventory.batches.find((b: Row) => b.product_id === second).barcode,
    ).toBe("0012345678905");
    expect(
      inventory.movements.find((m: Row) => m.product_id === second).barcode,
    ).toBe("0012345678905");
    s.run("UPDATE products SET active=0 WHERE id=?", first);
    expect(() =>
      s.saveProduct({
        ...payload,
        id: second,
        opening_stock: undefined,
        name: "Changed soap",
        barcode: " 8961000012345 ",
      }),
    ).toThrow("This barcode is already assigned to Milk");
    expect(s.products().find((p) => p.id === second)).toEqual(before);
    expect(s.one("SELECT COUNT(*) AS n FROM barcodes").n).toBe(2);
  });
  it("keeps a saved barcode when changing product details and only changes or clears it explicitly", () => {
    const id = product(false);
    const details = {
      id,
      name: "Updated milk",
      category_id: 2,
      unit_id: 6,
      purchase_price: 15000,
      selling_price: 22500,
      min_stock: 2000,
      expiry_tracking: false,
    };
    s.saveProduct(details);
    expect(s.products().find((p) => p.id === id)).toMatchObject({
      barcode: "8961000012345",
      selling_price: 22500,
    });
    s.saveProduct({ ...details, barcode: " 0012345678905 " });
    expect(s.products().find((p) => p.id === id)?.barcode).toBe(
      "0012345678905",
    );
    expect(
      s.one("SELECT 1 FROM barcodes WHERE code='8961000012345'"),
    ).toBeUndefined();
    s.saveProduct({ ...details, barcode: "" });
    expect(s.products().find((p) => p.id === id)?.barcode).toBe("");
  });
  it("receives purchases, tracks supplier credit and every stock movement", () => {
    const p = product(),
      v = supplier();
    const purchaseId = receive(p, v, 2500);
    expect(s.dispatch("purchase.detail", purchaseId).items[0].product).toBe(
      "Milk",
    );
    expect(s.products()[0].stock).toBe(2500);
    expect(s.one("SELECT balance FROM suppliers").balance).toBe(37500);
    expect(s.one("SELECT COUNT(*) AS n FROM inventory_movements").n).toBe(1);
  });
  it("allocates earliest valid expiry first and uses historical batch costs", () => {
    const p = product(),
      v = supplier();
    receive(p, v, 1000, 14000, iso(10));
    receive(p, v, 1000, 16000, iso(3));
    s.run("UPDATE products SET purchase_price=99000 WHERE id=?", p);
    const sale = sell(p, 1500);
    expect(sale.cost).toBe(23000);
    expect(sale.total).toBe(30000);
    expect(
      s
        .all("SELECT * FROM product_batches ORDER BY id")
        .map((b) => b.remaining),
    ).toEqual([500, 0]);
    expect(privateProfit().gross_profit).toBe(7000);
  });
  it("blocks expired batches and rolls back an entire failed sale", () => {
    const p = product(),
      v = supplier();
    receive(p, v);
    s.run("UPDATE product_batches SET expiry_date=?", iso(-1));
    expect(() => sell(p)).toThrow("Insufficient");
    expect(s.one("SELECT COUNT(*) AS n FROM sales").n).toBe(0);
    expect(s.products()[0].stock).toBe(10000);
  });
  it("supports fractional quantities, invoice discounts and idempotent sale retries", () => {
    const p = product(),
      v = supplier();
    receive(p, v);
    const request_id = randomUUID();
    const a = sell(p, 1250, { discount: 125, request_id });
    const b = sell(p, 1250, { discount: 125, request_id });
    expect(a.id).toBe(b.id);
    expect(a.total).toBe(24875);
    expect(s.products()[0].stock).toBe(8750);
    expect(s.one("SELECT SUM(total) AS total FROM sale_items").total).toBe(
      a.total,
    );
  });
  it("rolls back cash purchases when no cash session is open", () => {
    const p = product(),
      v = supplier();
    s.dispatch("cash.close", { closing: 10000000 });
    expect(() =>
      s.dispatch("purchase.complete", {
        supplier_id: v,
        date: iso(),
        paid: 100,
        payment_method: "Cash",
        items: [
          {
            product_id: p,
            quantity: 1000,
            unit_cost: 100,
            batch_number: "B1",
            expiry_date: iso(5),
          },
        ],
        request_id: randomUUID(),
      }),
    ).toThrow("Open the cash register");
    expect(s.one("SELECT COUNT(*) AS n FROM purchases").n).toBe(0);
    expect(s.products()[0].stock).toBe(0);
  });
});
describe("phases 13–17: adjustments, ledgers, refunds, expenses and reports", () => {
  it("reconciles a mixed supermarket trading day across stock, exact costs, party balances and cash", () => {
    const entries = [
      ["Milk", 6, 18000, 22000, true],
      ["Sugar", 4, 15000, 17000, false],
      ["Rice", 4, 32000, 38000, false],
      ["Chips", 2, 3500, 5000, false],
      ["Juice", 6, 14000, 18000, true],
      ["Frozen peas", 2, 24000, 29000, true],
      ["Bread", 1, 9000, 12000, true],
      ["Soap", 1, 11000, 15000, false],
      ["Detergent", 2, 28000, 33000, false],
      ["Mithai", 4, 70000, 90000, true],
    ] as const;
    const vendor = supplier();
    const customer = s.dispatch("customer.save", {
      name: "Regular customer",
      opening_balance: 12000,
    });
    const categories = s.dispatch("catalog").categories;
    const products = entries.map(([name, unit, cost, price, expires], i) => {
      const id = s.saveProduct({
        name,
        barcode: `SSS-${i}`,
        category_id: categories[i % categories.length].id,
        unit_id: unit,
        purchase_price: cost,
        selling_price: price,
        min_stock: 1000,
        expiry_tracking: expires,
      });
      receive(id, vendor, 50000, cost, expires ? iso(7) : null);
      return { id, price };
    });
    const sale = (
      lines: [number, number][],
      received: number,
      method: string,
      credit = false,
    ) =>
      s.dispatch("sale.complete", {
        items: lines.map(([i, quantity]) => ({
          product_id: products[i].id,
          quantity,
          unit_price: products[i].price,
          discount: 0,
        })),
        discount: 0,
        received,
        payment_method: method,
        customer_id: credit ? customer : null,
        request_id: randomUUID(),
      });
    const first = sale(
      [
        [0, 2000],
        [1, 1250],
        [2, 2500],
      ],
      200000,
      "Cash",
    );
    sale(
      [
        [3, 3000],
        [4, 2000],
        [7, 1000],
      ],
      0,
      "Bank Transfer",
      true,
    );
    sale(
      [
        [5, 2000],
        [6, 1000],
        [8, 1000],
        [9, 750],
      ],
      170500,
      "Bank Transfer",
    );
    s.dispatch("return.complete", {
      sale_id: first.id,
      items: [
        { sale_item_id: first.items[0].id, quantity: 1000, restock: false },
      ],
      payment_method: "Cash",
      reason: "Unopened dairy return",
    });
    const returned = s.batches().find((b) => b.status === "quarantine")!;
    s.dispatch("inventory.approve", {
      id: returned.id,
      note: "Inspected seal, temperature and expiry",
    });
    const soap = s.batches().find((b) => b.product_id === products[7].id)!;
    s.dispatch("inventory.adjust", {
      batch_id: soap.id,
      quantity: -1000,
      reason: "damage",
      note: "Damaged packaging",
    });
    s.dispatch("payment.record", {
      kind: "customer",
      party_id: customer,
      amount: 5000,
      payment_method: "Cash",
    });
    s.dispatch("payment.record", {
      kind: "supplier",
      party_id: vendor,
      amount: 100000,
      payment_method: "Cash",
    });
    s.dispatch("expense.save", {
      category: "Transportation",
      amount: 12500,
      date: iso(),
      payment_method: "Cash",
      description: "Stock delivery",
    });
    for (const batch of s.batches()) {
      const movements = s.one(
        "SELECT COALESCE(SUM(quantity),0) AS quantity,COALESCE(SUM(cost_change),0) AS cost FROM inventory_movements WHERE batch_id=?",
        batch.id,
      );
      expect(movements.quantity).toBe(batch.remaining);
      expect(movements.cost).toBe(batch.cost_remaining);
    }
    expect(
      s.one("SELECT balance FROM customers WHERE id=?", customer).balance,
    ).toBe(73000);
    expect(
      s.one("SELECT balance FROM suppliers WHERE id=?", vendor).balance,
    ).toBe(
      s.one("SELECT SUM(total-paid) AS total FROM purchases").total - 100000,
    );
    expect(s.cashStatus().available).toBe(
      10000000 + first.total - 22000 + 5000 - 100000 - 12500,
    );
    expect(s.db.pragma("foreign_key_check")).toEqual([]);
    expect(s.db.pragma("integrity_check", { simple: true })).toBe("ok");
  });
  it("preserves the exact batch cost across many fractional sales and subsequent returns", () => {
    const p = product(),
      v = supplier();
    receive(p, v, 6, 11111);
    const sold = Array.from({ length: 6 }, () => sell(p, 1));
    expect(sold.reduce((sum, sale) => sum + sale.cost, 0)).toBe(67);
    expect(s.batches()[0].cost_remaining).toBe(0);
    const first = sold[0];
    s.dispatch("return.complete", {
      sale_id: first.id,
      items: [{ sale_item_id: first.items[0].id, quantity: 1, restock: true }],
      payment_method: "Cash",
      reason: "Inspected return",
    });
    expect(sell(p, 1).cost).toBe(first.cost);
    expect(
      s.one("SELECT SUM(cost_change) AS total FROM inventory_movements").total,
    ).toBe(0);
  });
  it("net product, category and cashier reports account for returns", () => {
    const p = product(),
      v = supplier();
    receive(p, v);
    const sale = sell(p, 2000);
    s.dispatch("return.complete", {
      sale_id: sale.id,
      items: [
        { sale_item_id: sale.items[0].id, quantity: 1000, restock: false },
      ],
      payment_method: "Cash",
      reason: "Customer return",
    });
    for (const type of ["product-sales", "category-sales", "cashier-sales"]) {
      const row = s.report({
        type,
        from: iso(),
        to: iso(),
        finance_token: financeToken(),
      })[0];
      expect(row.quantity).toBe(1000);
      expect(row.revenue).toBe(20000);
      expect(row.cost).toBe(15000);
    }
  });
  it("persists tender and change for accurate receipt reprints", () => {
    const p = product(),
      v = supplier();
    receive(p, v);
    const sale = sell(p, 1000, { received: 25000 });
    expect(s.saleDetail(sale.id).received).toBe(25000);
    expect(s.saleDetail(sale.id).change_due).toBe(5000);
  });
  it("records customer credit, partial payments, supplier payments and cash correctly", () => {
    const p = product(),
      v = supplier();
    receive(p, v);
    const c = s.dispatch("customer.save", { name: "A customer" });
    sell(p, 1000, { customer_id: c, received: 5000 });
    expect(s.one("SELECT balance FROM customers").balance).toBe(15000);
    s.dispatch("payment.record", {
      kind: "customer",
      party_id: c,
      amount: 3000,
      payment_method: "Cash",
    });
    s.dispatch("payment.record", {
      kind: "supplier",
      party_id: v,
      amount: 20000,
      payment_method: "Cash",
    });
    expect(s.one("SELECT balance FROM customers").balance).toBe(12000);
    expect(s.cashStatus().available).toBe(9988000);
  });
  it("quarantines returned perishables until inspected and prevents excess returns", () => {
    const p = product(),
      v = supplier();
    receive(p, v);
    const sale = sell(p, 2000);
    s.dispatch("return.complete", {
      sale_id: sale.id,
      items: [
        { sale_item_id: sale.items[0].id, quantity: 1000, restock: false },
      ],
      payment_method: "Cash",
      reason: "Customer returned unopened goods",
    });
    expect(s.batches().find((b) => b.status === "quarantine")?.remaining).toBe(
      1000,
    );
    expect(s.products()[0].sellable_stock).toBe(8000);
    const quarantine = s.batches().find((b) => b.status === "quarantine")!;
    s.dispatch("inventory.approve", {
      id: quarantine.id,
      note: "Inspected sealed and chilled",
    });
    expect(s.products()[0].sellable_stock).toBe(9000);
    expect(() =>
      s.dispatch("return.complete", {
        sale_id: sale.id,
        items: [
          { sale_item_id: sale.items[0].id, quantity: 2000, restock: false },
        ],
        payment_method: "Cash",
        reason: "Return",
      }),
    ).toThrow("exceeds");
  });
  it("allocates partial return rounding cumulatively so full refunds match the invoice", () => {
    const p = product(),
      v = supplier();
    receive(p, v);
    const sale = sell(p, 3000, { discount: 1 });
    for (let n = 0; n < 3; n++)
      s.dispatch("return.complete", {
        sale_id: sale.id,
        items: [
          { sale_item_id: sale.items[0].id, quantity: 1000, restock: false },
        ],
        payment_method: "Cash",
        reason: "Partial return",
      });
    expect(s.one("SELECT SUM(total) AS total FROM sale_returns").total).toBe(
      sale.total,
    );
    expect(s.dashboard().sales).toBe(0);
    expect(privateProfit().gross_profit).toBe(0);
  });
  it("records damage, adjusts valuation, expenses, net profit and audited voids", () => {
    const p = product(),
      v = supplier();
    receive(p, v);
    sell(p);
    const batch = s.batches()[0];
    s.dispatch("inventory.adjust", {
      batch_id: batch.id,
      quantity: -1000,
      reason: "damage",
      note: "Bottle damaged",
    });
    s.dispatch("expense.save", {
      category: "Electricity",
      amount: 1000,
      date: iso(),
      payment_method: "Cash",
    });
    const report = privateProfit();
    expect(report.gross_profit).toBe(5000);
    expect(report.stock_loss).toBe(15000);
    expect(report.net_profit).toBe(-11000);
    s.dispatch("expense.void", 1);
    expect(s.one("SELECT voided FROM expenses").voided).toBe(1);
    expect(
      s.one(
        "SELECT COUNT(*) AS n FROM audit_logs WHERE action='expense_voided'",
      ).n,
    ).toBe(1);
  });
  it("closes the cash register with a recorded difference", () => {
    s.dispatch("cash.close", { closing: 9999000 });
    expect(s.cashStatus().history[0].difference).toBe(-1000);
    expect(s.cashStatus().session).toBeNull();
  });
  it("holds and resumes bills without modifying stock", () => {
    const p = product();
    s.dispatch("held.save", {
      label: "Waiting customer",
      items: [
        { product_id: p, quantity: 1000, unit_price: 20000, discount: 0 },
      ],
      discount: 0,
      customer_id: null,
    });
    expect(s.dispatch("held.list")[0].data.items[0].quantity).toBe(1000);
    expect(s.products()[0].stock).toBe(0);
  });
});
