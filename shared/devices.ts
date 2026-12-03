export type ReceiptDeviceSettings = {
  printer: string;
  receipt_width: "58" | "80";
  // Retained for compatibility with saved device settings; receipts always print directly.
  receipt_direct_print: boolean;
};

export type StorePrinter = {
  name: string;
  displayName: string;
  isDefault: boolean;
  problem: string;
};

export type DeviceSetup = ReceiptDeviceSettings & {
  scanner_suffix: "enter" | "tab";
  scanner_auto_focus: boolean;
};

export type DeviceStatus = {
  settings: DeviceSetup;
  printers: StorePrinter[];
};

export function isScanTerminator(key: string, suffix: string = "enter") {
  return key === (suffix === "tab" ? "Tab" : "Enter");
}
