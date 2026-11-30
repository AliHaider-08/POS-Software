import { test, expect, _electron as electron } from "@playwright/test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

for (const role of ["admin", "cashier"] as const) {
  test(`${role} opens a closed register from POS, keeps the bill and generates its receipt`, async () => {
    const root = mkdtempSync(join(tmpdir(), `saleem-pos-register-${role}-`));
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
        name: "Lays",
        barcode: "10001",
        category_id: 2,
        unit_id: 1,
        purchase_price: 3000,
        selling_price: 5000,
        min_stock: 0,
        expiry_tracking: false,
      });
      const supplier = await call("supplier.save", { name: "Snacks supplier" });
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
            unit_cost: 3000,
            batch_number: "START",
            expiry_date: null,
          },
        ],
      });
      if (role === "cashier") {
        await call("user.save", {
          username: "counter",
          name: "Counter",
          role: "cashier",
          password: "counter-password",
        });
        await call("logout");
        await call("login", {
          username: "counter",
          password: "counter-password",
        });
      }
      const actor = (await call("status")).user;
      await page.reload();
      if (role === "admin")
        await page
          .getByRole("button", { name: "POS / New Sale", exact: true })
          .click();
      await expect(
        page.getByText("Register closed", { exact: true }),
      ).toBeVisible();
      const scan = page.getByLabel("Scan barcode or search products");
      await scan.fill("10001");
      await scan.press("Enter");
      await page.getByLabel("Quantity for Lays").fill("4");
      await page.getByLabel("Amount received", { exact: true }).fill("500");

      // F8 and the checkout action must resolve the blocker, preserving this bill.
      await page.keyboard.press("F8");
      const modal = page.getByRole("dialog", {
        name: "Open cash register",
        exact: true,
      });
      await expect(modal).toBeVisible();
      await modal.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page.getByLabel("Quantity for Lays")).toHaveValue("4");
      await expect(
        page.getByLabel("Amount received", { exact: true }),
      ).toHaveValue("500");
      await page
        .getByRole("button", { name: "Open register to continue" })
        .click();
      await modal
        .getByLabel("Opening float (PKR)")
        .fill(role === "admin" ? "0" : "100");
      await modal
        .getByRole("button", { name: "Open register", exact: true })
        .click();
      await expect(modal).not.toBeVisible();
      await expect(
        page.getByText("Register open", { exact: true }),
      ).toBeVisible();
      await expect(page.locator(".pos-payment-hint")).toHaveCount(0);
      await expect(page.getByLabel("Quantity for Lays")).toHaveValue("4");
      await expect(
        page.getByLabel("Amount received", { exact: true }),
      ).toHaveValue("500");
      await page.screenshot({
        path: `test-results/${role}-pos-register-open.png`,
        fullPage: true,
      });

      await page.getByRole("button", { name: "Complete sale" }).click();
      const receipt = page.getByRole("dialog", {
        name: "Sale completed",
        exact: true,
      });
      await expect(receipt).toBeVisible();
      await expect(receipt.locator(".receipt-summary")).toContainText("300.00");
      const sale = await call("sale.detail", 1);
      expect(sale).toMatchObject({
        total: 20000,
        paid: 20000,
        user_id: actor.id,
      });
      expect((await call("catalog")).products[0].sellable_stock).toBe(6000);
      const pdf = join(root, `${role}-receipt.pdf`);
      await app.evaluate(({ dialog }, file) => {
        dialog.showSaveDialog = async () => ({
          canceled: false,
          filePath: file,
        });
      }, pdf);
      await receipt
        .getByRole("button", { name: "Save PDF", exact: true })
        .click();
      await expect.poll(() => existsSync(pdf)).toBe(true);
      if (role === "cashier") {
        await expect(call("cash.close", { closing: 30000 })).rejects.toThrow(
          "Administrator",
        );
        await call("logout");
        await call("login", { username: "owner", password: "owner-password" });
      }
      const cash = await call("cash");
      expect(cash.session.user_id).toBe(actor.id);
      expect(cash.available).toBe(role === "admin" ? 20000 : 30000);
      expect(cash.movements.filter((m: any) => m.type === "sale")).toHaveLength(
        1,
      );
    } finally {
      await app.close();
    }
  });
}
