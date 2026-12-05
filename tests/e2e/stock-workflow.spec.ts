import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("import products, add supplier companies, receive multiple products, then sell and retain purchase history", async () => {
  const root = mkdtempSync(join(tmpdir(), "saleem-stock-workflow-"));
  const env: Record<string, string> = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  env.SALEEM_TEST_DATA = root;
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  let app = await electron.launch({
    args: [resolve("dist-electron/main.cjs")],
    env,
  });
  let page = await app.firstWindow();
  const call = (action: string, payload?: unknown) =>
    page.evaluate(({ action, payload }) => window.store.call(action, payload), {
      action,
      payload,
    });
  const inventory = () =>
    page
      .getByRole("button", { name: "Inventory & Expiry", exact: true })
      .click();
  const receive = () =>
    page.getByRole("button", { name: "Receive stock", exact: true });
  try {
    await page.waitForLoadState("domcontentloaded");
    await call("setup", {
      name: "Owner",
      username: "owner",
      password: "owner-password",
    });
    await page.reload();
    await inventory();
    await expect(receive()).toBeEnabled();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    const catalog = await call("catalog");
    const category = catalog.categories[0].name;
    const unit = catalog.units.find((u: any) => u.id === 1).name;
    const csv = join(root, "opening-products.csv");
    writeFileSync(
      csv,
      `name,barcode,category,unit,purchase_price,selling_price\nBulk Rice,STOCK-RICE,${category},${unit},100,150\nHand Soap,STOCK-SOAP,${category},${unit},40,60\n`,
    );
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [path],
      });
    }, csv);
    await page.getByRole("button", { name: "Import CSV", exact: true }).click();
    await expect(
      page.getByRole("row").filter({ hasText: "Bulk Rice" }),
    ).toBeVisible();
    let products = (await call("catalog")).products;
    expect(products.every((p: any) => p.stock === 0)).toBe(true);
    await page
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    await expect(receive()).toBeEnabled();
    await receive().click();
    const emptyReceipt = page.getByRole("dialog", {
      name: "Receive stock",
      exact: true,
    });
    await expect(
      emptyReceipt.getByLabel("Supplier", { exact: true }),
    ).toHaveValue("");
    await expect(
      emptyReceipt.getByLabel("Add product to purchase"),
    ).toBeDisabled();
    await emptyReceipt
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    await page.getByRole("button", { name: "Dashboard", exact: true }).click();
    await expect(
      page.getByRole("heading", {
        name: "Receive stock before your next sale",
      }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Suppliers", exact: true })
      .click();

    for (const name of ["First supply company", "Second supply company"]) {
      await page
        .getByRole("button", { name: "Add supplier", exact: true })
        .click();
      const modal = page.getByRole("dialog", { name: "Add supplier" });
      await modal.getByLabel("Name", { exact: true }).fill(name);
      await modal
        .getByRole("button", { name: "Save changes", exact: true })
        .click();
      await expect(modal).not.toBeVisible();
    }
    const suppliers = await call("suppliers");
    const first = suppliers.find((s: any) => s.name === "First supply company");
    const second = suppliers.find(
      (s: any) => s.name === "Second supply company",
    );
    const rice = products.find((p: any) => p.barcode === "STOCK-RICE");
    const soap = products.find((p: any) => p.barcode === "STOCK-SOAP");
    await call("cash.open", { opening: 200000 });
    await inventory();
    await receive().click();
    let modal = page.getByRole("dialog", {
      name: "Receive stock",
      exact: true,
    });
    await expect(
      modal.getByRole("button", { name: "Receive stock", exact: true }),
    ).toBeDisabled();
    await modal
      .getByLabel("Supplier", { exact: true })
      .selectOption(String(first.id));
    await modal.getByLabel("Supplier invoice / reference").fill("FIRST-101");
    await modal
      .getByLabel("Add product to purchase")
      .selectOption(String(rice.id));
    await modal.getByLabel("Purchase quantity 1").fill("10");
    await expect(modal.getByLabel(/Batch number/i)).toHaveCount(0);
    await modal
      .getByLabel("Add product to purchase")
      .selectOption(String(soap.id));
    await modal.getByLabel("Purchase quantity 2").fill("5");
    await modal.getByLabel("Amount paid (PKR)").fill("200");
    await expect(modal.locator(".invoice-totals")).toContainText("1,200.00");
    await expect(modal.locator(".invoice-totals")).toContainText(
      "Supplier payable PKR 1,000.00",
    );
    await page.screenshot({
      path: "test-results/supplier-stock-entry.png",
      fullPage: true,
    });
    await modal
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    await receive().click();
    modal = page.getByRole("dialog", { name: "Receive stock", exact: true });
    await modal
      .getByLabel("Supplier", { exact: true })
      .selectOption(String(second.id));
    await modal.getByLabel("Supplier invoice / reference").fill("SECOND-202");
    await modal
      .getByLabel("Add product to purchase")
      .selectOption(String(rice.id));
    await modal.getByLabel("Purchase quantity 1").fill("3");
    await modal.getByLabel("Purchase cost 1").fill("110");
    await expect(modal.getByLabel(/Batch number/i)).toHaveCount(0);
    await modal
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    await page
      .getByRole("button", { name: "Supplier purchases", exact: true })
      .click();
    const purchase = (await call("purchases")).find(
      (p: any) => p.reference === "FIRST-101",
    );
    await page
      .getByRole("button", { name: purchase.invoice, exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Purchase invoice", exact: true });
    await expect(modal).toContainText("First supply company");
    await expect(modal).toContainText("Bulk Rice");
    await expect(modal).toContainText("Hand Soap");
    await expect(modal).toContainText(`10 ${unit}`);
    await modal.getByRole("button", { name: "Close dialog" }).click();
    await page.screenshot({
      path: "test-results/inventory-workflow.png",
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "POS / New Sale", exact: true })
      .click();
    const scan = page.getByLabel("Scan barcode or search products");
    for (const barcode of ["STOCK-RICE", "STOCK-SOAP"]) {
      await scan.fill(barcode);
      await scan.press("Enter");
    }
    await page.getByLabel("Quantity for Bulk Rice").fill("2");
    await page.getByLabel("Quantity for Hand Soap").fill("2");
    await page
      .getByRole("button", { name: "Exact amount", exact: true })
      .click();
    await page.getByRole("button", { name: "Complete sale" }).click();
    await expect(
      page.getByRole("dialog", { name: "Sale completed" }),
    ).toBeVisible();
    products = (await call("catalog")).products;
    expect(products.find((p: any) => p.id === rice.id).sellable_stock).toBe(
      11000,
    );
    expect(products.find((p: any) => p.id === soap.id).sellable_stock).toBe(
      3000,
    );
    expect(
      (await call("suppliers")).find((s: any) => s.id === first.id).balance,
    ).toBe(100000);
    expect(
      (await call("suppliers")).find((s: any) => s.id === second.id).balance,
    ).toBe(33000);
    expect((await call("cash")).available).toBe(222000);
    const sold = (await call("sales"))[0];
    expect(await call("sale.detail", sold.id)).toMatchObject({
      total: 42000,
      cost: 28000,
    });
    await app.close();
    app = await electron.launch({
      args: [resolve("dist-electron/main.cjs")],
      env,
    });
    page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await call("login", { username: "owner", password: "owner-password" });
    await page.reload();
    await inventory();
    await page
      .getByRole("button", { name: "Supplier purchases", exact: true })
      .click();
    await expect(
      page.getByRole("row").filter({ hasText: "FIRST-101" }),
    ).toContainText("1,200.00");
    await expect(
      page.getByRole("row").filter({ hasText: "SECOND-202" }),
    ).toContainText("330.00");
    expect(
      (await call("catalog")).products.find((p: any) => p.id === rice.id)
        .sellable_stock,
    ).toBe(11000);
  } finally {
    await app.close();
  }
});
