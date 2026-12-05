import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase, DATABASE_VERSION } from "../electron/database";
import { StoreService } from "../electron/service";
import { validateBackup } from "../electron/files";
import { categoryBrandDefaults } from "../shared/brands";

const drinkBrands = [
  "Pepsi",
  "Coca-Cola",
  "Fanta",
  "Sprite",
  "7 Up",
  "Next Cola",
];
const setup = (store: StoreService) =>
  store.dispatch("setup", {
    username: "owner",
    name: "Owner",
    password: "owner-password",
  });

describe("category company and brand suggestions", () => {
  it("offers Drinks defaults without creating products, brands, suppliers or stock", () => {
    const store = new StoreService(openDatabase(":memory:"));
    try {
      setup(store);
      const catalog = store.dispatch("catalog");
      const drinks = catalog.categories.find((c: any) => c.name === "Drinks");
      expect(drinks.brand_suggestions).toEqual(drinkBrands);
      expect(categoryBrandDefaults("  dRiNkS  ")).toEqual(drinkBrands);
      expect(categoryBrandDefaults("Personal Care")).toBeNull();
      expect(
        catalog.categories.find((c: any) => c.name === "Chicken")
          .brand_suggestions,
      ).toBeNull();
      for (const table of [
        "products",
        "brands",
        "suppliers",
        "product_batches",
      ])
        expect(store.one(`SELECT COUNT(*) AS n FROM ${table}`).n).toBe(0);
    } finally {
      store.db.close();
    }
  });

  it("persists added and removed suggestions without changing saved product brands", () => {
    const filename = join(
      mkdtempSync(join(tmpdir(), "saleem-category-brands-")),
      "store.db",
    );
    let store = new StoreService(openDatabase(filename));
    try {
      setup(store);
      const catalog = store.dispatch("catalog");
      const drinks = catalog.categories.find((c: any) => c.name === "Drinks");
      const piece = catalog.units.find((u: any) => u.name === "Piece");
      const productId = store.dispatch("product.save", {
        name: "Cola bottle",
        barcode: "COLA-SAVED",
        category_id: drinks.id,
        brand: "Pepsi",
        unit_id: piece.id,
        purchase_price: 10000,
        selling_price: 15000,
        min_stock: 0,
        expiry_tracking: false,
      });
      store.dispatch("category.save", {
        id: drinks.id,
        name: "Drinks",
        brand_suggestions: ["  Local Cola  ", "Next Cola", "next cola"],
      });
      let saved = store
        .dispatch("catalog")
        .categories.find((c: any) => c.id === drinks.id);
      expect(saved.brand_suggestions).toHaveLength(2);
      expect(
        saved.brand_suggestions.map((name: string) => name.toLowerCase()),
      ).toEqual(["local cola", "next cola"]);
      expect(saved.brand_suggestions).not.toContain("Pepsi");
      store.dispatch("category.save", { id: drinks.id, name: "Cold Drinks" });
      expect(
        store
          .dispatch("catalog")
          .categories.find((c: any) => c.id === drinks.id).brand_suggestions,
      ).toEqual(saved.brand_suggestions);
      expect(store.products().find((p) => p.id === productId)?.brand).toBe(
        "Pepsi",
      );
      expect(() =>
        store.dispatch("category.save", {
          id: drinks.id,
          name: "Cold Drinks",
          brand_suggestions: ["x".repeat(101)],
        }),
      ).toThrow();
      expect(() =>
        store.dispatch("category.save", {
          id: drinks.id,
          name: "Cold Drinks",
          brand_suggestions: Array.from(
            { length: 41 },
            (_, i) => `Company ${i}`,
          ),
        }),
      ).toThrow();
      store.db.close();
      store = new StoreService(openDatabase(filename));
      store.dispatch("login", {
        username: "owner",
        password: "owner-password",
      });
      expect(
        store
          .dispatch("catalog")
          .categories.find((c: any) => c.id === drinks.id).brand_suggestions,
      ).toEqual(saved.brand_suggestions);
      store.dispatch("category.save", {
        id: drinks.id,
        name: "Cold Drinks",
        brand_suggestions: [],
      });
      store.db.close();
      store = new StoreService(openDatabase(filename));
      store.dispatch("login", {
        username: "owner",
        password: "owner-password",
      });
      saved = store
        .dispatch("catalog")
        .categories.find((c: any) => c.id === drinks.id);
      expect(saved.brand_suggestions).toEqual([]);
      expect(store.products().find((p) => p.id === productId)?.brand).toBe(
        "Pepsi",
      );
      expect(store.one("SELECT COUNT(*) AS n FROM products").n).toBe(1);
    } finally {
      store.db.close();
    }
  });

  it("accepts a version 12 backup and upgrades suggestions while retaining store records", () => {
    const filename = join(
      mkdtempSync(join(tmpdir(), "saleem-brands-v12-")),
      "store.db",
    );
    let db = openDatabase(filename);
    const store = new StoreService(db);
    setup(store);
    const catalog = store.dispatch("catalog");
    const drinks = catalog.categories.find((c: any) => c.name === "Drinks");
    store.dispatch("product.save", {
      name: "Existing drink",
      category_id: drinks.id,
      brand: "Existing Company",
      unit_id: catalog.units[0].id,
      purchase_price: 100,
      selling_price: 200,
      min_stock: 0,
      expiry_tracking: false,
    });
    db.prepare(
      "UPDATE categories SET active=0,subtype_suggestions=? WHERE id=?",
    ).run(JSON.stringify(["Store bottle"]), drinks.id);
    const products = db.prepare("SELECT * FROM products ORDER BY id").all();
    const brands = db.prepare("SELECT * FROM brands ORDER BY id").all();
    const categories = db
      .prepare(
        "SELECT id,name,active,subtype_suggestions FROM categories ORDER BY id",
      )
      .all();
    db.exec(
      "ALTER TABLE categories DROP COLUMN brand_suggestions; DELETE FROM schema_migrations WHERE version>=13;",
    );
    db.close();
    expect(() => validateBackup(filename)).not.toThrow();
    db = openDatabase(filename);
    try {
      expect(db.prepare("SELECT * FROM products ORDER BY id").all()).toEqual(
        products,
      );
      expect(db.prepare("SELECT * FROM brands ORDER BY id").all()).toEqual(
        brands,
      );
      expect(
        db
          .prepare(
            "SELECT id,name,active,subtype_suggestions FROM categories ORDER BY id",
          )
          .all(),
      ).toEqual(categories);
      expect(
        JSON.parse(
          (
            db
              .prepare("SELECT brand_suggestions FROM categories WHERE id=?")
              .get(drinks.id) as any
          ).brand_suggestions,
        ),
      ).toEqual(drinkBrands);
      expect(
        db
          .prepare("SELECT MAX(version) AS version FROM schema_migrations")
          .get(),
      ).toEqual({ version: DATABASE_VERSION });
      expect(db.pragma("foreign_key_check")).toEqual([]);
    } finally {
      db.close();
    }
  });
});
