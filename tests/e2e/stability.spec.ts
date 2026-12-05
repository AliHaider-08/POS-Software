import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

async function launch() {
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "pos-stability-ui-")),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  const app = await electron.launch({
    args: [resolve(process.env.SALEEM_TEST_ASAR || "dist-electron/main.cjs")],
    env,
  });
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  const call = (action: string, payload?: unknown): Promise<any> =>
    page.evaluate(({ action, payload }) => window.store.call(action, payload), {
      action,
      payload,
    });
  await call("setup", {
    name: "Owner",
    username: "owner",
    password: "owner-password",
  });
  return { app, page, call };
}
test("pending purchase recovery links an existing product and preserves bill amounts", async () => {
  test.setTimeout(120000);
  const { app, page, call } = await launch();
  try {
    const catalog = await call("catalog");
    const supplier = await call("supplier.save", { name: "Recovery supplier" });
    const draft = {
      name: "Original soap",
      barcode: "RECOVERY-SOAP",
      category_id: catalog.categories[0].id,
      unit_id: catalog.units.find((u: any) => u.name === "Piece").id,
      purchase_price: 1000,
      selling_price: 2000,
      min_stock: 0,
      expiry_tracking: false,
    };
    const bill = await call("purchase.save", {
      supplier_id: supplier,
      date: "2024-01-15",
      paid: 0,
      payment_method: "Bank Transfer",
      request_id: crypto.randomUUID(),
      items: [
        { product: draft, quantity: 10000, unit_cost: 1000, expiry_date: null },
      ],
    });
    const id = await call("product.save", { ...draft, name: "Catalog soap" });
    await page.reload();
    await page.getByRole("button", { name: "Purchases", exact: true }).click();
    await page.getByRole("button", { name: bill.invoice, exact: true }).click();
    const modal = page.getByRole("dialog", {
      name: "Purchase invoice",
      exact: true,
    });
    await modal
      .getByRole("button", { name: "Add to inventory", exact: true })
      .click();
    await expect(modal.locator(".error-box")).toContainText(
      "different product",
    );
    await modal
      .getByText("Resolve a product on this bill", { exact: true })
      .click();
    await modal
      .getByLabel("Existing product for line 1: Original soap", { exact: true })
      .selectOption(String(id));
    await modal
      .getByRole("button", { name: "Link product for line 1", exact: true })
      .click();
    await expect(page.locator(".toast")).toContainText("linked");
    await modal
      .getByRole("button", { name: "Add to inventory", exact: true })
      .click();
    await expect(modal).toContainText("Added to inventory");
    expect((await call("catalog")).products).toMatchObject([
      { id, name: "Catalog soap", stock: 10000 },
    ]);
    expect((await call("purchase.detail", bill.id)).items[0]).toMatchObject({
      product: "Original soap",
      total: 10000,
    });
    expect((await call("suppliers"))[0].balance).toBe(10000);
  } finally {
    await app.close();
  }
});

test("POS rejects fractional pieces and history navigation filters across database pages", async () => {
  test.setTimeout(120000);
  const { app, page, call } = await launch();
  try {
    const catalog = await call("catalog");
    const id = await call("product.save", {
      name: "Counted widget",
      barcode: "COUNTED-UI",
      category_id: catalog.categories[0].id,
      unit_id: catalog.units.find((u: any) => u.name === "Piece").id,
      purchase_price: 1000,
      selling_price: 2000,
      min_stock: 0,
      expiry_tracking: false,
      opening_stock: {
        quantity: 100000,
        expiry_date: null,
        request_id: crypto.randomUUID(),
      },
    });
    const customer = await call("customer.save", {
      name: "Early invoice customer",
    });
    let firstInvoice = "";
    for (let i = 0; i < 51; i++) {
      const sale = await call("sale.complete", {
        items: [{ product_id: id, quantity: 1000, unit_price: 2000 }],
        received: 2000,
        customer_id: i === 0 ? customer : null,
        payment_method: "Bank Transfer",
        request_id: crypto.randomUUID(),
      });
      if (!i) firstInvoice = sale.invoice;
    }
    await call("cash.open", { opening: 0 });
    await page.reload();
    await page
      .getByRole("button", { name: "POS / New Sale", exact: true })
      .click();
    const scan = page.getByLabel("Scan barcode or search products");
    await scan.fill("COUNTED-UI");
    await scan.press("Enter");
    const quantity = page.getByLabel("Quantity for Counted widget", {
      exact: true,
    });
    await quantity.fill("1.5");
    await expect(page.locator(".toast.error")).toContainText("whole number");
    await expect(quantity).toHaveValue("1");
    await page
      .getByRole("button", { name: "Sales History", exact: true })
      .click();
    await expect(page.locator(".table-pagination")).toContainText(
      "of 51 records",
    );
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.locator("tbody")).toContainText(firstInvoice);
    await page
      .getByPlaceholder("Search invoice or customer…")
      .fill("Early invoice customer");
    await expect(page.locator("tbody")).toContainText(firstInvoice);
    await expect(page.locator("tbody tr")).toHaveCount(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  } finally {
    await app.close();
  }
});
