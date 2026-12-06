import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { openDatabase } from "../electron/database";
import { StoreService } from "../electron/service";
import {
  configureBackup,
  createBackup,
  runAutomaticBackup,
  validateBackup,
  backupWarning,
} from "../electron/files";

let root: string;
let filename: string;
let directory: string;
let store: StoreService;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "saleem-backup-"));
  filename = join(root, "database", "store.db");
  directory = join(root, "POS backup");
  store = new StoreService(openDatabase(filename));
  store.dispatch("setup", {
    name: "Owner",
    username: "owner",
    password: "owner-password",
  });
});

afterEach(() => store.db.close());

function setLastBackup(value: string) {
  store.run(
    "UPDATE settings SET value=? WHERE key='last_backup'",
    JSON.stringify(value),
  );
}

function customerNames(backup: string) {
  const db = new Database(backup, { readonly: true, fileMustExist: true });
  try {
    return db.prepare("SELECT name FROM customers ORDER BY id").all();
  } finally {
    db.close();
  }
}

describe("backups to a chosen local folder", () => {
  it("persists the Google Drive folder preference, retains it on failed setup and can switch back to local", async () => {
    await configureBackup(store, filename, directory, "google-drive");
    expect(store.settings().backup_provider).toBe("google-drive");
    store.db.close();
    store = new StoreService(openDatabase(filename));
    expect(store.settings().backup_provider).toBe("google-drive");
    const invalid = join(root, "invalid-file");
    writeFileSync(invalid, "occupied");
    await expect(configureBackup(store, filename, invalid)).rejects.toThrow();
    expect(store.settings()).toMatchObject({
      backup_provider: "google-drive",
      backup_directory: directory,
    });
    await configureBackup(store, filename, join(root, "local-backups"));
    expect(store.settings().backup_provider).toBe("local");
  });
  it("warns about stale, missing and empty last-success files", async () => {
    const file = await configureBackup(store, filename, directory);
    const settings = store.settings();
    const versions = [{ name: basename(file), size: 1000 }];
    const now = Date.parse(settings.last_backup);
    expect(settings.last_backup_file).toBe(basename(file));
    expect(backupWarning(settings, versions, "", now)).toBe("");
    expect(
      backupWarning(settings, versions, "", now + 2 * 60 * 60 * 1000),
    ).toMatch(/two hours/);
    expect(
      backupWarning(
        settings,
        [{ name: "older-backup.db", size: 1000 }],
        "",
        now,
      ),
    ).toMatch(/missing/);
    expect(
      backupWarning(settings, [{ name: basename(file), size: 0 }], "", now),
    ).toMatch(/empty/);
    expect(
      backupWarning({ ...settings, last_backup: "invalid" }, versions, "", now),
    ).toMatch(/invalid/);
    expect(backupWarning(settings, versions, "Drive unavailable", now)).toBe(
      "Drive unavailable",
    );
  });
  it("configures a same-drive folder, saves verified live records and preserves versions", async () => {
    store.dispatch("customer.save", { name: "Before first snapshot" });
    const first = await configureBackup(store, filename, directory);
    expect(dirname(first)).toBe(directory);
    expect(readdirSync(directory)).toEqual([basename(first)]);
    expect(validateBackup(first)).toBe(true);
    expect(customerNames(first)).toEqual([{ name: "Before first snapshot" }]);
    expect(store.settings().backup_directory).toBe(directory);
    expect(store.settings().last_backup).toBeTruthy();

    store.dispatch("customer.save", { name: "After first snapshot" });
    const second = await createBackup(store, filename, directory);
    expect(second).not.toBe(first);
    expect(
      readdirSync(directory).some((name) => name.includes(".partial")),
    ).toBe(false);
    expect(
      readdirSync(directory).filter((name) => name.endsWith(".db")),
    ).toHaveLength(2);
    expect(customerNames(first)).toHaveLength(1);
    expect(customerNames(second)).toHaveLength(2);
    expect(readdirSync(directory).sort()).toEqual(
      [basename(first), basename(second)].sort(),
    );

    store.db.close();
    store = new StoreService(openDatabase(filename));
    expect(store.settings().backup_directory).toBe(directory);
    expect(store.settings().last_backup).toBeTruthy();
  });

  it("retains the working destination and last success if choosing another folder fails", async () => {
    const first = await configureBackup(store, filename, directory);
    const last = store.settings().last_backup;
    const invalid = join(root, "file-instead-of-directory");
    writeFileSync(invalid, "occupied");

    await expect(configureBackup(store, filename, invalid)).rejects.toThrow();
    expect(store.settings().backup_directory).toBe(directory);
    expect(store.settings().last_backup).toBe(last);
    expect(validateBackup(first)).toBe(true);
  });

  it("rejects the active database directory without changing business records", async () => {
    store.dispatch("customer.save", { name: "Keep this customer" });
    await expect(
      configureBackup(store, filename, dirname(filename)),
    ).rejects.toThrow();
    expect(store.settings().backup_directory).toBe("");
    expect(store.settings().last_backup).toBe("");
    expect(store.dispatch("customers")).toHaveLength(1);
    expect(store.db.pragma("integrity_check", { simple: true })).toBe("ok");
  });

  it("does not publish or record an unsuccessful snapshot when validation fails", async () => {
    await configureBackup(store, filename, directory);
    const last = store.settings().last_backup;
    const versions = readdirSync(directory);
    store.run("UPDATE users SET active=0 WHERE role_id=1");

    await expect(createBackup(store, filename, directory)).rejects.toThrow(
      /administrator/i,
    );
    expect(store.settings().last_backup).toBe(last);
    expect(readdirSync(directory)).toEqual(versions);
  });

  it("reports a disconnected saved folder and never recreates it or advances success", async () => {
    await configureBackup(store, filename, directory);
    const last = store.settings().last_backup;
    renameSync(directory, `${directory}-disconnected`);

    await expect(runAutomaticBackup(store, filename)).rejects.toThrow();
    expect(existsSync(directory)).toBe(false);
    expect(store.settings().last_backup).toBe(last);
    expect(store.settings().backup_directory).toBe(directory);
  });

  it("backs up new daily work after an hour and skips a duplicate check before it is due", async () => {
    await configureBackup(store, filename, directory);
    store.dispatch("customer.save", { name: "Recorded during daily work" });
    const now = new Date();
    setLastBackup(new Date(now.getTime() - 60 * 60 * 1000).toISOString());

    const backup = await runAutomaticBackup(store, filename, now);
    expect(backup).toBeTruthy();
    expect(customerNames(backup!)).toEqual([
      { name: "Recorded during daily work" },
    ]);
    expect(await runAutomaticBackup(store, filename, new Date())).toBeNull();
    expect(
      readdirSync(directory).filter((name) => name.endsWith(".db")),
    ).toHaveLength(2);
  });

  it("starts a new local day's backup even when less than an hour has passed", async () => {
    await configureBackup(store, filename, directory);
    const now = new Date(2030, 0, 2, 0, 15);
    setLastBackup(new Date(2030, 0, 1, 23, 45).toISOString());
    expect(await runAutomaticBackup(store, filename, now)).toBeTruthy();
  });

  it.each(["", "invalid timestamp", new Date(2099, 0, 1).toISOString()])(
    "recovers the schedule when its previous timestamp is %j",
    async (last) => {
      await configureBackup(store, filename, directory);
      setLastBackup(last);
      expect(await runAutomaticBackup(store, filename)).toBeTruthy();
      expect(Number.isFinite(Date.parse(store.settings().last_backup))).toBe(
        true,
      );
    },
  );

  it("requires a chosen destination for an initialized store", async () => {
    await expect(runAutomaticBackup(store, filename)).rejects.toThrow(
      /folder/i,
    );
    expect(store.settings().last_backup).toBe("");
  });

  it("waits for initial store setup before attempting automatic backup", async () => {
    store.db.close();
    store = new StoreService(openDatabase(join(root, "uninitialized.db")));
    expect(
      await runAutomaticBackup(store, join(root, "uninitialized.db")),
    ).toBeNull();
  });
});
