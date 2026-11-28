import { useState } from "react";
import {
  Plus,
  Trash2,
  Printer,
  Download,
  RotateCcw,
  AlertTriangle,
  Boxes,
  CalendarClock,
  ShieldCheck,
  Pencil,
  FileText,
} from "lucide-react";
import {
  api,
  Badge,
  Confirm,
  day,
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
} from "../lib";
import type { Row } from "../../shared/types";
export function Purchases() {
  const { data: rows, error, loading } = useData<Row[]>("purchases");
  const { data: catalog } = useData("catalog");
  const { data: suppliers } = useData<Row[]>("suppliers");
  const [search, setSearch] = useState("");
  const [add, setAdd] = useState(false);
  const [detail, setDetail] = useState<Row | null>(null);
  return (
    <>
      <PageHeading
        title="Purchases"
        subtitle="Receive products, track batches, and manage supplier credit."
        actions={
          <button className="btn primary" onClick={() => setAdd(true)}>
            <Plus size={17} />
            New purchase
          </button>
        }
      />
      <div className="metric-strip">
        <div>
          <span>
            <small>Purchase invoices</small>
            <b>{rows?.length || 0}</b>
          </span>
        </div>
        <div>
          <span>
            <small>Total purchased</small>
            <b>{money(rows?.reduce((s, r) => s + r.total, 0))}</b>
          </span>
        </div>
      </div>
      <Section title="Purchase history">
        <div className="toolbar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Search invoice, supplier, or date…"
          />
        </div>
        <State loading={loading} error={error}>
          <Table
            rows={(rows || []).filter((r) =>
              `${r.invoice} ${r.supplier} ${r.date}`
                .toLowerCase()
                .includes(search.toLowerCase()),
            )}
            empty="No purchases recorded"
            onRow={async (r) => setDetail(await api("purchase.detail", r.id))}
            columns={[
              {
                key: "invoice",
                label: "Invoice",
                render: (r) => <b className="invoice-text">{r.invoice}</b>,
              },
              { key: "date", label: "Purchase date" },
              { key: "supplier", label: "Supplier" },
              { key: "total", label: "Total", render: (r) => money(r.total) },
              { key: "paid", label: "Paid", render: (r) => money(r.paid) },
              {
                key: "balance",
                label: "Credit on invoice",
                render: (r) => (
                  <Badge tone={r.total > r.paid ? "amber" : "green"}>
                    {money(r.total - r.paid)}
                  </Badge>
                ),
              },
              { key: "payment_method", label: "Method" },
            ]}
          />
        </State>
      </Section>
      {add && catalog && suppliers && (
        <PurchaseForm
          catalog={catalog}
          suppliers={suppliers}
          onClose={() => setAdd(false)}
        />
      )}
      {detail && (
        <Modal
          title={detail.invoice}
          subtitle={`${detail.supplier} · ${detail.date}`}
          onClose={() => setDetail(null)}
          wide
        >
          <div className="modal-body">
            <Table
              rows={detail.items}
              columns={[
                { key: "product", label: "Product" },
                { key: "batch_number", label: "Batch" },
                { key: "expiry_date", label: "Expiry" },
                {
                  key: "quantity",
                  label: "Quantity",
                  render: (r) => qty(r.quantity),
                },
                {
                  key: "unit_cost",
                  label: "Unit cost",
                  render: (r) => money(r.unit_cost),
                },
                { key: "total", label: "Total", render: (r) => money(r.total) },
              ]}
            />
            <div className="invoice-totals">
              <div>
                Total <b>{money(detail.total)}</b>
              </div>
              <div>
                Paid <b>{money(detail.paid)}</b>
              </div>
              <div>
                Credit <b>{money(detail.total - detail.paid)}</b>
              </div>
            </div>
            <button
              className="btn primary"
              onClick={() =>
                perform(
                  "purchase.print",
                  detail.id,
                  "Purchase invoice sent to printer",
                ).catch(() => {})
              }
            >
              <Printer size={17} />
              Print purchase invoice
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
function PurchaseForm({
  catalog,
  suppliers,
  onClose,
}: {
  catalog: Row;
  suppliers: Row[];
  onClose: () => void;
}) {
  const [lines, setLines] = useState<Row[]>([]);
  const [requestId] = useState(crypto.randomUUID());
  const total = lines.reduce(
    (s, l) => s + Math.round((l.quantity * l.unit_cost) / 1000),
    0,
  );
  function update(index: number, patch: Row) {
    setLines(lines.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  }
  return (
    <Modal
      title="Receive a purchase"
      subtitle="Stock and supplier balances update together when this invoice is saved."
      onClose={onClose}
      wide
    >
      <Form
        submit="Complete purchase"
        onCancel={onClose}
        onSubmit={async (f) => {
          await perform(
            "purchase.complete",
            {
              supplier_id: Number(f.get("supplier_id")),
              date: f.get("date"),
              paid: paisa(f.get("paid")),
              payment_method: f.get("method"),
              reference: f.get("reference"),
              items: lines.map((l) => ({
                product_id: l.product_id,
                quantity: l.quantity,
                unit_cost: l.unit_cost,
                batch_number: l.batch_number,
                expiry_date: l.expiry_date || null,
              })),
              request_id: requestId,
            },
            "Purchase received and stock updated",
          );
          onClose();
        }}
      >
        <div className="modal-body">
          <div className="form-grid">
            <Field label="Supplier" name="supplier_id" required>
              <option value="">Select supplier</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Field>
            <Field
              label="Purchase date"
              name="date"
              type="date"
              required
              value={day()}
            />
            <Field label="Supplier invoice / reference" name="reference" />
          </div>
          <select
            aria-label="Add product to purchase"
            value=""
            onChange={(e) => {
              const p = catalog.products.find(
                (p: Row) => p.id === Number(e.target.value),
              );
              if (p)
                setLines([
                  ...lines,
                  {
                    product_id: p.id,
                    name: p.name,
                    quantity: 1000,
                    unit_cost: p.purchase_price,
                    batch_number: "",
                    expiry_date: "",
                    expiry_tracking: p.expiry_tracking,
                  },
                ]);
            }}
          >
            <option value="">+ Select a product to receive</option>
            {catalog.products
              .filter((p: Row) => p.active)
              .map((p: Row) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
          <div className="purchase-lines">
            {lines.length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Quantity</th>
                      <th>Cost (PKR)</th>
                      <th>Batch number</th>
                      <th>Expiry date</th>
                      <th>Total</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l, i) => (
                      <tr key={i}>
                        <td>
                          <b>{l.name}</b>
                        </td>
                        <td>
                          <input
                            aria-label={`Purchase quantity ${i + 1}`}
                            type="number"
                            min="0.001"
                            step="0.001"
                            value={l.quantity / 1000}
                            required
                            onChange={(e) =>
                              update(i, {
                                quantity: Math.round(
                                  Number(e.target.value) * 1000,
                                ),
                              })
                            }
                          />
                        </td>
                        <td>
                          <input
                            aria-label={`Purchase cost ${i + 1}`}
                            type="number"
                            min="0"
                            step="0.01"
                            value={l.unit_cost / 100}
                            required
                            onChange={(e) =>
                              update(i, {
                                unit_cost: Math.round(
                                  Number(e.target.value) * 100,
                                ),
                              })
                            }
                          />
                        </td>
                        <td>
                          <input
                            aria-label={`Batch number ${i + 1}`}
                            value={l.batch_number}
                            required
                            onChange={(e) =>
                              update(i, { batch_number: e.target.value })
                            }
                          />
                        </td>
                        <td>
                          <input
                            aria-label={`Expiry date ${i + 1}`}
                            type="date"
                            required={!!l.expiry_tracking}
                            value={l.expiry_date}
                            onChange={(e) =>
                              update(i, { expiry_date: e.target.value })
                            }
                          />
                        </td>
                        <td>
                          {money(Math.round((l.quantity * l.unit_cost) / 1000))}
                        </td>
                        <td>
                          <button
                            className="icon-btn"
                            type="button"
                            title="Remove purchase line"
                            onClick={() =>
                              setLines(lines.filter((_, n) => n !== i))
                            }
                          >
                            <Trash2 size={16} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="info-banner">
                Choose products to create purchase batches. Expiry dates are
                required for tracked products.
              </p>
            )}
          </div>
          <div className="form-grid">
            <Field
              label="Amount paid (PKR)"
              name="paid"
              type="number"
              step="0.01"
              min="0"
              value={0}
            />
            <Field label="Payment method" name="method">
              {catalog.settings.payment_methods.map((m: string) => (
                <option key={m}>{m}</option>
              ))}
            </Field>
          </div>
          <div className="invoice-totals">
            <div>
              Purchase total <b>{money(total)}</b>
            </div>
          </div>
        </div>
      </Form>
    </Modal>
  );
}
export function Sales() {
  const { data: rows, error, loading } = useData<Row[]>("sales");
  const { data: catalog } = useData("catalog");
  const user = useApp((s) => s.user);
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [method, setMethod] = useState("");
  const [cashier, setCashier] = useState("");
  const [detail, setDetail] = useState<Row | null>(null);
  const [returns, setReturns] = useState<Row | null>(null);
  return (
    <>
      <PageHeading
        title="Sales history"
        subtitle="Every completed bill, with its payment and return history."
        actions={
          <button
            className="btn primary"
            onClick={() => useApp.getState().navigate("POS / New Sale")}
          >
            <Plus size={17} />
            New sale
          </button>
        }
      />
      <Section
        title="Sales invoices"
        subtitle="Click an invoice to view details and reprint its receipt."
      >
        <div className="toolbar wrap">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Search invoice or customer…"
          />
          <input
            aria-label="Filter sale date"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <select
            aria-label="Filter payment method"
            value={method}
            onChange={(e) => setMethod(e.target.value)}
          >
            <option value="">All payment methods</option>
            {catalog?.settings.payment_methods.map((m: string) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          <select
            aria-label="Filter cashier"
            value={cashier}
            onChange={(e) => setCashier(e.target.value)}
          >
            <option value="">All cashiers</option>
            {[...new Set((rows || []).map((r) => r.cashier))].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <State loading={loading} error={error}>
          <Table
            rows={(rows || []).filter(
              (r) =>
                `${r.invoice} ${r.customer || "Walk-in"}`
                  .toLowerCase()
                  .includes(search.toLowerCase()) &&
                (!from || r.created_at.startsWith(from)) &&
                (!method || r.payment_method === method) &&
                (!cashier || r.cashier === cashier),
            )}
            empty="No sales recorded"
            onRow={async (r) => setDetail(await api("sale.detail", r.id))}
            columns={[
              {
                key: "invoice",
                label: "Invoice",
                render: (r) => <b className="invoice-text">{r.invoice}</b>,
              },
              { key: "created_at", label: "Date & time" },
              {
                key: "customer",
                label: "Customer",
                render: (r) => r.customer || "Walk-in customer",
              },
              { key: "cashier", label: "Cashier" },
              {
                key: "payment_method",
                label: "Payment",
                render: (r) => <Badge>{r.payment_method}</Badge>,
              },
              {
                key: "total",
                label: "Total",
                render: (r) => <b>{money(r.total)}</b>,
              },
              { key: "paid", label: "Paid", render: (r) => money(r.paid) },
            ]}
          />
        </State>
      </Section>
      {detail && (
        <Modal
          title={detail.invoice}
          subtitle={`${detail.created_at} · ${detail.cashier} · ${detail.customer || "Walk-in customer"}`}
          onClose={() => setDetail(null)}
          wide
        >
          <div className="modal-body">
            <Table
              rows={detail.items}
              columns={[
                { key: "product_name", label: "Product" },
                {
                  key: "quantity",
                  label: "Qty",
                  render: (r) => qty(r.quantity),
                },
                {
                  key: "unit_price",
                  label: "Price",
                  render: (r) => money(r.unit_price),
                },
                {
                  key: "discount",
                  label: "Discount",
                  render: (r) => money(r.discount),
                },
                { key: "total", label: "Total", render: (r) => money(r.total) },
                {
                  key: "returned",
                  label: "Returned",
                  render: (r) => qty(r.returned),
                },
              ]}
            />
            <div className="invoice-totals">
              <div>
                Total <b>{money(detail.total)}</b>
              </div>
              <div>
                Paid ({detail.payment_method}) <b>{money(detail.paid)}</b>
              </div>
              {detail.total > detail.paid && (
                <div>
                  Credit on invoice <b>{money(detail.total - detail.paid)}</b>
                </div>
              )}
            </div>
            {detail.returns.length > 0 && (
              <>
                <h3>Return history</h3>
                <Table
                  rows={detail.returns}
                  columns={[
                    { key: "invoice", label: "Return invoice" },
                    { key: "created_at", label: "Date" },
                    {
                      key: "total",
                      label: "Refund",
                      render: (r) => money(r.total),
                    },
                    { key: "reason", label: "Reason" },
                  ]}
                />
              </>
            )}
            <div className="form-footer">
              {user?.role === "admin" && (
                <button
                  className="btn"
                  onClick={() => {
                    setReturns(detail);
                    setDetail(null);
                  }}
                >
                  <RotateCcw size={17} />
                  Process return
                </button>
              )}
              <button
                className="btn"
                onClick={() =>
                  perform("receipt.pdf", detail.id, "Receipt PDF saved").catch(
                    () => {},
                  )
                }
              >
                <Download size={16} />
                Save PDF
              </button>
              <button
                className="btn primary"
                onClick={() =>
                  perform(
                    "receipt.print",
                    { id: detail.id },
                    "Receipt sent to printer",
                  ).catch(() => {})
                }
              >
                <Printer size={17} />
                Reprint receipt
              </button>
            </div>
          </div>
        </Modal>
      )}
      {returns && catalog && (
        <ReturnForm
          sale={returns}
          methods={catalog.settings.payment_methods}
          onClose={() => setReturns(null)}
        />
      )}
    </>
  );
}
function ReturnForm({
  sale,
  methods,
  onClose,
}: {
  sale: Row;
  methods: string[];
  onClose: () => void;
}) {
  const [lines, setLines] = useState<Row[]>(
    sale.items
      .filter((i: Row) => i.returned < i.quantity)
      .map((i: Row) => ({ ...i, returnQty: 0, restock: false })),
  );
  return (
    <Modal
      title="Process sales return"
      subtitle={`${sale.invoice} · Refunds and returned stock are recorded separately.`}
      onClose={onClose}
      wide
    >
      <Form
        submit="Confirm return & refund"
        onCancel={onClose}
        onSubmit={async (f) => {
          await perform(
            "return.complete",
            {
              sale_id: sale.id,
              items: lines
                .filter((l) => l.returnQty > 0)
                .map((l) => ({
                  sale_item_id: l.id,
                  quantity: l.returnQty,
                  restock: l.restock,
                })),
              payment_method: f.get("method"),
              reason: f.get("reason"),
            },
            "Return and refund recorded",
          );
          onClose();
        }}
      >
        <div className="modal-body">
          <div className="info-banner">
            <ShieldCheck size={21} />
            <p>
              Returned goods enter quarantine by default. Only approve
              restocking after inspecting the product’s condition and expiry.
            </p>
          </div>
          <button
            type="button"
            className="btn small-btn"
            onClick={() =>
              setLines(
                lines.map((l) => ({
                  ...l,
                  returnQty: l.quantity - l.returned,
                })),
              )
            }
          >
            Select full return
          </button>
          <Table
            rows={lines}
            columns={[
              { key: "product_name", label: "Product" },
              {
                key: "remaining",
                label: "Returnable",
                render: (r) => qty(r.quantity - r.returned),
              },
              {
                key: "returnQty",
                label: "Return quantity",
                render: (r) => (
                  <input
                    aria-label={`Return quantity ${r.product_name}`}
                    type="number"
                    step="0.001"
                    min="0"
                    max={(r.quantity - r.returned) / 1000}
                    value={r.returnQty / 1000}
                    onChange={(e) =>
                      setLines(
                        lines.map((l) =>
                          l.id === r.id
                            ? {
                                ...l,
                                returnQty: Math.round(
                                  Number(e.target.value) * 1000,
                                ),
                              }
                            : l,
                        ),
                      )
                    }
                  />
                ),
              },
              {
                key: "restock",
                label: "Inspected & sellable",
                render: (r) => (
                  <input
                    aria-label={`Approve restock ${r.product_name}`}
                    type="checkbox"
                    checked={r.restock}
                    onChange={(e) =>
                      setLines(
                        lines.map((l) =>
                          l.id === r.id
                            ? { ...l, restock: e.target.checked }
                            : l,
                        ),
                      )
                    }
                  />
                ),
              },
            ]}
          />
          <Field
            label="Reason for return"
            name="reason"
            type="textarea"
            required
          />
          <Field label="Refund payment method" name="method">
            {methods.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </Field>
          <p className="muted">
            Outstanding customer credit is reduced first. Any remaining refund
            is paid through the selected method.
          </p>
        </div>
      </Form>
    </Modal>
  );
}
export function Inventory() {
  const { data, error, loading } = useData("inventory");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [tab, setTab] = useState("batches");
  const [adjust, setAdjust] = useState<Row | null>(null);
  const [approve, setApprove] = useState<Row | null>(null);
  const batches = data?.batches || [];
  const filtered = batches.filter(
    (b: Row) =>
      `${b.product} ${b.batch_number}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (filter === "all" ||
        (filter === "expired" &&
          b.remaining > 0 &&
          b.days_left !== null &&
          b.days_left < 0) ||
        (filter === "quarantine" && b.status === "quarantine") ||
        (filter === "today" && b.remaining > 0 && b.days_left === 0) ||
        (["3", "7", "30"].includes(filter) &&
          b.remaining > 0 &&
          b.days_left !== null &&
          b.days_left >= 0 &&
          b.days_left <= Number(filter))),
  );
  return (
    <>
      <PageHeading
        title="Inventory & expiry"
        subtitle="Follow every batch, monitor freshness, and maintain accurate stock."
        actions={
          <button
            className="btn primary"
            onClick={() => useApp.getState().navigate("Purchases")}
          >
            <Plus size={17} />
            Receive stock
          </button>
        }
      />
      <div className="stats-grid compact-stats">
        {[
          {
            name: "Stock valuation",
            value: money(
              batches.reduce((s: number, b: Row) => s + b.cost_remaining, 0),
            ),
            icon: Boxes,
          },
          {
            name: "Active batches",
            value: batches.filter(
              (b: Row) => b.remaining > 0 && b.status === "available",
            ).length,
            icon: PackageIcon,
          },
          {
            name: "Expiring within 7 days",
            value: batches.filter(
              (b: Row) =>
                b.remaining > 0 &&
                b.days_left !== null &&
                b.days_left >= 0 &&
                b.days_left <= 7,
            ).length,
            icon: CalendarClock,
          },
          {
            name: "Expired batches",
            value: batches.filter(
              (b: Row) =>
                b.remaining > 0 && b.days_left !== null && b.days_left < 0,
            ).length,
            icon: AlertTriangle,
          },
        ].map((v) => (
          <div className="stat-card" key={v.name}>
            <div>
              <span>{v.name}</span>
              <v.icon size={20} />
            </div>
            <h2>{v.value}</h2>
          </div>
        ))}
      </div>
      <div className="tabs">
        <button
          className={tab === "batches" ? "active" : ""}
          onClick={() => setTab("batches")}
        >
          Stock batches
        </button>
        <button
          className={tab === "movements" ? "active" : ""}
          onClick={() => setTab("movements")}
        >
          Movement history
        </button>
      </div>
      <Section
        title={tab === "batches" ? "Batch inventory" : "Stock movement history"}
        subtitle={
          tab === "batches"
            ? "Earliest valid expiry is allocated first during sales."
            : "Every received, sold, returned, or adjusted quantity is recorded."
        }
      >
        <div className="toolbar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Search product or batch…"
          />
          {tab === "batches" && (
            <select
              aria-label="Expiry filter"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">All batches</option>
              <option value="today">Expiring today</option>
              <option value="3">Expiring within 3 days</option>
              <option value="7">Expiring within 7 days</option>
              <option value="30">Expiring within 30 days</option>
              <option value="expired">Expired</option>
              <option value="quarantine">Quarantined returns</option>
            </select>
          )}
        </div>
        <State loading={loading} error={error}>
          {tab === "batches" ? (
            <Table
              rows={filtered}
              empty="No stock batches found"
              columns={[
                {
                  key: "product",
                  label: "Product",
                  render: (b) => <b>{b.product}</b>,
                },
                { key: "batch_number", label: "Batch" },
                { key: "expiry_date", label: "Expiry" },
                {
                  key: "remaining",
                  label: "Remaining",
                  render: (b) => `${qty(b.remaining)} ${b.unit}`,
                },
                {
                  key: "unit_cost",
                  label: "Batch cost",
                  render: (b) => money(b.unit_cost),
                },
                {
                  key: "status",
                  label: "Status",
                  render: (b) => (
                    <Badge
                      tone={
                        b.status === "quarantine"
                          ? "amber"
                          : b.days_left !== null && b.days_left < 0
                            ? "red"
                            : b.remaining
                              ? "green"
                              : "neutral"
                      }
                    >
                      {b.status === "quarantine"
                        ? "Quarantine"
                        : b.days_left !== null && b.days_left < 0
                          ? "Expired"
                          : b.remaining
                            ? "Available"
                            : "Depleted"}
                    </Badge>
                  ),
                },
                {
                  key: "actions",
                  label: "Actions",
                  render: (b) => (
                    <div className="row-actions">
                      <button className="text-btn" onClick={() => setAdjust(b)}>
                        Adjust
                      </button>
                      {b.status === "quarantine" && b.remaining > 0 && (
                        <button
                          className="text-btn"
                          onClick={() => setApprove(b)}
                        >
                          Inspect & approve
                        </button>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          ) : (
            <Table
              rows={(data?.movements || []).filter((r: Row) =>
                `${r.product} ${r.batch_number}`
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              )}
              columns={[
                { key: "created_at", label: "Date & time" },
                { key: "product", label: "Product" },
                { key: "batch_number", label: "Batch" },
                {
                  key: "quantity",
                  label: "Change",
                  render: (r) => (
                    <b
                      className={
                        r.quantity < 0 ? "danger-text" : "success-text"
                      }
                    >
                      {r.quantity > 0 ? "+" : ""}
                      {qty(r.quantity)}
                    </b>
                  ),
                },
                {
                  key: "type",
                  label: "Type",
                  render: (r) => <Badge>{r.type.replaceAll("_", " ")}</Badge>,
                },
                { key: "reference", label: "Reference" },
                { key: "note", label: "Note" },
              ]}
            />
          )}
        </State>
      </Section>
      {adjust && (
        <Modal
          title="Adjust batch stock"
          subtitle={`${adjust.product} · ${adjust.batch_number} · Current ${qty(adjust.remaining)}`}
          onClose={() => setAdjust(null)}
        >
          <Form
            onCancel={() => setAdjust(null)}
            submit="Record adjustment"
            onSubmit={async (f) => {
              await perform(
                "inventory.adjust",
                {
                  batch_id: adjust.id,
                  quantity: Math.round(Number(f.get("quantity")) * 1000),
                  reason: f.get("reason"),
                  note: f.get("note"),
                },
                "Stock adjustment recorded",
              );
              setAdjust(null);
            }}
          >
            <div className="modal-body">
              <Field
                label="Quantity change"
                name="quantity"
                type="number"
                step="0.001"
                required
                help="Enter a negative value to remove stock, such as -2 or -0.5."
              />
              <Field label="Reason" name="reason">
                <option value="damage">Damaged stock</option>
                <option value="wastage">Wastage</option>
                <option value="expired">Expired stock</option>
                <option value="count">Stock count correction</option>
                <option value="adjustment">Other adjustment</option>
              </Field>
              <Field label="Explanation" name="note" type="textarea" required />
            </div>
          </Form>
        </Modal>
      )}
      {approve && (
        <Modal
          title="Approve inspected return"
          subtitle={`${approve.product} · ${approve.batch_number}`}
          onClose={() => setApprove(null)}
        >
          <Form
            submit="Approve as sellable"
            onCancel={() => setApprove(null)}
            onSubmit={async (f) => {
              await perform(
                "inventory.approve",
                { id: approve.id, note: f.get("note") },
                "Inspected stock approved",
              );
              setApprove(null);
            }}
          >
            <div className="modal-body">
              <p>
                Confirm the packaging, condition, storage, and expiry are safe
                before making this batch available for sale.
              </p>
              <Field
                label="Inspection notes"
                name="note"
                type="textarea"
                required
              />
            </div>
          </Form>
        </Modal>
      )}
    </>
  );
}
function PackageIcon() {
  return <Boxes size={20} />;
}
