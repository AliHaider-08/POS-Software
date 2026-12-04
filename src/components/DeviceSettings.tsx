import { useEffect, useRef, useState } from "react";
import { Barcode, Printer, RefreshCw, Save } from "lucide-react";
import type { DeviceSetup, DeviceStatus } from "../../shared/devices";
import { isScanTerminator } from "../../shared/devices";
import { api, Section, useApp } from "../lib";

export default function DeviceSettings() {
  const [status, setStatus] = useState<DeviceStatus>();
  const [draft, setDraft] = useState<DeviceSetup>();
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [result, setResult] = useState("");
  const [scanResult, setScanResult] = useState("");
  const scan = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    let pending = false;
    async function load() {
      if (pending) return;
      pending = true;
      try {
        const value = await api<DeviceStatus>("devices.status");
        if (active) {
          setStatus(value);
          setDraft((current) => current ?? value.settings);
          setLoadError("");
        }
      } catch (e) {
        if (active)
          setLoadError(
            e instanceof Error
              ? e.message
              : "Could not read printers from Windows.",
          );
      } finally {
        pending = false;
        if (active) setLoading(false);
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 15000);
    window.addEventListener("focus", load);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [refresh]);

  const selected = status?.printers.find((p) =>
    draft?.printer ? p.name === draft.printer : p.isDefault,
  );
  const missing = !!draft?.printer && !selected;
  const unsaved = !!(
    draft &&
    status &&
    Object.entries(draft).some(
      ([key, value]) => value !== status.settings[key as keyof DeviceSetup],
    )
  );
  function change(patch: Partial<DeviceSetup>) {
    setDraft((value) => (value ? { ...value, ...patch } : value));
    setResult("");
  }
  async function operation(action: "devices.save" | "devices.testPrint") {
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    setResult("");
    try {
      if (action === "devices.save") {
        const saved = await api<DeviceSetup>(action, draft);
        setDraft(saved);
        setStatus((current) =>
          current ? { ...current, settings: saved } : current,
        );
        useApp.getState().refresh();
      } else {
        await api(action, draft);
      }
      setResult(
        action === "devices.save"
          ? "Printer and scanner settings saved on this laptop."
          : "Windows accepted the test print. Check the paper output and margins before using the printer for customers.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Device operation failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="device-setup">
      <div className="info-banner">
        Connect the devices to this laptop. Install the printer manufacturer's
        Windows driver, then refresh the list below. Set the scanner to USB
        keyboard mode using its manual.
      </div>
      {(error || loadError) && (
        <div className="error-box" role="alert">
          {error || loadError}
        </div>
      )}
      {result && (
        <p className="success-text" role="status">
          {result}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void operation("devices.save");
        }}
      >
        <fieldset disabled={busy || !draft}>
          <div className="two-columns settings-columns">
            <Section
              title="Receipt printer"
              subtitle="Choose and test the mini printer on the client laptop."
              actions={
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    setLoading(true);
                    setRefresh((v) => v + 1);
                  }}
                >
                  <RefreshCw size={16} />
                  {loading ? "Checking printers…" : "Refresh printers"}
                </button>
              }
            >
              <div className="settings-block">
                <label className="field">
                  <span>Receipt printer</span>
                  <select
                    aria-label="Receipt printer"
                    value={draft?.printer ?? ""}
                    onChange={(e) =>
                      change({
                        printer: e.target.value,
                        receipt_direct_print: true,
                      })
                    }
                  >
                    <option value="">Windows default printer</option>
                    {missing && (
                      <option value={draft?.printer}>
                        {draft?.printer} — missing on this laptop
                      </option>
                    )}
                    {status?.printers.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.displayName}
                        {p.isDefault ? " (Windows default)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="muted" aria-label="Saved receipt printer">
                  Saved receipt printer:{" "}
                  {status?.settings.printer || "Windows default printer"}.
                  {unsaved &&
                    " You have unsaved device changes. Select Save device settings to use them for bills."}
                </p>
                <div
                  className={`device-status ${missing || !selected || selected.problem ? "device-warning" : ""}`}
                  role="status"
                >
                  <Printer size={19} />
                  <div>
                    <b>
                      {missing
                        ? "Saved printer is missing"
                        : selected
                          ? selected.displayName
                          : "No printer available"}
                    </b>
                    <p>
                      {missing
                        ? "Reconnect this printer or choose the receipt printer installed on this laptop. No other printer will be chosen automatically."
                        : selected?.problem ||
                          (selected
                            ? "Available in Windows. A test print confirms that paper is actually printing."
                            : "Connect the printer and install its Windows driver, then select Refresh printers.")}
                    </p>
                  </div>
                </div>
                <label className="field">
                  <span>Receipt width</span>
                  <select
                    aria-label="Receipt width"
                    value={draft?.receipt_width ?? "80"}
                    onChange={(e) =>
                      change({ receipt_width: e.target.value as "58" | "80" })
                    }
                  >
                    <option value="58">58 mm</option>
                    <option value="80">80 mm</option>
                  </select>
                  <small>
                    Match the actual paper roll and the paper size in the
                    Windows printer driver.
                  </small>
                </label>
                <p className="muted">
                  Print receipt sends one copy directly to this printer without
                  a print dialog, using its paper size from Windows Printing
                  preferences. Match that size to your receipt roll. Choose your
                  receipt printer above, or use the Windows default printer.
                  Reports keep their normal print dialog.
                </p>
                <button
                  type="button"
                  className="btn"
                  disabled={!selected || !!selected.problem}
                  onClick={() => void operation("devices.testPrint")}
                >
                  <Printer size={16} />
                  Print test receipt
                </button>
                <p className="muted">
                  The test creates no sale, stock movement or cash entry.
                </p>
              </div>
            </Section>
            <Section
              title="Barcode scanner"
              subtitle="Test the scanner before serving customers."
            >
              <div className="settings-block">
                <p>
                  USB keyboard-mode scanners work without pairing inside this
                  app. Click the test box and scan a product. If the scanner
                  uses Bluetooth, pair it in Windows first and select keyboard
                  mode.
                </p>
                <label className="field">
                  <span>Scanner ending key</span>
                  <select
                    aria-label="Scanner ending key"
                    value={draft?.scanner_suffix ?? "enter"}
                    onChange={(e) => {
                      change({
                        scanner_suffix: e.target.value as "enter" | "tab",
                      });
                      setScanResult("");
                    }}
                  >
                    <option value="enter">Enter (recommended)</option>
                    <option value="tab">Tab</option>
                  </select>
                  <small>
                    Configure the same ending key using your scanner's setup
                    barcode or manual.
                  </small>
                </label>
                <label className="field checkbox">
                  <span>Automatically focus barcode input</span>
                  <input
                    aria-label="Automatically focus barcode input"
                    type="checkbox"
                    checked={draft?.scanner_auto_focus ?? true}
                    onChange={(e) =>
                      change({ scanner_auto_focus: e.target.checked })
                    }
                  />
                </label>
                <label className="field">
                  <span>Test barcode scanner</span>
                  <input
                    ref={scan}
                    aria-label="Test barcode scanner"
                    placeholder="Click here, then scan a barcode"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={100}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter" && e.key !== "Tab") return;
                      const code = e.currentTarget.value.trim();
                      if (!code) {
                        if (e.key === "Enter") e.preventDefault();
                        return;
                      }
                      e.preventDefault();
                      if (!isScanTerminator(e.key, draft?.scanner_suffix)) {
                        setScanResult(
                          `Received ${e.key}. Choose that ending key above or change the scanner setting, then test again.`,
                        );
                        return;
                      }
                      setScanResult(
                        `Input received: ${code}. Scanner ending key: ${e.key}. No item was added to a bill.`,
                      );
                      e.currentTarget.value = "";
                    }}
                  />
                </label>
                {scanResult && (
                  <div className="device-status" role="status">
                    <Barcode size={20} />
                    <p>{scanResult}</p>
                  </div>
                )}
                <p className="muted">
                  Keyboard scanners appear as keyboards, so their connection
                  cannot be confirmed until input arrives. In POS, press F2 to
                  scan; repeated scans increase quantity. An unknown barcode
                  shows a message so it can be registered in Products.
                </p>
              </div>
            </Section>
          </div>
          <footer className="form-footer">
            <button type="submit" className="btn primary">
              <Save size={16} />
              {busy ? "Please wait…" : "Save device settings"}
            </button>
          </footer>
        </fieldset>
      </form>
      {!draft && !loading && (
        <button
          className="btn"
          onClick={() => {
            setLoading(true);
            setRefresh((v) => v + 1);
          }}
        >
          Retry device setup
        </button>
      )}
    </div>
  );
}
