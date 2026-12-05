import { test, expect, _electron as electron } from "@playwright/test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

function environment() {
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-product-purchase-")),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  return env;
}

test("new product stock records supplier credit, cash and advance payments with saved bills", async () => {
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
      username: "owner",
      name: "Owner",
      password: "owner-password",
    });
    await call("cash.open", { opening: 1000000 });
    const initial = await call("catalog");
    const category = initial.categories.find(
      (c: any) => c.name === "Household Items",
    );
    const piece = initial.units.find((u: any) => u.name === "Piece");
    const existingProduct = await call("product.save", {
      name: "Existing shop item",
      category_id: category.id,
      unit_id: piece.id,
      purchase_price: 2000,
      selling_price: 3000,
      min_stock: 0,
      expiry_tracking: false,
      opening_stock: {
        quantity: 2000,
        expiry_date: null,
        request_id: crypto.randomUUID(),
      },
    });
    await call("customer.save", {
      name: "Existing customer",
      opening_balance: 10000,
    });
    await call("supplier.save", { name: "Cash Supplier" });
    await call("supplier.save", { name: "Advance Supplier" });
    const originalBatch = (await call("inventory")).batches.find(
      (b: any) => b.product_id === existingProduct,
    );
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    const addProduct = async (
      name: string,
      unit: string,
      cost: string,
      quantity: string,
    ) => {
      await page
        .getByRole("button", { name: "Add product", exact: true })
        .click();
      const modal = page.getByRole("dialog", {
        name: "Add product",
        exact: true,
      });
      await modal
        .getByLabel("Category", { exact: true })
        .selectOption(String(category.id));
      await modal.getByLabel("Product name", { exact: true }).fill(name);
      await modal
        .getByLabel("Selling unit", { exact: true })
        .selectOption({ label: unit });
      await modal
        .getByLabel("Purchase price (PKR)", { exact: true })
        .fill(cost);
      await modal
        .getByLabel("Selling price (PKR)", { exact: true })
        .fill("150");
      await expect(
        modal.getByLabel("Stock source", { exact: true }),
      ).toHaveValue("purchase");
      await modal.getByLabel("Quantity", { exact: true }).fill(quantity);
      return modal;
    };
    let modal = await addProduct("Catalog details only", "Piece", "100", "0");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    expect(await call("purchases")).toHaveLength(0);
    expect(
      (await call("catalog")).products.find(
        (p: any) => p.name === "Catalog details only",
      ).stock,
    ).toBe(0);

    modal = await addProduct("Supplier Rice", "Kilogram", "100", "2.5");
    await modal
      .getByRole("button", { name: "Add supplier", exact: true })
      .click();
    const supplierModal = page.getByRole("dialog", {
      name: "Add supplier",
      exact: true,
    });
    await supplierModal
      .getByLabel("Name", { exact: true })
      .fill("Weekly Supplier");
    await supplierModal
      .getByLabel("Phone", { exact: true })
      .fill("03000000000");
    await supplierModal
      .getByRole("button", { name: "Add supplier", exact: true })
      .click();
    await expect(supplierModal).not.toBeVisible();
    const weeklySupplier = (await call("suppliers")).find(
      (s: any) => s.name === "Weekly Supplier",
    );
    await expect(modal.getByLabel("Supplier", { exact: true })).toHaveValue(
      String(weeklySupplier.id),
    );
    await modal
      .getByLabel("Purchase payment terms", { exact: true })
      .selectOption("credit");
    await modal
      .getByLabel("Supplier invoice / reference", { exact: true })
      .fill("WEEKLY-101");
    await expect(
      modal.getByLabel("Amount paid (PKR)", { exact: true }),
    ).toHaveValue("0");
    mkdirSync("output", { recursive: true });
    await page.screenshot({ path: "output/product-supplier-purchase.png" });
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    const rice = (await call("catalog")).products.find(
      (p: any) => p.name === "Supplier Rice",
    );
    const creditInvoice = (await call("purchases"))[0];
    expect(rice).toMatchObject({ stock: 2500, purchase_price: 10000 });
    expect(creditInvoice).toMatchObject({
      supplier_id: weeklySupplier.id,
      total: 25000,
      paid: 0,
      reference: "WEEKLY-101",
    });
    const riceBatch = (await call("inventory")).batches.find(
      (b: any) => b.product_id === rice.id,
    );
    expect(riceBatch).toMatchObject({
      purchase_id: creditInvoice.id,
      supplier_id: weeklySupplier.id,
      received: 2500,
      remaining: 2500,
      cost_remaining: 25000,
    });
    expect((await call("cash")).available).toBe(1000000);
    let ledger = await call("party.ledger", {
      kind: "supplier",
      id: weeklySupplier.id,
    });
    expect(ledger.party.balance).toBe(25000);
    expect(ledger.payments).toHaveLength(0);
    await page
      .getByRole("button", { name: "Udhar / Loans", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Supplier udhar", exact: true })
      .click();
    const company = page
      .getByRole("row")
      .filter({ hasText: "Weekly Supplier" });
    await expect(company).toContainText("250.00");
    await company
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
    await expect(bill).toContainText(creditInvoice.invoice);
    await expect(bill).toContainText("Weekly Supplier");
    await expect(
      bill.getByRole("row").filter({ hasText: "Supplier Rice" }),
    ).toContainText("2.5 Kilogram");
    await expect(bill.locator(".invoice-totals")).toContainText("250.00");
    await bill
      .getByRole("button", { name: "Close dialog", exact: true })
      .click();
    await statement
      .getByRole("button", { name: "Close dialog", exact: true })
      .click();
    await page.getByRole("button", { name: "Products", exact: true }).click();

    modal = await addProduct("Cash Soap", "Piece", "40", "3");
    await modal
      .getByLabel("Supplier", { exact: true })
      .selectOption({ label: "Cash Supplier" });
    await modal
      .getByLabel("Purchase payment terms", { exact: true })
      .selectOption("cash");
    await expect(
      modal.getByLabel("Amount paid (PKR)", { exact: true }),
    ).toHaveAttribute("readonly", "");
    await expect(
      modal.getByLabel("Amount paid (PKR)", { exact: true }),
    ).toHaveValue("120.00");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    const cashSupplier = (await call("suppliers")).find(
      (s: any) => s.name === "Cash Supplier",
    );
    ledger = await call("party.ledger", {
      kind: "supplier",
      id: cashSupplier.id,
    });
    expect(ledger.party.balance).toBe(0);
    expect(ledger.payments).toHaveLength(1);
    expect(ledger.payments[0]).toMatchObject({
      amount: 12000,
      kind: "purchase",
      payment_method: "Cash",
    });
    expect(ledger.payments[0].purchase_id).toBe(ledger.transactions[0].id);
    expect((await call("cash")).available).toBe(988000);

    modal = await addProduct("Part-paid Rice", "Kilogram", "100", "2");
    await modal
      .getByLabel("Supplier", { exact: true })
      .selectOption({ label: "Advance Supplier" });
    await modal
      .getByLabel("Purchase payment terms", { exact: true })
      .selectOption("credit");
    await modal.getByLabel("Amount paid (PKR)", { exact: true }).fill("50");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    const advanceSupplier = (await call("suppliers")).find(
      (s: any) => s.name === "Advance Supplier",
    );
    ledger = await call("party.ledger", {
      kind: "supplier",
      id: advanceSupplier.id,
    });
    expect(ledger.party.balance).toBe(15000);
    expect(ledger.transactions[0]).toMatchObject({ total: 20000, paid: 5000 });
    expect(ledger.payments[0]).toMatchObject({
      amount: 5000,
      kind: "purchase",
    });
    expect((await call("cash")).available).toBe(983000);
    expect(await call("purchases")).toHaveLength(3);
    expect(
      (await call("inventory")).batches.find(
        (b: any) => b.id === originalBatch.id,
      ),
    ).toEqual(originalBatch);
    expect((await call("customers"))[0].balance).toBe(10000);
    expect(await call("loans")).toHaveLength(0);
    await app.close();
    app = await electron.launch({
      args: [resolve("dist-electron/main.cjs")],
      env,
    });
    page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await call("login", { username: "owner", password: "owner-password" });
    expect(await call("purchases")).toHaveLength(3);
    expect(
      (await call("suppliers")).find((s: any) => s.id === weeklySupplier.id)
        .balance,
    ).toBe(25000);
    expect(
      (await call("suppliers")).find((s: any) => s.id === advanceSupplier.id)
        .balance,
    ).toBe(15000);
    expect(
      (await call("catalog")).products.find((p: any) => p.id === rice.id).stock,
    ).toBe(2500);
  } finally {
    await app.close();
  }
});

