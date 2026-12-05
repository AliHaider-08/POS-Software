import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("all categories suggest realistic selling units and carry their rates through stock and checkout", async () => {
  test.setTimeout(180000);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-selling-rules-")),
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
    await call("cash.open", { opening: 0 });
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    const items = [
      {
        category: "Bakery Products",
        name: "Bread",
        variant: "Loaf",
        unit: "Piece",
        quantity: "3",
        price: "100",
      },
      {
        category: "Chicken",
        name: "Boneless chicken",
        variant: "",
        unit: "Kilogram",
        quantity: "2.5",
        price: "1500",
      },
      {
        category: "Cleaning Products",
        name: "Laundry liquid",
        variant: "500 mL",
        unit: "Piece",
        quantity: "4",
        price: "200",
      },
      {
        category: "Dairy Products",
        name: "Milk",
        variant: "",
        unit: "Litre",
        quantity: "5.5",
        price: "200",
      },
      {
        category: "Drinks",
        name: "7UP",
        variant: "1.5 L",
        unit: "Piece",
        quantity: "4",
        price: "180",
      },
      {
        category: "Frozen Foods",
        name: "Ice cream",
        variant: "1 L",
        unit: "Piece",
        quantity: "2",
        price: "500",
      },
      {
        category: "Household Items",
        name: "Rice",
        variant: "5 kg",
        unit: "Piece",
        quantity: "3",
        price: "1500",
      },
      {
        category: "Other Products",
        name: "Pulses",
        variant: "",
        unit: "Kilogram",
        quantity: "2.5",
        price: "300",
      },
      {
        category: "Personal Care",
        name: "Soap",
        variant: "100 g",
        unit: "Piece",
        quantity: "5",
        price: "100",
      },
      {
        category: "Snacks",
        name: "Chips",
        variant: "50 g",
        unit: "Piece",
        quantity: "10",
        price: "50",
      },
      {
        category: "Stationery",
        name: "Ballpoint pen",
        variant: "Blue",
        unit: "Piece",
        quantity: "12",
        price: "30",
      },
      {
        category: "Sweets and Mithai",
        name: "Barfi",
        variant: "500 g",
        unit: "Kilogram",
        quantity: "3",
        price: "800",
      },
    ];
    for (const [index, item] of items.entries()) {
      await page
        .getByRole("button", { name: "Add product", exact: true })
        .click();
      const modal = page.getByRole("dialog", {
        name: "Add product",
        exact: true,
      });
      await modal
        .getByLabel("Category", { exact: true })
        .selectOption({ label: item.category });
      await modal.getByLabel("Product name", { exact: true }).fill(item.name);
      const unit = modal.getByLabel("Selling unit", { exact: true });
      const variant = modal.getByLabel("Subtype / size", { exact: true });
      if (item.name === "Milk") {
        await expect(unit.locator("option:checked")).toHaveText("Litre");
        await variant.fill("500 mL");
        await expect(unit.locator("option:checked")).toHaveText("Piece");
        await modal
          .getByRole("radio", { name: /Loose \/ by weight or volume/ })
          .click();
        await expect(unit.locator("option:checked")).toHaveText("Litre");
        await variant.fill("1 L");
        await expect(unit.locator("option:checked")).toHaveText("Litre");
        await unit.selectOption({ label: "Millilitre" });
        await modal.getByLabel("Product name", { exact: true }).fill("Lassi");
        await expect(unit.locator("option:checked")).toHaveText("Millilitre");
        await modal.getByLabel("Product name", { exact: true }).fill("Milk");
        await modal
          .getByRole("radio", { name: /Loose \/ by weight or volume/ })
          .click();
      }
      if (item.category === "Chicken") {
        await expect(variant).toHaveCount(0);
        await expect(
          modal.getByRole("group", { name: "Suggested subtypes", exact: true }),
        ).toHaveCount(0);
      } else {
        await variant.fill(item.variant);
      }
      await expect(unit.locator("option:checked")).toHaveText(item.unit);
      await expect(
        modal.getByLabel("Quantity", { exact: true }),
      ).toHaveAttribute(
        "step",
        ["Kilogram", "Litre"].includes(item.unit) ? "0.001" : "1",
      );
      if (item.name === "Ice cream") {
        await expect(
          modal
            .getByRole("group", { name: "Suggested subtypes" })
            .getByRole("button", { name: "1 kg", exact: true }),
        ).toHaveCount(0);
      }
      if (item.category === "Chicken")
        await expect(modal.getByLabel("Barcode / internal code")).toHaveCount(
          0,
        );
      else
        await modal.getByLabel("Barcode / internal code").fill(`UNIT-${index}`);
      await modal
        .getByLabel("Stock source", { exact: true })
        .selectOption("opening");
      if (item.category === "Chicken")
        await modal
          .getByLabel("Chicken total purchase cost (PKR)", { exact: true })
          .fill(String(10 * Number(item.quantity)));
      else
        await modal
          .getByLabel("Reference purchase price (PKR)", { exact: true })
          .fill("10");
      await modal
        .getByLabel("Selling price (PKR)", { exact: true })
        .fill(item.price);
      await modal.getByLabel("Quantity", { exact: true }).fill(item.quantity);
      if (item.category === "Chicken") {
        const calculated = modal.getByLabel(
          "Calculated purchase cost per kg (PKR)",
          { exact: true },
        );
        await expect(calculated).toContainText("10.00");
        await expect(
          modal.locator('input[name="purchase_price"]'),
        ).toHaveAttribute("type", "hidden");
      }
      if (item.name === "Milk") {
        await modal
          .getByRole("navigation", { name: "Product form sections" })
          .getByRole("button", { name: /Size & unit/ })
          .click();
        await expect(unit).toBeInViewport();
        await page.screenshot({
          path: "test-results/selling-unit-recommendation.png",
        });
      }
      await modal
        .getByRole("button", { name: "Add product", exact: true })
        .click();
      await expect(modal).not.toBeVisible();
    }
    let products = (await call("catalog")).products;
    for (const [index, item] of items.entries())
      expect(
        products.find((p: any) =>
          item.category === "Chicken"
            ? p.name === item.name
            : p.barcode === `UNIT-${index}`,
        ),
      ).toMatchObject({
        unit: item.unit,
        selling_price: Number(item.price) * 100,
        stock: Number(item.quantity) * 1000,
      });
    await page
      .getByRole("button", { name: "Edit Rice · 5 kg", exact: true })
      .click();
    const edit = page.getByRole("dialog", {
      name: "Edit product",
      exact: true,
    });
    await edit.getByLabel("Subtype / size", { exact: true }).fill("");
    await expect(
      edit
        .getByLabel("Selling unit", { exact: true })
        .locator("option:checked"),
    ).toHaveText("Piece");
    await edit.getByRole("button", { name: "Cancel", exact: true }).click();
    await page
      .getByRole("button", { name: "POS / New Sale", exact: true })
      .click();
    const scan = page.getByLabel("Scan barcode or search products");
    for (const code of ["UNIT-3", "UNIT-8"]) {
      await scan.fill(code);
      await scan.press("Enter");
    }
    await expect(page.getByLabel("Quantity for Milk")).toHaveAttribute(
      "step",
      "0.001",
    );
    await expect(page.getByLabel("Quantity for Soap · 100 g")).toHaveAttribute(
      "step",
      "1",
    );
    await page.getByLabel("Quantity for Milk").fill("0.75");
    await page.getByLabel("Quantity for Soap · 100 g").fill("2");
    await page
      .getByRole("button", { name: "Exact amount", exact: true })
      .click();
    await page.getByRole("button", { name: /Complete sale/ }).click();
    const completed = page.getByRole("dialog", { name: "Sale completed" });
    await expect(completed).toContainText("350.00");
    const sale = await call("sale.detail", (await call("sales"))[0].id);
    expect(sale.total).toBe(35000);
    expect(sale.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          quantity: 750,
          unit_price: 20000,
          unit: "Litre",
        }),
        expect.objectContaining({
          quantity: 2000,
          unit_price: 10000,
          unit: "Piece",
        }),
      ]),
    );
    products = (await call("catalog")).products;
    expect(products.find((p: any) => p.barcode === "UNIT-3").stock).toBe(4750);
    expect(products.find((p: any) => p.barcode === "UNIT-8").stock).toBe(3000);
  } finally {
    await app.close();
  }
});
