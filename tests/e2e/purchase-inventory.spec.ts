import { test, expect, _electron as electron } from "@playwright/test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("save a supplier purchase first, restart, then add its products to inventory once", async () => {
  test.setTimeout(120000);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-purchase-inventory-")),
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
    const call = (action: string, payload?: unknown): Promise<any> =>
      page.evaluate(
        ({ action, payload }) => window.store.call(action, payload),
        { action, payload },
      );
    await call("setup", {
      name: "Owner",
      username: "owner",
      password: "owner-password",
    });
    await call("cash.open", { opening: 100000 });
    await page.reload();
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByRole("button", { name: "Purchases", exact: true }).click();
    await page
      .getByRole("button", { name: "New purchase", exact: true })
      .click();
    let purchase = page.getByRole("dialog", {
      name: "New purchase",
      exact: true,
    });
    await expect(purchase.getByLabel("Add product to purchase")).toBeDisabled();
    await purchase
      .getByRole("button", { name: "Add supplier", exact: true })
      .click();
    const supplierDialog = page.getByRole("dialog", {
      name: "Add supplier",
      exact: true,
    });
    await supplierDialog
      .getByLabel("Name", { exact: true })
      .fill("Purchase First Company");
    await supplierDialog
      .getByRole("button", { name: "Add supplier", exact: true })
      .click();
    await expect(supplierDialog).not.toBeVisible();
    const supplier = (await call("suppliers"))[0];
    await expect(purchase.getByLabel("Supplier", { exact: true })).toHaveValue(
      String(supplier.id),
    );
    await purchase
      .getByRole("button", { name: "Add new product", exact: true })
      .click();
    const draft = page.getByRole("dialog", {
      name: "Add product to receipt",
      exact: true,
    });
    const enterProduct = async () => {
      await draft
        .getByLabel("Category", { exact: true })
        .selectOption({ label: "Household Items" });
      await draft
        .getByLabel("Product name", { exact: true })
        .fill("Purchase First Soap");
      await draft
        .getByLabel("Selling unit", { exact: true })
        .selectOption({ label: "Piece" });
      await draft
        .getByLabel("Barcode / internal code")
        .fill("PURCHASE-FIRST-SOAP");
      await draft
        .getByLabel("Purchase price (PKR)", { exact: true })
        .fill("40");
      await draft.getByLabel("Selling price (PKR)", { exact: true }).fill("60");
      await draft.getByLabel("Quantity", { exact: true }).fill("5");
      await draft
        .getByRole("button", { name: "Add to receipt", exact: true })
        .click();
      await expect(draft).not.toBeVisible();
    };
    await enterProduct();
    await purchase.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(await call("purchases")).toEqual([]);
    expect((await call("catalog")).products).toEqual([]);
    expect((await call("suppliers"))[0].balance).toBe(0);

    await page
      .getByRole("button", { name: "New purchase", exact: true })
      .click();
    purchase = page.getByRole("dialog", { name: "New purchase", exact: true });
    await purchase
      .getByLabel("Supplier", { exact: true })
      .selectOption(String(supplier.id));
    await purchase
      .getByRole("button", { name: "Add new product", exact: true })
      .click();
    await enterProduct();
    await purchase
      .getByLabel("Supplier invoice / reference", { exact: true })
      .fill("PURCHASE-BEFORE-STOCK-1");
    await purchase.getByLabel("Amount paid (PKR)", { exact: true }).fill("100");
    await purchase
      .getByRole("button", { name: "Save purchase", exact: true })
      .click();
    await expect(purchase).not.toBeVisible();
    const bill = (await call("purchases"))[0];
    expect(bill).toMatchObject({
      inventory_status: "pending",
      total: 20000,
      paid: 10000,
    });
    expect((await call("catalog")).products).toEqual([]);
    expect((await call("inventory")).batches).toEqual([]);
    expect((await call("suppliers"))[0].balance).toBe(10000);
    expect((await call("cash")).available).toBe(90000);
    const row = page.getByRole("row").filter({ hasText: bill.invoice });
    await expect(row).toContainText("Awaiting inventory");
    expect(
      await page
        .locator(".table-scroll")
        .first()
        .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    ).toBe(true);
    mkdirSync("output", { recursive: true });
    await page.screenshot({ path: "output/purchases-awaiting-inventory.png" });
    await page
      .getByRole("button", { name: "Udhar / Loans", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Supplier udhar", exact: true })
      .click();
    await page
      .getByRole("row")
      .filter({ hasText: supplier.name })
      .getByRole("button", { name: "Statement", exact: true })
      .click();
    await page
      .getByRole("dialog", { name: "Company statement", exact: true })
      .getByRole("button", { name: "View bill", exact: true })
      .click();
    const supplierBill = page.getByRole("dialog", {
      name: "Supplier purchase bill",
      exact: true,
    });
    await expect(supplierBill).toContainText("Awaiting inventory");
    await expect(supplierBill).toContainText("Purchase First Soap");

    await app.close();
    app = await electron.launch({
      args: [resolve("dist-electron/main.cjs")],
      env,
    });
    page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await call("login", { username: "owner", password: "owner-password" });
    await page.reload();
    await page.setViewportSize({ width: 1366, height: 768 });
    await page
      .getByRole("button", { name: "Inventory & Expiry", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Supplier purchases", exact: true })
      .click();
    await page
      .getByLabel("Purchase inventory status", { exact: true })
      .selectOption("pending");
    await page.getByRole("button", { name: bill.invoice, exact: true }).click();
    const invoice = page.getByRole("dialog", {
      name: "Purchase invoice",
      exact: true,
    });
    await expect(invoice).toContainText("Purchase First Soap");
    await expect(invoice).toContainText("Awaiting inventory");
    await invoice
      .getByRole("button", { name: "Add to inventory", exact: true })
      .click();
    await expect(invoice).toContainText("Added to inventory");
    await expect(
      invoice.getByRole("button", { name: "Add to inventory", exact: true }),
    ).toHaveCount(0);
    const product = (await call("catalog")).products[0];
    expect(product).toMatchObject({
      name: "Purchase First Soap",
      stock: 5000,
      purchase_price: 4000,
      selling_price: 6000,
    });
    expect((await call("inventory")).batches).toHaveLength(1);
    expect((await call("suppliers"))[0].balance).toBe(10000);
    expect((await call("cash")).available).toBe(90000);
    const ledger = await call("party.ledger", {
      kind: "supplier",
      id: supplier.id,
    });
    expect(ledger.payments).toHaveLength(1);
    await call("purchase.stock", bill.id);
    expect((await call("inventory")).batches).toHaveLength(1);
    await page.screenshot({ path: "output/purchase-added-to-inventory.png" });
    await page.setViewportSize({ width: 1024, height: 700 });
    await expect(
      invoice.getByRole("button", {
        name: "Print purchase invoice",
        exact: true,
      }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: "output/purchase-added-to-inventory-laptop.png",
    });
  } finally {
    await app.close();
  }
});
