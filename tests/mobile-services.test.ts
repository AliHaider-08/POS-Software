import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { resolve, sep } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, test } from "node:test";
import { openDatabase, type DB } from "../electron/database";
import { StoreService } from "../electron/service";
import { prepareMobileSale } from "../electron/mobile-services";
import { mobileServicePrice } from "../shared/mobile-services";
import { validateBackup } from "../electron/files";
import {
  accountStatement,
  accountStatementHTML,
} from "../electron/account-statement";

let db: DB;
let store: StoreService;

beforeEach(() => {
  db = openDatabase(":memory:");
  store = new StoreService(db);
  store.setup({
    name: "Mobile test",
    username: "mobile-test",
    password: "mobile test passphrase",
  });
});
afterEach(() => db.close());

function deletion(
  entity: "product" | "purchase" | "customer" | "supplier",
  id: number,
) {
  const preview = store.dispatch("delete.preview", { entity, id });
  return {
    id,
    request_id: randomUUID(),
    expected_fingerprint: preview.fingerprint,
    confirmation: "DELETE",
  };
}

function remove(
  entity: "product" | "purchase" | "customer" | "supplier",
  id: number,
) {
  return store.dispatch(`${entity}.delete`, deletion(entity, id));
}

function checkReferences() {
  assert.deepEqual(db.pragma("foreign_key_check"), []);
  assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
}

/** Make a genuine pre-delete schema fixture: required references, no snapshots. */
function preDeleteSchema(connection: DB) {
  const triggers = connection
    .prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger'")
    .all() as { name: string; sql: string }[];
  connection.pragma("foreign_keys = OFF");
  connection.transaction(() => {
    for (const t of triggers) connection.exec(`DROP TRIGGER "${t.name}"`);
    for (const [table, columns] of Object.entries({
      sales: ["customer_name"],
      purchases: ["supplier_name"],
      payments: ["party_name"],
      inventory_movements: ["product_name"],
      sale_items: ["product_reference", "category_reference", "category_name"],
    }))
      for (const column of columns)
        connection.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
    for (const [table, required] of Object.entries({
      products: null,
      customers: null,
      suppliers: null,
      purchases: "supplier_id",
      product_batches: "product_id",
      purchase_items: "product_id",
      sale_items: "product_id",
      inventory_movements: "product_id",
      mobile_purchase_items: "product_id",
      customer_credit_entries: "customer_id",
      khata_collections: "customer_id",
    })) {
      const definition = connection
        .prepare("SELECT sql FROM sqlite_master WHERE name=? AND type='table'")
        .get(table) as { sql: string };
      const indexes = connection
        .prepare(
          "SELECT sql FROM sqlite_master WHERE tbl_name=? AND type='index' AND sql IS NOT NULL",
        )
        .all(table) as { sql: string }[];
      let sql = definition.sql
        .replace(
          new RegExp(`CREATE TABLE "?${table}"?`, "i"),
          `CREATE TABLE ${table}_legacy`,
        )
        .replace("PRIMARY KEY AUTOINCREMENT", "PRIMARY KEY");
      if (required)
        sql = sql.replace(
          new RegExp(`\\b${required} INTEGER\\b`),
          `${required} INTEGER NOT NULL`,
        );
      connection.exec(
        `${sql}; INSERT INTO ${table}_legacy SELECT * FROM ${table}; DROP TABLE ${table}; ALTER TABLE ${table}_legacy RENAME TO ${table};`,
      );
      for (const index of indexes) connection.exec(index.sql);
    }
    for (const t of triggers)
      connection.exec(
        t.sql
          .replaceAll(
            "b.product_id IS NEW.product_id",
            "b.product_id=NEW.product_id",
          )
          .replaceAll(
            "i.product_id IS b.product_id",
            "i.product_id=b.product_id",
          ),
      );
    connection.exec("DELETE FROM schema_migrations WHERE version>=22");
  })();
  connection.pragma("foreign_keys = ON");
}

function product(overrides = {}) {
  return {
    name: "Easy Load",
    category_id: store.one(
      "SELECT id FROM categories WHERE name='Mobile Services'",
    ).id,
    unit_id: store.one("SELECT id FROM units WHERE name='Service'").id,
    purchase_price: 0,
    selling_price: 0,
    service_type: "easyload",
    service_variable_price: true,
    mobile_balance: 0,
    mobile_balance_expected: 0,
    mobile_balance_request_id: randomUUID(),
    mobile_purchase: { purchase_price: 1_000_000, selling_price: 1_030_000 },
    min_stock: 0,
    expiry_tracking: false,
    ...overrides,
  };
}

function wallet() {
  return store.one("SELECT * FROM mobile_wallets LIMIT 1");
}

