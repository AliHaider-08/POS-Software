import { test, expect, _electron as electron } from "@playwright/test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("Drinks company suggestions can be selected, added and removed without deleting products", async () => {
  test.setTimeout(120000);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-drink-brands-")),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  let app = await electron.launch({
    args: [resolve("dist-electron/main.cjs")],
    env,
  });
  try {
    let page = await app.firstWindow();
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
    const catalog = await call("catalog");
    const drinks = catalog.categories.find((c: any) => c.name === "Drinks");
    expect(catalog.products).toEqual([]);
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    const addProduct = () =>
      page.getByRole("button", { name: "Add product", exact: true });
    await addProduct().click();
    let modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption(String(drinks.id));
    let companies = modal.getByRole("group", {
      name: "Suggested companies / brands",
      exact: true,
    });
    for (const brand of [
      "Pepsi",
      "Coca-Cola",
      "Fanta",
      "Sprite",
      "7 Up",
      "Next Cola",
    ])
      await expect(
        companies.getByRole("button", { name: brand, exact: true }),
      ).toBeVisible();
    const productChoices = () =>
      modal.getByRole("group", { name: "Suggested products", exact: true });
    await expect(
      productChoices().getByRole("button", {
        name: /^(7\s*up|Pepsi|Coca[- ]?Cola|Fanta|Sprite|Next\s*Cola)$/i,
      }),
    ).toHaveCount(0);
    await expect(
      modal.locator('#product-family-names option[value="7UP"]'),
    ).toHaveCount(0);
    await expect(
      modal.locator('#product-family-names option[value="Pepsi"]'),
    ).toHaveCount(0);
    await expect(
      productChoices().getByRole("button", { name: "Juice", exact: true }),
    ).toBeVisible();
    await expect(
      productChoices().getByRole("button", { name: "Other", exact: true }),
    ).toBeVisible();
    mkdirSync("output", { recursive: true });
    for (const width of [1366, 1024]) {
      await app.evaluate(({ BrowserWindow }, width) => {
        BrowserWindow.getAllWindows()[0].setBounds({ width, height: 768 });
      }, width);
      expect(
        await modal.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      await companies.scrollIntoViewIfNeeded();
      await expect(companies).toBeInViewport();
      await page.screenshot({
        path: `output/drink-company-suggestions-${width}.png`,
        fullPage: true,
      });
    }
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setBounds({ width: 1366, height: 768 });
    });
    await companies.getByRole("button", { name: "7 Up", exact: true }).click();
    await expect(modal.getByLabel("Product name", { exact: true })).toHaveValue(
      "7 Up",
    );
    await expect(
      modal.getByLabel("Company / brand name", { exact: true }),
    ).toHaveValue("7 Up");
    await companies.getByRole("button", { name: "Pepsi", exact: true }).click();
    await expect(modal.getByLabel("Product name", { exact: true })).toHaveValue(
      "Pepsi",
    );
    await expect(
      modal.getByLabel("Company / brand name", { exact: true }),
    ).toHaveValue("Pepsi");
    await modal.getByLabel("Product name", { exact: true }).fill("Cola bottle");
    await companies.getByRole("button", { name: "Fanta", exact: true }).click();
    await expect(modal.getByLabel("Product name", { exact: true })).toHaveValue(
      "Cola bottle",
    );
    await productChoices()
      .getByRole("button", { name: "Other", exact: true })
      .click();
    await companies.getByRole("button", { name: "Pepsi", exact: true }).click();
    await expect(modal.getByLabel("Product name", { exact: true })).toHaveValue(
      "Other",
    );
    await expect(
      modal.getByLabel("Custom product name", { exact: true }),
    ).toHaveValue("");
    await modal
      .getByLabel("Custom product name", { exact: true })
      .fill("House cola");
    await companies
      .getByRole("button", { name: "Sprite", exact: true })
      .click();
    await expect(
      modal.getByLabel("Custom product name", { exact: true }),
    ).toHaveValue("House cola");
    await productChoices()
      .getByRole("button", { name: "Juice", exact: true })
      .click();
    await companies.getByRole("button", { name: "Pepsi", exact: true }).click();
    await expect(modal.getByLabel("Product name", { exact: true })).toHaveValue(
      "Juice",
    );
    await modal.getByLabel("Product name", { exact: true }).fill("Cola bottle");
    await modal.getByLabel("Subtype / size", { exact: true }).fill("500 mL");
    await modal.getByLabel("Barcode / internal code").fill("DRINK-BRAND-SAVED");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("150");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    expect(
      (await call("catalog")).products.find(
        (p: any) => p.barcode === "DRINK-BRAND-SAVED",
      ),
    ).toMatchObject({
      name: "Cola bottle · 500 mL",
      brand: "Pepsi",
      category: "Drinks",
      selling_price: 15000,
    });
    // A saved family that is also a company must not return as a second choice.
    await call("product.save", {
      name: "7UP",
      barcode: "SAVED-DUPLICATE-7UP",
      category_id: drinks.id,
      brand: "7 Up",
      unit_id: catalog.units.find((u: any) => u.name === "Piece").id,
      purchase_price: 10000,
      selling_price: 15000,
      min_stock: 0,
      expiry_tracking: false,
    });
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await addProduct().click();
    modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption(String(drinks.id));
    await expect(
      productChoices().getByRole("button", { name: "Pepsi", exact: true }),
    ).toHaveCount(0);
    await expect(
      modal.locator('#product-family-names option[value="Pepsi"]'),
    ).toHaveCount(0);
    await expect(
      productChoices().getByRole("button", { name: "7UP", exact: true }),
    ).toHaveCount(0);
    await expect(
      modal.locator('#product-family-names option[value="7UP"]'),
    ).toHaveCount(0);
    await modal.getByRole("button", { name: "Cancel", exact: true }).click();
    await page
      .getByRole("button", { name: "Add subtype to 7UP", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Add subtype", exact: true });
    await modal
      .getByRole("group", { name: "Suggested companies / brands", exact: true })
      .getByRole("button", { name: "Fanta", exact: true })
      .click();
    await expect(modal.getByLabel("Product name", { exact: true })).toHaveValue(
      "7UP",
    );
    await modal.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("button", { name: "Categories", exact: true }).click();
    const drinksRow = () =>
      page
        .getByRole("row")
        .filter({ has: page.getByText("Drinks", { exact: true }) });
    await drinksRow()
      .getByRole("button", { name: "Edit", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Edit category", exact: true });
    const suggestions = modal.getByLabel("Suggested companies / brands", {
      exact: true,
    });
    await expect(suggestions).toHaveValue(/Pepsi/);
    await suggestions.fill(
      "Coca-Cola\nFanta\nSprite\n7 Up\nNext Cola\nLocal Cola",
    );
    await modal
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await addProduct().click();
    modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption(String(drinks.id));
    companies = modal.getByRole("group", {
      name: "Suggested companies / brands",
      exact: true,
    });
    await expect(
      companies.getByRole("button", { name: "Pepsi", exact: true }),
    ).toHaveCount(0);
    await expect(
      modal.locator('#product-brand-names option[value="Pepsi"]'),
    ).toHaveCount(0);
    await companies
      .getByRole("button", { name: "Local Cola", exact: true })
      .click();
    await expect(
      modal.getByLabel("Company / brand name", { exact: true }),
    ).toHaveValue("Local Cola");
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Personal Care" });
    await expect(
      modal.locator('#product-brand-names option[value="Next Cola"]'),
    ).toHaveCount(0);
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Chicken" });
    await expect(
      modal.getByLabel("Company / brand name", { exact: true }),
    ).toHaveCount(0);
    await expect(
      modal.getByRole("group", {
        name: "Suggested companies / brands",
        exact: true,
      }),
    ).toHaveCount(0);
    await modal.getByRole("button", { name: "Cancel", exact: true }).click();
    await page
      .getByRole("button", { name: "Edit Cola bottle · 500 mL", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Edit product", exact: true });
    await expect(
      modal.getByLabel("Company / brand name", { exact: true }),
    ).toHaveValue("Pepsi");
    await modal
      .getByRole("group", { name: "Suggested companies / brands", exact: true })
      .getByRole("button", { name: "Coca-Cola", exact: true })
      .click();
    await expect(modal.getByLabel("Product name", { exact: true })).toHaveValue(
      "Cola bottle",
    );
    await modal.getByRole("button", { name: "Cancel", exact: true }).click();
    await app.close();
    app = await electron.launch({
      args: [resolve("dist-electron/main.cjs")],
      env,
    });
    page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await call("login", { username: "owner", password: "owner-password" });
    const reopened = await call("catalog");
    expect(
      reopened.categories.find((c: any) => c.id === drinks.id)
        .brand_suggestions,
    ).toEqual([
      "Coca-Cola",
      "Fanta",
      "Sprite",
      "7 Up",
      "Next Cola",
      "Local Cola",
    ]);
    expect(reopened.products).toHaveLength(2);
    expect(
      reopened.products.find((p: any) => p.barcode === "DRINK-BRAND-SAVED"),
    ).toMatchObject({ name: "Cola bottle · 500 mL", brand: "Pepsi" });
  } finally {
    await app.close();
  }
});
