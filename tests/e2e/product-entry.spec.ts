import { test, expect, _electron as electron } from "@playwright/test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("category-first entry distinguishes packaged rice, liquid oil and loose chicken", async () => {
  test.setTimeout(120000);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-product-entry-")),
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
    const addProduct = () =>
      page.getByRole("button", { name: "Add product", exact: true }).click();
    await addProduct();
    let modal = page.getByRole("dialog", { name: "Add product", exact: true });
    const firstInput = modal.locator("input, select").first();
    await expect(firstInput).toHaveAttribute("name", "category_id");
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Household Items" });
    await modal
      .getByRole("group", { name: "Suggested products" })
      .getByRole("button", { name: "Rice", exact: true })
      .click();
    const variants = modal.getByRole("group", { name: "Suggested subtypes" });
    await expect(
      variants.getByRole("button", { name: "3 kg", exact: true }),
    ).toBeVisible();
    await expect(
      variants.getByRole("button", { name: "5 L", exact: true }),
    ).toHaveCount(0);
    await variants.getByRole("button", { name: "5 kg", exact: true }).click();
    await modal.getByLabel("Product name", { exact: true }).fill("Cooking oil");
    await expect(
      modal.getByLabel("Subtype / size", { exact: true }),
    ).toHaveValue("");
    await expect(
      variants.getByRole("button", { name: "5 L", exact: true }),
    ).toBeVisible();
    await modal
      .getByRole("group", { name: "Suggested products" })
      .getByRole("button", { name: "Rice", exact: true })
      .click();
    await variants.getByRole("button", { name: "5 kg", exact: true }).click();
    await expect(
      modal
        .getByLabel("Selling unit", { exact: true })
        .locator("option:checked"),
    ).toHaveText("Piece");
    await modal.getByLabel("Barcode / internal code").fill("RICE-5KG");
    await modal
      .getByLabel("Stock source", { exact: true })
      .selectOption("opening");
    await modal.getByLabel("Quantity", { exact: true }).fill("4");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("1500");
    mkdirSync("output", { recursive: true });
    for (const size of [
      { width: 1366, height: 768 },
      { width: 1024, height: 700 },
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, size) =>
          BrowserWindow.getAllWindows()[0].setBounds(size),
        size,
      );
      await modal
        .getByLabel("Category", { exact: true })
        .scrollIntoViewIfNeeded();
      expect(
        await modal.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      await page.screenshot({ path: `output/product-entry-${size.width}.png` });
    }
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    await addProduct();
    modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Household Items" });
    await modal
      .getByRole("group", { name: "Suggested products" })
      .getByRole("button", { name: "Cooking oil", exact: true })
      .click();
    await expect(
      modal
        .getByRole("group", { name: "Suggested subtypes" })
        .getByRole("button", { name: "5 kg", exact: true }),
    ).toHaveCount(0);
    await modal
      .getByRole("radio", { name: /Loose \/ by weight or volume/ })
      .click();
    await expect(
      modal
        .getByLabel("Selling unit", { exact: true })
        .locator("option:checked"),
    ).toHaveText("Litre");
    await modal.getByLabel("Barcode / internal code").fill("LOOSE-OIL");
    await modal
      .getByLabel("Stock source", { exact: true })
      .selectOption("opening");
    await modal.getByLabel("Quantity", { exact: true }).fill("5.5");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("550");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    await addProduct();
    modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Drinks" });
    await modal
      .getByRole("group", { name: "Suggested companies / brands" })
      .getByRole("button", { name: "7 Up", exact: true })
      .click();
    await modal
      .getByRole("group", { name: "Suggested subtypes" })
      .getByRole("button", { name: "Can", exact: true })
      .click();
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Chicken" });
    await expect(
      modal.getByLabel("Subtype / size", { exact: true }),
    ).toHaveCount(0);
    await expect(
      modal.getByRole("group", { name: "Suggested subtypes", exact: true }),
    ).toHaveCount(0);
    await modal
      .getByRole("group", { name: "Suggested products" })
      .getByRole("button", { name: "Boneless chicken", exact: true })
      .click();
    await modal
      .getByRole("radio", { name: /Loose \/ by weight or volume/ })
      .click();
    await expect(
      modal
        .getByLabel("Selling unit", { exact: true })
        .locator("option:checked"),
    ).toHaveText("Kilogram");
    await expect(modal.getByLabel("Barcode / internal code")).toHaveCount(0);
    await modal
      .getByLabel("Stock source", { exact: true })
      .selectOption("opening");
    await modal.getByLabel("Quantity", { exact: true }).fill("2.5");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("1000");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    const products = await page.evaluate(
      async () => (await window.store.call("catalog")).products,
    );
    expect(products.find((p: any) => p.barcode === "RICE-5KG")).toMatchObject({
      name: "Rice · 5 kg",
      unit: "Piece",
      stock: 4000,
      selling_price: 150000,
    });
    expect(products.find((p: any) => p.barcode === "LOOSE-OIL")).toMatchObject({
      name: "Cooking oil",
      unit: "Litre",
      stock: 5500,
      selling_price: 55000,
    });
    expect(
      products.find((p: any) => p.name === "Boneless chicken"),
    ).toMatchObject({
      name: "Boneless chicken",
      unit: "Kilogram",
      stock: 2500,
      selling_price: 100000,
      barcode: "",
      variant: "",
      family_id: null,
    });
  } finally {
    await app.close();
  }
});
