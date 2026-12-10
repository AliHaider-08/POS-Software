import { useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Plus,
  Download,
  ShoppingCart,
  Wallet,
  Users,
  Pencil,
  Printer,
  Trash2,
  Coins,
  ContactRound,
} from "lucide-react";
import type { Row } from "../../shared/types";
import {
  api,
  Badge,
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
import { displayDate } from "../../shared/display";
import AccountPdfButton from "../components/AccountPdfButton";
import { beginCustomerSale } from "./POS";

export default function CustomerKhata() {
  const [month, setMonth] = useState(day().slice(0, 7));
  const [search, setSearch] = useState("");
  const [onlyDue, setOnlyDue] = useState(false);
  const [customerId, setCustomerId] = useState<number | null>(null);
  const [edit, setEdit] = useState<Row | null>(null);
  const [entry, setEntry] = useState<Row | null>(null);
  const [purchase, setPurchase] = useState<Row | null>(null);
  const [collect, setCollect] = useState<Row | null>(null);
  const [invoice, setInvoice] = useState<Row | null>(null);
  const [view, setView] = useState("daily");
  const summary = useData<Row>("khata.summary", { month });
  const detail = useData<Row>(
    "khata.detail",
    { month, customer_id: customerId },
    customerId !== null,
  );
  const { data: catalog } = useData("catalog");
  const preferences = useApp((s) => s.preferences);
  const data = detail.data;
  const summaryReady = !summary.loading && !summary.error && !!summary.data;
  const customers = summary.data?.customers || [];
  const filteredCustomers = customers.filter(
    (c: Row) =>
      `${c.name} ${c.phone}`.toLowerCase().includes(search.toLowerCase()) &&
      (!onlyDue || c.total_balance > 0),
  );
  const monthPicker = (
    <label className="khata-month">
      Statement month
      <input
        type="month"
        aria-label="Khata month"
        value={month}
        onChange={(e) => {
          if (e.target.value) setMonth(e.target.value);
        }}
      />
    </label>
  );
  async function openInvoice(id: number) {
    try {
      setInvoice(await api("sale.detail", id));
    } catch (e) {
      useApp
        .getState()
        .notify(
          e instanceof Error ? e.message : "Unable to open invoice.",
          true,
        );
    }
  }
  return (
    <div className="khata-page">
      <div className="khata-page-heading">
        <span className="khata-heading-icon">
          <Users aria-hidden="true" />
        </span>
        <PageHeading
          title={customerId !== null ? "Customer khata" : "Udhar / Loans"}
          subtitle={
            customerId !== null
              ? "Add every visit to this same account. Purchases and payments keep their own dates."
              : "Create a customer once, then record their purchases and repayments every day."
          }
          actions={
            customerId !== null ? (
              <button className="btn" onClick={() => setCustomerId(null)}>
                <ArrowLeft size={16} />
                All customers
              </button>
            ) : (
              <button
                className="btn primary"
                disabled={!summaryReady}
                onClick={() => setEdit({})}
              >
                <Plus size={17} />
                Add khata customer
              </button>
            )
          }
        />
      </div>
      {customerId === null ? (
        <>
          <div className="khata-summary">
            <Metric
              label="Total customer udhar"
              value={summaryReady ? money(summary.data?.outstanding) : "—"}
              note="All customer visits · outstanding balance"
              icon={<Wallet aria-hidden="true" />}
            />
            <Metric
              label="New udhar this month"
              value={
                summaryReady
                  ? money(
                      (summary.data?.udhar || 0) + (summary.data?.loans || 0),
                    )
                  : "—"
              }
              note="Unpaid daily purchases and existing linked balances"
              icon={<ShoppingCart aria-hidden="true" />}
              tone="peach"
            />
            <Metric
              label="Collected this month"
              value={summaryReady ? money(summary.data?.collected) : "—"}
              note="Repayments received"
              icon={<Coins aria-hidden="true" />}
              tone="green"
            />
            <Metric
              label="Khata customers"
              value={summaryReady ? summary.data?.customers.length || 0 : "—"}
              note="Separate account for every customer"
              icon={<Users aria-hidden="true" />}
              tone="purple"
            />
          </div>
          <div className="khata-register-panel">
            <Section
              title="Customer khata register"
              subtitle="Use the same customer account every day. The month below filters the statement; it does not limit purchases."
              icon={<ContactRound aria-hidden="true" />}
            >
              <div className="toolbar khata-toolbar">
                <SearchBox
                  value={search}
                  onChange={setSearch}
                  placeholder="Search khata customer or phone…"
                />
                {monthPicker}
                <label className="khata-due-filter">
                  <input
                    type="checkbox"
                    checked={onlyDue}
                    onChange={(e) => setOnlyDue(e.target.checked)}
                  />
                  With outstanding udhar
                </label>
              </div>
              <State loading={summary.loading} error={summary.error}>
                <div className="khata-directory">
                  {summaryReady && customers.length === 0 ? (
                    <div className="khata-empty">
                      <span className="khata-empty-icon">
                        <Users aria-hidden="true" />
                      </span>
                      <h3>No customer accounts yet</h3>
                      <p>
                        Add a khata customer to start recording purchases and
                        repayments.
                      </p>
                      <button
                        className="btn primary"
                        aria-label="Add your first khata customer"
                        disabled={!summaryReady}
                        onClick={() => setEdit({})}
                      >
                        <Plus size={17} aria-hidden="true" />
                        Add khata customer
                      </button>
                    </div>
                  ) : (
                    <Table
                      rows={filteredCustomers}
                      empty="No khata customers match these filters"
                      columns={[
                        {
                          key: "name",
                          label: "Customer",
                          render: (c) => (
                            <div className="udhar-contact">
                              <b>{c.name}</b>
                              <small>{c.phone || `Customer #${c.id}`}</small>
                            </div>
                          ),
                        },
                        {
                          key: "monthly_income",
                          label: "Monthly income / budget",
                          render: (c) =>
                            c.monthly_income
                              ? money(c.monthly_income)
                              : "Not set",
                        },
                        {
                          key: "udhar",
                          label: "Month's new udhar",
                          render: (c) => money(c.udhar + c.loans),
                        },
                        {
                          key: "collected",
                          label: "Month's repayments",
                          render: (c) => money(c.collected),
                        },
                        {
                          key: "total_balance",
                          label: "Total outstanding",
                          render: (c) => (
                            <b
                              className={
                                c.total_balance ? "maroon-text" : "success-text"
                              }
                            >
                              {money(c.total_balance)}
                            </b>
                          ),
                        },
                        {
                          key: "actions",
                          label: "Actions",
                          render: (c) => (
                            <div className="row-actions">
                              <button
                                className="btn small-btn primary"
                                onClick={() => setPurchase(c)}
                              >
                                Add daily purchase
                              </button>
                              <button
                                className="btn small-btn"
                                onClick={() => {
                                  setCustomerId(c.id);
                                  setView("daily");
                                }}
                              >
                                Open khata
                              </button>
                              <AccountPdfButton
                                kind="customer"
                                id={c.id}
                                className="btn small-btn"
                                label="Save PDF"
                              />
                              {c.total_balance > 0 && (
                                <button
                                  className="text-btn"
                                  onClick={() => setCollect(c)}
                                >
                                  Collect payment
                                </button>
                              )}
                            </div>
                          ),
                        },
                      ]}
                    />
                  )}
                </div>
              </State>
            </Section>
          </div>
          <div className="info-banner">
            <Users size={20} />
            <p>
              Add each customer once. Use Add daily purchase on every visit:
              today's products and tomorrow's products are separate bills in the
              same khata. Collect payment whenever the customer pays. Company
              lending is recorded separately under Other money loans.
            </p>
          </div>
        </>
      ) : (
        <State loading={detail.loading} error={detail.error}>
          {data && (
            <>
              <section className="card khata-profile">
                <div>
                  <span className="eyebrow">
                    CUSTOMER ACCOUNT · #{data.party.id}
                  </span>
                  <h2>{data.party.name}</h2>
                  <p>
                    {data.party.phone || "No phone number"}
                    {data.party.address ? ` · ${data.party.address}` : ""}
                  </p>
                  <p>
                    Monthly income / budget (current):{" "}
                    <b>
                      {data.party.monthly_income
                        ? money(data.party.monthly_income)
                        : "Not set"}
                    </b>
                  </p>
                </div>
                <button className="btn" onClick={() => setEdit(data.party)}>
                  <Pencil size={15} />
                  Edit customer
                </button>
                {monthPicker}
              </section>
              <div className="khata-account-actions">
                <button
                  className="btn primary"
                  onClick={() => setPurchase(data.party)}
                >
                  <ShoppingCart size={16} />
                  Add daily purchase
                </button>
                <button
                  className="btn"
                  onClick={() => beginCustomerSale(data.party.id)}
                >
                  <ShoppingCart size={16} />
                  New credit sale
                </button>
                <button className="btn" onClick={() => setEntry(data.party)}>
                  <Plus size={16} />
                  Add past udhar
                </button>
                <button
                  className="btn"
                  disabled={!data.current_balance}
                  onClick={() =>
                    setCollect({
                      ...data.party,
                      total_balance: data.current_balance,
                    })
                  }
                >
                  <Wallet size={16} />
                  Collect payment
                </button>
                <AccountPdfButton kind="customer" id={data.party.id} />
                <button
                  className="btn"
                  onClick={() =>
                    perform(
                      "khata.export",
                      { customer_id: data.party.id, month },
                      "Monthly khata exported",
                    ).catch(() => {})
                  }
                >
                  <Download size={16} />
                  Export month PDF
                </button>
              </div>
              <div className="khata-summary">
                <Metric
                  label="New udhar this month"
                  value={money(data.udhar + data.loans)}
                  note={`Purchases ${money(data.udhar)} · Loans ${money(data.loans)}`}
                />
                <Metric
                  label="Payments this month"
                  value={money(data.collected + data.paid_at_purchase)}
                  note={`At purchase ${money(data.paid_at_purchase)} · Repayments ${money(data.collected)}`}
                />
                <Metric
                  label="Month closing balance"
                  value={money(data.closing)}
                  note={`Opening balance ${money(data.opening)}`}
                />
                <Metric
                  label="Total outstanding now"
                  value={money(data.current_balance)}
                  note={`Store ${money(data.store_credit)} · Loans ${money(data.loan_balance)}`}
                />
              </div>
              <div className="tabs">
                <button
                  className={view === "daily" ? "active" : ""}
                  onClick={() => setView("daily")}
                >
                  Day by day
                </button>
                <button
                  className={view === "entries" ? "active" : ""}
                  onClick={() => setView("entries")}
                >
                  All transactions
                </button>
              </div>
              <Section
                title={
                  view === "daily"
                    ? "Daily udhar and repayments"
                    : "Dated account history"
                }
                subtitle={`${displayDate(data.from, preferences)} to ${displayDate(data.to, preferences)} · Balances include amounts carried from earlier months.`}
              >
                {view === "daily" ? (
                  <Table
                    rows={data.daily}
                    empty="No customer activity in this month"
                    columns={[
                      { key: "date", label: "Date" },
                      {
                        key: "purchases",
                        label: "Purchases",
                        render: (r) => money(r.purchases),
                      },
                      {
                        key: "udhar",
                        label: "New udhar",
                        render: (r) => money(r.udhar),
                      },
                      {
                        key: "loans",
                        label: "Money lent",
                        render: (r) => money(r.loans),
                      },
                      {
                        key: "collected",
                        label: "Paid",
                        render: (r) => money(r.collected + r.paid_at_purchase),
                      },
                      {
                        key: "returns",
                        label: "Return credit",
                        render: (r) => money(r.returns),
                      },
                      {
                        key: "balance",
                        label: "Day closing balance",
                        render: (r) => <b>{money(r.balance)}</b>,
                      },
                    ]}
                  />
                ) : (
                  <Table
                    rows={data.events}
                    empty="No transactions in this month"
                    columns={[
                      { key: "date", label: "Date" },
                      {
                        key: "reference",
                        label: "Entry",
                        render: (r) => (
                          <div className="khata-entry-copy">
                            <b>{r.type}</b>
                            {r.sale_id ? (
                              <button
                                className="text-btn"
                                onClick={() => openInvoice(r.sale_id)}
                              >
                                {r.reference}
                              </button>
                            ) : (
                              <small>{r.reference}</small>
                            )}
                            <small>{r.description}</small>
                            {r.type === "Purchase" && (
                              <small>
                                Bill {money(r.purchase_total)} · Paid at
                                purchase {money(r.purchase_total - r.debit)}
                              </small>
                            )}
                          </div>
                        ),
                      },
                      {
                        key: "debit",
                        label: "Udhar added",
                        render: (r) => (r.debit ? money(r.debit) : "—"),
                      },
                      {
                        key: "credit",
                        label: "Paid / credit",
                        render: (r) => (r.credit ? money(r.credit) : "—"),
                      },
                      {
                        key: "balance",
                        label: "Running balance",
                        render: (r) => <b>{money(r.balance)}</b>,
                      },
                    ]}
                  />
                )}
              </Section>
              {data.linked_loans.length > 0 && (
                <Section
                  title="Linked money loans"
                  subtitle="These balances are included in the customer's total outstanding."
                >
                  <Table
                    rows={data.linked_loans}
                    columns={[
                      {
                        key: "id",
                        label: "Reference",
                        render: (l) => `UDH-${l.id}`,
                      },
                      { key: "date", label: "Loan date" },
                      { key: "due_date", label: "Due date" },
                      {
                        key: "amount",
                        label: "Lent",
                        render: (l) => money(l.amount),
                      },
                      {
                        key: "repaid",
                        label: "Repaid",
                        render: (l) => money(l.repaid),
                      },
                      {
                        key: "balance",
                        label: "Remaining",
                        render: (l) => (
                          <Badge tone={l.balance ? "amber" : "green"}>
                            {money(l.balance)}
                          </Badge>
                        ),
                      },
                    ]}
                  />
                </Section>
              )}
            </>
          )}
        </State>
      )}
      {edit && (
        <CustomerForm
          customer={edit}
          onClose={() => setEdit(null)}
          onSaved={(id) => {
            if (!edit.id) {
              setCustomerId(id);
              setMonth(day().slice(0, 7));
              setView("daily");
            }
          }}
        />
      )}
      {purchase && catalog && (
        <DailyPurchaseForm
          customer={purchase}
          catalog={catalog}
          onClose={() => setPurchase(null)}
          onSaved={() => {
            setCustomerId(purchase.id);
            setMonth(day().slice(0, 7));
            setView("daily");
          }}
        />
      )}
      {entry && <EntryForm customer={entry} onClose={() => setEntry(null)} />}
      {collect && (
        <CollectionForm
          customer={collect}
          methods={catalog?.settings.payment_methods || ["Cash"]}
          defaultMethod={catalog?.settings.default_payment || "Cash"}
          onClose={() => setCollect(null)}
        />
      )}
      {invoice && (
        <Modal
          title={invoice.invoice}
          subtitle={`${invoice.customer} · ${displayDate(invoice.created_at, preferences)}`}
          onClose={() => setInvoice(null)}
          wide
        >
          <div className="modal-body">
            <Table
              rows={invoice.items}
              columns={[
                { key: "product_name", label: "Product" },
                {
                  key: "quantity",
                  label: "Quantity",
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
              ]}
            />
            <div className="invoice-totals">
              <div>
                Bill total <b>{money(invoice.total)}</b>
              </div>
              <div>
                Paid at purchase <b>{money(invoice.paid)}</b>
              </div>
              <div>
                Udhar added <b>{money(invoice.total - invoice.paid)}</b>
              </div>
            </div>
            <button
              className="btn primary"
              onClick={() =>
                perform(
                  "receipt.print",
                  { id: invoice.id },
                  "Receipt sent to printer",
                ).catch(() => {})
              }
            >
              <Printer size={16} />
              Print receipt
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
function Metric({
  label,
  value,
  note,
  icon = <Wallet aria-hidden="true" />,
  tone = "rose",
}: {
  label: string;
  value: string | number;
  note: string;
  icon?: ReactNode;
  tone?: "rose" | "peach" | "green" | "purple";
}) {
  return (
    <div className={`stat-card khata-metric ${tone}`}>
      <div className="khata-metric-icon">{icon}</div>
      <div className="khata-metric-copy">
        <span>{label}</span>
        <h2>{value}</h2>
        <p>{note}</p>
      </div>
    </div>
  );
}
function DailyPurchaseForm({
  customer,
  catalog,
  onClose,
  onSaved,
}: {
  customer: Row;
  catalog: Row;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [lines, setLines] = useState<Row[]>([]);
  const [received, setReceived] = useState("0");
  const [requestId] = useState(crypto.randomUUID());
  const preferences = useApp((s) => s.preferences);
  const products: Row[] = catalog.products.filter((p: Row) => p.active);
  const total = lines.reduce(
    (sum, line) => sum + Math.round((line.quantity * line.unit_price) / 1000),
    0,
  );
  const paid = paisa(received);
  const updateQuantity = (id: number, quantity: number) => {
    const product = products.find((p) => p.id === id);
    if (
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > (product?.sellable_stock || 0)
    ) {
      useApp
        .getState()
        .notify(
          `Only ${qty(product?.sellable_stock || 0)} ${product?.unit || ""} available for ${product?.name || "this product"}.`,
          true,
        );
      return;
    }
    setLines((rows) =>
      rows.map((line) =>
        line.product_id === id ? { ...line, quantity } : line,
      ),
    );
  };
  return (
    <Modal
      title="Add daily purchase"
      subtitle={`${customer.name} · Products are added to this customer's existing khata.`}
      onClose={onClose}
      wide
    >
      <Form
        submit="Save daily purchase"
        onCancel={onClose}
        onSubmit={async (f) => {
          if (!lines.length)
            throw new Error("Choose at least one product for this purchase.");
          await perform(
            "sale.complete",
            {
              customer_id: customer.id,
              items: lines.map((line) => ({
                product_id: line.product_id,
                quantity: line.quantity,
                unit_price: line.unit_price,
                discount: 0,
              })),
              discount: 0,
              received: paid,
              payment_method: f.get("method"),
              request_id: requestId,
            },
            "Daily purchase saved to customer khata",
          );
          onSaved();
          onClose();
        }}
      >
        <div className="modal-body">
          <div className="khata-daily-date">
            <span>Purchase date</span>
            <b>{displayDate(day(), preferences)}</b>
            <small>
              Each bill is dated automatically when saved. Use this same account
              again on the next visit.
            </small>
          </div>
          <label className="field">
            <span>Add product</span>
            <select
              aria-label="Add product to daily purchase"
              value=""
              onChange={(e) => {
                const product = products.find(
                  (p) => p.id === Number(e.target.value),
                );
                if (!product || product.sellable_stock <= 0) return;
                const existing = lines.find(
                  (line) => line.product_id === product.id,
                );
                if (existing)
                  updateQuantity(product.id, existing.quantity + 1000);
                else
                  setLines([
                    ...lines,
                    {
                      product_id: product.id,
                      name: product.name,
                      unit: product.unit,
                      quantity: Math.min(1000, product.sellable_stock),
                      unit_price: product.selling_price,
                    },
                  ]);
              }}
            >
              <option value="">Select a product for today's purchase</option>
              {products.map((p) => (
                <option
                  key={p.id}
                  value={p.id}
                  disabled={p.sellable_stock <= 0}
                >
                  {p.name} · {money(p.selling_price)} · {qty(p.sellable_stock)}{" "}
                  {p.unit} available
                </option>
              ))}
            </select>
          </label>
          <Table
            rows={lines.map((line) => ({ ...line, id: line.product_id }))}
            empty="Choose the products purchased on this visit"
            columns={[
              {
                key: "name",
                label: "Product",
                render: (line) => <b>{line.name}</b>,
              },
              {
                key: "quantity",
                label: "Quantity",
                render: (line) => (
                  <input
                    aria-label={`Daily quantity for ${line.name}`}
                    type="number"
                    min="0.001"
                    step="0.001"
                    value={line.quantity / 1000}
                    onChange={(e) =>
                      updateQuantity(
                        line.product_id,
                        Math.max(1, Math.round(Number(e.target.value) * 1000)),
                      )
                    }
                  />
                ),
              },
              {
                key: "unit_price",
                label: "Price",
                render: (line) => money(line.unit_price),
              },
              {
                key: "total",
                label: "Total",
                render: (line) =>
                  money(Math.round((line.quantity * line.unit_price) / 1000)),
              },
              {
                key: "actions",
                label: "",
                render: (line) => (
                  <button
                    className="icon-btn"
                    type="button"
                    aria-label={`Remove daily purchase ${line.name}`}
                    onClick={() =>
                      setLines(
                        lines.filter(
                          (row) => row.product_id !== line.product_id,
                        ),
                      )
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                ),
              },
            ]}
          />
          <div className="form-grid khata-daily-payment">
            <label className="field">
              <span>Paid now (PKR)</span>
              <input
                aria-label="Daily purchase paid now (PKR)"
                name="received"
                type="number"
                min="0"
                step="0.01"
                value={received}
                onChange={(e) => setReceived(e.target.value)}
                required
              />
            </label>
            <Field
              label="Payment method"
              name="method"
              value={catalog.settings.default_payment || "Cash"}
            >
              {catalog.settings.payment_methods.map((m: string) => (
                <option key={m}>{m}</option>
              ))}
            </Field>
          </div>
          <div className="invoice-totals">
            <div>
              Purchase total <b>{money(total)}</b>
            </div>
            <div>
              Paid now <b>{money(Math.min(total, paid))}</b>
            </div>
            <div>
              Udhar added <b>{money(Math.max(0, total - paid))}</b>
            </div>
            {paid > total && (
              <div>
                Change to return <b>{money(paid - total)}</b>
              </div>
            )}
          </div>
          <p className="muted">
            Leave Paid now at 0 for a fully unpaid purchase. Any remaining
            amount is added to the khata; products and stock are saved with the
            bill.
          </p>
        </div>
      </Form>
    </Modal>
  );
}
function CustomerForm({
  customer: c,
  onClose,
  onSaved,
}: {
  customer: Row;
  onClose: () => void;
  onSaved: (id: number) => void;
}) {
  return (
    <Modal
      title={c.id ? "Edit khata customer" : "Add khata customer"}
      onClose={onClose}
    >
      <Form
        submit="Save customer"
        onCancel={onClose}
        onSubmit={async (f) => {
          const id = await perform(
            "customer.save",
            {
              id: c.id,
              name: f.get("name"),
              phone: f.get("phone"),
              address: f.get("address"),
              monthly_income: paisa(f.get("monthly_income")),
              opening_balance: c.id
                ? c.opening_balance
                : paisa(f.get("opening_balance")),
              opening_balance_date: c.id
                ? undefined
                : f.get("opening_balance_date"),
            },
            "Customer saved",
          );
          onSaved(id);
          onClose();
        }}
      >
        <div className="modal-body">
          <Field label="Customer name" name="name" value={c.name} required />
          <Field label="Phone number" name="phone" value={c.phone} />
          <Field
            label="Address"
            name="address"
            type="textarea"
            value={c.address}
          />
          <Field
            label="Monthly income / budget (PKR)"
            name="monthly_income"
            type="number"
            step="0.01"
            min="0"
            value={(c.monthly_income || 0) / 100}
            help="For example, 12000. This is a reference amount, not a payment."
          />
          {!c.id && (
            <>
              <Field
                label="Opening udhar (PKR)"
                name="opening_balance"
                type="number"
                min="0"
                step="0.01"
                value={0}
                help="Older outstanding debt only. Do not enter it again as a past purchase."
              />
              <Field
                label="Opening balance date"
                name="opening_balance_date"
                type="date"
                value={day()}
                required
              />
            </>
          )}
        </div>
      </Form>
    </Modal>
  );
}
function EntryForm({
  customer,
  onClose,
}: {
  customer: Row;
  onClose: () => void;
}) {
  const [requestId] = useState(crypto.randomUUID());
  return (
    <Modal title="Add past udhar" subtitle={customer.name} onClose={onClose}>
      <Form
        submit="Save dated udhar"
        onCancel={onClose}
        onSubmit={async (f) => {
          await perform(
            "khata.entry",
            {
              customer_id: customer.id,
              date: f.get("date"),
              amount: paisa(f.get("amount")),
              description: f.get("description"),
              request_id: requestId,
            },
            "Dated udhar saved",
          );
          onClose();
        }}
      >
        <div className="modal-body">
          <p className="muted">
            Use this for earlier purchases recorded outside the system. For a
            new product bill, use New credit sale so product details and stock
            are recorded.
          </p>
          <Field
            label="Purchase date"
            name="date"
            type="date"
            value={day()}
            required
          />
          <Field
            label="Udhar amount (PKR)"
            name="amount"
            type="number"
            step="0.01"
            min="0.01"
            required
          />
          <Field
            label="Products / purchase description"
            name="description"
            type="textarea"
            required
          />
        </div>
      </Form>
    </Modal>
  );
}
function CollectionForm({
  customer,
  methods,
  defaultMethod,
  onClose,
}: {
  customer: Row;
  methods: string[];
  defaultMethod: string;
  onClose: () => void;
}) {
  const [requestId] = useState(crypto.randomUUID());
  return (
    <Modal
      title="Collect khata payment"
      subtitle={`${customer.name} · Total outstanding ${money(customer.total_balance)}`}
      onClose={onClose}
    >
      <Form
        submit="Save payment"
        onCancel={onClose}
        onSubmit={async (f) => {
          await perform(
            "khata.collect",
            {
              customer_id: customer.id,
              amount: paisa(f.get("amount")),
              date: f.get("date"),
              payment_method: f.get("method"),
              note: f.get("note"),
              request_id: requestId,
            },
            "Customer payment saved",
          );
          onClose();
        }}
      >
        <div className="modal-body">
          <Field
            label="Payment amount (PKR)"
            name="amount"
            type="number"
            min="0.01"
            step="0.01"
            value={customer.total_balance / 100}
            required
          />
          <Field
            label="Payment date"
            name="date"
            type="date"
            value={day()}
            required
          />
          <Field label="Payment method" name="method" value={defaultMethod}>
            {methods.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </Field>
          <Field label="Note / reference" name="note" type="textarea" />
          <p className="muted">
            Payments clear store credit first, then linked money loans from
            oldest to newest. Cash payments update the cash balance
            automatically.
          </p>
        </div>
      </Form>
    </Modal>
  );
}
