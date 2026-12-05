import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("stationery suggestions create separately priced pen and notebook stock", async () => {
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-stationery-")),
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
    await page.evaluate(() =>
      window.store.call("setup", {
        username: "owner",
        name: "Owner",
        password: "owner-password",
      }),
    );
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    for (const item of [
      {
        name: "Ballpoint pen",
        variant: "Blue",
        barcode: "PEN-BLUE",
        price: "30",
        quantity: "12",
      },
      {
        name: "Notebook",
        variant: "200 pages",
        barcode: "NOTEBOOK-200",
        price: "150",
        quantity: "5",
      },
    ]) {
      await page
        .getByRole("button", { name: "Add product", exact: true })
        .click();
      const modal = page.getByRole("dialog", {
        name: "Add product",
        exact: true,
      });
      await modal
        .getByLabel("Category", { exact: true })
        .selectOption({ label: "Stationery" });
      const suggestions = modal.getByRole("group", {
        name: "Suggested products",
      });
      await suggestions.getByRole("button", { name: /Show all/ }).click();
      await expect(
        suggestions.getByRole("button", { name: "Geometry box", exact: true }),
      ).toBeVisible();
      await suggestions
        .getByRole("button", { name: item.name, exact: true })
        .click();
      await modal
        .getByRole("group", { name: "Suggested subtypes" })
        .getByRole("button", { name: item.variant, exact: true })
        .click();
      await expect(
        modal
          .getByLabel("Selling unit", { exact: true })
          .locator("option:checked"),
      ).toHaveText("Piece");
      await modal.getByLabel("Barcode / internal code").fill(item.barcode);
      await modal
        .getByLabel("Selling price (PKR)", { exact: true })
        .fill(item.price);
      await modal
        .getByLabel("Stock source", { exact: true })
        .selectOption("opening");
      await modal.getByLabel("Quantity", { exact: true }).fill(item.quantity);
      await modal
        .getByRole("button", { name: "Add product", exact: true })
        .click();
      await expect(modal).not.toBeVisible();
    }
    const products = await page.evaluate(
      async () => (await window.store.call("catalog")).products,
    );
    expect(products.find((p: any) => p.barcode === "PEN-BLUE")).toMatchObject({
      name: "Ballpoint pen · Blue",
      category: "Stationery",
      unit: "Piece",
      selling_price: 3000,
      stock: 12000,
    });
    expect(
      products.find((p: any) => p.barcode === "NOTEBOOK-200"),
    ).toMatchObject({
      name: "Notebook · 200 pages",
      category: "Stationery",
      unit: "Piece",
      selling_price: 15000,
      stock: 5000,
    });
  } finally {
    await app.close();
  }
});
