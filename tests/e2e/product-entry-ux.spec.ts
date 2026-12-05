import { test, expect, _electron as electron } from "@playwright/test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("product entry offers keyboard focus, live review and optional details without losing saved values", async () => {
  test.setTimeout(120000);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-product-entry-ux-")),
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
    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    let modal = page.getByRole("dialog", { name: "Add product", exact: true });
    const category = modal.getByLabel("Category", { exact: true });
    await expect(category).toBeFocused();
    await category.selectOption({ label: "Drinks" });
    await modal
      .getByLabel("Product name", { exact: true })
      .fill("Friendly Juice");
    await modal.getByLabel("Subtype / size", { exact: true }).fill("500 mL");
    await modal
      .getByLabel("Selling unit", { exact: true })
      .selectOption({ label: "Piece" });

    const sections = modal.getByRole("navigation", {
      name: "Product form sections",
    });
    await sections.getByRole("button", { name: /Barcode/ }).click();
    const barcode = modal.getByLabel("Barcode / internal code");
    await expect(barcode).toBeFocused();
    await expect(barcode).toBeInViewport();
    await barcode.fill("FRIENDLY-JUICE-500");
    await sections.getByRole("button", { name: /Prices & stock/ }).click();
    await expect(
      modal.getByLabel("Stock source", { exact: true }),
    ).toBeFocused();
    await modal
      .getByLabel("Stock source", { exact: true })
      .selectOption("opening");
    await modal
      .getByLabel("Reference purchase price (PKR)", { exact: true })
      .fill("75");
    await modal
      .getByLabel("Selling price (PKR)", { exact: true })
      .fill("125.50");
    await modal.getByLabel("Quantity", { exact: true }).fill("3");
    const summary = modal.getByRole("complementary", {
      name: "Product summary",
    });
    await expect(summary).toContainText("Friendly Juice");
    await expect(summary).toContainText("125.50");
    await expect(summary).toContainText("Piece");

    const options = modal.locator("details.product-entry-optional");
    await expect(options).toHaveJSProperty("open", false);
    await options.locator("summary").click();
    await modal
      .getByLabel("Company / brand name", { exact: true })
      .fill("Friendly Foods");
    await modal
      .getByLabel("Description", { exact: true })
      .fill("Optional details survive collapsing the section.");
    await modal.getByLabel("Minimum stock level", { exact: true }).fill("2");
    await options.locator("summary").click();
    await expect(options).toHaveJSProperty("open", false);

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
      await sections.getByRole("button", { name: /Product/ }).click();
      await expect(category).toBeFocused();
      await expect(category).toBeInViewport();
      await expect
        .poll(() => modal.evaluate((element) => element.scrollTop))
        .toBe(0);
      expect(
        await modal.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      await expect(
        modal.getByRole("button", { name: "Add product", exact: true }),
      ).toBeInViewport();
      await page.screenshot({
        path: `output/add-product-friendly-${size.width}.png`,
      });
    }

    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    const products = await page.evaluate(
      async () => (await window.store.call("catalog")).products,
    );
    const saved = products.find(
      (product: any) => product.barcode === "FRIENDLY-JUICE-500",
    );
    expect(saved).toMatchObject({
      name: "Friendly Juice · 500 mL",
      brand: "Friendly Foods",
      description: "Optional details survive collapsing the section.",
      min_stock: 2000,
      selling_price: 12550,
      purchase_price: 7500,
      stock: 3000,
      active: 1,
    });

    await page
      .getByRole("button", {
        name: "Edit Friendly Juice · 500 mL",
        exact: true,
      })
      .click();
    modal = page.getByRole("dialog", { name: "Edit product", exact: true });
    const editOptions = modal.locator("details.product-entry-optional");
    await expect(editOptions).toHaveJSProperty("open", true);
    await expect(
      modal.getByLabel("Company / brand name", { exact: true }),
    ).toHaveValue("Friendly Foods");
    await expect(modal.getByLabel("Description", { exact: true })).toHaveValue(
      "Optional details survive collapsing the section.",
    );
    await expect(
      modal.getByLabel("Minimum stock level", { exact: true }),
    ).toHaveValue("2");
  } finally {
    await app.close();
  }
});