test("a failed cash product purchase rolls back catalog and stock, then saves once on retry", async () => {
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
      username: "owner",
      name: "Owner",
      password: "owner-password",
    });
    const supplier = await call("supplier.save", { name: "Retry Supplier" });
    await page.reload();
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
      .selectOption({ label: "Household Items" });
    await modal.getByLabel("Product name", { exact: true }).fill("Retry Rice");
    await modal
      .getByLabel("Selling unit", { exact: true })
      .selectOption({ label: "Kilogram" });
    await modal.getByLabel("Purchase price (PKR)", { exact: true }).fill("100");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("150");
    await modal.getByLabel("Quantity", { exact: true }).fill("1");
    await modal
      .getByLabel("Supplier", { exact: true })
      .selectOption(String(supplier));
    await modal
      .getByLabel("Purchase payment terms", { exact: true })
      .selectOption("cash");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal.locator(".error-box")).toContainText(
      "Open the cash register",
    );
    expect((await call("catalog")).products).toHaveLength(0);
    expect((await call("inventory")).batches).toHaveLength(0);
    expect(await call("purchases")).toHaveLength(0);
    expect((await call("suppliers"))[0].balance).toBe(0);
    await call("cash.open", { opening: 100000 });
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    expect((await call("catalog")).products).toHaveLength(1);
    expect((await call("catalog")).products[0].stock).toBe(1000);
    expect((await call("inventory")).batches).toHaveLength(1);
    expect(await call("purchases")).toHaveLength(1);
    const ledger = await call("party.ledger", {
      kind: "supplier",
      id: supplier,
    });
    expect(ledger.party.balance).toBe(0);
    expect(ledger.payments).toHaveLength(1);
    expect(ledger.payments[0].amount).toBe(10000);
    expect((await call("cash")).available).toBe(90000);
  } finally {
    await app.close();
  }
});

