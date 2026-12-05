import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("Other in every category opens a required custom name and saves the actual product", async () => {
  test.setTimeout(120000);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-other-product-")),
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
    await call("category.save", { name: "Seasonal gifts" });
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    let modal = page.getByRole("dialog", { name: "Add product", exact: true });
    const categories = (await call("catalog")).categories;
    for (const category of categories.filter((c: any) => c.active)) {
      await modal
        .getByLabel("Category", { exact: true })
        .selectOption(String(category.id));
      await expect(
        modal.getByLabel("Custom product name", { exact: true }),
      ).toHaveCount(0);
      const other = modal
        .getByRole("group", { name: "Suggested products" })
        .getByRole("button", { name: "Other", exact: true });
      await expect(other).toBeVisible();
      await other.click();
      const custom = modal.getByLabel("Custom product name", { exact: true });
      await expect(custom).toBeVisible();
      await expect(custom).toBeFocused();
      await expect(custom).toHaveAttribute("required", "");
      await expect(
        modal.getByLabel("Product name", { exact: true }),
      ).toHaveValue("Other");
      expect(
        await custom.evaluate(
          (input: HTMLInputElement) => input.validity.valueMissing,
        ),
      ).toBe(true);
      await custom.fill("Unsaved custom name");
    }
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Snacks" });
    await expect(modal.getByLabel("Product name", { exact: true })).toHaveValue(
      "",
    );
    const suggestions = modal.getByRole("group", {
      name: "Suggested products",
    });
    await suggestions
      .getByRole("button", { name: "Chips", exact: true })
      .click();
    await suggestions
      .getByRole("button", { name: "Other", exact: true })
      .click();
    const custom = modal.getByLabel("Custom product name", { exact: true });
    await expect(custom).toHaveValue("");
    await custom.fill("Roasted chickpeas");
    await expect(
      modal.getByRole("complementary", { name: "Product summary" }),
    ).toContainText("Roasted chickpeas");
    await suggestions
      .getByRole("button", { name: "Biscuits", exact: true })
      .click();
    await expect(custom).toHaveCount(0);
    await expect(modal.getByLabel("Product name", { exact: true })).toHaveValue(
      "Biscuits",
    );
    await suggestions
      .getByRole("button", { name: "Other", exact: true })
      .click();
    await custom.fill("Roasted chickpeas");
    await modal
      .getByLabel("Company / brand name", { exact: true })
      .fill("Store Snacks");
    await modal.getByLabel("Subtype / size", { exact: true }).fill("200 g");
    await modal.getByLabel("Barcode / internal code").fill("CUSTOM-SNACK");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("120");
    await modal
      .getByLabel("Stock source", { exact: true })
      .selectOption("opening");
    await modal.getByLabel("Quantity", { exact: true }).fill("6");
    await modal
      .getByRole("navigation", { name: "Product form sections" })
      .getByRole("button", { name: /Product/ })
      .click();
    await page.screenshot({ path: "test-results/other-custom-product.png" });
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    const saved = (await call("catalog")).products.find(
      (p: any) => p.barcode === "CUSTOM-SNACK",
    );
    expect(saved).toMatchObject({
      name: "Roasted chickpeas · 200 g",
      family_name: "Roasted chickpeas",
      category: "Snacks",
      brand: "Store Snacks",
      selling_price: 12000,
      stock: 6000,
    });
    expect(saved.name).not.toBe("Other");
    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Snacks" });
    await modal
      .getByRole("group", { name: "Suggested products" })
      .getByRole("button", { name: /Show all/ })
      .click();
    await modal
      .getByRole("group", { name: "Suggested products" })
      .getByRole("button", { name: "Roasted chickpeas", exact: true })
      .click();
    await expect(modal.getByLabel("Product name", { exact: true })).toHaveValue(
      "Roasted chickpeas",
    );
    await expect(
      modal.getByLabel("Custom product name", { exact: true }),
    ).toHaveCount(0);
    await modal.getByRole("button", { name: "Cancel", exact: true }).click();
    await page
      .getByRole("button", {
        name: "Edit Roasted chickpeas · 200 g",
        exact: true,
      })
      .click();
    modal = page.getByRole("dialog", { name: "Edit product", exact: true });
    await expect(modal.getByLabel("Product name", { exact: true })).toHaveValue(
      "Roasted chickpeas",
    );
    await modal
      .getByRole("group", { name: "Suggested products" })
      .getByRole("button", { name: "Other", exact: true })
      .click();
    await expect(
      modal.getByLabel("Custom product name", { exact: true }),
    ).toHaveValue("Roasted chickpeas");
    await modal
      .getByLabel("Custom product name", { exact: true })
      .fill("Spiced chickpeas");
    await modal
      .getByRole("button", { name: "Save product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    expect(
      (await call("catalog")).products.find((p: any) => p.id === saved.id),
    ).toMatchObject({ name: "Spiced chickpeas · 200 g", stock: 6000 });
  } finally {
    await app.close();
  }
});
