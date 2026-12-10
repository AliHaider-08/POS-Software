import { displayDate } from "../shared/display";
import { create } from "zustand";
import { useEffect, useState, type ReactNode, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Search,
  X,
  Inbox,
} from "lucide-react";
import type { Row, User } from "../shared/types";
import { callWithHistoryCompatibility } from "./historyCompatibility";
export const money = (n: number = 0) =>
  new Intl.NumberFormat("en-PK", {
    style: "currency",
    currency: "PKR",
    currencyDisplay: "code",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n / 100);
export const qty = (n: number = 0) =>
  Number((n / 1000).toFixed(3)).toLocaleString("en-PK", {
    maximumFractionDigits: 3,
  });
export const day = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const paisa = (v: FormDataEntryValue | null | undefined) =>
  Math.round(Number(v || 0) * 100);
export const scaled = (v: FormDataEntryValue | null | undefined) =>
  Math.round(Number(v || 0) * 1000);
const defaultPreferences = { date_format: "DD/MM/YYYY", time_format: "24h" };
export const useApp = create<{
  user: User | null;
  preferences: Row;
  page: string;
  revision: number;
  authRevision: number;
  notice: { text: string; error: boolean } | null;
  setUser: (user: User | null) => void;
  navigate: (page: string) => void;
  refresh: () => void;
  notify: (text: string, error?: boolean) => void;
}>((set) => ({
  user: null,
  preferences: defaultPreferences,
  page: "Dashboard",
  revision: 0,
  authRevision: 0,
  notice: null,
  setUser: (user) =>
    set((state) => ({
      user,
      page: user?.role === "cashier" ? "POS / New Sale" : "Dashboard",
      preferences: defaultPreferences,
      notice: null,
      revision: state.revision + 1,
      authRevision: state.authRevision + 1,
    })),
  navigate: (page) =>
    set((state) => ({
      page: state.user?.role === "cashier" ? "POS / New Sale" : page,
    })),
  refresh: () => set((state) => ({ revision: state.revision + 1 })),
  notify: (text, error = false) => set({ notice: { text, error } }),
}));
export async function api<T = any>(
  action: string,
  payload?: unknown,
): Promise<T> {
  const authRevision = useApp.getState().authRevision;
  if (!window.store)
    throw new Error(
      "Open this application in Electron. Local database access is unavailable in a web browser.",
    );
  try {
    return await callWithHistoryCompatibility<T>(
      (operation, request) => window.store.call(operation, request),
      action,
      payload,
    );
  } catch (error) {
    if (
      error instanceof Error &&
      [
        "Session expired. Please sign in again.",
        "Account disabled.",
        "Please sign in.",
      ].includes(error.message) &&
      useApp.getState().authRevision === authRevision
    ) {
      useApp.getState().setUser(null);
    }
    if (
      action.startsWith("khata.") &&
      error instanceof Error &&
      ["Unknown operation.", "Operation is not permitted."].includes(
        error.message,
      )
    )
      throw new Error(
        "The running system needs a restart to load Customer khata. Close the application and open it again, then retry. Saved records will be kept.",
      );
    throw error;
  }
}
export async function perform(
  action: string,
  payload?: unknown,
  message = "Saved successfully",
) {
  try {
    const result = await api(action, payload);
    useApp.getState().refresh();
    if (result !== null) useApp.getState().notify(message);
    return result;
  } catch (error) {
    useApp
      .getState()
      .notify(
        error instanceof Error ? error.message : "Operation failed",
        true,
      );
    throw error;
  }
}
export function useData<T = any>(
  action: string,
  payload?: unknown,
  enabled = true,
  options: { refreshOnFocus?: boolean; refreshIntervalMs?: number } = {},
) {
  const revision = useApp((s) => s.revision);
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const key = JSON.stringify(payload);
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => setRefreshVersion((value) => value + 1);
    if (options.refreshOnFocus) window.addEventListener("focus", refresh);
    const interval = options.refreshIntervalMs
      ? window.setInterval(refresh, options.refreshIntervalMs)
      : undefined;
    return () => {
      window.removeEventListener("focus", refresh);
      if (interval !== undefined) window.clearInterval(interval);
    };
  }, [enabled, options.refreshOnFocus, options.refreshIntervalMs]);
  useEffect(() => {
    if (!enabled) {
      setData(undefined);
      setError("");
      setLoading(false);
      return;
    }
    let active = true;
    if (refreshVersion === 0) setLoading(true);
    setError("");
    api<T>(action, payload)
      .then((value) => {
        if (active) setData(value);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [action, key, revision, enabled, refreshVersion]);
  return { data, error, loading };
}
export function Toast() {
  const notice = useApp((s) => s.notice);
  useEffect(() => {
    if (notice) {
      const id = setTimeout(
        () => useApp.setState({ notice: null }),
        notice.error ? 12000 : 5000,
      );
      return () => clearTimeout(id);
    }
  }, [notice]);
  return notice ? (
    <div className={`toast ${notice.error ? "error" : ""}`} role="status">
      {notice.error ? <AlertCircle size={20} /> : <CheckCircle2 size={20} />}
      <span>{notice.text}</span>
      <button
        aria-label="Dismiss notification"
        onClick={() => useApp.setState({ notice: null })}
      >
        <X size={16} />
      </button>
    </div>
  ) : null;
}
export function State({
  loading,
  error,
  children,
}: {
  loading?: boolean;
  error?: string;
  children: ReactNode;
}) {
  if (loading)
    return (
      <div className="loading">
        <Loader2 className="spin" size={24} />
        Loading local records…
      </div>
    );
  if (error)
    return (
      <div className="error-box">
        <AlertCircle size={20} />
        {error}
        <button className="btn" onClick={() => useApp.getState().refresh()}>
          Try again
        </button>
      </div>
    );
  return <>{children}</>;
}
export function Empty({
  title = "No records yet",
  detail = "Your saved records will appear here.",
  action,
}: {
  title?: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Inbox size={27} />
      </div>
      <h3>{title}</h3>
      <p>{detail}</p>
      {action}
    </div>
  );
}
export function Modal({
  title,
  subtitle,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", f);
    return () => document.removeEventListener("keydown", f);
  }, [onClose]);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className={`modal ${wide ? "wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header>
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            className="icon-btn"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X size={21} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
export function Form({
  children,
  onSubmit,
  submit = "Save changes",
  submitDisabled = false,
  onCancel,
}: {
  children: ReactNode;
  onSubmit: (data: FormData) => Promise<unknown>;
  submit?: ReactNode;
  submitDisabled?: boolean;
  onCancel?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function handle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSubmit(new FormData(e.currentTarget));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={handle}>
      <fieldset disabled={busy}>
        {children}
        {error && <div className="error-box">{error}</div>}
        <footer className="form-footer">
          {onCancel && (
            <button type="button" className="btn" onClick={onCancel}>
              Cancel
            </button>
          )}
          <button
            className="btn primary"
            type="submit"
            disabled={submitDisabled}
          >
            {busy ? <Loader2 size={17} className="spin" /> : null}
            {submit}
          </button>
        </footer>
      </fieldset>
    </form>
  );
}
export function Field({
  label,
  name,
  value = "",
  type = "text",
  required = false,
  step,
  min,
  children,
  help,
}: {
  label: string;
  name: string;
  value?: any;
  type?: string;
  required?: boolean;
  step?: string;
  min?: string;
  children?: ReactNode;
  help?: string;
}) {
  return (
    <label className={`field ${type === "checkbox" ? "checkbox" : ""}`}>
      <span>
        {label}
        {required && <b> *</b>}
      </span>
      {children ? (
        <select
          aria-label={label}
          name={name}
          defaultValue={value}
          required={required}
        >
          {children}
        </select>
      ) : type === "textarea" ? (
        <textarea
          aria-label={label}
          required={required}
          name={name}
          defaultValue={value}
          rows={3}
        />
      ) : type === "checkbox" ? (
        <input
          aria-label={label}
          type="checkbox"
          name={name}
          defaultChecked={!!value}
        />
      ) : (
        <input
          aria-label={label}
          name={name}
          type={type}
          defaultValue={value}
          required={required}
          step={step}
          min={min}
          autoComplete={type === "password" ? "new-password" : undefined}
        />
      )}{" "}
      {help && <small>{help}</small>}
    </label>
  );
}
export function SearchBox({
  value,
  onChange,
  placeholder = "Search records…",
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="search">
      <Search size={18} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button aria-label="Clear search" onClick={() => onChange("")}>
          <X size={15} />
        </button>
      )}
    </div>
  );
}
export type Column = {
  key: string;
  label: string;
  render?: (row: Row) => ReactNode;
};
export function Table({
  rows,
  columns,
  empty = "No records found",
  onRow,
  pagination,
}: {
  rows: Row[];
  columns: Column[];
  empty?: string;
  onRow?: (row: Row) => void;
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    onChange: (page: number) => void;
  };
}) {
  const prefs = useApp((s) => s.preferences);
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [rows.length]);
  const total = pagination?.total ?? rows.length;
  const pageSize = pagination?.pageSize ?? 50;
  const current = pagination
    ? pagination.page - 1
    : Math.min(page, Math.max(0, Math.ceil(total / pageSize) - 1));
  const changePage = (index: number) =>
    pagination ? pagination.onChange(index + 1) : setPage(index);
  return !rows.length ? (
    <Empty title={empty} />
  ) : (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(pagination
            ? rows
            : rows.slice(current * pageSize, current * pageSize + pageSize)
          ).map((row, index) => (
            <tr
              key={row.id ?? index}
              className={onRow ? "clickable" : ""}
              onClick={() => onRow?.(row)}
            >
              {columns.map((c) => (
                <td key={c.key}>
                  {c.render
                    ? c.render(row)
                    : typeof row[c.key] === "string" && /date|_at/.test(c.key)
                      ? displayDate(row[c.key], prefs)
                      : (row[c.key] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {total > pageSize && (
        <div className="table-pagination">
          <span>
            {current * pageSize + 1}–{Math.min((current + 1) * pageSize, total)}{" "}
            of {total} records
          </span>
          <button
            type="button"
            className="btn small-btn"
            disabled={current === 0}
            onClick={() => changePage(current - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            className="btn small-btn"
            disabled={(current + 1) * pageSize >= total}
            onClick={() => changePage(current + 1)}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
export function Section({
  title,
  subtitle,
  children,
  actions,
  icon,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  actions?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <section className="card">
      <div className="card-heading">
        <div>
          <h3>
            {icon}
            {title}
          </h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}
export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "green" | "red" | "amber" | "neutral" | "maroon";
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
export function PageHeading({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="actions">{actions}</div>
    </div>
  );
}
export function Confirm({
  title,
  children,
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <Form
        submit="Confirm"
        onCancel={onClose}
        onSubmit={async () => {
          await onConfirm();
          onClose();
        }}
      >
        <div className="modal-body">{children}</div>
      </Form>
    </Modal>
  );
}
