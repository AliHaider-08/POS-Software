import { displayDate } from "../shared/display";
import Database from "better-sqlite3";
import PDFDocument from "pdfkit";
import {
  createWriteStream,
  mkdirSync,
  renameSync,
  realpathSync,
  statSync,
} from "node:fs";
import { basename, dirname, join, parse, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { openDatabase } from "./database";
import type { StoreService } from "./service";
import type { Row } from "../shared/types";
export const execFileAsync = promisify(execFile);
export const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");
export function validateBackup(filename: string) {
  if (statSync(filename).size > 4 * 1024 * 1024 * 1024)
    throw new Error("Backup is too large.");
  const db = new Database(filename, { readonly: true, fileMustExist: true });
  try {
    if (db.pragma("integrity_check", { simple: true }) !== "ok")
      throw new Error("Backup integrity check failed.");
    if ((db.pragma("foreign_key_check") as unknown[]).length)
      throw new Error("Backup contains invalid references.");
    const migration = db
      .prepare("SELECT MAX(version) AS version FROM schema_migrations")
      .get() as Row;
    if (![1, 2, 3, 4, 5, 6, 7].includes(migration.version))
      throw new Error("Backup version is not supported.");
    const expected = openDatabase(":memory:");
    try {
      const tables = expected
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
        )
        .all() as Row[];
      for (const { name } of tables) {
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
        const required = (
          expected.pragma(`table_info(${name})`) as Row[]
        ).filter(
          (column) =>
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
        const actual = db.pragma(`table_info(${name})`) as Row[];
        if (
          required.some(
            (column) =>
              !actual.some(
                (other) =>
                  other.name === column.name &&
                  other.type === column.type &&
                  other.pk === column.pk,
              ),
          )
        )
          throw new Error(`Backup schema is incomplete: ${name}.`);
      }
      if (
        (
          db
            .prepare(
              "SELECT name FROM sqlite_master WHERE type IN ('trigger','view')",
            )
            .all() as Row[]
        ).length
      )
        throw new Error("Unexpected database schema objects in backup.");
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
export async function physicalDrive(directory: string): Promise<string> {
  const target = realpathSync(directory);
  const root = parse(target).root;
  if (!/^[A-Za-z]:\\$/.test(root))
    throw new Error(
      "Choose an attached USB or external drive with a Windows drive letter.",
    );
  const letter = root[0];
  const { stdout } = await execFileAsync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `$ErrorActionPreference='Stop'; Get-Partition -DriveLetter '${letter}' | Get-Disk | Select-Object -ExpandProperty UniqueId`,
    ],
    { windowsHide: true },
  );
  if (!stdout.trim())
    throw new Error("Could not verify physical backup drive.");
  return stdout.trim();
}
export async function verifyExternal(source: string, target: string) {
  mkdirSync(target, { recursive: true });
  const [a, b] = await Promise.all([
    physicalDrive(dirname(source)),
    physicalDrive(target),
  ]);
  if (a === b)
    throw new Error(
      "Choose a different physical drive, such as a USB or external disk. A second partition on the database drive is not sufficient.",
    );
}
export async function createBackup(
  s: StoreService,
  source: string,
  directory: string,
  verify = true,
) {
  if (verify) await verifyExternal(source, directory);
  mkdirSync(directory, { recursive: true });
  const destination = join(directory, `saleem-backup-${stamp()}.db`);
  const pending = destination + ".partial";
  await s.db.backup(pending);
  validateBackup(pending);
  renameSync(pending, destination);
  s.run(
    "UPDATE settings SET value=? WHERE key=?",
    JSON.stringify(new Date().toISOString()),
    "last_backup",
  );
  s.audit("backup_created", { file: basename(destination) });
  return destination;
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
export function receiptHTML(sale: Row) {
  const settings = sale.settings;
  const m = (n: number) => (n / 100).toFixed(2);
  const e = escapeHTML;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>@page{size:${settings.receipt_width}mm auto;margin:3mm}body{width:${Number(settings.receipt_width) - 8}mm;margin:0 auto;font:11px 'Segoe UI',sans-serif;color:#000}h1{font-size:17px}header,footer{text-align:center}table{width:100%;border-collapse:collapse}td,th{text-align:right;padding:4px 0;vertical-align:top}td:first-child,th:first-child{text-align:left}hr{border:0;border-top:1px dashed #000}.totals div{display:flex;justify-content:space-between;margin:5px 0}.grand{font-size:15px;font-weight:bold}</style></head><body><header>${settings.logo_data ? `<img src="${e(settings.logo_data)}" style="max-width:40mm;max-height:18mm"/>` : ""}<h1>${e(settings.business_name)}</h1>${settings.address ? `<div>${e(settings.address)}</div>` : ""}${settings.phone ? `<div>${e(settings.phone)}</div>` : ""}</header><hr><div>Invoice: ${e(sale.invoice)}</div><div>Date: ${e(displayDate(sale.created_at, settings))}</div><div>Cashier: ${e(sale.cashier)}</div><div>Customer: ${e(sale.customer || "Walk-in customer")}</div><hr><table><thead><tr><th>Product</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${sale.items.map((i: Row) => `<tr><td>${e(i.product_name)}</td><td>${i.quantity / 1000}</td><td>${m(i.unit_price)}</td><td>${m(i.total)}</td></tr>`).join("")}</tbody></table><hr><div class="totals"><div><span>Subtotal</span><span>${m(sale.items.reduce((a: number, i: Row) => a + Math.round((i.unit_price * i.quantity) / 1000), 0))}</span></div><div><span>Discount</span><span>${m(sale.items.reduce((a: number, i: Row) => a + i.discount, 0))}</span></div><div class="grand"><span>Grand total (PKR)</span><span>${m(sale.total)}</span></div><div><span>Paid</span><span>${m(sale.received ?? sale.paid)}</span></div><div><span>Change</span><span>${m(sale.change_due ?? sale.change ?? 0)}</span></div><div><span>Credit balance</span><span>${m(sale.total - sale.paid)}</span></div></div><div>Payment: ${e(sale.payment_method)}</div><hr><footer>${e(settings.receipt_footer).replaceAll("\n", "<br>")}</footer><hr></body></html>`;
}
