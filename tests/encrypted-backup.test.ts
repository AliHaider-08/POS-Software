import { afterEach, describe, expect, it } from "vitest";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, basename, dirname } from "node:path";
import { tmpdir } from "node:os";
import {
  createBackupProtection,
  encryptSnapshot,
  decryptSnapshot,
} from "../electron/encrypted-backup";
import {
  configureBackup,
  configureBackupProtection,
  createBackup,
  restoreBackup,
  runAutomaticBackup,
  withReadableBackup,
  validateBackup,
} from "../electron/files";
import { openDatabase } from "../electron/database";
import { StoreService } from "../electron/service";
let s: StoreService | undefined;
afterEach(() => s?.db.close());
describe("authenticated encrypted backups", () => {
  it("roundtrips with independent nonces, rejects wrong passwords and tampering, and preserves existing output files", async () => {
    const root = mkdtempSync(join(tmpdir(), "pos-crypto-")),
      input = join(root, "plain.db"),
      a = join(root, "a.posbak"),
      b = join(root, "b.posbak"),
      output = join(root, "decoded.db");
    const original = Buffer.from("private client records ".repeat(10000));
    writeFileSync(input, original);
    const pass = "a separate long backup passphrase",
      config = createBackupProtection(pass);
    expect(JSON.stringify(config)).not.toContain(pass);
    await encryptSnapshot(input, a, config);
    await encryptSnapshot(input, b, config);
    expect(readFileSync(a).equals(readFileSync(b))).toBe(false);
    expect(
      readFileSync(a).includes(Buffer.from("private client records")),
    ).toBe(false);
    await expect(decryptSnapshot(a, output, "incorrect")).rejects.toThrow(
      /passphrase/,
    );
    expect(existsSync(output)).toBe(false);
    const bytes = readFileSync(a);
    bytes[bytes.length - 20] ^= 1;
    const bad = join(root, "bad.posbak");
    writeFileSync(bad, bytes);
    await expect(decryptSnapshot(bad, output, pass)).rejects.toThrow();
    expect(existsSync(output)).toBe(false);
    writeFileSync(bad, readFileSync(a).subarray(0, 50));
    await expect(decryptSnapshot(bad, output, pass)).rejects.toThrow();
    await decryptSnapshot(a, output, pass);
    expect(readFileSync(output).equals(original)).toBe(true);
    await expect(decryptSnapshot(b, output, pass)).rejects.toThrow();
    expect(readFileSync(output).equals(original)).toBe(true);
  });
  it("encrypts automatic/manual snapshots and restores on an independent store without exposing the private key to renderer settings", async () => {
    const root = mkdtempSync(join(tmpdir(), "pos-encrypted-store-")),
      filename = join(root, "database", "store.db"),
      directory = join(root, "My Drive");
    s = new StoreService(openDatabase(filename));
    s.dispatch("setup", {
      name: "Owner",
      username: "owner",
      password: "owner-password",
    });
    s.dispatch("customer.save", { name: "Original record" });
    const pass = "original backup passphrase 123";
    const config = {
      mode: "enable",
      retention: 0,
      administrator_password: "owner-password",
      passphrase: pass,
      confirm_passphrase: pass,
    };
    expect(() =>
      configureBackupProtection(s!, {
        ...config,
        administrator_password: "incorrect",
      }),
    ).toThrow(/incorrect/);
    configureBackupProtection(s, config);
    expect(s.settings().backup_encryption_key).toBeUndefined();
    const saved = await configureBackup(s, filename, directory);
    expect(saved.endsWith(".posbak")).toBe(true);
    expect(readdirSync(directory)).toEqual([basename(saved)]);
    s.dispatch("customer.save", { name: "Later record" });
    await expect(
      withReadableBackup(saved, dirname(filename), "wrong", (file) =>
        restoreBackup(s!, filename, file),
      ),
    ).rejects.toThrow();
    expect(s.dispatch("customers")).toHaveLength(2);
    // Restore remains possible without the original machine's encryption settings.
    s.run("DELETE FROM settings WHERE key='backup_encryption_key'");
    await withReadableBackup(saved, dirname(filename), pass, async (file) => {
      expect(validateBackup(file)).toBe(true);
      await restoreBackup(s!, filename, file);
    });
    s.dispatch("login", { username: "owner", password: "owner-password" });
    expect(s.dispatch("customers")).toHaveLength(1);
    expect(
      readdirSync(dirname(filename)).some(
        (n) =>
          n.startsWith("decrypt-backup-") || n.startsWith("backup-plaintext-"),
      ),
    ).toBe(false);
  });
  it("prunes only tracked backups after a verified snapshot and leaves unknown files untouched", async () => {
    const root = mkdtempSync(join(tmpdir(), "pos-retention-")),
      filename = join(root, "database", "store.db"),
      directory = join(root, "copies");
    s = new StoreService(openDatabase(filename));
    s.dispatch("setup", {
      name: "Owner",
      username: "owner",
      password: "owner-password",
    });
    const first = await configureBackup(s, filename, directory);
    const unknown = join(directory, "saleem-backup-unknown.db");
    copyFileSync(first, unknown);
    const tracked = [];
    for (let i = 0; i < 32; i++) {
      const name = `saleem-backup-old-${String(i).padStart(3, "0")}.db`;
      tracked.push(join(directory, name));
      copyFileSync(first, tracked[i]);
      s.run(
        "INSERT INTO managed_backups(directory,filename,created_at) VALUES(?,?,?)",
        directory,
        name,
        `2024-01-01T00:00:${String(i).padStart(2, "0")}Z`,
      );
    }
    configureBackupProtection(s, {
      mode: "keep",
      retention: 30,
      administrator_password: "owner-password",
    });
    expect(tracked.filter(existsSync)).toHaveLength(32);
    const lastSuccess = s.settings().last_backup;
    s.db.exec(
      "CREATE TRIGGER unexpected_backup_trigger AFTER INSERT ON customers BEGIN SELECT 1; END",
    );
    await expect(createBackup(s, filename, directory)).rejects.toThrow(
      /integrity guards/,
    );
    expect(tracked.filter(existsSync)).toHaveLength(32);
    expect(s.settings().last_backup).toBe(lastSuccess);
    expect(readdirSync(directory).some((n) => n.endsWith(".partial"))).toBe(
      false,
    );
    s.db.exec("DROP TRIGGER unexpected_backup_trigger");
    const current = await createBackup(s, filename, directory);
    expect(existsSync(current)).toBe(true);
    expect(existsSync(unknown)).toBe(true);
    expect(tracked.filter(existsSync)).toHaveLength(28);
    expect(s.one("SELECT COUNT(*) AS n FROM managed_backups").n).toBe(30);
  });
  it("keeps older passphrases usable after rotation and encrypts signed-out automatic backups", async () => {
    const root = mkdtempSync(join(tmpdir(), "pos-key-rotation-")),
      filename = join(root, "database", "store.db"),
      directory = join(root, "copies");
    s = new StoreService(openDatabase(filename));
    s.dispatch("setup", {
      name: "Owner",
      username: "owner",
      password: "owner-password",
    });
    const protect = (passphrase: string) =>
      configureBackupProtection(s!, {
        mode: "enable",
        retention: 0,
        administrator_password: "owner-password",
        passphrase,
        confirm_passphrase: passphrase,
      });
    const firstPass = "first independent backup passphrase",
      secondPass = "second independent backup passphrase";
    protect(firstPass);
    const first = await configureBackup(s, filename, directory);
    protect(secondPass);
    s.run(
      "UPDATE settings SET value=? WHERE key='last_backup'",
      JSON.stringify("invalid"),
    );
    s.dispatch("logout");
    const automatic = await runAutomaticBackup(s, filename);
    expect(automatic?.endsWith(".posbak")).toBe(true);
    await expect(
      withReadableBackup(first, dirname(filename), secondPass, validateBackup),
    ).rejects.toThrow();
    await expect(
      withReadableBackup(first, dirname(filename), firstPass, validateBackup),
    ).resolves.toBe(true);
    await expect(
      withReadableBackup(
        automatic!,
        dirname(filename),
        secondPass,
        validateBackup,
      ),
    ).resolves.toBe(true);
    s.dispatch("login", { username: "owner", password: "owner-password" });
    configureBackupProtection(s, {
      mode: "off",
      retention: 0,
      administrator_password: "owner-password",
    });
    const plain = await createBackup(s, filename, directory);
    expect(plain.endsWith(".db")).toBe(true);
    expect(validateBackup(plain)).toBe(true);
    await expect(
      withReadableBackup(first, dirname(filename), firstPass, validateBackup),
    ).resolves.toBe(true);
  }, 45000);
});
