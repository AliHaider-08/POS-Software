import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("POS pay later, partial payment, held bills and cashier permission use the customer khata", async () => {
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-pos-khata-")),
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
      name: "Owner",
      username: "owner",
      password: "owner-password",
    });
    const customer = await call("customer.save", {
      name: "Khata shopper",
      phone: "03001234567",
    });
    const product = await call("product.save", {
      name: "Khata milk",
      barcode: "KHATA-MILK",
      category_id: 2,
      unit_id: 1,
      purchase_price: 15000,
      selling_price: 20000,
      min_stock: 0,
      expiry_tracking: false,
    });
    const supplier = await call("supplier.save", { name: "Dairy" });
    const date = new Date().toLocaleDateString("en-CA");
    await call("cash.open", { opening: 100000 });
    await call("purchase.complete", {
      supplier_id: supplier,
      date,
      paid: 0,
      payment_method: "Cash",
      items: [
        {
          product_id: product,
          quantity: 10000,
          unit_cost: 15000,
          batch_number: "KHATA",
          expiry_date: null,
        },
      ],
      request_id: crypto.randomUUID(),
    });
    await page.reload();
    await page
      .getByRole("button", { name: "POS / New Sale", exact: true })
      .click();
    const scan = page.getByLabel("Scan barcode or search products");
    const later = page.getByRole("button", {
      name: "Pay later / Khata",
      exact: true,
    });
    const received = page.getByLabel("Amount received", { exact: true });
    const selected = page.getByLabel("Select customer");
    const complete = page.getByRole("button", {
      name: "Complete sale",
    });
    const add = async () => {
      await scan.fill("KHATA-MILK");
      await scan.press("Enter");
    };
    const detail = () =>
      call("khata.detail", { customer_id: customer, month: date.slice(0, 7) });
    const next = () =>
      page.getByRole("button", { name: "Done", exact: true }).click();

    await add();
    await page
      .getByRole("button", { name: "Exact amount", exact: true })
      .click();
    await later.click();
    await expect(received).toHaveValue("0");
    await expect(later).toHaveAttribute("aria-pressed", "true");
    await complete.click();
    await expect(selected).toBeFocused();
    await expect(page.locator(".pos-payment-hint")).toContainText(
      "Select a registered customer",
    );
    expect(await call("sales")).toHaveLength(0);
    await selected.selectOption(String(customer));
    await expect(later).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".pos-khata-hint")).toContainText(
      "PKR 200.00 will be added to Khata shopper's khata",
    );

    // Holding and navigating away must retain the pay-later choice and customer.
    await page.getByRole("button", { name: "Hold bill", exact: true }).click();
    await page.getByLabel("Customer name or bill label").fill("Khata visit");
    await expect(later).toHaveAttribute("aria-pressed", "true");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Hold bill", exact: true })
      .click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    expect((await call("held.list"))[0].data.pay_later).toBe(true);
    await page.getByRole("button", { name: "Dashboard", exact: true }).click();
    await page
      .getByRole("button", { name: "POS / New Sale", exact: true })
      .click();
    await page.getByRole("button", { name: "Held bills", exact: true }).click();
    await page.getByRole("button", { name: "Resume", exact: true }).click();
    await expect(selected).toHaveValue(String(customer));
    await expect(later).toHaveAttribute("aria-pressed", "true");
    await expect(received).toHaveValue("0");
    await page.screenshot({
      path: "test-results/pos-pay-later.png",
      fullPage: true,
    });
    await page.keyboard.press("F8");
    await expect(
      page.getByRole("dialog", { name: "Sale completed" }),
    ).toContainText("PKR 200.00 added to Khata shopper's khata");
    let d = await detail();
    expect(d).toMatchObject({
      current_balance: 20000,
      udhar: 20000,
      paid_at_purchase: 0,
    });
    expect((await call("cash")).available).toBe(100000);
    expect(await call("held.list")).toHaveLength(0);
    await next();
    await expect(later).toHaveAttribute("aria-pressed", "false");
    await expect(selected).toHaveValue("");

    // Entering some money after Pay later posts only the unpaid remainder.
    await add();
    await selected.selectOption(String(customer));
    await later.click();
    await received.fill("50");
    await expect(page.locator(".pos-khata-hint")).toContainText(
      "PKR 150.00 will be added",
    );
    await complete.click();
    await expect(
      page.getByRole("dialog", { name: "Sale completed" }),
    ).toContainText("PKR 150.00 added to Khata shopper's khata");
    d = await detail();
    expect(d).toMatchObject({
      current_balance: 35000,
      purchases: 40000,
      paid_at_purchase: 5000,
    });
    expect(d.events.filter((e: any) => e.type === "Purchase")).toHaveLength(2);
    expect((await call("cash")).available).toBe(105000);
    expect((await call("catalog")).products[0].stock).toBe(8000);
    await next();

    // Switching back to full payment must clear the pay-later choice.
    await add();
    await selected.selectOption(String(customer));
    await later.click();
    await page.getByRole("button", { name: "Cash", exact: true }).click();
    await expect(later).toHaveAttribute("aria-pressed", "false");
    await expect(received).toHaveValue("");
    await page
      .getByRole("button", { name: "Exact amount", exact: true })
      .click();
    await complete.click();
    await expect(
      page.getByRole("dialog", { name: "Sale completed" }),
    ).toContainText("Payment saved and stock updated.");
    expect((await detail()).current_balance).toBe(35000);
    await next();
    await call("khata.collect", {
      customer_id: customer,
      amount: 35000,
      date,
      payment_method: "Cash",
      request_id: crypto.randomUUID(),
    });
    expect((await detail()).current_balance).toBe(0);

    // Khata remains available in the register after a renderer reload.
    await page.reload();
    await page
      .getByRole("button", { name: "Udhar / Loans", exact: true })
      .click();
    const row = page.getByRole("row").filter({ hasText: "Khata shopper" });
    await row.getByRole("button", { name: "Open khata", exact: true }).click();
    await page
      .getByRole("button", { name: "New credit sale", exact: true })
      .click();
    await expect(selected).toHaveValue(String(customer));
    await expect(later).toHaveAttribute("aria-pressed", "true");

    // A cashier without credit permission cannot create debt from the POS.
    const settings = await call("settings");
    await call("settings.save", { ...settings, allow_cashier_credit: false });
    await call("user.save", {
      name: "Cashier",
      username: "cashier",
      password: "cashier-password",
      role: "cashier",
    });
    await call("login", { username: "cashier", password: "cashier-password" });
    await page.reload();
    await expect(later).toBeDisabled();
    await add();
    await selected.selectOption(String(customer));
    await received.fill("50");
    await complete.click();
    await expect(page.locator(".pos-payment-hint")).toContainText(
      "administrator permission",
    );
    await expect(
      page.getByRole("dialog", { name: "Sale completed" }),
    ).not.toBeVisible();
    const denied = await page.evaluate(
      async (payload) => {
        try {
          await window.store.call("sale.complete", payload);
          return "";
        } catch (error) {
          return (error as Error).message;
        }
      },
      {
        customer_id: customer,
        items: [{ product_id: product, quantity: 1000, unit_price: 20000 }],
        received: 0,
        payment_method: "Cash",
        request_id: crypto.randomUUID(),
      },
    );
    expect(denied).toContain("permission");
  } finally {
    await app.close();
  }
});
