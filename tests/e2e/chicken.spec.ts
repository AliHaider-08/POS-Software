import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("receive daily chicken by weight and total cost, then sell by kg or customer budget", async () => {
  test.setTimeout(120000);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-chicken-workflow-")),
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
    await call("supplier.save", { name: "Chicken supplier" });
    await call("cash.open", { opening: 3000000 });
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    let modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Chicken" });
    await expect(
      modal.getByLabel("Company / brand name", { exact: true }),
    ).toHaveCount(0);
    await expect(
      modal
        .getByLabel("Selling unit", { exact: true })
        .locator("option:checked"),
    ).toHaveText("Kilogram");
    await modal
      .getByLabel("Product name", { exact: true })
      .fill("Fresh chicken");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("1500");
    await modal.getByLabel("Barcode / internal code").fill("DAILY-CHICKEN");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    await page
      .getByLabel("Filter category", { exact: true })
      .selectOption({ label: "Chicken" });
    await expect(
      page.getByRole("row").filter({ hasText: "DAILY-CHICKEN" }),
    ).toBeVisible();
    await expect(
      page.getByRole("columnheader", { name: "Company / brand", exact: true }),
    ).toHaveCount(0);
    await page.getByLabel("Filter category", { exact: true }).selectOption("");
    const chicken = (await call("catalog")).products.find(
      (p: any) => p.barcode === "DAILY-CHICKEN",
    );
    await page
      .getByRole("button", { name: "Inventory & Expiry", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Receive stock", exact: true });
    await modal
      .getByLabel("Supplier", { exact: true })
      .selectOption({ label: "Chicken supplier" });
    await modal
      .getByLabel("Add product to purchase")
      .selectOption(String(chicken.id));
    await modal.getByLabel("Purchase quantity 1").fill("20");
    await modal
      .getByLabel("Chicken purchase cost 1", { exact: true })
      .fill("25000");
    await expect(modal).toContainText("1,250.00 per kg");
    await modal.getByLabel("Purchase payment terms").selectOption("cash");
    await expect(modal.getByLabel("Amount paid (PKR)")).toHaveValue("25000.00");
    await page.screenshot({ path: "test-results/chicken-purchase.png" });
    await modal
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    expect(
      (await call("catalog")).products.find((p: any) => p.id === chicken.id),
    ).toMatchObject({
      stock: 20000,
      purchase_price: 125000,
      selling_price: 150000,
      brand: "",
    });
    await page
      .getByRole("button", { name: "POS / New Sale", exact: true })
      .click();
    const scan = page.getByLabel("Scan barcode or search products");
    await scan.fill("DAILY-CHICKEN");
    await scan.press("Enter");
    modal = page.getByRole("dialog", {
      name: "Chicken weight / amount",
      exact: true,
    });
    await modal.getByLabel("Chicken weight (kg)").fill("0.75");
    await expect(modal.getByLabel("Chicken sale calculation")).toContainText(
      "1,125.00",
    );
    await modal.getByRole("button", { name: "Add chicken to bill" }).click();
    await expect(page.getByLabel("Quantity for Fresh chicken")).toHaveValue(
      "0.75",
    );
    await page
      .getByRole("button", { name: "Exact amount", exact: true })
      .click();
    await page.getByRole("button", { name: /Complete sale/ }).click();
    await page
      .getByRole("dialog", { name: "Sale completed" })
      .getByRole("button", { name: "Done", exact: true })
      .click();
    expect(
      (await call("catalog")).products.find((p: any) => p.id === chicken.id)
        .stock,
    ).toBe(19250);

    // Cashiers can sell by amount without permission to change the selling rate.
    await call("user.save", {
      username: "counter",
      name: "Counter",
      role: "cashier",
      password: "counter-password",
    });
    await call("logout");
    await call("login", { username: "counter", password: "counter-password" });
    await page.reload();
    await scan.fill("DAILY-CHICKEN");
    await scan.press("Enter");
    modal = page.getByRole("dialog", {
      name: "Chicken weight / amount",
      exact: true,
    });
    await expect(
      modal.getByLabel("Selling price per kg (PKR)"),
    ).toHaveAttribute("readonly", "");
    await modal.getByLabel("Sell chicken by").selectOption("amount");
    await modal.getByLabel("Customer chicken amount (PKR)").fill("999999");
    await expect(
      modal.getByRole("button", { name: "Add chicken to bill" }),
    ).toBeDisabled();
    await modal.getByLabel("Customer chicken amount (PKR)").fill("1000");
    await expect(modal.getByLabel("Chicken sale calculation")).toContainText(
      "0.666 kg",
    );
    await expect(modal.getByLabel("Chicken sale calculation")).toContainText(
      "999.00",
    );
    await page.screenshot({ path: "test-results/chicken-sale-by-amount.png" });
    await modal.getByRole("button", { name: "Add chicken to bill" }).click();
    await page.getByLabel("Weight / amount for Fresh chicken").click();
    await modal.getByLabel("Chicken weight (kg)").fill("0.5");
    await modal.getByRole("button", { name: "Update chicken" }).click();
    await expect(page.getByLabel("Quantity for Fresh chicken")).toHaveValue(
      "0.5",
    );
    await page.getByLabel("Weight / amount for Fresh chicken").click();
    await modal.getByLabel("Sell chicken by").selectOption("amount");
    await modal.getByLabel("Customer chicken amount (PKR)").fill("1000");
    await modal.getByRole("button", { name: "Update chicken" }).click();
    await page
      .getByRole("button", { name: "Exact amount", exact: true })
      .click();
    await page.getByRole("button", { name: /Complete sale/ }).click();
    await expect(
      page.getByRole("dialog", { name: "Sale completed" }),
    ).toBeVisible();
    expect(
      (await call("catalog")).products.find((p: any) => p.id === chicken.id)
        .stock,
    ).toBe(18584);
    await call("logout");
    await call("login", { username: "owner", password: "owner-password" });
    const sales = await call("sales");
    expect((await call("sale.detail", sales[0].id)).items[0]).toMatchObject({
      quantity: 666,
      unit_price: 150000,
      total: 99900,
    });
  } finally {
    await app.close();
  }
});
