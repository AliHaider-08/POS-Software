import { useEffect, useState } from "react";
import {
  Plus,
  Wallet,
  Pencil,
  Ban,
  Download,
  Printer,
  FileText,
  DatabaseBackup,
  ShieldCheck,
  FolderOpen,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  ImagePlus,
  HardDrive,
  Cloud,
  LockKeyhole,
  Coins,
  ArrowDown,
  ArrowUp,
  ArrowLeftRight,
  CalendarDays,
  Calculator,
  Tag,
  Database,
  Store,
  Users,
  History,
  ReceiptText,
  Boxes,
  KeyRound,
  ChartNoAxesCombined,
  ListFilter,
} from "lucide-react";
import {
  Badge,
  Confirm,
  day,
  Empty,
  Field,
  Form,
  Modal,
  money,
  PageHeading,
  paisa,
  perform,
  qty,
  SearchBox,
  Section,
  State,
  Table,
  useApp,
  useData,
  type Column,
} from "../lib";
import type { Row } from "../../shared/types";
import PrivateFinances from "../components/PrivateFinances";
import DeviceSettings from "../components/DeviceSettings";
import { RecoverySettings } from "../components/AccountRecovery";
import BackupProtection from "../components/BackupProtection";
import { PrivacyPasswordSettings } from "../components/PrivacyPassword";
export function ExpensesCash() {
  const { data: cash, error, loading } = useData("cash");
  const user = useApp((s) => s.user);
  const [tab, setTab] = useState(
    user?.role === "cashier" ? "cash" : "expenses",
  );
  const [cashAction, setCashAction] = useState("");
  return (
    <div className="expenses-cash-page">
      <div className="expenses-page-heading">
        <span className="expenses-heading-icon">
          <Wallet aria-hidden="true" />
        </span>
        <PageHeading
          title="Expenses & cash"
          subtitle="Keep track of your spending and reconcile your daily cash register."
          actions={
            <div
              className={`cash-register-control ${cash?.session ? "is-open" : "is-closed"}`}
            >
              <span className="date-chip">
                <Calculator aria-hidden="true" />
                {cash?.session ? "Register open" : "Register closed"}
              </span>
              {cash?.session ? (
                <button
                  className="btn primary"
                  onClick={() => setCashAction("close")}
                >
                  Close register
                </button>
              ) : (
                <button
                  className="btn primary"
                  onClick={() => setCashAction("open")}
                >
                  <Plus size={16} />
                  Open register
                </button>
              )}
            </div>
          }
        />
      </div>
      <div className="stats-grid compact-stats cash-summary">
        <div className="stat-card cash-available">
          <div>
            <span>Cash available</span>
            <Wallet size={20} />
          </div>
          <h2>{money(cash?.available)}</h2>
          <p>
            {cash?.session
              ? "Current register session"
              : "Open the register to record cash"}
          </p>
        </div>
        <div className="stat-card cash-opening">
          <div>
            <span>Opening cash</span>
            <Coins size={20} aria-hidden="true" />
          </div>
          <h2>{money(cash?.session?.opening)}</h2>
          <p>{cash?.session?.opened_at || "No open session"}</p>
        </div>
        <div className="stat-card cash-received">
          <div>
            <span>Cash received</span>
            <ArrowDown size={20} aria-hidden="true" />
          </div>
          <h2>
            {money(
              cash?.movements
                .filter((m: Row) => m.amount > 0)
                .reduce((s: number, m: Row) => s + m.amount, 0),
            )}
          </h2>
          <p>Sales, collections & udhar received</p>
        </div>
        <div className="stat-card cash-paid-out">
          <div>
            <span>Cash paid out</span>
            <ArrowUp size={20} aria-hidden="true" />
          </div>
          <h2>
            {money(
              -cash?.movements
                .filter((m: Row) => m.amount < 0)
                .reduce((s: number, m: Row) => s + m.amount, 0),
            )}
          </h2>
          <p>Stock, expenses, refunds & udhar paid</p>
        </div>
      </div>
      <div className="tabs cash-tabs">
        {user?.role === "admin" && (
          <button
            className={tab === "expenses" ? "active" : ""}
            onClick={() => setTab("expenses")}
          >
            <Tag size={17} aria-hidden="true" />
            Expenses
          </button>
        )}
        <button
          className={tab === "cash" ? "active" : ""}
          onClick={() => setTab("cash")}
        >
          <ArrowLeftRight size={17} aria-hidden="true" />
          Cash movements
        </button>
        <button
          className={tab === "sessions" ? "active" : ""}
          onClick={() => setTab("sessions")}
        >
          <CalendarDays size={17} aria-hidden="true" />
          Register history
        </button>
      </div>
      {tab === "expenses" && user?.role === "admin" ? (
        <Expenses />
      ) : (
        <State loading={loading} error={error}>
          <Section
            title={tab === "cash" ? "Cash movements" : "Cash register history"}
            icon={
              tab === "cash" ? (
                <ArrowLeftRight aria-hidden="true" />
              ) : (
                <CalendarDays aria-hidden="true" />
              )
            }
            actions={
              tab === "cash" && user?.role === "admin" && cash?.session ? (
                <button
                  className="btn"
                  onClick={() => setCashAction("withdraw")}
                >
                  Record withdrawal
                </button>
              ) : null
            }
          >
            {tab === "cash" ? (
              <Table
                rows={cash?.movements || []}
                columns={[
                  { key: "created_at", label: "Date & time" },
                  {
                    key: "type",
                    label: "Type",
                    render: (r) => <Badge>{r.type.replaceAll("_", " ")}</Badge>,
                  },
                  { key: "reference", label: "Reference" },
                  {
                    key: "amount",
                    label: "Cash change",
                    render: (r) => (
                      <b
                        className={
                          r.amount >= 0 ? "success-text" : "danger-text"
                        }
                      >
                        {r.amount > 0 ? "+" : ""}
                        {money(r.amount)}
                      </b>
                    ),
                  },
                ]}
              />
            ) : (
              <Table
                rows={cash?.history || []}
                columns={[
                  { key: "opened_at", label: "Opened" },
                  { key: "closed_at", label: "Closed" },
                  { key: "cashier", label: "Cashier" },
                  {
                    key: "opening",
                    label: "Opening",
                    render: (r) => money(r.opening),
                  },
                  {
                    key: "expected",
                    label: "Expected",
                    render: (r) =>
                      r.expected === null ? "—" : money(r.expected),
                  },
                  {
                    key: "closing",
                    label: "Counted",
                    render: (r) =>
                      r.closing === null ? "—" : money(r.closing),
                  },
                  {
                    key: "difference",
                    label: "Difference",
                    render: (r) =>
                      r.difference === null ? (
                        <Badge tone="green">Open</Badge>
                      ) : (
                        <b className={r.difference ? "danger-text" : ""}>
                          {money(r.difference)}
                        </b>
                      ),
                  },
                ]}
              />
            )}
          </Section>
        </State>
      )}
      {cashAction && (
        <Modal
          title={
            cashAction === "open"
              ? "Open cash register"
              : cashAction === "close"
                ? "Close & reconcile register"
                : "Record cash withdrawal"
          }
          onClose={() => setCashAction("")}
        >
          <Form
            onCancel={() => setCashAction("")}
            submit={cashAction === "close" ? "Close register" : "Confirm"}
            onSubmit={async (f) => {
              const value = paisa(f.get("amount"));
              await perform(
                `cash.${cashAction}`,
                cashAction === "open"
                  ? { opening: value }
                  : cashAction === "close"
                    ? { closing: value }
                    : { amount: value, note: f.get("note") },
                "Cash register updated",
              );
              setCashAction("");
            }}
          >
            <div className="modal-body">
              {cashAction === "close" && (
                <p>
                  Expected cash: <b>{money(cash?.available)}</b>. Count the
                  drawer and enter the actual closing amount.
                </p>
              )}
              <Field
                label={
                  cashAction === "open"
                    ? "Opening float (PKR)"
                    : cashAction === "close"
                      ? "Counted closing cash (PKR)"
                      : "Withdrawal amount (PKR)"
                }
                name="amount"
                type="number"
                step="0.01"
                min="0"
                required
              />
              {cashAction === "withdraw" && (
                <Field label="Reason / description" name="note" required />
              )}
            </div>
          </Form>
        </Modal>
      )}
    </div>
  );
}
function Expenses() {
  const { data: rows, error, loading } = useData<Row[]>("expenses");
  const { data: catalog } = useData("catalog");
  const [edit, setEdit] = useState<Row | null>(null);
  const [remove, setRemove] = useState<Row | null>(null);
  const [search, setSearch] = useState("");
  return (
    <>
      <Section
        title="Expense records"
        subtitle="Voided expenses remain in your records for traceability."
        icon={<FileText aria-hidden="true" />}
        actions={
          <button className="btn primary" onClick={() => setEdit({})}>
            <Plus size={17} />
            Add expense
          </button>
        }
      >
        <div className="toolbar">
          <SearchBox value={search} onChange={setSearch} />
        </div>
        <State loading={loading} error={error}>
          {rows?.length === 0 ? (
            <Empty
              title="No expense records yet"
              detail="Your saved expenses will appear here."
            />
          ) : (
            <Table
              rows={(rows || []).filter((r) =>
                `${r.category} ${r.description} ${r.date}`
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              )}
              empty="No expenses match your search"
              columns={[
                { key: "date", label: "Date" },
                { key: "category", label: "Category" },
                { key: "description", label: "Description" },
                { key: "payment_method", label: "Payment" },
                {
                  key: "amount",
                  label: "Amount",
                  render: (r) => money(r.amount),
                },
                {
                  key: "voided",
                  label: "Status",
                  render: (r) => (
                    <Badge tone={r.voided ? "neutral" : "green"}>
                      {r.voided ? "Voided" : "Recorded"}
                    </Badge>
                  ),
                },
                {
                  key: "actions",
                  label: "Actions",
                  render: (r) =>
                    !r.voided && (
                      <div className="row-actions">
                        <button
                          className="icon-btn"
                          title="Edit expense"
                          onClick={() => setEdit(r)}
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          className="icon-btn"
                          title="Void expense"
                          onClick={() => setRemove(r)}
                        >
                          <Ban size={16} />
                        </button>
                      </div>
                    ),
                },
              ]}
            />
          )}
        </State>
      </Section>
      {edit && (
        <Modal
          title={edit.id ? "Edit expense" : "Add expense"}
          onClose={() => setEdit(null)}
        >
          <Form
            onCancel={() => setEdit(null)}
            onSubmit={async (f) => {
              await perform(
                "expense.save",
                {
                  id: edit.id,
                  category: f.get("category"),
                  amount: paisa(f.get("amount")),
                  date: f.get("date"),
                  description: f.get("description"),
                  payment_method: f.get("method"),
                },
                "Expense saved",
              );
              setEdit(null);
            }}
          >
            <div className="modal-body">
              <Field label="Category" name="category" value={edit.category}>
                {[
                  "Electricity",
                  "Rent",
                  "Salaries",
                  "Transportation",
                  "Maintenance",
                  "Packaging",
                  "Other expenses",
                ].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </Field>
              <Field
                label="Expense date"
                name="date"
                type="date"
                value={edit.date || day()}
                required
              />
              <Field
                label="Amount (PKR)"
                name="amount"
                type="number"
                step="0.01"
                min="0.01"
                value={(edit.amount || 0) / 100}
                required
              />
              <Field
                label="Payment method"
                name="method"
                value={edit.payment_method}
              >
                {catalog?.settings.payment_methods.map((m: string) => (
                  <option key={m}>{m}</option>
                ))}
              </Field>
              <Field
                label="Description"
                name="description"
                type="textarea"
                value={edit.description}
              />
            </div>
          </Form>
        </Modal>
      )}
      {remove && (
        <Confirm
          title="Void this expense?"
          onClose={() => setRemove(null)}
          onConfirm={() => perform("expense.void", remove.id, "Expense voided")}
        >
          <p>
            {remove.category} · {money(remove.amount)}. This reverses the cash
            effect and retains the original record in your audit history.
          </p>
        </Confirm>
      )}
    </>
  );
}
const reports = [
  ["sales", "Sales invoices"],
  ["product-sales", "Product-wise sales"],
  ["category-sales", "Category-wise sales"],
  ["cashier-sales", "Cashier-wise sales"],
  ["profit", "Profit & loss"],
  ["purchases", "Purchase records"],
  ["expenses", "Expense records"],
  ["payment-methods", "Payment methods"],
  ["cash", "Cash registers"],
  ["stock", "Stock & valuation"],
  ["low-stock", "Low-stock products"],
  ["expired", "Expired products"],
  ["expiring", "Expiring products"],
  ["damage", "Damage & wastage"],
  ["movements", "Stock movements"],
  ["returns", "Sales returns"],
  ["customers", "Customer balances"],
  ["customer-payments", "Customer payments"],
  ["suppliers", "Supplier balances"],
  ["supplier-payments", "Supplier payments"],
];
export const isMoneyKey = (key: string) =>
  /^(total|cost|revenue|paid|amount|balance|opening_balance|valuation|gross_profit|net_profit|expenses|stock_loss|opening|closing|expected|difference|cash_refund|credit_refund|net_amount|credit)$/.test(
    key,
  );
export function Reports() {
  const [type, setType] = useState("sales");
  const [from, setFrom] = useState(day());
  const [to, setTo] = useState(day());
  const [financeOpen, setFinanceOpen] = useState(false);
  const {
    data: rows,
    error,
    loading,
  } = useData<Row[]>("reports", { type, from, to }, type !== "profit");
  const columns: Column[] = rows?.length
    ? Object.keys(rows[0]).map((key) => ({
        key,
        label: key.replaceAll("_", " "),
        render: (r) =>
          r[key] === null
            ? "—"
            : isMoneyKey(key)
              ? money(r[key])
              : key.includes("quantity")
                ? qty(r[key])
                : String(r[key]),
      }))
    : [];
  async function output(format: string) {
    await perform(
      "report.export",
      { type, from, to, format },
      format === "print" ? "Report sent to printer" : "Report exported",
    ).catch(() => {});
  }
  return (
    <div className="reports-page">
      <PageHeading
        title="Reports & analytics"
        subtitle="Understand your sales, stock, and finances from actual business records."
        actions={
          type !== "profit" && (
            <>
              <button className="btn" onClick={() => output("csv")}>
                <Download size={16} />
                CSV
              </button>
              <button className="btn" onClick={() => output("pdf")}>
                <FileText size={16} />
                PDF
              </button>
              <button className="btn primary" onClick={() => output("print")}>
                <Printer size={17} />
                Print
              </button>
            </>
          )
        }
      />
      <section
        className={`card report-filters ${type === "profit" ? "private-report-filters" : ""}`}
      >
        <div className="report-type-picker">
          <ListFilter size={17} aria-hidden="true" />
          <select
            aria-label="Select report"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            {reports.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {type !== "profit" && (
          <>
            <label className="field">
              <span>From</span>
              <input
                aria-label="Report start date"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label className="field">
              <span>To</span>
              <input
                aria-label="Report end date"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
            <div className="period-shortcuts">
              {["Today", "Week", "Month", "Year"].map((p) => (
                <button
                  className="btn small-btn"
                  key={p}
                  onClick={() => {
                    const d = new Date();
                    if (p === "Week") d.setDate(d.getDate() - 6);
                    if (p === "Month") d.setDate(1);
                    if (p === "Year") {
                      d.setMonth(0);
                      d.setDate(1);
                    }
                    setFrom(
                      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
                    );
                    setTo(day());
                  }}
                >
                  {p}
                </button>
              ))}
            </div>
          </>
        )}
      </section>
      {type === "profit" ? (
        <div className="private-report-entry">
          <PrivateFinances
            open={financeOpen}
            onOpen={() => setFinanceOpen(true)}
            onClose={() => setFinanceOpen(false)}
          />
        </div>
      ) : (
        <Section
          title={reports.find((r) => r[0] === type)?.[1] || "Report"}
          icon={<ChartNoAxesCombined aria-hidden="true" />}
          subtitle={
            [
              "stock",
              "customers",
              "suppliers",
              "low-stock",
              "expired",
              "expiring",
            ].includes(type)
              ? "Current snapshot of your local records"
              : `${from} to ${to}`
          }
        >
          <State loading={loading} error={error}>
            <Table
              rows={rows || []}
              columns={columns}
              empty="No records for this report"
            />
          </State>
        </Section>
      )}
      <p className="dashboard-note">
        CSV financial values are integer paisa; quantities are thousandths of a
        selling unit. PDF reports display PKR and selling units.
      </p>
    </div>
  );
}
export function Backups() {
  const { data, error, loading } = useData("backup.status");
  const [busy, setBusy] = useState(false);
  const [restore, setRestore] = useState(false);
  const [backupPassphrase, setBackupPassphrase] = useState("");
  const protectedBackup =
    !!data?.directory && !!data?.last && !data?.error && !data?.drive?.error;
  useEffect(() => {
    const timer = setInterval(() => useApp.getState().refresh(), 60 * 1000);
    return () => clearInterval(timer);
  }, []);
  async function operation(action: string, message: string) {
    setBusy(true);
    try {
      const readsFile =
        action === "backup.validate" || action === "backup.restore";
      const value = await perform(
        action,
        readsFile ? { passphrase: backupPassphrase } : undefined,
        message,
      );
      if (action === "backup.integrity" || action === "backup.validate") {
        if (value) useApp.getState().notify(value);
      }
      if (action === "backup.restore" && value) useApp.getState().setUser(null);
    } catch {
    } finally {
      if (action === "backup.validate" || action === "backup.restore")
        setBackupPassphrase("");
      setBusy(false);
    }
  }
  return (
    <div className="backups-page">
      <div className="backup-page-heading">
        <span className="backup-heading-icon">
          <Database aria-hidden="true" />
        </span>
        <PageHeading
          title="Backup & restore"
          subtitle="Protect your business records with verified, versioned backups."
          actions={
            <div className="backup-heading-actions">
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  operation("backup.export", "Backup exported and verified")
                }
              >
                <Download size={17} /> Export backup
              </button>
              <button
                className="btn primary"
                disabled={busy}
                onClick={() =>
                  operation(
                    "backup.create",
                    data?.drive?.directory
                      ? "Local backup created and verified. See Google Drive copy status below."
                      : "Backup created and verified",
                  )
                }
              >
                <DatabaseBackup size={17} />
                Back up now
              </button>
            </div>
          }
        />
      </div>
      <State loading={loading} error={error}>
        {data && (
          <>
            <div
              className={`backup-banner ${protectedBackup ? "" : "warning"}`}
            >
              <span className="backup-shield">
                {!protectedBackup ? (
                  <AlertTriangle size={29} />
                ) : (
                  <ShieldCheck size={29} />
                )}
              </span>
              <div>
                <h3>
                  {protectedBackup
                    ? "Automatic backups are enabled"
                    : data.drive?.error && !data.error
                      ? "Local backup saved; Google Drive copy needs attention"
                      : data.directory
                        ? "Your backup folder needs attention"
                        : "Create your first backup"}
                </h3>
                <p>
                  {data.error ||
                    data.drive?.error ||
                    (protectedBackup
                      ? "A verified backup is saved every hour and when a new day starts, while the app is open and the folder is available."
                      : "Select Back up now to save directly to the app’s local backup folder. Choose backup folder to use an external drive instead.")}
                </p>
              </div>
              <Badge tone={protectedBackup ? "green" : "amber"}>
                {protectedBackup ? "Protected" : "Action needed"}
              </Badge>
            </div>
            <div className="two-columns backup-columns">
              <Section
                title="Local backup settings"
                subtitle="Keep your primary backup on this computer or an external drive. Add a separate Google Drive copy below."
                icon={<FolderOpen aria-hidden="true" />}
              >
                <div className="settings-block">
                  <label>Local backup location</label>
                  <div className="path-box">
                    <HardDrive size={18} />
                    <span>{data.directory || "No backup folder selected"}</span>
                  </div>
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      operation(
                        "backup.choose",
                        "Backup location saved and first backup created",
                      )
                    }
                  >
                    <FolderOpen size={17} />
                    Choose backup folder
                  </button>
                  <dl>
                    <div>
                      <dt>
                        <Database size={17} aria-hidden="true" />
                        Backup destination
                      </dt>
                      <dd>Local or external folder</dd>
                    </div>
                    <div>
                      <dt>
                        <CalendarDays size={17} aria-hidden="true" />
                        Schedule
                      </dt>
                      <dd>Every hour & each new day, while the app is open</dd>
                    </div>
                    <div
                      className={data.last ? "backup-last-success" : undefined}
                    >
                      <dt>
                        <CheckCircle2 size={17} aria-hidden="true" />
                        Last successful backup
                      </dt>
                      <dd>
                        {data.last
                          ? new Date(data.last).toLocaleString("en-PK")
                          : "No backup created yet"}
                      </dd>
                    </div>
                    <div>
                      <dt>
                        <DatabaseBackup size={17} aria-hidden="true" />
                        Versions kept
                      </dt>
                      <dd>
                        {data.retention
                          ? `Latest ${data.retention} tracked backups`
                          : "All backups are preserved"}
                      </dd>
                    </div>
                  </dl>
                  <p className="muted">
                    Choose a folder such as E:\POS backup. Each dated backup
                    includes all saved records up to that time. Keep the folder
                    available while the app is open.
                  </p>
                </div>
              </Section>
              <Section
                title="Database health & recovery"
                subtitle="Import a full database backup, or check your saved records."
                icon={<Database aria-hidden="true" />}
              >
                <div className="settings-block">
                  <div className="health-row">
                    <CheckCircle2 size={22} />
                    <span>
                      <b>Local database integrity</b>
                      <small>SQLite check: {data.integrity}</small>
                    </span>
                    <Badge tone="green">Checked</Badge>
                  </div>
                  <div className="path-box">
                    <Database size={17} />
                    <span>{data.database}</span>
                  </div>
                  <p className="muted">
                    Daily operations are saved automatically in this database.
                    The integrity check confirms its health. Backup copies are
                    saved separately in your chosen folder.
                  </p>
                  <p className="muted">
                    Export backup saves a portable copy wherever you choose.
                    Import / restore replaces current records with a selected
                    backup; a recovery copy is saved first. Records are not
                    merged.
                  </p>
                  <div className="button-stack">
                    <label className="field">
                      <span>Backup passphrase (encrypted files only)</span>
                      <div className="backup-passphrase-input">
                        <LockKeyhole size={17} aria-hidden="true" />
                        <input
                          aria-label="Backup passphrase (encrypted files only)"
                          type="password"
                          autoComplete="off"
                          value={backupPassphrase}
                          onChange={(e) => setBackupPassphrase(e.target.value)}
                        />
                      </div>
                    </label>
                    <div className="backup-recovery-actions">
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={() =>
                          operation("backup.integrity", "Integrity verified")
                        }
                      >
                        <ShieldCheck size={17} />
                        Run full integrity check
                      </button>
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={() =>
                          operation("backup.validate", "Backup validated")
                        }
                      >
                        <CheckCircle2 size={17} />
                        Validate a backup file
                      </button>
                      <button
                        className="btn danger-outline"
                        disabled={busy}
                        onClick={() => setRestore(true)}
                      >
                        <RotateCcw size={17} />
                        Import / restore backup
                      </button>
                    </div>
                  </div>
                </div>
              </Section>
            </div>
            <Section
              title="Google Drive backup"
              subtitle="An additional copy alongside your local backups. Account sign-in happens in Google Drive for desktop."
              icon={<Cloud aria-hidden="true" />}
            >
              <div className="settings-block backup-drive-settings">
                <p>
                  Install Google Drive for desktop, sign in with your account,
                  and select Mirror files. Create a private POS Backups folder
                  inside My Drive, then select that folder below.
                </p>
                <label>Google Drive sync folder</label>
                <div className="path-box">
                  <Cloud size={17} />
                  <span>
                    {data.drive?.directory || "No Google Drive folder selected"}
                  </span>
                </div>
                <div className="backup-heading-actions">
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      operation(
                        "backup.chooseGoogleDrive",
                        "Local backup and Google Drive folder copy verified. Check Google Drive for upload status.",
                      )
                    }
                  >
                    <Cloud size={17} /> Use Google Drive folder
                  </button>
                  {data.drive?.directory && (
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        operation(
                          "backup.disconnectGoogleDrive",
                          "Drive copies stopped. Existing backup files are preserved.",
                        )
                      }
                    >
                      Stop Drive copies
                    </button>
                  )}
                </div>
                <p className="muted">
                  Setup is needed once. Back up now, automatic backups and Back
                  up & close save locally and also copy to this folder when
                  configured. If the Drive folder is unavailable, the local
                  backup is kept and the latest copy retries automatically while
                  the app is open.
                </p>
                {data.drive?.directory && (
                  <>
                    <p>
                      <b>Last verified folder copy: </b>
                      {data.drive.last
                        ? new Date(data.drive.last).toLocaleString("en-PK")
                        : "Not copied yet"}
                    </p>
                    {data.drive.error && (
                      <div className="info-banner" role="alert">
                        {data.drive.error}
                      </div>
                    )}
                    <div className="info-banner" role="status">
                      Local backup files are verified by POS. Cloud upload is
                      handled by Google Drive for desktop and is not verified
                      here. Keep Drive running with internet access and confirm
                      syncing finishes before shutting down the computer.
                    </div>
                  </>
                )}
              </div>
            </Section>
            <BackupProtection
              encrypted={data.encrypted}
              retention={data.retention}
            />
            {data.retentionWarning && (
              <div className="info-banner">{data.retentionWarning}</div>
            )}
            <Section
              title="Backup versions"
              subtitle="Dated copies in your local backup folder. Google Drive receives matching copies while configured."
              icon={<DatabaseBackup aria-hidden="true" />}
            >
              <Table
                rows={data.versions}
                empty="Choose a backup folder to create your first backup"
                columns={[
                  {
                    key: "name",
                    label: "Backup filename",
                    render: (r) => (
                      <span className="file-cell">
                        <DatabaseBackup size={17} />
                        {r.name}
                      </span>
                    ),
                  },
                  {
                    key: "size",
                    label: "Size",
                    render: (r) => `${(r.size / 1024 / 1024).toFixed(2)} MB`,
                  },
                  {
                    key: "status",
                    label: "Type",
                    render: (r) => (
                      <Badge>
                        {r.name.endsWith(".posbak")
                          ? "Encrypted snapshot"
                          : "SQLite snapshot"}
                      </Badge>
                    ),
                  },
                ]}
              />
            </Section>
          </>
        )}
      </State>
      {restore && (
        <Confirm
          title="Restore a database backup?"
          onClose={() => setRestore(false)}
          onConfirm={() =>
            operation("backup.restore", "Backup restored. Sign in to continue.")
          }
        >
          <p>
            Select a valid store backup. Restoring replaces the current records
            and signs you out. A recovery copy of your current database is saved
            before the replacement.
          </p>
        </Confirm>
      )}
    </div>
  );
}
export function SettingsPage() {
  const user = useApp((s) => s.user);
  const { data: info } = useData("app.info");
  const [tab, setTab] = useState(
    user?.role === "admin" ? "business" : "password",
  );
  return (
    <div className="settings-page">
      <PageHeading
        title="Settings"
        subtitle={`Make your workspace work for your store. · Version ${info?.version || "…"}`}
      />
      <div className="tabs settings-tabs">
        {(user?.role === "admin"
          ? ([
              ["business", "Business & POS", Store],
              ["devices", "Printer & scanner", Printer],
              ["users", "User accounts", Users],
              ["audit", "Audit & login history", History],
              ["privacy", "Financial privacy", LockKeyhole],
              ["recovery", "Owner recovery", KeyRound],
              ["password", "Change password", ShieldCheck],
            ] as const)
          : ([["password", "Change password", ShieldCheck]] as const)
        ).map(([v, label, Icon]) => (
          <button
            className={tab === v ? "active" : ""}
            onClick={() => setTab(v)}
            key={v}
          >
            <Icon size={15} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      {tab === "business" ? (
        <BusinessSettings />
      ) : tab === "devices" ? (
        <DeviceSettings />
      ) : tab === "users" ? (
        <UserSettings />
      ) : tab === "audit" ? (
        <Audit />
      ) : tab === "privacy" ? (
        <PrivacyPasswordSettings />
      ) : tab === "recovery" ? (
        <RecoverySettings />
      ) : (
        <Section
          title="Change your password"
          subtitle="Choose a password or passphrase with at least 12 characters."
          icon={<LockKeyhole aria-hidden="true" />}
        >
          <Form
            submit="Change password"
            onSubmit={async (f) => {
              if (f.get("password") !== f.get("confirm"))
                throw new Error("Passwords do not match.");
              await perform(
                "password.change",
                { current: f.get("current"), password: f.get("password") },
                "Password changed",
              );
            }}
          >
            <div className="settings-block narrow">
              <Field
                name="current"
                label="Current password"
                type="password"
                required
              />
              <Field
                name="password"
                label="New password"
                type="password"
                required
              />
              <Field
                name="confirm"
                label="Confirm new password"
                type="password"
                required
              />
            </div>
          </Form>
        </Section>
      )}
    </div>
  );
}
function BusinessSettings() {
  const { data: s, error, loading } = useData("settings");
  return (
    <State loading={loading} error={error}>
      {s && (
        <Form
          key={JSON.stringify(s)}
          submit="Save settings"
          onSubmit={async (f) => {
            const methods = String(f.get("payment_methods"))
              .split(",")
              .map((v) => v.trim())
              .filter(Boolean);
            await perform(
              "settings.save",
              {
                business_name: f.get("business_name"),
                address: f.get("address"),
                phone: f.get("phone"),
                receipt_width: s.receipt_width,
                receipt_footer: f.get("receipt_footer"),
                printer: s.printer,
                payment_methods: methods,
                expiry_days: Number(f.get("expiry_days")),
                allow_cashier_discount: f.has("allow_cashier_discount"),
                allow_cashier_price: f.has("allow_cashier_price"),
                allow_cashier_credit: f.has("allow_cashier_credit"),
                date_format: f.get("date_format"),
                time_format: f.get("time_format"),
                default_payment: f.get("default_payment"),
                scanner_auto_focus: s.scanner_auto_focus,
              },
              "Settings saved",
            );
          }}
        >
          <div className="two-columns settings-columns">
            <Section
              title="Business details"
              subtitle="These appear on your receipts and reports."
              icon={<Store aria-hidden="true" />}
            >
              <div className="settings-block">
                <div className="logo-row">
                  {s.logo_data ? (
                    <img src={s.logo_data} alt="Business logo" />
                  ) : (
                    <span className="logo-placeholder">
                      <ImagePlus size={27} />
                    </span>
                  )}
                  <div>
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        perform("logo.choose", undefined, "Logo updated").catch(
                          () => {},
                        )
                      }
                    >
                      <ImagePlus size={16} />
                      Choose logo
                    </button>
                    <p className="muted">PNG or JPEG, up to 3 MB.</p>
                  </div>
                </div>
                <Field
                  label="Business name"
                  name="business_name"
                  value={s.business_name}
                  required
                />
                <Field
                  label="Address"
                  name="address"
                  value={s.address}
                  type="textarea"
                />
                <Field label="Contact number" name="phone" value={s.phone} />
                <div className="form-grid">
                  <Field
                    label="Date format"
                    name="date_format"
                    value={s.date_format}
                  >
                    <option>DD/MM/YYYY</option>
                    <option>YYYY-MM-DD</option>
                  </Field>
                  <Field
                    label="Time format"
                    name="time_format"
                    value={s.time_format}
                  >
                    <option value="24h">24 hour</option>
                    <option value="12h">12 hour</option>
                  </Field>
                </div>
                <p className="muted">Currency: Pakistani Rupee (PKR)</p>
              </div>
            </Section>
            <Section
              title="Receipt & payments"
              subtitle="Receipt details and payment methods."
              icon={<ReceiptText aria-hidden="true" />}
            >
              <div className="settings-block">
                <p className="muted">
                  Choose your receipt printer, paper width and scanner options
                  in the Printer & scanner tab.
                </p>
                <Field
                  label="Receipt footer"
                  name="receipt_footer"
                  type="textarea"
                  value={s.receipt_footer}
                />
                <Field
                  label="Payment methods (comma separated)"
                  name="payment_methods"
                  value={s.payment_methods.join(", ")}
                  help="Keep Cash in this list. Add other methods as needed."
                />
                <Field
                  label="Default payment method"
                  name="default_payment"
                  value={s.default_payment}
                />
              </div>
            </Section>
            <Section
              title="Cashier permissions"
              subtitle="Administrators always retain full access."
              icon={<Users aria-hidden="true" />}
            >
              <div className="settings-block">
                <Field
                  label="Allow item & invoice discounts"
                  name="allow_cashier_discount"
                  type="checkbox"
                  value={s.allow_cashier_discount}
                />
                <Field
                  label="Allow selling price override"
                  name="allow_cashier_price"
                  type="checkbox"
                  value={s.allow_cashier_price}
                />
                <Field
                  label="Allow customer credit sales"
                  name="allow_cashier_credit"
                  type="checkbox"
                  value={s.allow_cashier_credit}
                />
              </div>
            </Section>
            <Section
              title="Stock & expiry"
              subtitle="FEFO is enforced for every sale."
              icon={<Boxes aria-hidden="true" />}
            >
              <div className="settings-block">
                <Field
                  label="Expiry warning period (days)"
                  name="expiry_days"
                  type="number"
                  min="1"
                  value={s.expiry_days}
                  required
                />
                <p className="muted">
                  Expired and quarantined batches are blocked from sales. Stock
                  adjustments require an administrator. Set each product’s
                  low-stock threshold in Products.
                </p>
                <div className="health-row">
                  <ShieldCheck size={20} />
                  <b>First Expired, First Out enabled</b>
                </div>
              </div>
            </Section>
          </div>
        </Form>
      )}
    </State>
  );
}
function UserSettings() {
  const { data: rows, error, loading } = useData<Row[]>("users");
  const [edit, setEdit] = useState<Row | null>(null);
  return (
    <>
      <Section
        title="User accounts"
        subtitle="Create POS-only cashier accounts connected to this store's products and inventory."
        icon={<Users aria-hidden="true" />}
        actions={
          <button className="btn primary" onClick={() => setEdit({})}>
            <Plus size={16} />
            Add user
          </button>
        }
      >
        <div className="info-banner">
          Each cashier signs in with their own username. Products, prices, stock
          and POS permissions come from this store. Cashier sales appear in the
          admin dashboard and sales history under that cashier's account. The
          Cashiers can open the register in POS with the starting cash. The
          administrator manages register closing, withdrawals, purchases,
          reports and settings.
        </div>
        <State loading={loading} error={error}>
          <Table
            rows={rows || []}
            columns={[
              { key: "name", label: "Name", render: (r) => <b>{r.name}</b> },
              { key: "username", label: "Username" },
              {
                key: "role",
                label: "Role",
                render: (r) => (
                  <Badge tone={r.role === "admin" ? "maroon" : "neutral"}>
                    {r.role === "admin"
                      ? "Administrator"
                      : "Cashier · POS only"}
                  </Badge>
                ),
              },
              {
                key: "active",
                label: "Status",
                render: (r) => (
                  <Badge tone={r.active ? "green" : "neutral"}>
                    {r.active ? "Enabled" : "Disabled"}
                  </Badge>
                ),
              },
              {
                key: "actions",
                label: "Actions",
                render: (r) => (
                  <button className="btn small-btn" onClick={() => setEdit(r)}>
                    <Pencil size={15} />
                    Manage
                  </button>
                ),
              },
            ]}
          />
        </State>
      </Section>
      {edit && (
        <Modal
          title={edit.id ? "Manage user" : "Add user"}
          onClose={() => setEdit(null)}
        >
          <Form
            onCancel={() => setEdit(null)}
            onSubmit={async (f) => {
              await perform(
                "user.save",
                {
                  id: edit.id,
                  name: f.get("name"),
                  username: f.get("username"),
                  password: f.get("password"),
                  role: f.get("role"),
                  active: f.has("active"),
                  administrator_password: f.get("administrator_password"),
                },
                "User account saved",
              );
              setEdit(null);
            }}
          >
            <div className="modal-body">
              <Field name="name" label="Full name" value={edit.name} required />
              <Field
                name="username"
                label="Username"
                value={edit.username}
                required
              />
              <Field
                name="password"
                label={
                  edit.id ? "New password (leave blank to keep)" : "Password"
                }
                type="password"
                required={!edit.id}
                help="Use a password or passphrase with at least 12 characters."
              />
              <Field name="role" label="Role" value={edit.role || "cashier"}>
                <option value="cashier">Cashier</option>
                <option value="admin">Administrator</option>
              </Field>
              <Field
                name="active"
                label="Account enabled"
                type="checkbox"
                value={edit.active ?? true}
              />
              <label className="field">
                <span>Current administrator password</span>
                <input
                  name="administrator_password"
                  aria-label="Current administrator password"
                  type="password"
                  autoComplete="current-password"
                  maxLength={200}
                />
                <small>
                  Required when creating an administrator or changing an
                  administrator’s password, role, or access.
                </small>
              </label>
            </div>
          </Form>
        </Modal>
      )}
    </>
  );
}
function Audit() {
  const { data: rows, error, loading } = useData<Row[]>("audit");
  const [search, setSearch] = useState("");
  return (
    <Section
      title="Audit & login history"
      subtitle="Recorded activity, failed logins, and important changes."
      icon={<History aria-hidden="true" />}
    >
      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} />
      </div>
      <State loading={loading} error={error}>
        <Table
          rows={(rows || []).filter((r) =>
            `${r.action} ${r.user} ${r.details}`
              .toLowerCase()
              .includes(search.toLowerCase()),
          )}
          columns={[
            { key: "created_at", label: "Date & time" },
            { key: "user", label: "User" },
            {
              key: "action",
              label: "Action",
              render: (r) => <Badge>{r.action.replaceAll("_", " ")}</Badge>,
            },
            {
              key: "details",
              label: "Details",
              render: (r) => <span className="audit-detail">{r.details}</span>,
            },
          ]}
        />
      </State>
    </Section>
  );
}
