import { test, expect, _electron as electron } from "@playwright/test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { parseCSV } from "../../electron/files";
import { DATABASE_VERSION } from "../../electron/database";

function environment(root: string) {
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: root,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  return env;
}
const appEntry = () =>
  resolve(process.env.SALEEM_TEST_ASAR || "dist-electron/main.cjs");

test("category, product family and subtype keep separate stock, barcodes and sale costs", async () => {
  test.setTimeout(120000);
  const root = mkdtempSync(join(tmpdir(), "saleem-product-variants-"));
  const app = await electron.launch({
    args: [appEntry()],
    env: environment(root),
  });
  let db: Database.Database | undefined;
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
      password: "owner-password-123",
    });
    db = new Database(join(root, "database", "saleem_store.db"));
    const initial = await call("catalog");
    const drinks = initial.categories.find(
      (category: any) => category.name === "Drinks",
    );
    const other = initial.categories.find(
      (category: any) => category.name === "Other Products",
    );
    const piece = initial.units.find((unit: any) => unit.name === "Piece");
    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await page
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    let modal = page.getByRole("dialog", { name: "Add product", exact: true });
    await modal.getByLabel("Product name", { exact: true }).fill("Pepsi");
    await modal.getByLabel("Subtype / size", { exact: true }).fill("1 L");
    await modal
      .getByLabel("Category", { exact: true })
      .selectOption(String(drinks.id));
    await modal
      .getByLabel("Selling unit", { exact: true })
      .selectOption(String(piece.id));
    await modal.getByLabel("Barcode / internal code").fill("PEPSI-1L");
    await modal
      .getByLabel("Stock source", { exact: true })
      .selectOption("opening");
    await modal
      .getByLabel("Reference purchase price (PKR)", { exact: true })
      .fill("100");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("150");
    await modal
      .getByLabel("Stock source", { exact: true })
      .selectOption("opening");
    await modal.getByLabel("Quantity", { exact: true }).fill("10");
    await modal.getByLabel("Expiry date", { exact: true }).fill("2099-06-30");
    await modal
      .getByRole("button", { name: "Add product", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    let products = (await call("catalog")).products;
    const one = products.find((product: any) => product.barcode === "PEPSI-1L");
    expect(one).toMatchObject({
      name: "Pepsi · 1 L",
      family_name: "Pepsi",
      variant: "1 L",
      stock: 10000,
      selling_price: 15000,
      unit: "Piece",
      next_expiry: "2099-06-30",
    });
    expect(one.family_id).toBeTruthy();

    await page
      .getByRole("button", { name: "Add subtype to Pepsi", exact: true })
      .first()
      .click();
    modal = page.getByRole("dialog", { name: "Add subtype", exact: true });
    await expect(modal.getByLabel("Product name", { exact: true })).toHaveValue(
      "Pepsi",
    );
    await expect(modal.getByLabel("Category", { exact: true })).toHaveValue(
      String(drinks.id),
    );
    await expect(modal.getByLabel("Selling unit", { exact: true })).toHaveValue(
      String(piece.id),
    );
    await expect(
      modal.getByLabel("Subtype / size", { exact: true }),
    ).toHaveValue("");
    await expect(modal.getByLabel("Quantity", { exact: true })).toHaveValue(
      "0",
    );
    await modal.getByLabel("Subtype / size", { exact: true }).fill("1.5 L");
    await modal.getByLabel("Barcode / internal code").fill("PEPSI-15L");
    await modal
      .getByLabel("Stock source", { exact: true })
      .selectOption("opening");
    await modal
      .getByLabel("Reference purchase price (PKR)", { exact: true })
      .fill("150");
    await modal.getByLabel("Selling price (PKR)", { exact: true }).fill("220");
    await modal
      .getByLabel("Stock source", { exact: true })
      .selectOption("opening");
    await modal.getByLabel("Quantity", { exact: true }).fill("8");
    await modal.getByLabel("Expiry date", { exact: true }).fill("2099-12-31");
    await modal
      .getByRole("button", { name: "Add subtype", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    products = (await call("catalog")).products;
    const oneAndHalf = products.find(
      (product: any) => product.barcode === "PEPSI-15L",
    );
    expect(oneAndHalf).toMatchObject({
      name: "Pepsi · 1.5 L",
      family_id: one.family_id,
      family_name: "Pepsi",
      variant: "1.5 L",
      stock: 8000,
      selling_price: 22000,
      unit: "Piece",
      next_expiry: "2099-12-31",
    });
    expect(oneAndHalf.id).not.toBe(one.id);
    const base = {
      category_id: drinks.id,
      unit_id: piece.id,
      min_stock: 0,
      expiry_tracking: false,
      purchase_price: 10000,
      selling_price: 15000,
    };
    const add = (
      name: string,
      variant: string,
      barcode: string,
      categoryId = drinks.id,
    ) =>
      call("product.save", {
        ...base,
        name,
        variant,
        barcode,
        category_id: categoryId,
        opening_stock: {
          quantity: 5000,
          expiry_date: null,
          request_id: crypto.randomUUID(),
        },
      });
    const twoId = await add("pepsi", "2 L", "PEPSI-2L");
    const colaId = await add("Cola", "1 L", "COLA-1L");
    const otherPepsiId = await add("Pepsi", "1 L", "PEPSI-OTHER", other.id);
    const legacyId = await call("product.save", {
      ...base,
      name: "Old Cola 500 ml",
      barcode: "LEGACY-COLA",
      category_id: other.id,
    });
    const counts = () =>
      ["products", "product_batches", "product_families"].map(
        (table) =>
          (
            db!.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as {
              n: number;
            }
          ).n,
      );
    const beforeDuplicate = counts();
    await expect(add("pepsi", "1.5 l", "DUPLICATE-SUBTYPE")).rejects.toThrow();
    expect(counts()).toEqual(beforeDuplicate);
    products = (await call("catalog")).products;
    expect(
      products.find((product: any) => product.id === twoId).family_id,
    ).toBe(one.family_id);
    expect(
      products.find((product: any) => product.id === colaId).family_id,
    ).not.toBe(one.family_id);
    expect(
      products.find((product: any) => product.id === otherPepsiId).family_id,
    ).not.toBe(one.family_id);
    const legacy = products.find((product: any) => product.id === legacyId);
    expect(legacy.name).toBe("Old Cola 500 ml");
    expect(legacy.family_id).toBeNull();
    expect(legacy.variant).toBe("");

    await page.reload();
    await page.getByRole("button", { name: "Products", exact: true }).click();
    await page
      .getByLabel("Filter category", { exact: true })
      .selectOption(String(drinks.id));
    await page
      .getByLabel("Filter product", { exact: true })
      .selectOption(String(one.family_id));
    await expect(page.locator("tbody tr")).toHaveCount(3);
    await expect(page.locator("tbody")).toContainText("Pepsi · 1 L");
    await expect(page.locator("tbody")).toContainText("Pepsi · 1.5 L");
    await expect(page.locator("tbody")).toContainText("Pepsi · 2 L");
    await expect(page.locator("tbody")).not.toContainText("Cola · 1 L");
    mkdirSync("output", { recursive: true });
    await page.screenshot({
      path: "output/product-variants.png",
      fullPage: true,
    });
    await page
      .getByLabel("Filter category", { exact: true })
      .selectOption(String(other.id));
    await expect(
      page.getByLabel("Filter product", { exact: true }),
    ).toHaveValue("");
    await page
      .getByLabel("Filter product", { exact: true })
      .selectOption(
        String(
          products.find((product: any) => product.id === otherPepsiId)
            .family_id,
        ),
      );
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.locator("tbody")).toContainText("PEPSI-OTHER");

    await call("cash.open", { opening: 100000 });
    await page
      .getByRole("button", { name: "POS / New Sale", exact: true })
      .click();
    await page.getByRole("button", { name: "Drinks", exact: true }).click();
    await page
      .getByLabel("Filter product family", { exact: true })
      .selectOption(String(one.family_id));
    await expect(page.locator(".pos-product")).toHaveCount(3);
    expect(
      new Set(await page.locator(".pos-product-copy b").allTextContents()),
    ).toEqual(new Set(["Pepsi · 1 L", "Pepsi · 1.5 L", "Pepsi · 2 L"]));
    const scan = page.getByLabel("Scan barcode or search products");
    await scan.fill("PEPSI-15L");
    await scan.press("Enter");
    await expect(
      page.getByLabel("Quantity for Pepsi · 1.5 L", { exact: true }),
    ).toHaveValue("1");
    await expect(page.locator(".grand-total")).toContainText("220.00");
    await page
      .getByRole("button", { name: "Exact amount", exact: true })
      .click();
    await page.getByRole("button", { name: "Complete sale" }).click();
    const completed = page.getByRole("dialog", {
      name: "Sale completed",
      exact: true,
    });
    await expect(completed).toBeVisible();
    const sale = await call("sale.detail", (await call("sales"))[0].id);
    expect(sale).toMatchObject({ total: 22000, cost: 15000 });
    expect(sale.items[0]).toMatchObject({
      product_id: oneAndHalf.id,
      product_name: "Pepsi · 1.5 L",
      quantity: 1000,
    });
    products = (await call("catalog")).products;
    expect(
      products.find((product: any) => product.id === oneAndHalf.id).stock,
    ).toBe(7000);
    expect(products.find((product: any) => product.id === one.id).stock).toBe(
      10000,
    );
    await call("return.complete", {
      sale_id: sale.id,
      items: [
        { sale_item_id: sale.items[0].id, quantity: 1000, restock: true },
      ],
      payment_method: "Cash",
      reason: "Unopened bottle returned",
    });
    const returned = (await call("sale.detail", sale.id)).returns[0];
    expect(returned).toMatchObject({ total: 22000, cost: 15000 });
    expect(
      (await call("catalog")).products.find(
        (product: any) => product.id === oneAndHalf.id,
      ).stock,
    ).toBe(8000);
    expect(
      (await call("catalog")).products.find(
        (product: any) => product.id === one.id,
      ).stock,
    ).toBe(10000);
    await completed.getByRole("button", { name: "Done", exact: true }).click();

    const exportFile = join(root, "variants.csv");
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    }, exportFile);
    await call("products.export");
    const [headers, ...rows] = parseCSV(readFileSync(exportFile, "utf8"));
    expect(headers).toContain("variant");
    const exported = rows.map((row) =>
      Object.fromEntries(headers.map((header, index) => [header, row[index]])),
    );
    expect(
      exported.find((product) => product.barcode === "PEPSI-15L"),
    ).toMatchObject({ name: "Pepsi", variant: "1.5 L", unit: "Piece" });
    const importFile = async (file: string) => {
      await app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [path],
        });
      }, file);
      return call("products.import");
    };
    await importFile(exportFile);
    expect(
      (await call("catalog")).products.find(
        (product: any) => product.id === oneAndHalf.id,
      ),
    ).toMatchObject({
      family_id: one.family_id,
      variant: "1.5 L",
      stock: 8000,
      selling_price: 22000,
    });
    const legacyCsv = join(root, "legacy-update.csv");
    writeFileSync(
      legacyCsv,
      `name,barcode,category,unit,purchase_price,selling_price\nPepsi · 1.5 L,PEPSI-15L,${drinks.name},Piece,150,225\n`,
    );
    await importFile(legacyCsv);
    expect(
      (await call("catalog")).products.find(
        (product: any) => product.id === oneAndHalf.id,
      ),
    ).toMatchObject({
      name: "Pepsi · 1.5 L",
      family_id: one.family_id,
      family_name: "Pepsi",
      variant: "1.5 L",
      stock: 8000,
      selling_price: 22500,
    });
    const ungroupCsv = join(root, "explicit-ungroup.csv");
    writeFileSync(
      ungroupCsv,
      `name,variant,barcode,category,unit,purchase_price,selling_price\nUngrouped Cola 1 L,,COLA-1L,${drinks.name},Piece,100,150\n`,
    );
    await importFile(ungroupCsv);
    expect(
      (await call("catalog")).products.find(
        (product: any) => product.id === colaId,
      ),
    ).toMatchObject({
      name: "Ungrouped Cola 1 L",
      family_id: null,
      variant: "",
      stock: 5000,
    });
    expect(db.pragma("foreign_key_check")).toEqual([]);
  } finally {
    db?.close();
    await app.close();
  }
});

