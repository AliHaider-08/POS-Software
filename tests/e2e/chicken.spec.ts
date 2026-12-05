import { test, expect, _electron as electron } from "@playwright/test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("receive daily chicken by weight and total cost, then sell by kg or customer budget", async () => {
  test.setTimeout(120000);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-chicken-workflow-")),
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
    await call("supplier.save", { name: "Chicken supplier" });
    await call("cash.open", { opening: 3000000 });
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    let modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Chicken" });
    await expect(
      modal.getByLabel("Company / brand name", { exact: true }),
    ).toHaveCount(0);
    await expect(
      modal
        .getByLabel("Selling unit", { exact: true })
        .locator("option:checked"),
    ).toHaveText("Kilogram");
    await expect(
      modal.getByLabel("Selling unit", { exact: true }).locator("option"),
    ).toHaveText(["Kilogram"]);
    await expect(
      modal.getByRole("radio", { name: /Pack \/ bottle \/ piece/ }),
    ).toHaveCount(0);
    await expect(modal.getByLabel("Expiry date", { exact: true })).toHaveCount(
      0,
    );
    await expect(
      modal.getByLabel("Track expiry dates", { exact: true }),
    ).toHaveCount(0);
    await expect(
      modal.getByLabel("Subtype / size", { exact: true }),
    ).toHaveCount(0);
    await expect(
      modal.getByRole("group", { name: "Suggested subtypes", exact: true }),
    ).toHaveCount(0);
    await modal
      .getByLabel("Product name", { exact: true })
      .fill("Opening chicken");
    await expect(modal.getByLabel("Barcode / internal code")).toHaveCount(0);
    await expect(
      modal.getByRole("region", { name: "Product barcode", exact: true }),
    ).toHaveCount(0);
    await expect(
      modal
        .getByRole("navigation", { name: "Product form sections" })
        .getByRole("button", { name: /Barcode/ }),
    ).toHaveCount(0);
    await expect(
      modal.getByRole("complementary", { name: "Product summary" }),
    ).not.toContainText("Barcode");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("1500");
    const openingCost = modal.getByLabel("Chicken total purchase cost (PKR)", {
      exact: true,
    });
    const openingWeight = modal.getByLabel("Quantity", { exact: true });
    await modal
      .getByLabel("Stock source", { exact: true })
      .selectOption("opening");
    const calculatedRate = modal.getByLabel(
      "Calculated purchase cost per kg (PKR)",
      { exact: true },
    );
    await expect(modal.locator('input[name="purchase_price"]')).toHaveAttribute(
      "type",
      "hidden",
    );
    await openingCost.fill("15000");
    await openingWeight.fill("-1");
    expect(
      await openingWeight.evaluate(
        (input: HTMLInputElement) => input.validity.rangeUnderflow,
      ),
    ).toBe(true);
    await openingWeight.fill("0");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).toBeVisible();
    await expect(
      page.getByText(
        "Enter a chicken weight greater than zero for the total purchase cost.",
        { exact: true },
      ),
    ).toBeVisible();
    expect((await call("catalog")).products).toEqual([]);
    await openingWeight.fill("20");
    await expect(calculatedRate).toContainText("750.00");
    await openingWeight.fill("10");
    await expect(calculatedRate).toContainText("1,500.00");
    await openingCost.fill("7500");
    await expect(calculatedRate).toContainText("750.00");
    await openingCost.fill("15000");
    await openingWeight.fill("20");
    await expect(calculatedRate).toContainText("750.00");
    await expect(
      modal.getByRole("complementary", { name: "Product summary" }),
    ).toContainText("15,000.00");
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setBounds({ width: 1366, height: 768 }),
    );
    mkdirSync("output", { recursive: true });
    await calculatedRate.scrollIntoViewIfNeeded();
    await page.screenshot({ path: "output/chicken-kg-pricing-1366.png" });
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    const opening = (await call("catalog")).products.find(
      (p: any) => p.name === "Opening chicken",
    );
    expect(opening).toMatchObject({
      stock: 20000,
      purchase_price: 75000,
      selling_price: 150000,
      unit: "Kilogram",
      barcode: "",
      expiry_tracking: 0,
      variant: "",
      family_id: null,
    });
    const openingBatch = (await call("inventory")).batches.find(
      (b: any) => b.product_id === opening.id,
    );
    expect(openingBatch).toMatchObject({
      received: 20000,
      remaining: 20000,
      unit_cost: 75000,
      cost_remaining: 1500000,
      expiry_date: null,
    });
    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Chicken" });
    await modal
      .getByLabel("Product name", { exact: true })
      .fill("Fresh chicken");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("1500");
    await expect(modal.getByLabel("Barcode / internal code")).toHaveCount(0);
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    await page
      .getByLabel("Filter category", { exact: true })
      .selectOption({ label: "Chicken" });
    await expect(
      page.getByRole("row").filter({ hasText: "Fresh chicken" }),
    ).toBeVisible();
    await expect(
      page.getByRole("columnheader", { name: "Company / brand", exact: true }),
    ).toHaveCount(0);
    await page.getByLabel("Filter category", { exact: true }).selectOption("");
    const chicken = (await call("catalog")).products.find(
      (p: any) => p.name === "Fresh chicken",
    );
    await page
      .getByRole("button", { name: "Inventory & Expiry", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Receive stock", exact: true });
    await modal
      .getByLabel("Supplier", { exact: true })
      .selectOption({ label: "Chicken supplier" });
    await modal
      .getByLabel("Add product to purchase")
      .selectOption(String(chicken.id));
    await modal.getByLabel("Purchase quantity 1").fill("20");
    await modal
      .getByLabel("Chicken purchase cost 1", { exact: true })
      .fill("15000");
    await expect(
      modal.getByLabel("Chicken purchase pricing 1", { exact: true }),
    ).toHaveCount(0);
    await expect(modal).toContainText("750.00 per kg");
    await modal.getByLabel("Purchase quantity 1").fill("10");
    await expect(modal).toContainText("1,500.00 per kg");
    await modal.getByLabel("Purchase quantity 1").fill("20");
    await expect(modal).toContainText("750.00 per kg");
    await modal.getByLabel("Purchase payment terms").selectOption("cash");
    await expect(modal.getByLabel("Amount paid (PKR)")).toHaveValue("15000.00");
    await page.screenshot({ path: "test-results/chicken-purchase.png" });
    await modal
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    expect(
      (await call("catalog")).products.find((p: any) => p.id === chicken.id),
    ).toMatchObject({
      stock: 20000,
      purchase_price: 75000,
      selling_price: 150000,
      brand: "",
      barcode: "",
    });
    const savedPurchase = (await call("purchases"))[0];
    expect(savedPurchase).toMatchObject({ total: 1500000, paid: 1500000 });
    expect(
      (await call("purchase.detail", savedPurchase.id)).items[0],
    ).toMatchObject({ quantity: 20000, unit_cost: 75000, total: 1500000 });
    const openingRow = page
      .getByRole("row")
      .filter({ hasText: "Opening chicken" });
    await expect(openingRow.locator(".inventory-profit b")).toHaveText(
      /15,000\.00/,
    );
    await expect(openingRow.locator(".inventory-profit small")).toHaveText(
      /750\.00.*kg/,
    );
    await page
      .getByRole("button", { name: "POS / New Sale", exact: true })
      .click();
    const chooseChicken = () =>
      page
        .locator("button.pos-product")
        .filter({ has: page.getByText("Fresh chicken", { exact: true }) })
        .click();
    await chooseChicken();
    modal = page.getByRole("dialog", {
      name: "Chicken weight / amount",
      exact: true,
    });
    await modal.getByLabel("Chicken weight (kg)").fill("0.75");
    await expect(modal.getByLabel("Chicken sale calculation")).toContainText(
      "1,125.00",
    );
    await modal.getByRole("button", { name: "Add chicken to bill" }).click();
    await expect(page.getByLabel("Quantity for Fresh chicken")).toHaveValue(
      "0.75",
    );
    await page
      .getByRole("button", { name: "Exact amount", exact: true })
      .click();
    await page.getByRole("button", { name: /Complete sale/ }).click();
    await page
      .getByRole("dialog", { name: "Sale completed" })
      .getByRole("button", { name: "Done", exact: true })
      .click();
    expect(
      (await call("catalog")).products.find((p: any) => p.id === chicken.id)
        .stock,
    ).toBe(19250);

    // Cashiers can sell by amount without permission to change the selling rate.
    await call("user.save", {
      username: "counter",
      name: "Counter",
      role: "cashier",
      password: "counter-password",
    });
    await call("logout");
    await call("login", { username: "counter", password: "counter-password" });
    await page.reload();
    await chooseChicken();
    modal = page.getByRole("dialog", {
      name: "Chicken weight / amount",
      exact: true,
    });
    await expect(
      modal.getByLabel("Selling price per kg (PKR)"),
    ).toHaveAttribute("readonly", "");
    await modal.getByLabel("Sell chicken by").selectOption("amount");
    await modal.getByLabel("Customer chicken amount (PKR)").fill("999999");
    await expect(
      modal.getByRole("button", { name: "Add chicken to bill" }),
    ).toBeDisabled();
    await modal.getByLabel("Customer chicken amount (PKR)").fill("1000");
    await expect(modal.getByLabel("Chicken sale calculation")).toContainText(
      "0.666 kg",
    );
    await expect(modal.getByLabel("Chicken sale calculation")).toContainText(
      "999.00",
    );
    await page.screenshot({ path: "test-results/chicken-sale-by-amount.png" });
    await modal.getByRole("button", { name: "Add chicken to bill" }).click();
    await page.getByLabel("Weight / amount for Fresh chicken").click();
    await modal.getByLabel("Chicken weight (kg)").fill("0.5");
    await modal.getByRole("button", { name: "Update chicken" }).click();
    await expect(page.getByLabel("Quantity for Fresh chicken")).toHaveValue(
      "0.5",
    );
    await page.getByLabel("Weight / amount for Fresh chicken").click();
    await modal.getByLabel("Sell chicken by").selectOption("amount");
    await modal.getByLabel("Customer chicken amount (PKR)").fill("1000");
    await modal.getByRole("button", { name: "Update chicken" }).click();
    await page
      .getByRole("button", { name: "Exact amount", exact: true })
      .click();
    await page.getByRole("button", { name: /Complete sale/ }).click();
    await expect(
      page.getByRole("dialog", { name: "Sale completed" }),
    ).toBeVisible();
    expect(
      (await call("catalog")).products.find((p: any) => p.id === chicken.id)
        .stock,
    ).toBe(18584);
    await call("logout");
    await call("login", { username: "owner", password: "owner-password" });
    const sales = await call("sales");
    expect((await call("sale.detail", sales[0].id)).items[0]).toMatchObject({
      quantity: 666,
      unit_price: 150000,
      total: 99900,
    });
  } finally {
    await app.close();
  }
});

