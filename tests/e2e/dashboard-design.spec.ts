import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("dashboard redesign keeps live records, private finances, and navigation working across window sizes", async () => {
  test.setTimeout(120000);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "pos-dashboard-design-")),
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
      business_name: "Saleem Super Stored",
      name: "Saleem Owner",
      username: "owner",
      password: "owner-password",
    });
    await page.reload();
    const dashboard = page.locator(".dashboard-redesign");
    const navigation = page.getByRole("navigation", {
      name: "Main navigation",
    });
    await expect(
      dashboard.getByRole("heading", { name: "Saleem!" }),
    ).toBeVisible();
    await expect(
      dashboard.getByText("No sales data yet", { exact: true }),
    ).toBeVisible();
    await expect(
      dashboard.getByText("Your store is ready for its first product"),
    ).toBeVisible();
    const clock = page.locator(".digital-clock time");
    const firstTick = await clock.getAttribute("datetime");
    await expect.poll(() => clock.getAttribute("datetime")).not.toBe(firstTick);
    for (const viewport of [
      { width: 1672, height: 941 },
      { width: 1366, height: 768 },
      { width: 1024, height: 700 },
    ]) {
      await page.setViewportSize(viewport);
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(dashboard.locator(".dashboard-welcome")).toBeInViewport();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: `test-results/dashboard-empty-${viewport.width}.png`,
      });
      for (const copy of await dashboard
        .locator(
          ".dashboard-stat-copy, .finance-entry-copy, .finance-entry-action",
        )
        .all()) {
        expect(
          await copy.evaluate(
            (element) => element.scrollWidth <= element.clientWidth,
          ),
          `${viewport.width}px ${await copy.getAttribute("class")} fits its card`,
        ).toBe(true);
      }
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    await page
      .getByRole("button", { name: "View private profit and balances" })
      .click();
    const finance = page.getByRole("dialog", {
      name: "Private profit & balances",
    });
    await expect(
      finance.getByText("Set your privacy password", { exact: true }),
    ).toBeVisible();
    await expect(finance.locator(".finance-profit-grid")).toHaveCount(0);
    await finance
      .getByRole("button", { name: "Close dialog", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Toggle sidebar", exact: true })
      .click();
    await expect(page.locator(".app")).toHaveClass(/collapsed/);
    await navigation
      .getByRole("button", { name: "Products", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Products", exact: true }),
    ).toBeVisible();
    await navigation
      .getByRole("button", { name: "Dashboard", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Toggle sidebar", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Settings shortcut", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();
    await navigation
      .getByRole("button", { name: "Dashboard", exact: true })
      .click();
    await dashboard
      .getByRole("button", { name: "Show monthly", exact: true })
      .click();
    await expect(
      dashboard.getByRole("button", { name: "Show daily", exact: true }),
    ).toBeVisible();
    await dashboard
      .getByRole("button", { name: "Show daily", exact: true })
      .click();

    // Use real purchase/sale services so card totals and charts are verified against saved records.
    await call("product.save", {
      name: "Dashboard rice",
      category_id: 2,
      unit_id: 1,
      barcode: "DASH-RICE",
      selling_price: 20000,
      purchase_price: 10000,
      min_stock: 1000,
      expiry_tracking: false,
      active: true,
    });
    const catalog = await call("catalog");
    const productId = catalog.products.find(
      (row: { barcode: string }) => row.barcode === "DASH-RICE",
    ).id;
    const supplierId = await call("supplier.save", {
      name: "Dashboard supplier",
    });
    await call("purchase.complete", {
      supplier_id: supplierId,
      date: new Date().toLocaleDateString("en-CA"),
      paid: 0,
      payment_method: "Cash",
      request_id: crypto.randomUUID(),
      items: [
        {
          product_id: productId,
          quantity: 10000,
          unit_cost: 10000,
          batch_number: "DASHBOARD",
          expiry_date: null,
        },
      ],
    });
    await page.reload();
    await page.setViewportSize({ width: 1672, height: 941 });
    await page.screenshot({ path: "test-results/dashboard-stocked-1672.png" });
    await call("cash.open", { opening: 0 });
    await call("sale.complete", {
      items: [
        {
          product_id: productId,
          quantity: 1000,
          unit_price: 20000,
          discount: 0,
        },
      ],
      payment_method: "Cash",
      received: 20000,
      discount: 0,
      request_id: crypto.randomUUID(),
    });
    const records = await call("dashboard");
    await page.reload();
    const cards = dashboard.locator(".dashboard-stat");
    const money = (value: number) =>
      new Intl.NumberFormat("en-PK", {
        style: "currency",
        currencyDisplay: "code",
        currency: "PKR",
        minimumFractionDigits: 2,
      }).format(value / 100);
    await expect(cards.nth(0).locator("h2")).toHaveText(money(records.sales));
    await expect(cards.nth(1).locator("h2")).toHaveText(
      money(records.purchases),
    );
    await expect(cards.nth(0)).toContainText("1 sale today");
    await expect(dashboard.locator(".recharts-surface")).toBeVisible();
    await expect(
      dashboard.getByText("Your store is ready for its first product"),
    ).toHaveCount(0);
    await page.setViewportSize({ width: 1672, height: 941 });
    await page.screenshot({ path: "test-results/dashboard-records-1672.png" });
    await dashboard
      .getByRole("button", { name: "View sales history", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Sales history", exact: true }),
    ).toBeVisible();
    await navigation
      .getByRole("button", { name: "Dashboard", exact: true })
      .click();
    await dashboard
      .getByRole("button", { name: "View products", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Products", exact: true }),
    ).toBeVisible();
    await navigation
      .getByRole("button", { name: "Dashboard", exact: true })
      .click();
    await dashboard
      .getByRole("button", { name: "New sale", exact: true })
      .click();
    await expect(
      page.getByRole("textbox", { name: "Scan barcode or search products" }),
    ).toBeVisible();
  } finally {
    await app.close();
  }
});
