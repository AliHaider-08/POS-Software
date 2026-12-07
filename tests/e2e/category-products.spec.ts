import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("new items stay with their selected category's existing products and remain available there", async () => {
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "pos-category-products-")),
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
    const call = (action: string, payload?: unknown): Promise<any> =>
      page.evaluate(
        ({ action, payload }) => window.store.call(action, payload),
        { action, payload },
      );
    await call("setup", {
      name: "Owner",
      username: "owner",
      password: "owner-password",
    });
    const catalog = await call("catalog");
    const drinks = catalog.categories.find((c: any) => c.name === "Drinks");
    const snacks = catalog.categories.find((c: any) => c.name === "Snacks");
    const other = catalog.categories.find(
      (c: any) => c.name === "Other Products",
    );
    const piece = catalog.units.find((u: any) => u.name === "Piece");
    const seed = (name: string, category: number, variant = "") =>
      call("product.save", {
        name,
        category_id: category,
        variant,
        unit_id: piece.id,
        purchase_price: 5000,
        selling_price: 8000,
        min_stock: 0,
        expiry_tracking: false,
      });
    const existingDrink = await seed("Zesty drink", drinks.id, "500 mL");
    await seed("Apple juice", drinks.id);
    await seed("Chips", snacks.id);
    await seed("Middle item", other.id);
    const before = await call("catalog");
    const drink = before.products.find((p: any) => p.id === existingDrink);
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    const categoryFilter = page.getByLabel("Filter category", { exact: true });
    const productFilter = page.getByLabel("Filter product", { exact: true });
    const search = page.getByPlaceholder(
      "Search product, subtype, barcode, or company / brand…",
    );
    await categoryFilter.selectOption(String(drinks.id));
    await productFilter.selectOption(String(drink.family_id));
    await search.fill("Zesty");
    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    let modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await expect(modal.getByLabel("Category", { exact: true })).toHaveValue(
      String(drinks.id),
    );
    await modal
      .getByRole("group", { name: "Suggested products", exact: true })
      .getByRole("button", { name: "Other", exact: true })
      .click();
    await modal
      .getByLabel("Custom product name", { exact: true })
      .fill("Berry drink");
    await modal.getByLabel("Subtype / size", { exact: true }).fill("1 L");
    await modal.getByLabel("Barcode / internal code").fill("CATEGORY-BERRY-1L");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("100");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    await expect(categoryFilter).toHaveValue(String(drinks.id));
    await expect(productFilter).toHaveValue("");
    await expect(search).toHaveValue("");
    const rows = page.locator("tbody tr");
    for (const name of [
      "Zesty drink · 500 mL",
      "Apple juice",
      "Berry drink · 1 L",
    ])
      await expect(rows.filter({ hasText: name })).toHaveCount(1);
    await expect(rows).toHaveCount(3);
    const after = await call("catalog");
    expect(after.categories.map((c: any) => c.id)).toEqual(
      before.categories.map((c: any) => c.id),
    );
    expect(after.products.find((p: any) => p.id === existingDrink)).toEqual(
      drink,
    );
    expect(
      after.products.find((p: any) => p.barcode === "CATEGORY-BERRY-1L"),
    ).toMatchObject({
      category_id: drinks.id,
      category: "Drinks",
      name: "Berry drink · 1 L",
    });
    await page.screenshot({
      path: "test-results/existing-category-products.png",
    });

    // A product filter also provides category context when All categories is selected.
    await categoryFilter.selectOption("");
    await productFilter.selectOption(String(drink.family_id));
    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await expect(modal.getByLabel("Category", { exact: true })).toHaveValue(
      String(drinks.id),
    );
    // An explicit different category must be respected as well.
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption(String(snacks.id));
    await modal.getByLabel("Product name", { exact: true }).fill("Nut mix");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("120");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    await expect(categoryFilter).toHaveValue(String(snacks.id));
    await expect(rows.filter({ hasText: "Chips" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "Nut mix" })).toHaveCount(1);
    await expect(rows).toHaveCount(2);
    await categoryFilter.selectOption("");
    await expect(rows).toHaveCount(6);
    const categories = await rows
      .locator(".products-category")
      .allTextContents();
    const groups = categories.filter(
      (name, index) => index === 0 || categories[index - 1] !== name,
    );
    expect(groups).toHaveLength(new Set(categories).size);
    await page
      .getByRole("button", { name: "POS / New Sale", exact: true })
      .click();
    await page.getByRole("button", { name: "Drinks", exact: true }).click();
    await expect(
      page.locator(".pos-product").filter({ hasText: "Berry drink · 1 L" }),
    ).toHaveCount(1);
    await expect(
      page.locator(".pos-product").filter({ hasText: "Apple juice" }),
    ).toHaveCount(1);
    await page
      .getByRole("button", { name: "Other Products", exact: true })
      .click();
    await expect(
      page.locator(".pos-product").filter({ hasText: "Berry drink · 1 L" }),
    ).toHaveCount(0);
  } finally {
    await app.close();
  }
});
