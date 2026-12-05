import { afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../electron/database";
import { StoreService } from "../electron/service";

let store: StoreService | undefined;
afterEach(() => store?.db.close());

function setup(filename = ":memory:", openingBalance = 0) {
  store = new StoreService(openDatabase(filename));
  store.dispatch("setup", {
    username: "owner",
    name: "Owner",
    password: "owner-password",
  });
  store.dispatch("cash.open", { opening: 10000000 });
  const category = store.one(
    "SELECT id FROM categories WHERE name='Household Items'",
  ).id;
  const unit = store.one("SELECT id FROM units WHERE name='Piece'").id;
  const product = store.dispatch("product.save", {
    name: "Supplier stock",
    category_id: category,
    unit_id: unit,
    purchase_price: 200000,
    selling_price: 250000,
    min_stock: 0,
    expiry_tracking: false,
  });
  const first = store.dispatch("supplier.save", {
    name: "First supplier",
    opening_balance: openingBalance,
  });
  const second = store.dispatch("supplier.save", { name: "Second supplier" });
  const older = store.dispatch("supplier.save", {
    name: "Older supplier",
    opening_balance: 250000,
  });
  return { s: store, product, first, second, older };
}

function purchase(
  s: StoreService,
  supplier: number,
  product: number,
  total = 2000000,
  paid = 1000000,
) {
  return s.dispatch("purchase.complete", {
    supplier_id: supplier,
    date: "2024-01-01",
    paid,
    payment_method: "Cash",
    request_id: randomUUID(),
    items: [
      {
        product_id: product,
        quantity: 1000,
        unit_cost: total,
        expiry_date: null,
      },
    ],
  });
}

const summary = (s: StoreService, id: number) =>
  s.dispatch("suppliers").find((supplier: any) => supplier.id === id);
const repay = (
  s: StoreService,
  id: number,
  amount: number,
  date: string,
  request_id = randomUUID(),
) =>
  s.dispatch("payment.record", {
    kind: "supplier",
    party_id: id,
    amount,
    date,
    payment_method: "Cash",
    note: "Payment of remaining supplier dues",
    request_id,
  });

describe("supplier repayment summaries", () => {
  it("keeps every supplier's partial purchases and later weekly/monthly repayments separate", () => {
    const { s, product, first, second, older } = setup();
    purchase(s, first, product);
    purchase(s, second, product);
    // Model invoices and their immediate payments recorded on the original day.
    s.run(
      "UPDATE payments SET created_at='2024-01-01 10:00:00' WHERE kind='purchase'",
    );
    for (const id of [first, second]) {
      expect(summary(s, id)).toMatchObject({
        purchase_total: 2000000,
        paid_at_purchase: 1000000,
        later_payments: 0,
        total_paid: 1000000,
        balance: 1000000,
        last_payment_date: "2024-01-01",
      });
    }
    expect(summary(s, older)).toMatchObject({
      purchase_total: 0,
      paid_at_purchase: 0,
      later_payments: 0,
      total_paid: 0,
      balance: 250000,
      last_payment_date: null,
    });
    repay(s, first, 400000, "2024-01-08");
    expect(summary(s, first)).toMatchObject({
      later_payments: 400000,
      total_paid: 1400000,
      balance: 600000,
      last_payment_date: "2024-01-08",
    });
    expect(summary(s, second)).toMatchObject({
      later_payments: 0,
      total_paid: 1000000,
      balance: 1000000,
      last_payment_date: "2024-01-01",
    });
    repay(s, first, 600000, "2024-02-01");
    expect(summary(s, first)).toMatchObject({
      later_payments: 1000000,
      total_paid: 2000000,
      balance: 0,
      last_payment_date: "2024-02-01",
    });
    expect(summary(s, second).balance).toBe(1000000);
    repay(s, second, 1000000, "2024-02-02");
    expect(summary(s, second)).toMatchObject({
      later_payments: 1000000,
      total_paid: 2000000,
      balance: 0,
      last_payment_date: "2024-02-02",
    });
    const ledger = s.dispatch("party.ledger", { kind: "supplier", id: first });
    expect(ledger.party).toEqual(summary(s, first));
    expect(ledger.transactions).toHaveLength(1);
    expect(ledger.payments).toHaveLength(3);
    expect(ledger.transactions[0]).toMatchObject({
      total: 2000000,
      paid: 1000000,
    });
  });

  it("retains repayments across restarts and does not double count retries or failed overpayments", () => {
    const filename = join(
      mkdtempSync(join(tmpdir(), "saleem-supplier-repayments-")),
      "store.db",
    );
    const { s, product, first, second } = setup(filename);
    purchase(s, first, product);
    purchase(s, second, product);
    const request = randomUUID();
    const payment = repay(s, first, 1000000, "2024-02-01", request);
    expect(repay(s, first, 1000000, "2024-02-01", request)).toBe(payment);
    expect(summary(s, first)).toMatchObject({
      total_paid: 2000000,
      later_payments: 1000000,
      balance: 0,
    });
    expect(() => repay(s, first, 1, "2024-02-02")).toThrow(
      "Payment exceeds outstanding balance",
    );
    expect(summary(s, first)).toMatchObject({
      total_paid: 2000000,
      later_payments: 1000000,
      balance: 0,
    });
    s.db.close();
    store = new StoreService(openDatabase(filename));
    store.dispatch("login", { username: "owner", password: "owner-password" });
    expect(repay(store, first, 1000000, "2024-02-01", request)).toBe(payment);
    expect(summary(store, first)).toMatchObject({
      total_paid: 2000000,
      later_payments: 1000000,
      balance: 0,
    });
    expect(summary(store, second)).toMatchObject({
      total_paid: 1000000,
      later_payments: 0,
      balance: 1000000,
    });
    expect(
      store.one(
        "SELECT COUNT(*) AS count FROM payments WHERE kind='supplier' AND supplier_id=?",
        first,
      ).count,
    ).toBe(1);
  });

  it("aggregates multiple bills and payments once and distinguishes opening dues from new purchases", () => {
    const { s, product, first } = setup(":memory:", 100000);
    purchase(s, first, product, 2000000, 1000000);
    purchase(s, first, product, 500000, 100000);
    repay(s, first, 300000, "2024-01-08");
    repay(s, first, 200000, "2024-02-01");
    const account = summary(s, first);
    expect(account).toMatchObject({
      opening_balance: 100000,
      purchase_total: 2500000,
      paid_at_purchase: 1100000,
      later_payments: 500000,
      total_paid: 1600000,
      balance: 1000000,
    });
    expect(
      account.opening_balance + account.purchase_total - account.total_paid,
    ).toBe(account.balance);
    expect(
      s.dispatch("party.ledger", { kind: "supplier", id: first }).party,
    ).toEqual(account);
  });
});