test("new Chicken stock saves its exact supplier bill from total amount and kg", async () => {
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
      username: "owner",
      name: "Owner",
      password: "owner-password",
    });
    const supplier = await call("supplier.save", {
      name: "Chicken delivery supplier",
    });
    await page.reload();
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
      .getByLabel("Product name", { exact: true })
      .fill("Supplier chicken");
    await expect(modal.getByLabel("Stock source", { exact: true })).toHaveValue(
      "purchase",
    );
    await modal
      .getByLabel("Supplier", { exact: true })
      .selectOption(String(supplier));
    await modal
      .getByLabel("Purchase payment terms", { exact: true })
      .selectOption("credit");
    await modal
      .getByLabel("Chicken total purchase cost (PKR)", { exact: true })
      .fill("15000");
    await modal.getByLabel("Quantity", { exact: true }).fill("20");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("1000");
    await expect(
      modal.getByLabel("Calculated purchase cost per kg (PKR)", {
        exact: true,
      }),
    ).toContainText("750.00");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    const chicken = (await call("catalog")).products[0];
    expect(chicken).toMatchObject({
      name: "Supplier chicken",
      unit: "Kilogram",
      stock: 20000,
      purchase_price: 75000,
      selling_price: 100000,
      barcode: "",
    });
    const invoices = await call("purchases");
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({
      supplier_id: supplier,
      total: 1500000,
      paid: 0,
    });
    const detail = await call("purchase.detail", invoices[0].id);
    expect(detail.items).toHaveLength(1);
    expect(detail.items[0]).toMatchObject({
      product_id: chicken.id,
      quantity: 20000,
      unit_cost: 75000,
      total: 1500000,
    });
    const batch = (await call("inventory")).batches[0];
    expect(batch).toMatchObject({
      product_id: chicken.id,
      purchase_id: invoices[0].id,
      supplier_id: supplier,
      remaining: 20000,
      cost_remaining: 1500000,
      expiry_date: null,
    });
    const ledger = await call("party.ledger", {
      kind: "supplier",
      id: supplier,
    });
    expect(ledger.party.balance).toBe(1500000);
    expect(ledger.payments).toHaveLength(0);
    expect((await call("cash")).session).toBeNull();
  } finally {
    await app.close();
  }
});
