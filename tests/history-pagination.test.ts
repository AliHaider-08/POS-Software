import { afterEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { StoreService } from "../electron/service";
import { openDatabase } from "../electron/database";
let s: StoreService;
afterEach(() => s?.db.close());
it("pages history in SQLite, searches beyond the first page and preserves existing visibility and permissions", () => {
  s = new StoreService(openDatabase(":memory:"));
  s.dispatch("setup", {
    name: "Owner",
    username: "owner",
    password: "owner-password",
  });
  const customer = s.dispatch("customer.save", { name: "Needle customer" });
  s.db.transaction(() => {
    for (let i = 1; i <= 123; i++)
      s.run(
        "INSERT INTO sales(invoice,user_id,customer_id,subtotal,discount,total,cost,paid,payment_method,request_id,created_at) VALUES(?,1,?,100,0,100,50,100,?,?,?)",
        `AUDIT-${i}`,
        i === 1 ? customer : null,
        i === 1 ? "Bank Transfer" : "Cash",
        randomUUID(),
        i === 1 ? "2024-01-15 23:59:59" : "2024-01-16 00:00:00",
      );
  })();
  const first = s.dispatch("sales.page");
  const second = s.dispatch("sales.page", { page: 2 });
  expect(first).toMatchObject({ page: 1, page_size: 50, total: 123 });
  expect(first.rows).toHaveLength(50);
  expect(second.rows).toHaveLength(50);
  expect(
    new Set([...first.rows, ...second.rows].map((row: any) => row.id)).size,
  ).toBe(100);
  expect(first.rows[0].id).toBe(123);
  expect(first.rows[0]).toEqual(s.dispatch("sales")[0]);
  expect(first.cashiers).toMatchObject([{ id: 1, username: "owner" }]);
  const found = s.dispatch("sales.page", {
    page: 20,
    search: "Needle",
    date: "2024-01-15",
    payment_method: "Bank Transfer",
    cashier_id: 1,
  });
  expect(found).toMatchObject({ page: 1, total: 1 });
  expect(found.rows[0].id).toBe(1);
  expect(s.dispatch("sales.page", { date: "2024-01-16" }).total).toBe(122);
  expect(s.dispatch("sales.page", { search: "%' OR 1=1 --" }).total).toBe(0);
  expect(s.dispatch("sales.page", { page: 999 }).rows).toHaveLength(23);
  expect(() => s.dispatch("sales.page", { page_size: 10000 })).toThrow();
  const supplier = s.dispatch("supplier.save", { name: "Paged supplier" });
  s.db.transaction(() => {
    for (let i = 1; i <= 12; i++)
      s.run(
        "INSERT INTO purchases(invoice,supplier_id,date,total,paid,payment_method,user_id,request_id,inventory_status,reference) VALUES(?,?,'2024-01-15',100,0,'Cash',1,?,?,?)",
        `PAGED-${i}`,
        supplier,
        randomUUID(),
        i % 2 ? "pending" : "received",
        i === 1 ? "Special reference" : "",
      );
  })();
  expect(
    s.dispatch("purchases.page", { page_size: 5, status: "pending" }),
  ).toMatchObject({ total: 6, page: 1 });
  expect(
    s.dispatch("purchases.page", { page_size: 5, status: "pending", page: 2 })
      .rows,
  ).toHaveLength(1);
  expect(
    s.dispatch("purchases.page", { search: "Special reference" }).rows[0]
      .invoice,
  ).toBe("PAGED-1");
  s.dispatch("user.save", {
    name: "Cashier",
    username: "cashier",
    password: "cashier-password",
    role: "cashier",
  });
  s.dispatch("login", { username: "cashier", password: "cashier-password" });
  expect(() => s.dispatch("sales.page")).toThrow(/permission/i);
  expect(() => s.dispatch("purchases.page")).toThrow(/permission/i);
});
