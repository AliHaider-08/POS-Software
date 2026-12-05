import { test, expect, _electron as electron } from "@playwright/test";
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";

for (const outdated of ["backend", "preload"] as const) {
  test(`Purchases and Sales History load real invoices with an older ${outdated}`, async () => {
    test.setTimeout(120000);
    const parent = resolve(".test-data");
    mkdirSync(parent, { recursive: true });
    const fixture = mkdtempSync(join(parent, "history-compat-"));
    const bundled = join(fixture, "dist-electron");
    mkdirSync(bundled);
    cpSync("dist", join(fixture, "dist"), { recursive: true });
    for (const file of [
      "main.cjs",
      "preload.cjs",
      "app-icon.png",
      "receipt-logo.png",
    ])
      copyFileSync(join("dist-electron", file), join(bundled, file));
    const module = join(
      bundled,
      outdated === "backend" ? "main.cjs" : "preload.cjs",
    );
    let source = readFileSync(module, "utf8");
    for (const operation of ["sales.page", "purchases.page"]) {
      expect(source).toContain(`"${operation}"`);
      source = source.replaceAll(
        `"${operation}"`,
        `"unsupported.${operation}"`,
      );
    }
    writeFileSync(module, source);
    const env: Record<string, string> = {
      ...Object.fromEntries(
        Object.entries(process.env).filter(
          (e): e is [string, string] => e[1] !== undefined,
        ),
      ),
      SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "pos-history-compat-data-")),
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.VITE_DEV_SERVER_URL;
    const app = await electron.launch({
      args: [join(bundled, "main.cjs")],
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
        name: "Owner",
        username: "owner",
        password: "owner-password",
      });
      // Confirm that the fixture actually reproduces the unavailable operation.
      await expect(call("sales.page")).rejects.toThrow(
        outdated === "backend"
          ? "Unknown operation."
          : "Operation is not permitted.",
      );
      await expect(call("purchases.page")).rejects.toThrow(
        outdated === "backend"
          ? "Unknown operation."
          : "Operation is not permitted.",
      );
      const catalog = await call("catalog");
      const product = await call("product.save", {
        name: "Compatibility widget",
        category_id: catalog.categories[0].id,
        unit_id: catalog.units.find((u: any) => u.name === "Piece").id,
        purchase_price: 1000,
        selling_price: 2000,
        min_stock: 0,
        expiry_tracking: false,
      });
      const supplier = await call("supplier.save", {
        name: "Compatibility company",
      });
      const purchase = await call("purchase.complete", {
        supplier_id: supplier,
        date: "2024-01-15",
        paid: 0,
        payment_method: "Bank Transfer",
        reference: "Original supplier bill",
        request_id: crypto.randomUUID(),
        items: [
          {
            product_id: product,
            quantity: 100000,
            unit_cost: 1000,
            expiry_date: null,
          },
        ],
      });
      const invoice = await call("purchase.detail", purchase);
      let oldestSale = "";
      for (let i = 0; i < 51; i++) {
        const sale = await call("sale.complete", {
          items: [{ product_id: product, quantity: 1000, unit_price: 2000 }],
          received: 2000,
          payment_method: "Bank Transfer",
          request_id: crypto.randomUUID(),
        });
        if (!i) oldestSale = sale.invoice;
      }
      await page.reload();
      await page
        .getByRole("button", { name: "Purchases", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: invoice.invoice, exact: true }),
      ).toBeVisible();
      await expect(page.locator(".error-box")).toHaveCount(0);
      await page
        .getByPlaceholder("Search purchase invoice, supplier, or reference…")
        .fill("Original supplier bill");
      await expect(page.locator("tbody tr")).toHaveCount(1);
      await page
        .getByRole("button", { name: "Sales History", exact: true })
        .click();
      await expect(page.locator(".table-pagination")).toContainText(
        "of 51 records",
      );
      await expect(page.locator(".error-box")).toHaveCount(0);
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect(page.locator("tbody")).toContainText(oldestSale);
      await page
        .getByPlaceholder("Search invoice or customer…")
        .fill(oldestSale);
      await expect(page.locator("tbody tr")).toHaveCount(1);
      await expect(page.locator("tbody")).toContainText(oldestSale);
      expect((await call("purchases"))[0].total).toBe(100000);
      expect((await call("catalog")).products[0].stock).toBe(49000);
    } finally {
      await app.close();
      // Only remove the synthetic runtime created above, inside the test area.
      if (!realpathSync(fixture).startsWith(realpathSync(parent) + sep))
        throw new Error("Unexpected fixture cleanup path");
      rmSync(fixture, { recursive: true, force: true });
    }
  });
}
