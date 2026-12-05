import { test, expect, _electron as electron } from "@playwright/test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";

test("products record measured opening stock and expiry, with automatic batch references", async () => {
  test.setTimeout(120000);
  const root = mkdtempSync(join(tmpdir(), "saleem-product-stock-"));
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
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    let modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await modal
      .getByLabel("Product name", { exact: true })
      .fill("Opening Rice");
    await modal.getByLabel("Barcode / internal code").fill("OPENING-RICE");
    const catalog = await call("catalog");
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption(String(catalog.categories[0].id));
    await modal
      .getByLabel("Selling unit", { exact: true })
      .selectOption({ label: "Litre" });
    await expect(
      modal.getByLabel("Quantity", { exact: true }).locator(".."),
    ).toContainText("Litre");
    await modal
      .getByLabel("Selling unit", { exact: true })
      .selectOption({ label: "Kilogram" });
    await expect(
      modal.getByLabel("Quantity", { exact: true }).locator(".."),
    ).toContainText("Kilogram");
    await modal
      .getByLabel("Stock source", { exact: true })
      .selectOption("opening");
    await modal.getByLabel("Quantity", { exact: true }).fill("2.5");
    await modal.getByLabel("Expiry date", { exact: true }).fill("2099-06-30");
    await modal
      .getByLabel("Reference purchase price (PKR)", { exact: true })
      .fill("100");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("150");
    await expect(modal.getByLabel(/Batch number/i)).toHaveCount(0);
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
      expect(
        await modal.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      for (const label of ["Product name", "Quantity", "Expiry date"]) {
        const input = modal.getByLabel(label, { exact: true });
        await input.scrollIntoViewIfNeeded();
        await expect(input).toBeInViewport();
      }
      await modal.screenshot({ path: `output/add-product-${size.width}.png` });
    }
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setBounds({ width: 1366, height: 768 }),
    );
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    let rice = (await call("catalog")).products.find(
      (product: any) => product.barcode === "OPENING-RICE",
    );
    expect(rice).toMatchObject({
      stock: 2500,
      sellable_stock: 2500,
      unit: "Kilogram",
      expiry_tracking: 1,
      next_expiry: "2099-06-30",
    });
    const opening = db
      .prepare("SELECT * FROM product_batches WHERE product_id=?")
      .get(rice.id) as any;
    expect(opening).toMatchObject({
      purchase_id: null,
      supplier_id: null,
      received: 2500,
      remaining: 2500,
      unit_cost: 10000,
      cost_remaining: 25000,
      expiry_date: "2099-06-30",
    });
    expect(opening.batch_number).toMatch(/^OPEN-/);
    expect(
      db
        .prepare(
          "SELECT quantity,cost_change,type FROM inventory_movements WHERE batch_id=?",
        )
        .get(opening.id),
    ).toEqual({ quantity: 2500, cost_change: 25000, type: "opening" });
    for (const table of [
      "purchases",
      "payments",
      "cash_movements",
      "expenses",
    ]) {
      expect(
        (
          db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as {
            n: number;
          }
        ).n,
      ).toBe(0);
    }

    await page
      .getByRole("button", { name: "Edit Opening Rice", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Edit product", exact: true });
    await modal
      .getByLabel("Description", { exact: true })
      .fill("Measured in kilograms");
    await modal
      .getByRole("button", { name: "Save product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    rice = (await call("catalog")).products.find(
      (product: any) => product.id === rice.id,
    );
    expect(rice.stock).toBe(2500);
    expect(
      (
        db
          .prepare(
            "SELECT COUNT(*) AS n FROM product_batches WHERE product_id=?",
          )
          .get(rice.id) as { n: number }
      ).n,
    ).toBe(1);
    const payload = {
      name: "Retry Rice",
      barcode: "RETRY-RICE",
      category_id: rice.category_id,
      unit_id: rice.unit_id,
      purchase_price: 10000,
      selling_price: 15000,
      min_stock: 0,
      expiry_tracking: true,
    };
    await expect(
      call("product.save", {
        ...payload,
        id: rice.id,
        unit_id: catalog.units.find((unit: any) => unit.name === "Litre").id,
      }),
    ).rejects.toThrow(/selling unit/i);
    const openingStock = {
      quantity: 1250,
      expiry_date: "2099-12-31",
      request_id: crypto.randomUUID(),
    };
    const retryPayload = { ...payload, opening_stock: openingStock };
    const retryId = await call("product.save", retryPayload);
    expect(await call("product.save", retryPayload)).toBe(retryId);
    expect(
      (
        db
          .prepare(
            "SELECT COUNT(*) AS n FROM product_batches WHERE product_id=?",
          )
          .get(retryId) as { n: number }
      ).n,
    ).toBe(1);
    expect(
      (
        db
          .prepare(
            "SELECT SUM(remaining) AS quantity FROM product_batches WHERE product_id=?",
          )
          .get(retryId) as { quantity: number }
      ).quantity,
    ).toBe(1250);
    const autoExpiryId = await call("product.save", {
      ...payload,
      name: "Automatic expiry tracking",
      barcode: "AUTO-EXPIRY",
      expiry_tracking: false,
      opening_stock: { ...openingStock, request_id: crypto.randomUUID() },
    });
    expect(
      (await call("catalog")).products.find(
        (product: any) => product.id === autoExpiryId,
      ).expiry_tracking,
    ).toBe(1);
    await expect(
      call("product.save", {
        ...payload,
        id: rice.id,
        opening_stock: { ...openingStock, request_id: crypto.randomUUID() },
      }),
    ).rejects.toThrow(/opening|new product/i);
    const before = (
      db.prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number }
    ).n;
    for (const patch of [
      { quantity: -1000, expiry_date: "2099-12-31" },
      { quantity: 1000, expiry_date: null },
      { quantity: 1000, expiry_date: "2000-01-01" },
    ]) {
      await expect(
        call("product.save", {
          ...payload,
          name: "Invalid opening",
          barcode: crypto.randomUUID(),
          opening_stock: { ...patch, request_id: crypto.randomUUID() },
        }),
      ).rejects.toThrow();
    }
    await expect(
      call("product.save", {
        ...payload,
        name: "Duplicate barcode opening",
        brand: "Rollback opening brand",
        barcode: "OPENING-RICE",
        opening_stock: { ...openingStock, request_id: crypto.randomUUID() },
      }),
    ).rejects.toThrow();
    expect(
      (db.prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number })
        .n,
    ).toBe(before);
    expect(
      db
        .prepare("SELECT id FROM brands WHERE name='Rollback opening brand'")
        .get(),
    ).toBeUndefined();

    const supplier = await call("supplier.save", { name: "Rice supplier" });
    await page
      .getByRole("button", { name: "Inventory & Expiry", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Receive stock", exact: true });
    await modal
      .getByLabel("Supplier", { exact: true })
      .selectOption(String(supplier));
    await modal
      .getByLabel("Add product to purchase")
      .selectOption(String(rice.id));
    await expect(modal.getByLabel(/Batch number/i)).toHaveCount(0);
    await expect(
      modal.getByText("Quantity in Kilogram", { exact: true }),
    ).toBeVisible();
    await modal.getByLabel("Purchase quantity 1").fill("1.25");
    await modal.getByLabel("Purchase cost 1").fill("120");
    await modal.getByLabel("Expiry date 1").fill("2099-12-31");
    await modal
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    rice = (await call("catalog")).products.find(
      (product: any) => product.id === rice.id,
    );
    expect(rice).toMatchObject({
      stock: 3750,
      sellable_stock: 3750,
      unit: "Kilogram",
      next_expiry: "2099-06-30",
    });
    const received = db
      .prepare(
        "SELECT * FROM product_batches WHERE product_id=? AND purchase_id IS NOT NULL",
      )
      .get(rice.id) as any;
    expect(received).toMatchObject({
      received: 1250,
      unit_cost: 12000,
      cost_remaining: 15000,
      expiry_date: "2099-12-31",
      supplier_id: supplier,
    });
    expect(received.batch_number).toBeTruthy();
    expect(
      (
        db
          .prepare("SELECT balance FROM suppliers WHERE id=?")
          .get(supplier) as { balance: number }
      ).balance,
    ).toBe(15000);
    expect(
      (db.prepare("SELECT COUNT(*) AS n FROM purchases").get() as { n: number })
        .n,
    ).toBe(1);
    expect(db.pragma("foreign_key_check")).toEqual([]);
    await call("cash.open", { opening: 100000 });
    await page.reload();
    await page
      .getByRole("button", { name: "POS / New Sale", exact: true })
      .click();
    const scan = page.getByLabel("Scan barcode or search products");
    await scan.fill("OPENING-RICE");
    await scan.press("Enter");
    await page
      .getByLabel("Quantity for Opening Rice", { exact: true })
      .fill("0.5");
    await page.getByLabel("Amount received", { exact: true }).fill("75");
    await page.getByRole("button", { name: "Complete sale" }).click();
    await expect(
      page.getByRole("dialog", { name: "Sale completed", exact: true }),
    ).toBeVisible();
    const sold = (await call("sales"))[0];
    expect(await call("sale.detail", sold.id)).toMatchObject({
      total: 7500,
      cost: 5000,
    });
    expect(
      (await call("catalog")).products.find(
        (product: any) => product.id === rice.id,
      ).sellable_stock,
    ).toBe(3250);
    expect(
      (
        db
          .prepare("SELECT cost_remaining FROM product_batches WHERE id=?")
          .get(opening.id) as { cost_remaining: number }
      ).cost_remaining,
    ).toBe(20000);
  } finally {
    db?.close();
    await app.close();
  }
});
