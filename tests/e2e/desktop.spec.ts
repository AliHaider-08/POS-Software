import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import Database from "better-sqlite3";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
let application: ElectronApplication;
let page: Page;
test.describe.configure({ mode: "serial" });
const testData = mkdtempSync(join(tmpdir(), "saleem-e2e-"));
const env: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  ),
  SALEEM_TEST_DATA: testData,
};
delete env.ELECTRON_RUN_AS_NODE;
async function launch() {
  application = await electron.launch({
    args: [resolve("dist-electron/main.cjs")],
    env,
  });
  page = await application.firstWindow();
  await page.waitForLoadState("domcontentloaded");
}
async function call(action: string, payload?: unknown) {
  return page.evaluate(
    async ({ action, payload }) => window.store.call(action, payload),
    { action, payload },
  );
}
test.afterAll(async () => {
  await application?.close();
});
test("desktop first run, real catalog, barcode sale, returns, persistence, offline and permissions", async () => {
  await launch();
  await expect(
    page.getByRole("heading", { name: "Let’s set up your store" }),
  ).toBeVisible();
  await page.getByLabel("Your name").fill("Store Owner");
  await page.getByLabel("Username", { exact: true }).fill("owner");
  await page.getByLabel("Password", { exact: true }).fill("owner-password-123");
  await page
    .getByRole("button", { name: "Create administrator account" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Store overview" }),
  ).toBeVisible();
  const clock = page.locator(".digital-clock time");
  await expect(clock).toBeVisible();
  const firstTick = await clock.getAttribute("datetime");
  await expect.poll(() => clock.getAttribute("datetime")).not.toBe(firstTick);
  await page
    .getByRole("button", { name: "View private profit and balances" })
    .click();
  let privatePanel = page.getByRole("dialog", {
    name: "Private profit & balances",
  });
  await expect(
    privatePanel.getByText("Set your privacy password", { exact: true }),
  ).toBeVisible();
  await expect(privatePanel.locator(".finance-profit-grid")).toHaveCount(0);
  await privatePanel
    .getByLabel("Administrator password", { exact: true })
    .fill("owner-password-123");
  await privatePanel
    .getByLabel("Privacy password", { exact: true })
    .fill("store-private-password");
  await privatePanel
    .getByLabel("Confirm privacy password", { exact: true })
    .fill("store-private-password");
  await privatePanel
    .getByRole("button", { name: "Set privacy password", exact: true })
    .click();
  await expect(privatePanel.locator(".finance-profit-grid")).toBeVisible();
  await privatePanel
    .getByRole("button", { name: "Monthly", exact: true })
    .click();
  await expect(
    privatePanel.getByLabel("Private report period"),
  ).toHaveAttribute("type", "month");
  await privatePanel
    .getByRole("button", { name: "Yearly", exact: true })
    .click();
  await expect(
    privatePanel.getByLabel("Private report period"),
  ).toHaveAttribute("type", "number");
  await privatePanel
    .getByRole("button", { name: "Lock & close", exact: true })
    .click();
  await expect(privatePanel).not.toBeVisible();
  await expect(
    page.getByText("Your store is ready for its first product"),
  ).toBeVisible();
  const security = await application.evaluate(({ BrowserWindow }) => {
    const preferences = (
      BrowserWindow.getAllWindows()[0].webContents as any
    ).getLastWebPreferences();
    return {
      contextIsolation: preferences.contextIsolation,
      nodeIntegration: preferences.nodeIntegration,
      sandbox: preferences.sandbox,
    };
  });
  expect(security).toEqual({
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
  });
  expect(await page.evaluate(() => typeof (window as any).require)).toBe(
    "undefined",
  );
  await page.getByRole("button", { name: "Products", exact: true }).click();
  await page.getByRole("button", { name: "Add product", exact: true }).click();
  const modal = page.getByRole("dialog");
  await modal.getByLabel("Product name").fill("Fresh Milk");
  await modal.getByLabel("Category", { exact: true }).selectOption("2");
  await modal.getByLabel("Selling unit", { exact: true }).selectOption("6");
  await modal.getByLabel("Barcode / internal code").fill("MILK-001");
  await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("220");
  await modal.getByLabel("Reference purchase price (PKR)").fill("150");
  await modal.getByLabel("Track expiry dates").check();
  await modal.getByRole("button", { name: "Add product", exact: true }).click();
  await expect(modal).not.toBeVisible();
  const catalog = await call("catalog");
  const id = catalog.products[0].id;
  const supplier = await call("supplier.save", { name: "Test dairy supplier" });
  const customer = await call("customer.save", { name: "Test customer" });
  await call("cash.open", { opening: 1000000 });
  const date = new Date().toLocaleDateString("en-CA");
  await call("purchase.complete", {
    supplier_id: supplier,
    date,
    paid: 0,
    payment_method: "Cash",
    items: [
      {
        product_id: id,
        quantity: 10000,
        unit_cost: 15000,
        batch_number: "MILK-B1",
        expiry_date: "2099-12-31",
      },
    ],
    request_id: crypto.randomUUID(),
  });
  await page
    .getByRole("button", { name: "POS / New Sale", exact: true })
    .click();
  const scan = page.getByRole("textbox", {
    name: "Scan barcode or search products",
  });
  await scan.fill("MILK-001");
  await scan.press("Enter");
  await expect(page.getByLabel("Quantity for Fresh Milk")).toHaveValue("1");
  await scan.fill("MILK-001");
  await scan.press("Enter");
  await expect(page.getByLabel("Quantity for Fresh Milk")).toHaveValue("2");
  await scan.fill("UNKNOWN-123");
  await scan.press("Enter");
  await expect(page.getByRole("status")).toContainText("Unknown barcode");
  await page.getByRole("button", { name: "Dismiss notification" }).click();
  await page.getByLabel("Amount received", { exact: true }).fill("500");
  await page.getByRole("button", { name: "Complete sale" }).click();
  await expect(
    page.getByRole("dialog", { name: "Sale completed" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("PKR");
  await page.getByRole("button", { name: "Start next sale" }).click();
  const inventory = await call("inventory");
  expect(inventory.batches[0].remaining).toBe(8000);
  const sales = await call("sales");
  const sale = await call("sale.detail", sales[0].id);
  expect(sale.total).toBe(44000);
  expect(sale.cost).toBe(30000);
  await page
    .getByRole("button", { name: "Sales History", exact: true })
    .click();
  await page.getByText(sale.invoice, { exact: true }).click();
  await page
    .getByRole("button", { name: "Process return", exact: true })
    .click();
  await page.getByLabel("Return quantity Fresh Milk").fill("1");
  await page.getByLabel("Reason for return").fill("Unopened customer return");
  await page.getByRole("button", { name: "Confirm return & refund" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  expect(
    (await call("inventory")).batches.some(
      (b: any) => b.status === "quarantine" && b.remaining === 1000,
    ),
  ).toBe(true);
  for (const title of [
    "Categories",
    "Purchases",
    "Inventory & Expiry",
    "Customers",
    "Suppliers",
    "Expenses & Cash",
    "Reports",
    "Backup & Restore",
    "Settings",
  ]) {
    await page.getByRole("button", { name: title, exact: true }).click();
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator(".loading")).toHaveCount(0);
    await expect(page.locator(".error-box")).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  const publicDashboard = await call("dashboard");
  expect(publicDashboard.gross).toBeUndefined();
  expect(publicDashboard.net).toBeUndefined();
  expect(publicDashboard.cash).toBeUndefined();
  expect(publicDashboard.recent[0].cost).toBeUndefined();
  await page
    .getByRole("button", { name: "View private profit and balances" })
    .click();
  privatePanel = page.getByRole("dialog", {
    name: "Private profit & balances",
  });
  await privatePanel
    .getByLabel("Privacy password", { exact: true })
    .fill("wrong-password");
  await privatePanel
    .getByRole("button", { name: "Unlock finances", exact: true })
    .click();
  await expect(privatePanel.locator(".error-box")).toContainText(
    "Privacy password is incorrect",
  );
  await expect(privatePanel.locator(".finance-profit-grid")).toHaveCount(0);
  await privatePanel
    .getByLabel("Privacy password", { exact: true })
    .fill("store-private-password");
  await privatePanel
    .getByRole("button", { name: "Unlock finances", exact: true })
    .click();
  await expect(
    privatePanel.locator(".finance-profit-grid h2").first(),
  ).toContainText("70.00");
  await page.screenshot({
    path: "test-results/private-finances.png",
    fullPage: true,
  });
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(privatePanel).not.toBeVisible();
  await page
    .getByRole("status")
    .getByRole("button", { name: "Dismiss notification" })
    .click()
    .catch(() => {});
  await page.screenshot({ path: "test-results/dashboard.png", fullPage: true });
  await call("user.save", {
    username: "cashier",
    name: "Cashier",
    password: "cashier-password",
    role: "cashier",
  });
  await application.close();
  await launch();
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await page.getByLabel("Username", { exact: true }).fill("cashier");
  await page.getByLabel("Password", { exact: true }).fill("cashier-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Point of sale" }),
  ).toBeVisible();
  expect((await call("catalog")).products[0].stock).toBe(8000);
  await expect(
    page.getByRole("button", { name: "Products", exact: true }),
  ).toHaveCount(0);
  const forbidden = await page.evaluate(async () => {
    try {
      await window.store.call("settings");
      return false;
    } catch {
      return true;
    }
  });
  expect(forbidden).toBe(true);
  const denied = await page.evaluate(async () => {
    try {
      await fetch("https://example.com");
      return false;
    } catch {
      return true;
    }
  });
  expect(denied).toBe(true);
  await page.screenshot({ path: "test-results/pos.png", fullPage: true });
  const bounds = await page
    .getByRole("button", { name: "Complete sale" })
    .boundingBox();
  const viewport = await page.evaluate(() => window.innerHeight);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport);
});

test("purchase and expense forms, held bills, reports, PDFs, barcode labels and restore dialogs", async () => {
  await call("login", { username: "owner", password: "owner-password-123" });
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Store overview" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Purchases", exact: true }).click();
  await page.getByRole("button", { name: "New purchase", exact: true }).click();
  let modal = page.getByRole("dialog");
  const catalog = await call("catalog");
  const product = catalog.products[0];
  const supplier = (await call("suppliers"))[0];
  await modal
    .getByLabel("Supplier", { exact: true })
    .selectOption(String(supplier.id));
  await modal
    .getByLabel("Add product to purchase")
    .selectOption(String(product.id));
  await modal.getByLabel("Purchase quantity 1").fill("3.5");
  await modal.getByLabel("Purchase cost 1").fill("160");
  await modal.getByLabel("Batch number 1").fill("BATCH-UI-2");
  await modal.getByLabel("Expiry date 1").fill("2099-11-30");
  await modal
    .getByRole("button", { name: "Complete purchase", exact: true })
    .click();
  await expect(modal).not.toBeVisible();
  expect((await call("catalog")).products[0].stock).toBe(11500);
  await page
    .getByRole("button", { name: "Expenses & Cash", exact: true })
    .click();
  await page.getByRole("button", { name: "Add expense", exact: true }).click();
  modal = page.getByRole("dialog");
  await modal.getByLabel("Amount (PKR)").fill("25.50");
  await modal.getByLabel("Description").fill("Delivery expense");
  await modal.getByRole("button", { name: "Save changes" }).click();
  await expect(modal).not.toBeVisible();
  expect((await call("expenses"))[0].amount).toBe(2550);
  await page
    .getByRole("button", { name: "POS / New Sale", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Scan barcode or search products" })
    .fill("MILK-001");
  await page
    .getByRole("textbox", { name: "Scan barcode or search products" })
    .press("Enter");
  await page.getByRole("button", { name: "Hold bill", exact: true }).click();
  await page.getByLabel("Customer name or bill label").fill("Customer waiting");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Hold bill", exact: true })
    .click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "Held bills", exact: true }).click();
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(page.getByLabel("Quantity for Fresh Milk")).toHaveValue("1");
  await page.getByRole("button", { name: "Cancel bill", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  expect(await call("held.list")).toHaveLength(0);
  const output = join(testData, "receipt-80.pdf");
  await application.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, output);
  const invoice = (await call("sales"))[0];
  await call("receipt.pdf", invoice.id);
  expect(readFileSync(output).subarray(0, 4).toString()).toBe("%PDF");
  const settings = await call("settings");
  await call("settings.save", { ...settings, receipt_width: "58" });
  const output58 = join(testData, "receipt-58.pdf");
  await application.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, output58);
  await call("receipt.pdf", invoice.id);
  expect(readFileSync(output58).subarray(0, 4).toString()).toBe("%PDF");
  const report = join(testData, "profit.pdf");
  await application.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, report);
  const date = new Date().toLocaleDateString("en-CA");
  const financeAccess = await call("finance.unlock", {
    password: "store-private-password",
  });
  await call("report.export", {
    type: "profit",
    from: date,
    to: date,
    format: "pdf",
    finance_token: financeAccess.token,
  });
  expect(existsSync(report)).toBe(true);
  const statement = join(testData, "supplier-statement.pdf");
  await application.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, statement);
  await call("party.export", { kind: "supplier", id: supplier.id });
  expect(readFileSync(statement).subarray(0, 4).toString()).toBe("%PDF");
  // Stub the Windows spooler boundary; PDF rendering above uses real Chromium.
  await application.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0].webContents;
    Object.getPrototypeOf(contents).print = function (
      _options: unknown,
      callback: (ok: boolean) => void,
    ) {
      callback(true);
    };
  });
  await call("receipt.print", { id: invoice.id });
  await call("purchase.print", (await call("purchases"))[0].id);
  await call("barcode.print", {
    product_id: product.id,
    copies: 2,
    format: "code128",
  });
  expect(await call("backup.integrity")).toContain("passed");
  const productCSV = join(testData, "products.csv");
  await application.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, productCSV);
  await call("products.export");
  writeFileSync(
    productCSV,
    readFileSync(productCSV, "utf8").replace('"220.00"', '"230.00"'),
  );
  await application.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
  }, productCSV);
  expect(await call("products.import")).toBe(1);
  expect((await call("catalog")).products[0].selling_price).toBe(23000);
  const status = await call("backup.status");
  const backupFile = join(testData, "restore-fixture.db");
  const source = new Database(status.database, { readonly: true });
  await source.backup(backupFile);
  source.close();
  await call("customer.save", { name: "Added after snapshot" });
  expect(await call("customers")).toHaveLength(2);
  await application.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
    dialog.showMessageBox = async () => ({
      response: 1,
      checkboxChecked: false,
    });
  }, backupFile);
  expect(await call("backup.validate")).toContain("passed");
  expect(await call("backup.restore")).toBe(true);
  expect((await call("status")).user).toBeNull();
  await call("login", { username: "owner", password: "owner-password-123" });
  expect(await call("customers")).toHaveLength(1);
  expect(await call("backup.integrity")).toContain("passed");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page
    .getByRole("button", { name: "Financial privacy", exact: true })
    .click();
  await page
    .getByLabel("Administrator password", { exact: true })
    .fill("owner-password-123");
  await page
    .getByLabel("Privacy password", { exact: true })
    .fill("changed-private-password");
  await page
    .getByLabel("Confirm privacy password", { exact: true })
    .fill("changed-private-password");
  await page
    .getByRole("button", { name: "Change privacy password", exact: true })
    .click();
  await expect(
    page.getByLabel("Privacy password", { exact: true }),
  ).toHaveValue("");
  await expect(
    call("finance.unlock", { password: "store-private-password" }),
  ).rejects.toThrow("Privacy password is incorrect");
  const changedAccess = await call("finance.unlock", {
    password: "changed-private-password",
  });
  await call("finance.lock", { token: changedAccess.token });
});
