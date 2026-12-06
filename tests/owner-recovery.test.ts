import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StoreService } from "../electron/service";
import { openDatabase } from "../electron/database";
let s: StoreService;
afterEach(() => s?.db.close());
function setup(filename = ":memory:") {
  s = new StoreService(openDatabase(filename));
  s.dispatch("setup", {
    name: "Owner",
    username: "owner",
    password: "owner-password",
  });
}
const generate = () =>
  s.dispatch("recovery.generate", { administrator_password: "owner-password" })
    .code as string;
const recover = (code: string) =>
  s.dispatch("account.recover", {
    username: "OWNER",
    code,
    password: "new-owner-password",
    confirm_password: "new-owner-password",
  });
describe("owner recovery", () => {
  it("requires administrator verification and never returns the stored hash or writes the code to the audit", () => {
    setup();
    expect(() =>
      s.dispatch("recovery.generate", { administrator_password: "wrong" }),
    ).toThrow(/incorrect/);
    const code = generate();
    expect(code.replaceAll("-", "")).toHaveLength(64);
    const row = s.one("SELECT * FROM account_recovery_codes");
    expect(row.code_hash).not.toBe(code.replaceAll("-", "").toLowerCase());
    expect(JSON.stringify(s.dispatch("recovery.status"))).not.toContain(
      row.code_hash,
    );
    expect(JSON.stringify(s.dispatch("audit"))).not.toContain(code);
  });
  it("replaces old codes, consumes the new code once, preserves records and invalidates another session", () => {
    const filename = join(
      mkdtempSync(join(tmpdir(), "pos-owner-recovery-")),
      "store.db",
    );
    setup(filename);
    s.dispatch("customer.save", { name: "Preserved client" });
    const old = generate(),
      code = generate();
    const other = new StoreService(openDatabase(filename));
    try {
      other.dispatch("login", {
        username: "owner",
        password: "owner-password",
      });
      s.dispatch("logout");
      expect(() => recover(old)).toThrow(/Recovery details/);
      expect(recover(code)).toBe(true);
      expect(() => recover(code)).toThrow(/Recovery details/);
      expect(() => other.dispatch("customers")).toThrow();
      expect(() =>
        s.dispatch("login", { username: "owner", password: "owner-password" }),
      ).toThrow();
      s.dispatch("login", {
        username: "owner",
        password: "new-owner-password",
      });
      expect(s.dispatch("customers")[0].name).toBe("Preserved client");
      expect(s.dispatch("recovery.status").configured).toBe(false);
    } finally {
      other.db.close();
    }
  });
  it("persists recovery throttling across restart", () => {
    const filename = join(
      mkdtempSync(join(tmpdir(), "pos-owner-lockout-")),
      "store.db",
    );
    setup(filename);
    const code = generate();
    s.dispatch("logout");
    for (let i = 0; i < 5; i++) expect(() => recover("incorrect")).toThrow();
    s.db.close();
    s = new StoreService(openDatabase(filename));
    expect(() => recover(code)).toThrow(/temporarily locked/);
    expect(
      s.one("SELECT used_at FROM account_recovery_codes").used_at,
    ).toBeNull();
  });
  it("revokes recovery codes on password changes and disallows cashier recovery", () => {
    setup();
    const code = generate();
    s.dispatch("password.change", {
      current: "owner-password",
      password: "updated-owner-password",
    });
    s.dispatch("logout");
    expect(() => recover(code)).toThrow();
    s.dispatch("login", {
      username: "owner",
      password: "updated-owner-password",
    });
    s.dispatch("user.save", {
      name: "Cashier",
      username: "cashier",
      password: "cashier-password",
      role: "cashier",
    });
    s.dispatch("login", { username: "cashier", password: "cashier-password" });
    expect(() =>
      s.dispatch("recovery.generate", {
        administrator_password: "cashier-password",
      }),
    ).toThrow(/permission/);
  });
  it("rolls back recovery consumption and password changes when the audit cannot be saved", () => {
    setup();
    const code = generate();
    s.dispatch("logout");
    s.db.exec(
      "CREATE TRIGGER fail_recovery_audit BEFORE INSERT ON audit_logs WHEN NEW.action='owner_account_recovered' BEGIN SELECT RAISE(ABORT,'audit unavailable'); END",
    );
    expect(() => recover(code)).toThrow(/audit unavailable/);
    expect(
      s.one("SELECT used_at FROM account_recovery_codes").used_at,
    ).toBeNull();
    s.db.exec("DROP TRIGGER fail_recovery_audit");
    expect(recover(code)).toBe(true);
  });
});
