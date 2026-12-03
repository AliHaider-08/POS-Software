import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase, DATABASE_VERSION } from "../electron/database";
import { StoreService } from "../electron/service";
import { validateBackup } from "../electron/files";

describe("category subtype suggestions", () => {
  it("saves store-specific suggestions, preserves them on rename, and retains them after restart", () => {
    const filename = join(
      mkdtempSync(join(tmpdir(), "saleem-subtypes-")),
      "store.db",
    );
    let store = new StoreService(openDatabase(filename));
    try {
      store.dispatch("setup", {
        username: "owner",
        name: "Owner",
        password: "owner-password",
      });
      const drinks = store
        .dispatch("catalog")
        .categories.find((c: any) => c.name === "Drinks");
      expect(drinks.subtype_suggestions).toEqual(
        expect.arrayContaining(["1.5 L", "2 L", "500 mL", "Can"]),
      );
      store.dispatch("category.save", {
        id: drinks.id,
        name: "Drinks",
        subtype_suggestions: [" 750 mL ", "Can", "can"],
      });
      store.dispatch("category.save", { id: drinks.id, name: "Cold Drinks" });
      expect(() =>
        store.dispatch("category.save", {
          id: drinks.id,
          name: "Bad edit",
          subtype_suggestions: ["x".repeat(81)],
        }),
      ).toThrow();
      store.db.close();
      store = new StoreService(openDatabase(filename));
      const saved = store.one("SELECT * FROM categories WHERE id=?", drinks.id);
      expect(saved.name).toBe("Cold Drinks");
      expect(JSON.parse(saved.subtype_suggestions)).toEqual(["750 mL", "can"]);
    } finally {
      store.db.close();
    }
  });

  it("accepts a version 9 backup and upgrades categories without losing existing records", () => {
    const filename = join(
      mkdtempSync(join(tmpdir(), "saleem-subtypes-v9-")),
      "store.db",
    );
    let db = openDatabase(filename);
    new StoreService(db).dispatch("setup", {
      username: "owner",
      name: "Owner",
      password: "owner-password",
    });
    const before = db
      .prepare("SELECT id,name,active FROM categories ORDER BY id")
      .all();
    db.exec(
      "ALTER TABLE categories DROP COLUMN subtype_suggestions; DELETE FROM schema_migrations WHERE version>=10;",
    );
    db.close();
    expect(() => validateBackup(filename)).not.toThrow();
    db = openDatabase(filename);
    try {
      expect(
        db.prepare("SELECT id,name,active FROM categories ORDER BY id").all(),
      ).toEqual(before);
      expect(db.pragma("foreign_key_check")).toEqual([]);
      expect(
        (
          db
            .prepare("SELECT MAX(version) AS version FROM schema_migrations")
            .get() as any
        ).version,
      ).toBe(DATABASE_VERSION);
      const drinks = db
        .prepare(
          "SELECT subtype_suggestions FROM categories WHERE name='Drinks'",
        )
        .get() as any;
      expect(JSON.parse(drinks.subtype_suggestions)).toContain("1.5 L");
    } finally {
      db.close();
    }
  });

  it.each([false, true])(
    "upgrades version 10 with one Chicken category and preserves existing categories and settings (existing: %s)",
    (existingChicken) => {
      const filename = join(
        mkdtempSync(join(tmpdir(), "saleem-chicken-v10-")),
        "store.db",
      );
      let db = openDatabase(filename);
      const customSuggestions = JSON.stringify(["Store special", "750 g"]);
      db.prepare(
        "UPDATE categories SET subtype_suggestions=? WHERE name='Household Items'",
      ).run(customSuggestions);
      db.prepare("INSERT INTO settings(key,value) VALUES(?,?)").run(
        "migration_test_setting",
        JSON.stringify("keep this"),
      );
      if (existingChicken)
        db.prepare(
          "UPDATE categories SET name='chicken',active=0,subtype_suggestions=? WHERE name='Chicken'",
        ).run(customSuggestions);
      else db.prepare("DELETE FROM categories WHERE name='Chicken'").run();
      const before = db.prepare("SELECT * FROM categories ORDER BY id").all();
      const settings = db.prepare("SELECT * FROM settings ORDER BY key").all();
      db.prepare("DELETE FROM schema_migrations WHERE version=11").run();
      db.close();

      db = openDatabase(filename);
      try {
        for (const category of before as { id: number }[])
          expect(
            db.prepare("SELECT * FROM categories WHERE id=?").get(category.id),
          ).toEqual(category);
        expect(db.prepare("SELECT * FROM settings ORDER BY key").all()).toEqual(
          settings,
        );
        const chickens = db
          .prepare("SELECT * FROM categories WHERE name='Chicken'")
          .all() as {
          name: string;
          active: number;
          subtype_suggestions: string;
        }[];
        expect(chickens).toHaveLength(1);
        if (existingChicken) {
          expect(chickens[0].name).toBe("chicken");
          expect(chickens[0].active).toBe(0);
          expect(chickens[0].subtype_suggestions).toBe(customSuggestions);
        } else {
          expect(chickens[0].active).toBe(1);
          expect(JSON.parse(chickens[0].subtype_suggestions)).toContain(
            "Boneless",
          );
        }
        expect(db.pragma("foreign_key_check")).toEqual([]);
      } finally {
        db.close();
      }

      db = openDatabase(filename);
      try {
        expect(
          db
            .prepare(
              "SELECT COUNT(*) AS n FROM categories WHERE name='Chicken'",
            )
            .get(),
        ).toEqual({ n: 1 });
      } finally {
        db.close();
      }
    },
  );
});
