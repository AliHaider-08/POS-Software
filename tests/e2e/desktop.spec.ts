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
    executablePath: process.env.SALEEM_TEST_ELECTRON,
    args: [resolve(process.env.SALEEM_TEST_ASAR || "dist-electron/main.cjs")],
    env,
  });
  page = await application.firstWindow();
  if (process.env.SALEEM_TEST_ASAR) {
    expect(await application.evaluate(({ app }) => app.getAppPath())).toBe(
      resolve(process.env.SALEEM_TEST_ASAR),
    );
  }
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
  await page
    .getByLabel("Store / business name", { exact: true })
    .fill("Saleem Super Store");
  await page.getByLabel("Username", { exact: true }).fill("owner");
  await page.getByLabel("Password", { exact: true }).fill("owner-password-123");
  await page
    .getByLabel("Confirm password", { exact: true })
    .fill("owner-password-123");
  await page
    .getByRole("button", { name: "Create administrator account" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await page.getByLabel("Username", { exact: true }).fill("owner");
  await page.getByLabel("Password", { exact: true }).fill("owner-password-123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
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
  await modal.getByLabel("Purchase price (PKR)", { exact: true }).fill("150");
  await modal.getByLabel("Track expiry dates").check();
  await modal.getByRole("button", { name: "Add product", exact: true }).click();
  await expect(modal).not.toBeVisible();
  const catalog = await call("catalog");
  const id = catalog.products[0].id;
  const supplier = await call("supplier.save", { name: "Test dairy supplier" });
  await call("customer.save", { name: "Test customer" });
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
  await page.keyboard.press("F2");
  await expect(scan).toBeFocused();
  // A keyboard-mode scanner types the barcode and sends Enter.
  await page.keyboard.type("MILK-001", { delay: 2 });
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Quantity for Fresh Milk")).toHaveValue("1");
  await scan.fill("MILK-001");
  await scan.press("Enter");
  await expect(page.getByLabel("Quantity for Fresh Milk")).toHaveValue("2");
  await expect(page.locator(".grand-total")).toContainText("440.00");
  await page.getByLabel("Quantity for Fresh Milk").fill("10");
  await page.keyboard.press("F2");
  await page.keyboard.type("MILK-001", { delay: 2 });
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText(
    "Only 10 Litre available",
  );
  await expect(page.getByLabel("Quantity for Fresh Milk")).toHaveValue("10");
  await page.getByLabel("Quantity for Fresh Milk").fill("2");
  await scan.fill("UNKNOWN-123");
  await scan.press("Enter");
  await expect(page.getByRole("status")).toContainText("Unknown barcode");
  await page.getByRole("button", { name: "Dismiss notification" }).click();
  await page.getByRole("button", { name: "Exact amount", exact: true }).click();
  await expect(page.getByLabel("Amount received", { exact: true })).toHaveValue(
    "440.00",
  );
  await page.keyboard.press("F4");
  await expect(
    page.getByLabel("Amount received", { exact: true }),
  ).toBeFocused();
  await page.getByLabel("Amount received", { exact: true }).fill("500");
  await expect(page.locator(".pos-payment-balance")).toContainText("60.00");
  await page.screenshot({
    path: "test-results/pos-checkout.png",
    fullPage: true,
  });
  await page.keyboard.press("F8");
  await expect(
    page.getByRole("dialog", { name: "Sale completed" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("PKR");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(scan).toBeFocused();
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
    "Udhar / Loans",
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
    privatePanel.getByRole("region", { name: "Gross profit", exact: true }),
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

test("stock receipt and expense forms, held bills, reports, PDFs, barcode labels and restore dialogs", async () => {
  await call("login", { username: "owner", password: "owner-password-123" });
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Store overview" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Inventory & Expiry", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Receive stock", exact: true })
    .click();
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
  await expect(modal.getByLabel("Batch number 1")).toHaveCount(0);
  await modal.getByLabel("Expiry date 1").fill("2099-11-30");
  await modal
    .getByRole("button", { name: "Receive stock", exact: true })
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
    Object.getPrototypeOf(contents).getPrintersAsync = async () => [
      {
        name: "Test Receipt",
        displayName: "Test Receipt",
        description: "Test printer boundary",
        isDefault: true,
        status: 0,
        options: {},
      },
    ];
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
  await page.reload();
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

test("Udhar loans, repayment validation, filters, history and persistence", async () => {
  await page
    .getByRole("button", { name: "Udhar / Loans", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Other money loans", exact: true })
    .click();
  await expect(
    page
      .getByRole("navigation")
      .getByRole("button", { name: "Purchases", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Other money loans", exact: true }),
  ).toBeVisible();
  const cashBefore = (await call("cash")).available;
  await page.getByRole("button", { name: "New udhar", exact: true }).click();
  let modal = page.getByRole("dialog");
  await modal.getByLabel("Company / party name").fill("Ali Udhar");
  await modal.getByLabel("Phone number").fill("03001234567");
  await modal.getByLabel("Amount (PKR)", { exact: true }).fill("1250.50");
  await modal.getByLabel("Loan date").fill("2024-01-01");
  await modal.getByLabel("Due date").fill("2024-01-15");
  await modal.getByLabel("Payment method").selectOption("Cash");
  await modal.getByLabel("Note / reason").fill("Household loan");
  await modal.getByRole("button", { name: "Save udhar", exact: true }).click();
  await expect(modal).not.toBeVisible();
  const loan = (await call("loans"))[0];
  expect(loan.amount).toBe(125050);
  expect((await call("cash")).available).toBe(cashBefore - 125050);
  let row = page.getByRole("row").filter({ hasText: "Ali Udhar" });
  await expect(row.getByText("Overdue", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Record repayment" }).click();
  modal = page.getByRole("dialog");
  await modal.getByLabel("Payment method").selectOption("Cash");
  await modal.getByLabel("Repayment amount (PKR)").fill("1250.51");
  await modal
    .getByRole("button", { name: "Save repayment", exact: true })
    .click();
  await expect(
    modal.getByText("Repayment exceeds outstanding balance.", { exact: true }),
  ).toBeVisible();
  await modal.getByLabel("Repayment amount (PKR)").fill("250.50");
  await modal.getByLabel("Repayment note").fill("First installment");
  await modal
    .getByRole("button", { name: "Save repayment", exact: true })
    .click();
  await expect(modal).not.toBeVisible();
  expect((await call("loan.detail", loan.id)).balance).toBe(100000);
  expect((await call("cash")).available).toBe(cashBefore - 100000);
  await row.getByRole("button", { name: "History", exact: true }).click();
  modal = page.getByRole("dialog");
  await expect(modal.getByText("First installment")).toBeVisible();
  await modal.getByRole("button", { name: "Close dialog" }).click();

  await page.getByRole("button", { name: "New udhar", exact: true }).click();
  modal = page.getByRole("dialog");
  await modal.getByLabel("Loan type").selectOption("received");
  await modal.getByLabel("Company / party name").fill("Ahmed Borrowed");
  await modal.getByLabel("Amount (PKR)", { exact: true }).fill("750");
  await modal.getByLabel("Payment method").selectOption("Bank Transfer");
  await modal.getByRole("button", { name: "Save udhar", exact: true }).click();
  await expect(modal).not.toBeVisible();
  expect((await call("cash")).available).toBe(cashBefore - 100000);
  await expect(
    page.getByRole("row").filter({ hasText: "Ahmed Borrowed" }),
  ).toBeVisible();
  await page.screenshot({ path: "test-results/udhar.png", fullPage: true });
  await page.getByLabel("Loan direction").selectOption("given");
  await expect(
    page.getByRole("row").filter({ hasText: "Ahmed Borrowed" }),
  ).toHaveCount(0);
  await page.getByLabel("Loan direction").selectOption("all");
  await page
    .getByLabel("Search name, phone, or loan reference…")
    .fill("03001234567");
  await expect(
    page.getByRole("row").filter({ hasText: "Ali Udhar" }),
  ).toBeVisible();
  await expect(
    page.getByRole("row").filter({ hasText: "Ahmed Borrowed" }),
  ).toHaveCount(0);
  await page.getByLabel("Search name, phone, or loan reference…").fill("");
  row = page.getByRole("row").filter({ hasText: "Ali Udhar" });
  await row.getByRole("button", { name: "Record repayment" }).click();
  modal = page.getByRole("dialog");
  await modal.getByLabel("Payment method").selectOption("Cash");
  await modal
    .getByRole("button", { name: "Save repayment", exact: true })
    .click();
  await expect(modal).not.toBeVisible();
  await page.getByLabel("Loan status").selectOption("settled");
  await expect(row.getByText("Settled", { exact: true })).toBeVisible();
  await expect(
    row.getByRole("button", { name: "Record repayment" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("row").filter({ hasText: "Ahmed Borrowed" }),
  ).toHaveCount(0);
  expect((await call("cash")).available).toBe(cashBefore);
  await page.reload();
  await page
    .getByRole("button", { name: "Udhar / Loans", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Other money loans", exact: true })
    .click();
  await expect(
    page
      .getByRole("row")
      .filter({ hasText: "Ali Udhar" })
      .getByText("Settled", { exact: true }),
  ).toBeVisible();
  expect((await call("loan.detail", loan.id)).repayments).toHaveLength(2);
});

test("scanner checkout keeps payment visible with a long bill at laptop sizes", async () => {
  const catalog = await call("catalog");
  const categoryId = catalog.categories.find(
    (c: any) => c.name === "Other Products",
  ).id;
  const drinksId = catalog.categories.find((c: any) => c.name === "Drinks").id;
  const names = [
    "Basmati Rice",
    "Potato Chips",
    "Orange Juice",
    "Tea Pack",
    "Fresh Bread",
    "Wheat Flour",
    "Hand Soap",
    "Cooking Oil",
  ];
  const items = [];
  for (let i = 0; i < names.length; i++) {
    const id = await call("product.save", {
      name: names[i],
      barcode: `COUNTER-${i}`,
      category_id: i === 2 ? drinksId : categoryId,
      unit_id: 1,
      purchase_price: 5000 + i * 1000,
      selling_price: 10000 + i * 1500,
      min_stock: 1000,
      expiry_tracking: false,
    });
    items.push({
      product_id: id,
      quantity: 20000,
      unit_cost: 5000 + i * 1000,
      batch_number: `COUNTER-BATCH-${i}`,
      expiry_date: null,
    });
  }
  await call("purchase.complete", {
    supplier_id: (await call("suppliers"))[0].id,
    date: new Date().toLocaleDateString("en-CA"),
    paid: 0,
    payment_method: "Cash",
    items,
    request_id: crypto.randomUUID(),
  });
  await page
    .getByRole("button", { name: "POS / New Sale", exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Scan barcode or search products" }),
  ).toBeVisible();
  await page.keyboard.press("F2");
  await expect(
    page.getByRole("textbox", { name: "Scan barcode or search products" }),
  ).toBeFocused();
  for (let i = 0; i < names.length; i++) {
    await page.keyboard.type(`COUNTER-${i}`, { delay: 1 });
    await page.keyboard.press("Enter");
  }
  await expect(page.locator(".cart-line")).toHaveCount(8);
  const lastScanned = await page
    .locator(".cart-line.last-scanned")
    .boundingBox();
  const billViewport = await page.locator(".cart-lines").boundingBox();
  expect(lastScanned!.y + lastScanned!.height).toBeLessThanOrEqual(
    billViewport!.y + billViewport!.height + 1,
  );
  await expect(page.locator(".grand-total")).toContainText("1,220.00");
  await page.getByRole("button", { name: "Exact amount", exact: true }).click();
  for (const size of [
    { width: 1366, height: 768 },
    { width: 1280, height: 720 },
  ]) {
    await application.evaluate(
      ({ BrowserWindow }, size) =>
        BrowserWindow.getAllWindows()[0].setBounds(size),
      size,
    );
    await expect
      .poll(async () => {
        const checkout = await page
          .getByRole("button", { name: "Complete sale" })
          .boundingBox();
        return (
          !!checkout &&
          checkout.y + checkout.height <=
            (await page.evaluate(() => window.innerHeight))
        );
      })
      .toBe(true);
    const layout = await page.locator(".pos-layout").boundingBox();
    const scanner = await page.locator(".pos-catalog").boundingBox();
    const bill = await page.locator(".cart").boundingBox();
    const billActions = await page
      .locator(".cart-bottom-actions")
      .boundingBox();
    expect(billActions!.y + billActions!.height).toBeLessThanOrEqual(
      bill!.y + bill!.height,
    );
    expect(scanner!.x + scanner!.width).toBeLessThan(bill!.x);
    expect(layout!.width).toBeLessThanOrEqual(
      await page.evaluate(() => window.innerWidth),
    );
    expect(
      await page
        .locator(".cart-lines")
        .evaluate((el) => el.scrollHeight > el.clientHeight),
    ).toBe(true);
    expect(
      await page.locator(".cart-lines").evaluate((el) => el.clientHeight),
    ).toBeGreaterThanOrEqual(160);
    expect(
      await page
        .locator(".cart-lines")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/pos-${size.width}.png`,
      fullPage: true,
    });
  }
  await page
    .getByRole("button", { name: "Price / discount", exact: true })
    .click();
  await expect(
    page.getByLabel("Price for Basmati Rice", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Invoice discount", { exact: true }).fill("20");
  await expect(page.locator(".grand-total")).toContainText("1,200.00");
  await page
    .getByRole("button", { name: "Hide adjustments", exact: true })
    .click();
  await page.getByRole("button", { name: "Cancel bill", exact: true }).click();
  await page.keyboard.press("F8");
  await expect(
    page.getByRole("dialog", { name: "Cancel current bill?" }),
  ).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Scan barcode or search products" }),
  ).toBeFocused();
  await page
    .getByRole("textbox", { name: "Scan barcode or search products" })
    .fill("no-such-product");
  await expect(
    page.getByText("No matching products", { exact: true }),
  ).toBeVisible();
});

test("daily customer khata, monthly income, repayments, separate company loans and POS credit", async () => {
  await page
    .getByRole("button", { name: "Udhar / Loans", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Add khata customer", exact: true })
    .click();
  let modal = page.getByRole("dialog");
  await modal.getByLabel("Customer name").fill("Rashid Monthly");
  await modal.getByLabel("Phone number").fill("03121234567");
  await modal.getByLabel("Monthly income / budget (PKR)").fill("12000");
  await modal
    .getByRole("button", { name: "Save customer", exact: true })
    .click();
  await expect(modal).not.toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Customer khata", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "All customers", exact: true })
    .click();
  let row = page.getByRole("row").filter({ hasText: "Rashid Monthly" });
  await expect(row).toContainText("12,000.00");
  await row.getByRole("button", { name: "Open khata", exact: true }).click();
  await page.getByLabel("Khata month").fill("2024-01");
  for (const date of ["2024-01-02", "2024-01-03"]) {
    await page
      .getByRole("button", { name: "Add past udhar", exact: true })
      .click();
    modal = page.getByRole("dialog");
    await modal.getByLabel("Purchase date").fill(date);
    await modal.getByLabel("Udhar amount (PKR)").fill("6000");
    await modal
      .getByLabel("Products / purchase description")
      .fill(`Daily household products ${date}`);
    await modal
      .getByRole("button", { name: "Save dated udhar", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
  }
  await expect(
    page.getByRole("row").filter({ hasText: "02/01/2024" }),
  ).toContainText("6,000.00");
  await expect(
    page.getByRole("row").filter({ hasText: "03/01/2024" }),
  ).toContainText("12,000.00");
  const cash = (await call("cash")).available;
  await page
    .getByRole("button", { name: "Collect payment", exact: true })
    .click();
  modal = page.getByRole("dialog");
  await modal.getByLabel("Payment amount (PKR)").fill("2000");
  await modal.getByLabel("Payment date").fill("2024-01-04");
  await modal.getByLabel("Payment method").selectOption("Cash");
  await modal
    .getByRole("button", { name: "Save payment", exact: true })
    .click();
  await expect(modal).not.toBeVisible();
  expect((await call("cash")).available).toBe(cash + 200000);
  const customer = (await call("customers")).find(
    (c: any) => c.name === "Rashid Monthly",
  );
  await page
    .getByRole("button", { name: "Other money loans", exact: true })
    .click();
  await page.getByRole("button", { name: "New udhar", exact: true }).click();
  modal = page.getByRole("dialog");
  await expect(modal.getByLabel("Customer khata (optional)")).toHaveCount(0);
  await modal.getByLabel("Company / party name").fill("Trade Supplies Ltd");
  await modal.getByLabel("Amount (PKR)", { exact: true }).fill("1000");
  await modal.getByLabel("Loan date").fill("2024-01-05");
  await modal.getByLabel("Payment method").selectOption("Bank Transfer");
  await modal.getByRole("button", { name: "Save udhar", exact: true }).click();
  await expect(modal).not.toBeVisible();
  await page
    .getByRole("button", { name: "Customer khata", exact: true })
    .click();
  expect(
    (await call("loans")).find((l: any) => l.name === "Trade Supplies Ltd")
      .customer_id,
  ).toBeNull();
  await page.getByLabel("Khata month").fill("2024-01");
  row = page.getByRole("row").filter({ hasText: "Rashid Monthly" });
  await expect(row).toContainText("10,000.00");
  await expect(row).toContainText("12,000.00");
  await row.getByRole("button", { name: "Open khata", exact: true }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "04/01/2024" }),
  ).toContainText("10,000.00");
  await page.screenshot({
    path: "test-results/customer-khata.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "New credit sale", exact: true })
    .click();
  await expect(page.getByLabel("Select customer")).toHaveValue(
    String(customer.id),
  );
  await page.keyboard.press("F2");
  await page.keyboard.type("MILK-001", { delay: 2 });
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Quantity for Fresh Milk")).toHaveValue("1");
  await page.getByLabel("Amount received", { exact: true }).fill("0");
  await page.getByRole("button", { name: "Complete sale" }).click();
  await expect(
    page.getByRole("dialog", { name: "Sale completed" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const d = await call("khata.detail", {
    customer_id: customer.id,
    month: "2024-01",
  });
  expect(d).toMatchObject({
    closing: 1000000,
    current_balance: 1023000,
    collected: 200000,
    udhar: 1200000,
    loans: 0,
  });
  expect(d.party.monthly_income).toBe(1200000);
  await page
    .getByRole("button", { name: "Udhar / Loans", exact: true })
    .click();
  await page
    .getByRole("row")
    .filter({ hasText: "Rashid Monthly" })
    .getByRole("button", { name: "Open khata", exact: true })
    .click();
  await page
    .getByRole("button", { name: "All transactions", exact: true })
    .click();
  const bill = (await call("sales")).find(
    (s: any) => s.customer_id === customer.id,
  );
  await page.getByRole("button", { name: bill.invoice, exact: true }).click();
  modal = page.getByRole("dialog");
  await expect(modal).toContainText("Fresh Milk");
  await modal.getByRole("button", { name: "Close dialog" }).click();
  await page.getByLabel("Khata month").fill("2024-01");
  const output = join(testData, "monthly-khata.pdf");
  await application.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, output);
  await page
    .getByRole("button", { name: "Export month PDF", exact: true })
    .click();
  await expect
    .poll(() => existsSync(output) && readFileSync(output).length > 100)
    .toBe(true);
  expect(readFileSync(output).subarray(0, 4).toString()).toBe("%PDF");
  await page.reload();
  await page
    .getByRole("button", { name: "Udhar / Loans", exact: true })
    .click();
  row = page.getByRole("row").filter({ hasText: "Rashid Monthly" });
  await expect(row).toContainText("10,230.00");
  await expect(row).toContainText("12,000.00");
});

test("the same khata customer can record products on every visit without adding another customer", async () => {
  await page
    .getByRole("button", { name: "Add khata customer", exact: true })
    .click();
  let modal = page.getByRole("dialog");
  await modal.getByLabel("Customer name").fill("Daily shopper");
  await modal.getByLabel("Phone number").fill("03001112223");
  await modal
    .getByRole("button", { name: "Save customer", exact: true })
    .click();
  await expect(modal).not.toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Customer khata", exact: true }),
  ).toBeVisible();
  const customers = await call("customers");
  const customer = customers.find((c: any) => c.name === "Daily shopper");
  const count = customers.length;
  const products = (await call("catalog")).products;
  const milk = products.find((p: any) => p.barcode === "MILK-001");
  const chips = products.find((p: any) => p.barcode === "COUNTER-1");
  const cash = (await call("cash")).available;
  await page
    .getByRole("button", { name: "Add daily purchase", exact: true })
    .click();
  modal = page.getByRole("dialog", { name: "Add daily purchase", exact: true });
  await modal
    .getByLabel("Add product to daily purchase")
    .selectOption(String(milk.id));
  await modal.getByLabel("Daily purchase paid now (PKR)").fill("30");
  await modal.getByLabel("Payment method").selectOption("Cash");
  const savePurchase = await modal
    .getByRole("button", { name: "Save daily purchase", exact: true })
    .boundingBox();
  expect(savePurchase!.y + savePurchase!.height).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerHeight),
  );
  await page.screenshot({
    path: "test-results/daily-purchase-form.png",
    fullPage: true,
  });
  await modal
    .getByRole("button", { name: "Save daily purchase", exact: true })
    .click();
  await expect(modal).not.toBeVisible();
  let d = await call("khata.detail", {
    customer_id: customer.id,
    month: new Date().toLocaleDateString("en-CA").slice(0, 7),
  });
  expect(d).toMatchObject({
    udhar: 20000,
    current_balance: 20000,
    purchases: 23000,
    paid_at_purchase: 3000,
  });
  await page
    .getByRole("button", { name: "Add daily purchase", exact: true })
    .click();
  modal = page.getByRole("dialog", { name: "Add daily purchase", exact: true });
  await modal
    .getByLabel("Add product to daily purchase")
    .selectOption(String(chips.id));
  await modal.getByLabel("Daily quantity for Potato Chips").fill("2");
  await modal
    .getByRole("button", { name: "Save daily purchase", exact: true })
    .click();
  await expect(modal).not.toBeVisible();
  d = await call("khata.detail", {
    customer_id: customer.id,
    month: new Date().toLocaleDateString("en-CA").slice(0, 7),
  });
  expect(d).toMatchObject({
    udhar: 43000,
    current_balance: 43000,
    purchases: 46000,
    collected: 0,
  });
  const bills = d.events.filter((e: any) => e.type === "Purchase");
  expect(bills).toHaveLength(2);
  expect(bills[0].sale_id).not.toBe(bills[1].sale_id);
  expect(
    bills.every((e: any) => e.date === new Date().toLocaleDateString("en-CA")),
  ).toBe(true);
  expect((await call("cash")).available).toBe(cash + 3000);
  expect((await call("customers")).length).toBe(count);
  await page
    .getByRole("button", { name: "All transactions", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: bills[0].reference, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: bills[1].reference, exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/daily-customer-khata.png",
    fullPage: true,
  });
  await page.reload();
  await page
    .getByRole("button", { name: "Udhar / Loans", exact: true })
    .click();
  const row = page.getByRole("row").filter({ hasText: "Daily shopper" });
  await expect(row).toContainText("430.00");
  await expect(
    row.getByRole("button", { name: "Add daily purchase", exact: true }),
  ).toBeVisible();
});
