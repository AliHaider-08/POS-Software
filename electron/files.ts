import { displayDate } from "../shared/display";
import Database from "better-sqlite3";
import PDFDocument from "pdfkit";
import {
  createWriteStream,
  createReadStream,
  copyFileSync,
  constants,
  existsSync,
  mkdirSync,
  lstatSync,
  readFileSync,
  renameSync,
  realpathSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import {
  DATABASE_VERSION,
  openDatabase,
  PRODUCT_FAMILY_TRIGGERS,
} from "./database";
import type { StoreService } from "./service";
import type { Row } from "../shared/types";
import {
  createBackupProtection,
  decryptSnapshot,
  encryptSnapshot,
  isEncryptedBackup,
  parseBackupProtection,
  type BackupProtection,
} from "./encrypted-backup";
import { z } from "zod";
import { newPassword } from "../shared/validation";
export const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");
export function backupWarning(
  settings: Row,
  versions: Row[],
  error = "",
  now = Date.now(),
) {
  if (error) return error;
  if (!settings.backup_directory)
    return "Choose a backup folder on a separate drive to protect your records.";
  if (
    !versions.some(
      (v) =>
        v.size > 0 &&
        (!settings.last_backup_file || v.name === settings.last_backup_file),
    )
  )
    return "The last successful backup file is missing or empty. Select Back up now to create a new verified copy.";
  const last = Date.parse(settings.last_backup);
  if (!Number.isFinite(last) || last > now)
    return "The backup time is missing or invalid. Check the computer clock and select Back up now.";
  if (now - last >= 2 * 60 * 60 * 1000)
    return "The last successful backup is over two hours old. Keep the backup drive connected and select Back up now.";
  return "";
}
export function validateBackup(filename: string) {
  if (statSync(filename).size > 4 * 1024 * 1024 * 1024)
    throw new Error("Backup is too large.");
  const db = new Database(filename, { readonly: true, fileMustExist: true });
  try {
    db.pragma("trusted_schema = OFF");
    db.pragma("query_only = ON");
    if (db.pragma("integrity_check", { simple: true }) !== "ok")
      throw new Error("Backup integrity check failed.");
    if ((db.pragma("foreign_key_check") as unknown[]).length)
      throw new Error("Backup contains invalid references.");
    const migration = db
      .prepare("SELECT MAX(version) AS version FROM schema_migrations")
      .get() as Row;
    if (
      !Number.isInteger(migration.version) ||
      migration.version < 1 ||
      migration.version > DATABASE_VERSION
    )
      throw new Error("Backup version is not supported.");
    const expected = openDatabase(":memory:");
    try {
      if (migration.version < 18)
        expected.exec(`DROP INDEX idx_products_family_variant;
          CREATE UNIQUE INDEX IF NOT EXISTS idx_products_family_variant
          ON products(family_id,variant COLLATE NOCASE) WHERE family_id IS NOT NULL;`);
      const tables = expected
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
        )
        .all() as Row[];
      for (const { name } of tables) {
        if (migration.version < 21 && name === "mobile_purchase_items")
          continue;
        if (
          migration.version < 19 &&
          ["mobile_wallets", "mobile_wallet_movements"].includes(name)
        )
          continue;
        if (migration.version < 17 && name === "product_aliases") continue;
        if (
          migration.version < 16 &&
          [
            "operation_requests",
            "account_recovery_codes",
            "managed_backups",
          ].includes(name)
        )
          continue;
        if (migration.version < 15 && name === "purchase_product_links")
          continue;
        if (migration.version < 14 && name === "purchase_documents") continue;
        if (
          migration.version < 9 &&
          name === "product_families" &&
          !db
            .prepare(
              "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
            )
            .get(name)
        )
          continue;
        if (
          migration.version < 8 &&
          ["auth_throttles", "held_sale_items"].includes(name)
        )
          continue;
        if (
          migration.version < 7 &&
          ["customer_credit_entries", "khata_collections"].includes(name)
        )
          continue;
        if (
          migration.version < 5 &&
          ["loans", "loan_repayments"].includes(name)
        )
          continue;
        if (
          !db
            .prepare(
              "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
            )
            .get(name)
        )
          throw new Error(`Backup schema is incomplete: ${name}.`);
        const actual = db.pragma(`table_info(${name})`) as Row[];
        const legacyHeld =
          name === "held_sales" &&
          migration.version < 8 &&
          actual.some((c) => c.name === "data");
        const required = (
          expected.pragma(`table_info(${name})`) as Row[]
        ).filter(
          (column) =>
            !(
              migration.version < 22 &&
              ((name === "sales" && column.name === "customer_name") ||
                (name === "purchases" && column.name === "supplier_name") ||
                (name === "payments" && column.name === "party_name") ||
                (name === "inventory_movements" &&
                  column.name === "product_name") ||
                (name === "sale_items" &&
                  [
                    "product_reference",
                    "category_reference",
                    "category_name",
                  ].includes(column.name)))
            ) &&
            !(
              migration.version < 21 &&
              name === "purchase_items" &&
              column.name === "line_index"
            ) &&
            !(
              migration.version < 20 &&
              name === "products" &&
              column.name === "service_variable_price"
            ) &&
            !(
              migration.version < 19 &&
              ((name === "products" &&
                ["service_type", "mobile_wallet_id", "service_debit"].includes(
                  column.name,
                )) ||
                (name === "sale_items" &&
                  [
                    "service_type",
                    "mobile_wallet_id",
                    "service_phone",
                    "service_value",
                    "service_reference",
                  ].includes(column.name)) ||
                (name === "held_sale_items" &&
                  [
                    "line_id",
                    "service_type",
                    "service_wallet_id",
                    "service_phone",
                    "service_value",
                    "service_reference",
                  ].includes(column.name)))
            ) &&
            !(
              migration.version < 18 &&
              ((name === "products" &&
                ["packet_size", "packet_price"].includes(column.name)) ||
                (name === "sale_items" &&
                  ["units_per_sale", "unit_name"].includes(column.name)) ||
                (name === "held_sale_items" &&
                  ["sale_unit", "packet_size"].includes(column.name)))
            ) &&
            !(
              migration.version < 15 &&
              name === "purchase_items" &&
              ["product_name", "unit_name"].includes(column.name)
            ) &&
            !(
              migration.version < 14 &&
              name === "purchases" &&
              ["inventory_status", "received_at"].includes(column.name)
            ) &&
            !(
              migration.version < 10 &&
              name === "categories" &&
              column.name === "subtype_suggestions"
            ) &&
            !(
              migration.version < 13 &&
              name === "categories" &&
              column.name === "brand_suggestions"
            ) &&
            !(
              migration.version < 9 &&
              name === "products" &&
              ["family_id", "variant"].includes(column.name) &&
              !actual.some((other) => other.name === column.name)
            ) &&
            !(
              legacyHeld &&
              ["customer_id", "discount", "pay_later"].includes(column.name)
            ) &&
            !(
              migration.version < 7 &&
              ((name === "customers" &&
                ["monthly_income", "opening_balance_date"].includes(
                  column.name,
                )) ||
                (name === "loans" && column.name === "customer_id") ||
                (name === "payments" &&
                  ["date", "request_id", "khata_collection_id"].includes(
                    column.name,
                  )) ||
                (name === "loan_repayments" &&
                  column.name === "khata_collection_id"))
            ) &&
            !(
              migration.version < 2 &&
              name === "sales" &&
              ["received", "change_due"].includes(column.name)
            ) &&
            !(
              migration.version < 3 &&
              ((name === "product_batches" &&
                column.name === "cost_remaining") ||
                (name === "inventory_movements" &&
                  column.name === "cost_change"))
            ),
        );
        if (
          required.some(
            (column) =>
              !actual.some(
                (other) =>
                  other.name === column.name &&
                  other.type === column.type &&
                  other.pk === column.pk &&
                  (other.notnull === column.notnull ||
                    (migration.version < 22 &&
                      other.notnull === 1 &&
                      column.notnull === 0 &&
                      (([
                        "product_batches",
                        "purchase_items",
                        "sale_items",
                        "inventory_movements",
                        "mobile_purchase_items",
                      ].includes(name) &&
                        column.name === "product_id") ||
                        (name === "purchases" &&
                          column.name === "supplier_id") ||
                        ([
                          "customer_credit_entries",
                          "khata_collections",
                        ].includes(name) &&
                          column.name === "customer_id")))),
              ),
          )
        )
          throw new Error(`Backup schema is incomplete: ${name}.`);
        const signature = (key: Row) =>
          JSON.stringify([
            key.from,
            key.table,
            key.to,
            key.on_update,
            key.on_delete,
          ]);
        const requiredKeys = (
          expected.pragma(`foreign_key_list(${name})`) as Row[]
        )
          .filter((key) => actual.some((column) => column.name === key.from))
          .map(signature)
          .sort();
        const actualKeys = (db.pragma(`foreign_key_list(${name})`) as Row[])
          .map(signature)
          .sort();
        if (JSON.stringify(actualKeys) !== JSON.stringify(requiredKeys))
          throw new Error(`Backup foreign key schema is invalid: ${name}.`);
        const uniqueSignature = (connection: Database.Database, index: Row) =>
          JSON.stringify({
            partial: index.partial,
            definition: index.partial
              ? (
                  connection
                    .prepare(
                      "SELECT sql FROM sqlite_master WHERE type='index' AND name=?",
                    )
                    .get(index.name) as Row
                )?.sql
                  ?.trim()
                  .replace(/"([a-z_][a-z_0-9]*)"/gi, "$1")
                  .replace(/\s+/g, " ")
                  .toLowerCase()
              : null,
            columns: (
              connection.pragma(
                `index_xinfo('${index.name.replaceAll("'", "''")}')`,
              ) as Row[]
            )
              .filter((c) => c.key)
              .map((c) => [c.name, c.coll]),
          });
        const actualUnique = (db.pragma(`index_list(${name})`) as Row[])
          .filter((i) => i.unique)
          .map((i) => uniqueSignature(db, i));
        if (
          migration.version >= 8 &&
          migration.version < 19 &&
          name === "held_sale_items" &&
          !actualUnique.includes(
            JSON.stringify({
              partial: 0,
              definition: null,
              columns: [
                ["held_sale_id", "BINARY"],
                ["product_id", "BINARY"],
                ...(migration.version >= 18 ? [["sale_unit", "BINARY"]] : []),
              ],
            }),
          )
        )
          throw new Error(
            "Backup unique constraints are missing: held_sale_items.",
          );
        for (const index of (
          expected.pragma(`index_list(${name})`) as Row[]
        ).filter((i) => i.unique)) {
          const columns = expected.pragma(
            `index_info('${index.name.replaceAll("'", "''")}')`,
          ) as Row[];
          if (
            columns.some(
              (c) => c.name && !actual.some((a) => a.name === c.name),
            )
          )
            continue;
          if (migration.version < 8 && index.name === "idx_brands_name_nocase")
            continue;
          if (!actualUnique.includes(uniqueSignature(expected, index)))
            throw new Error(`Backup unique constraints are missing: ${name}.`);
        }
      }
      const expectedObjects = (
        expected
          .prepare(
            "SELECT name,type,sql FROM sqlite_master WHERE type='trigger'",
          )
          .all() as Row[]
      ).filter(
        (object) =>
          migration.version >= 9 ||
          !PRODUCT_FAMILY_TRIGGERS.includes(object.name) ||
          !!db
            .prepare(
              "SELECT 1 FROM sqlite_master WHERE type='trigger' AND name=?",
            )
            .get(object.name),
      );
      const objects = db
        .prepare(
          "SELECT name,type,sql FROM sqlite_master WHERE type IN ('trigger','view')",
        )
        .all() as Row[];
      const normalize = (sql: string) => {
        let normalized = sql
          .trim()
          .replace(/"([a-z_][a-z_0-9]*)"/gi, "$1")
          .replace(/\s+/g, " ")
          .toLowerCase();
        if (migration.version < 22)
          normalized = normalized
            .replaceAll(
              "b.product_id=new.product_id",
              "b.product_id is new.product_id",
            )
            .replaceAll(
              "i.product_id=b.product_id",
              "i.product_id is b.product_id",
            );
        return normalized;
      };
      if (
        objects.some(
          (o) =>
            !expectedObjects.some(
              (e) =>
                e.name === o.name &&
                e.type === o.type &&
                normalize(e.sql) === normalize(o.sql),
            ),
        ) ||
        (migration.version >= 8 &&
          expectedObjects.some((e) => !objects.some((o) => o.name === e.name)))
      )
        throw new Error(
          "Unexpected or missing database integrity guards in backup.",
        );
      if (
        !db
          .prepare("SELECT id FROM users WHERE active=1 AND role_id=1 LIMIT 1")
          .get()
      )
        throw new Error("Backup has no enabled administrator account.");
    } finally {
      expected.close();
    }
    return true;
  } finally {
    db.close();
  }
}
function requireBackupDirectory(directory: string) {
  if (!existsSync(directory) || !statSync(directory).isDirectory())
    throw new Error(
      "Backup folder is unavailable. Reconnect its drive or choose another backup folder.",
    );
}
export async function createBackup(
  s: StoreService,
  source: string,
  directory: string,
  replicate = true,
) {
  requireBackupDirectory(directory);
  if (
    realpathSync(directory).toLowerCase() ===
    realpathSync(dirname(source)).toLowerCase()
  )
    throw new Error(
      "Choose a backup folder separate from the live database folder.",
    );
  const configured = s.one(
    "SELECT value FROM settings WHERE key='backup_encryption_key'",
  );
  const protection = configured
    ? parseBackupProtection(JSON.parse(configured.value))
    : null;
  const destination = join(
    directory,
    `saleem-backup-${stamp()}-${randomUUID()}.${protection ? "posbak" : "db"}`,
  );
  await writeBackupSnapshot(s, source, destination, protection);
  s.run(
    "UPDATE settings SET value=? WHERE key=?",
    JSON.stringify(new Date().toISOString()),
    "last_backup",
  );
  setBackupSetting(s, "last_backup_file", basename(destination));
  s.audit("backup_created", { file: basename(destination) });
  trackBackup(s, destination);
  if (replicate) await syncDriveBackup(s, destination, dirname(source));
  return destination;
}