function supplierPurchase(items: unknown[]) {
  const supplierId = store.dispatch("supplier.save", { name: "Load supplier" });
  const now = new Date();
  return {
    supplier_id: supplierId,
    date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`,
    paid: 0,
    payment_method: "Bank Transfer",
    request_id: randomUUID(),
    items,
  };
}

function mobilePurchaseLine(name = "Easy Load") {
  const {
    mobile_balance,
    mobile_balance_expected,
    mobile_balance_request_id,
    mobile_purchase,
    ...details
  } = product();
  return {
    product: {
      ...details,
      name,
      purchase_price: 1_000_000,
      selling_price: 1_030_000,
    },
    quantity: 1000,
    unit_cost: 1_000_000,
    service_value: 1_030_000,
    expiry_date: null,
  };
}

function physicalPurchaseLine() {
  return {
    product: {
      name: "Test groceries",
      category_id: store.one(
        "SELECT id FROM categories WHERE name='Other Products'",
      ).id,
      unit_id: store.one("SELECT id FROM units WHERE name='Piece'").id,
      purchase_price: 2_000,
      selling_price: 2_500,
      min_stock: 0,
      expiry_tracking: false,
    },
    quantity: 2000,
    unit_cost: 2_000,
    expiry_date: null,
  };
}

test("purchase and company selling totals are saved and credited exactly once", () => {
  const payload = product();
  const id = store.saveProduct(payload);
  assert.equal(wallet().balance, 1_030_000);
  assert.equal(wallet().cost_balance, 1_000_000);
  assert.equal(
    store.one("SELECT purchase_price FROM products WHERE id=?", id)
      .purchase_price,
    1_000_000,
  );
  assert.equal(
    store.one("SELECT selling_price FROM products WHERE id=?", id)
      .selling_price,
    1_030_000,
  );
  const entry = store.one(
    "SELECT * FROM mobile_wallet_movements WHERE kind='topup'",
  );
  assert.equal(entry.amount - entry.cost_change, 30_000);
  assert.equal(store.saveProduct(payload), id);
  assert.equal(wallet().balance, 1_030_000);
  assert.throws(
    () =>
      store.saveProduct({
        ...payload,
        mobile_purchase: {
          purchase_price: 1_000_000,
          selling_price: 1_050_000,
        },
      }),
    /already saved with different details/,
  );
});

test("editing prices preserves cost and further purchases use the combined actual cost", () => {
  const id = store.saveProduct(product());
  store.saveProduct(
    product({
      id,
      mobile_wallet_id: wallet().id,
      mobile_balance: 1_030_000,
      mobile_balance_expected: 1_030_000,
      mobile_purchase: { purchase_price: 0, selling_price: 0 },
    }),
  );
  assert.equal(wallet().cost_balance, 1_000_000);
  assert.equal(
    store.one("SELECT selling_price FROM products WHERE id=?", id)
      .selling_price,
    1_030_000,
  );
  store.saveProduct(
    product({
      id,
      mobile_wallet_id: wallet().id,
      mobile_balance: 1_030_000,
      mobile_balance_expected: 1_030_000,
      mobile_purchase: { purchase_price: 500_000, selling_price: 525_000 },
    }),
  );
  assert.equal(wallet().balance, 1_555_000);
  assert.equal(wallet().cost_balance, 1_500_000);
});

test("sale profit uses purchase cost, and a provider reversal restores that cost", () => {
  const id = store.saveProduct(product());
  const sale = store.completeSale({
    items: [
      {
        product_id: id,
        quantity: 1000,
        service_value: 103_000,
        unit_price: 103_000,
      },
    ],
    received: 103_000,
    payment_method: "Bank Transfer",
    request_id: randomUUID(),
  });
  assert.equal(sale.cost, 100_000);
  assert.equal(sale.total - sale.cost, 3_000);
  assert.equal(wallet().balance, 927_000);
  assert.equal(wallet().cost_balance, 900_000);
  store.completeReturn({
    sale_id: sale.id,
    items: [
      {
        sale_item_id: sale.items[0].id,
        quantity: 1000,
        restock: false,
        restore_mobile_balance: true,
      },
    ],
    payment_method: "Bank Transfer",
    reason: "Provider reversed this load",
  });
  assert.equal(wallet().balance, 1_030_000);
  assert.equal(wallet().cost_balance, 1_000_000);
});

test("Easy Load bills the entered amount and protects cashier price overrides", () => {
  const id = store.saveProduct(product());
  const service = store.one("SELECT * FROM products WHERE id=?", id);
  const line = { quantity: 1000, service_value: 10_000, unit_price: 10_000 };
  assert.equal(
    prepareMobileSale(store, service, line, new Map(), false).cost,
    9_709,
  );
  assert.throws(
    () =>
      prepareMobileSale(
        store,
        service,
        { ...line, unit_price: 10_500 },
        new Map(),
        false,
      ),
    /requires permission/,
  );
  assert.equal(mobileServicePrice({ selling_price: 0 }, 12_345), 12_345);
  assert.equal(
    mobileServicePrice(
      { service_type: "easyload", selling_price: 1_030_000 },
      1_001,
    ),
    1_001,
  );
});

test("fixed packages keep their package debit and selling price", () => {
  const id = store.saveProduct(
    product({
      name: "Weekly Package",
      service_type: "package",
      service_variable_price: false,
      service_debit: 50_000,
      selling_price: 55_000,
    }),
  );
  const service = store.one("SELECT * FROM products WHERE id=?", id);
  assert.equal(
    prepareMobileSale(
      store,
      service,
      { quantity: 1000, service_value: 50_000, unit_price: 55_000 },
      new Map(),
      false,
    ).service_value,
    50_000,
  );
});

test("stale balances and oversized purchases roll back all changes", () => {
  const id = store.saveProduct(product());
  assert.throws(() => store.saveProduct(product({ id })), /balance changed/);
  assert.equal(wallet().balance, 1_030_000);
  assert.throws(() =>
    store.saveProduct(
      product({
        id,
        mobile_balance: 1_030_000,
        mobile_balance_expected: 1_030_000,
        mobile_purchase: {
          purchase_price: 100_000_000_000,
          selling_price: 100_000_000_001,
        },
      }),
    ),
  );
  assert.equal(wallet().balance, 1_030_000);
  assert.equal(wallet().cost_balance, 1_000_000);
});

test("selling the complete balance leaves no cost or rounding residue", () => {
  const payload = product();
  const id = store.saveProduct(payload);
  store.completeSale({
    items: [
      {
        product_id: id,
        quantity: 1000,
        service_value: 1_030_000,
        unit_price: 1_030_000,
      },
    ],
    received: 1_030_000,
    payment_method: "Bank Transfer",
    request_id: randomUUID(),
  });
  assert.equal(wallet().balance, 0);
  assert.equal(wallet().cost_balance, 0);
  // Retrying a purchase after a sale must not replenish the spent balance.
  assert.equal(store.saveProduct(payload), id);
  assert.equal(wallet().balance, 0);
  assert.equal(wallet().cost_balance, 0);
});

test("invalid service details roll back the purchase and newly created wallet", () => {
  assert.throws(
    () =>
      store.saveProduct(
        product({
          service_type: "package",
          service_variable_price: false,
          service_debit: 0,
        }),
      ),
    /provider balance used/,
  );
  assert.equal(
    store.one("SELECT COUNT(*) AS count FROM mobile_wallets").count,
    0,
  );
  assert.equal(
    store.one("SELECT COUNT(*) AS count FROM mobile_wallet_movements").count,
    0,
  );
});

test("a balance correction and a purchase keep their costs separate", () => {
  const id = store.saveProduct(product());
  store.saveProduct(
    product({
      id,
      mobile_balance: 515_000,
      mobile_balance_expected: 1_030_000,
      mobile_purchase: { purchase_price: 100_000, selling_price: 110_000 },
    }),
  );
  assert.equal(wallet().balance, 625_000);
  assert.equal(wallet().cost_balance, 600_000);
  assert.deepEqual(
    store.all(
      "SELECT amount,cost_change FROM mobile_wallet_movements ORDER BY id DESC LIMIT 2",
    ),
    [
      { amount: 110_000, cost_change: 100_000 },
      { amount: -515_000, cost_change: -500_000 },
    ],
  );
});

test("provider balance purchases retain cost, bonus and retry protection", () => {
  const payload = {
    provider: "Test Provider",
    amount: 1_030_000,
    actual_cost: 1_000_000,
    request_id: randomUUID(),
  };
  const id = store.dispatch("mobile.wallet.create", payload);
  assert.equal(store.dispatch("mobile.wallet.create", payload), id);
  const topup = {
    wallet_id: id,
    amount: 515_000,
    actual_cost: 500_000,
    request_id: randomUUID(),
  };
  store.dispatch("mobile.wallet.topup", topup);
  store.dispatch("mobile.wallet.topup", topup);
  assert.equal(wallet().balance, 1_545_000);
  assert.equal(wallet().cost_balance, 1_500_000);
  assert.equal(
    store.dispatch("mobile.wallets").wallets[0].cost_balance,
    1_500_000,
  );
});

test("a paid load purchase requires a positive selling value", () => {
  assert.throws(
    () =>
      store.saveProduct(
        product({
          mobile_purchase: { purchase_price: 1_000_000, selling_price: 0 },
        }),
      ),
    /selling price greater than zero/,
  );
  assert.equal(
    store.one("SELECT COUNT(*) AS count FROM mobile_wallets").count,
    0,
  );
});

test("older purchase requests remain valid while existing forms are open", () => {
  const payload = product({
    mobile_purchase: { purchase_price: 1_000_000, bonus: 30_000 },
  });
  const id = store.saveProduct(payload);
  assert.equal(wallet().balance, 1_030_000);
  assert.equal(wallet().cost_balance, 1_000_000);
  assert.equal(store.saveProduct(payload), id);
  assert.equal(wallet().balance, 1_030_000);
});

test("supplier bill saves dues first and credits load only after Add to inventory", () => {
  const payload = {
    ...supplierPurchase([mobilePurchaseLine()]),
    paid: 200_000,
  };
  const saved = store.savePurchase(payload);
  assert.equal(saved.inventory_status, "pending");
  assert.equal(saved.total, 1_000_000);
  assert.equal(
    store.one("SELECT balance FROM suppliers WHERE id=?", payload.supplier_id)
      .balance,
    800_000,
  );
  assert.equal(store.one("SELECT COUNT(*) AS count FROM products").count, 0);
  assert.equal(
    store.one("SELECT COUNT(*) AS count FROM mobile_wallets").count,
    0,
  );
  assert.equal(store.one("SELECT COUNT(*) AS count FROM payments").count, 1);
  const received = store.stockPurchase(saved.id);
  assert.equal(received.inventory_status, "received");
  assert.equal(received.items[0].service_value, 1_030_000);
  assert.equal(wallet().balance, 1_030_000);
  assert.equal(wallet().cost_balance, 1_000_000);
  assert.equal(
    store.one("SELECT COUNT(*) AS count FROM product_batches").count,
    0,
  );
  assert.equal(
    store.dispatch("inventory").mobile_wallets[0].balance,
    1_030_000,
  );
  store.stockPurchase(saved.id);
  store.savePurchase(payload);
  assert.equal(wallet().balance, 1_030_000);
  assert.equal(
    store.one("SELECT balance FROM suppliers WHERE id=?", payload.supplier_id)
      .balance,
    800_000,
  );
  assert.equal(store.one("SELECT COUNT(*) AS count FROM payments").count, 1);
  const sale = store.completeSale({
    items: [
      {
        product_id: received.items[0].product_id,
        quantity: 1000,
        service_value: 103_000,
        unit_price: 103_000,
      },
    ],
    received: 103_000,
    payment_method: "Bank Transfer",
    request_id: randomUUID(),
  });
  assert.equal(sale.cost, 100_000);
  assert.equal(wallet().balance, 927_000);
});

test("mixed mobile and physical purchases retain bill order and stock only once", () => {
  const payload = supplierPurchase([
    mobilePurchaseLine(),
    physicalPurchaseLine(),
    mobilePurchaseLine("Other load"),
  ]);
  const saved = store.savePurchase(payload);
  const received = store.stockPurchase(saved.id);
  assert.deepEqual(
    received.items.map((item: { product: string }) => item.product),
    ["Easy Load", "Test groceries", "Other load"],
  );
  assert.deepEqual(
    received.items.map((item: { line_index: number }) => item.line_index),
    [0, 1, 2],
  );
  assert.equal(received.total, 2_004_000);
  assert.equal(wallet().balance, 2_060_000);
  assert.equal(
    store.one("SELECT remaining FROM product_batches").remaining,
    2000,
  );
  assert.equal(
    store.one("SELECT COUNT(*) AS count FROM mobile_purchase_items").count,
    2,
  );
  store.stockPurchase(saved.id);
  assert.equal(wallet().balance, 2_060_000);
  assert.equal(
    store.one("SELECT remaining FROM product_batches").remaining,
    2000,
  );
});

test("Receive stock supports mobile purchases and unchanged retries", () => {
  const payload = supplierPurchase([mobilePurchaseLine()]);
  const received = store.receiveStock(payload);
  const retry = store.receiveStock(payload);
  assert.deepEqual(retry.product_ids, received.product_ids);
  assert.equal(wallet().balance, 1_030_000);
  assert.equal(
    store.purchaseDetail(received.purchase_id).items[0].service_value,
    1_030_000,
  );
});

test("invalid mobile purchase lines cannot create supplier dues or stock", () => {
  const payload = supplierPurchase([
    { ...mobilePurchaseLine(), service_value: 0 },
  ]);
  assert.throws(
    () => store.savePurchase(payload),
    /load value greater than zero/,
  );
  assert.equal(store.one("SELECT COUNT(*) AS count FROM purchases").count, 0);
  assert.equal(
    store.one("SELECT balance FROM suppliers WHERE id=?", payload.supplier_id)
      .balance,
    0,
  );
  assert.throws(
    () =>
      store.savePurchase({
        ...payload,
        items: [{ ...mobilePurchaseLine(), quantity: 2000 }],
      }),
    /one service entry/,
  );
  assert.throws(
    () =>
      store.savePurchase({
        ...payload,
        items: [{ ...physicalPurchaseLine(), service_value: 100 }],
      }),
    /only be entered for a mobile service/,
  );
});

test("a mobile bill cannot credit load through product form balance fields", () => {
  const line = mobilePurchaseLine();
  const payload = supplierPurchase([
    { ...line, product: { ...line.product, mobile_balance: 1_030_000 } },
  ]);
  assert.throws(
    () => store.savePurchase(payload),
    /credited only when this bill is added to inventory/,
  );
  assert.equal(
    store.one("SELECT COUNT(*) AS count FROM mobile_wallets").count,
    0,
  );
});

test("version 20 backups remain valid and migrate physical bill line order", async () => {
  const line = physicalPurchaseLine();
  const id = store.saveProduct(line.product);
  store.completePurchase(
    supplierPurchase([
      { product_id: id, quantity: 1000, unit_cost: 2_000, expiry_date: null },
      { product_id: id, quantity: 2000, unit_cost: 2_100, expiry_date: null },
    ]),
  );
  const testRoot = resolve(".test-data");
  const folder = resolve(testRoot, `mobile-migration-${randomUUID()}`);
  assert.ok(folder.startsWith(testRoot + sep));
  mkdirSync(folder, { recursive: true });
  const filename = resolve(folder, "v20.db");
  try {
    await db.backup(filename);
    const legacy = new Database(filename);
    preDeleteSchema(legacy);
    legacy.exec(
      "DROP TABLE mobile_purchase_items; ALTER TABLE purchase_items DROP COLUMN line_index; DELETE FROM schema_migrations WHERE version>=21;",
    );
    legacy.close();
    validateBackup(filename);
    const migrated = openDatabase(filename);
    try {
      assert.deepEqual(
        migrated
          .prepare("SELECT line_index FROM purchase_items ORDER BY id")
          .all(),
        [{ line_index: 0 }, { line_index: 1 }],
      );
      assert.equal(
        migrated
          .prepare("SELECT MAX(version) AS version FROM schema_migrations")
          .get().version,
        22,
      );
    } finally {
      migrated.close();
    }
    validateBackup(filename);
  } finally {
    assert.ok(folder.startsWith(testRoot + sep));
    rmSync(folder, { recursive: true, force: true });
  }
});

test("dashboard total includes pending, received, cash and credit purchases across dates", () => {
  const first = supplierPurchase([physicalPurchaseLine()]);
  const today = store.one("SELECT date('now','localtime') AS date").date;
  const yesterday = store.one(
    "SELECT date('now','localtime','-1 day') AS date",
  ).date;
  const older = store.savePurchase({ ...first, date: yesterday });
  assert.equal(store.dashboard().purchases, 4_000);
  assert.equal(store.dashboard().purchases_today, 0);
  assert.equal(store.suppliers(first.supplier_id)[0].purchase_total, 4_000);
  const current = store.savePurchase({
    ...first,
    date: today,
    request_id: randomUUID(),
    paid: 1_000,
    payment_method: "Cash",
  });
  assert.equal(store.dashboard().purchases, 8_000);
  assert.equal(store.dashboard().purchases_today, 4_000);
  assert.equal(store.cashStatus().available, -1_000);
  store.stockPurchase(older.id);
  store.stockPurchase(current.id);
  assert.equal(store.dashboard().purchases, 8_000);
  assert.equal(store.suppliers(first.supplier_id)[0].purchase_total, 8_000);
});

test("cash sale works without a manual register and unchanged retries do not double count", () => {
  const received = store.receiveStock(
    supplierPurchase([physicalPurchaseLine()]),
  );
  const payload = {
    items: [
      {
        product_id: received.product_ids[0],
        quantity: 1000,
        unit_price: 2_500,
      },
    ],
    received: 3_000,
    payment_method: "Cash",
    request_id: randomUUID(),
  };
  const sale = store.completeSale(payload);
  assert.equal(sale.change_due, 500);
  assert.equal(store.cashStatus().available, 2_500);
  store.completeSale(payload);
  assert.equal(store.cashStatus().available, 2_500);
  assert.equal(store.cashStatus().received_today, 2_500);
  assert.equal(
    store.one("SELECT COUNT(*) AS count FROM cash_sessions").count,
    1,
  );
  assert.equal(
    store.one("SELECT COUNT(*) AS count FROM cash_movements").count,
    1,
  );
});

test("cash expenses, supplier payments, refunds and cash additions reconcile automatically", () => {
  const funding = {
    amount: 10_000,
    note: "Starting cash",
    request_id: randomUUID(),
  };
  store.dispatch("cash.add", funding);
  store.dispatch("cash.add", funding);
  const purchase = {
    ...supplierPurchase([physicalPurchaseLine()]),
    paid: 4_000,
    payment_method: "Cash",
  };
  const received = store.receiveStock(purchase);
  const sale = store.completeSale({
    items: [
      {
        product_id: received.product_ids[0],
        quantity: 1000,
        unit_price: 2_500,
      },
    ],
    received: 2_500,
    payment_method: "Cash",
    request_id: randomUUID(),
  });
  store.dispatch("expense.save", {
    category: "Transport",
    amount: 500,
    date: purchase.date,
    description: "Delivery",
    payment_method: "Cash",
  });
  store.completeReturn({
    sale_id: sale.id,
    items: [{ sale_item_id: sale.items[0].id, quantity: 1000, restock: false }],
    payment_method: "Cash",
    reason: "Customer returned purchase",
  });
  const withdrawal = {
    amount: 1_000,
    note: "Owner withdrawal",
    request_id: randomUUID(),
  };
  store.dispatch("cash.withdraw", withdrawal);
  store.dispatch("cash.withdraw", withdrawal);
  assert.equal(store.cashStatus().available, 4_500);
  assert.equal(store.cashStatus().received_today, 12_500);
  assert.equal(store.cashStatus().paid_today, 8_000);
  assert.throws(
    () => store.dispatch("cash.add", { ...funding, amount: 20_000 }),
    /different/,
  );
});

test("legacy counted cash carries forward once and previous records stay intact", () => {
  const legacyId = Number(
    store.run(
      "INSERT INTO cash_sessions(user_id,opening,closing,expected,difference,closed_at) VALUES(?,5000,6200,6000,200,datetime('now','localtime'))",
      store.user!.id,
    ).lastInsertRowid,
  );
  store.run(
    "INSERT INTO cash_movements(session_id,amount,type,reference,user_id) VALUES(?,1000,'sale','Old sale',?)",
    legacyId,
    store.user!.id,
  );
  assert.equal(store.cashStatus().available, 6_200);
  const added = { amount: 1_000, note: "New funds", request_id: randomUUID() };
  store.dispatch("cash.add", added);
  assert.equal(store.cashStatus().available, 7_200);
  assert.equal(
    store.one("SELECT opening FROM cash_sessions WHERE closed_at IS NULL")
      .opening,
    6_200,
  );
  const reloaded = new StoreService(db);
  reloaded.login({
    username: "mobile-test",
    password: "mobile test passphrase",
  });
  assert.equal(reloaded.cashStatus().available, 7_200);
  reloaded.dispatch("cash.add", added);
  assert.equal(reloaded.cashStatus().available, 7_200);
  assert.equal(
    store.one("SELECT COUNT(*) AS count FROM cash_sessions").count,
    2,
  );
  assert.equal(
    store.one("SELECT closing FROM cash_sessions WHERE id=?", legacyId).closing,
    6_200,
  );
  assert.equal(store.cashStatus().movements.length, 2);
});

test("noncash purchases do not create cash movements or an automatic cash account", () => {
  store.receiveStock({
    ...supplierPurchase([physicalPurchaseLine()]),
    paid: 4_000,
  });
  assert.equal(store.cashStatus().available, 0);
  assert.equal(
    store.one("SELECT COUNT(*) AS count FROM cash_sessions").count,
    0,
  );
});

test("failed cash writes roll back the automatic cash account and retry marker", () => {
  store.db.exec(
    "CREATE TRIGGER fail_cash BEFORE INSERT ON cash_movements BEGIN SELECT RAISE(ABORT,'Test cash failure'); END;",
  );
  assert.throws(
    () =>
      store.dispatch("cash.add", {
        amount: 1_000,
        note: "Test funds",
        request_id: randomUUID(),
      }),
    /Test cash failure/,
  );
  assert.equal(
    store.one("SELECT COUNT(*) AS count FROM cash_sessions").count,
    0,
  );
  assert.equal(
    store.one(
      "SELECT COUNT(*) AS count FROM operation_requests WHERE operation='cash_added'",
    ).count,
    0,
  );
});

test("cashiers take cash automatically while cash adjustments remain administrator-only", () => {
  const received = store.receiveStock(
    supplierPurchase([physicalPurchaseLine()]),
  );
  store.dispatch("user.save", {
    name: "Counter cashier",
    username: "cashier-test",
    password: "cashier test passphrase",
    role: "cashier",
  });
  store.login({
    username: "cashier-test",
    password: "cashier test passphrase",
  });
  store.dispatch("sale.complete", {
    items: [
      {
        product_id: received.product_ids[0],
        quantity: 1000,
        unit_price: 2_500,
      },
    ],
    received: 2_500,
    payment_method: "Cash",
    request_id: randomUUID(),
  });
  assert.equal(store.cashStatus().available, 2_500);
  assert.throws(
    () =>
      store.dispatch("cash.add", {
        amount: 100,
        note: "Restricted",
        request_id: randomUUID(),
      }),
    /Administrator permission/,
  );
  assert.throws(
    () =>
      store.dispatch("cash.withdraw", {
        amount: 100,
        note: "Restricted",
        request_id: randomUUID(),
      }),
    /Administrator permission/,
  );
});

test("an existing open cash account continues without resetting its opening balance", () => {
  const id = Number(
    store.run(
      "INSERT INTO cash_sessions(user_id,opening) VALUES(?,5000)",
      store.user!.id,
    ).lastInsertRowid,
  );
  store.run(
    "INSERT INTO cash_movements(session_id,amount,type,reference,user_id) VALUES(?,1000,'sale','Existing sale',?)",
    id,
    store.user!.id,
  );
  store.dispatch("cash.add", {
    amount: 1000,
    note: "New funds",
    request_id: randomUUID(),
  });
  assert.equal(store.cashStatus().available, 7000);
  assert.equal(
    store.one("SELECT COUNT(*) AS count FROM cash_sessions").count,
    1,
  );
  assert.equal(
    store.one("SELECT opening FROM cash_sessions WHERE id=?", id).opening,
    5000,
  );
});

test("product deletion removes the database row and barcode permanently and never reuses its ID", () => {
  const line = physicalPurchaseLine();
  const id = store.saveProduct({ ...line.product, barcode: "DELETE-001" });
  const payload = deletion("product", id);
  store.dispatch("product.delete", payload);
  store.dispatch("product.delete", payload);
  assert.equal(store.one("SELECT * FROM products WHERE id=?", id), undefined);
  assert.equal(
    store.one("SELECT * FROM barcodes WHERE code='DELETE-001'"),
    undefined,
  );
  const replacement = store.saveProduct({
    ...line.product,
    barcode: "DELETE-001",
  });
  assert.ok(replacement > id);
  assert.throws(() => store.saveProduct({ ...line.product, id }), /not found/);
  checkReferences();
});

test("deleting a sold-out product preserves invoices, reports, units and refund-only returns", () => {
  const request = supplierPurchase([physicalPurchaseLine()]);
  const received = store.receiveStock(request);
  const id = received.product_ids[0];
  const sale = store.completeSale({
    items: [{ product_id: id, quantity: 2000, unit_price: 2500 }],
    received: 5000,
    payment_method: "Cash",
    request_id: randomUUID(),
  });
  remove("product", id);
  const historical = store.saleDetail(sale.id);
  assert.equal(historical.items.length, 1);
  assert.equal(historical.items[0].unit, "Piece");
  assert.equal(historical.items[0].product_id, null);
  assert.equal(historical.items[0].product_name, "Test groceries");
  assert.equal(
    store.purchaseDetail(received.purchase_id).items[0].product,
    "Test groceries",
  );
  assert.equal(store.dashboard().top[0].revenue, 5000);
  const date = request.date;
  for (const type of ["product-sales", "category-sales", "cashier-sales"])
    assert.equal(store.report({ type, from: date, to: date })[0].revenue, 5000);
  assert.throws(
    () =>
      store.completeReturn({
        sale_id: sale.id,
        items: [
          { sale_item_id: sale.items[0].id, quantity: 1000, restock: true },
        ],
        payment_method: "Cash",
        reason: "Return deleted product",
      }),
    /permanently deleted/,
  );
  store.completeReturn({
    sale_id: sale.id,
    items: [{ sale_item_id: sale.items[0].id, quantity: 1000, restock: false }],
    payment_method: "Cash",
    reason: "Refund deleted product",
  });
  assert.equal(store.saleDetail(sale.id).items[0].returned, 1000);
  assert.equal(store.dashboard().top[0].revenue, 2500);
  assert.equal(
    store.report({ type: "product-sales", from: date, to: date })[0].revenue,
    2500,
  );
  assert.equal(
    store.one(
      "SELECT COUNT(*) AS n FROM product_batches WHERE product_id=?",
      id,
    ).n,
    0,
  );
  checkReferences();
});

test("deleting remaining product stock records a write-off and clears held carts", () => {
  const received = store.receiveStock(
    supplierPurchase([physicalPurchaseLine()]),
  );
  const id = received.product_ids[0];
  store.dispatch("held.save", {
    label: "Held test",
    items: [{ product_id: id, quantity: 1000, unit_price: 2500 }],
    discount: 0,
    customer_id: null,
    pay_later: false,
  });
  const preview = store.dispatch("delete.preview", { entity: "product", id });
  assert.ok(
    preview.details.some((text: string) => text.includes("stock loss")),
  );
  remove("product", id);
  assert.equal(
    store.one("SELECT SUM(remaining) AS n FROM product_batches").n,
    0,
  );
  assert.equal(
    store.one(
      "SELECT SUM(cost_change) AS n FROM inventory_movements WHERE type='adjustment'",
    ).n,
    -4000,
  );
  assert.equal(
    store.dispatch("inventory").movements[0].product,
    "Test groceries",
  );
  assert.equal(store.one("SELECT COUNT(*) AS n FROM held_sales").n, 0);
  assert.equal(store.purchaseDetail(received.purchase_id).total, 4000);
  assert.equal(store.dashboard().purchases, 4000);
  checkReferences();
});

test("product on a pending supplier bill cannot be deleted until that bill is resolved", () => {
  const line = physicalPurchaseLine();
  const id = store.saveProduct(line.product);
  const request = supplierPurchase([
    { product_id: id, quantity: 1000, unit_cost: 2000, expiry_date: null },
  ]);
  const purchase = store.savePurchase(request);
  const preview = store.dispatch("delete.preview", { entity: "product", id });
  assert.equal(preview.can_delete, false);
  assert.throws(() => remove("product", id), /awaiting inventory/);
  remove("purchase", purchase.id);
  remove("product", id);
  checkReferences();
});

test("settled customers and suppliers are deleted while bill and payment names remain searchable", () => {
  const request = { ...supplierPurchase([physicalPurchaseLine()]), paid: 4000 };
  const received = store.receiveStock(request);
  const customerId = store.dispatch("customer.save", { name: "Old customer" });
  const sale = store.completeSale({
    customer_id: customerId,
    items: [
      { product_id: received.product_ids[0], quantity: 1000, unit_price: 2500 },
    ],
    received: 2500,
    payment_method: "Cash",
    request_id: randomUUID(),
  });
  remove("customer", customerId);
  remove("supplier", request.supplier_id);
  assert.equal(
    store.one("SELECT * FROM customers WHERE id=?", customerId),
    undefined,
  );
  assert.equal(
    store.one("SELECT * FROM suppliers WHERE id=?", request.supplier_id),
    undefined,
  );
  assert.equal(store.saleDetail(sale.id).customer, "Old customer");
  assert.equal(
    store.purchaseDetail(received.purchase_id).supplier,
    "Load supplier",
  );
  assert.equal(
    store.dispatch("purchases.page", { search: "Load supplier" }).total,
    1,
  );
  assert.equal(
    store.dispatch("sales.page", { search: "Old customer" }).total,
    1,
  );
  assert.equal(
    store.report({
      type: "supplier-payments",
      from: request.date,
      to: request.date,
    })[0].name,
    "Load supplier",
  );
  assert.equal(
    store.report({
      type: "customer-payments",
      from: request.date,
      to: request.date,
    })[0].name,
    "Old customer",
  );
  assert.ok(
    store.dispatch("customer.save", { name: "New customer" }) > customerId,
  );
  assert.ok(
    store.dispatch("supplier.save", { name: "New supplier" }) >
      request.supplier_id,
  );
  checkReferences();
});

test("unpaid customer credit, supplier dues and linked loans prevent contact deletion", () => {
  const customerId = store.dispatch("customer.save", {
    name: "Credit customer",
    opening_balance: 1000,
  });
  assert.throws(
    () => remove("customer", customerId),
    /outstanding customer credit/,
  );
  const request = supplierPurchase([physicalPurchaseLine()]);
  store.savePurchase(request);
  assert.throws(() => remove("supplier", request.supplier_id), /supplier dues/);
  const borrower = store.dispatch("customer.save", { name: "Borrower" });
  store.dispatch("loan.create", {
    direction: "given",
    customer_id: borrower,
    name: "Borrower",
    amount: 1000,
    date: request.date,
    payment_method: "Bank Transfer",
    request_id: randomUUID(),
  });
  assert.throws(() => remove("customer", borrower), /unpaid linked loan/);
  checkReferences();
});

test("deleting a pending purchase reverses its payment and dues once and prevents request resurrection", () => {
  const request = {
    ...supplierPurchase([physicalPurchaseLine()]),
    paid: 1000,
    payment_method: "Cash",
  };
  const purchase = store.savePurchase(request);
  assert.equal(store.cashStatus().available, -1000);
  const payload = deletion("purchase", purchase.id);
  store.dispatch("purchase.delete", payload);
  store.dispatch("purchase.delete", payload);
  assert.equal(
    store.one("SELECT * FROM purchases WHERE id=?", purchase.id),
    undefined,
  );
  assert.equal(
    store.one("SELECT balance FROM suppliers WHERE id=?", request.supplier_id)
      .balance,
    0,
  );
  assert.equal(store.cashStatus().available, 0);
  assert.equal(store.dashboard().purchases, 0);
  assert.equal(store.one("SELECT COUNT(*) AS n FROM payments").n, 0);
  assert.throws(() => store.savePurchase(request), /permanently deleted/);
  assert.throws(() => store.receiveStock(request), /permanently deleted/);
  const next = store.savePurchase({ ...request, request_id: randomUUID() });
  assert.ok(next.id > purchase.id);
  assert.notEqual(next.invoice, purchase.invoice);
  checkReferences();
});

test("received unused purchase deletion reverses stock while keeping its product", () => {
  const request = supplierPurchase([physicalPurchaseLine()]);
  const received = store.receiveStock(request);
  remove("purchase", received.purchase_id);
  assert.equal(store.products().length, 1);
  assert.equal(store.products()[0].stock, 0);
  assert.equal(store.one("SELECT COUNT(*) AS n FROM product_batches").n, 0);
  assert.equal(store.dashboard().purchases, 0);
  assert.equal(store.suppliers(request.supplier_id)[0].balance, 0);
  checkReferences();
});

test("sale or adjustment activity blocks received purchase deletion without changing balances", () => {
  const request = supplierPurchase([physicalPurchaseLine()]);
  const received = store.receiveStock(request);
  store.completeSale({
    items: [
      { product_id: received.product_ids[0], quantity: 1000, unit_price: 2500 },
    ],
    received: 2500,
    payment_method: "Cash",
    request_id: randomUUID(),
  });
  assert.throws(
    () => remove("purchase", received.purchase_id),
    /stock records depend/,
  );
  assert.equal(store.dashboard().purchases, 4000);
  assert.equal(store.suppliers(request.supplier_id)[0].balance, 4000);
  assert.equal(store.products()[0].stock, 1000);
  checkReferences();
});

test("later supplier payments block purchase deletion if reversing credit would overpay the supplier", () => {
  const request = supplierPurchase([physicalPurchaseLine()]);
  const purchase = store.savePurchase(request);
  store.dispatch("payment.record", {
    kind: "supplier",
    party_id: request.supplier_id,
    amount: 1000,
    payment_method: "Bank Transfer",
    date: request.date,
    request_id: randomUUID(),
  });
  assert.throws(() => remove("purchase", purchase.id), /negative/);
  assert.equal(store.suppliers(request.supplier_id)[0].balance, 3000);
  checkReferences();
});

test("unused mobile purchase deletion reverses the wallet exactly once", () => {
  const request = supplierPurchase([mobilePurchaseLine()]);
  const received = store.receiveStock(request);
  const payload = deletion("purchase", received.purchase_id);
  store.dispatch("purchase.delete", payload);
  store.dispatch("purchase.delete", payload);
  assert.equal(wallet().balance, 0);
  assert.equal(wallet().cost_balance, 0);
  assert.equal(
    store.one(
      "SELECT SUM(amount) AS amount,SUM(cost_change) AS cost FROM mobile_wallet_movements",
    ).amount,
    0,
  );
  assert.equal(store.dashboard().purchases, 0);
  checkReferences();
});

test("spent mobile load prevents invoice deletion but product deletion keeps wallet and refunds usable", () => {
  const request = supplierPurchase([mobilePurchaseLine()]);
  const received = store.receiveStock(request);
  const id = received.product_ids[0];
  const sale = store.completeSale({
    items: [
      {
        product_id: id,
        quantity: 1000,
        service_value: 103000,
        unit_price: 103000,
      },
    ],
    received: 103000,
    payment_method: "Cash",
    request_id: randomUUID(),
  });
  assert.throws(
    () => remove("purchase", received.purchase_id),
    /mobile balance/,
  );
  const remaining = wallet().balance;
  remove("product", id);
  assert.equal(wallet().balance, remaining);
  store.completeReturn({
    sale_id: sale.id,
    items: [
      {
        sale_item_id: sale.items[0].id,
        quantity: 1000,
        restock: false,
        restore_mobile_balance: true,
      },
    ],
    payment_method: "Cash",
    reason: "Provider reversed load",
  });
  assert.equal(wallet().balance, 1030000);
  assert.equal(wallet().cost_balance, 1000000);
  checkReferences();
});

test("delete requires current preview, exact confirmation and administrator access", () => {
  const line = physicalPurchaseLine();
  const id = store.saveProduct(line.product);
  const stale = deletion("product", id);
  store.saveProduct({ ...line.product, id, selling_price: 2700 });
  assert.throws(() => store.dispatch("product.delete", stale), /changed/);
  assert.throws(() =>
    store.dispatch("product.delete", {
      ...deletion("product", id),
      confirmation: "yes",
    }),
  );
  store.dispatch("user.save", {
    name: "Deletion cashier",
    username: "delete-cashier",
    password: "cashier test passphrase",
    role: "cashier",
    active: true,
  });
  store.login({
    username: "delete-cashier",
    password: "cashier test passphrase",
  });
  for (const action of [
    "delete.preview",
    "product.delete",
    "purchase.delete",
    "customer.delete",
    "supplier.delete",
  ])
    assert.throws(
      () => store.dispatch(action, { entity: "product", id }),
      /permission|required|permitted/i,
    );
  assert.ok(store.one("SELECT id FROM products WHERE id=?", id));
});

test("deletion failures roll back stock, payments, dues and retry markers", () => {
  const request = {
    ...supplierPurchase([physicalPurchaseLine()]),
    paid: 1000,
    payment_method: "Cash",
  };
  const received = store.receiveStock(request);
  const payload = deletion("purchase", received.purchase_id);
  db.exec(
    "CREATE TRIGGER fail_deletion BEFORE DELETE ON purchases BEGIN SELECT RAISE(ABORT,'Test deletion failure'); END;",
  );
  assert.throws(
    () => store.dispatch("purchase.delete", payload),
    /Test deletion failure/,
  );
  assert.equal(store.products()[0].stock, 2000);
  assert.equal(store.cashStatus().available, -1000);
  assert.equal(store.suppliers(request.supplier_id)[0].balance, 3000);
  assert.equal(store.one("SELECT COUNT(*) AS n FROM payments").n, 1);
  assert.equal(
    store.one(
      "SELECT COUNT(*) AS n FROM operation_requests WHERE operation IN ('purchase_deleted','deleted_purchase')",
    ).n,
    0,
  );
  db.exec("DROP TRIGGER fail_deletion");
  store.dispatch("purchase.delete", payload);
  assert.equal(store.cashStatus().available, 0);
  checkReferences();
});

test("version 21 database upgrade preserves live bills, supports deletion and validates backups afterwards", async () => {
  const request = { ...supplierPurchase([physicalPurchaseLine()]), paid: 4000 };
  const received = store.receiveStock(request);
  const customer = store.dispatch("customer.save", {
    name: "Migration customer",
  });
  const sale = store.completeSale({
    customer_id: customer,
    items: [
      { product_id: received.product_ids[0], quantity: 2000, unit_price: 2500 },
    ],
    received: 5000,
    payment_method: "Cash",
    request_id: randomUUID(),
  });
  const testRoot = resolve(".test-data"),
    folder = resolve(testRoot, "delete-migration-" + randomUUID());
  assert.ok(folder.startsWith(testRoot + sep));
  mkdirSync(folder, { recursive: true });
  const filename = resolve(folder, "v21.db");
  try {
    await db.backup(filename);
    const legacy = new Database(filename);
    preDeleteSchema(legacy);
    legacy.close();
    validateBackup(filename);
    const upgraded = openDatabase(filename);
    try {
      const app = new StoreService(upgraded);
      app.login({
        username: "mobile-test",
        password: "mobile test passphrase",
      });
      assert.equal(
        app.saleDetail(sale.id).items[0].product_name,
        "Test groceries",
      );
      for (const [entity, id] of [
        ["product", received.product_ids[0]],
        ["customer", customer],
        ["supplier", request.supplier_id],
      ] as const) {
        const preview = app.dispatch("delete.preview", { entity, id });
        app.dispatch(entity + ".delete", {
          id,
          request_id: randomUUID(),
          expected_fingerprint: preview.fingerprint,
          confirmation: "DELETE",
        });
      }
      assert.equal(app.saleDetail(sale.id).customer, "Migration customer");
      assert.equal(
        app.purchaseDetail(received.purchase_id).supplier,
        "Load supplier",
      );
      assert.equal(app.saleDetail(sale.id).items[0].unit, "Piece");
      assert.deepEqual(upgraded.pragma("foreign_key_check"), []);
    } finally {
      upgraded.close();
    }
    validateBackup(filename);
    const reopened = openDatabase(filename);
    reopened.close();
  } finally {
    assert.ok(folder.startsWith(testRoot + sep));
    rmSync(folder, { recursive: true, force: true });
  }
});

test("deleting a canonical product removes its merged aliases without breaking history", () => {
  const received = store.receiveStock(
    supplierPurchase([physicalPurchaseLine()]),
  );
  const id = received.product_ids[0];
  const duplicate = Number(
    store.run(
      "INSERT INTO products(name,category_id,unit_id,purchase_price,selling_price,active) SELECT name,category_id,unit_id,purchase_price,selling_price,0 FROM products WHERE id=?",
      id,
    ).lastInsertRowid,
  );
  store.run(
    "INSERT INTO product_aliases(product_id,canonical_id) VALUES(?,?)",
    duplicate,
    id,
  );
  remove("product", id);
  assert.equal(store.one("SELECT COUNT(*) AS n FROM products").n, 0);
  assert.equal(store.one("SELECT COUNT(*) AS n FROM product_aliases").n, 0);
  assert.equal(
    store.purchaseDetail(received.purchase_id).items[0].product,
    "Test groceries",
  );
  checkReferences();
});

test("full supplier khata includes all dates, settled and pending bills, item details and later payments", () => {
  const supplier = store.dispatch("supplier.save", {
    name: "Full statement supplier",
    opening_balance: 10000,
    phone: "03001234567",
    address: "Market road",
  });
  const item = physicalPurchaseLine();
  const productId = store.saveProduct(item.product);
  const bill = (
    date: string,
    quantity: number,
    unit_cost: number,
    paid: number,
  ) =>
    store.savePurchase({
      supplier_id: supplier,
      date,
      paid,
      payment_method: "Bank Transfer",
      request_id: randomUUID(),
      reference: "Supplier reference <A>",
      items: [
        { product_id: productId, quantity, unit_cost, expiry_date: null },
      ],
    });
  const first = bill("2026-01-10", 2000, 2000, 1000);
  const second = bill(
    store.one("SELECT date('now','localtime') AS date").date,
    3000,
    2100,
    6300,
  );
  store.dispatch("payment.record", {
    kind: "supplier",
    party_id: supplier,
    amount: 7000,
    payment_method: "Bank Transfer",
    date: second.date,
    note: "Later instalment",
    request_id: randomUUID(),
  });
  store.savePurchase(supplierPurchase([physicalPurchaseLine()]));
  const statement = accountStatement(store, { kind: "supplier", id: supplier });
  assert.equal(statement.bills.length, 2);
  assert.equal(statement.bills[0].invoice, first.invoice);
  assert.equal(statement.bills[1].inventory_status, "pending");
  assert.equal(statement.bills[0].items[0].product, "Test groceries");
  assert.equal(statement.totals.bills, 10300);
  assert.equal(statement.totals.paid_at_bill, 7300);
  assert.equal(statement.totals.received, 14300);
  assert.equal(statement.totals.balance, 6000);
  assert.equal(statement.totals.ledger_balance, 6000);
  const html = accountStatementHTML(statement);
  for (const text of [
    "Full account statement",
    "Market road",
    "Test groceries",
    first.invoice,
    second.invoice,
    "Later instalment",
    "Supplier reference &lt;A&gt;",
    "PKR 60.00",
  ])
    assert.ok(html.includes(text), text);
  assert.ok(!html.includes("Customer khata"));
});

test("full customer khata reconciles split collections, loans, manual credit, initial payments and refunds exactly once", () => {
  const date = store.one("SELECT date('now','localtime') AS date").date;
  const customer = store.dispatch("customer.save", {
    name: "Complete customer",
    opening_balance: 1000,
    opening_balance_date: "2026-01-01",
  });
  const line = physicalPurchaseLine();
  line.quantity = 10000;
  const received = store.receiveStock(supplierPurchase([line]));
  const productId = received.product_ids[0];
  const sale = store.completeSale({
    customer_id: customer,
    items: [{ product_id: productId, quantity: 2000, unit_price: 2500 }],
    received: 1000,
    payment_method: "Cash",
    request_id: randomUUID(),
  });
  store.run(
    "UPDATE sales SET created_at='2026-01-10 10:00:00' WHERE id=?",
    sale.id,
  );
  store.run(
    "UPDATE payments SET created_at='2026-01-10 10:00:00' WHERE sale_id=?",
    sale.id,
  );
  store.dispatch("khata.entry", {
    customer_id: customer,
    amount: 500,
    date,
    description: "Older purchase details",
    request_id: randomUUID(),
  });
  const loan = store.dispatch("loan.create", {
    direction: "given",
    customer_id: customer,
    name: "Complete customer",
    amount: 3000,
    date,
    payment_method: "Bank Transfer",
    note: "Linked advance",
    request_id: randomUUID(),
  });
  store.dispatch("payment.record", {
    kind: "customer",
    party_id: customer,
    amount: 500,
    date,
    payment_method: "Cash",
    note: "Partial store payment",
    request_id: randomUUID(),
  });
  store.dispatch("loan.repay", {
    loan_id: loan,
    amount: 300,
    date,
    payment_method: "Cash",
    note: "Direct loan instalment",
    request_id: randomUUID(),
  });
  store.dispatch("khata.collect", {
    customer_id: customer,
    amount: 6000,
    date,
    payment_method: "Bank Transfer",
    note: "Combined collection",
    request_id: randomUUID(),
  });
  store.completeReturn({
    sale_id: sale.id,
    items: [{ sale_item_id: sale.items[0].id, quantity: 1000, restock: false }],
    payment_method: "Cash",
    reason: "Paid item returned",
  });
  const creditSale = store.completeSale({
    customer_id: customer,
    items: [{ product_id: productId, quantity: 1000, unit_price: 2500 }],
    received: 0,
    payment_method: "Cash",
    request_id: randomUUID(),
  });
  store.completeReturn({
    sale_id: creditSale.id,
    items: [
      { sale_item_id: creditSale.items[0].id, quantity: 1000, restock: false },
    ],
    payment_method: "Cash",
    reason: "Credit item returned",
  });
  const statement = accountStatement(store, { kind: "customer", id: customer });
  assert.equal(statement.bills.length, 2);
  assert.equal(statement.totals.bills, 7500);
  assert.equal(statement.totals.paid_at_bill, 1000);
  assert.equal(statement.totals.received, 7800);
  assert.equal(statement.totals.returns, 5000);
  assert.equal(statement.totals.refunded, 2500);
  assert.equal(statement.totals.store_balance, 0);
  assert.equal(statement.totals.loan_balance, 1700);
  assert.equal(statement.totals.balance, 1700);
  assert.equal(statement.totals.ledger_balance, 1700);
  assert.equal(
    statement.payments.filter((p) => p.type === "Khata collection").length,
    1,
  );
  assert.equal(
    statement.ledger
      .filter((e) => e.type === "Collection")
      .reduce((n, e) => n + e.credit, 0),
    6000,
  );
  assert.equal(statement.loans[0].repayments.length, 2);
  const html = accountStatementHTML(statement);
  for (const text of [
    "Older purchase details",
    "Partial store payment",
    "Direct loan instalment",
    "Combined collection",
    "Linked advance",
    "Paid item returned",
    "Credit item returned",
    sale.invoice,
    creditSale.invoice,
    "PKR 17.00",
  ])
    assert.ok(html.includes(text), text);
  assert.ok(!html.includes("Account difference:"));
  assert.ok(!html.includes("Purchase price"));
});

test("full khata preserves sold product snapshots and includes mobile load on supplier bills", () => {
  const request = { ...supplierPurchase([physicalPurchaseLine()]), paid: 4000 };
  const received = store.receiveStock(request);
  const customer = store.dispatch("customer.save", {
    name: "History customer",
  });
  const sale = store.completeSale({
    customer_id: customer,
    items: [
      { product_id: received.product_ids[0], quantity: 2000, unit_price: 2500 },
    ],
    received: 5000,
    payment_method: "Cash",
    request_id: randomUUID(),
  });
  remove("product", received.product_ids[0]);
  const historical = accountStatement(store, {
    kind: "customer",
    id: customer,
  });
  assert.equal(historical.bills[0].items[0].product_id, null);
  assert.equal(historical.bills[0].items[0].unit, "Piece");
  assert.ok(accountStatementHTML(historical).includes(sale.invoice));
  const mobile = store.savePurchase({
    ...request,
    request_id: randomUUID(),
    paid: 0,
    items: [mobilePurchaseLine()],
  });
  const supplier = accountStatement(store, {
    kind: "supplier",
    id: request.supplier_id,
  });
  assert.equal(
    supplier.bills.find((b) => b.id === mobile.id).items[0].service_value,
    1030000,
  );
  assert.ok(accountStatementHTML(supplier).includes("PKR 10,300.00 load"));
  assert.equal(supplier.totals.ledger_balance, supplier.totals.balance);
});

test("full statements are not capped by screen pagination and include inactive or settled account history", () => {
  const supplier = store.dispatch("supplier.save", { name: "Long history" });
  const item = physicalPurchaseLine();
  const productId = store.saveProduct(item.product);
  const date = store.one("SELECT date('now','localtime') AS date").date;
  for (let i = 0; i < 71; i++)
    store.savePurchase({
      supplier_id: supplier,
      date,
      paid: 0,
      payment_method: "Bank Transfer",
      request_id: randomUUID(),
      reference: "History bill " + (i + 1),
      items: [
        {
          product_id: productId,
          quantity: 1000,
          unit_cost: 2000,
          expiry_date: null,
        },
      ],
    });
  const statement = accountStatement(store, { kind: "supplier", id: supplier });
  assert.equal(statement.bills.length, 71);
  assert.equal(statement.ledger.length, 72);
  assert.equal(statement.totals.balance, 142000);
  assert.equal(statement.totals.ledger_balance, 142000);
  assert.ok(accountStatementHTML(statement).includes("History bill 71"));
});

test("statements escape Unicode contact names and notes, omit unrelated parties, and do not change saved balances", () => {
  const id = store.dispatch("customer.save", {
    name: "علی احمد / राहुल <script>alert(1)</script>",
    phone: "03001112222",
    address: "Shop <A> & street",
  });
  const other = store.dispatch("customer.save", {
    name: "PRIVATE OTHER CUSTOMER",
    opening_balance: 123456,
  });
  const before = store.one("SELECT COUNT(*) AS n FROM audit_logs").n;
  const statement = accountStatement(store, { kind: "customer", id });
  const html = accountStatementHTML(statement);
  assert.ok(
    html.includes("علی احمد / राहुल &lt;script&gt;alert(1)&lt;/script&gt;"),
  );
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("PRIVATE OTHER CUSTOMER"));
  assert.ok(!html.includes("monthly_income"));
  assert.equal(statement.bills.length, 0);
  assert.equal(statement.totals.balance, 0);
  assert.equal(statement.totals.ledger_balance, 0);
  assert.equal(
    store.one("SELECT balance FROM customers WHERE id=?", other).balance,
    123456,
  );
  assert.equal(store.one("SELECT COUNT(*) AS n FROM audit_logs").n, before);
});

test("full statement requests validate the account and require administrator permission", () => {
  assert.throws(
    () => accountStatement(store, { kind: "customer", id: 999999 }),
    /not found/,
  );
  assert.throws(
    () => accountStatement(store, { kind: "supplier", id: 999999 }),
    /not found/,
  );
  assert.throws(() => accountStatement(store, { kind: "other", id: 1 }));
  const id = store.dispatch("customer.save", { name: "Permission test" });
  store.dispatch("user.save", {
    name: "Export cashier",
    username: "export-cashier",
    password: "cashier test passphrase",
    role: "cashier",
    active: true,
  });
  store.login({
    username: "export-cashier",
    password: "cashier test passphrase",
  });
  assert.throws(
    () => accountStatement(store, { kind: "customer", id }),
    /Administrator permission/,
  );
});
