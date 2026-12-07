import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { openDatabase } from "../../electron/database";
import { StoreService } from "../../electron/service";

test("legacy Whole chicken duplicates become one POS item and another delivery increases its stock", async () => {
  test.setTimeout(120000);
  const root = mkdtempSync(join(tmpdir(), "pos-one-chicken-item-"));
  const s = new StoreService(
    openDatabase(join(root, "database", "saleem_store.db")),
  );
  let first: any;
  try {
    s.dispatch("setup", {
      username: "owner",
      name: "Owner",
      password: "owner-password",
    });
    const category = s.one("SELECT id FROM categories WHERE name='Chicken'").id;
    const unit = s.one("SELECT id FROM units WHERE name='Kilogram'").id;
    const supplier = s.dispatch("supplier.save", { name: "Daily supplier" });
    const receive = (name: string, quantity: number, price: number) =>
      s.dispatch("product.purchase", {
        product: {
          name,
          category_id: category,
          unit_id: unit,
          purchase_price: 50000,
          selling_price: price,
          min_stock: 0,
          expiry_tracking: false,
        },
        purchase: {
          supplier_id: supplier,
          date: new Date().toLocaleDateString("en-CA"),
          paid: 0,
          payment_method: "Cash",
          quantity,
          expiry_date: null,
          request_id: randomUUID(),
        },
      });
    first = receive("Whole chicken", 24998, 80000);
    const duplicate = receive("Legacy duplicate", 20000, 79986);
    s.run(
      "UPDATE products SET name='Whole chicken' WHERE id=?",
      duplicate.product_id,
    );
    s.db.exec(
      "DROP TABLE product_aliases; DELETE FROM schema_migrations WHERE version=17",
    );
  } finally {
    s.db.close();
  }
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: root,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  const app = await electron.launch({
    args: [resolve(process.env.SALEEM_TEST_ASAR || "dist-electron/main.cjs")],
    env,
  });
  try {
    const page = await app.firstWindow();
    await page.getByLabel("Username", { exact: true }).fill("owner");
    await page.getByLabel("Password", { exact: true }).fill("owner-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const call = (action: string, payload?: unknown): Promise<any> =>
      page.evaluate(
        ({ action, payload }) => window.store.call(action, payload),
        { action, payload },
      );
    await page
      .getByRole("button", { name: "POS / New Sale", exact: true })
      .click();
    let cards = page
      .locator(".pos-product")
      .filter({ hasText: "Whole chicken" });
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("44.998");
    await expect(cards).toContainText("800.00");
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    const modal = page.getByRole("dialog", {
      name: "Add product",
      exact: true,
    });
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Chicken" });
    await modal
      .getByRole("group", { name: "Suggested products", exact: true })
      .getByRole("button", { name: "Whole chicken", exact: true })
      .click();
    await expect(
      modal.getByRole("status", { name: "Existing product stock" }),
    ).toContainText("existing stock");
    await expect(
      modal.getByLabel("Selling price (PKR)", { exact: true }),
    ).toHaveValue("800");
    await expect(
      modal.getByLabel("Selling price (PKR)", { exact: true }),
    ).toHaveAttribute("readonly", "");
    await modal
      .getByLabel("Supplier", { exact: true })
      .selectOption({ label: "Daily supplier" });
    await modal.getByLabel("Chicken total purchase cost (PKR)").fill("6000");
    await modal.getByLabel("Quantity", { exact: true }).fill("10");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    const catalog = await call("catalog");
    expect(catalog.products).toHaveLength(1);
    expect(catalog.products[0]).toMatchObject({
      id: first.product_id,
      stock: 54998,
      selling_price: 80000,
      purchase_price: 60000,
    });
    expect((await call("purchases")).length).toBe(3);
    await page
      .getByRole("button", { name: "POS / New Sale", exact: true })
      .click();
    cards = page.locator(".pos-product").filter({ hasText: "Whole chicken" });
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("54.998");
    await expect(cards).toContainText("800.00");
    await page.screenshot({
      path: "test-results/one-whole-chicken-product.png",
    });
  } finally {
    await app.close();
  }
});
