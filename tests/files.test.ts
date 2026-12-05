import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DATABASE_VERSION, openDatabase } from "../electron/database";
import { StoreService } from "../electron/service";
import {
  createBackup,
  csv,
  escapeHTML,
  parseCSV,
  pdfReport,
  receiptHTML,
  restoreBackup,
  validateBackup,
} from "../electron/files";
let root: string;
let filename: string;
let s: StoreService;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "saleem-unit-"));
  filename = join(root, "database", "test.db");
  s = new StoreService(openDatabase(filename));
  s.dispatch("setup", {
    name: "Owner",
    username: "owner",
    password: "owner-password",
  });
});
afterEach(() => {
  s?.db.close();
});
function backupDirectory(name: string) {
  const directory = join(root, name);
  mkdirSync(directory, { recursive: true });
  return directory;
}
function removeKhataSchema() {
  s.db.exec(`ALTER TABLE payments DROP COLUMN khata_collection_id;
    ALTER TABLE loan_repayments DROP COLUMN khata_collection_id;
    DROP INDEX idx_payment_request; ALTER TABLE payments DROP COLUMN request_id;
    ALTER TABLE payments DROP COLUMN date;
    DROP INDEX idx_loan_customer; ALTER TABLE loans DROP COLUMN customer_id;
    ALTER TABLE customers DROP COLUMN monthly_income;
    ALTER TABLE customers DROP COLUMN opening_balance_date;
    DROP TABLE customer_credit_entries; DROP TABLE khata_collections;
    DELETE FROM schema_migrations WHERE version>=7;`);
}
describe("phases 18–20: backups, restart, exports and receipts", () => {
  it("migrates a version-6 backup with existing balances, payments and loans", async () => {
    const id = s.dispatch("customer.save", {
      name: "Existing khata",
      opening_balance: 50000,
      opening_balance_date: "2024-01-01",
    });
    s.dispatch("payment.record", {
      kind: "customer",
      party_id: id,
      amount: 10000,
      date: "2024-01-02",
      payment_method: "Bank Transfer",
    });
    s.run(
      "UPDATE payments SET created_at='2024-01-02 12:00:00' WHERE customer_id=?",
      id,
    );
    const loan = s.dispatch("loan.create", {
      name: "Existing khata",
      direction: "given",
      amount: 20000,
      date: "2024-01-03",
      payment_method: "Bank Transfer",
      request_id: randomUUID(),
    });
    removeKhataSchema();
    const backup = await createBackup(
      s,
      filename,
      backupDirectory("version-6"),
    );
    expect(validateBackup(backup)).toBe(true);
    await restoreBackup(s, filename, backup);
    s.dispatch("login", { username: "owner", password: "owner-password" });
    expect(s.dispatch("customers")[0]).toMatchObject({
      balance: 40000,
      monthly_income: 0,
      opening_balance_date: "2024-01-02",
    });
    expect(
      s.one("SELECT date FROM payments WHERE customer_id=?", id).date,
    ).toBe("2024-01-02");
    expect(s.dispatch("loan.detail", loan).customer_id).toBeNull();
    expect(
      s.dispatch("khata.detail", { customer_id: id, month: "2024-01" }).closing,
    ).toBe(40000);
    s.dispatch("loan.link", { id: loan, customer_id: id });
    expect(
      s.dispatch("khata.detail", { customer_id: id, month: "2024-01" })
        .current_balance,
    ).toBe(60000);
    expect(s.db.pragma("foreign_key_check")).toEqual([]);
  });
  it("preserves dated khata, income, linked loans and split collections through backup and restart", async () => {
    const id = s.dispatch("customer.save", {
      name: "Persistent khata",
      monthly_income: 1200000,
    });
    s.dispatch("khata.entry", {
      customer_id: id,
      amount: 40000,
      date: "2024-01-01",
      description: "Old products",
      request_id: randomUUID(),
    });
    s.dispatch("loan.create", {
      customer_id: id,
      name: "Persistent khata",
      direction: "given",
      amount: 20000,
      date: "2024-01-02",
      payment_method: "Bank Transfer",
      request_id: randomUUID(),
    });
    s.dispatch("khata.collect", {
      customer_id: id,
      amount: 30000,
      date: "2024-01-03",
      payment_method: "Bank Transfer",
      request_id: randomUUID(),
    });
    const backup = await createBackup(
      s,
      filename,
      backupDirectory("khata-backup"),
    );
    s.dispatch("khata.collect", {
      customer_id: id,
      amount: 30000,
      date: "2024-01-04",
      payment_method: "Bank Transfer",
      request_id: randomUUID(),
    });
    await restoreBackup(s, filename, backup);
    s.db.close();
    s = new StoreService(openDatabase(filename));
    s.dispatch("login", { username: "owner", password: "owner-password" });
    const d = s.dispatch("khata.detail", { customer_id: id, month: "2024-01" });
    expect(d).toMatchObject({
      current_balance: 30000,
      udhar: 40000,
      loans: 20000,
      collected: 30000,
    });
    expect(d.party.monthly_income).toBe(1200000);
    expect(d.events).toHaveLength(3);
    expect(d.linked_loans).toHaveLength(1);
  });
  it.each([false, true])(
    "updates legacy categories and preserves products when Drinks already exists: %s",
    (hasDrinks) => {
      if (!hasDrinks) s.run("DELETE FROM categories WHERE name='Drinks'");
      else s.run("UPDATE categories SET active=0 WHERE name='Drinks'");
      s.run(
        "INSERT INTO categories(name) VALUES('Grocery Items'),('Beverages')",
      );
      const grocery = s.one(
        "SELECT id FROM categories WHERE name='Grocery Items'",
      ).id;
      const beverage = s.one(
        "SELECT id FROM categories WHERE name='Beverages'",
      ).id;
      const addProduct = (name: string, category_id: number) =>
        s.dispatch("product.save", {
          name,
          category_id,
          unit_id: 1,
          purchase_price: 10000,
          selling_price: 15000,
          min_stock: 0,
          expiry_tracking: false,
        });
      const rice = addProduct("Rice", grocery);
      const juice = addProduct("Juice", beverage);
      const drinksBefore = s.one(
        "SELECT id FROM categories WHERE name='Drinks'",
      )?.id;
      removeKhataSchema();
      s.run("DELETE FROM schema_migrations WHERE version=6");
      s.db.close();
      s = new StoreService(openDatabase(filename));
      s.dispatch("login", { username: "owner", password: "owner-password" });
      const categories = s.dispatch("catalog").categories;
      expect(
        categories.some((c: { name: string }) =>
          ["Grocery Items", "Beverages"].includes(c.name),
        ),
      ).toBe(false);
      expect(
        categories.filter((c: { name: string }) => c.name === "Drinks"),
      ).toHaveLength(1);
      expect(
        s.one("SELECT active FROM categories WHERE name='Drinks'").active,
      ).toBe(1);
      const products = s.dispatch("catalog").products;
      expect(products.find((p: { id: number }) => p.id === rice)).toMatchObject(
        {
          name: "Rice",
          category: "Other Products",
          purchase_price: 10000,
          selling_price: 15000,
        },
      );
      expect(
        products.find((p: { id: number }) => p.id === juice),
      ).toMatchObject({
        name: "Juice",
        category: "Drinks",
        purchase_price: 10000,
        selling_price: 15000,
      });
      if (hasDrinks)
        expect(s.one("SELECT id FROM categories WHERE name='Drinks'").id).toBe(
          drinksBefore,
        );
      expect(s.db.pragma("foreign_key_check")).toEqual([]);
      s.db.close();
      s = new StoreService(openDatabase(filename));
      expect(
        s.one("SELECT COUNT(*) AS n FROM categories WHERE name='Drinks'").n,
      ).toBe(1);
    },
  );
  it("accepts version-4 backups and migrates them without losing existing balances", async () => {
    s.dispatch("customer.save", {
      name: "Previous customer",
      opening_balance: 5000,
    });
    removeKhataSchema();
    s.db.exec(
      "DROP TABLE loan_repayments; DROP TABLE loans; DELETE FROM schema_migrations WHERE version>=5;",
    );
    const backup = await createBackup(
      s,
      filename,
      backupDirectory("old-backup"),
    );
    expect(validateBackup(backup)).toBe(true);
    await restoreBackup(s, filename, backup);
    s.dispatch("login", { username: "owner", password: "owner-password" });
    expect(s.dispatch("customers")[0].balance).toBe(5000);
    expect(s.dispatch("loans")).toEqual([]);
    expect(
      s.one("SELECT MAX(version) AS version FROM schema_migrations").version,
    ).toBe(DATABASE_VERSION);
  });
  it("preserves loans and repayment history through restart and backup restore", async () => {
    const id = s.dispatch("loan.create", {
      direction: "given",
      name: "Loan contact",
      amount: 100000,
      date: "2024-01-01",
      payment_method: "Bank Transfer",
      request_id: randomUUID(),
    });
    s.dispatch("loan.repay", {
      loan_id: id,
      amount: 25000,
      date: "2024-01-02",
      payment_method: "Bank Transfer",
      request_id: randomUUID(),
    });
    s.db.close();
    s = new StoreService(openDatabase(filename));
    s.dispatch("login", { username: "owner", password: "owner-password" });
    expect(s.dispatch("loan.detail", id).balance).toBe(75000);
    const backup = await createBackup(
      s,
      filename,
      backupDirectory("loan-backup"),
    );
    s.dispatch("loan.repay", {
      loan_id: id,
      amount: 75000,
      date: "2024-01-03",
      payment_method: "Bank Transfer",
      request_id: randomUUID(),
    });
    expect(s.dispatch("loan.detail", id).balance).toBe(0);
    await restoreBackup(s, filename, backup);
    s.dispatch("login", { username: "owner", password: "owner-password" });
    const detail = s.dispatch("loan.detail", id);
    expect(detail.balance).toBe(75000);
    expect(detail.repayments).toHaveLength(1);
  });
  it("upgrades an existing version-3 store without changing accounts or balances", () => {
    s.dispatch("customer.save", {
      name: "Existing customer",
      opening_balance: 34500,
    });
    s.dispatch("supplier.save", {
      name: "Existing supplier",
      opening_balance: 67800,
    });
    removeKhataSchema();
    s.db.exec(
      "DROP TABLE loan_repayments; DROP TABLE loans; DROP INDEX idx_sales_customer; DROP INDEX idx_purchases_supplier; DROP INDEX idx_returns_date; DROP INDEX idx_expenses_date; DELETE FROM schema_migrations WHERE version>=4;",
    );
    s.db.close();
    s = new StoreService(openDatabase(filename));
    s.dispatch("login", { username: "owner", password: "owner-password" });
    expect(s.dispatch("customers")[0].balance).toBe(34500);
    expect(s.dispatch("suppliers")[0].balance).toBe(67800);
    expect(s.dispatch("finance.status")).toEqual({ configured: false });
    expect(
      s.one("SELECT MAX(version) AS version FROM schema_migrations").version,
    ).toBe(DATABASE_VERSION);
    expect(s.db.pragma("integrity_check", { simple: true })).toBe("ok");
  });
  it("backs up live WAL records using SQLite backup and validates the snapshot", async () => {
    s.dispatch("customer.save", { name: "Recorded before backup" });
    const backup = await createBackup(s, filename, backupDirectory("backups"));
    expect(validateBackup(backup)).toBe(true);
    expect(readFileSync(backup).subarray(0, 15).toString()).toBe(
      "SQLite format 3",
    );
    s.dispatch("customer.save", { name: "After backup" });
    const originalUser = s.user;
    await restoreBackup(s, filename, backup);
    expect(s.user).toBeNull();
    s.dispatch("login", { username: "owner", password: "owner-password" });
    expect(s.dispatch("customers")).toHaveLength(1);
    expect(s.user?.id).toBe(originalUser?.id);
    expect(s.db.pragma("integrity_check", { simple: true })).toBe("ok");
  });
  it("rejects corrupt backups before altering the live database", async () => {
    const corrupt = join(root, "bad.db");
    writeFileSync(corrupt, "not a database");
    await expect(restoreBackup(s, filename, corrupt)).rejects.toThrow();
    expect(s.status().initialized).toBe(true);
    expect(s.user?.username).toBe("owner");
  });
  it("preserves accounts and local records across a process restart", () => {
    s.dispatch("finance.password.set", {
      administrator_password: "owner-password",
      privacy_password: "persistent-private-password",
    });
    const previous = s.dispatch("finance.unlock", {
      password: "persistent-private-password",
    });
    s.dispatch("supplier.save", {
      name: "Persistent supplier",
      opening_balance: 12345,
    });
    s.db.close();
    s = new StoreService(openDatabase(filename));
    expect(s.user).toBeNull();
    s.dispatch("login", { username: "owner", password: "owner-password" });
    expect(s.dispatch("suppliers")[0].balance).toBe(12345);
    expect(s.one("SELECT COUNT(*) AS n FROM schema_migrations").n).toBe(
      DATABASE_VERSION,
    );
    expect(s.dispatch("finance.status")).toEqual({ configured: true });
    expect(() =>
      s.dispatch("finance.summary", {
        token: previous.token,
        period: "daily",
        date: "2024-01-01",
      }),
    ).toThrow("locked");
    expect(
      s.dispatch("finance.unlock", { password: "persistent-private-password" })
        .token,
    ).not.toBe(previous.token);
  });
  it("roundtrips quoted CSV fields and neutralizes spreadsheet formulas", () => {
    const output = csv([
      {
        name: 'Rice, "Premium"',
        description: "Line one\nLine two",
        formula: "=cmd()",
        amount: 100,
      },
    ]);
    const rows = parseCSV(output);
    expect(rows[1][0]).toBe('Rice, "Premium"');
    expect(rows[1][1]).toContain("\n");
    expect(rows[1][2]).toBe("'=cmd()");
    expect(() => parseCSV('name\n"bad')).toThrow();
  });
  it("creates genuine paginated PDF reports using offline fonts", async () => {
    const file = join(root, "report.pdf");
    await pdfReport(
      file,
      "Sales report",
      Array.from({ length: 150 }, (_, i) => ({
        invoice: `SAL-${i}`,
        total: 12345,
        quantity: 1250,
      })),
      s.settings(),
    );
    expect(readFileSync(file).subarray(0, 4).toString()).toBe("%PDF");
    expect(readFileSync(file).length).toBeGreaterThan(2000);
  });
  it("escapes receipt content and calculates discounts without inventing contact details", () => {
    const html = receiptHTML({
      settings: s.settings(),
      invoice: "SAL-1",
      created_at: "2026-11-29 12:00:00",
      cashier: "Owner",
      items: [
        {
          product_name: "<script>alert(1)</script>",
          quantity: 1250,
          unit_price: 10000,
          total: 12000,
          discount: 500,
        },
      ],
      total: 12000,
      paid: 12000,
      change: 500,
      payment_method: "Cash",
    });
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("[Business Address]");
    expect(html).toContain("125.00");
    expect(html).toContain("5.00");
    expect(html).toContain('--receipt-logo: url("data:image/png;base64,');
    expect(html).toContain('class="receipt-logo" role="img"');
    expect(html).toContain('class="receipt-watermark"');
    expect(escapeHTML('"<>&')).toBe("&quot;&lt;&gt;&amp;");
  });
  it("uses a configured receipt logo and identifies full and partial khata payments", () => {
    const logo = "data:image/png;base64,custom-store-logo";
    const sale = {
      settings: { ...s.settings(), logo_data: logo, receipt_width: "58" },
      invoice: "SAL-KHATA",
      created_at: "2026-11-30 11:19:00",
      cashier: "Owner",
      customer: "Customer & family",
      items: [
        {
          product_name: "Lays",
          quantity: 7000,
          unit_price: 5000,
          discount: 0,
          total: 35000,
        },
      ],
      total: 35000,
      paid: 0,
      payment_method: "Cash",
    };
    const unpaid = receiptHTML(sale);
    expect(unpaid.match(new RegExp(logo, "g"))).toHaveLength(1);
    expect(unpaid).toContain("Customer &amp; family");
    expect(unpaid).toContain("<strong>Pay later / Khata</strong>");
    expect(unpaid).toContain("<strong>350.00</strong>");
    const partial = receiptHTML({ ...sale, paid: 10000, received: 10000 });
    expect(partial).toContain("Cash + Khata");
    expect(partial).toContain("<strong>250.00</strong>");
    const cash = receiptHTML({
      ...sale,
      paid: 35000,
      received: 50000,
      change_due: 15000,
    });
    expect(cash).not.toContain('class="total-row khata"');
    expect(cash).toContain("<span>Paid</span><span>350.00</span>");
    expect(cash).toContain("<span>Amount received</span><span>500.00</span>");
    expect(cash).toContain("<span>Change</span><span>150.00</span>");
  });
});