test("a genuine version-8 catalog migrates without guessing families or changing stock", async () => {
  test.setTimeout(120000);
  const root = mkdtempSync(join(tmpdir(), "saleem-variant-v8-"));
  const env = environment(root);
  let app = await electron.launch({ args: [appEntry()], env });
  let appClosed = false;
  let db: Database.Database | undefined;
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
      password: "owner-password-123",
    });
    const oldId = await call("product.save", {
      name: "Legacy Rice 1 kg",
      barcode: "V8-RICE",
      category_id: 2,
      unit_id: 4,
      purchase_price: 10000,
      selling_price: 15000,
      min_stock: 0,
      expiry_tracking: true,
      opening_stock: {
        quantity: 2500,
        expiry_date: "2099-12-31",
        request_id: crypto.randomUUID(),
      },
    });
    const before = (await call("catalog")).products.find(
      (product: any) => product.id === oldId,
    );
    await app.close();
    appClosed = true;
    db = new Database(join(root, "database", "saleem_store.db"));
    db.exec(`
      DROP TRIGGER guard_product_family_insert;
      DROP TRIGGER guard_product_family_update;
      DROP TRIGGER guard_product_family_category_update;
      DROP INDEX idx_product_families_category_name;
      DROP INDEX idx_products_family_variant;
      ALTER TABLE products DROP COLUMN family_id;
      ALTER TABLE products DROP COLUMN variant;
      DROP TABLE product_families;
      DELETE FROM schema_migrations WHERE version>=9;
    `);
    expect(
      (
        db
          .prepare("SELECT MAX(version) AS version FROM schema_migrations")
          .get() as { version: number }
      ).version,
    ).toBe(8);
    db.close();
    db = undefined;
    app = await electron.launch({ args: [appEntry()], env });
    appClosed = false;
    page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await call("login", { username: "owner", password: "owner-password-123" });
    const migrated = (await call("catalog")).products.find(
      (product: any) => product.id === oldId,
    );
    expect(migrated).toMatchObject({
      id: before.id,
      name: before.name,
      barcode: before.barcode,
      category_id: before.category_id,
      unit_id: before.unit_id,
      stock: 2500,
      sellable_stock: 2500,
      purchase_price: 10000,
      selling_price: 15000,
      family_id: null,
      variant: "",
      next_expiry: "2099-12-31",
    });
    db = new Database(join(root, "database", "saleem_store.db"));
    expect(
      (
        db
          .prepare("SELECT MAX(version) AS version FROM schema_migrations")
          .get() as { version: number }
      ).version,
    ).toBe(DATABASE_VERSION);
    expect(
      (
        db.prepare("SELECT COUNT(*) AS n FROM product_families").get() as {
          n: number;
        }
      ).n,
    ).toBe(0);
    expect(
      db
        .prepare(
          "SELECT remaining,cost_remaining,expiry_date FROM product_batches WHERE product_id=?",
        )
        .get(oldId),
    ).toEqual({
      remaining: 2500,
      cost_remaining: 25000,
      expiry_date: "2099-12-31",
    });
    expect(db.pragma("foreign_key_check")).toEqual([]);
  } finally {
    db?.close();
    if (!appClosed) await app.close();
  }
});
