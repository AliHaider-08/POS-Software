import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("cleaning types and sizes save separate variants with their own stock and price", async () => {
  test.setTimeout(120000);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-cleaning-")),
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
    const category = (await call("catalog")).categories.find(
      (c: any) => c.name === "Cleaning Products",
    );
    const customSuggestions = [
      ...category.subtype_suggestions,
      "Shop refill 750 mL",
    ];
    await call("category.save", {
      id: category.id,
      name: category.name,
      subtype_suggestions: customSuggestions,
    });
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    const entries = [
      {
        name: "Washing powder",
        type: "Front load",
        size: "1 kg",
        price: "500",
        quantity: "4",
      },
      {
        name: "Washing powder",
        type: "Front load",
        size: "3 kg",
        price: "1400",
        quantity: "2",
      },
      {
        name: "Dishwashing liquid",
        type: "Lemon",
        size: "500 mL",
        price: "250",
        quantity: "5",
      },
      {
        name: "Mop",
        type: "Microfibre",
        size: "Single",
        price: "900",
        quantity: "3",
      },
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
        .selectOption({ label: "Cleaning Products" });
      const products = modal.getByRole("group", { name: "Suggested products" });
      await products.getByRole("button", { name: /Show all/ }).click();
      await expect(
        products.getByRole("button", {
          name: "Dishwasher tablets",
          exact: true,
        }),
      ).toBeVisible();
      await products
        .getByRole("button", { name: item.name, exact: true })
        .click();
      const types = modal.getByRole("group", {
        name: "Suggested cleaning types",
      });
      const sizes = modal.getByRole("group", { name: "Suggested subtypes" });
      if (item.name === "Mop") {
        await expect(
          sizes.getByRole("button", { name: "500 mL", exact: true }),
        ).toHaveCount(0);
        await expect(
          sizes.getByRole("button", { name: "1 kg", exact: true }),
        ).toHaveCount(0);
      }
      if (item.name === "Dishwashing liquid")
        await expect(
          sizes.getByRole("button", {
            name: "Shop refill 750 mL",
            exact: true,
          }),
        ).toBeVisible();
      await types.getByRole("button", { name: item.type, exact: true }).click();
      await sizes.getByRole("button", { name: item.size, exact: true }).click();
      const variant = modal.getByLabel("Subtype / size", { exact: true });
      await expect(variant).toHaveValue(`${item.type} · ${item.size}`);
      if (item.name === "Dishwashing liquid") {
        await sizes
          .getByRole("button", { name: "Shop refill 750 mL", exact: true })
          .click();
        await expect(variant).toHaveValue("Lemon · Shop refill 750 mL");
        await sizes
          .getByRole("button", { name: item.size, exact: true })
          .click();
      }
      await expect(
        sizes.getByRole("button", { name: item.size, exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      if (index === 0) {
        await types
          .getByRole("button", { name: "Top load", exact: true })
          .click();
        await expect(variant).toHaveValue("Top load · 1 kg");
        await types
          .getByRole("button", { name: "Size only", exact: true })
          .click();
        await expect(variant).toHaveValue("1 kg");
        await types
          .getByRole("button", { name: "Front load", exact: true })
          .click();
        await expect(variant).toHaveValue("Front load · 1 kg");
        await page.screenshot({
          path: "test-results/cleaning-types-and-sizes.png",
        });
      }
      await expect(
        modal
          .getByLabel("Selling unit", { exact: true })
          .locator("option:checked"),
      ).toHaveText("Piece");
      await modal
        .getByLabel("Barcode / internal code")
        .fill(`CLEANING-${index}`);
      await modal
        .getByLabel("Selling price (PKR)", { exact: true })
        .fill(item.price);
      await modal
        .getByLabel("Stock source", { exact: true })
        .selectOption("opening");
      await modal.getByLabel("Quantity", { exact: true }).fill(item.quantity);
      await modal
        .getByRole("button", { name: "Add product", exact: true })
        .click();
      await expect(modal).not.toBeVisible();
    }
    let catalog = await call("catalog");
    for (const [index, item] of entries.entries())
      expect(
        catalog.products.find((p: any) => p.barcode === `CLEANING-${index}`),
      ).toMatchObject({
        category: "Cleaning Products",
        family_name: item.name,
        variant: `${item.type} · ${item.size}`,
        unit: "Piece",
        selling_price: Number(item.price) * 100,
        stock: Number(item.quantity) * 1000,
      });
    await app.close();
    app = await electron.launch({
      args: [resolve("dist-electron/main.cjs")],
      env,
    });
    page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await call("login", { username: "owner", password: "owner-password" });
    catalog = await call("catalog");
    expect(
      catalog.categories.find((c: any) => c.id === category.id)
        .subtype_suggestions,
    ).toEqual(customSuggestions);
    expect(
      catalog.products.filter((p: any) => p.category_id === category.id),
    ).toHaveLength(4);
    expect(
      catalog.products.find((p: any) => p.barcode === "CLEANING-1"),
    ).toMatchObject({ variant: "Front load · 3 kg", stock: 2000 });
  } finally {
    await app.close();
  }
});