async function writeBackupSnapshot(
  s: StoreService,
  source: string,
  destination: string,
  protection: BackupProtection | null,
) {
  // Plaintext staging stays outside any cloud sync destination.
  const output = destination + `.${randomUUID()}.partial`;
  const pending = protection
    ? join(dirname(source), `backup-plaintext-${randomUUID()}.partial`)
    : output;
  try {
    await s.db.backup(pending);
    // Keep each snapshot self-contained when it is later opened read-only.
    const snapshot = new Database(pending);
    try {
      snapshot.pragma("journal_mode = DELETE");
    } finally {
      snapshot.close();
    }
    validateBackup(pending);
    if (protection) {
      await encryptSnapshot(pending, output, protection);
      renameSync(output, destination);
    } else renameSync(pending, destination);
  } finally {
    for (const temporary of [
      pending,
      pending + "-wal",
      pending + "-shm",
      output,
    ]) {
      try {
        if (existsSync(temporary)) unlinkSync(temporary);
      } catch {}
    }
  }
}

function setBackupSetting(s: StoreService, key: string, value: unknown) {
  s.run(
    "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    key,
    JSON.stringify(value),
  );
}

function trackBackup(
  s: StoreService,
  destination: string,
  warningKey?: string,
) {
  s.run(
    "INSERT OR IGNORE INTO managed_backups(directory,filename,created_at) VALUES(?,?,?)",
    realpathSync(dirname(destination)),
    basename(destination),
    new Date().toISOString(),
  );
  pruneBackups(s, dirname(destination), warningKey);
}

