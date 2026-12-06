import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../electron/database";
import { StoreService, verifyPassword } from "../electron/service";
import { receiptHTML } from "../electron/files";

const stores: StoreService[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) if (s.db.open) s.db.close();
});
function store(filename = ":memory:") {
  const s = new StoreService(openDatabase(filename));
  stores.push(s);
  return s;
}
const account = (business_name = "Alpha Mart") => ({
  business_name,
  name: "Owner",
  username: "owner",
  password: "owner-password",
  confirm_password: "owner-password",
  phone: "03001234567",
  address: "Main market",
});

describe("independent client onboarding", () => {
  it("starts without demo business records and registration creates only the requested owner", () => {
    const s = store();
    const metadata = new Set([
      "schema_migrations",
      "roles",
      "units",
      "categories",
      "settings",
      "users",
      "audit_logs",
      "auth_throttles",
    ]);
    const businessTables = s
      .all(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      )
      .map((row) => row.name)
      .filter((name) => !metadata.has(name));
    const assertEmptyBusiness = () => {
      for (const name of businessTables)
        expect(s.one(`SELECT COUNT(*) AS n FROM "${name}"`).n, name).toBe(0);
    };
    expect(s.one("SELECT COUNT(*) AS n FROM users").n).toBe(0);
    assertEmptyBusiness();
    s.dispatch("setup", {
      business_name: "Fresh client store",
      name: "Client Owner",
      username: "client_owner",
      password: "client-owner-password",
      confirm_password: "client-owner-password",
    });
    assertEmptyBusiness();
    expect(s.all("SELECT username,name FROM users")).toEqual([
      { username: "client_owner", name: "Client Owner" },
    ]);
    expect(s.settings()).toMatchObject({
      business_name: "Fresh client store",
      phone: "",
      address: "",
      branding_mode: "client",
      backup_directory: "",
    });
    expect(s.all("SELECT id FROM categories").length).toBeGreaterThan(0);
    expect(s.all("SELECT id FROM units").length).toBeGreaterThan(0);
  });
  it("requires an owner account before any store operation and reveals no first-client branding", () => {
    const s = store();
    expect(s.status()).toEqual({
      initialized: false,
      user: null,
      business: null,
    });
    for (const action of [
      "catalog",
      "dashboard",
      "products",
      "purchases",
      "settings",
    ])
      expect(() => s.dispatch(action)).toThrow(/sign in/i);
  });
  it("creates the first owner and business atomically, with independent records for each client", () => {
    const a = store(),
      b = store();
    for (const [s, name] of [
      [a, "Alpha Mart"],
      [b, "Beta Store"],
    ] as const) {
      expect(s.dispatch("setup", account(name)).role).toBe("admin");
      expect(s.settings()).toMatchObject({
        business_name: name,
        phone: "03001234567",
        address: "Main market",
      });
      expect(
        verifyPassword(
          "owner-password",
          s.one("SELECT password_hash FROM users").password_hash,
        ),
      ).toBe(true);
      expect(s.products()).toEqual([]);
      expect(s.all("SELECT * FROM sales")).toEqual([]);
    }
    a.dispatch("supplier.save", { name: "Only Alpha" });
    expect(b.dispatch("suppliers")).toEqual([]);
    expect(b.status().business?.business_name).toBe("Beta Store");
  });
  it("rejects invalid registration without leaving a partial account or business", () => {
    const s = store(),
      before = s.settings();
    for (const payload of [
      { ...account(), confirm_password: "different-password" },
      { ...account(), business_name: " " },
      { ...account(), password: "short", confirm_password: "short" },
    ])
      expect(() => s.dispatch("setup", payload)).toThrow();
    expect(s.settings()).toEqual(before);
    expect(s.status().initialized).toBe(false);
    s.db.exec(
      "CREATE TRIGGER fail_owner BEFORE INSERT ON users BEGIN SELECT RAISE(ABORT,'test failure'); END;",
    );
    expect(() => s.dispatch("setup", account())).toThrow("test failure");
    expect(s.settings()).toEqual(before);
    expect(s.status().initialized).toBe(false);
  });
  it("cannot register over an existing client's owner, store or records", () => {
    const s = store();
    s.dispatch("setup", account("Saleem Super Store"));
    // Older installations have no branding marker, including stores whose
    // owners already customized the original business name.
    s.run("DELETE FROM settings WHERE key='branding_mode'");
    s.dispatch("supplier.save", { name: "Existing supplier" });
    s.dispatch("logout");
    expect(() => s.dispatch("setup", account("Replacement"))).toThrow(
      "already configured",
    );
    expect(s.status().business?.business_name).toBe("Saleem Super Store");
    expect(s.status().business?.legacy_branding).toBe(true);
    expect(s.one("SELECT COUNT(*) AS n FROM suppliers").n).toBe(1);
  });
  it("keeps setup completed across restart and accepts the same owner's login", () => {
    const filename = join(
      mkdtempSync(join(tmpdir(), "client-onboarding-")),
      "store.db",
    );
    const s = store(filename);
    s.dispatch("setup", account());
    s.db.close();
    const reopened = store(filename);
    expect(reopened.status()).toMatchObject({
      initialized: true,
      user: null,
      business: { business_name: "Alpha Mart" },
    });
    expect(reopened.dispatch("login", account()).role).toBe("admin");
    expect(() => reopened.dispatch("setup", account())).toThrow(
      "already configured",
    );
  });
  it("prints only the client's identity and does not invent the first client's phone or logo", () => {
    const s = store();
    s.dispatch("setup", { ...account(), phone: "" });
    const html = receiptHTML({
      settings: s.settings(),
      invoice: "TEST",
      created_at: "2026-12-05",
      cashier: "Owner",
      items: [],
      total: 0,
      paid: 0,
      payment_method: "Cash",
    });
    expect(html).toContain("Alpha Mart");
    expect(html).not.toContain("Saleem");
    expect(html).not.toContain("0345-9490213");
    expect(html).not.toContain(
      readFileSync("src/Images/LogoSaleem.png").toString("base64"),
    );
    s.run("DELETE FROM settings WHERE key='branding_mode'");
    const legacy = receiptHTML({
      settings: { ...s.settings(), business_name: "Existing renamed store" },
      invoice: "OLD",
      created_at: "2026-12-05",
      cashier: "Owner",
      items: [],
      total: 0,
      paid: 0,
      payment_method: "Cash",
    });
    expect(legacy).toContain(
      readFileSync("src/Images/LogoSaleem.png").toString("base64"),
    );
  });
});
