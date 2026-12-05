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
    SALEEM_TEST_DATA: mkdtempSync(join(tmpdir(), "saleem-receive-first-")),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  return env;
}

test("empty-store receiving stages new products, cancels safely and saves one supplier bill", async () => {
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
    expect((await call("catalog")).products).toEqual([]);
    expect(await call("suppliers")).toEqual([]);
    await page.reload();
    await page
      .getByRole("button", { name: "Inventory & Expiry", exact: true })
      .click();
    const receive = () =>
      page.getByRole("button", { name: "Receive stock", exact: true });
    await expect(receive()).toBeEnabled();
    await receive().click();
    let receipt = page.getByRole("dialog", {
      name: "Receive stock",
      exact: true,
    });
    await expect(receipt.getByLabel("Supplier", { exact: true })).toHaveValue(
      "",
    );
    await expect(receipt.getByLabel("Add product to purchase")).toBeDisabled();
    await receipt
      .getByRole("button", { name: "Add supplier", exact: true })
      .click();
    const supplierModal = page.getByRole("dialog", {
      name: "Add supplier",
      exact: true,
    });
    await supplierModal
      .getByLabel("Name", { exact: true })
      .fill("First Receipt Supplier");
    await supplierModal
      .getByLabel("Phone", { exact: true })
      .fill("03000000000");
    await supplierModal
      .getByLabel("Address", { exact: true })
      .fill("Supplier address");
    await supplierModal
      .getByRole("button", { name: "Add supplier", exact: true })
      .click();
    await expect(supplierModal).not.toBeVisible();
    const supplier = (await call("suppliers"))[0];
    await expect(receipt.getByLabel("Supplier", { exact: true })).toHaveValue(
      String(supplier.id),
    );

    const draftProduct = async (
      name: string,
      unit: string,
      cost: string,
      price: string,
      quantity: string,
      barcode: string,
    ) => {
      await receipt
        .getByRole("button", { name: "Add new product", exact: true })
        .click();
      const draft = page.getByRole("dialog", {
        name: "Add product to receipt",
        exact: true,
      });
      await expect(
        draft.getByLabel("Stock source", { exact: true }),
      ).toHaveCount(0);
      await expect(draft.getByLabel("Supplier", { exact: true })).toHaveCount(
        0,
      );
      await draft
        .getByLabel("Category", { exact: true })
        .selectOption({ label: "Household Items" });
      await draft.getByLabel("Product name", { exact: true }).fill(name);
      await draft
        .getByLabel("Selling unit", { exact: true })
        .selectOption({ label: unit });
      await draft.getByLabel("Barcode / internal code").fill(barcode);
      await draft
        .getByLabel("Purchase price (PKR)", { exact: true })
        .fill(cost);
      await draft
        .getByLabel("Selling price (PKR)", { exact: true })
        .fill(price);
      await draft.getByLabel("Quantity", { exact: true }).fill(quantity);
      await draft
        .getByRole("button", { name: "Add to receipt", exact: true })
        .click();
      await expect(draft).not.toBeVisible();
      return receipt.getByRole("row").filter({ hasText: name });
    };
    await draftProduct(
      "New Receipt Rice",
      "Kilogram",
      "100",
      "150",
      "2.5",
      "RECEIVE-RICE",
    );
    expect((await call("catalog")).products).toEqual([]);
    expect((await call("inventory")).batches).toEqual([]);
    expect(await call("purchases")).toEqual([]);
    await receipt.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(receipt).not.toBeVisible();
    expect((await call("catalog")).products).toEqual([]);
    expect(await call("purchases")).toEqual([]);

    await receive().click();
    receipt = page.getByRole("dialog", { name: "Receive stock", exact: true });
    await receipt
      .getByLabel("Supplier", { exact: true })
      .selectOption(String(supplier.id));
    await expect(
      receipt.getByRole("row").filter({ hasText: "New Receipt Rice" }),
    ).toHaveCount(0);
    await draftProduct(
      "New Receipt Rice",
      "Kilogram",
      "100",
      "150",
      "2.5",
      "RECEIVE-RICE",
    );
    await draftProduct(
      "New Receipt Soap",
      "Piece",
      "40",
      "60",
      "3",
      "RECEIVE-SOAP",
    );
    await expect(
      receipt.getByLabel("Purchase quantity 1", { exact: true }),
    ).toHaveValue("2.5");
    await expect(
      receipt.getByLabel("Purchase quantity 2", { exact: true }),
    ).toHaveValue("3");
    await receipt
      .getByLabel("Supplier invoice / reference", { exact: true })
      .fill("FIRST-RECEIPT-001");
    await receipt
      .getByLabel("Purchase payment terms", { exact: true })
      .selectOption("credit");
    await receipt.getByLabel("Amount paid (PKR)", { exact: true }).fill("100");
    await call("cash.open", { opening: 500000 });
    await expect(receipt.locator(".invoice-totals")).toContainText("370.00");
    await expect(receipt.locator(".invoice-totals")).toContainText("270.00");
    expect((await call("catalog")).products).toEqual([]);
    mkdirSync("output", { recursive: true });
    await receipt.screenshot({ path: "output/receive-first-purchase.png" });
    await receipt
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    await expect(receipt).not.toBeVisible();
    const catalog = await call("catalog");
    expect(catalog.products).toHaveLength(2);
    const rice = catalog.products.find(
      (p: any) => p.barcode === "RECEIVE-RICE",
    );
    const soap = catalog.products.find(
      (p: any) => p.barcode === "RECEIVE-SOAP",
    );
    expect(rice).toMatchObject({
      name: "New Receipt Rice",
      stock: 2500,
      selling_price: 15000,
      purchase_price: 10000,
    });
    expect(soap).toMatchObject({
      name: "New Receipt Soap",
      stock: 3000,
      selling_price: 6000,
      purchase_price: 4000,
    });
    const bills = await call("purchases");
    expect(bills).toHaveLength(1);
    const invoice = bills[0];
    expect(invoice).toMatchObject({
      supplier_id: supplier.id,
      total: 37000,
      paid: 10000,
      reference: "FIRST-RECEIPT-001",
    });
    const detail = await call("purchase.detail", invoice.id);
    expect(detail.items).toHaveLength(2);
    expect(new Set(detail.items.map((item: any) => item.product_id))).toEqual(
      new Set([rice.id, soap.id]),
    );
    const inventory = await call("inventory");
    expect(inventory.batches).toHaveLength(2);
    expect(
      inventory.batches.every(
        (batch: any) =>
          batch.purchase_id === invoice.id && batch.supplier_id === supplier.id,
      ),
    ).toBe(true);
    expect((await call("suppliers"))[0]).toMatchObject({
      balance: 27000,
      purchase_total: 37000,
      total_paid: 10000,
    });
    expect((await call("cash")).available).toBe(490000);
    const ledger = await call("party.ledger", {
      kind: "supplier",
      id: supplier.id,
    });
    expect(ledger.payments).toHaveLength(1);
    expect(ledger.payments[0]).toMatchObject({
      kind: "purchase",
      purchase_id: invoice.id,
      amount: 10000,
    });
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await expect(
      page.getByRole("row").filter({ hasText: "RECEIVE-RICE" }),
    ).toContainText("New Receipt Rice");
    await expect(
      page.getByRole("row").filter({ hasText: "RECEIVE-SOAP" }),
    ).toContainText("New Receipt Soap");
    await page
      .getByRole("button", { name: "Udhar / Loans", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Supplier udhar", exact: true })
      .click();
    const company = page.getByRole("row").filter({ hasText: supplier.name });
    await expect(company).toContainText("270.00");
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
    await expect(bill).toContainText(invoice.invoice);
    await expect(
      bill.getByRole("row").filter({ hasText: "New Receipt Rice" }),
    ).toContainText("2.5 Kilogram");
    await expect(
      bill.getByRole("row").filter({ hasText: "New Receipt Soap" }),
    ).toContainText("3 Piece");
    await app.close();
    app = await electron.launch({
      args: [resolve("dist-electron/main.cjs")],
      env,
    });
    page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await call("login", { username: "owner", password: "owner-password" });
    expect((await call("catalog")).products).toHaveLength(2);
    expect(await call("purchases")).toHaveLength(1);
    expect((await call("suppliers"))[0].balance).toBe(27000);
  } finally {
    await app.close();
  }
});

test("one cash receipt combines existing and new products without changing earlier stock", async () => {
  test.setTimeout(120000);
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
    await call("cash.open", { opening: 1000000 });
    const initial = await call("catalog");
    const category = initial.categories.find(
      (c: any) => c.name === "Household Items",
    );
    const piece = initial.units.find((unit: any) => unit.name === "Piece");
    const supplier = await call("supplier.save", {
      name: "Cash Receipt Supplier",
    });
    const existing = await call("product.save", {
      name: "Existing Receipt Soap",
      category_id: category.id,
      unit_id: piece.id,
      purchase_price: 2000,
      selling_price: 3500,
      min_stock: 0,
      expiry_tracking: false,
      opening_stock: {
        quantity: 5000,
        expiry_date: null,
        request_id: crypto.randomUUID(),
      },
    });
    const original = (await call("inventory")).batches.find(
      (batch: any) => batch.product_id === existing,
    );
    await page.reload();
    await page
      .getByRole("button", { name: "Inventory & Expiry", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    const receipt = page.getByRole("dialog", {
      name: "Receive stock",
      exact: true,
    });
    await receipt
      .getByLabel("Supplier", { exact: true })
      .selectOption(String(supplier));
    await receipt
      .getByLabel("Add product to purchase")
      .selectOption(String(existing));
    await receipt.getByLabel("Purchase quantity 1", { exact: true }).fill("4");
    await receipt
      .getByRole("button", { name: "Add new product", exact: true })
      .click();
    const draft = page.getByRole("dialog", {
      name: "Add product to receipt",
      exact: true,
    });
    await draft
      .getByLabel("Category", { exact: true })
      .selectOption(String(category.id));
    await draft
      .getByLabel("Product name", { exact: true })
      .fill("Cash Receipt Rice");
    await draft
      .getByLabel("Selling unit", { exact: true })
      .selectOption({ label: "Kilogram" });
    await draft.getByLabel("Purchase price (PKR)", { exact: true }).fill("100");
    await draft.getByLabel("Selling price (PKR)", { exact: true }).fill("150");
    await draft.getByLabel("Quantity", { exact: true }).fill("1.5");
    await draft
      .getByRole("button", { name: "Add to receipt", exact: true })
      .click();
    expect((await call("catalog")).products).toHaveLength(1);
    await receipt
      .getByLabel("Purchase payment terms", { exact: true })
      .selectOption("cash");
    await expect(
      receipt.getByLabel("Amount paid (PKR)", { exact: true }),
    ).toHaveValue("230.00");
    await receipt
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    await expect(receipt).not.toBeVisible();
    const products = (await call("catalog")).products;
    expect(products.find((p: any) => p.id === existing).stock).toBe(9000);
    expect(
      products.find((p: any) => p.name === "Cash Receipt Rice"),
    ).toMatchObject({ stock: 1500, selling_price: 15000 });
    const inventory = await call("inventory");
    expect(
      inventory.batches.find((batch: any) => batch.id === original.id),
    ).toMatchObject(original);
    const invoices = await call("purchases");
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({
      supplier_id: supplier,
      total: 23000,
      paid: 23000,
    });
    expect((await call("purchase.detail", invoices[0].id)).items).toHaveLength(
      2,
    );
    expect((await call("suppliers"))[0].balance).toBe(0);
    expect((await call("cash")).available).toBe(977000);
    const payments = (
      await call("party.ledger", { kind: "supplier", id: supplier })
    ).payments;
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({
      kind: "purchase",
      purchase_id: invoices[0].id,
      amount: 23000,
    });
  } finally {
    await app.close();
  }
});

test("receive-first Chicken creation keeps kilograms and exact total purchase cost", async () => {
  test.setTimeout(120000);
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
    const supplier = await call("supplier.save", {
      name: "Poultry Receipt Supplier",
    });
    await page.reload();
    await page
      .getByRole("button", { name: "Inventory & Expiry", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    const receipt = page.getByRole("dialog", {
      name: "Receive stock",
      exact: true,
    });
    await receipt
      .getByLabel("Supplier", { exact: true })
      .selectOption(String(supplier));
    await receipt
      .getByRole("button", { name: "Add new product", exact: true })
      .click();
    const draft = page.getByRole("dialog", {
      name: "Add product to receipt",
      exact: true,
    });
    await draft
      .getByLabel("Category", { exact: true })
      .selectOption({ label: "Chicken" });
    await draft
      .getByLabel("Product name", { exact: true })
      .fill("First Receipt Chicken");
    await expect(
      draft.getByLabel("Selling unit", { exact: true }).locator("option"),
    ).toHaveText(["Kilogram"]);
    for (const label of [
      "Barcode / internal code",
      "Subtype / size",
      "Expiry date",
      "Track expiry dates",
      "Stock source",
    ])
      await expect(draft.getByLabel(label, { exact: true })).toHaveCount(0);
    await draft
      .getByLabel("Chicken total purchase cost (PKR)", { exact: true })
      .fill("15000");
    await draft.getByLabel("Quantity", { exact: true }).fill("20");
    await draft.getByLabel("Selling price (PKR)", { exact: true }).fill("900");
    await expect(
      draft.getByLabel("Calculated purchase cost per kg (PKR)", {
        exact: true,
      }),
    ).toContainText("750.00");
    await draft
      .getByRole("button", { name: "Add to receipt", exact: true })
      .click();
    expect((await call("catalog")).products).toEqual([]);
    await expect(
      receipt.getByLabel("Purchase quantity 1", { exact: true }),
    ).toHaveValue("20");
    await expect(
      receipt.getByLabel("Chicken purchase cost 1", { exact: true }),
    ).toHaveValue("15000");
    await receipt
      .getByLabel("Purchase payment terms", { exact: true })
      .selectOption("credit");
    await receipt
      .getByRole("button", { name: "Receive stock", exact: true })
      .click();
    await expect(receipt).not.toBeVisible();
    const product = (await call("catalog")).products[0];
    expect(product).toMatchObject({
      name: "First Receipt Chicken",
      unit: "Kilogram",
      stock: 20000,
      purchase_price: 75000,
      selling_price: 90000,
      barcode: "",
      variant: "",
      expiry_tracking: 0,
    });
    const invoice = (await call("purchases"))[0];
    expect(invoice).toMatchObject({
      supplier_id: supplier,
      total: 1500000,
      paid: 0,
    });
    expect((await call("inventory")).batches[0]).toMatchObject({
      product_id: product.id,
      purchase_id: invoice.id,
      supplier_id: supplier,
      remaining: 20000,
      unit_cost: 75000,
      cost_remaining: 1500000,
      expiry_date: null,
    });
    expect((await call("suppliers"))[0].balance).toBe(1500000);
    expect(
      (await call("party.ledger", { kind: "supplier", id: supplier })).payments,
    ).toHaveLength(0);
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await expect(
      page.getByRole("row").filter({ hasText: "First Receipt Chicken" }),
    ).toContainText("20");
  } finally {
    await app.close();
  }
});
