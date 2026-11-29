import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { openDatabase } from "../electron/database";
import { StoreService } from "../electron/service";
import type { Row } from "../shared/types";
let s: StoreService;
const today = () => new Date().toLocaleDateString("en-CA");
beforeEach(() => {
  s = new StoreService(openDatabase(":memory:"));
  s.dispatch("setup", {
    name: "Owner",
    username: "owner",
    password: "owner-password",
  });
  s.dispatch("cash.open", { opening: 1000000 });
});
afterEach(() => s.db.close());
const customer = (extra: Row = {}) =>
  s.dispatch("customer.save", {
    name: "Ali",
    phone: "03001234567",
    monthly_income: 1200000,
    opening_balance: 0,
    opening_balance_date: "2024-01-01",
    ...extra,
  });
const entry = (
  id: number,
  date = "2024-01-02",
  amount = 50000,
  extra: Row = {},
) =>
  s.dispatch("khata.entry", {
    customer_id: id,
    amount,
    date,
    description: "Milk and groceries",
    request_id: randomUUID(),
    ...extra,
  });
const collect = (
  id: number,
  amount: number,
  date = "2024-01-04",
  extra: Row = {},
) =>
  s.dispatch("khata.collect", {
    customer_id: id,
    amount,
    date,
    payment_method: "Cash",
    request_id: randomUUID(),
    ...extra,
  });
const loan = (
  id: number,
  amount = 30000,
  date = "2024-01-02",
  extra: Row = {},
) =>
  s.dispatch("loan.create", {
    customer_id: id,
    direction: "given",
    name: "Snapshot",
    amount,
    date,
    payment_method: "Cash",
    request_id: randomUUID(),
    ...extra,
  });
const detail = (id: number, month = "2024-01") =>
  s.dispatch("khata.detail", { customer_id: id, month });
