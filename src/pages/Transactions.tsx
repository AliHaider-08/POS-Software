import { useEffect, useState } from "react";
import { quantityStep } from "../../shared/selling";
import { isMobileServiceCategory } from "../../shared/mobile-services";
import {
  Plus,
  Printer,
  Download,
  RotateCcw,
  AlertTriangle,
  Boxes,
  CalendarClock,
  ShieldCheck,
  FileText,
  Package,
  ContactRound,
  Check,
  CheckCircle2,
  Clock3,
  AlertCircle,
  ReceiptText,
  CalendarDays,
  ChevronDown,
  Trash2,
} from "lucide-react";
import {
  api,
  Badge,
  Field,
  Form,
  Modal,
  money,
  PageHeading,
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
import { unitBasis } from "../../shared/selling";
import DeleteRecordDialog from "../components/DeleteRecordDialog";
import StockReceiptForm from "../components/StockReceiptForm";
export function Sales() {
  const { data: catalog } = useData("catalog");
  const user = useApp((s) => s.user);
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [method, setMethod] = useState("");
  const [cashier, setCashier] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [search, from, method, cashier]);
  const {
    data: history,
    error,
    loading,
  } = useData<Row>("sales.page", {
    page,
    search,
    date: from,
    payment_method: method,
    cashier_id: cashier ? Number(cashier) : null,
  });
  const [detail, setDetail] = useState<Row | null>(null);
  const [returns, setReturns] = useState<Row | null>(null);
  return (
    <div className="sales-history-page">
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
        icon={<ReceiptText aria-hidden="true" />}
      >
        <div className="toolbar wrap">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Search invoice or customer…"
          />
          <div className={`sales-date-filter ${from ? "has-value" : ""}`}>
            <CalendarDays className="sales-date-icon" aria-hidden="true" />
            <input
              aria-label="Filter sale date"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            {!from && <span aria-hidden="true">Date</span>}
            <ChevronDown className="sales-date-chevron" aria-hidden="true" />
          </div>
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
            {(history?.cashiers || []).map((c: Row) => (
              <option key={c.id} value={c.id}>
                {c.name} (@{c.username})
              </option>
            ))}
          </select>
        </div>
        <State loading={loading} error={error}>
          <Table
            rows={history?.rows || []}
            pagination={{
              page: history?.page || 1,
              pageSize: history?.page_size || 50,
              total: history?.total || 0,
              onChange: setPage,
            }}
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
              {
                key: "cashier",
                label: "Cashier",
                render: (r) => (
                  <span>
                    {r.cashier}
                    <small className="account-username">
                      @{r.cashier_username}
                    </small>
                  </span>
                ),
              },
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
                {
                  key: "product_name",
                  label: "Product",
                  render: (r) => (
                    <>
                      <b>{r.product_name}</b>
                      {r.service_phone && (
                        <small className="muted">
                          {" "}
                          · Mobile: {r.service_phone}
                          {r.service_reference
                            ? ` · ${r.service_reference}`
                            : ""}
                        </small>
                      )}
                    </>
                  ),
                },
                {
                  key: "quantity",
                  label: "Qty",
                  render: (r) => `${qty(r.quantity)} ${r.unit || ""}`,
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
    </div>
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
                  restock: l.service_type ? false : l.restock,
                  ...(l.service_type
                    ? { restore_mobile_balance: !!l.restoreMobile }
                    : {}),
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
          {sale.items.some((item: Row) => item.service_type) && (
            <p className="muted">
              For mobile services, select provider refund only if the provider
              has already returned that balance. A customer refund alone does
              not reverse the load or restore airtime.
            </p>
          )}
          <Table
            rows={lines}
            columns={[
              { key: "product_name", label: "Product" },
              {
                key: "remaining",
                label: "Returnable",
                render: (r) =>
                  `${qty(r.quantity - r.returned)} ${r.unit || ""}`,
              },
              {
                key: "returnQty",
                label: "Return quantity",
                render: (r) => (
                  <input
                    aria-label={`Return quantity ${r.product_name}`}
                    type="number"
                    step={quantityStep(r.unit || "Piece")}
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
                label: "Restock / provider refund",
                render: (r) => (
                  <label className="checkbox">
                    <input
                      aria-label={
                        r.service_type
                          ? `Provider confirmed balance refund for ${r.product_name}`
                          : `Approve restock ${r.product_name}`
                      }
                      type="checkbox"
                      disabled={!r.product_id && !r.service_type}
                      checked={r.service_type ? !!r.restoreMobile : r.restock}
                      onChange={(e) =>
                        setLines(
                          lines.map((l) =>
                            l.id === r.id
                              ? {
                                  ...l,
                                  ...(r.service_type
                                    ? { restoreMobile: e.target.checked }
                                    : { restock: e.target.checked }),
                                }
                              : l,
                          ),
                        )
                      }
                    />
                    {r.service_type
                      ? "Provider refunded balance"
                      : !r.product_id
                        ? "Deleted product: refund only"
                        : "Inspected & sellable"}
                  </label>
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
export function Purchases() {
  const catalog = useData<Row>("catalog");
  const suppliers = useData<Row[]>("suppliers");
  const [creating, setCreating] = useState(false);
  return (
    <div className="purchases-page">
      <PageHeading
        title="Purchases"
        subtitle="Buy from a supplier, save the purchase bill, then add its products to store inventory."
        actions={
          <button
            className="btn primary"
            disabled={!catalog.data || !suppliers.data}
            onClick={() => setCreating(true)}
          >
            <Plus size={17} /> New purchase
          </button>
        }
      />
      <State
        loading={
          (!catalog.data && catalog.loading) ||
          (!suppliers.data && suppliers.loading)
        }
        error={catalog.error || suppliers.error}
      >
        <PurchaseHistory />
      </State>
      {creating && catalog.data && suppliers.data && (
        <StockReceiptForm
          catalog={catalog.data}
          suppliers={suppliers.data}
          purchaseOnly
          onClose={() => setCreating(false)}
        />
      )}
    </div>
  );
}
function PurchaseHistory() {
  const catalog = useData<Row>("catalog");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [search, status]);
  const purchases = useData<Row>("purchases.page", { page, search, status });
  const [remove, setRemove] = useState<Row | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const detail = useData<Row>("purchase.detail", selected, selected !== null);
  return (
    <div className="purchase-history">
      <Section
        title="Supplier purchase invoices"
        subtitle="Review supplier bills and add saved purchases to inventory when the stock is ready."
        icon={<FileText aria-hidden="true" />}
      >
        <div className="toolbar wrap">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Search purchase invoice, supplier, or reference…"
          />
          <select
            aria-label="Purchase inventory status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="all">All purchases</option>
            <option value="pending">Awaiting inventory</option>
            <option value="received">Added to inventory</option>
          </select>
        </div>
        <State loading={purchases.loading} error={purchases.error}>
          <Table
            rows={purchases.data?.rows || []}
            pagination={{
              page: purchases.data?.page || 1,
              pageSize: purchases.data?.page_size || 50,
              total: purchases.data?.total || 0,
              onChange: setPage,
            }}
            empty="No matching purchases. Use New purchase to record a supplier bill."
            columns={[
              {
                key: "invoice",
                label: "Purchase invoice",
                render: (p) => (
                  <>
                    <button
                      className="text-btn purchase-invoice-link"
                      onClick={() => setSelected(p.id)}
                    >
                      {p.invoice}
                    </button>
                    {p.reference && (
                      <small
                        className="purchase-unit"
                        style={{ maxWidth: 180, overflowWrap: "anywhere" }}
                      >
                        {p.reference}
                      </small>
                    )}
                  </>
                ),
              },
              { key: "date", label: "Purchase date" },
              { key: "supplier", label: "Supplier company" },
              {
                key: "inventory_status",
                label: "Inventory",
                render: (p) => (
                  <Badge
                    tone={p.inventory_status === "pending" ? "amber" : "green"}
                  >
                    {p.inventory_status === "pending" ? (
                      <Clock3 size={14} aria-hidden="true" />
                    ) : (
                      <CheckCircle2 size={14} aria-hidden="true" />
                    )}
                    {p.inventory_status === "pending"
                      ? "Awaiting inventory"
                      : "Added to inventory"}
                  </Badge>
                ),
              },
              { key: "total", label: "Total", render: (p) => money(p.total) },
              {
                key: "paid",
                label: "Payment at purchase",
                render: (p) => (
                  <div className="purchase-payment">
                    <span className="purchase-paid">
                      <Check size={14} aria-hidden="true" />
                      Paid {money(p.paid)}
                    </span>
                    <span
                      className={`purchase-unpaid ${p.total > p.paid ? "outstanding" : "settled"}`}
                    >
                      {p.total > p.paid ? (
                        <AlertCircle size={14} aria-hidden="true" />
                      ) : (
                        <Check size={14} aria-hidden="true" />
                      )}
                      Unpaid {money(p.total - p.paid)}
                    </span>
                  </div>
                ),
              },
              {
                key: "actions",
                label: "Actions",
                render: (p) => (
                  <button
                    className="text-btn danger-text"
                    aria-label={`Delete ${p.invoice}`}
                    onClick={() => setRemove(p)}
                  >
                    <Trash2 size={17} /> Delete
                  </button>
                ),
              },
            ]}
          />
        </State>
      </Section>
      {remove && (
        <DeleteRecordDialog
          entity="purchase"
          id={remove.id}
          onClose={() => setRemove(null)}
          onDeleted={() => setSelected(null)}
        />
      )}
      {selected !== null && !remove && (
        <Modal
          title="Purchase invoice"
          subtitle={detail.data?.invoice}
          wide
          onClose={() => setSelected(null)}
        >
          <div className="modal-body">
            <State loading={detail.loading} error={detail.error}>
              {detail.data && (
                <>
                  <p>
                    <b>Supplier:</b> {detail.data.supplier} ·{" "}
                    <b>Purchase date:</b> {detail.data.date}
                  </p>
                  {detail.data.reference && (
                    <p className="muted">
                      Supplier reference: {detail.data.reference}
                    </p>
                  )}
                  <p className="info-banner">
                    {detail.data.inventory_status === "pending"
                      ? "Awaiting inventory. This bill and its payment are saved. Its quantities have not been added to stock."
                      : "Added to inventory. Stock for this purchase has already been received."}
                  </p>
                  <Table
                    rows={detail.data.items}
                    columns={[
                      { key: "product", label: "Product" },
                      { key: "batch_number", label: "Batch" },
                      { key: "expiry_date", label: "Expiry" },
                      {
                        key: "quantity",
                        label: "Quantity",
                        render: (r) =>
                          r.service_value
                            ? `${money(r.service_value)} load`
                            : `${qty(r.quantity)} ${r.unit}`,
                      },
                      {
                        key: "unit_cost",
                        label: "Unit cost",
                        render: (r) => money(r.unit_cost),
                      },
                      {
                        key: "total",
                        label: "Total",
                        render: (r) => money(r.total),
                      },
                    ]}
                  />
                  <div className="invoice-totals">
                    <div>
                      Purchase total <b>{money(detail.data.total)}</b>
                    </div>
                    <div>
                      Paid at purchase ({detail.data.payment_method}){" "}
                      <b>{money(detail.data.paid)}</b>
                    </div>
                    <div>
                      Unpaid at purchase{" "}
                      <b>{money(detail.data.total - detail.data.paid)}</b>
                    </div>
                  </div>
                  <p className="muted">
                    Later supplier payments are listed in Suppliers → Statement.
                  </p>
                  {detail.data.inventory_status === "pending" && (
                    <details>
                      <summary>Resolve a product on this bill</summary>
                      <p className="muted">
                        If a product was already added separately, link its
                        purchase line to the existing product. The original bill
                        description, quantities, prices and supplier balance are
                        preserved.
                      </p>
                      {detail.data.items.map((item: Row, index: number) => (
                        <Form
                          key={`${selected}:${index}:${item.resolved_product_id}`}
                          submit={`Link product for line ${index + 1}`}
                          onSubmit={async (form) => {
                            await perform(
                              "purchase.resolve",
                              {
                                purchase_id: selected,
                                line_index: index,
                                product_id: Number(form.get("product_id")),
                              },
                              "Purchase line linked to the existing product.",
                            );
                          }}
                        >
                          <Field
                            label={`Existing product for line ${index + 1}: ${item.product}`}
                            name="product_id"
                            required
                            value={item.resolved_product_id || ""}
                          >
                            <option value="" disabled>
                              Choose a product ({item.unit})
                            </option>
                            {catalog.data?.products
                              .filter(
                                (p: Row) =>
                                  p.active && p.unit_id === item.unit_id,
                              )
                              .map((p: Row) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                  {p.barcode ? ` — ${p.barcode}` : ""}
                                </option>
                              ))}
                          </Field>
                        </Form>
                      ))}
                    </details>
                  )}
                  {detail.data.inventory_status === "pending" && (
                    <Form
                      submit="Add to inventory"
                      onSubmit={async () => {
                        await perform(
                          "purchase.stock",
                          selected,
                          "Purchased products added to inventory. Supplier payment and dues are unchanged.",
                        );
                      }}
                    >
                      <p className="muted">
                        Add all quantities on this saved bill to inventory. New
                        products will appear in Products and become available in
                        POS.
                      </p>
                    </Form>
                  )}
                  <div className="form-footer">
                    <button
                      className="btn danger-text"
                      onClick={() => setRemove(detail.data!)}
                    >
                      <Trash2 size={17} /> Delete invoice
                    </button>
                    <button
                      className="btn"
                      onClick={() =>
                        perform(
                          "purchase.print",
                          selected,
                          "Purchase invoice sent to printer",
                        ).catch(() => {})
                      }
                    >
                      <Printer size={17} />
                      Print purchase invoice
                    </button>
                  </div>
                </>
              )}
            </State>
          </div>
        </Modal>
      )}
    </div>
  );
}
export function Inventory() {
  const catalogState = useData("catalog");
  const supplierState = useData<Row[]>("suppliers");
  const catalog = catalogState.data;
  const suppliers = supplierState.data;
  const navigate = useApp((s) => s.navigate);
  const [receive, setReceive] = useState(false);
  const { data, error, loading } = useData("inventory");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [filter, setFilter] = useState("all");
  const [tab, setTab] = useState("batches");
  const [adjust, setAdjust] = useState<Row | null>(null);
  const [approve, setApprove] = useState<Row | null>(null);
  const batches = data?.batches || [];
  const mobileWallets = (data?.mobile_wallets || []).filter(
    (wallet: Row) =>
      filter === "all" &&
      (category === "all" ||
        isMobileServiceCategory(
          catalog?.categories.find((c: Row) => String(c.id) === category)?.name,
        )) &&
      `Easy Load ${wallet.provider}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const filtered = batches.filter(
    (b: Row) =>
      `${b.product} ${b.barcode} ${b.batch_number} ${b.category} ${b.supplier || ""}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (category === "all" || String(b.category_id) === category) &&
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
    <div className="inventory-page">
      <PageHeading
        title="Inventory & expiry"
        subtitle="Follow every batch, monitor freshness, and maintain accurate stock."
        actions={
          <>
            <button className="btn" onClick={() => navigate("Products")}>
              <Package size={16} />
              View products
            </button>
            <button className="btn" onClick={() => navigate("Suppliers")}>
              <ContactRound size={16} />
              Manage suppliers
            </button>
            <button
              className="btn primary"
              onClick={() => navigate("Purchases")}
            >
              <FileText size={16} />
              View purchases
            </button>
            <button
              className="btn"
              disabled={catalogState.loading || supplierState.loading}
              onClick={() => setReceive(true)}
            >
              <Plus size={17} />
              Receive stock
            </button>
          </>
        }
      />
      <div className="stats-grid compact-stats inventory-summary">
        {[
          {
            name: "Stock valuation",
            value: money(
              batches.reduce((s: number, b: Row) => s + b.cost_remaining, 0) +
                (data?.mobile_wallets || []).reduce(
                  (sum: number, wallet: Row) => sum + wallet.cost_balance,
                  0,
                ),
            ),
            icon: Package,
          },
          {
            name: "Active batches",
            value: batches.filter(
              (b: Row) => b.remaining > 0 && b.status === "available",
            ).length,
            icon: Boxes,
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
          <div className="stat-card inventory-summary-card" key={v.name}>
            <span className="inventory-summary-icon">
              <v.icon size={24} aria-hidden="true" />
            </span>
            <div className="inventory-summary-copy">
              <span>{v.name}</span>
              <h2>{v.value}</h2>
            </div>
          </div>
        ))}
      </div>
      <div className="tabs inventory-tabs">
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
        <button
          className={tab === "purchases" ? "active" : ""}
          onClick={() => setTab("purchases")}
        >
          Supplier purchases
        </button>
      </div>
      {tab === "purchases" ? (
        <PurchaseHistory />
      ) : (
        <section className="card inventory-register">
          {tab === "movements" && (
            <div className="card-heading">
              <div>
                <h3>Stock movement history</h3>
                <p>
                  Every received, sold, returned, or adjusted quantity is
                  recorded.
                </p>
              </div>
            </div>
          )}
          <div className="toolbar wrap">
            <SearchBox
              value={search}
              onChange={setSearch}
              placeholder="Search product, barcode or batch…"
            />
            {tab === "batches" && (
              <select
                aria-label="Category filter"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="all">All categories</option>
                {(catalog?.categories || []).map((c: Row) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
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
              <div className="inventory-batches">
                {mobileWallets.length > 0 && (
                  <Section
                    title="Mobile service inventory"
                    subtitle="Supplier purchases appear here after Add to inventory. POS sales deduct the available load."
                  >
                    <Table
                      rows={mobileWallets}
                      columns={[
                        {
                          key: "provider",
                          label: "Service / account",
                          render: (wallet: Row) =>
                            `Easy Load · ${wallet.provider}`,
                        },
                        {
                          key: "balance",
                          label: "Available load",
                          render: (wallet: Row) => money(wallet.balance),
                        },
                        {
                          key: "cost_balance",
                          label: "Remaining purchase cost",
                          render: (wallet: Row) => money(wallet.cost_balance),
                        },
                      ]}
                    />
                  </Section>
                )}
                <Table
                  rows={filtered}
                  empty="No stock batches found"
                  columns={[
                    {
                      key: "product",
                      label: "Product",
                      render: (b) => (
                        <div className="inventory-product">
                          <b>{b.product}</b>
                          <small className="muted">
                            {b.barcode || "No barcode"}
                          </small>
                        </div>
                      ),
                    },
                    {
                      key: "remaining",
                      label: "Remaining quantity",
                      render: (b) => (
                        <span className="inventory-remaining">
                          <b>{qty(b.remaining)}</b>{" "}
                          {b.unit === "Piece"
                            ? b.remaining === 1000
                              ? "item"
                              : "items"
                            : b.unit}
                        </span>
                      ),
                    },
                    { key: "category", label: "Category" },
                    {
                      key: "batch_number",
                      label: "Batch",
                      render: (b) => (
                        <span className="inventory-batch-number">
                          {b.batch_number}
                        </span>
                      ),
                    },
                    {
                      key: "supplier",
                      label: "Supplier company",
                      render: (b) => b.supplier || "—",
                    },
                    { key: "expiry_date", label: "Expiry" },
                    {
                      key: "unit_cost",
                      label: "Purchase price",
                      render: (b) => money(b.unit_cost),
                    },
                    {
                      key: "selling_price",
                      label: "Sale price",
                      render: (b) => money(b.selling_price),
                    },
                    {
                      key: "cost_remaining",
                      label: "Purchase total",
                      render: (b) => money(b.cost_remaining),
                    },
                    {
                      key: "sale_total",
                      label: "Sale total",
                      render: (b) =>
                        money(
                          Math.round((b.remaining * b.selling_price) / 1000),
                        ),
                    },
                    {
                      key: "profit",
                      label: "Profit",
                      render: (b) => {
                        const profit =
                          Math.round((b.remaining * b.selling_price) / 1000) -
                          b.cost_remaining;
                        return (
                          <div
                            className={`inventory-profit ${profit < 0 ? "negative" : profit > 0 ? "positive" : "neutral"}`}
                          >
                            <b
                              className={
                                profit < 0
                                  ? "danger-text"
                                  : profit > 0
                                    ? "success-text"
                                    : "muted"
                              }
                            >
                              {money(profit)}
                            </b>
                            <small className="muted">
                              {money(b.selling_price - b.unit_cost)} /{" "}
                              {unitBasis(b.unit)}
                            </small>
                          </div>
                        );
                      },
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
                          <button
                            className="text-btn"
                            onClick={() => setAdjust(b)}
                          >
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
              </div>
            ) : (
              <Table
                rows={(data?.movements || []).filter((r: Row) =>
                  `${r.product} ${r.barcode} ${r.batch_number}`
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
        </section>
      )}
      {receive && catalog && suppliers && (
        <StockReceiptForm
          catalog={catalog}
          suppliers={suppliers}
          onClose={() => setReceive(false)}
        />
      )}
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
    </div>
  );
}