test("legacy chicken stock keeps its original unit while new products use kilograms", async () => {
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(
      join(tmpdir(), "saleem-chicken-legacy-unit-"),
    ),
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
    await call("category.save", { name: "Legacy birds" });
    const catalog = await call("catalog");
    const category = catalog.categories.find(
      (c: any) => c.name === "Legacy birds",
    );
    const piece = catalog.units.find((u: any) => u.name === "Piece");
    const productId = await call("product.save", {
      name: "Legacy birds item",
      barcode: "LEGACY-BIRDS",
      category_id: category.id,
      unit_id: piece.id,
      purchase_price: 10000,
      selling_price: 15000,
      min_stock: 0,
      expiry_tracking: false,
      opening_stock: {
        quantity: 2000,
        expiry_date: null,
        request_id: crypto.randomUUID(),
      },
    });
    // Renaming reproduces old piece-based stock without changing its quantities.
    await call("category.save", { id: category.id, name: "Poultry legacy" });
    const before = (await call("inventory")).batches.find(
      (b: any) => b.product_id === productId,
    );
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await page
      .getByRole("button", { name: "Edit Legacy birds item", exact: true })
      .click();
    let modal = page.getByRole("dialog", { name: "Edit product", exact: true });
    const unit = modal.getByLabel("Selling unit", { exact: true });
    await expect(unit).toBeDisabled();
    await expect(unit.locator("option:checked")).toHaveText("Piece");
    await expect(
      modal.getByRole("button", { name: "Save product", exact: true }),
    ).toBeDisabled();
    await expect(modal).toContainText(
      "Historical stock retains its original unit.",
    );
    await modal.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(
      (await call("catalog")).products.find((p: any) => p.id === productId),
    ).toMatchObject({ unit: "Piece", stock: 2000 });
    expect(
      (await call("inventory")).batches.find(
        (b: any) => b.product_id === productId,
      ),
    ).toEqual(before);
    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption(String(category.id));
    await expect(
      modal.getByLabel("Selling unit", { exact: true }).locator("option"),
    ).toHaveText(["Kilogram"]);
    await modal.getByRole("button", { name: "Cancel", exact: true }).click();
  } finally {
    await app.close();
  }
});

