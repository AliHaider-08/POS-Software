import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

for (const suffix of ["enter", "tab"] as const) {
  test(`inventory barcode persists and ${suffix} scans add the correct bill item`, async () => {
    test.setTimeout(120000);
    const root = mkdtempSync(join(tmpdir(), `saleem-barcodes-${suffix}-`));
    const env: Record<string, string> = Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    );
    env.SALEEM_TEST_DATA = root;
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.VITE_DEV_SERVER_URL;
    const launch = () =>
      electron.launch({ args: [resolve("dist-electron/main.cjs")], env });
    let app = await launch();
    try {
      let page = await app.firstWindow();
      await page.waitForLoadState("domcontentloaded");
      const call = (action: string, payload?: unknown): Promise<any> =>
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
      const devices = await call("devices.status");
      await call("devices.save", {
        ...devices.settings,
        scanner_suffix: suffix,
      });
      await page.reload();
      await page.getByRole("button", { name: "Products", exact: true }).click();
      await page
        .getByRole("button", { name: "Add product", exact: true })
        .click();
      let modal = page.getByRole("dialog", {
        name: "Add product",
        exact: true,
      });
      await modal
        .getByLabel("Product name", { exact: true })
        .fill("Barcode Soap");
      await modal
        .getByLabel("Category", { exact: true })
        .selectOption(String(catalog.categories[0].id));
      await modal
        .getByLabel("Selling unit", { exact: true })
        .selectOption({ label: "Piece" });
      await modal
        .getByLabel("Stock source", { exact: true })
        .selectOption("opening");
      await modal.getByLabel("Quantity", { exact: true }).fill("3");
      await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("50");
      const code = "0012345678905";
      const ending = suffix === "tab" ? "Tab" : "Enter";
      const barcode = modal.getByLabel("Barcode / internal code");
      await barcode.focus();
      await page.keyboard.type(code, { delay: 1 });
      await page.keyboard.press(ending);
      // With all required fields complete, a scanner still must not save the form.
      await expect(modal).toBeVisible();
      expect((await call("catalog")).products).toHaveLength(0);
      await expect(barcode).toHaveValue(code);
      // A second scan replaces the selected code instead of concatenating it.
      await page.keyboard.type(code, { delay: 1 });
      await page.keyboard.press(ending);
      await expect(barcode).toHaveValue(code);
      await modal
        .getByRole("button", { name: "Add product", exact: true })
        .click();
      await expect(modal).not.toBeVisible();
      const product = (await call("catalog")).products[0];
      expect(product).toMatchObject({
        barcode: code,
        stock: 3000,
        selling_price: 5000,
      });

      // Reject a duplicate in the form before saving stock or product details.
      await page
        .getByRole("button", { name: "Add product", exact: true })
        .click();
      modal = page.getByRole("dialog", { name: "Add product", exact: true });
      await modal.getByLabel("Barcode / internal code").fill(code);
      await expect(modal.getByRole("alert")).toContainText(
        "already assigned to Barcode Soap",
      );
      await expect(
        modal.getByRole("button", { name: "Add product", exact: true }),
      ).toBeDisabled();
      await modal
        .getByRole("button", { name: "Generate internal barcode" })
        .click();
      await expect(modal.getByLabel("Barcode / internal code")).toHaveValue(
        /^SSS-/,
      );
      await expect(modal.getByRole("alert")).toHaveCount(0);
      await modal.getByLabel("Barcode / internal code").fill("");
      await modal.getByLabel("Barcode / internal code").press("Tab");
      await expect(
        modal.getByLabel("Barcode / internal code"),
      ).not.toBeFocused();
      await modal.getByRole("button", { name: "Cancel", exact: true }).click();

      // Scanning into an existing product replaces its code without submitting.
      await page
        .getByRole("button", { name: "Edit Barcode Soap", exact: true })
        .click();
      modal = page.getByRole("dialog", { name: "Edit product", exact: true });
      const editBarcode = modal.getByLabel("Barcode / internal code");
      await editBarcode.focus();
      await page.keyboard.type("REPLACEMENT-CODE", { delay: 1 });
      await page.keyboard.press(ending);
      await expect(editBarcode).toHaveValue("REPLACEMENT-CODE");
      await expect(modal).toBeVisible();
      expect((await call("catalog")).products[0].barcode).toBe(code);
      await page.keyboard.type(code, { delay: 1 });
      await page.keyboard.press(ending);
      await modal
        .getByRole("button", { name: "Save product", exact: true })
        .click();
      await expect(modal).not.toBeVisible();
      expect((await call("catalog")).products[0].stock).toBe(3000);

      // Another category and size must keep its own barcode and selling price.
      await page
        .getByRole("button", { name: "Add product", exact: true })
        .click();
      modal = page.getByRole("dialog", { name: "Add product", exact: true });
      await modal
        .getByLabel("Product name", { exact: true })
        .fill("Barcode Juice");
      await modal.getByLabel("Subtype / size", { exact: true }).fill("500 mL");
      await modal
        .getByLabel("Category", { exact: true })
        .selectOption({ label: "Drinks" });
      await modal
        .getByLabel("Selling unit", { exact: true })
        .selectOption({ label: "Piece" });
      await modal
        .getByLabel("Stock source", { exact: true })
        .selectOption("opening");
      await modal.getByLabel("Quantity", { exact: true }).fill("4");
      await modal
        .getByLabel("Selling price (PKR)", { exact: true })
        .fill("125.50");
      const juiceCode = "0098765432105";
      await modal.getByLabel("Barcode / internal code").fill(juiceCode);
      await modal
        .getByRole("button", { name: "Add product", exact: true })
        .click();
      await expect(modal).not.toBeVisible();
      const juice = (await call("catalog")).products.find(
        (p: any) => p.barcode === juiceCode,
      );
      expect(juice).toMatchObject({ selling_price: 12550, stock: 4000 });
      const unavailable = {
        category_id: catalog.categories[0].id,
        unit_id: product.unit_id,
        purchase_price: 0,
        selling_price: 5000,
        min_stock: 0,
        expiry_tracking: false,
      };
      await call("product.save", {
        ...unavailable,
        name: "Barcode out of stock",
        barcode: "NO-STOCK",
      });
      await call("product.save", {
        ...unavailable,
        name: "Barcode archived",
        barcode: "ARCHIVED",
        active: false,
        opening_stock: {
          quantity: 1000,
          expiry_date: null,
          request_id: crypto.randomUUID(),
        },
      });
      await call("user.save", {
        username: "counter",
        name: "Cashier",
        role: "cashier",
        password: "counter-password",
      });

      // Confirm the code survives closing the desktop app, including leading zeros.
      await app.close();
      app = await launch();
      page = await app.firstWindow();
      await page.waitForLoadState("domcontentloaded");
      await call("login", { username: "owner", password: "owner-password" });
      await page.reload();
      expect(
        (await call("catalog")).products.find((p: any) => p.id === product.id)
          .barcode,
      ).toBe(code);
      expect(
        (await call("catalog")).products.find((p: any) => p.id === juice.id)
          .barcode,
      ).toBe(juiceCode);
      await page
        .getByRole("button", { name: "Inventory & Expiry", exact: true })
        .click();
      const search = page.getByPlaceholder("Search product, barcode or batch…");
      await search.fill(code);
      const row = page.getByRole("row").filter({ hasText: "Barcode Soap" });
      await expect(row).toContainText(code);
      await search.fill("UNKNOWN-CODE");
      await expect(
        page.getByText("No stock batches found", { exact: true }),
      ).toBeVisible();

      await call("cash.open", { opening: 0 });
      await call("logout");
      await call("login", {
        username: "counter",
        password: "counter-password",
      });
      await page.reload();
      const scan = page.getByLabel("Scan barcode or search products");
      await expect(scan).toBeFocused();
      await expect(page.locator(".pos-catalog-footer")).toContainText(
        `${suffix === "tab" ? "Tab" : "Enter"} ending`,
      );
      // Consecutive keyboard-mode scans add quantity, without manual clicks.
      await page.keyboard.type(code, { delay: 1 });
      await page.keyboard.press(ending);
      await page.keyboard.type(code, { delay: 1 });
      await page.keyboard.press(ending);
      await expect(page.getByLabel("Quantity for Barcode Soap")).toHaveValue(
        "2",
      );
      // Backward keyboard navigation cannot submit another item.
      await scan.fill(code);
      await scan.press("Shift+Tab");
      await expect(scan).not.toBeFocused();
      await expect(page.getByLabel("Quantity for Barcode Soap")).toHaveValue(
        "2",
      );
      await page.keyboard.press("F2");
      await scan.fill("");
      await expect(page.locator(".grand-total")).toContainText("100.00");
      // Category browsing filters must never prevent scanning another category.
      await page
        .locator(".category-chips")
        .getByRole("button", { name: catalog.categories[0].name, exact: true })
        .click();
      await page.keyboard.type(juiceCode, { delay: 1 });
      await page.keyboard.press(ending);
      await expect(
        page.getByLabel("Quantity for Barcode Juice · 500 mL"),
      ).toHaveValue("1");
      await expect(page.locator(".grand-total")).toContainText("225.50");
      await expect(scan).toHaveValue("");
      await expect(scan).toBeFocused();
      await page.keyboard.type("12345678905");
      await page.keyboard.press(ending);
      await expect(page.getByRole("status")).toContainText("Unknown barcode");
      await expect(page.getByLabel("Quantity for Barcode Soap")).toHaveValue(
        "2",
      );
      await page.keyboard.type("NO-STOCK");
      await page.keyboard.press(ending);
      await expect(page.getByRole("status")).toContainText("No eligible stock");
      await expect(
        page.getByLabel("Quantity for Barcode out of stock"),
      ).toHaveCount(0);
      await page.keyboard.type("ARCHIVED");
      await page.keyboard.press(ending);
      await expect(page.getByRole("status")).toContainText("Unknown barcode");
      await expect(
        page.getByLabel("Quantity for Barcode archived"),
      ).toHaveCount(0);
      await expect(page.locator(".grand-total")).toContainText("225.50");
      await page
        .getByRole("button", { name: "Exact amount", exact: true })
        .click();
      await page.getByRole("button", { name: /^Complete sale/ }).click();
      await expect(
        page.getByRole("dialog", { name: "Sale completed", exact: true }),
      ).toBeVisible();
      const sale = await call("sale.detail", 1);
      expect(sale.total).toBe(22550);
      expect(sale.items).toHaveLength(2);
      expect(
        sale.items.find((i: any) => i.product_id === product.id),
      ).toMatchObject({
        product_id: product.id,
        quantity: 2000,
        unit_price: 5000,
      });
      expect(
        sale.items.find((i: any) => i.product_id === juice.id),
      ).toMatchObject({
        quantity: 1000,
        unit_price: 12550,
      });
      expect(
        (await call("catalog")).products.find((p: any) => p.id === product.id)
          .sellable_stock,
      ).toBe(1000);
      expect(
        (await call("catalog")).products.find((p: any) => p.id === juice.id)
          .sellable_stock,
      ).toBe(3000);
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await expect(scan).toBeFocused();
      await page.keyboard.type(code);
      await page.keyboard.press(ending);
      await page.keyboard.type(code);
      await page.keyboard.press(ending);
      await expect(page.getByRole("status")).toContainText(
        "Only 1 Piece available",
      );
      await expect(page.getByLabel("Quantity for Barcode Soap")).toHaveValue(
        "1",
      );
    } finally {
      await app.close();
    }
  });
}
