import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

function environment() {
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-household-")),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  return env;
}

test("household selector saves Pakistani pantry subtypes, independent prices and stock", async () => {
  test.setTimeout(120000);
  const env = environment();
  let app = await electron.launch({
    args: [resolve("dist-electron/main.cjs")],
    env,
  });
  try {
    let page = await app.firstWindow();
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
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    const entries = [
      { product: "Rice", type: "Basmati", size: "5 kg" },
      { product: "Rice", type: "1121 Sella", size: "1 kg" },
      { product: "Dal mash", type: "Washed", size: "500 g" },
      { product: "Gur", type: "Desi", size: "1 kg" },
      { product: "Black tea", type: "Danedar", size: "190 g" },
      { product: "Cooking oil", type: "Canola", size: "1 L" },
      { product: "Ghee", type: "Banaspati", size: "1 kg" },
      { product: "Sugar", type: "White", size: "1 kg" },
    ];
    for (const [index, item] of entries.entries()) {
      await page
        .getByRole("button", { name: "Add product", exact: true })
        .click();
      const modal = page.getByRole("dialog", {
        name: "Add product",
        exact: true,
      });
      await modal
        .getByLabel("Category", { exact: true })
        .selectOption({ label: "Household Items" });
      const chooser = modal.getByLabel("Household product type", {
        exact: true,
      });
      await expect(chooser.locator("option")).toContainText([
        "Sugar / Cheeni",
        "Gur / Jaggery",
        "Dal mash / Urad",
        "Dal moong / Mung",
        "Dal masoor / Red lentils",
        "Dal chana / Split chickpeas",
        "Black tea / Chai patti",
      ]);
      await chooser.selectOption(item.product);
      await expect(
        modal.getByLabel("Product name", { exact: true }),
      ).toHaveValue(item.product);
      const types = modal.getByRole("group", {
        name: "Suggested household subtypes",
        exact: true,
      });
      const sizes = modal.getByRole("group", {
        name: "Suggested subtypes",
        exact: true,
      });
      if (index === 0) {
        await chooser.selectOption("Dal mash");
        await types
          .getByRole("button", { name: "Washed", exact: true })
          .click();
        await sizes.getByRole("button", { name: "500 g", exact: true }).click();
        await chooser.selectOption("Rice");
        await expect(
          modal.getByLabel("Subtype / size", { exact: true }),
        ).toHaveValue("");
        await expect(
          types.getByRole("button", { name: "Washed", exact: true }),
        ).toHaveCount(0);
      }
      await types.getByRole("button", { name: item.type, exact: true }).click();
      await sizes.getByRole("button", { name: item.size, exact: true }).click();
      const variant = modal.getByLabel("Subtype / size", { exact: true });
      await expect(variant).toHaveValue(`${item.type} · ${item.size}`);
      if (index === 0) {
        await sizes.getByRole("button", { name: "1 kg", exact: true }).click();
        await expect(variant).toHaveValue("Basmati · 1 kg");
        await types
          .getByRole("button", { name: "1121 Sella", exact: true })
          .click();
        await expect(variant).toHaveValue("1121 Sella · 1 kg");
        await types
          .getByRole("button", { name: "Basmati", exact: true })
          .click();
        await sizes
          .getByRole("button", { name: item.size, exact: true })
          .click();
        for (const viewport of [
          { width: 1366, height: 768 },
          { width: 1024, height: 700 },
        ]) {
          await page.setViewportSize(viewport);
          await modal
            .getByRole("navigation", { name: "Product form sections" })
            .getByRole("button", { name: /Product/ })
            .click();
          await expect(chooser).toBeInViewport();
          expect(
            await modal.evaluate(
              (element) => element.scrollWidth <= element.clientWidth + 1,
            ),
          ).toBe(true);
          await modal.screenshot({
            path: `test-results/household-selector-${viewport.width}.png`,
          });
          await modal
            .getByRole("navigation", { name: "Product form sections" })
            .getByRole("button", { name: /Size & unit/ })
            .click();
          await modal.screenshot({
            path: `test-results/household-types-${viewport.width}.png`,
          });
        }
        await page.setViewportSize({ width: 1366, height: 768 });
      }
      await expect(
        modal.getByLabel("Selling unit", { exact: true }),
      ).toHaveValue(
        String(
          (await call("catalog")).units.find((u: any) => u.name === "Piece").id,
        ),
      );
      await modal
        .getByLabel("Barcode / internal code")
        .fill(`HOUSEHOLD-${index}`);
      await modal
        .getByLabel("Stock source", { exact: true })
        .selectOption("opening");
      await modal
        .getByLabel("Reference purchase price (PKR)", { exact: true })
        .fill("100");
      await modal
        .getByLabel("Selling price (PKR)", { exact: true })
        .fill(String(200 + index));
      await modal
        .getByLabel("Quantity", { exact: true })
        .fill(String(index + 2));
      await modal
        .getByRole("button", { name: "Add product", exact: true })
        .click();
      await expect(modal).not.toBeVisible();
    }
    let catalog = await call("catalog");
    for (const [index, item] of entries.entries())
      expect(
        catalog.products.find((p: any) => p.barcode === `HOUSEHOLD-${index}`),
      ).toMatchObject({
        family_name: item.product,
        variant: `${item.type} · ${item.size}`,
        unit: "Piece",
        selling_price: (200 + index) * 100,
        stock: (index + 2) * 1000,
      });
    await page
      .getByRole("button", { name: "Edit Rice · Basmati · 5 kg", exact: true })
      .click();
    const edit = page.getByRole("dialog", {
      name: "Edit product",
      exact: true,
    });
    await expect(
      edit.getByLabel("Household product type", { exact: true }),
    ).toHaveValue("Rice");
    await expect(
      edit.getByLabel("Subtype / size", { exact: true }),
    ).toHaveValue("Basmati · 5 kg");
    await expect(
      edit
        .getByRole("group", {
          name: "Suggested household subtypes",
          exact: true,
        })
        .getByRole("button", { name: "Basmati", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await edit.getByRole("button", { name: "Cancel", exact: true }).click();

    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    const custom = page.getByRole("dialog", {
      name: "Add product",
      exact: true,
    });
    await custom
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Household Items" });
    await custom
      .getByLabel("Household product type", { exact: true })
      .selectOption("__other__");
    await custom
      .getByLabel("Custom product name", { exact: true })
      .fill("Village barley flour");
    await custom
      .getByLabel("Subtype / size", { exact: true })
      .fill("Hand ground");
    await custom
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(custom).not.toBeVisible();
    expect(
      (await call("catalog")).products.find(
        (p: any) => p.family_name === "Village barley flour",
      ),
    ).toMatchObject({ variant: "Hand ground", stock: 0 });

    await app.close();
    app = await electron.launch({
      args: [resolve("dist-electron/main.cjs")],
      env,
    });
    page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await call("login", { username: "owner", password: "owner-password" });
    catalog = await call("catalog");
    expect(catalog.products).toHaveLength(9);
    expect(
      catalog.products.find((p: any) => p.barcode === "HOUSEHOLD-2"),
    ).toMatchObject({ variant: "Washed · 500 g", stock: 4000 });
  } finally {
    await app.close();
  }
});

test("household types work in purchase drafts and loose rice can be sold fractionally", async () => {
  test.setTimeout(90000);
  const app = await electron.launch({
    args: [resolve("dist-electron/main.cjs")],
    env: environment(),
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
    const supplier = await call("supplier.save", { name: "Pantry supplier" });
    await page.reload();
    await page.getByRole("button", { name: "Purchases", exact: true }).click();
    await page
      .getByRole("button", { name: "New purchase", exact: true })
      .click();
    const purchase = page.getByRole("dialog", {
      name: "New purchase",
      exact: true,
    });
    await purchase
      .getByLabel("Supplier", { exact: true })
      .selectOption(String(supplier));
    await purchase
      .getByRole("button", { name: "Add new product", exact: true })
      .click();
    const draft = page.getByRole("dialog", {
      name: "Add product to receipt",
      exact: true,
    });
    await draft
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Household Items" });
    await draft
      .getByLabel("Household product type", { exact: true })
      .selectOption("Rice");
    await draft
      .getByRole("group", { name: "Suggested household subtypes", exact: true })
      .getByRole("button", { name: "Basmati", exact: true })
      .click();
    const kilogram = (await call("catalog")).units.find(
      (u: any) => u.name === "Kilogram",
    ).id;
    await expect(draft.getByLabel("Selling unit", { exact: true })).toHaveValue(
      String(kilogram),
    );
    await draft.getByLabel("Purchase price (PKR)", { exact: true }).fill("100");
    await draft.getByLabel("Selling price (PKR)", { exact: true }).fill("150");
    await draft.getByLabel("Quantity", { exact: true }).fill("2.5");
    await draft
      .getByRole("button", { name: "Add to receipt", exact: true })
      .click();
    await expect(draft).not.toBeVisible();
    expect((await call("catalog")).products).toEqual([]);
    await purchase
      .getByRole("button", { name: "Save purchase", exact: true })
      .click();
    await expect(purchase).not.toBeVisible();
    const bill = (await call("purchases"))[0];
    expect(bill).toMatchObject({ inventory_status: "pending", total: 25000 });
    expect((await call("catalog")).products).toEqual([]);
    await page.getByRole("button", { name: bill.invoice, exact: true }).click();
    const invoice = page.getByRole("dialog", {
      name: "Purchase invoice",
      exact: true,
    });
    await expect(invoice).toContainText("Rice · Basmati");
    await invoice
      .getByRole("button", { name: "Add to inventory", exact: true })
      .click();
    await expect(invoice).toContainText("Added to inventory");
    const rice = (await call("catalog")).products[0];
    expect(rice).toMatchObject({
      family_name: "Rice",
      variant: "Basmati",
      unit: "Kilogram",
      stock: 2500,
      purchase_price: 10000,
      selling_price: 15000,
    });
    await call("cash.open", { opening: 0 });
    const sale = await call("sale.complete", {
      items: [{ product_id: rice.id, quantity: 500, unit_price: 15000 }],
      received: 7500,
      payment_method: "Cash",
      request_id: crypto.randomUUID(),
    });
    expect(sale).toMatchObject({ total: 7500, cost: 5000 });
    expect((await call("catalog")).products[0].stock).toBe(2000);
    expect((await call("suppliers"))[0].balance).toBe(25000);
  } finally {
    await app.close();
  }
});