test("Chicken hides barcode entry, ignores a stale duplicate, and preserves existing scan codes", async () => {
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-chicken-no-barcode-")),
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
    const catalog = await call("catalog");
    const chickenCategory = catalog.categories.find(
      (c: any) => c.name === "Chicken",
    );
    const kilogram = catalog.units.find((u: any) => u.name === "Kilogram");
    const existing = await call("product.save", {
      name: "Existing scanned chicken",
      variant: "Boneless",
      barcode: "EXISTING-CHICKEN-CODE",
      category_id: chickenCategory.id,
      unit_id: kilogram.id,
      purchase_price: 75000,
      selling_price: 150000,
      min_stock: 0,
      expiry_tracking: true,
      opening_stock: {
        quantity: 1000,
        expiry_date: "2099-06-30",
        request_id: crypto.randomUUID(),
      },
    });
    const existingRecord = (await call("catalog")).products.find(
      (p: any) => p.id === existing,
    );
    expect(existingRecord.variant).toBe("Boneless");
    expect(existingRecord.family_id).toBeTruthy();
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await expect(
      page.getByRole("button", { name: /^Add subtype to / }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    let modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Drinks" });
    await modal
      .getByLabel("Product name", { exact: true })
      .fill("New unbarcoded chicken");
    await modal
      .getByLabel("Barcode / internal code")
      .fill("EXISTING-CHICKEN-CODE");
    await modal.getByLabel("Track expiry dates", { exact: true }).check();
    await modal.getByLabel("Expiry date", { exact: true }).fill("2099-07-31");
    await modal.getByLabel("Subtype / size", { exact: true }).fill("1.5 L");
    await expect(
      modal.getByRole("button", { name: "Add product", exact: true }),
    ).toBeDisabled();
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption(String(chickenCategory.id));
    await expect(modal.getByLabel("Barcode / internal code")).toHaveCount(0);
    await expect(
      modal.getByLabel("Subtype / size", { exact: true }),
    ).toHaveCount(0);
    await expect(
      modal.getByRole("group", { name: "Suggested subtypes", exact: true }),
    ).toHaveCount(0);
    await expect(modal.getByLabel("Expiry date", { exact: true })).toHaveCount(
      0,
    );
    await expect(
      modal.getByLabel("Track expiry dates", { exact: true }),
    ).toHaveCount(0);
    await expect(
      modal
        .getByRole("navigation", { name: "Product form sections" })
        .getByRole("button", { name: /Barcode/ }),
    ).toHaveCount(0);
    await expect(
      modal.getByRole("complementary", { name: "Product summary" }),
    ).not.toContainText("Barcode");
    await expect(
      modal.getByRole("complementary", { name: "Product summary" }),
    ).not.toContainText("1.5 L");
    await expect(
      modal.getByRole("button", { name: "Add product", exact: true }),
    ).toBeEnabled();
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Drinks" });
    await expect(modal.getByLabel("Barcode / internal code")).toHaveValue(
      "EXISTING-CHICKEN-CODE",
    );
    await expect(
      modal.getByLabel("Track expiry dates", { exact: true }),
    ).toBeChecked();
    await expect(modal.getByLabel("Expiry date", { exact: true })).toHaveValue(
      "2099-07-31",
    );
    await expect(
      modal.getByLabel("Subtype / size", { exact: true }),
    ).toBeVisible();
    await expect(
      modal.getByRole("group", { name: "Suggested subtypes", exact: true }),
    ).toBeVisible();
    await expect(
      modal
        .getByRole("navigation", { name: "Product form sections" })
        .getByRole("button", { name: /Barcode/ }),
    ).toBeVisible();
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption(String(chickenCategory.id));
    await modal
      .getByLabel("Chicken total purchase cost (PKR)", { exact: true })
      .fill("750");
    await modal
      .getByLabel("Stock source", { exact: true })
      .selectOption("opening");
    await modal.getByLabel("Quantity", { exact: true }).fill("1");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    expect(
      (await call("catalog")).products.find(
        (p: any) => p.name === "New unbarcoded chicken",
      ),
    ).toMatchObject({
      barcode: "",
      unit: "Kilogram",
      stock: 1000,
      expiry_tracking: 0,
      variant: "",
      family_id: null,
    });
    const addedChicken = (await call("catalog")).products.find(
      (p: any) => p.name === "New unbarcoded chicken",
    );
    expect(
      (await call("inventory")).batches.find(
        (b: any) => b.product_id === addedChicken.id,
      ),
    ).toMatchObject({ remaining: 1000, expiry_date: null });
    await page
      .getByRole("button", {
        name: "Edit Existing scanned chicken · Boneless",
        exact: true,
      })
      .click();
    modal = page.getByRole("dialog", { name: "Edit product", exact: true });
    await expect(modal.getByLabel("Barcode / internal code")).toHaveCount(0);
    await expect(
      modal.getByLabel("Subtype / size", { exact: true }),
    ).toHaveCount(0);
    await expect(
      modal.getByRole("group", { name: "Suggested subtypes", exact: true }),
    ).toHaveCount(0);
    await expect(modal.getByLabel("Expiry date", { exact: true })).toHaveCount(
      0,
    );
    await expect(
      modal.getByLabel("Track expiry dates", { exact: true }),
    ).toHaveCount(0);
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("1600");
    await modal
      .getByRole("button", { name: "Save product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    expect(
      (await call("catalog")).products.find((p: any) => p.id === existing),
    ).toMatchObject({
      barcode: "EXISTING-CHICKEN-CODE",
      stock: 1000,
      selling_price: 160000,
      expiry_tracking: 1,
      name: existingRecord.name,
      variant: existingRecord.variant,
      family_id: existingRecord.family_id,
      family_name: existingRecord.family_name,
    });
    expect(
      (await call("inventory")).batches.find(
        (b: any) => b.product_id === existing,
      ),
    ).toMatchObject({
      expiry_date: "2099-06-30",
      received: 1000,
      remaining: 1000,
      unit_cost: 75000,
      cost_remaining: 75000,
    });
    await page
      .getByRole("button", { name: "POS / New Sale", exact: true })
      .click();
    const scan = page.getByLabel("Scan barcode or search products");
    await scan.fill("EXISTING-CHICKEN-CODE");
    await scan.press("Enter");
    modal = page.getByRole("dialog", {
      name: "Chicken weight / amount",
      exact: true,
    });
    await expect(modal).toBeVisible();
    await expect(modal.getByLabel("Selling price per kg (PKR)")).toHaveValue(
      "1600",
    );
  } finally {
    await app.close();
  }
});
