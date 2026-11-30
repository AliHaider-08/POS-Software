import { test, expect, _electron as electron } from "@playwright/test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("admin-created cashiers use only POS and their shared-stock sales appear under separate admin accounts", async () => {
  const root = mkdtempSync(join(tmpdir(), "saleem-cashier-link-"));
  const env: Record<string, string> = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  env.SALEEM_TEST_DATA = root;
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  const app = await electron.launch({
    args: [resolve("dist-electron/main.cjs")],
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
    const product = await call("product.save", {
      name: "Connected Milk",
      barcode: "CONNECTED-MILK",
      category_id: 2,
      unit_id: 1,
      purchase_price: 15000,
      selling_price: 25000,
      min_stock: 0,
      expiry_tracking: false,
    });
    const supplier = await call("supplier.save", { name: "Store supplier" });
    await call("purchase.complete", {
      supplier_id: supplier,
      date: new Date().toLocaleDateString("en-CA"),
      paid: 0,
      payment_method: "Cash",
      request_id: crypto.randomUUID(),
      items: [
        {
          product_id: product,
          quantity: 10000,
          unit_cost: 15000,
          batch_number: "ADMIN-STOCK",
          expiry_date: null,
        },
      ],
    });
    await call("cash.open", { opening: 100000 });
    await page.reload();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page
      .getByRole("button", { name: "User accounts", exact: true })
      .click();
    for (const username of ["counter1", "counter2"]) {
      await page.getByRole("button", { name: "Add user", exact: true }).click();
      const modal = page.getByRole("dialog", { name: "Add user", exact: true });
      await modal.getByLabel("Full name").fill("Counter Staff");
      await modal.getByLabel("Username", { exact: true }).fill(username);
      await modal
        .getByLabel("Password", { exact: true })
        .fill(`${username}-password`);
      await expect(modal.getByLabel("Role", { exact: true })).toHaveValue(
        "cashier",
      );
      await modal
        .getByRole("button", { name: "Save changes", exact: true })
        .click();
      await expect(modal).not.toBeVisible();
      await expect(
        page.getByRole("row").filter({ hasText: username }),
      ).toContainText("POS only");
    }
    const users = await call("users");
    const firstUser = users.find((u: any) => u.username === "counter1");
    const secondUser = users.find((u: any) => u.username === "counter2");
    const signOut = () => page.getByTitle("Sign out", { exact: true }).click();
    const login = async (
      username: string,
      password = `${username}-password`,
    ) => {
      await page.getByLabel("Username", { exact: true }).fill(username);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
    };
    await signOut();
    await login("counter1");
    await expect(
      page.getByRole("heading", { name: "Point of sale" }),
    ).toBeVisible();
    const nav = page.getByRole("navigation");
    await expect(nav.getByRole("button")).toHaveCount(1);
    await expect(
      nav.getByRole("button", { name: "POS / New Sale", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Register open", { exact: true }),
    ).toBeVisible();
    const denied = await page.evaluate(async () => {
      const actions = [
        "dashboard",
        "sales",
        "users",
        "cash",
        "cash.close",
        "settings",
        "inventory",
        "reports",
        "return.complete",
        "backup.status",
        "app.info",
      ];
      const results = [];
      for (const action of actions) {
        try {
          await window.store.call(action);
          results.push({ action, message: "allowed" });
        } catch (error) {
          results.push({ action, message: (error as Error).message });
        }
      }
      return results;
    });
    expect(
      denied.every((r) =>
        r.message.includes("Administrator permission required"),
      ),
    ).toBe(true);
    expect((await call("catalog")).products[0]).toMatchObject({
      id: product,
      sellable_stock: 10000,
    });
    const completeBill = async (quantity: string) => {
      const scan = page.getByLabel("Scan barcode or search products");
      await scan.fill("CONNECTED-MILK");
      await scan.press("Enter");
      await page.getByLabel("Quantity for Connected Milk").fill(quantity);
      await page
        .getByRole("button", { name: "Exact amount", exact: true })
        .click();
      await page.getByRole("button", { name: "Complete sale" }).click();
      await expect(
        page.getByRole("dialog", { name: "Sale completed" }),
      ).toBeVisible();
    };
    await completeBill("2");
    const firstSale = await call("sale.detail", 1);
    expect(firstSale.user_id).toBe(firstUser.id);
    expect(firstSale.cost).toBeUndefined();
    const pdf = join(root, "cashier-own-receipt.pdf");
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    }, pdf);
    await page.getByRole("button", { name: "Save PDF", exact: true }).click();
    await expect.poll(() => existsSync(pdf)).toBe(true);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.screenshot({
      path: "test-results/cashier-pos-only.png",
      fullPage: true,
    });
    await signOut();
    await login("counter2");
    await expect(
      page.getByRole("heading", { name: "Point of sale" }),
    ).toBeVisible();
    await expect(page.locator(".cart-line")).toHaveCount(0);
    expect((await call("catalog")).products[0].sellable_stock).toBe(8000);
    await expect(call("sale.detail", firstSale.id)).rejects.toThrow(
      "Permission denied",
    );
    await expect(call("receipt.pdf", firstSale.id)).rejects.toThrow(
      "Permission denied",
    );
    await completeBill("1");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await signOut();
    await login("owner");
    await expect(
      page.getByRole("heading", { name: "Store overview" }),
    ).toBeVisible();
    const firstActivity = page
      .getByRole("row")
      .filter({ hasText: "@counter1" });
    const secondActivity = page
      .getByRole("row")
      .filter({ hasText: "@counter2" });
    await expect(firstActivity).toContainText("500.00");
    await expect(secondActivity).toContainText("250.00");
    const sales = await call("sales");
    expect(sales).toHaveLength(2);
    expect(sales.find((s: any) => s.user_id === firstUser.id).total).toBe(
      50000,
    );
    expect(sales.find((s: any) => s.user_id === secondUser.id).total).toBe(
      25000,
    );
    expect((await call("catalog")).products[0].sellable_stock).toBe(7000);
    expect((await call("cash")).available).toBe(175000);
    await page.screenshot({
      path: "test-results/admin-cashier-activity.png",
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Sales History", exact: true })
      .click();
    await page.getByLabel("Filter cashier").selectOption(String(firstUser.id));
    await expect(
      page.getByText(firstSale.invoice, { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(
        sales.find((s: any) => s.user_id === secondUser.id).invoice,
        { exact: true },
      ),
    ).toHaveCount(0);
    await call("cash.close", { closing: 175000 });
    await signOut();
    await login("counter2");
    await expect(
      page.getByText("Register closed", { exact: true }),
    ).toBeVisible();
    const scan = page.getByLabel("Scan barcode or search products");
    await scan.fill("CONNECTED-MILK");
    await scan.press("Enter");
    await page
      .getByRole("button", { name: "Exact amount", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Open register to continue" })
      .click();
    await expect(page.locator(".pos-payment-hint")).toContainText(
      "Open the cash register and enter the starting cash",
    );
    await expect(
      page.getByRole("dialog", { name: "Open cash register" }),
    ).toBeVisible();
    await expect(
      page.getByRole("dialog", { name: "Sale completed" }),
    ).not.toBeVisible();
  } finally {
    await app.close();
  }
});
