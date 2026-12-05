import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("part-paid stock creates company dues and company payments settle only the supplier account", async () => {
  test.setTimeout(120000);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-company-dues-")),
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
      username: "owner",
      name: "Owner",
      password: "owner-password",
    });
    await call("cash.open", { opening: 20000000 });
    const catalog = await call("catalog");
    await call("supplier.save", {
      name: "ABC Supplier Company",
      opening_balance: 0,
    });
    await call("customer.save", {
      name: "Retail Customer",
      opening_balance: 100000,
    });
    await call("product.save", {
      name: "Company Rice",
      barcode: "COMPANY-RICE",
      category_id: catalog.categories[0].id,
      unit_id: catalog.units[0].id,
      purchase_price: 100000,
      selling_price: 120000,
      min_stock: 0,
      expiry_tracking: false,
    });
    await page.reload();
    await page
      .getByRole("button", { name: "Inventory & Expiry", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    let modal = page.getByRole("dialog", {
      name: "Receive stock",
      exact: true,
    });
    await modal
      .getByLabel("Supplier", { exact: true })
      .selectOption({ label: "ABC Supplier Company" });
    await modal
      .getByLabel("Add product to purchase")
      .selectOption({ label: "Company Rice" });
    await modal.getByLabel("Purchase quantity 1", { exact: true }).fill("100");
    await modal.getByLabel("Purchase payment terms").selectOption("credit");
    await modal.getByLabel("Amount paid (PKR)").fill("30000");
    await expect(modal.locator(".invoice-totals")).toContainText("100,000.00");
    await expect(modal.locator(".invoice-totals")).toContainText("70,000.00");
    await modal
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    await page
      .getByRole("button", { name: "Udhar / Loans", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Supplier udhar", exact: true })
      .click();
    let row = page.getByRole("row").filter({ hasText: "ABC Supplier Company" });
    await expect(row).toContainText("70,000.00");
    await row.getByRole("button", { name: "Pay company", exact: true }).click();
    modal = page.getByRole("dialog", {
      name: "Pay supplier company",
      exact: true,
    });
    await modal.getByLabel("Payment amount (PKR)").fill("20000");
    await expect(modal).toContainText("50,000.00");
    await modal
      .getByRole("button", { name: "Record company payment", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    await expect(row).toContainText("50,000.00");
    await row.getByRole("button", { name: "Statement", exact: true }).click();
    const statement = page.getByRole("dialog", {
      name: "Company statement",
      exact: true,
    });
    await expect(statement).toContainText("100,000.00");
    await expect(statement).toContainText("30,000.00");
    await expect(statement).toContainText("20,000.00");
    await expect(statement).toContainText("50,000.00");
    const savedPurchase = (await call("purchases"))[0];
    await statement
      .getByRole("button", { name: "View bill", exact: true })
      .click();
    const bill = page.getByRole("dialog", {
      name: "Supplier purchase bill",
      exact: true,
    });
    await expect(bill).toContainText(savedPurchase.invoice);
    await expect(bill).toContainText("ABC Supplier Company");
    await expect(
      bill.getByRole("row").filter({ hasText: "Company Rice" }),
    ).toContainText("100 Piece");
    await expect(
      bill.getByRole("row").filter({ hasText: "Company Rice" }),
    ).toContainText("1,000.00");
    await expect(bill.locator(".invoice-totals")).toContainText("100,000.00");
    await expect(bill.locator(".invoice-totals")).toContainText("30,000.00");
    await expect(bill.locator(".invoice-totals")).toContainText("70,000.00");
    await bill
      .getByRole("button", { name: "Close dialog", exact: true })
      .click();
    await statement.getByRole("button", { name: "Close dialog" }).click();
    await row.getByRole("button", { name: "Pay company", exact: true }).click();
    modal = page.getByRole("dialog", {
      name: "Pay supplier company",
      exact: true,
    });
    await modal
      .getByRole("button", { name: "Pay full balance", exact: true })
      .click();
    await modal
      .getByRole("button", { name: "Record company payment", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    await page.getByLabel("Company payment status").selectOption("settled");
    await expect(row).toContainText("Settled");
    expect((await call("suppliers"))[0].balance).toBe(0);
    expect((await call("customers"))[0].balance).toBe(100000);
    expect(await call("loans")).toHaveLength(0);
    expect((await call("cash")).available).toBe(10000000);
    await page.reload();
    await page
      .getByRole("button", { name: "Udhar / Loans", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Supplier udhar", exact: true })
      .click();
    await page.getByLabel("Company payment status").selectOption("settled");
    await expect(
      page.getByRole("row").filter({ hasText: "ABC Supplier Company" }),
    ).toContainText("Settled");
  } finally {
    await app.close();
  }
});

test("cash stock is fully paid while weekly credit becomes company udhar", async () => {
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-cash-weekly-")),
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
      username: "owner",
      name: "Owner",
      password: "owner-password",
    });
    await call("cash.open", { opening: 10000000 });
    const catalog = await call("catalog");
    for (const name of ["Cash Supplier", "Weekly Supplier"])
      await call("supplier.save", { name, opening_balance: 0 });
    await call("product.save", {
      name: "Stock Rice",
      category_id: catalog.categories[0].id,
      unit_id: catalog.units[0].id,
      purchase_price: 100000,
      selling_price: 120000,
      min_stock: 0,
      expiry_tracking: false,
    });
    await page.reload();
    await page
      .getByRole("button", { name: "Inventory & Expiry", exact: true })
      .click();
    for (const [supplier, terms, quantity] of [
      ["Cash Supplier", "cash", "10"],
      ["Weekly Supplier", "credit", "20"],
    ]) {
      await page
        .getByRole("button", { name: "Receive stock", exact: true })
        .click();
      const modal = page.getByRole("dialog", {
        name: "Receive stock",
        exact: true,
      });
      await modal
        .getByLabel("Supplier", { exact: true })
        .selectOption({ label: supplier });
      await modal
        .getByLabel("Add product to purchase")
        .selectOption({ label: "Stock Rice" });
      await modal.getByLabel("Purchase payment terms").selectOption(terms);
      await modal
        .getByLabel("Purchase quantity 1", { exact: true })
        .fill(quantity);
      await expect(modal.getByLabel("Amount paid (PKR)")).toHaveValue(
        terms === "cash" ? "10000.00" : "0",
      );
      if (terms === "cash")
        await expect(modal.getByLabel("Amount paid (PKR)")).toHaveAttribute(
          "readonly",
          "",
        );
      await modal
        .getByRole("button", { name: "Receive stock", exact: true })
        .click();
      await expect(modal).not.toBeVisible();
    }
    await page
      .getByRole("button", { name: "Udhar / Loans", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Supplier udhar", exact: true })
      .click();
    await expect(
      page.getByRole("row").filter({ hasText: "Cash Supplier" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("row").filter({ hasText: "Weekly Supplier" }),
    ).toContainText("20,000.00");
    const suppliers = await call("suppliers");
    expect(suppliers.find((s: any) => s.name === "Cash Supplier").balance).toBe(
      0,
    );
    expect(
      suppliers.find((s: any) => s.name === "Weekly Supplier").balance,
    ).toBe(2000000);
    expect((await call("catalog")).products[0].stock).toBe(30000);
    expect((await call("cash")).available).toBe(9000000);
    await page.getByLabel("Company payment status").selectOption("all");
    await page
      .getByRole("row")
      .filter({ hasText: "Cash Supplier" })
      .getByRole("button", { name: "Statement", exact: true })
      .click();
    const statement = page.getByRole("dialog", {
      name: "Company statement",
      exact: true,
    });
    await statement
      .getByRole("button", { name: "View bill", exact: true })
      .click();
    const bill = page.getByRole("dialog", {
      name: "Supplier purchase bill",
      exact: true,
    });
    await expect(bill).toContainText("Cash Supplier");
    await expect(
      bill.getByRole("row").filter({ hasText: "Stock Rice" }),
    ).toContainText("10 Piece");
    await expect(
      bill.locator(".invoice-totals").getByText(/Purchase total/),
    ).toContainText("10,000.00");
    await expect(
      bill.locator(".invoice-totals").getByText(/Paid at purchase/),
    ).toContainText("10,000.00");
    await expect(
      bill
        .locator(".invoice-totals")
        .getByText(/Udhar at purchase/)
        .locator("b"),
    ).toHaveText(/PKR\s*0\.00/);
  } finally {
    await app.close();
  }
});
