import { test, expect, _electron as electron } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { parseCSV } from "../../electron/files";

test("private finances total sales and profit across inclusive date ranges and all time", async () => {
  test.setTimeout(120000);
  const root = mkdtempSync(join(tmpdir(), "saleem-finance-range-"));
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: root,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  const app = await electron.launch({
    args: [resolve(process.env.SALEEM_TEST_ASAR || "dist-electron/main.cjs")],
    env,
  });
  let db: Database.Database | undefined;
  try {
    const page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    const call = (action: string, payload?: unknown) =>
      page.evaluate(
        ({ action, payload }) => window.store.call(action, payload),
        { action, payload },
      );
    await call("setup", {
      username: "owner",
      name: "Owner",
      password: "owner-password-123",
    });
    db = new Database(join(root, "database", "saleem_store.db"));
    await call("finance.password.set", {
      administrator_password: "owner-password-123",
      privacy_password: "finance-private-password",
    });
    const access = await call("finance.unlock", {
      password: "finance-private-password",
    });
    const summary = (period: object) =>
      call("finance.summary", { token: access.token, ...period });
    await expect(summary({ period: "all" })).resolves.toMatchObject({
      revenue: 0,
      gross_profit: 0,
      net_profit: 0,
    });
    await call("cash.open", { opening: 1000000 });
    const product = await call("product.save", {
      name: "Rice",
      barcode: "FINANCE-RICE",
      category_id: 2,
      unit_id: 1,
      purchase_price: 10000,
      selling_price: 20000,
      min_stock: 0,
      expiry_tracking: false,
    });
    const supplier = await call("supplier.save", { name: "Finance supplier" });
    const customer = await call("customer.save", { name: "Khata customer" });
    await call("purchase.complete", {
      supplier_id: supplier,
      date: "2023-12-01",
      paid: 0,
      payment_method: "Cash",
      request_id: crypto.randomUUID(),
      items: [
        {
          product_id: product,
          quantity: 10000,
          unit_cost: 10000,
          batch_number: "FINANCE",
          expiry_date: null,
        },
      ],
    });
    let firstSale: any;
    for (const [index, timestamp] of [
      "2023-12-31 23:59:59",
      "2024-01-01 00:00:00",
      "2024-01-31 23:59:59",
      "2024-02-01 00:00:00",
    ].entries()) {
      const sale = await call("sale.complete", {
        items: [
          {
            product_id: product,
            quantity: index === 1 ? 2000 : 1000,
            unit_price: 20000,
            discount: index === 0 ? 1000 : 0,
          },
        ],
        discount: index === 0 ? 1000 : 0,
        received: index === 1 ? 0 : index === 0 ? 18000 : 20000,
        customer_id: index === 1 ? customer : null,
        payment_method: "Cash",
        request_id: crypto.randomUUID(),
      });
      if (index === 0) firstSale = sale;
      db.prepare("UPDATE sales SET created_at=? WHERE id=?").run(
        timestamp,
        sale.id,
      );
    }
    await call("return.complete", {
      sale_id: firstSale.id,
      items: [
        { sale_item_id: firstSale.items[0].id, quantity: 1000, restock: true },
      ],
      payment_method: "Cash",
      reason: "Unopened product returned",
    });
    db.prepare(
      "UPDATE sale_returns SET created_at='2024-01-15 12:00:00'",
    ).run();
    const batch = db
      .prepare("SELECT id FROM product_batches WHERE batch_number='FINANCE'")
      .get() as { id: number };
    await call("inventory.adjust", {
      batch_id: batch.id,
      quantity: -1000,
      reason: "damage",
      note: "Damaged rice packaging",
    });
    db.prepare(
      "UPDATE inventory_movements SET created_at='2024-01-20 12:00:00' WHERE type='damage'",
    ).run();
    for (const [date, amount] of [
      ["2024-01-10", 2000],
      ["2024-02-02", 3000],
      ["2023-12-30", 9000],
    ] as const) {
      await call("expense.save", {
        category: "Transport",
        amount,
        date,
        payment_method: "Cash",
      });
      if (amount === 9000) {
        const expense = db
          .prepare("SELECT id FROM expenses WHERE date=?")
          .get(date) as { id: number };
        await call("expense.void", expense.id);
      }
    }
    const january = { from: "2024-01-01", to: "2024-01-31" };
    const expectedJanuary = {
      ...january,
      revenue: 42000,
      cost: 20000,
      gross_profit: 22000,
      expenses: 2000,
      stock_loss: 10000,
      net_profit: 10000,
    };
    await expect(
      summary({ period: "range", ...january }),
    ).resolves.toMatchObject(expectedJanuary);
    await expect(
      summary({ period: "monthly", date: "2024-01-15" }),
    ).resolves.toMatchObject(expectedJanuary);
    await expect(
      summary({ period: "range", from: "2024-01-31", to: "2024-01-31" }),
    ).resolves.toMatchObject({ revenue: 20000, net_profit: 10000 });
    await expect(
      summary({ period: "range", from: "2022-01-01", to: "2022-12-31" }),
    ).resolves.toMatchObject({ revenue: 0, net_profit: 0 });
    await expect(
      summary({ period: "range", from: "2024-02-01", to: "2024-01-01" }),
    ).rejects.toThrow("From date");
    await expect(
      summary({ period: "range", from: "2024-02-30", to: "2024-03-01" }),
    ).rejects.toThrow();
    const overall = {
      from: "2023-12-31",
      to: "2024-02-02",
      revenue: 80000,
      cost: 40000,
      gross_profit: 40000,
      expenses: 5000,
      stock_loss: 10000,
      net_profit: 25000,
    };
    await expect(summary({ period: "all" })).resolves.toMatchObject(overall);
    await call("finance.lock", { token: access.token });
    await expect(summary({ period: "all" })).rejects.toThrow("locked");
    await expect(summary({ period: "range", ...january })).rejects.toThrow(
      "locked",
    );

    await page.reload();
    await page
      .getByRole("button", { name: "View private profit and balances" })
      .click();
    const panel = page.getByRole("dialog", {
      name: "Private profit & balances",
    });
    await expect(panel.locator(".finance-profit-grid")).toHaveCount(0);
    await panel
      .getByLabel("Privacy password", { exact: true })
      .fill("finance-private-password");
    await panel
      .getByRole("button", { name: "Unlock finances", exact: true })
      .click();
    await panel.getByLabel("Private report from date").fill(january.from);
    await panel.getByLabel("Private report to date").fill(january.to);
    await expect(
      panel.getByRole("region", { name: "Total sales", exact: true }),
    ).toContainText("420.00");
    await expect(
      panel.getByRole("region", { name: "Total profit", exact: true }),
    ).toContainText("100.00");
    await panel.getByLabel("Private report from date").fill("2024-02-01");
    await expect(panel.getByRole("alert")).toContainText("From date");
    await expect(panel.locator(".finance-profit-grid")).toHaveCount(0);
    await panel.getByRole("button", { name: "All time", exact: true }).click();
    await expect(
      panel.getByRole("region", { name: "Total sales", exact: true }),
    ).toContainText("800.00");
    await expect(
      panel.getByRole("region", { name: "Total profit", exact: true }),
    ).toContainText("250.00");
    await expect(panel.locator(".finance-range")).toContainText("All time");
    await expect(panel.getByLabel("Private report from date")).toHaveCount(0);
    mkdirSync("output", { recursive: true });
    for (const size of [
      { width: 1366, height: 768 },
      { width: 1024, height: 700 },
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, size) =>
          BrowserWindow.getAllWindows()[0].setBounds(size),
        size,
      );
      await expect(panel).toBeVisible();
      expect(
        await panel.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      await panel.screenshot({
        path: `output/private-finance-${size.width}.png`,
      });
    }
    await panel
      .getByRole("button", { name: "Date range", exact: true })
      .click();
    await panel.getByLabel("Private report from date").fill(january.from);
    await expect(panel.getByLabel("Private report to date")).toHaveValue(
      january.to,
    );
    await expect(
      panel.getByRole("region", { name: "Total profit", exact: true }),
    ).toContainText("100.00");
    expect(
      await panel.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await panel.screenshot({ path: "output/private-finance-date-range.png" });
    const exportPath = join(root, "finance.csv");
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    }, exportPath);
    await panel.getByRole("button", { name: "CSV", exact: true }).click();
    await expect.poll(() => existsSync(exportPath)).toBe(true);
    const rows = parseCSV(readFileSync(exportPath, "utf8"));
    expect(
      Object.fromEntries(
        rows[0].map((key, index) => [key, Number(rows[1][index])]),
      ),
    ).toMatchObject({ revenue: 42000, net_profit: 10000 });
    await page.reload();
    await expect(panel).not.toBeVisible();
    await call("user.save", {
      username: "counter",
      name: "Cashier",
      password: "cashier-password",
      role: "cashier",
    });
    await call("login", { username: "counter", password: "cashier-password" });
    await expect(summary({ period: "all" })).rejects.toThrow(
      /Administrator|not permitted/,
    );
    await expect(summary({ period: "range", ...january })).rejects.toThrow(
      /Administrator|not permitted/,
    );
  } finally {
    db?.close();
    await app.close();
  }
});
