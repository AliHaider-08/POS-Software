import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronRight,
  Download,
  FileText,
  LockKeyhole,
  Printer,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from "lucide-react";
import type { Row } from "../../shared/types";
import { displayDate } from "../../shared/display";
import {
  api,
  day,
  Form,
  Modal,
  money,
  perform,
  State,
  useApp,
  useData,
} from "../lib";
import { PrivacyPasswordForm, type FinanceAccess } from "./PrivacyPassword";

type Period = "daily" | "monthly" | "yearly";

export default function PrivateFinances({
  open,
  onOpen,
  onClose,
}: {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  return (
    <>
      <button
        className="finance-entry"
        type="button"
        onClick={onOpen}
        aria-label="View private profit and balances"
      >
        <span className="finance-entry-icon">
          <LockKeyhole size={24} />
        </span>
        <span className="finance-entry-copy">
          <span className="finance-entry-label">PRIVATE FINANCES</span>
          <strong>Profit & balances</strong>
          <small>Daily, monthly and yearly figures</small>
        </span>
        <span className="finance-entry-action">
          <ShieldCheck size={14} />
          Password protected
          <span>
            Unlock
            <ChevronRight size={14} />
          </span>
        </span>
      </button>
      {open && <FinancePanel onClose={onClose} />}
    </>
  );
}

function FinancePanel({ onClose }: { onClose: () => void }) {
  const {
    data: status,
    error,
    loading,
  } = useData<{ configured: boolean }>("finance.status");
  const [access, setAccess] = useState<FinanceAccess | null>(null);
  const accessRef = useRef<FinanceAccess | null>(null);
  const active = useRef(true);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [period, setPeriod] = useState<Period>("daily");
  const [selection, setSelection] = useState(day());

  const release = useCallback(() => {
    const previous = accessRef.current;
    accessRef.current = null;
    if (previous)
      void api("finance.lock", { token: previous.token }).catch(() => {});
  }, []);
  const close = useCallback(() => {
    active.current = false;
    release();
    setAccess(null);
    closeRef.current();
  }, [release]);
  const unlocked = (value: FinanceAccess) => {
    if (!active.current) {
      void api("finance.lock", { token: value.token }).catch(() => {});
      return;
    }
    accessRef.current = value;
    setAccess(value);
  };
  useEffect(() => {
    active.current = true;
    const hidden = () => {
      if (document.hidden) close();
    };
    window.addEventListener("blur", close);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      active.current = false;
      release();
      window.removeEventListener("blur", close);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [close, release]);
  useEffect(() => {
    if (!access) return;
    const timeout = window.setTimeout(
      close,
      Math.max(0, access.expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timeout);
  }, [access, close]);

  const valid =
    period === "daily"
      ? /^\d{4}-\d{2}-\d{2}$/.test(selection)
      : period === "monthly"
        ? /^\d{4}-\d{2}$/.test(selection)
        : /^\d{4}$/.test(selection) && Number(selection) >= 1900;
  const anchor =
    period === "daily"
      ? selection
      : period === "monthly"
        ? selection + "-01"
        : selection + "-01-01";
  return (
    <Modal
      title="Private profit & balances"
      subtitle={
        access
          ? "Visible only while this private panel stays open."
          : "Financial figures are hidden until you enter your privacy password."
      }
      wide={!!access}
      onClose={close}
    >
      {access ? (
        <>
          <div className="finance-controls">
            <div className="finance-periods">
              {(["daily", "monthly", "yearly"] as const).map((value) => (
                <button
                  key={value}
                  className={period === value ? "selected" : ""}
                  onClick={() => {
                    setPeriod(value);
                    setSelection(
                      value === "daily"
                        ? day()
                        : value === "monthly"
                          ? day().slice(0, 7)
                          : day().slice(0, 4),
                    );
                  }}
                >
                  {value === "daily"
                    ? "Daily"
                    : value === "monthly"
                      ? "Monthly"
                      : "Yearly"}
                </button>
              ))}
            </div>
            <label className="field">
              <span>
                {period === "daily"
                  ? "Date"
                  : period === "monthly"
                    ? "Month"
                    : "Year"}
              </span>
              <input
                aria-label="Private report period"
                type={
                  period === "daily"
                    ? "date"
                    : period === "monthly"
                      ? "month"
                      : "number"
                }
                value={selection}
                min={period === "yearly" ? "1900" : undefined}
                max={period === "yearly" ? "9999" : undefined}
                onChange={(event) => setSelection(event.target.value)}
              />
            </label>
            <button className="btn" onClick={close}>
              <LockKeyhole size={16} />
              Lock & close
            </button>
          </div>
          {valid ? (
            <FinanceFigures
              key={`${period}-${anchor}`}
              token={access.token}
              period={period}
              date={anchor}
            />
          ) : (
            <p className="privacy-instruction">
              Choose a valid reporting period.
            </p>
          )}
        </>
      ) : (
        <State loading={loading} error={error}>
          {status && (
            <>
              <div className="finance-gate-heading">
                <span>
                  <LockKeyhole size={29} />
                </span>
                <h3>
                  {status.configured
                    ? "Your finances stay private"
                    : "Set your privacy password"}
                </h3>
                <p>
                  {status.configured
                    ? "Enter your separate privacy password to reveal profit and balances."
                    : "Create a separate password before opening your financial figures."}
                </p>
              </div>
              {status.configured ? (
                <Form
                  submit="Unlock finances"
                  onCancel={close}
                  onSubmit={async (form) =>
                    unlocked(
                      await api<FinanceAccess>("finance.unlock", {
                        password: form.get("password"),
                      }),
                    )
                  }
                >
                  <div className="privacy-password-fields">
                    <label className="field">
                      <span>Privacy password</span>
                      <input
                        name="password"
                        type="password"
                        aria-label="Privacy password"
                        autoComplete="off"
                        maxLength={200}
                        required
                        autoFocus
                      />
                    </label>
                    <small className="muted">
                      Change or reset this password in Settings → Financial
                      privacy.
                    </small>
                  </div>
                </Form>
              ) : (
                <PrivacyPasswordForm onUnlocked={unlocked} onCancel={close} />
              )}
            </>
          )}
        </State>
      )}
    </Modal>
  );
}

function FinanceFigures({
  token,
  period,
  date,
}: {
  token: string;
  period: Period;
  date: string;
}) {
  const { data, loading, error } = useData<Row>("finance.summary", {
    token,
    period,
    date,
  });
  const preferences = useApp((state) => state.preferences);
  const exportReport = (format: string) =>
    data &&
    perform(
      "report.export",
      {
        type: "profit",
        from: data.from,
        to: data.to,
        format,
        finance_token: token,
      },
      format === "print"
        ? "Private report sent to printer"
        : "Private report exported",
    ).catch(() => {});
  return (
    <State loading={loading} error={error}>
      {data && (
        <div className="finance-figures">
          <div className="finance-range">
            <span>
              {displayDate(data.from, preferences)}
              {data.to !== data.from
                ? ` — ${displayDate(data.to, preferences)}`
                : ""}
            </span>
            <span>
              <ShieldCheck size={14} />
              Private view
            </span>
          </div>
          <div className="finance-profit-grid">
            <section>
              <span>
                <TrendingUp size={18} />
                Gross profit
              </span>
              <h2>{money(data.gross_profit)}</h2>
              <p>Net sales minus actual batch costs</p>
            </section>
            <section>
              <span>
                <Wallet size={18} />
                Net profit
              </span>
              <h2 className={data.net_profit < 0 ? "danger-text" : ""}>
                {money(data.net_profit)}
              </h2>
              <p>After expenses and recorded stock losses</p>
            </section>
          </div>
          <div className="finance-breakdown">
            {[
              ["Net sales", data.revenue],
              ["Cost of goods sold", data.cost],
              ["Expenses", data.expenses],
              ["Stock losses", data.stock_loss],
            ].map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <b>{money(Number(value))}</b>
              </div>
            ))}
          </div>
          <div className="finance-balances-heading">
            <h3>Current balances</h3>
            <p>Live balances now, independent of the reporting period above.</p>
          </div>
          <div className="finance-balances">
            {[
              [
                "Cash in register",
                data.cash_available,
                data.register_open
                  ? "Current open register"
                  : "No open register",
              ],
              [
                "Customer credit due",
                data.customer_balance,
                "Outstanding customer balances",
              ],
              [
                "Supplier payables",
                data.supplier_balance,
                "Outstanding supplier balances",
              ],
            ].map(([label, value, note]) => (
              <section key={label}>
                <span>{label}</span>
                <strong>{money(Number(value))}</strong>
                <small>{note}</small>
              </section>
            ))}
          </div>
          <footer className="finance-footer">
            <small>
              <LockKeyhole size={13} />
              Auto-locks after 5 minutes or when you leave this window.
            </small>
            <div className="actions">
              <button
                className="btn small-btn"
                onClick={() => exportReport("csv")}
              >
                <Download size={14} />
                CSV
              </button>
              <button
                className="btn small-btn"
                onClick={() => exportReport("pdf")}
              >
                <FileText size={14} />
                PDF
              </button>
              <button
                className="btn small-btn"
                onClick={() => exportReport("print")}
              >
                <Printer size={14} />
                Print
              </button>
            </div>
          </footer>
        </div>
      )}
    </State>
  );
}
