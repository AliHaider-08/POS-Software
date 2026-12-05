import { test, expect, _electron as electron } from "@playwright/test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("inventory shows batch prices and remaining totals across categories", async () => {
  test.setTimeout(120000);
  const root = mkdtempSync(join(tmpdir(), "saleem-inventory-prices-"));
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
  let app = await electron.launch({
    args: [resolve("dist-electron/main.cjs")],
    env,
  });
  try {
    let page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    const call = (action: string, payload?: unknown) =>
      page.evaluate(
        ({ action, payload }) => window.store.call(action, payload),
        { action, payload },
      );
    await call("setup", {
      name: "Owner",
      username: "owner",
      password: "owner-password-123",
    });
    expect((await call("inventory")).batches).toEqual([]);
    expect((await call("catalog")).products).toEqual([]);
    const catalog = await call("catalog");
    const first = catalog.categories.find(
      (c: any) => c.name === "Household Items",
    );
    const second = catalog.categories.find(
      (c: any) => c.name === "Personal Care",
    );
    const kilogram = catalog.units.find((u: any) => u.name === "Kilogram");
    const piece = catalog.units.find((u: any) => u.name === "Piece");
    const riceInput = {
      name: "Price Test Rice",
      barcode: "PRICE-RICE",
      category_id: first.id,
      unit_id: kilogram.id,
      purchase_price: 10000,
      selling_price: 15000,
      min_stock: 0,
      expiry_tracking: true,
    };
    const rice = await call("product.save", {
      ...riceInput,
      opening_stock: {
        quantity: 2500,
        expiry_date: "2099-06-30",
        request_id: crypto.randomUUID(),
      },
    });
    const soapInput = {
      name: "Price Test Soap",
      barcode: "PRICE-SOAP",
      category_id: second.id,
      unit_id: piece.id,
      purchase_price: 4000,
      selling_price: 6000,
      min_stock: 0,
      expiry_tracking: false,
    };
    const soap = await call("product.save", {
      ...soapInput,
      opening_stock: {
        quantity: 3000,
        expiry_date: null,
        request_id: crypto.randomUUID(),
      },
    });
    const supplier = await call("supplier.save", {
      name: "Price Test Supplier",
    });
    await call("purchase.complete", {
      supplier_id: supplier,
      date: new Date().toISOString().slice(0, 10),
      paid: 0,
      payment_method: "Cash",
      items: [
        {
          product_id: rice,
          quantity: 1250,
          unit_cost: 12000,
          expiry_date: "2099-07-31",
        },
      ],
      request_id: crypto.randomUUID(),
    });
    // A changed catalog reference cost must not overwrite earlier batch costs.
    await call("product.save", {
      ...riceInput,
      id: rice,
      purchase_price: 13000,
      selling_price: 16000,
    });
    const inventory = await call("inventory");
    const opening = inventory.batches.find(
      (b: any) => b.product_id === rice && !b.purchase_id,
    );
    const received = inventory.batches.find(
      (b: any) => b.product_id === rice && b.purchase_id,
    );
    const soapBatch = inventory.batches.find((b: any) => b.product_id === soap);
    await call("inventory.adjust", {
      batch_id: opening.id,
      quantity: -500,
      reason: "count",
      note: "Correct remaining quantity",
    });
    await page.reload();
    await page
      .getByRole("button", { name: "Inventory & Expiry", exact: true })
      .click();
    const row = (batch: any) =>
      page.getByRole("row").filter({ hasText: batch.batch_number });
    const profit = (batch: any) => row(batch).locator(".inventory-profit");
    await expect(page.getByRole("columnheader").nth(9)).toHaveText(
      "Sale total",
    );
    await expect(page.getByRole("columnheader").nth(10)).toHaveText("Profit");
    await expect(page.getByRole("columnheader").nth(11)).toHaveText("Status");
    // Per-unit costs, fractional stock, and each batch's own purchase cost.
    await expect(row(opening).getByRole("cell")).toHaveText([
      /Price Test Rice/,
      "2 Kilogram",
      first.name,
      opening.batch_number,
      "—",
      /2099/,
      /100\.00/,
      /160\.00/,
      /200\.00/,
      /320\.00/,
      /120\.00.*60\.00.*\/ kg/,
      "Available",
      "Adjust",
    ]);
    await expect(row(received).getByRole("cell")).toHaveText([
      /Price Test Rice/,
      "1.25 Kilogram",
      first.name,
      received.batch_number,
      "Price Test Supplier",
      /2099/,
      /120\.00/,
      /160\.00/,
      /150\.00/,
      /200\.00/,
      /50\.00.*40\.00.*\/ kg/,
      "Available",
      "Adjust",
    ]);
    await expect(row(soapBatch).getByRole("cell")).toHaveText([
      /Price Test Soap/,
      "3 items",
      second.name,
      soapBatch.batch_number,
      "—",
      "—",
      /40\.00/,
      /60\.00/,
      /120\.00/,
      /180\.00/,
      /60\.00.*20\.00.*\/ item \/ pack/,
      "Available",
      "Adjust",
    ]);
    await expect(
      page.getByRole("heading", {
        name: "Add products and quantities. Then sell.",
      }),
    ).toHaveCount(0);
    await page.getByLabel("Category filter").selectOption(String(second.id));
    await expect(row(opening)).toHaveCount(0);
    await expect(row(soapBatch)).toBeVisible();
    await expect(profit(soapBatch).locator("b")).toHaveText(/60\.00/);
    await expect(profit(soapBatch).locator("b")).toHaveClass("success-text");
    await page.getByLabel("Category filter").selectOption(String(first.id));
    const search = page.getByPlaceholder("Search product, barcode or batch…");
    await search.fill("Price Test Supplier");
    await expect(row(opening)).toHaveCount(0);
    await expect(row(received)).toBeVisible();
    await expect(profit(received).locator("b")).toHaveText(/50\.00/);
    await page.getByLabel("Expiry filter").selectOption("expired");
    await expect(
      page.getByText("No stock batches found", { exact: true }),
    ).toBeVisible();
    await page.getByLabel("Expiry filter").selectOption("all");
    await search.fill("");
    await page.getByLabel("Category filter").selectOption("all");
    mkdirSync("output", { recursive: true });
    for (const width of [1366, 1024]) {
      await app.evaluate(({ BrowserWindow }, width) => {
        BrowserWindow.getAllWindows()[0].setBounds({ width, height: 768 });
      }, width);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      const scroll = page.locator(".table-scroll");
      await scroll.evaluate((element) => {
        element.scrollLeft = element.scrollWidth;
      });
      await row(received).getByRole("cell").nth(10).scrollIntoViewIfNeeded();
      await expect(row(received).getByRole("cell").nth(10)).toBeInViewport();
      await page.screenshot({
        path: `output/inventory-profit-${width}.png`,
        fullPage: true,
      });
      await scroll.evaluate((element) => {
        element.scrollLeft = 0;
      });
      await page.screenshot({
        path: `output/inventory-prices-${width}.png`,
        fullPage: true,
      });
    }
    await call("inventory.adjust", {
      batch_id: received.id,
      quantity: -1250,
      reason: "count",
      note: "Deplete remaining batch",
    });
    await page.reload();
    await page
      .getByRole("button", { name: "Inventory & Expiry", exact: true })
      .click();
    await expect(row(received).getByRole("cell").nth(8)).toHaveText(/0\.00/);
    await expect(row(received).getByRole("cell").nth(9)).toHaveText(/0\.00/);
    await expect(profit(received).locator("b")).toHaveText(/0\.00/);
    await expect(profit(received).locator("b")).toHaveClass("muted");
    await expect(profit(received).locator("small")).toHaveText(/40\.00.*\/ kg/);
    // Saving through the stock form refreshes quantities and totals immediately.
    await row(soapBatch)
      .getByRole("button", { name: "Adjust", exact: true })
      .click();
    const adjust = page.getByRole("dialog", { name: "Adjust batch stock" });
    await adjust.getByLabel("Quantity change", { exact: true }).fill("-1");
    await adjust.getByLabel("Reason", { exact: true }).selectOption("count");
    await adjust
      .getByLabel("Explanation", { exact: true })
      .fill("Count the actual remaining items");
    await adjust
      .getByRole("button", { name: "Record adjustment", exact: true })
      .click();
    await expect(adjust).not.toBeVisible();
    await expect(row(soapBatch).getByRole("cell").nth(1)).toHaveText("2 items");
    await expect(row(soapBatch).getByRole("cell").nth(8)).toHaveText(/80\.00/);
    await expect(row(soapBatch).getByRole("cell").nth(9)).toHaveText(/120\.00/);
    await expect(profit(soapBatch).locator("b")).toHaveText(/40\.00/);
    await expect(profit(soapBatch).locator("small")).toHaveText(
      /20\.00.*\/ item \/ pack/,
    );
    await call("cash.open", { opening: 0 });
    await call("sale.complete", {
      items: [
        { product_id: soap, quantity: 1000, unit_price: 6000, discount: 0 },
      ],
      discount: 0,
      received: 6000,
      payment_method: "Cash",
      customer_id: null,
      request_id: crypto.randomUUID(),
    });
    await page.getByRole("button", { name: "Dashboard", exact: true }).click();
    await page
      .getByRole("button", { name: "Inventory & Expiry", exact: true })
      .click();
    await expect(row(soapBatch).getByRole("cell").nth(1)).toHaveText("1 item");
    await expect(row(soapBatch).getByRole("cell").nth(8)).toHaveText(/40\.00/);
    await expect(row(soapBatch).getByRole("cell").nth(9)).toHaveText(/60\.00/);
    await expect(profit(soapBatch).locator("b")).toHaveText(/20\.00/);
    // Restart against the same isolated database to prove the values are stored.
    await app.close();
    app = await electron.launch({
      args: [resolve("dist-electron/main.cjs")],
      env,
    });
    page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await call("login", { username: "owner", password: "owner-password-123" });
    await page.reload();
    await page
      .getByRole("button", { name: "Inventory & Expiry", exact: true })
      .click();
    await expect(row(soapBatch).getByRole("cell").nth(1)).toHaveText("1 item");
    await expect(row(soapBatch).getByRole("cell").nth(8)).toHaveText(/40\.00/);
    await expect(row(soapBatch).getByRole("cell").nth(9)).toHaveText(/60\.00/);
    await expect(profit(soapBatch).locator("b")).toHaveText(/20\.00/);
    // Current prices can produce a loss or zero margin. Earlier batch costs
    // remain authoritative even after the catalog's reference cost changes.
    for (const [sellingPrice, total, tone] of [
      [3500, /-.*5\.00/, "danger-text"],
      [4000, /0\.00/, "muted"],
    ] as const) {
      await call("product.save", {
        ...soapInput,
        id: soap,
        purchase_price: 9000,
        selling_price: sellingPrice,
      });
      await page
        .getByRole("button", { name: "Dashboard", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Inventory & Expiry", exact: true })
        .click();
      await expect(row(soapBatch).getByRole("cell").nth(6)).toHaveText(
        /40\.00/,
      );
      await expect(row(soapBatch).getByRole("cell").nth(8)).toHaveText(
        /40\.00/,
      );
      await expect(profit(soapBatch).locator("b")).toHaveText(total);
      await expect(profit(soapBatch).locator("b")).toHaveClass(tone);
      await expect(profit(soapBatch).locator("small")).toHaveText(total);
    }
  } finally {
    await app.close();
  }
});
