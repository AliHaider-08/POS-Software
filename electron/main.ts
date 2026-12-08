import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  protocol,
  powerMonitor,
  session,
} from "electron";
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { z, ZodError } from "zod";
import bwipjs from "bwip-js/node";
import { openDatabase } from "./database";
import { StoreService } from "./service";
import {
  configureBackup,
  configureDriveBackup,
  disconnectDriveBackup,
  migrateBackupDestinations,
  exportBackup,
  configureBackupProtection,
  withReadableBackup,
  backupWarning,
  createBackup,
  csv,
  escapeHTML,
  parseCSV,
  pdfReport,
  reportValue,
  receiptHTML,
  restoreBackup,
  runAutomaticBackup,
  stamp,
  validateBackup,
} from "./files";
import * as V from "../shared/validation";
import type { Row, Result } from "../shared/types";
import type { ReceiptDeviceSettings } from "../shared/devices";
import {
  describePrinters,
  getSystemPrinters,
  receiptPrintOptions,
  resolveReceiptPrinter,
} from "./printing";

protocol.registerSchemesAsPrivileged([
  {
    scheme: "store",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);
app.setName("SaleemSuperStore");
const root =
  process.env.SALEEM_TEST_DATA && !app.isPackaged
    ? resolve(process.env.SALEEM_TEST_DATA)
    : join(app.getPath("appData"), "SaleemSuperStore");
app.setPath("userData", root);
const databasePath = join(root, "database", "saleem_store.db");
for (const folder of [
  "database",
  "backups",
  "exports",
  "receipts",
  "logs",
  "settings",
])
  mkdirSync(join(root, folder), { recursive: true });
const log = (error: unknown) =>
  appendFileSync(
    join(root, "logs", `${new Date().toISOString().slice(0, 10)}.log`),
    `${new Date().toISOString()} ${error instanceof Error ? error.stack : String(error)}\n`,
  );
process.on("uncaughtException", (error) => {
  log(error);
  dialog.showErrorBox(
    "Devzone POS",
    "An unexpected error occurred. Please restart the application. Your saved data is retained.",
  );
});
process.on("unhandledRejection", log);
let store: StoreService;
let mainWindow: BrowserWindow;
let backupError = "";
let closingApproved = false;
let closePromptPending = false;
// Existing isolated automation can close its disposable stores without a
// dialog. Dedicated shutdown tests opt in. Installed client builds always ask.
const shouldPromptForBackup = () =>
  store?.status().initialized &&
  (app.isPackaged ||
    !process.env.SALEEM_TEST_DATA ||
    process.env.SALEEM_TEST_CLOSE_PROMPT === "1");

async function backUpSavedRecords() {
  try {
    const directory = store.settings().backup_directory;
    const file = directory
      ? await createBackup(store, databasePath, directory)
      : await configureBackup(store, databasePath, join(root, "backups"));
    backupError = "";
    return file;
  } catch (error) {
    backupError = error instanceof Error ? error.message : "Backup failed.";
    throw error;
  }
}

async function requestCloseWithBackup() {
  if (closePromptPending || closingApproved) return;
  closePromptPending = true;
  try {
    await exclusive(async () => {
      const choice = await dialog.showMessageBox(mainWindow, {
        type: "question",
        title: "Back up before closing",
        message: "Would you like to back up your store before closing?",
        detail:
          "Back up & close creates and verifies a copy of your saved records. Keep your backup drive connected. Unsaved forms are not included.",
        buttons: ["Back up & close", "Cancel", "Close without backup"],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      });
      if (choice.response !== 0 && choice.response !== 2) return;
      if (choice.response === 0) {
        try {
          await backUpSavedRecords();
          const driveError = store.settings().backup_drive_error;
          if (driveError) {
            await dialog.showMessageBox(mainWindow, {
              type: "warning",
              title: "Local backup saved — Drive copy needs attention",
              message:
                "Your local backup is safe. The Google Drive folder copy failed, so the app will stay open.",
              detail: `${driveError}\nReconnect the Drive folder and retry, or choose Close without backup to exit with only the saved local copy.`,
              buttons: ["OK"],
            });
            return;
          }
        } catch (error) {
          backupError =
            error instanceof Error ? error.message : "Backup failed.";
          log(error);
          await dialog.showMessageBox(mainWindow, {
            type: "error",
            title: "Backup failed — app kept open",
            message:
              "Your backup could not be completed. The app will stay open.",
            detail: `${backupError}\nReconnect your backup drive or choose another folder in Backup & Restore, then try closing again.`,
            buttons: ["OK"],
          });
          return;
        }
      }
      closingApproved = true;
      mainWindow.close();
    });
  } catch (error) {
    log(error);
  } finally {
    closePromptPending = false;
  }
}
let queue: Promise<unknown> = Promise.resolve();
let queuedOperations = 0;
function exclusive<T>(work: () => Promise<T> | T): Promise<T> {
  if (queuedOperations >= 100)
    return Promise.reject(
      new Error("The system is busy. Please try again shortly."),
    );
  queuedOperations++;
  const current = queue.then(work).finally(() => {
    queuedOperations--;
  });
  queue = current.catch(() => undefined);
  return current;
}
async function printHTML(html: string, thermal?: ReceiptDeviceSettings) {
  const printer = thermal
    ? resolveReceiptPrinter(
        await getSystemPrinters(mainWindow.webContents),
        thermal.printer,
      )
    : null;
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  try {
    await win.loadURL(
      "data:text/html;charset=utf-8," + encodeURIComponent(html),
    );
    const options =
      thermal && printer
        ? receiptPrintOptions(thermal, printer)
        : { silent: false, printBackground: true };
    await new Promise<void>((resolve, reject) =>
      win.webContents.print(options, (ok, error) =>
        ok
          ? resolve()
          : reject(
              new Error(
                thermal
                  ? `Receipt printing did not complete: ${error || "Print job cancelled"}. Check the printer and retry this receipt; do not create the sale again.`
                  : error || "Printing cancelled.",
              ),
            ),
      ),
    );
  } finally {
    win.destroy();
  }
}
async function systemAction(action: string, payload: unknown) {
  store.requireOperation(action);
  if (action === "receipt.print") {
    const p = z.object({ id: V.id, change: V.money.default(0) }).parse(payload);
    const sale = store.dispatch("sale.detail", p.id);
    await printHTML(receiptHTML(sale), V.receiptDevice.parse(store.settings()));
    store.audit("receipt_printed", { id: p.id });
    return;
  }
  if (action === "receipt.pdf") {
    const p = V.id.parse(payload);
    const sale = store.dispatch("sale.detail", p);
    const saved = await dialog.showSaveDialog(mainWindow, {
      defaultPath: join(root, "receipts", `${sale.invoice}.pdf`),
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (saved.canceled) return null;
    const win = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    try {
      await win.loadURL(
        "data:text/html;charset=utf-8," + encodeURIComponent(receiptHTML(sale)),
      );
      const receiptHeight = await win.webContents.executeJavaScript(
        "Math.ceil(document.querySelector('.receipt').getBoundingClientRect().height)",
      );
      writeFileSync(
        saved.filePath!,
        await win.webContents.printToPDF({
          printBackground: true,
          pageSize: {
            width: Number(store.settings().receipt_width) / 25.4,
            height:
              Math.min(
                250,
                Math.max(80, Math.ceil((receiptHeight * 25.4) / 96 + 8)),
              ) / 25.4,
          },
          margins: { top: 0, bottom: 0, left: 0, right: 0 },
        }),
      );
      return saved.filePath;
    } finally {
      win.destroy();
    }
  }
  if (action === "printers") return getSystemPrinters(mainWindow.webContents);
  if (action === "devices.status") {
    return {
      settings: V.deviceSetup.parse(store.settings()),
      printers: describePrinters(
        await getSystemPrinters(mainWindow.webContents),
      ),
    };
  }
  if (action === "devices.save") {
    const settings = V.deviceSetup.parse(payload);
    const printers = await getSystemPrinters(mainWindow.webContents);
    if (settings.printer && !printers.some((p) => p.name === settings.printer))
      throw new Error(
        "That printer is no longer available in Windows. Reconnect it and refresh the printer list before saving.",
      );
    store.dispatch("devices.save", settings);
    return V.deviceSetup.parse(store.settings());
  }
  if (action === "devices.testPrint") {
    const settings = V.receiptDevice.parse(payload);
    const html = receiptHTML({
      settings: {
        ...store.settings(),
        ...settings,
        receipt_footer:
          "PRINTER TEST — NOT A SALE\nCheck the text, paper width and margins.",
      },
      invoice: "PRINTER TEST — NOT A SALE",
      created_at: new Date().toLocaleString("sv-SE"),
      cashier: store.user!.name,
      customer: "Device setup",
      items: [
        {
          product_name: "Receipt printer test",
          quantity: 1000,
          unit_price: 0,
          discount: 0,
          total: 0,
        },
      ],
      total: 0,
      paid: 0,
      received: 0,
      change_due: 0,
      payment_method: "Test only",
    });
    await printHTML(html, settings);
    store.audit("printer_test_sent", {
      printer: settings.printer,
      width: settings.receipt_width,
    });
    return;
  }
  if (action === "app.info")
    return { version: app.getVersion(), database: databasePath };
  if (action === "password.change") return store.dispatch(action, payload);
  store.requireAdmin();
  switch (action) {
    case "purchase.print": {
      const p = V.id.parse(payload);
      const invoice = store.dispatch("purchase.detail", p);
      if (!invoice.invoice) throw new Error("Purchase invoice not found.");
      const e = escapeHTML;
      const m = (v: number) => `PKR ${(v / 100).toFixed(2)}`;
      const settings = store.settings();
      await printHTML(
        `<html><head><style>body{font:13px 'Segoe UI';margin:35px;color:#343034}h1{color:#702638}table{border-collapse:collapse;width:100%;margin:30px 0}td,th{border-bottom:1px solid #eee;padding:12px;text-align:left}</style></head><body><h1>${e(settings.business_name)}</h1><p>${e(settings.address)} ${e(settings.phone)}</p><h2>Purchase invoice ${e(invoice.invoice)}</h2><p>Supplier: ${e(invoice.supplier)} · Date: ${e(invoice.date)}</p><p>Supplier reference: ${e(invoice.reference)}</p><table><thead><tr><th>Product</th><th>Batch</th><th>Expiry</th><th>Quantity</th><th>Unit cost</th><th>Total</th></tr></thead><tbody>${invoice.items.map((i: Row) => `<tr><td>${e(i.product)}</td><td>${e(i.batch_number)}</td><td>${e(i.expiry_date)}</td><td>${i.quantity / 1000}</td><td>${m(i.unit_cost)}</td><td>${m(i.total)}</td></tr>`).join("")}</tbody></table><p>Total: <b>${m(invoice.total)}</b></p><p>Paid (${e(invoice.payment_method)}): ${m(invoice.paid)}</p><p>Credit on invoice: ${m(invoice.total - invoice.paid)}</p></body></html>`,
      );
      store.audit("purchase_printed", { id: p });
      return;
    }
    case "khata.export": {
      const p = V.khataPeriod.extend({ customer_id: V.id }).parse(payload);
      const detail = store.dispatch("khata.detail", p);
      const rows = [
        {
          date: detail.from,
          reference: "Opening",
          description: "Balance brought forward",
          debit: 0,
          credit: 0,
          balance: detail.opening,
        },
        ...detail.events.map((e: Row) => ({
          date: e.date,
          reference: e.reference,
          description: `${e.type}${e.description ? ` · ${e.description}` : ""}`,
          debit: e.debit,
          credit: e.credit,
          balance: e.balance,
        })),
        {
          date: detail.to,
          reference: "Closing",
          description: "Month closing balance",
          debit: 0,
          credit: 0,
          balance: detail.closing,
        },
      ];
      const saved = await dialog.showSaveDialog(mainWindow, {
        defaultPath: join(
          root,
          "exports",
          `customer-${p.customer_id}-khata-${p.month}.pdf`,
        ),
        filters: [{ name: "PDF statement", extensions: ["pdf"] }],
      });
      if (saved.canceled) return null;
      await pdfReport(
        saved.filePath!,
        `${detail.party.name} · Khata ${p.month}`,
        rows,
        store.settings(),
      );
      store.audit("khata_exported", p);
      return saved.filePath;
    }
    case "party.export": {
      const p = z
        .object({ kind: z.enum(["customer", "supplier"]), id: V.id })
        .parse(payload);
      const ledger = store.dispatch("party.ledger", p);
      if (!ledger.party) throw new Error("Contact not found.");
      let balance = ledger.party.opening_balance;
      const events: Row[] = [
        ...(ledger.manual_entries || []).map((entry: Row) => ({
          date: entry.date,
          reference: `KH-${entry.id}`,
          type: "Past udhar",
          debit: entry.amount,
          credit: 0,
          order: 1,
        })),
        ...ledger.transactions.map((t: Row) => ({
          date: t.created_at,
          reference: t.invoice,
          type: p.kind === "customer" ? "Sale" : "Purchase",
          debit: t.total,
          credit: 0,
          order: 1,
        })),
        ...ledger.payments
          .filter((payment: Row) => payment.kind !== "refund")
          .map((payment: Row) => ({
            date: payment.date || payment.created_at,
            reference: payment.note || payment.payment_method,
            type: "Payment",
            debit: 0,
            credit: payment.amount,
            order: 2,
          })),
        ...ledger.returns.map((r: Row) => ({
          date: r.created_at,
          reference: r.invoice,
          type: "Credit adjustment (return)",
          debit: 0,
          credit: r.credit_refund,
          order: 3,
        })),
      ].sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
      const rows: Row[] = [
        {
          date: "Opening",
          reference: "",
          type: "Opening balance",
          debit: balance,
          credit: 0,
          balance,
        },
      ];
      for (const event of events) {
        balance += event.debit - event.credit;
        rows.push({
          date: event.date,
          reference: event.reference,
          type: event.type,
          debit: event.debit,
          credit: event.credit,
          balance,
        });
      }
      const saved = await dialog.showSaveDialog(mainWindow, {
        defaultPath: join(root, "exports", `${p.kind}-${p.id}-statement.pdf`),
        filters: [{ name: "PDF statement", extensions: ["pdf"] }],
      });
      if (saved.canceled) return null;
      await pdfReport(
        saved.filePath!,
        `${ledger.party.name} · ${p.kind} statement`,
        rows,
        store.settings(),
      );
      return saved.filePath;
    }
    case "backup.status": {
      const settings = store.settings();
      let versions: Row[] = [];
      let error = backupError;
      try {
        if (settings.backup_directory)
          versions = readdirSync(settings.backup_directory)
            .filter((name) => /^saleem-backup-.+\.(db|posbak)$/.test(name))
            .map((name) => ({
              name,
              size: statSync(join(settings.backup_directory, name)).size,
            }))
            .sort((a, b) => b.name.localeCompare(a.name));
        if (settings.backup_directory && !versions.length)
          error =
            "No backups found in this folder. Select Back up now to create one.";
      } catch {
        error =
          "Backup folder is unavailable. Reconnect its drive or choose another backup folder.";
      }
      const drive = {
        directory: settings.backup_drive_directory || "",
        last: settings.backup_drive_last || "",
        file: settings.backup_drive_file || "",
        error: settings.backup_drive_error || "",
      };
      if (drive.directory) {
        try {
          if (!statSync(drive.directory).isDirectory()) throw new Error();
          if (!drive.file || !statSync(join(drive.directory, drive.file)).size)
            drive.error =
              "The latest Drive folder copy is missing or empty. Select Back up now.";
          else if (drive.file !== settings.last_backup_file && !drive.error)
            drive.error =
              "The latest local backup has not been copied to the Drive folder yet. It will retry while the app is open.";
        } catch {
          drive.error =
            "Google Drive backup folder or its latest copy is unavailable. Reconnect it and select Back up now.";
        }
      }
      return {
        directory: settings.backup_directory,
        encrypted: !!store.one(
          "SELECT 1 FROM settings WHERE key='backup_encryption_key'",
        ),
        retention: settings.backup_retention || 0,
        retentionWarning: [
          settings.backup_retention_warning,
          settings.backup_drive_retention_warning,
        ]
          .filter(Boolean)
          .join(" "),
        provider:
          settings.backup_provider === "google-drive"
            ? "google-drive"
            : "local",
        last: settings.last_backup,
        error: backupWarning(settings, versions, error),
        versions,
        drive,
        integrity: store.db.pragma("quick_check", { simple: true }),
        database: databasePath,
      };
    }
    case "backup.choose":
    case "backup.chooseGoogleDrive": {
      const googleDrive = action === "backup.chooseGoogleDrive";
      const selected = await dialog.showOpenDialog(mainWindow, {
        title: googleDrive
          ? "Choose POS Backups inside your mirrored Google Drive folder"
          : "Choose backup folder, for example E:\\POS backup",
        properties: ["openDirectory", "createDirectory"],
      });
      if (selected.canceled || !selected.filePaths[0]) return null;
      const directory = selected.filePaths[0];
      if (googleDrive) {
        if (!store.settings().backup_directory)
          await configureBackup(store, databasePath, join(root, "backups"));
        await configureDriveBackup(store, databasePath, directory);
      } else await configureBackup(store, databasePath, directory);
      backupError = "";
      return directory;
    }
    case "backup.create": {
      return backUpSavedRecords();
    }
    case "backup.disconnectGoogleDrive":
      return disconnectDriveBackup(store);
    case "backup.export": {
      const encrypted = !!store.one(
        "SELECT 1 FROM settings WHERE key='backup_encryption_key'",
      );
      const extension = encrypted ? "posbak" : "db";
      const selected = await dialog.showSaveDialog(mainWindow, {
        title: "Export a verified database backup",
        defaultPath: join(
          root,
          "exports",
          `saleem-export-${stamp()}.${extension}`,
        ),
        filters: [
          {
            name: encrypted ? "Encrypted POS backup" : "POS database backup",
            extensions: [extension],
          },
        ],
      });
      if (selected.canceled || !selected.filePath) return null;
      return exportBackup(store, databasePath, selected.filePath);
    }
    case "backup.protection.save":
      return configureBackupProtection(store, payload);
    case "backup.validate": {
      const selected = await dialog.showOpenDialog(mainWindow, {
        properties: ["openFile"],
        filters: [{ name: "POS backup", extensions: ["db", "posbak"] }],
      });
      if (selected.canceled) return null;
      const p = z
        .object({ passphrase: z.string().max(200).optional() })
        .parse(payload || {});
      await withReadableBackup(
        selected.filePaths[0],
        join(root, "database"),
        p.passphrase,
        validateBackup,
      );
      return "Backup integrity and schema checks passed.";
    }
    case "backup.restore": {
      const selected = await dialog.showOpenDialog(mainWindow, {
        title: "Select a backup to restore",
        properties: ["openFile"],
        filters: [{ name: "POS backup", extensions: ["db", "posbak"] }],
      });
      if (selected.canceled) return null;
      const p = z
        .object({ passphrase: z.string().max(200).optional() })
        .parse(payload || {});
      return withReadableBackup(
        selected.filePaths[0],
        join(root, "database"),
        p.passphrase,
        async (filename) => {
          validateBackup(filename);
          const confirmation = await dialog.showMessageBox(mainWindow, {
            type: "warning",
            buttons: ["Cancel", "Restore backup"],
            defaultId: 0,
            cancelId: 0,
            title: "Restore database",
            message: "Replace current business data with this backup?",
            detail:
              "A recovery copy of your current database will be saved first. You will need to sign in again.",
          });
          if (confirmation.response !== 1) return null;
          await restoreBackup(store, databasePath, filename);
          migrateBackupDestinations(store, join(root, "backups"));
          return true;
        },
      );
    }
    case "backup.integrity": {
      const result = store.db.pragma("integrity_check", { simple: true });
      const fk = store.db.pragma("foreign_key_check") as unknown[];
      if (result !== "ok" || fk.length)
        throw new Error(
          "Database integrity check failed. Please preserve backups and contact support.",
        );
      return "Database integrity and foreign key checks passed.";
    }
    case "report.export": {
      const p = z
        .object({
          type: V.text,
          from: V.date,
          to: V.date,
          format: z.enum(["csv", "pdf", "print"]),
          finance_token: z.string().min(1).max(128).optional(),
        })
        .parse(payload);
      const rows = store.report(p);
      const title = `${p.type.replaceAll("-", " ")} · ${p.from} to ${p.to}`;
      if (p.format === "print") {
        await printHTML(
          `<!doctype html><html><head><style>body{font:12px 'Segoe UI';}h1{color:#702638}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:8px;text-align:left}thead{display:table-header-group}</style></head><body><h1>${escapeHTML(store.settings().business_name)}</h1><h2>${escapeHTML(title)}</h2><p>Currency: PKR; quantities: selling units.</p><table><thead><tr>${Object.keys(
            rows[0] || {},
          )
            .map((k) => `<th>${escapeHTML(k)}</th>`)
            .join("")}</tr></thead><tbody>${rows
            .map(
              (r) =>
                `<tr>${Object.entries(r)
                  .map(
                    ([key, v]) =>
                      `<td>${escapeHTML(reportValue(key, v, store.settings()))}</td>`,
                  )
                  .join("")}</tr>`,
            )
            .join("")}</tbody></table></body></html>`,
        );
        return true;
      }
      const saved = await dialog.showSaveDialog(mainWindow, {
        defaultPath: join(root, "exports", `${p.type}-${stamp()}.${p.format}`),
        filters: [{ name: p.format.toUpperCase(), extensions: [p.format] }],
      });
      if (saved.canceled) return null;
      if (p.format === "csv") writeFileSync(saved.filePath!, csv(rows));
      else await pdfReport(saved.filePath!, title, rows, store.settings());
      return saved.filePath;
    }
    case "products.export": {
      const saved = await dialog.showSaveDialog(mainWindow, {
        defaultPath: join(root, "exports", "products.csv"),
        filters: [{ name: "CSV", extensions: ["csv"] }],
      });
      if (saved.canceled) return null;
      writeFileSync(
        saved.filePath!,
        csv(
          store.products().map((p) => ({
            name: p.family_name || p.name,
            variant: p.variant,
            barcode: p.barcode,
            category: p.category,
            brand: p.brand,
            unit: p.unit,
            purchase_price: (p.purchase_price / 100).toFixed(2),
            selling_price: (p.selling_price / 100).toFixed(2),
            min_stock: p.min_stock / 1000,
            expiry_tracking: !!p.expiry_tracking,
            description: p.description,
            active: !!p.active,
          })),
          [
            "name",
            "variant",
            "barcode",
            "category",
            "brand",
            "unit",
            "purchase_price",
            "selling_price",
            "min_stock",
            "expiry_tracking",
            "description",
            "active",
          ],
        ),
      );
      return saved.filePath;
    }
    case "products.import": {
      const selected = await dialog.showOpenDialog(mainWindow, {
        filters: [{ name: "CSV", extensions: ["csv"] }],
        properties: ["openFile"],
      });
      if (selected.canceled) return null;
      const file = selected.filePaths[0];
      if (statSync(file).size > 5_000_000)
        throw new Error("CSV must be smaller than 5 MB.");
      const [headers, ...rows] = parseCSV(readFileSync(file, "utf8"));
      if (
        !headers ||
        ![
          "name",
          "barcode",
          "category",
          "unit",
          "purchase_price",
          "selling_price",
        ].every((k) => headers.includes(k))
      )
        throw new Error(
          "Required columns: name, barcode, category, unit, purchase_price, selling_price. Export products to obtain the template.",
        );
      if (rows.length > 10000)
        throw new Error("Import at most 10,000 products at once.");
      const hasVariant = headers.some((header) => header.trim() === "variant");
      const parsed = rows.map((r, index) => {
        const p = Object.fromEntries(
          headers.map((h, i) => [h.trim(), r[i]?.trim() || ""]),
        );
        const category = store.one(
          "SELECT id FROM categories WHERE name=? COLLATE NOCASE",
          p.category,
        );
        const unit = store.one("SELECT id FROM units WHERE name=?", p.unit);
        if (!category || !unit)
          throw new Error(`CSV row ${index + 2}: unknown category or unit.`);
        const existing = p.barcode
          ? store.one(
              "SELECT p.id,p.name,p.family_id,p.variant,f.name AS family_name FROM barcodes b JOIN products p ON p.id=b.product_id LEFT JOIN product_families f ON f.id=p.family_id WHERE b.code=?",
              p.barcode,
            )
          : null;
        return V.product.parse({
          id: existing?.id,
          name:
            !hasVariant && existing?.family_id ? existing.family_name : p.name,
          variant: hasVariant ? p.variant || "" : existing?.variant || "",
          barcode: p.barcode,
          category_id: category.id,
          brand: p.brand || "",
          unit_id: unit.id,
          purchase_price: Math.round(Number(p.purchase_price) * 100),
          selling_price: Math.round(Number(p.selling_price) * 100),
          min_stock: Math.round(Number(p.min_stock || 0) * 1000),
          expiry_tracking: p.expiry_tracking === "true",
          description: p.description || "",
          active: p.active !== "false",
        });
      });
      store.db.transaction(() => {
        for (const p of parsed) store.saveProduct(p);
        store.audit("products_imported", { count: parsed.length });
      })();
      return parsed.length;
    }
    case "barcode.print": {
      const p = z
        .object({
          product_id: V.id,
          copies: z.number().int().min(1).max(200),
          format: z
            .enum(["code128", "ean13", "ean8", "upca"])
            .default("code128"),
        })
        .parse(payload);
      const product = store.products().find((v) => v.id === p.product_id);
      if (!product?.barcode)
        throw new Error("Register a barcode for this product first.");
      const image = await bwipjs.toBuffer({
        bcid: p.format,
        text: product.barcode,
        scale: 2,
        height: 10,
        includetext: true,
        textxalign: "center",
      });
      const label = `<div style="display:inline-block;width:48mm;height:28mm;padding:3mm;box-sizing:border-box;text-align:center;break-inside:avoid"><b>${escapeHTML(product.name)}</b><br><img style="max-width:42mm;height:15mm" src="data:image/png;base64,${image.toString("base64")}"><div>PKR ${(product.selling_price / 100).toFixed(2)}</div></div>`;
      await printHTML(
        `<html><body style="font:10px 'Segoe UI';margin:0">${label.repeat(p.copies)}</body></html>`,
      );
      return;
    }
    case "logo.choose": {
      const selected = await dialog.showOpenDialog(mainWindow, {
        properties: ["openFile"],
        filters: [
          { name: "Business logo", extensions: ["png", "jpg", "jpeg"] },
        ],
      });
      if (selected.canceled) return null;
      const file = selected.filePaths[0];
      if (statSync(file).size > 3 * 1024 * 1024)
        throw new Error("Choose a logo that is 3 MB or smaller.");
      const ext = extname(file).toLowerCase();
      if (![".png", ".jpg", ".jpeg"].includes(ext))
        throw new Error("Choose PNG or JPEG.");
      const data = `data:image/${ext === ".png" ? "png" : "jpeg"};base64,${readFileSync(file).toString("base64")}`;
      store.run(
        "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        "logo_data",
        JSON.stringify(data),
      );
      copyFileSync(file, join(root, "settings", "logo" + ext));
      store.audit("logo_changed", {});
      return data;
    }
    default:
      throw new Error("Unknown operation.");
  }
}
async function automaticBackup() {
  try {
    const snapshot = await runAutomaticBackup(store, databasePath);
    if (snapshot) backupError = "";
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Automatic backup failed.";
    if (message !== backupError) log(error);
    backupError = message;
  }
}
const systemActions = new Set([
  "khata.export",
  "purchase.print",
  "party.export",
  "receipt.print",
  "receipt.pdf",
  "printers",
  "devices.status",
  "devices.save",
  "devices.testPrint",
  "app.info",
  "backup.status",
  "backup.choose",
  "backup.chooseGoogleDrive",
  "backup.disconnectGoogleDrive",
  "backup.export",
  "backup.create",
  "backup.protection.save",
  "backup.validate",
  "backup.restore",
  "backup.integrity",
  "report.export",
  "products.export",
  "products.import",
  "barcode.print",
  "logo.choose",
]);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app
    .whenReady()
    .then(async () => {
      store = new StoreService(openDatabase(databasePath));
      migrateBackupDestinations(store, join(root, "backups"));
      powerMonitor.on("lock-screen", () => store.lockSession("windows_lock"));
      const rendererRoot = resolve(__dirname, "../dist");
      protocol.handle("store", (request) => {
        const url = new URL(request.url);
        if (url.host !== "app")
          return new Response("Forbidden", { status: 403 });
        const file = resolve(
          rendererRoot,
          "." +
            decodeURIComponent(
              url.pathname === "/" ? "/index.html" : url.pathname,
            ),
        );
        if (!file.startsWith(rendererRoot + sep))
          return new Response("Forbidden", { status: 403 });
        try {
          return new Response(readFileSync(file), {
            headers: {
              "Content-Type":
                (
                  {
                    ".html": "text/html; charset=utf-8",
                    ".js": "text/javascript; charset=utf-8",
                    ".css": "text/css; charset=utf-8",
                    ".png": "image/png",
                    ".svg": "image/svg+xml",
                    ".ico": "image/x-icon",
                  } as Record<string, string>
                )[extname(file)] || "application/octet-stream",
            },
          });
        } catch {
          return new Response("Not found", { status: 404 });
        }
      });
      session.defaultSession.setPermissionRequestHandler(
        (_wc, _permission, callback) => callback(false),
      );
      session.defaultSession.setPermissionCheckHandler(() => false);
      session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
        const u = new URL(details.url);
        const allowed =
          u.protocol === "store:" ||
          u.protocol === "data:" ||
          (!app.isPackaged && u.hostname === "127.0.0.1" && u.port === "5173");
        callback({ cancel: !allowed });
      });
      mainWindow = new BrowserWindow({
        width: 1440,
        height: 940,
        minWidth: 1040,
        minHeight: 700,
        title: "Devzone POS",
        backgroundColor: "#F5F1F2",
        icon: join(__dirname, "../assets/icon.ico"),
        autoHideMenuBar: true,
        webPreferences: {
          preload: join(__dirname, "preload.cjs"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          webSecurity: true,
        },
      });
      mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      mainWindow.on("close", (event) => {
        if (!closingApproved && shouldPromptForBackup()) {
          event.preventDefault();
          void requestCloseWithBackup();
        }
      });
      mainWindow.webContents.on("will-navigate", (event) =>
        event.preventDefault(),
      );
      mainWindow.webContents.on("will-attach-webview", (event) =>
        event.preventDefault(),
      );
      ipcMain.handle(
        "store:request",
        async (event, action: unknown, payload: unknown): Promise<Result> => {
          try {
            const expected =
              process.env.VITE_DEV_SERVER_URL && !app.isPackaged
                ? "http://127.0.0.1:5173"
                : "store://app";
            const sender = event.senderFrame;
            if (
              event.sender !== mainWindow.webContents ||
              !sender ||
              sender !== event.sender.mainFrame
            )
              throw new Error("Untrusted request.");
            const senderURL = new URL(sender.url);
            const trusted =
              expected === "store://app"
                ? senderURL.protocol === "store:" &&
                  senderURL.hostname === "app" &&
                  !senderURL.username &&
                  !senderURL.password &&
                  !senderURL.port
                : senderURL.origin === expected;
            if (!trusted) throw new Error("Untrusted request.");
            if (
              typeof action !== "string" ||
              action.length > 80 ||
              JSON.stringify(payload ?? {}).length > 1_500_000
            )
              throw new Error("Invalid request.");
            return await exclusive(async () => ({
              ok: true as const,
              data: systemActions.has(action)
                ? await systemAction(action, payload)
                : store.dispatch(action, payload),
            }));
          } catch (error) {
            log(error);
            const message =
              error instanceof ZodError
                ? error.issues
                    .map((v) => `${v.path.join(".") || "Input"}: ${v.message}`)
                    .slice(0, 3)
                    .join("; ")
                : error instanceof Error
                  ? error.message
                  : "Operation failed.";
            return {
              ok: false,
              error: message.includes("one_open_register")
                ? "The cash register is already open."
                : message.includes("UNIQUE constraint")
                  ? "That barcode, username, or name is already registered."
                  : message.includes("FOREIGN KEY constraint")
                    ? "This record is referenced by another record."
                    : message.includes("one_open_register")
                      ? "The cash register is already open."
                      : message,
            };
          }
        },
      );
      await mainWindow.loadURL(
        process.env.VITE_DEV_SERVER_URL && !app.isPackaged
          ? process.env.VITE_DEV_SERVER_URL
          : "store://app/index.html",
      );
      void exclusive(automaticBackup);
      const timer = setInterval(
        () => void exclusive(automaticBackup),
        60 * 1000,
      );
      timer.unref();
    })
    .catch((error) => {
      log(error);
      dialog.showErrorBox("Unable to start", error.message);
      app.quit();
    });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", (event) => {
    if (
      !closingApproved &&
      shouldPromptForBackup() &&
      mainWindow &&
      !mainWindow.isDestroyed()
    ) {
      event.preventDefault();
      void requestCloseWithBackup();
    }
  });
  app.on("will-quit", () => {
    try {
      store?.db.close();
    } catch {}
  });
}
