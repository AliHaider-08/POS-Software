import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("company or brand is hidden for Chicken and saved for other categories", async () => {
  test.setTimeout(120000);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-product-brands-")),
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
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    let modal = page.getByRole("dialog", { name: "Add product", exact: true });
    const brand = modal.getByLabel("Company / brand name", { exact: true });
    await expect(brand).toHaveAttribute("maxlength", "100");
    await brand.fill("Lux");
    const categories = (await call("catalog")).categories;
    for (const category of categories.filter((c: any) => c.active)) {
      await modal
        .getByLabel("Category", { exact: true })
        .selectOption(String(category.id));
      if (category.name === "Chicken") {
        await expect(brand).toHaveCount(0);
        await expect(
          modal.getByRole("complementary", { name: "Product summary" }),
        ).not.toContainText("Company / brand");
        await expect(
          modal.locator('input[type="hidden"][name="brand"]'),
        ).toHaveValue("");
        continue;
      }
      await expect(
        modal
          .getByRole("region", { name: "Category and product" })
          .getByLabel("Company / brand name"),
      ).toBeVisible();
      await expect(brand).toHaveValue("Lux");
      await expect(
        modal.locator("details.product-entry-optional"),
      ).toHaveJSProperty("open", false);
    }
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Personal Care" });
    await modal.getByLabel("Product name", { exact: true }).fill("Soap");
    await modal.getByLabel("Subtype / size", { exact: true }).fill("125 g");
    await modal.getByLabel("Barcode / internal code").fill("SOAP-LUX");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("200");
    await expect(
      modal.getByRole("complementary", { name: "Product summary" }),
    ).toContainText("Lux");
    await page.screenshot({ path: "test-results/product-company-brand.png" });
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    await expect(
      page.getByRole("columnheader", { name: "Company / brand", exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("row")
        .filter({ hasText: "SOAP-LUX" })
        .getByRole("cell", { name: "Lux", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Add subtype to Soap", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Add subtype", exact: true });
    await expect(
      modal.getByLabel("Company / brand name", { exact: true }),
    ).toHaveValue("Lux");
    await modal.getByRole("button", { name: "Cancel", exact: true }).click();
    await page
      .getByLabel("Filter category", { exact: true })
      .selectOption({ label: "Chicken" });
    await expect(
      page.getByRole("columnheader", { name: "Company / brand", exact: true }),
    ).toHaveCount(0);
    await page.getByLabel("Filter category", { exact: true }).selectOption("");
    await expect(
      page.getByRole("columnheader", { name: "Company / brand", exact: true }),
    ).toBeVisible();

    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Cleaning Products" });
    await expect(
      modal.locator('#product-brand-names option[value="Lux"]'),
    ).toHaveCount(1);
    await modal
      .getByLabel("Product name", { exact: true })
      .fill("Cleaning cloth");
    await modal
      .getByLabel("Company / brand name", { exact: true })
      .fill("Home Supplies");
    await modal
      .getByLabel("Selling unit", { exact: true })
      .selectOption({ label: "Piece" });
    await modal.getByLabel("Barcode / internal code").fill("CLOTH-HOME");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("80");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    const search = page.getByPlaceholder(
      "Search product, subtype, barcode, or company / brand…",
    );
    // Saving a new item keeps its category selected; search across both categories here.
    await page.getByLabel("Filter category", { exact: true }).selectOption("");
    await search.fill("Lux");
    await expect(
      page.getByRole("row").filter({ hasText: "SOAP-LUX" }),
    ).toBeVisible();
    await expect(
      page.getByRole("row").filter({ hasText: "CLOTH-HOME" }),
    ).toHaveCount(0);
    await search.fill("");
    await page
      .getByRole("button", { name: "Edit Cleaning cloth", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Edit product", exact: true });
    await expect(
      modal.getByLabel("Company / brand name", { exact: true }),
    ).toHaveValue("Home Supplies");
    await modal.getByLabel("Company / brand name", { exact: true }).fill("");
    await modal
      .getByRole("button", { name: "Save product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    expect(
      (await call("catalog")).products.find(
        (p: any) => p.barcode === "CLOTH-HOME",
      ).brand,
    ).toBe("");
    await app.close();
    app = await electron.launch({
      args: [resolve("dist-electron/main.cjs")],
      env,
    });
    page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await call("login", { username: "owner", password: "owner-password" });
    const products = (await call("catalog")).products;
    expect(products.find((p: any) => p.barcode === "SOAP-LUX")).toMatchObject({
      brand: "Lux",
      category: "Personal Care",
    });
    expect(products.find((p: any) => p.barcode === "CLOTH-HOME").brand).toBe(
      "",
    );
  } finally {
    await app.close();
  }
});
