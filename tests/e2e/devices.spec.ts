import {
  test,
  expect as baseExpect,
  _electron as electron,
} from "@playwright/test";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const expect = baseExpect.configure({ timeout: 20000 });

test("client laptop device setup, reconnect, test printing and scanner checkout", async () => {
  test.setTimeout(180000);
  const root = mkdtempSync(join(tmpdir(), "saleem-device-e2e-"));
  const env: Record<string, string> = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  env.SALEEM_TEST_DATA = root;
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  const app = await electron.launch({
    executablePath: process.env.SALEEM_TEST_ELECTRON,
    args: [resolve(process.env.SALEEM_TEST_ASAR || "dist-electron/main.cjs")],
    env,
  });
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
      password: "owner-password",
    });
    // Only stub the OS boundary; setup IPC, receipt rendering and POS are real.
    await app.evaluate(({ BrowserWindow }) => {
      const state = globalThis as any;
      state.testPrinters = [];
      state.printJobs = [];
      state.printFailure = "";
      const prototype = Object.getPrototypeOf(
        BrowserWindow.getAllWindows()[0].webContents,
      );
      prototype.getPrintersAsync = async () => state.testPrinters;
      prototype.print = function (
        options: unknown,
        callback: (ok: boolean, reason?: string) => void,
      ) {
        state.printJobs.push(options);
        callback(!state.printFailure, state.printFailure);
      };
    });
    await page.reload();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page
      .getByRole("button", { name: "Printer & scanner", exact: true })
      .click();
    await expect(
      page.getByText("No printer available", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Print test receipt", exact: true }),
    ).toBeDisabled();
    const setPrinters = (status: number | null) =>
      app.evaluate((_electron, status) => {
        (globalThis as any).testPrinters =
          status === null
            ? []
            : [
                {
                  name: "TEST-POS-58",
                  displayName: "USB Mini Printer",
                  description: "Test boundary",
                  status,
                  isDefault: true,
                  options: {},
                },
              ];
      }, status);
    await setPrinters(0);
    await page
      .getByRole("button", { name: "Refresh printers", exact: true })
      .click();
    await page
      .getByLabel("Receipt printer", { exact: true })
      .selectOption("TEST-POS-58");
    await page.getByLabel("Receipt width", { exact: true }).selectOption("58");
    await page.getByLabel("Scanner ending key").selectOption("tab");
    const scannerTest = page.getByLabel("Test barcode scanner", {
      exact: true,
    });
    await scannerTest.fill("CLIENT-001");
    await scannerTest.press("Enter");
    await expect(page.getByText(/Received Enter/)).toBeVisible();
    await scannerTest.press("Tab");
    await expect(page.getByText(/Input received: CLIENT-001/)).toBeVisible();
    expect(await call("sales")).toHaveLength(0);
    await page
      .getByRole("button", { name: "Save device settings", exact: true })
      .click();
    await expect(
      page.getByText("Printer and scanner settings saved on this laptop."),
    ).toBeVisible();
    await expect(
      page.getByLabel("Saved receipt printer", { exact: true }),
    ).toContainText("TEST-POS-58");
    expect((await call("devices.status")).settings).toMatchObject({
      printer: "TEST-POS-58",
      receipt_width: "58",
      receipt_direct_print: true,
    });
    await page
      .getByRole("button", { name: "Business & POS", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Printer & scanner", exact: true })
      .click();
    await expect(
      page.getByLabel("Receipt printer", { exact: true }),
    ).toHaveValue("TEST-POS-58");
    await expect(page.getByLabel("Receipt width", { exact: true })).toHaveValue(
      "58",
    );
    await expect(
      page.getByLabel("Saved receipt printer", { exact: true }),
    ).toContainText("TEST-POS-58");
    await page
      .getByRole("button", { name: "Print test receipt", exact: true })
      .click();
    await expect(
      page.getByText(/Windows accepted the test print/),
    ).toBeVisible();
    expect(
      await app.evaluate(() => (globalThis as any).printJobs[0]),
    ).toMatchObject({
      deviceName: "TEST-POS-58",
      silent: true,
      copies: 1,
      usePrinterDefaultPageSize: true,
    });
    expect(
      await app.evaluate(() => (globalThis as any).printJobs[0]),
    ).not.toHaveProperty("pageSize");
    expect(await call("sales")).toHaveLength(0);
    await setPrinters(null);
    await page
      .getByRole("button", { name: "Refresh printers", exact: true })
      .click();
    await expect(
      page.getByText("Saved printer is missing", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByLabel("Receipt printer", { exact: true }),
    ).toHaveValue("TEST-POS-58");
    await expect(page.getByLabel("Receipt width", { exact: true })).toHaveValue(
      "58",
    );
    await setPrinters(0x80);
    await page
      .getByRole("button", { name: "Refresh printers", exact: true })
      .click();
    await expect(
      page.getByText("Offline. Check the printer power and connection.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Print test receipt", exact: true }),
    ).toBeDisabled();
    await setPrinters(0);
    await page
      .getByRole("button", { name: "Refresh printers", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Print test receipt", exact: true }),
    ).toBeEnabled();
    await page.screenshot({
      path: "test-results/client-device-setup.png",
      fullPage: true,
    });

    const product = await call("product.save", {
      name: "Client scanner product",
      barcode: "CLIENT-001",
      category_id: 2,
      unit_id: 1,
      purchase_price: 10000,
      selling_price: 15000,
      min_stock: 0,
      expiry_tracking: false,
    });
    const supplier = await call("supplier.save", { name: "Client supplier" });
    await call("purchase.complete", {
      supplier_id: supplier,
      date: "2026-11-30",
      paid: 0,
      payment_method: "Cash",
      request_id: crypto.randomUUID(),
      items: [
        {
          product_id: product,
          quantity: 10000,
          unit_cost: 10000,
          batch_number: "CLIENT",
          expiry_date: null,
        },
      ],
    });
    await call("cash.open", { opening: 0 });
    await call("user.save", {
      username: "counter",
      name: "Counter",
      role: "cashier",
      password: "counter-password",
    });
    await call("logout");
    await call("login", { username: "counter", password: "counter-password" });
    await page.reload();
    const scan = page.getByLabel("Scan barcode or search products");
    await page.keyboard.press("F2");
    await expect(scan).toBeFocused();
    await page.keyboard.type("CLIENT-001", { delay: 2 });
    await page.keyboard.press("Tab");
    await expect(
      page.getByLabel("Quantity for Client scanner product"),
    ).toHaveValue("1");
    await page.keyboard.type("CLIENT-001", { delay: 2 });
    await page.keyboard.press("Tab");
    await expect(
      page.getByLabel("Quantity for Client scanner product"),
    ).toHaveValue("2");
    await page.getByLabel("Amount received", { exact: true }).fill("300");
    await page.getByRole("button", { name: "Complete sale" }).click();
    await expect(
      page.getByRole("dialog", { name: "Sale completed", exact: true }),
    ).toBeVisible();
    const sale = await call("sale.detail", 1);
    const confirmation = page.getByRole("dialog", {
      name: "Sale completed",
      exact: true,
    });
    await expect(
      confirmation.locator(".sale-receipt-actions button"),
    ).toHaveText(["Print receipt", "Save PDF", "Done"]);
    await app.evaluate(({ dialog }) => {
      (globalThis as any).saveDialogCount = 0;
      dialog.showSaveDialog = async () => {
        (globalThis as any).saveDialogCount++;
        return { canceled: true, filePath: "" };
      };
    });
    const printCount = await app.evaluate(
      () => (globalThis as any).printJobs.length,
    );
    await confirmation
      .getByRole("button", { name: "Print receipt", exact: true })
      .click();
    await expect
      .poll(() => app.evaluate(() => (globalThis as any).printJobs.length))
      .toBe(printCount + 1);
    expect(
      await app.evaluate(() => (globalThis as any).printJobs.at(-1)),
    ).toMatchObject({
      deviceName: "TEST-POS-58",
      silent: true,
      copies: 1,
    });
    await expect(
      confirmation.getByRole("button", { name: "Print receipt", exact: true }),
    ).toBeEnabled();
    await page.screenshot({
      path: "test-results/sale-completed-done.png",
      fullPage: true,
    });
    await confirmation
      .getByRole("button", { name: "Done", exact: true })
      .click();
    await expect(confirmation).not.toBeVisible();
    await expect(scan).toBeFocused();
    expect(await app.evaluate(() => (globalThis as any).printJobs.length)).toBe(
      printCount + 1,
    );
    expect(await app.evaluate(() => (globalThis as any).saveDialogCount)).toBe(
      0,
    );
    expect(readdirSync(join(root, "receipts"))).toEqual([]);
    expect((await call("sale.detail", sale.id)).total).toBe(30000);
    expect(
      (await call("catalog")).products.find((p: any) => p.id === product)
        .sellable_stock,
    ).toBe(8000);
    await setPrinters(null);
    await expect(call("receipt.print", { id: sale.id })).rejects.toThrow(
      "is missing from Windows",
    );
    await setPrinters(0);
    await app.evaluate(() => {
      (globalThis as any).printFailure = "Print job failed";
    });
    await expect(call("receipt.print", { id: sale.id })).rejects.toThrow(
      "do not create the sale again",
    );
    await app.evaluate(() => {
      (globalThis as any).printFailure = "";
    });
    await call("receipt.print", { id: sale.id });
    expect((await call("sale.detail", sale.id)).total).toBe(30000);
    await expect(call("devices.save", {})).rejects.toThrow("POS only");
    await call("logout");
    await call("login", { username: "owner", password: "owner-password" });
    expect(await call("sales")).toHaveLength(1);
    expect((await call("settings")).scanner_suffix).toBe("tab");
  } finally {
    await app.close();
  }
});
