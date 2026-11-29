import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { openDatabase } from "../electron/database";
import { StoreService } from "../electron/service";

let s: StoreService;
const date = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const loan = (extra = {}) => ({
  direction: "given",
  name: "Ali",
  phone: "03001234567",
  amount: 100000,
  date: date(),
  due_date: "2099-12-31",
  payment_method: "Cash",
  note: "Store loan",
  request_id: randomUUID(),
  ...extra,
});
const repayment = (loan_id: number, extra = {}) => ({
  loan_id,
  amount: 25000,
  date: date(),
  payment_method: "Cash",
  request_id: randomUUID(),
  ...extra,
});
beforeEach(() => {
  s = new StoreService(openDatabase(":memory:"));
  s.dispatch("setup", {
    username: "owner",
    name: "Owner",
    password: "owner-password",
  });
  s.dispatch("cash.open", { opening: 1000000 });
});
afterEach(() => s.db.close());

describe("Udhar loans and repayments", () => {
  it("tracks lent money, partial/full repayment, history and drawer cash together", () => {
    const id = s.dispatch("loan.create", loan());
    expect(s.dispatch("cash").available).toBe(900000);
    expect(s.dispatch("loans")[0]).toMatchObject({
      id,
      amount: 100000,
      repaid: 0,
      balance: 100000,
    });
    s.dispatch("loan.repay", repayment(id));
    expect(s.dispatch("cash").available).toBe(925000);
    s.dispatch("loan.repay", repayment(id, { amount: 75000 }));
    expect(s.dispatch("cash").available).toBe(1000000);
    const detail = s.dispatch("loan.detail", id);
    expect(detail.balance).toBe(0);
    expect(detail.repaid).toBe(100000);
    expect(detail.repayments).toHaveLength(2);
    expect(detail.repayments[0].recorded_by).toBe("Owner");
    expect(
      s.all("SELECT * FROM audit_logs WHERE action LIKE 'loan_%'"),
    ).toHaveLength(3);
    expect(s.dispatch("customers")).toEqual([]);
    expect(s.dispatch("suppliers")).toEqual([]);
  });
  it("reverses the cash direction for borrowed money", () => {
    const id = s.dispatch("loan.create", loan({ direction: "received" }));
    expect(s.dispatch("cash").available).toBe(1100000);
    s.dispatch("loan.repay", repayment(id));
    expect(s.dispatch("cash").available).toBe(1075000);
    expect(s.dispatch("loan.detail", id).balance).toBe(75000);
  });
  it("does not duplicate a loan or repayment when a request is retried", () => {
    const p = loan();
    const id = s.dispatch("loan.create", p);
    expect(s.dispatch("loan.create", p)).toBe(id);
    const r = repayment(id);
    const repaymentId = s.dispatch("loan.repay", r);
    expect(s.dispatch("loan.repay", r)).toBe(repaymentId);
    expect(s.dispatch("loans")).toHaveLength(1);
    expect(s.dispatch("loan.detail", id).repayments).toHaveLength(1);
    expect(s.dispatch("cash").available).toBe(925000);
  });
  it("rejects overpayment, missing loans, zero amounts, invalid methods and dates without effects", () => {
    const id = s.dispatch("loan.create", loan());
    for (const patch of [
      { amount: 100001 },
      { amount: 0 },
      { amount: -1 },
      { amount: 1.5 },
      { date: "2099-12-31" },
      { date: "2000-01-01" },
      { payment_method: "Unknown" },
      { loan_id: 9999 },
    ])
      expect(() => s.dispatch("loan.repay", repayment(id, patch))).toThrow();
    for (const patch of [
      { amount: 0 },
      { name: " " },
      { due_date: "2000-01-01" },
      { date: "2099-12-31" },
      { date: "2026-02-30" },
      { direction: "other" },
      { payment_method: "Unknown" },
    ])
      expect(() => s.dispatch("loan.create", loan(patch))).toThrow();
    expect(s.dispatch("loan.detail", id).repayments).toEqual([]);
    expect(s.dispatch("loans")).toHaveLength(1);
    expect(s.dispatch("cash").available).toBe(900000);
    expect(() => s.dispatch("loan.detail", 9999)).toThrow("not found");
  });
  it("rolls back cash entries without an open register and supports noncash entries", () => {
    const id = s.dispatch("loan.create", loan());
    s.dispatch("cash.close", { closing: 900000 });
    expect(() => s.dispatch("loan.create", loan())).toThrow(
      "Open the cash register",
    );
    expect(() => s.dispatch("loan.repay", repayment(id))).toThrow(
      "Open the cash register",
    );
    expect(s.dispatch("loans")).toHaveLength(1);
    expect(s.dispatch("loan.detail", id).repayments).toEqual([]);
    const other = s.dispatch(
      "loan.create",
      loan({ payment_method: "Bank Transfer" }),
    );
    s.dispatch(
      "loan.repay",
      repayment(other, { payment_method: "Bank Transfer" }),
    );
    expect(s.dispatch("loan.detail", other).balance).toBe(75000);
    expect(s.all("SELECT * FROM cash_movements")).toHaveLength(1);
  });
  it("requires an administrator for every loan operation", () => {
    const id = s.dispatch("loan.create", loan());
    s.dispatch("user.save", {
      username: "cashier",
      name: "Cashier",
      role: "cashier",
      password: "cashier-password",
    });
    s.dispatch("login", { username: "cashier", password: "cashier-password" });
    for (const [action, payload] of [
      ["loans", undefined],
      ["loan.detail", id],
      ["loan.create", loan()],
      ["loan.repay", repayment(id)],
    ])
      expect(() => s.dispatch(action as string, payload)).toThrow(
        "Administrator",
      );
    s.dispatch("logout");
    expect(() => s.dispatch("loans")).toThrow("sign in");
  });
});
