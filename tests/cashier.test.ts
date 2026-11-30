import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { openDatabase } from "../electron/database";
import { StoreService } from "../electron/service";
import type { Row } from "../shared/types";

let admin: StoreService, first: StoreService, second: StoreService;
let product: number, supplier: number;
const today = () => new Date().toLocaleDateString("en-CA");
beforeEach(() => {
  const file = join(
    mkdtempSync(join(tmpdir(), "saleem-cashiers-")),
    "store.db",
  );
  admin = new StoreService(openDatabase(file));
  admin.dispatch("setup", {
    username: "owner",
    name: "Owner",
    password: "owner-password",
  });
  product = admin.dispatch("product.save", {
    name: "Shared milk",
    barcode: "SHARED-MILK",
    category_id: 2,
    unit_id: 1,
    purchase_price: 10000,
    selling_price: 20000,
    min_stock: 0,
    expiry_tracking: false,
  });
  supplier = admin.dispatch("supplier.save", { name: "Shared supplier" });
  admin.dispatch("purchase.complete", {
    supplier_id: supplier,
    date: today(),
    paid: 0,
    payment_method: "Cash",
    request_id: randomUUID(),
    items: [
      {
        product_id: product,
        quantity: 10000,
        unit_cost: 10000,
        batch_number: "SHARED",
        expiry_date: null,
      },
    ],
  });
  admin.dispatch("cash.open", { opening: 100000 });
  for (const username of ["counter1", "counter2"])
    admin.dispatch("user.save", {
      username,
      name: "Counter Staff",
      password: `${username}-password`,
      role: "cashier",
    });
  expect(admin.user?.username).toBe("owner");
  first = new StoreService(openDatabase(file));
  first.dispatch("login", {
    username: "counter1",
    password: "counter1-password",
  });
  second = new StoreService(openDatabase(file));
  second.dispatch("login", {
    username: "counter2",
    password: "counter2-password",
  });
});
afterEach(() => {
  first?.db.close();
  second?.db.close();
  admin?.db.close();
});
const sell = (cashier: StoreService, quantity: number) =>
  cashier.dispatch("sale.complete", {
    items: [{ product_id: product, quantity, unit_price: 20000 }],
    received: quantity * 20,
    payment_method: "Cash",
    request_id: randomUUID(),
  });

