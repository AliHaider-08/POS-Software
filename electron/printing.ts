import type {
  PrinterInfo,
  WebContents,
  WebContentsPrintOptions,
} from "electron";
import { execFile } from "node:child_process";
import type { ReceiptDeviceSettings, StorePrinter } from "../shared/devices";

export type SystemPrinter = PrinterInfo & {
  isDefault: boolean;
  status: number;
};

export async function getSystemPrinters(
  contents: Pick<WebContents, "getPrintersAsync">,
): Promise<SystemPrinter[]> {
  const printers = await contents.getPrintersAsync();
  // Current Electron exposes printer names; obtain Windows status/default separately.
  let windows: {
    DefaultPrinter?: string;
    Printers?: { Name: string; Status: number }[];
  } = {};
  if (process.platform === "win32" && printers.length) {
    const command =
      "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $taskDefault=(Get-CimInstance Win32_Printer -Filter 'Default=True' | Select-Object -First 1 -ExpandProperty Name); @{DefaultPrinter=$taskDefault;Printers=@(Get-Printer | ForEach-Object {@{Name=$_.Name;Status=[int]$_.PrinterStatus}})} | ConvertTo-Json -Depth 4 -Compress";
    try {
      const output = await new Promise<string>((resolve, reject) =>
        execFile(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-Command", command],
          { windowsHide: true, timeout: 8000, maxBuffer: 1024 * 1024 },
          (error, stdout) => (error ? reject(error) : resolve(stdout)),
        ),
      );
      windows = JSON.parse(output.replace(/^\uFEFF/, ""));
    } catch {
      // Printer enumeration and explicit selection still work if WMI is unavailable.
    }
  }
  return printers.map((printer) => {
    const legacy = printer as PrinterInfo & {
      isDefault?: boolean;
      status?: number;
    };
    const state = windows.Printers?.find(
      (value) => value.Name === printer.name,
    );
    return {
      ...printer,
      isDefault: windows.DefaultPrinter === printer.name || !!legacy.isDefault,
      status: state?.Status ?? legacy.status ?? 0,
    };
  });
}

// Windows print-spooler status flags. Busy/printing are not failure states.
export function printerProblem(
  status: number,
  platform = process.platform,
): string {
  if (platform !== "win32") return "";
  for (const [flag, message] of [
    [0x80, "Offline. Check the printer power and connection."],
    [0x10, "Out of paper. Insert a receipt roll."],
    [0x8, "Paper jam. Clear the printer and try again."],
    [0x400000, "Printer cover is open."],
    [0x1, "Printing is paused in Windows."],
    [0x4, "This printer is being removed from Windows."],
    [0x1000, "Printer is unavailable."],
    [0x2, "Windows reports a printer error. Check the printer."],
    [
      0x100000,
      "Printer needs attention. Check the printer and its Windows queue.",
    ],
  ] as const) {
    if (status & flag) return message;
  }
  return "";
}

export function describePrinters(printers: SystemPrinter[]): StorePrinter[] {
  return printers.map((p) => ({
    name: p.name,
    displayName: p.displayName || p.name,
    isDefault: p.isDefault,
    problem: printerProblem(p.status),
  }));
}

export function resolveReceiptPrinter(
  printers: SystemPrinter[],
  name: string,
): SystemPrinter {
  const printer = name
    ? printers.find((p) => p.name === name)
    : printers.find((p) => p.isDefault);
  if (!printer) {
    throw new Error(
      name
        ? `Receipt printer "${name}" is missing from Windows. Reconnect it, install its driver if needed, and refresh Settings → Printer & scanner. Your sale is saved; retry printing the existing receipt.`
        : "No Windows default printer is available. Connect the receipt printer, install its Windows driver, then choose it in Settings → Printer & scanner.",
    );
  }
  const problem = printerProblem(printer.status);
  if (problem)
    throw new Error(
      `Receipt printer "${printer.displayName || printer.name}": ${problem} Your sale is saved; retry printing the existing receipt.`,
    );
  return printer;
}

export function receiptPrintOptions(
  settings: ReceiptDeviceSettings,
  printer: PrinterInfo,
  heightPx: number,
): WebContentsPrintOptions {
  return {
    silent: settings.receipt_direct_print,
    deviceName: printer.name,
    printBackground: true,
    color: false,
    copies: 1,
    margins: { marginType: "none" },
    pageSize: {
      width: Number(settings.receipt_width) * 1000,
      // Short receipts fit the roll; long bills paginate instead of being clipped.
      height: Math.min(
        297000,
        Math.max(80000, Math.ceil((heightPx * 25.4) / 96 + 6) * 1000),
      ),
    },
  };
}