async function checksum(file: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

function separateDirectory(directory: string, other: string) {
  const actual = (path: string) =>
    (existsSync(path) ? realpathSync(path) : resolve(path)).toLowerCase();
  if (actual(directory) === actual(other))
    throw new Error(
      "Choose separate folders for the database, local backups and Google Drive copies.",
    );
}

async function copyVerifiedBackup(
  s: StoreService,
  file: string,
  directory: string,
) {
  requireBackupDirectory(directory);
  separateDirectory(directory, dirname(file));
  const destination = join(directory, basename(file));
  const pending = destination + `.${randomUUID()}.partial`;
  const original = await checksum(file);
  try {
    if (existsSync(destination)) {
      if (
        lstatSync(destination).isSymbolicLink() ||
        (await checksum(destination)) !== original
      )
        throw new Error(
          "The existing Drive copy does not match. Create a new backup.",
        );
    } else {
      copyFileSync(file, pending, constants.COPYFILE_EXCL);
      if ((await checksum(pending)) !== original)
        throw new Error("Google Drive folder copy verification failed.");
      renameSync(pending, destination);
    }
    trackBackup(s, destination, "backup_drive_retention_warning");
    return destination;
  } finally {
    if (existsSync(pending)) unlinkSync(pending);
  }
}

// A Drive failure must never discard an already verified local backup.
export async function syncDriveBackup(
  s: StoreService,
  file: string,
  databaseDirectory?: string,
) {
  const settings = s.settings();
  if (!settings.backup_drive_directory) return;
  try {
    if (databaseDirectory)
      separateDirectory(settings.backup_drive_directory, databaseDirectory);
    await copyVerifiedBackup(s, file, settings.backup_drive_directory);
    setBackupSetting(s, "backup_drive_last", settings.last_backup);
    setBackupSetting(s, "backup_drive_file", basename(file));
    setBackupSetting(s, "backup_drive_error", "");
    s.audit("backup_drive_copied", { file: basename(file) });
  } catch (error) {
    setBackupSetting(
      s,
      "backup_drive_error",
      error instanceof Error
        ? error.message
        : "Google Drive folder copy failed.",
    );
  }
}

export async function configureDriveBackup(
  s: StoreService,
  source: string,
  directory: string,
) {
  const local = s.settings().backup_directory;
  if (!local) throw new Error("Choose a local backup folder first.");
  mkdirSync(directory, { recursive: true });
  separateDirectory(directory, dirname(source));
  separateDirectory(directory, local);
  const file = await createBackup(s, source, local, false);
  await copyVerifiedBackup(s, file, directory);
  s.db.transaction(() => {
    setBackupSetting(s, "backup_drive_directory", directory);
    setBackupSetting(s, "backup_drive_last", s.settings().last_backup);
    setBackupSetting(s, "backup_drive_file", basename(file));
    setBackupSetting(s, "backup_drive_error", "");
    s.audit("backup_drive_location_changed", {});
  })();
  return directory;
}

export function disconnectDriveBackup(s: StoreService) {
  for (const key of [
    "backup_drive_directory",
    "backup_drive_last",
    "backup_drive_file",
    "backup_drive_error",
    "backup_drive_retention_warning",
  ])
    setBackupSetting(s, key, "");
  s.audit("backup_drive_disconnected", {});
  // Previously created files are deliberately preserved.
  return true;
}

export function migrateBackupDestinations(
  s: StoreService,
  localDirectory: string,
) {
  const settings = s.settings();
  if (settings.backup_provider !== "google-drive" || !settings.backup_directory)
    return;
  if (
    resolve(localDirectory).toLowerCase() ===
    resolve(settings.backup_directory).toLowerCase()
  )
    localDirectory = join(localDirectory, "local");
  mkdirSync(localDirectory, { recursive: true });
  s.db.transaction(() => {
    setBackupSetting(s, "backup_drive_directory", settings.backup_directory);
    setBackupSetting(s, "backup_drive_last", settings.last_backup);
    setBackupSetting(s, "backup_drive_file", settings.last_backup_file || "");
    setBackupSetting(s, "backup_directory", localDirectory);
    setBackupSetting(s, "backup_provider", "local");
    setBackupSetting(s, "last_backup", "");
    setBackupSetting(s, "last_backup_file", "");
    s.audit("backup_destinations_upgraded", {});
  })();
}

export async function exportBackup(
  s: StoreService,
  source: string,
  destination: string,
) {
  requireBackupDirectory(dirname(destination));
  separateDirectory(dirname(destination), dirname(source));
  if (existsSync(destination) && lstatSync(destination).isSymbolicLink())
    throw new Error("Choose a regular file for the exported backup.");
  if (existsSync(destination + "-wal") || existsSync(destination + "-shm"))
    throw new Error(
      "This database file may be in use. Choose a new export filename.",
    );
  if (
    s.one(
      "SELECT 1 FROM managed_backups WHERE directory=? AND filename=?",
      realpathSync(dirname(destination)),
      basename(destination),
    )
  )
    throw new Error(
      "Preserve the existing backup version. Choose a new export filename.",
    );
  const configured = s.one(
    "SELECT value FROM settings WHERE key='backup_encryption_key'",
  );
  const protection = configured
    ? parseBackupProtection(JSON.parse(configured.value))
    : null;
  if (!destination.toLowerCase().endsWith(protection ? ".posbak" : ".db"))
    throw new Error(
      `Use the ${protection ? ".posbak" : ".db"} extension for this backup.`,
    );
  // Export does not change the scheduled backup locations or timestamps.
  await writeBackupSnapshot(s, source, destination, protection);
  s.audit("backup_exported", { file: basename(destination) });
  return destination;
}
export function configureBackupProtection(s: StoreService, payload: unknown) {
  const p = z
    .object({
      mode: z.enum(["keep", "enable", "off"]),
      administrator_password: z.string().min(1).max(200),
      retention: z.union([
        z.literal(0),
        z.literal(30),
        z.literal(90),
        z.literal(365),
      ]),
      passphrase: z.string().max(200).default(""),
      confirm_passphrase: z.string().max(200).default(""),
    })
    .parse(payload);
  s.confirmAdministrator(p.administrator_password);
  let protection: BackupProtection | undefined;
  if (p.mode === "enable") {
    newPassword.min(16).parse(p.passphrase);
    if (p.passphrase !== p.confirm_passphrase)
      throw new Error("Backup passphrases do not match.");
    protection = createBackupProtection(p.passphrase);
  }
  s.db.transaction(() => {
    if (protection)
      s.run(
        "INSERT INTO settings(key,value) VALUES('backup_encryption_key',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        JSON.stringify(protection),
      );
    if (p.mode === "off")
      s.run("DELETE FROM settings WHERE key='backup_encryption_key'");
    s.run(
      "INSERT INTO settings(key,value) VALUES('backup_retention',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      JSON.stringify(p.retention),
    );
    s.audit("backup_protection_changed", {
      mode: p.mode,
      retention: p.retention,
    });
  })();
  return true;
}
export function pruneBackups(
  s: StoreService,
  directory: string,
  warningKey = "backup_retention_warning",
) {
  const keep = s.settings().backup_retention;
  if (![30, 90, 365].includes(keep)) return;
  const actual = realpathSync(directory);
  const tracked = s.all(
    "SELECT filename FROM managed_backups WHERE directory=? ORDER BY created_at DESC,filename DESC",
    actual,
  );
  let retained = 0,
    removed = 0;
  let warning = "";
  for (const row of tracked) {
    const name = row.filename;
    if (
      basename(name) !== name ||
      !/^saleem-backup-.+\.(db|posbak)$/.test(name)
    )
      continue;
    const file = join(actual, name);
    try {
      const stat = lstatSync(file);
      if (
        !stat.isFile() ||
        stat.isSymbolicLink() ||
        realpathSync(dirname(file)) !== actual
      )
        continue;
      retained++;
      if (retained <= keep) continue;
      unlinkSync(file);
      s.run(
        "DELETE FROM managed_backups WHERE directory=? AND filename=?",
        actual,
        name,
      );
      removed++;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        s.run(
          "DELETE FROM managed_backups WHERE directory=? AND filename=?",
          actual,
          name,
        );
      else
        warning =
          "Some older backups could not be removed. Check folder permissions.";
    }
  }
  setBackupSetting(s, warningKey, warning);
  if (removed) s.audit("backup_retention_applied", { removed, keep });
}
export async function withReadableBackup<T>(
  filename: string,
  tempDirectory: string,
  passphrase: string | undefined,
  work: (readable: string) => T | Promise<T>,
): Promise<T> {
  if (!isEncryptedBackup(filename)) return work(filename);
  if (!passphrase)
    throw new Error(
      "Enter this encrypted backup's passphrase before validating or restoring it.",
    );
  const temporary = join(tempDirectory, `decrypt-backup-${randomUUID()}.db`);
  try {
    await decryptSnapshot(filename, temporary, passphrase);
    validateBackup(temporary);
    return await work(temporary);
  } finally {
    for (const file of [temporary, temporary + "-wal", temporary + "-shm"]) {
      try {
        if (existsSync(file)) unlinkSync(file);
      } catch {}
    }
  }
}
export async function configureBackup(
  s: StoreService,
  source: string,
  directory: string,
  provider: "local" | "google-drive" = "local",
) {
  mkdirSync(directory, { recursive: true });
  if (provider === "local" && s.settings().backup_drive_directory)
    separateDirectory(directory, s.settings().backup_drive_directory);
  const destination = await createBackup(s, source, directory);
  s.run(
    "UPDATE settings SET value=? WHERE key=?",
    JSON.stringify(directory),
    "backup_directory",
  );
  s.audit("backup_location_changed", {});
  s.run(
    "INSERT INTO settings(key,value) VALUES('backup_provider',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    JSON.stringify(provider),
  );
  return destination;
}
export async function runAutomaticBackup(
  s: StoreService,
  source: string,
  now = new Date(),
) {
  if (!s.status().initialized) return null;
  const settings = s.settings();
  if (!settings.backup_directory)
    throw new Error("Choose a backup folder to enable automatic backups.");
  requireBackupDirectory(settings.backup_directory);
  const last = new Date(settings.last_backup);
  if (
    !Number.isFinite(last.getTime()) ||
    last > now ||
    last.toDateString() !== now.toDateString() ||
    now.getTime() - last.getTime() >= 60 * 60 * 1000
  )
    return createBackup(s, source, settings.backup_directory);
  if (
    settings.backup_drive_directory &&
    (settings.backup_drive_error ||
      settings.backup_drive_file !== settings.last_backup_file ||
      !existsSync(
        join(settings.backup_drive_directory, settings.backup_drive_file || ""),
      ))
  ) {
    const file = join(
      settings.backup_directory,
      settings.last_backup_file || "",
    );
    if (settings.last_backup_file && existsSync(file))
      await syncDriveBackup(s, file, dirname(source));
  }
  return null;
}
export async function restoreBackup(
  s: StoreService,
  source: string,
  filename: string,
) {
  if (resolve(source).toLowerCase() === resolve(filename).toLowerCase())
    throw new Error("Select a backup file, not the active database.");
  validateBackup(filename);
  const recovery = join(dirname(source), `before-restore-${stamp()}.db`);
  await s.db.backup(recovery);
  const staging = join(dirname(source), `restore-${stamp()}.db`);
  const backup = new Database(filename, { readonly: true });
  try {
    await backup.backup(staging);
  } finally {
    backup.close();
  }
  validateBackup(staging);
  s.db.pragma("wal_checkpoint(TRUNCATE)");
  s.db.close();
  const displaced = join(dirname(source), `replaced-${stamp()}.db`);
  try {
    renameSync(source, displaced);
    renameSync(staging, source);
    s.db = openDatabase(source);
    s.user = null;
    s.audit("database_restored", {
      backup: basename(filename),
      recovery: basename(recovery),
    });
  } catch (error) {
    try {
      renameSync(source, join(dirname(source), `failed-restore-${stamp()}.db`));
    } catch {}
    try {
      renameSync(displaced, source);
    } catch {}
    s.db = openDatabase(source);
    s.user = null;
    throw error;
  }
  return recovery;
}
export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(value);
      value = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(value);
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
      value = "";
    } else value += char;
  }
  if (quoted) throw new Error("Unclosed quoted CSV field.");
  if (value || row.length) {
    row.push(value);
    rows.push(row);
  }
  return rows;
}
export function csv(rows: Row[], headerKeys?: string[]) {
  const headers = headerKeys ?? (rows.length ? Object.keys(rows[0]) : []);
  const escape = (v: unknown) => {
    let value = String(v ?? "");
    if (/^[=+@\-\t\r]/.test(value) && typeof v !== "number")
      value = "'" + value;
    return '"' + value.replaceAll('"', '""') + '"';
  };
  return (
    "\uFEFF" +
    [
      headers.map(escape).join(","),
      ...rows.map((row) => headers.map((h) => escape(row[h])).join(",")),
    ].join("\r\n")
  );
}
const moneyKeys =
  /^(total|cost|revenue|paid|amount|balance|opening_balance|valuation|gross_profit|net_profit|expenses|stock_loss|opening|closing|expected|difference|cash_refund|credit_refund|net_amount|credit|debit|refund)$/;
