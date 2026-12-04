import { describe, expect, it } from "vitest";
import type { SystemPrinter } from "../electron/printing";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  printerProblem,
  receiptPrintOptions,
  resolveReceiptPrinter,
} from "../electron/printing";
import { isScanTerminator } from "../shared/devices";
import { deviceSetup } from "../shared/validation";
import { openDatabase } from "../electron/database";
import { StoreService } from "../electron/service";

const printer = (
  name: string,
  status = 0,
  isDefault = false,
): SystemPrinter => ({
  name,
  displayName: name,
  description: "",
  status,
  isDefault,
  options: {},
});

describe("client laptop devices", () => {
  it("never falls back to a different printer when a configured receipt printer disappears", () => {
    const defaultPrinter = printer("Office A4", 0, true);
    expect(() =>
      resolveReceiptPrinter([defaultPrinter], "USB Receipt"),
    ).toThrow('"USB Receipt" is missing');
    expect(resolveReceiptPrinter([defaultPrinter], "").name).toBe("Office A4");
    expect(() => resolveReceiptPrinter([], "")).toThrow(
      "No Windows default printer",
    );
  });
  it("reports offline, paper-out and paused conditions without blocking busy printers", () => {
    expect(printerProblem(0x80 | 0x200, "win32")).toContain("Offline");
    expect(printerProblem(0x10, "win32")).toContain("Out of paper");
    expect(printerProblem(1, "win32")).toContain("paused");
    expect(printerProblem(0x200 | 0x400, "win32")).toBe("");
    expect(printerProblem(0x80, "linux")).toBe("");
    if (process.platform === "win32")
      expect(() =>
        resolveReceiptPrinter([printer("USB", 0x80)], "USB"),
      ).toThrow("Offline");
  });
  it("prints one copy using the selected driver's paper size for both receipt widths", () => {
    const device = printer("POS-58 driver");
    const options = receiptPrintOptions(
      { printer: device.name, receipt_width: "58", receipt_direct_print: true },
      device,
    );
    expect(options).toMatchObject({
      deviceName: "POS-58 driver",
      silent: true,
      copies: 1,
      usePrinterDefaultPageSize: true,
      margins: { marginType: "none" },
    });
    expect(options).not.toHaveProperty("pageSize");
    expect(
      receiptPrintOptions(
        {
          printer: device.name,
          receipt_width: "80",
          receipt_direct_print: false,
        },
        device,
      ),
    ).toMatchObject({
      silent: true,
      usePrinterDefaultPageSize: true,
    });
    expect(
      deviceSetup.safeParse({
        printer: "",
        receipt_width: "58",
        receipt_direct_print: true,
        scanner_suffix: "enter",
        scanner_auto_focus: true,
      }).success,
    ).toBe(true);
  });
  it("handles only the chosen scanner ending key so ordinary Tab navigation remains available", () => {
    expect(isScanTerminator("Enter")).toBe(true);
    expect(isScanTerminator("Tab")).toBe(false);
    expect(isScanTerminator("Tab", "tab")).toBe(true);
    expect(isScanTerminator("Enter", "tab")).toBe(false);
  });
  it("persists hardware choices across restarts without changing business data or allowing cashier setup", () => {
    const filename = join(
      mkdtempSync(join(tmpdir(), "saleem-devices-")),
      "store.db",
    );
    let store = new StoreService(openDatabase(filename));
    try {
      store.dispatch("setup", {
        username: "owner",
        name: "Owner",
        password: "owner-password",
      });
      const settings = {
        printer: "USB Receipt",
        receipt_width: "58",
        receipt_direct_print: false,
        scanner_suffix: "tab",
        scanner_auto_focus: true,
      };
      store.dispatch("devices.save", settings);
      store.db.close();
      store = new StoreService(openDatabase(filename));
      expect(store.settings()).toMatchObject({
        ...settings,
        receipt_direct_print: true,
      });
      expect(store.one("SELECT COUNT(*) AS n FROM sales").n).toBe(0);
      expect(store.one("SELECT COUNT(*) AS n FROM products").n).toBe(0);
      expect(() => store.dispatch("devices.save", settings)).toThrow(
        "Please sign in",
      );
      store.dispatch("login", {
        username: "owner",
        password: "owner-password",
      });
      store.dispatch("user.save", {
        username: "cashier",
        name: "Cashier",
        role: "cashier",
        password: "cashier-password",
      });
      store.dispatch("logout");
      store.dispatch("login", {
        username: "cashier",
        password: "cashier-password",
      });
      for (const action of [
        "devices.save",
        "devices.status",
        "devices.testPrint",
      ])
        expect(() => store.requireOperation(action)).toThrow("POS only");
    } finally {
      if (store.db.open) store.db.close();
    }
  });
});