describe("POS-only cashiers connected to the admin's store", () => {
  it("shares products, stock, register and permissions while attributing each sale to a distinct cashier account", () => {
    expect(first.dispatch("catalog").products[0]).toMatchObject({
      id: product,
      sellable_stock: 10000,
      selling_price: 20000,
    });
    expect(
      first.dispatch("catalog").products[0].purchase_price,
    ).toBeUndefined();
    expect(second.dispatch("catalog").register_open).toBe(true);
    const one = sell(first, 2000);
    expect(second.dispatch("catalog").products[0].sellable_stock).toBe(8000);
    const two = sell(second, 1000);
    expect(one.user_id).toBe(first.user!.id);
    expect(two.user_id).toBe(second.user!.id);
    expect(one.cost).toBeUndefined();
    expect(() => second.dispatch("sale.detail", one.id)).toThrow(
      "Permission denied",
    );
    expect(first.dispatch("sale.detail", one.id).cashier_username).toBe(
      "counter1",
    );
    const d = admin.dispatch("dashboard");
    expect(d).toMatchObject({ sales: 60000, sale_count: 2 });
    expect(
      d.cashier_activity.find((c: Row) => c.username === "counter1"),
    ).toMatchObject({ user_id: first.user!.id, sale_count: 1, sales: 40000 });
    expect(
      d.cashier_activity.find((c: Row) => c.username === "counter2"),
    ).toMatchObject({ user_id: second.user!.id, sale_count: 1, sales: 20000 });
    expect(admin.dispatch("catalog").products[0].sellable_stock).toBe(7000);
    expect(admin.dispatch("cash").available).toBe(160000);
    const report = admin.dispatch("reports", {
      type: "cashier-sales",
      from: today(),
      to: today(),
    });
    expect(report.map((r: Row) => r.name)).toEqual([
      "Counter Staff (@counter1)",
      "Counter Staff (@counter2)",
    ]);
    const settings = admin.dispatch("settings");
    admin.dispatch("settings.save", {
      ...settings,
      allow_cashier_credit: true,
    });
    expect(first.dispatch("catalog").settings.allow_cashier_credit).toBe(true);
    expect(second.dispatch("catalog").settings.allow_cashier_credit).toBe(true);
    admin.dispatch("purchase.complete", {
      supplier_id: supplier,
      date: today(),
      paid: 0,
      payment_method: "Cash",
      request_id: randomUUID(),
      items: [
        {
          product_id: product,
          quantity: 5000,
          unit_cost: 11000,
          batch_number: "RESTOCK",
          expiry_date: null,
        },
      ],
    });
    expect(first.dispatch("catalog").products[0].sellable_stock).toBe(12000);
    admin.dispatch("return.complete", {
      sale_id: one.id,
      items: [
        { sale_item_id: one.items[0].id, quantity: 1000, restock: false },
      ],
      payment_method: "Cash",
      reason: "Customer returned one item",
    });
    const afterReturn = admin.dispatch("dashboard");
    expect(afterReturn.sales).toBe(40000);
    expect(
      afterReturn.cashier_activity.find((c: Row) => c.username === "counter1"),
    ).toMatchObject({ sale_count: 1, sales: 20000 });
    expect(
      afterReturn.cashier_activity.find((c: Row) => c.username === "counter2"),
    ).toMatchObject({ sale_count: 1, sales: 20000 });
  });
  it("blocks every management action from cashier accounts while keeping their own held bills isolated", () => {
    for (const action of [
      "dashboard",
      "sales",
      "cash",
      "cash.close",
      "cash.withdraw",
      "inventory",
      "purchase.complete",
      "suppliers",
      "customers",
      "user.save",
      "users",
      "settings",
      "settings.save",
      "reports",
      "return.complete",
      "backup.status",
      "app.info",
      "printers",
    ]) {
      expect(() => first.requireOperation(action)).toThrow("POS only");
      expect(() => first.dispatch(action)).toThrow("Administrator");
    }
    first.dispatch("held.save", {
      label: "First till bill",
      customer_id: null,
      discount: 0,
      items: [{ product_id: product, quantity: 1000, unit_price: 20000 }],
    });
    const held = first.dispatch("held.list")[0];
    expect(second.dispatch("held.list")).toEqual([]);
    expect(() =>
      second.dispatch("held.save", {
        id: held.id,
        label: "Other till",
        customer_id: null,
        discount: 0,
        items: held.data.items,
      }),
    ).toThrow("another cashier");
    expect(first.dispatch("held.list")[0].label).toBe("First till bill");
  });
  it("lets only the admin close the shared cash register and keeps history when a cashier is disabled", () => {
    const sale = sell(second, 1000);
    const user = admin
      .dispatch("users")
      .find((u: Row) => u.username === "counter2");
    admin.dispatch("user.save", { ...user, active: false });
    expect(() => second.dispatch("catalog")).toThrow("disabled");
    expect(admin.dispatch("sales")[0]).toMatchObject({
      id: sale.id,
      user_id: user.id,
      cashier_username: "counter2",
    });
    expect(
      admin
        .dispatch("dashboard")
        .cashier_activity.find((u: Row) => u.user_id === user.id),
    ).toMatchObject({ active: 0, sales: 20000 });
    admin.dispatch("cash.close", { closing: 120000 });
    expect(first.dispatch("catalog").register_open).toBe(false);
    expect(() => sell(first, 1000)).toThrow("Open the cash register");
    expect(admin.dispatch("sales")).toHaveLength(1);
    expect(first.dispatch("catalog").products[0].sellable_stock).toBe(9000);
  });
  it.each([0, 123456])(
    "lets a cashier open the shared register with an actual opening float of %i",
    (opening) => {
      admin.dispatch("cash.close", { closing: 100000 });
      first.requireOperation("cash.open");
      first.dispatch("cash.open", { opening });
      expect(second.dispatch("catalog").register_open).toBe(true);
      expect(admin.dispatch("cash").session).toMatchObject({
        user_id: first.user!.id,
        opening,
      });
      const sale = sell(first, 1000);
      expect(sale.user_id).toBe(first.user!.id);
      expect(admin.dispatch("cash").available).toBe(opening + 20000);
      expect(() => second.dispatch("cash.open", { opening: 99999 })).toThrow(
        "already open",
      );
      expect(admin.dispatch("cash").available).toBe(opening + 20000);
      expect(
        admin.one(
          "SELECT COUNT(*) AS n FROM cash_sessions WHERE closed_at IS NULL",
        ).n,
      ).toBe(1);
      const audit = admin.one(
        "SELECT * FROM audit_logs WHERE action='cash_opened' ORDER BY id DESC LIMIT 1",
      );
      expect(audit.user_id).toBe(first.user!.id);
      expect(JSON.parse(audit.details)).toEqual({ opening });
      for (const action of ["cash", "cash.close", "cash.withdraw"])
        expect(() => first.dispatch(action)).toThrow("Administrator");
    },
  );
  it("rejects invalid cashier opening amounts without opening a register", () => {
    admin.dispatch("cash.close", { closing: 100000 });
    for (const opening of [-1, 0.5, NaN, 100_000_000_001, "100"])
      expect(() => first.dispatch("cash.open", { opening })).toThrow();
    expect(second.dispatch("catalog").register_open).toBe(false);
  });
});
