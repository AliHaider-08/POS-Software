import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("product catalog design retains product details, filters, actions, and the existing sidebar", async () => {
  test.setTimeout(120000);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "pos-products-design-")),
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
      business_name: "Saleem Super Stores",
      name: "Saleem",
      username: "owner",
      password: "owner-password",
    });
    const initial = await call("catalog");
    const chicken = initial.categories.find(
      (row: any) => row.name === "Chicken",
    );
    const drinks = initial.categories.find((row: any) => row.name === "Drinks");
    const kg = initial.units.find((row: any) => row.name === "Kilogram");
    const piece = initial.units.find((row: any) => row.name === "Piece");
    await call("product.save", {
      name: "Whole chicken",
      category_id: chicken.id,
      unit_id: kg.id,
      purchase_price: 60000,
      selling_price: 80000,
      min_stock: 0,
      expiry_tracking: false,
      opening_stock: {
        quantity: 66998,
        expiry_date: null,
        request_id: crypto.randomUUID(),
      },
    });
    await page.reload();
    await page.setViewportSize({ width: 1366, height: 768 });
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    const sidebarStyle = () =>
      page.locator(".sidebar").evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          width: style.width,
          background: style.backgroundImage,
          padding: style.padding,
        };
      });
    const existingSidebar = await sidebarStyle();
    await nav.getByRole("button", { name: "Products", exact: true }).click();
    expect(await sidebarStyle()).toEqual(existingSidebar);
    const products = page.locator(".products-page");
    const rows = products.locator("tbody tr");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Category: Chicken");
    await expect(rows.first()).toContainText("800.00");
    await expect(rows.first()).toContainText("66.998");
    await expect(rows.first()).toContainText("In stock");
    await expect
      .poll(() =>
        products
          .locator(".product-avatar img")
          .evaluate(
            (element: HTMLImageElement) =>
              element.complete && element.naturalWidth > 0,
          ),
      )
      .toBe(true);
    for (const viewport of [
      { width: 1672, height: 941 },
      { width: 1366, height: 768 },
      { width: 1024, height: 700 },
    ]) {
      await page.setViewportSize(viewport);
      await expect(
        products.getByRole("button", { name: "Add product", exact: true }),
      ).toBeInViewport();
      await expect(
        products.getByLabel("Filter category", { exact: true }),
      ).toBeInViewport();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path:
          viewport.width === 1672
            ? "output/products-page-preview.png"
            : `test-results/products-design-${viewport.width}.png`,
      });
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    await rows
      .first()
      .getByRole("button", { name: "Edit Whole chicken", exact: true })
      .click();
    let modal = page.getByRole("dialog", { name: "Edit product", exact: true });
    await expect(
      modal.getByLabel("Selling price (PKR)", { exact: true }),
    ).toHaveValue("800");
    await modal.getByRole("button", { name: "Cancel", exact: true }).click();
    await rows
      .first()
      .getByRole("button", { name: "Print barcode labels", exact: true })
      .click();
    modal = page.getByRole("dialog", {
      name: "Print barcode labels",
      exact: true,
    });
    await expect(modal.getByLabel("Number of labels")).toHaveValue("1");
    await modal.getByRole("button", { name: "Cancel", exact: true }).click();
    await products
      .getByLabel("Filter category", { exact: true })
      .selectOption(String(chicken.id));
    await expect(
      products.getByRole("columnheader", {
        name: "Company / brand",
        exact: true,
      }),
    ).toHaveCount(0);

    const juiceId = await call("product.save", {
      name: "Fresh juice",
      variant: "500 mL",
      brand: "Friendly Foods",
      barcode: "DESIGN-JUICE-500",
      category_id: drinks.id,
      unit_id: piece.id,
      purchase_price: 10000,
      selling_price: 15000,
      min_stock: 2000,
      expiry_tracking: true,
      opening_stock: {
        quantity: 5000,
        expiry_date: "2099-06-30",
        request_id: crypto.randomUUID(),
      },
    });
    await call("product.save", {
      name: "Retired drink",
      category_id: drinks.id,
      unit_id: piece.id,
      purchase_price: 0,
      selling_price: 10000,
      min_stock: 0,
      expiry_tracking: false,
      active: false,
    });
    await page.reload();
    await nav.getByRole("button", { name: "Products", exact: true }).click();
    await expect(rows).toHaveCount(2);
    const juice = rows.filter({ hasText: "DESIGN-JUICE-500" });
    await expect(juice).toContainText("Friendly Foods");
    await expect(juice).toContainText("Next expiry:");
    await expect(juice).toContainText("2099");
    const search = products.getByPlaceholder(
      "Search product, subtype, barcode, or company / brand…",
    );
    await search.fill("Friendly Foods");
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Fresh juice");
    await search.fill("missing-product");
    await expect(
      products.getByText("Add your first product", { exact: true }),
    ).toBeVisible();
    await products
      .getByRole("button", { name: "Clear search", exact: true })
      .click();
    await products
      .getByLabel("Filter category", { exact: true })
      .selectOption(String(drinks.id));
    await expect(rows).toHaveCount(1);
    await products.getByLabel("Show inactive", { exact: true }).check();
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "Retired drink" })).toContainText(
      "Inactive",
    );
    const saved = await call("catalog");
    const savedJuice = saved.products.find((row: any) => row.id === juiceId);
    await products
      .getByLabel("Filter product", { exact: true })
      .selectOption(String(savedJuice.family_id));
    await expect(rows).toHaveCount(1);
    await rows
      .first()
      .getByRole("button", { name: "Add subtype to Fresh juice", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Add subtype", exact: true });
    await expect(
      modal.getByLabel("Company / brand name", { exact: true }),
    ).toHaveValue("Friendly Foods");
    await modal.getByRole("button", { name: "Cancel", exact: true }).click();
    expect((await call("catalog")).products).toEqual(saved.products);
    await products
      .getByRole("button", { name: "View purchases", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Purchases", exact: true }),
    ).toBeVisible();
    await nav.getByRole("button", { name: "Products", exact: true }).click();
    expect(await sidebarStyle()).toEqual(existingSidebar);
    await page.setViewportSize({ width: 1672, height: 941 });
    await page.screenshot({ path: "test-results/products-design-mixed.png" });
  } finally {
    await app.close();
  }
});