function stock() {
  const product = s.dispatch("product.save", {
    name: "Milk",
    category_id: 2,
    unit_id: 1,
    purchase_price: 15000,
    selling_price: 20000,
    min_stock: 0,
    expiry_tracking: false,
  });
  const supplier = s.dispatch("supplier.save", { name: "Supplier" });
  s.dispatch("purchase.complete", {
    supplier_id: supplier,
    date: today(),
    paid: 0,
    payment_method: "Cash",
    items: [
      {
        product_id: product,
        quantity: 100000,
        unit_cost: 15000,
        batch_number: "MILK",
        expiry_date: null,
      },
    ],
    request_id: randomUUID(),
  });
  return product;
}
function sale(
  customer_id: number,
  product_id: number,
  date: string,
  quantity = 1000,
  received = 0,
) {
  const sale = s.dispatch("sale.complete", {
    customer_id,
    items: [{ product_id, quantity, unit_price: 20000, discount: 0 }],
    received,
    payment_method: "Cash",
    request_id: randomUUID(),
  });
  s.run(
    "UPDATE sales SET created_at=? WHERE id=?",
    date + " 10:00:00",
    sale.id,
  );
  return sale;
}
describe("customer khata", () => {
  it("rejects backdated collections that would make a later day's balance negative", () => {
    const id = customer();
    entry(id, "2024-01-01", 50000);
    collect(id, 50000, "2024-01-10");
    entry(id, "2024-02-01", 50000);
    expect(() => collect(id, 10000, "2024-01-05")).toThrow(
      "available on this date",
    );
    expect(() =>
      s.dispatch("payment.record", {
        kind: "customer",
        party_id: id,
        amount: 10000,
        date: "2024-01-05",
        payment_method: "Cash",
      }),
    ).toThrow("available on this date");
    expect(detail(id, "2024-02").current_balance).toBe(50000);
  });
  it("records separate daily POS bills, income, collections and running monthly balances", () => {
    const id = customer({ opening_balance: 10000 }),
      product = stock();
    sale(id, product, "2024-01-02", 2000, 10000);
    sale(id, product, "2024-01-03", 1000, 0);
    collect(id, 20000);
    const d = detail(id);
    expect(d.party.monthly_income).toBe(1200000);
    expect(d).toMatchObject({
      opening: 0,
      closing: 40000,
      current_balance: 40000,
      purchases: 60000,
      udhar: 50000,
      collected: 20000,
      loans: 0,
    });
    expect(
      d.daily.map((r: Row) => [r.date, r.udhar, r.collected, r.balance]),
    ).toEqual([
      ["2024-01-01", 0, 0, 10000],
      ["2024-01-02", 30000, 0, 40000],
      ["2024-01-03", 20000, 0, 60000],
      ["2024-01-04", 0, 20000, 40000],
    ]);
    const events = d.events.filter((e: Row) => e.type === "Purchase");
    expect(events).toHaveLength(2);
    expect(
      s.dispatch("sale.detail", events[0].sale_id).items[0].product_name,
    ).toBe("Milk");
    const other = customer({ phone: "03009999999" });
    entry(other, "2024-01-10", 7000);
    const summary = s.dispatch("khata.summary", { month: "2024-01" });
    expect(summary.customers.find((c: Row) => c.id === id).total_balance).toBe(
      40000,
    );
    expect(
      summary.customers.find((c: Row) => c.id === other).total_balance,
    ).toBe(7000);
    expect(summary.outstanding).toBe(47000);
  });
  it("carries debt across months and keeps historical closing separate from current outstanding", () => {
    const id = customer({ opening_balance: 10000 });
    entry(id, "2024-01-10", 50000);
    collect(id, 20000, "2024-01-31");
    entry(id, "2024-02-01", 30000);
    collect(id, 10000, "2024-02-15");
    expect(detail(id)).toMatchObject({
      closing: 40000,
      current_balance: 60000,
    });
    expect(detail(id, "2024-02")).toMatchObject({
      opening: 40000,
      closing: 60000,
      udhar: 30000,
      collected: 10000,
    });
    expect(detail(id, "2024-03")).toMatchObject({
      opening: 60000,
      closing: 60000,
      daily: [],
      events: [],
    });
    expect(detail(id, "2024-02").to).toBe("2024-02-29");
  });
  it("collects one payment across store credit and oldest linked loans without duplicate ledger or cash entries", () => {
    const id = customer();
    entry(id, "2024-01-01", 50000);
    const first = loan(id),
      second = loan(id, 20000, "2024-01-03");
    collect(id, 80000);
    expect(s.dispatch("loan.detail", first).balance).toBe(0);
    expect(s.dispatch("loan.detail", second).balance).toBe(20000);
    expect(s.dispatch("customers")[0].balance).toBe(0);
    expect(s.dispatch("cash").available).toBe(1030000);
    const d = detail(id);
    expect(d).toMatchObject({
      current_balance: 20000,
      loan_balance: 20000,
      collected: 80000,
      loans: 50000,
    });
    expect(d.events.filter((e: Row) => e.credit > 0)).toHaveLength(1);
    expect(d.linked_loans).toHaveLength(2);
    s.dispatch("loan.repay", {
      loan_id: second,
      amount: 5000,
      date: "2024-01-05",
      payment_method: "Cash",
      request_id: randomUUID(),
    });
    expect(detail(id)).toMatchObject({
      current_balance: 15000,
      collected: 85000,
    });
    expect(
      detail(id).events.filter((e: Row) => e.type === "Loan repayment"),
    ).toHaveLength(1);
  });
  it("preserves return credits and fully paid purchase history without treating initial payments twice", () => {
    const id = customer(),
      product = stock();
    entry(id, today(), 10000);
    loan(id, 20000, today());
    const bill = sale(id, product, today(), 2000);
    sale(id, product, today(), 1000, 20000);
    s.dispatch("return.complete", {
      sale_id: bill.id,
      items: [
        { sale_item_id: bill.items[0].id, quantity: 1000, restock: true },
      ],
      payment_method: "Cash",
      reason: "Customer return",
    });
    const d = detail(id, today().slice(0, 7));
    expect(d).toMatchObject({
      current_balance: 50000,
      store_credit: 30000,
      loan_balance: 20000,
      returns: 20000,
      collected: 0,
      purchases: 70000,
      udhar: 50000,
    });
    expect(d.events.filter((e: Row) => e.type === "Purchase")).toHaveLength(2);
    expect(d.events.filter((e: Row) => e.type === "Payment")).toHaveLength(0);
  });
  it("makes entry and collection retries idempotent and rejects invalid or premature payments", () => {
    const id = customer(),
      request_id = randomUUID();
    const saved = entry(id, "2024-01-10", 50000, { request_id });
    expect(entry(id, "2024-01-10", 50000, { request_id })).toBe(saved);
    expect(() => collect(id, 1000, "2024-01-09")).toThrow(
      "available on this date",
    );
    expect(() => collect(id, 50001, "2024-01-11")).toThrow("exceeds");
    const request = randomUUID(),
      payment = collect(id, 10000, "2024-01-11", { request_id: request });
    expect(collect(id, 10000, "2024-01-11", { request_id: request })).toBe(
      payment,
    );
    expect(detail(id).current_balance).toBe(40000);
    expect(s.dispatch("cash").available).toBe(1010000);
    expect(() => entry(id, "2099-01-01")).toThrow("future");
    expect(() => entry(id, "2024-01-11", 0)).toThrow();
    expect(() =>
      loan(id, 1000, "2024-01-02", { direction: "received" }),
    ).toThrow("Only money lent");
    expect(() => detail(9999)).toThrow("Customer not found");
    expect(() => detail(id, "2024-13")).toThrow();
    expect(() => customer({ monthly_income: -1 })).toThrow();
  });
  it("rolls back a complete collection when the cash register is closed and supports noncash repayment", () => {
    const id = customer();
    entry(id);
    loan(id);
    s.dispatch("cash.close", { closing: s.dispatch("cash").available });
    expect(() => collect(id, 70000)).toThrow("Open the cash register");
    expect(detail(id)).toMatchObject({ current_balance: 80000, collected: 0 });
    expect(s.all("SELECT * FROM khata_collections")).toHaveLength(0);
    collect(id, 70000, "2024-01-04", { payment_method: "Bank Transfer" });
    expect(detail(id)).toMatchObject({
      current_balance: 10000,
      collected: 70000,
    });
  });
  it("links existing loans and their dated repayment history without merging contacts by name", () => {
    const id = customer(),
      other = customer({ phone: "03001111111" });
    const old = loan(id, 30000, "2024-01-02", {
      customer_id: null,
      name: "Ali",
    });
    s.dispatch("loan.repay", {
      loan_id: old,
      amount: 5000,
      date: "2024-01-03",
      payment_method: "Cash",
      request_id: randomUUID(),
    });
    expect(detail(id).current_balance).toBe(0);
    s.dispatch("loan.link", { id: old, customer_id: id });
    expect(detail(id)).toMatchObject({
      current_balance: 25000,
      collected: 5000,
      loans: 30000,
    });
    expect(() =>
      s.dispatch("loan.link", { id: old, customer_id: other }),
    ).toThrow("another customer");
    expect(detail(other).current_balance).toBe(0);
  });
  it("requires administrator access to khata records and does not expose income in cashier catalog", () => {
    const id = customer();
    s.dispatch("user.save", {
      name: "Cashier",
      username: "cashier",
      password: "cashier-password",
      role: "cashier",
    });
    s.dispatch("login", { username: "cashier", password: "cashier-password" });
    expect(s.dispatch("catalog").customers[0].monthly_income).toBeUndefined();
    for (const [action, payload] of [
      ["khata.summary", { month: "2024-01" }],
      ["khata.detail", { month: "2024-01", customer_id: id }],
      ["khata.entry", {}],
      ["khata.collect", {}],
      ["loan.link", {}],
    ])
      expect(() => s.dispatch(action as string, payload)).toThrow(
        "Administrator",
      );
  });
});