const qtyKeys = /quantity/;
export const reportValue = (key: string, value: unknown, settings: Row = {}) =>
  value === null || value === undefined
    ? "—"
    : moneyKeys.test(key)
      ? `PKR ${(Number(value) / 100).toLocaleString("en-PK", { minimumFractionDigits: 2 })}`
      : qtyKeys.test(key)
        ? String(Number(value) / 1000)
        : /date|_at/.test(key)
          ? displayDate(String(value), settings)
          : String(value);
export async function pdfReport(
  filename: string,
  title: string,
  rows: Row[],
  settings: Row,
) {
  await new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      layout:
        rows.length && Object.keys(rows[0]).length > 6
          ? "landscape"
          : "portrait",
      margin: 36,
    });
    const stream = createWriteStream(filename);
    doc.pipe(stream);
    stream.on("finish", resolve);
    stream.on("error", reject);
    doc.on("error", reject);
    doc.fontSize(19).fillColor("#702638").text(settings.business_name);
    doc
      .fontSize(10)
      .fillColor("#343034")
      .text([settings.address, settings.phone].filter(Boolean).join(" · "));
    doc.moveDown().fontSize(14).text(title);
    doc
      .fontSize(9)
      .text(
        `Generated ${new Date().toLocaleString("en-PK")} • Money: PKR • Quantities: selling units`,
      );
    doc.moveDown();
    const keys = rows.length ? Object.keys(rows[0]) : [];
    const width = doc.page.width - 72;
    const colWidth = width / (keys.length || 1);
    let y = doc.y;
    const header = () => {
      doc.rect(36, y, width, 28).fill("#702638");
      keys.forEach((key, i) =>
        doc
          .fontSize(8)
          .fillColor("white")
          .text(key.replaceAll("_", " "), 40 + i * colWidth, y + 6, {
            width: colWidth - 8,
            height: 20,
          }),
      );
      y += 28;
    };
    header();
    rows.forEach((row, index) => {
      const values = keys.map((key) => reportValue(key, row[key], settings));
      const rowHeight = Math.max(
        30,
        ...values.map(
          (value) =>
            doc.fontSize(8).heightOfString(value, { width: colWidth - 8 }) + 12,
        ),
      );
      if (y + rowHeight > doc.page.height - 50) {
        doc.addPage();
        y = 36;
        header();
      }
      doc.rect(36, y, width, rowHeight).fill(index % 2 ? "#f5f1f2" : "#ffffff");
      values.forEach((value, i) =>
        doc
          .fillColor("#343034")
          .fontSize(8)
          .text(value, 40 + i * colWidth, y + 6, { width: colWidth - 8 }),
      );
      y += rowHeight;
    });
    if (!rows.length)
      doc.fillColor("#343034").text("No records for this period.", 36, y + 15);
    doc.end();
  });
}
export const escapeHTML = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const receiptLogos = new Map<string, string>();
function receiptLogo(settings: Row) {
  if (settings.logo_data) return settings.logo_data;
  const legacy = settings.branding_mode !== "client";
  const key = legacy ? "legacy" : "generic";
  if (!receiptLogos.has(key)) {
    const bundled = join(
      __dirname,
      legacy ? "receipt-logo.png" : "app-icon.png",
    );
    const file = existsSync(bundled)
      ? bundled
      : join(
          __dirname,
          legacy ? "../src/Images/LogoSaleem.png" : "../assets/icon.png",
        );
    receiptLogos.set(
      key,
      `data:image/png;base64,${readFileSync(file).toString("base64")}`,
    );
  }
  return receiptLogos.get(key)!;
}
export function receiptHTML(sale: Row) {
  const settings = sale.settings;
  const phone = settings.phone?.trim() || "";
  const width = settings.receipt_width === "58" ? 58 : 80;
  const m = (n: number) =>
    (n / 100).toLocaleString("en-PK", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const e = escapeHTML;
  const logo = e(receiptLogo(settings));
  const credit = Math.max(0, sale.total - sale.paid);
  const subtotal = sale.items.reduce(
    (sum: number, i: Row) =>
      sum + Math.round((i.unit_price * i.quantity) / 1000),
    0,
  );
  const discount = sale.items.reduce(
    (sum: number, i: Row) => sum + i.discount,
    0,
  );
  const payment =
    credit > 0
      ? sale.paid === 0
        ? "Pay later / Khata"
        : `${sale.payment_method} + Khata`
      : sale.payment_method;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>Receipt ${e(sale.invoice)}</title>
<style>
  @page { margin: 3mm; }
  * { box-sizing: border-box; font-weight: inherit; }
  body { --receipt-logo: url("${logo}"); width: ${width - 6}mm; max-width: 100%; margin: 0 auto; color: #000; font: 800 11px/1.45 'Segoe UI', Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .receipt { position: relative; isolation: isolate; }
  .receipt-logo, .receipt-watermark { background: var(--receipt-logo) center / contain no-repeat; }
  .receipt-watermark { position: absolute; top: 43mm; left: 6%; width: 88%; aspect-ratio: 3 / 2; opacity: .055; filter: grayscale(1); pointer-events: none; z-index: -1; }
  header { text-align: center; padding: 1mm 0 3mm; border-bottom: 1.5px solid #2a2326; }
  .receipt-logo { width: 36mm; max-width: 75%; height: 24mm; margin: 0 auto 1mm; }
  h1 { margin: 0; font-size: 15px; line-height: 1.25; }
  .contact { font-size: 10px; margin-top: 1mm; white-space: pre-line; overflow-wrap: anywhere; }
  .receipt-label { margin-top: 2mm; font-size: 9px; letter-spacing: 2px; }
  .receipt-meta { margin: 3mm 0; }
  .receipt-meta div { display: grid; grid-template-columns: 15mm minmax(0, 1fr); gap: 2mm; margin: .7mm 0; }
  dd { margin: 0; overflow-wrap: anywhere; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th { padding: 2mm 0; border-top: 1px solid #51474c; border-bottom: 1px solid #51474c; font-size: 9px; text-transform: uppercase; letter-spacing: .5px; }
  th:first-child { width: 65%; text-align: left; }
  th:last-child { text-align: right; }
  td { padding: 2.5mm 0; vertical-align: top; overflow-wrap: anywhere; }
  .item-name { display: block; padding-right: 2mm; }
  .item-detail { display: block; margin-top: .5mm; font-size: 10px; }
  .amount { text-align: right; font-variant-numeric: tabular-nums; }
  tr, .settlement, footer { break-inside: avoid; }
  thead { display: table-header-group; }
  .totals { padding: 2mm 0 0; }
  .total-row { display: flex; justify-content: space-between; gap: 3mm; margin: 1mm 0; }
  .total-row > :last-child { text-align: right; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; min-width: 0; }
  .grand { margin: 2.5mm 0; padding: 2mm; border: 1.5px solid #2a2326; border-radius: 4px; align-items: center; }
  .grand span { font-size: 11px; }
  .grand small { display: block; font-size: 8px; letter-spacing: .5px; }
  .grand strong { font-size: ${m(sale.total).length > 14 ? 14 : 19}px; line-height: 1.2; white-space: nowrap; flex-shrink: 0; }
  .payment-details { font-size: 10px; }
  .payment-details .total-row { margin: 1.2mm 0; }
  .khata { border-top: 1px dashed #8c7c85; border-bottom: 1px dashed #8c7c85; padding: 2mm 0; margin: 2mm 0; }
  footer { text-align: center; margin-top: 3mm; padding: 3mm 0 1mm; border-top: 1.5px solid #2a2326; font-size: 10px; line-height: 1.6; }
  .footer-note { white-space: pre-line; overflow-wrap: anywhere; }
  ${width === 58 ? `.grand { display: block; } .grand span { display: flex; justify-content: space-between; align-items: baseline; gap: 2mm; } .grand strong { display: block; margin-top: 1mm; font-size: ${m(sale.total).length > 14 ? 14 : 20}px; } body { font-size: 10px; } .receipt-meta div { grid-template-columns: 13mm minmax(0, 1fr); }` : ""}
</style></head><body><main class="receipt">
<div class="receipt-watermark" aria-hidden="true"></div>
<header>
  <div class="receipt-logo" role="img" aria-label="${e(settings.business_name)} logo"></div>
  <h1>${e(settings.business_name)}</h1>
  ${settings.address ? `<div class="contact">${e(settings.address)}</div>` : ""}
  ${phone ? `<div class="contact">Contact: ${e(phone)}</div>` : ""}
  <div class="receipt-label">SALE RECEIPT</div>
</header>
<dl class="receipt-meta">
  <div><dt>Invoice</dt><dd>${e(sale.invoice)}</dd></div>
  <div><dt>Date</dt><dd>${e(displayDate(sale.created_at, settings))}</dd></div>
  <div><dt>Cashier</dt><dd>${e(sale.cashier)}</dd></div>
  <div><dt>Customer</dt><dd>${e(sale.customer || "Walk-in customer")}</dd></div>
</dl>
<table aria-label="Purchased products"><thead><tr><th>Product</th><th>Amount</th></tr></thead><tbody>
${sale.items.map((i: Row) => `<tr><td><span class="item-name">${e(i.product_name)}</span>${i.service_type ? `<span class="item-detail">Service amount ${m(i.service_value)}${i.service_phone ? ` · Mobile: ${e(i.service_phone)}` : ""}${i.service_reference ? `<br>Reference: ${e(i.service_reference)}` : ""}</span>` : ""}<span class="item-detail">${i.quantity / 1000}${i.unit ? ` ${e(i.unit === "Kilogram" ? "kg" : i.unit)}` : ""} &times; ${m(i.unit_price)}${i.discount ? `<br>Discount ${m(i.discount)}` : ""}</span></td><td class="amount">${m(i.total)}</td></tr>`).join("\n")}
</tbody></table>
<section class="settlement" aria-label="Payment summary">
  <div class="totals">
    <div class="total-row"><span>Subtotal</span><span>${m(subtotal)}</span></div>
    <div class="total-row"><span>Discount</span><span>${m(discount)}</span></div>
    <div class="total-row grand"><span>Grand total<small>PKR</small></span><strong>${m(sale.total)}</strong></div>
  </div>
  <div class="payment-details">
    <div class="total-row"><span>Paid</span><span>${m(sale.paid)}</span></div>
    ${sale.received > sale.paid ? `<div class="total-row"><span>Amount received</span><span>${m(sale.received)}</span></div>` : ""}
    <div class="total-row"><span>Change</span><span>${m(sale.change_due ?? sale.change ?? 0)}</span></div>
    ${credit > 0 ? `<div class="total-row khata"><span>Pay later / Khata</span><strong>${m(credit)}</strong></div>` : ""}
    <div class="total-row"><span>Payment</span><strong>${e(payment)}</strong></div>
  </div>
</section>
<footer><div class="footer-note">${e(settings.receipt_footer)}</div></footer>
</main></body></html>`;
}
