import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { openDatabase } from "../electron/database";
import { StoreService, verifyPassword } from "../electron/service";
let s: StoreService;
const password = "private-owner-password";
const setup = () =>
  s.dispatch("finance.password.set", {
    administrator_password: "owner-password",
    privacy_password: password,
  });
const unlock = () => s.dispatch("finance.unlock", { password });
const summary = (token: string, date = "2024-02-29", period = "daily") =>
  s.dispatch("finance.summary", { token, date, period });
beforeEach(() => {
  s = new StoreService(openDatabase(":memory:"));
  s.dispatch("setup", {
    username: "owner",
    name: "Owner",
    password: "owner-password",
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  s.db.close();
});
describe("financial privacy", () => {
  it("prevents an open session from bypassing privacy through administrator account changes", () => {
    setup();
    const administrator = {
      name: "Another owner",
      username: "another-owner",
      password: "another-owner-password",
      role: "admin",
    };
    expect(() => s.dispatch("user.save", administrator)).toThrow(
      "Confirm your current administrator password",
    );
    expect(() =>
      s.dispatch("user.save", {
        id: s.user!.id,
        name: "Owner",
        username: "owner",
        role: "admin",
        password: "replacement-owner-password",
      }),
    ).toThrow("Confirm your current administrator password");
    expect(
      verifyPassword(
        "owner-password",
        s.one("SELECT password_hash FROM users WHERE username='owner'")
          .password_hash,
      ),
    ).toBe(true);
    s.dispatch("user.save", {
      name: "Cashier",
      username: "cashier",
      password: "cashier-password",
      role: "cashier",
    });
    const cashier = s.one("SELECT id FROM users WHERE username='cashier'");
    expect(() =>
      s.dispatch("user.save", {
        id: cashier.id,
        name: "Cashier",
        username: "cashier",
        role: "admin",
      }),
    ).toThrow("Confirm your current administrator password");
    expect(
      s.one("SELECT role_id FROM users WHERE id=?", cashier.id).role_id,
    ).toBe(2);
    s.dispatch("user.save", {
      ...administrator,
      administrator_password: "owner-password",
    });
    expect(
      s.one("SELECT role_id FROM users WHERE username='another-owner'").role_id,
    ).toBe(1);
  });
  it("requires administrator confirmation to set a distinct, securely hashed privacy password", () => {
    expect(s.dispatch("finance.status")).toEqual({ configured: false });
    expect(() =>
      s.dispatch("finance.password.set", {
        administrator_password: "wrong",
        privacy_password: password,
      }),
    ).toThrow("Administrator password is incorrect");
    expect(s.dispatch("finance.status").configured).toBe(false);
    setup();
    const hash = JSON.parse(
      s.one("SELECT value FROM settings WHERE key='finance_password_hash'")
        .value,
    );
    expect(verifyPassword(password, hash)).toBe(true);
    expect(hash).not.toContain(password);
    expect(s.dispatch("settings").finance_password_hash).toBeUndefined();
    expect(
      s.dispatch("catalog").settings.finance_password_hash,
    ).toBeUndefined();
    expect(() =>
      s.dispatch("finance.unlock", { password: "owner-password" }),
    ).toThrow("Privacy password is incorrect");
    expect(() => summary("x".repeat(43))).toThrow("locked");
    expect(() =>
      s.dispatch("reports", {
        type: "profit",
        from: "2024-01-01",
        to: "2024-12-31",
      }),
    ).toThrow("locked");
  });
  it("keeps actual profit, cash, and batch costs out of the regular dashboard response", () => {
    const product = s.dispatch("product.save", {
      name: "Milk",
      barcode: "PRIVATE-001",
      category_id: 2,
      unit_id: 6,
      purchase_price: 10000,
      selling_price: 20000,
      min_stock: 5000,
      expiry_tracking: true,
    });
    const supplier = s.dispatch("supplier.save", { name: "Supplier" });
    s.dispatch("purchase.complete", {
      supplier_id: supplier,
      date: "2024-01-01",
      paid: 0,
      payment_method: "Cash",
      request_id: randomUUID(),
      items: [
        {
          product_id: product,
          quantity: 1000,
          unit_cost: 10000,
          batch_number: "EXPIRED",
          expiry_date: "2024-02-29",
        },
      ],
    });
    const dashboard = s.dispatch("dashboard");
    expect(dashboard.lowStock).toHaveLength(1);
    expect(dashboard.expired).toHaveLength(1);
    expect(JSON.stringify(dashboard)).not.toMatch(
      /"(?:gross|net|gross_profit|net_profit|cash|cost|purchase_price|unit_cost|cost_remaining)":/,
    );
  });
  it("returns exact daily, monthly, yearly profit and clearly current balances after verification", () => {
    setup();
    s.dispatch("cash.open", { opening: 500000 });
    const product = s.dispatch("product.save", {
      name: "Rice",
      barcode: "PRIVATE-002",
      category_id: s.one(
        "SELECT id FROM categories WHERE name='Dairy Products'",
      ).id,
      unit_id: 4,
      purchase_price: 10000,
      selling_price: 20000,
      min_stock: 1000,
      expiry_tracking: false,
    });
    const supplier = s.dispatch("supplier.save", {
      name: "Supplier",
      opening_balance: 100000,
    });
    s.dispatch("customer.save", { name: "Customer", opening_balance: 12345 });
    s.dispatch("purchase.complete", {
      supplier_id: supplier,
      date: "2024-02-01",
      paid: 0,
      payment_method: "Cash",
      request_id: randomUUID(),
      items: [
        {
          product_id: product,
          quantity: 10000,
          unit_cost: 10000,
          batch_number: "FEB-RICE",
          expiry_date: null,
        },
      ],
    });
    for (const date of ["2024-02-29", "2024-03-01"]) {
      const sale = s.dispatch("sale.complete", {
        items: [
          {
            product_id: product,
            quantity: 1000,
            unit_price: 20000,
            discount: 0,
          },
        ],
        discount: 0,
        received: 20000,
        payment_method: "Cash",
        request_id: randomUUID(),
      });
      s.run(
        "UPDATE sales SET created_at=? WHERE id=?",
        date + " 12:00:00",
        sale.id,
      );
    }
    s.dispatch("expense.save", {
      category: "Transportation",
      amount: 1000,
      date: "2024-02-29",
      payment_method: "Cash",
    });
    const access = unlock();
    const daily = summary(access.token);
    expect(daily.gross_profit).toBe(10000);
    expect(daily.net_profit).toBe(9000);
    const monthly = summary(access.token, "2024-02-15", "monthly");
    expect(monthly.from).toBe("2024-02-01");
    expect(monthly.to).toBe("2024-02-29");
    expect(monthly.net_profit).toBe(9000);
    const yearly = summary(access.token, "2024-06-15", "yearly");
    expect(yearly.from).toBe("2024-01-01");
    expect(yearly.to).toBe("2024-12-31");
    expect(yearly.net_profit).toBe(19000);
    const old = summary(access.token, "2023-01-01", "yearly");
    expect(old.net_profit).toBe(0);
    expect(old.cash_available).toBe(539000);
    expect(old.customer_balance).toBe(12345);
    expect(old.supplier_balance).toBe(200000);
    expect(
      s.dispatch("reports", {
        type: "sales",
        from: "2024-01-01",
        to: "2024-12-31",
      })[0].gross_profit,
    ).toBeUndefined();
    expect(
      s.dispatch("reports", {
        type: "profit",
        from: "2024-01-01",
        to: "2024-12-31",
        finance_token: access.token,
      })[0].net_profit,
    ).toBe(19000);
  });
  it("rejects incorrect, expired and explicitly locked grants", () => {
    setup();
    const access = unlock();
    expect(() => summary("!".repeat(43))).toThrow("locked");
    expect(() => summary("é".repeat(43))).toThrow("locked");
    const clock = vi.spyOn(Date, "now").mockReturnValue(access.expiresAt + 1);
    expect(() => summary(access.token)).toThrow("locked");
    clock.mockRestore();
    const fresh = unlock();
    s.dispatch("finance.lock", { token: fresh.token });
    expect(() => summary(fresh.token)).toThrow("locked");
  });
  it("revokes access on logout, account disablement and privacy password changes", () => {
    setup();
    const first = unlock();
    s.dispatch("logout");
    s.dispatch("login", { username: "owner", password: "owner-password" });
    expect(() => summary(first.token)).toThrow("locked");
    const second = unlock();
    s.dispatch("finance.password.set", {
      administrator_password: "owner-password",
      privacy_password: "replacement-private-password",
    });
    expect(() => summary(second.token)).toThrow("locked");
    expect(() => unlock()).toThrow("incorrect");
    const third = s.dispatch("finance.unlock", {
      password: "replacement-private-password",
    });
    s.run("UPDATE users SET active=0 WHERE id=?", s.user!.id);
    expect(() => summary(third.token)).toThrow("disabled");
  });
  it("does not let a late close revoke a newer private view", () => {
    setup();
    const older = unlock(),
      current = unlock();
    s.dispatch("finance.lock", { token: older.token });
    expect(summary(current.token).net_profit).toBe(0);
    expect(() => summary(older.token)).toThrow("locked");
  });
  it("rate limits failed privacy attempts without signing out the cashier session", () => {
    setup();
    for (let n = 0; n < 5; n++)
      expect(() =>
        s.dispatch("finance.unlock", { password: "incorrect" }),
      ).toThrow("Privacy password is incorrect");
    expect(() => unlock()).toThrow("Too many attempts");
    expect(s.dispatch("status").user.username).toBe("owner");
    expect(
      s.one(
        "SELECT COUNT(*) AS n FROM audit_logs WHERE action='privacy_unlock_failed'",
      ).n,
    ).toBe(5);
    expect(JSON.stringify(s.dispatch("audit"))).not.toContain(password);
  });
  it("rejects cashier access even if the privacy password is known", () => {
    setup();
    s.dispatch("user.save", {
      username: "cashier",
      name: "Cashier",
      password: "cashier-password",
      role: "cashier",
    });
    s.dispatch("login", { username: "cashier", password: "cashier-password" });
    expect(() => unlock()).toThrow("Administrator");
    expect(() => setup()).toThrow("Administrator");
    expect(() => s.dispatch("finance.status")).toThrow("Administrator");
    expect(() => summary("x".repeat(43))).toThrow("Administrator");
  });
});
