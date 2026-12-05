import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("category suggestions can be edited and selected for separate product sizes", async () => {
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-category-sizes-")),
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
    await page.getByRole("button", { name: "Categories", exact: true }).click();
    const drinksRow = page
      .getByRole("row")
      .filter({ has: page.getByText("Drinks", { exact: true }) });
    await drinksRow.getByRole("button", { name: "Edit", exact: true }).click();
    let modal = page.getByRole("dialog", {
      name: "Edit category",
      exact: true,
    });
    const sizes = modal.getByLabel("Suggested subtypes / sizes");
    await expect(sizes).toHaveValue(/1\.5 L/);
    await sizes.fill("500 mL\n750 mL\n1 L\n1.5 L\n2 L\nCan");
    await modal
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    for (const [size, code, price] of [
      ["1.5 L", "7UP-15", "200"],
      ["750 mL", "7UP-750", "125"],
    ]) {
      await page
        .getByRole("button", { name: "Add product", exact: true })
        .click();
      modal = page.getByRole("dialog", { name: "Add product", exact: true });
      await modal.getByLabel("Product name", { exact: true }).fill("7UP");
      await modal
        .getByLabel("Category", { exact: true })
        .selectOption({ label: "Drinks" });
      await modal
        .getByRole("group", { name: "Suggested subtypes" })
        .getByRole("button", { name: size, exact: true })
        .click();
      await expect(
        modal.getByLabel("Subtype / size", { exact: true }),
      ).toHaveValue(size);
      await modal
        .getByLabel("Selling unit", { exact: true })
        .selectOption({ label: "Piece" });
      await modal.getByLabel("Barcode / internal code").fill(code);
      await modal
        .getByLabel("Selling price (PKR)", { exact: true })
        .fill(price);
      await modal
        .getByLabel("Stock source", { exact: true })
        .selectOption("opening");
      await modal.getByLabel("Quantity", { exact: true }).fill("3");
      await modal
        .getByRole("button", { name: "Add product", exact: true })
        .click();
      await expect(modal).not.toBeVisible();
    }
    await page.reload();
    const products = await page.evaluate(
      async () => (await window.store.call("catalog")).products,
    );
    expect(products.find((p: any) => p.barcode === "7UP-15")).toMatchObject({
      name: "7UP · 1.5 L",
      selling_price: 20000,
      stock: 3000,
    });
    expect(products.find((p: any) => p.barcode === "7UP-750")).toMatchObject({
      name: "7UP · 750 mL",
      selling_price: 12500,
      stock: 3000,
    });
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await modal.getByLabel("Product name", { exact: true }).fill("Chips");
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Snacks" });
    const suggestions = modal.getByRole("group", {
      name: "Suggested subtypes",
    });
    await expect(
      suggestions.getByRole("button", { name: "Family pack", exact: true }),
    ).toBeVisible();
    await expect(
      suggestions.getByRole("button", { name: "1.5 L", exact: true }),
    ).toHaveCount(0);
    await modal
      .getByLabel("Subtype / size", { exact: true })
      .fill("Special pack");
    await expect(
      modal.getByLabel("Subtype / size", { exact: true }),
    ).toHaveValue("Special pack");
  } finally {
    await app.close();
  }
});
