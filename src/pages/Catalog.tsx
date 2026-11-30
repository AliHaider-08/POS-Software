import { useState } from "react";
import {
  Plus,
  Download,
  Upload,
  Barcode,
  Pencil,
  Package,
  Users,
  ContactRound,
  Search,
} from "lucide-react";
import {
  api,
  day,
  Badge,
  Confirm,
  Field,
  Form,
  Modal,
  money,
  PageHeading,
  paisa,
  perform,
  qty,
  scaled,
  SearchBox,
  Section,
  State,
  Table,
  useApp,
  useData,
} from "../lib";
import type { Row } from "../../shared/types";
export function Products() {
  const { data, error, loading } = useData("catalog");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [edit, setEdit] = useState<Row | null>(null);
  const [label, setLabel] = useState<Row | null>(null);
  const [inactive, setInactive] = useState(false);
  const rows = (data?.products || []).filter(
    (p: Row) =>
      (inactive || p.active) &&
      (!category || p.category_id === Number(category)) &&
      `${p.name} ${p.barcode} ${p.brand}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  return (
    <>
      <PageHeading
        title="Products"
        subtitle="Organize your catalog, prices, and product details."
        actions={
          <>
            <button
              className="btn"
              onClick={() => useApp.getState().navigate("Inventory & Expiry")}
            >
              <Package size={16} />
              Receive stock
            </button>
            <button
              className="btn"
              onClick={() =>
                perform(
                  "products.import",
                  undefined,
                  "Products imported successfully",
                ).catch(() => {})
              }
            >
              <Upload size={16} />
              Import CSV
            </button>
            <button
              className="btn"
              onClick={() =>
                perform(
                  "products.export",
                  undefined,
                  "Product CSV exported",
                ).catch(() => {})
              }
            >
              <Download size={16} />
              Export
            </button>
            <button className="btn primary" onClick={() => setEdit({})}>
              <Plus size={17} />
              Add product
            </button>
          </>
        }
      />
      <div className="metric-strip">
        <div>
          <Package size={20} />
          <span>
            <small>Total products</small>
            <b>{data?.products.filter((p: Row) => p.active).length || 0}</b>
          </span>
        </div>
        <div>
          <Barcode size={20} />
          <span>
            <small>With barcodes</small>
            <b>
              {data?.products.filter((p: Row) => p.barcode && p.active)
                .length || 0}
            </b>
          </span>
        </div>
        <div>
          <span>
            <small>Next: receive supplier stock in Inventory & Expiry</small>
            <b>Adding or importing products does not add stock</b>
          </span>
        </div>
      </div>
      <State loading={loading} error={error}>
        <Section title="Product catalog" subtitle={`${rows.length} products`}>
          <div className="toolbar">
            <SearchBox
              value={search}
              onChange={setSearch}
              placeholder="Search name, barcode, or brand…"
            />
            <select
              aria-label="Filter category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">All categories</option>
              {data?.categories.map((c: Row) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <label className="inline-check">
              <input
                type="checkbox"
                checked={inactive}
                onChange={(e) => setInactive(e.target.checked)}
              />
              Show inactive
            </label>
          </div>
          <Table
            rows={rows}
            empty="Add your first product"
            columns={[
              {
                key: "name",
                label: "Product",
                render: (p) => (
                  <div className="product-cell">
                    <span className="product-avatar">
                      <Package size={20} />
                    </span>
                    <span>
                      <b>{p.name}</b>
                      <small>
                        {p.barcode || "No barcode"}
                        {p.brand && ` · ${p.brand}`}
                      </small>
                    </span>
                  </div>
                ),
              },
              { key: "category", label: "Category" },
              {
                key: "selling_price",
                label: "Selling price",
                render: (p) => money(p.selling_price),
              },
              {
                key: "stock",
                label: "Available",
                render: (p) => (
                  <span>
                    {qty(p.sellable_stock)}{" "}
                    <small className="muted">{p.unit}</small>
                  </span>
                ),
              },
              {
                key: "status",
                label: "Status",
                render: (p) => (
                  <Badge
                    tone={
                      !p.active
                        ? "neutral"
                        : p.sellable_stock <= p.min_stock
                          ? "amber"
                          : "green"
                    }
                  >
                    {!p.active
                      ? "Inactive"
                      : p.sellable_stock <= p.min_stock
                        ? "Low stock"
                        : "In stock"}
                  </Badge>
                ),
              },
              {
                key: "actions",
                label: "Actions",
                render: (p) => (
                  <div className="row-actions">
                    <button
                      className="icon-btn"
                      title="Print barcode labels"
                      onClick={() => setLabel(p)}
                    >
                      <Barcode size={18} />
                    </button>
                    <button
                      className="icon-btn"
                      title={`Edit ${p.name}`}
                      onClick={() => setEdit(p)}
                    >
                      <Pencil size={17} />
                    </button>
                  </div>
                ),
              },
            ]}
          />
        </Section>
      </State>
      {edit && data && (
        <Modal
          title={edit.id ? "Edit product" : "Add product"}
          subtitle="Manage product details. Receive stock through a purchase invoice."
          onClose={() => setEdit(null)}
          wide
        >
          <Form
            onCancel={() => setEdit(null)}
            submit={edit.id ? "Save product" : "Add product"}
            onSubmit={async (f) => {
              await perform(
                "product.save",
                {
                  id: edit.id,
                  name: f.get("name"),
                  barcode: f.get("barcode"),
                  category_id: Number(f.get("category_id")),
                  brand: f.get("brand"),
                  unit_id: Number(f.get("unit_id")),
                  purchase_price: paisa(f.get("purchase_price")),
                  selling_price: paisa(f.get("selling_price")),
                  min_stock: scaled(f.get("min_stock")),
                  expiry_tracking: f.has("expiry_tracking"),
                  description: f.get("description"),
                  active: f.has("active"),
                },
                "Product saved. Receive supplier stock in Inventory & Expiry before selling.",
              );
              setEdit(null);
            }}
          >
            <div className="form-grid modal-body">
              <Field
                name="name"
                label="Product name"
                value={edit.name}
                required
              />
              <div>
                <Field
                  name="barcode"
                  label="Barcode / internal code"
                  value={edit.barcode}
                />
                <button
                  type="button"
                  className="text-btn"
                  style={{ marginTop: -14, marginBottom: 15 }}
                  onClick={(e) => {
                    const input = e.currentTarget
                      .closest("form")
                      ?.elements.namedItem("barcode") as HTMLInputElement;
                    if (input)
                      input.value =
                        "SSS-" +
                        crypto
                          .randomUUID()
                          .slice(0, 12)
                          .replaceAll("-", "")
                          .toUpperCase();
                  }}
                >
                  Generate internal barcode
                </button>
              </div>
              <Field
                name="category_id"
                label="Category"
                value={edit.category_id}
                required
              >
                <option value="">Select category</option>
                {data.categories
                  .filter((c: Row) => c.active || c.id === edit.category_id)
                  .map((c: Row) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </Field>
              <Field name="brand" label="Brand" value={edit.brand} />
              <Field
                name="unit_id"
                label="Selling unit"
                value={edit.unit_id}
                required
              >
                <option value="">Select selling unit</option>
                {data.units.map((u: Row) => (
                  <option value={u.id} key={u.id}>
                    {u.name}
                  </option>
                ))}
              </Field>
              <Field
                name="min_stock"
                label="Minimum stock level"
                type="number"
                step="0.001"
                min="0"
                value={(edit.min_stock || 0) / 1000}
              />
              <Field
                name="purchase_price"
                label="Reference purchase price (PKR)"
                type="number"
                step="0.01"
                min="0"
                value={(edit.purchase_price || 0) / 100}
              />
              <Field
                name="selling_price"
                label="Selling price (PKR)"
                type="number"
                step="0.01"
                min="0"
                required
                value={(edit.selling_price || 0) / 100}
              />
              <div className="span-2">
                <Field
                  name="description"
                  label="Description"
                  type="textarea"
                  value={edit.description}
                />
              </div>
              <Field
                name="expiry_tracking"
                label="Track expiry dates"
                type="checkbox"
                value={edit.expiry_tracking}
              />
              <Field
                name="active"
                label="Active product"
                type="checkbox"
                value={edit.active ?? true}
              />
            </div>
          </Form>
        </Modal>
      )}
      {label && (
        <Modal
          title="Print barcode labels"
          subtitle={label.name}
          onClose={() => setLabel(null)}
        >
          <Form
            submit="Print labels"
            onCancel={() => setLabel(null)}
            onSubmit={async (f) => {
              await perform(
                "barcode.print",
                {
                  product_id: label.id,
                  copies: Number(f.get("copies")),
                  format: f.get("format"),
                },
                "Labels sent to printer",
              );
              setLabel(null);
            }}
          >
            <div className="modal-body">
              <Field
                name="copies"
                label="Number of labels"
                type="number"
                min="1"
                value={1}
                required
              />
              <Field name="format" label="Barcode format" value="code128">
                <option value="code128">Code 128 / internal</option>
                <option value="ean13">EAN-13</option>
                <option value="ean8">EAN-8</option>
                <option value="upca">UPC-A</option>
              </Field>
              <p className="muted">
                Numeric barcode formats must include a valid check digit.
              </p>
            </div>
          </Form>
        </Modal>
      )}
    </>
  );
}
export function Categories() {
  const { data, error, loading } = useData("catalog");
  const [edit, setEdit] = useState<Row | null>(null);
  const [search, setSearch] = useState("");
  const [remove, setRemove] = useState<Row | null>(null);
  return (
    <>
      <PageHeading
        title="Categories"
        subtitle="Keep supermarket products easy to find and manage."
        actions={
          <button className="btn primary" onClick={() => setEdit({})}>
            <Plus size={17} />
            Add category
          </button>
        }
      />
      <Section title="Product categories">
        <div className="toolbar">
          <SearchBox value={search} onChange={setSearch} />
        </div>
        <State loading={loading} error={error}>
          <Table
            rows={(data?.categories || []).filter((r: Row) =>
              r.name.toLowerCase().includes(search.toLowerCase()),
            )}
            columns={[
              {
                key: "name",
                label: "Category",
                render: (r) => <b>{r.name}</b>,
              },
              {
                key: "count",
                label: "Products",
                render: (r) =>
                  data.products.filter((p: Row) => p.category_id === r.id)
                    .length,
              },
              {
                key: "active",
                label: "Status",
                render: (r) => (
                  <Badge tone={r.active ? "green" : "neutral"}>
                    {r.active ? "Active" : "Archived"}
                  </Badge>
                ),
              },
              {
                key: "actions",
                label: "Actions",
                render: (r) => (
                  <div className="row-actions">
                    <button
                      className="btn small-btn"
                      onClick={() => setEdit(r)}
                    >
                      <Pencil size={15} />
                      Edit
                    </button>
                    <button className="text-btn" onClick={() => setRemove(r)}>
                      Delete
                    </button>
                  </div>
                ),
              },
            ]}
          />
        </State>
      </Section>
      {remove && (
        <Confirm
          title="Delete unused category?"
          onClose={() => setRemove(null)}
          onConfirm={() =>
            perform("category.delete", remove.id, "Category deleted")
          }
        >
          <p>
            Delete {remove.name}? Categories linked to products must be archived
            instead.
          </p>
        </Confirm>
      )}
      {edit && (
        <Modal
          title={edit.id ? "Edit category" : "Add category"}
          onClose={() => setEdit(null)}
        >
          <Form
            onCancel={() => setEdit(null)}
            onSubmit={async (f) => {
              await perform(
                "category.save",
                { id: edit.id, name: f.get("name"), active: f.has("active") },
                "Category saved",
              );
              setEdit(null);
            }}
          >
            <div className="modal-body">
              <Field
                label="Category name"
                name="name"
                value={edit.name}
                required
              />
              <Field
                label="Active category"
                name="active"
                type="checkbox"
                value={edit.active ?? true}
              />
              <p className="muted">
                Archive a category to remove it from new product forms while
                preserving existing records.
              </p>
            </div>
          </Form>
        </Modal>
      )}
    </>
  );
}
export function Parties({ kind }: { kind: "customer" | "supplier" }) {
  const plural = kind === "customer" ? "Customers" : "Suppliers";
  const { data: rows, error, loading } = useData<Row[]>(plural.toLowerCase());
  const { data: catalog } = useData("catalog");
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState<Row | null>(null);
  const [payment, setPayment] = useState<Row | null>(null);
  const [ledger, setLedger] = useState<Row | null>(null);
  const Icon = kind === "customer" ? Users : ContactRound;
  return (
    <>
      <PageHeading
        title={plural}
        subtitle={
          kind === "customer"
            ? "Manage your customers, credit balances, and payment history."
            : "Manage supplier contacts, payables, and purchase records."
        }
        actions={
          <button className="btn primary" onClick={() => setEdit({})}>
            <Plus size={17} />
            Add {kind}
          </button>
        }
      />
      <div className="metric-strip">
        <div>
          <Icon size={22} />
          <span>
            <small>Total {plural.toLowerCase()}</small>
            <b>{rows?.length || 0}</b>
          </span>
        </div>
        <div>
          <span>
            <small>
              {kind === "customer"
                ? "Total outstanding credit"
                : "Total supplier payables"}
            </small>
            <b>{money(rows?.reduce((s, r) => s + r.balance, 0))}</b>
          </span>
        </div>
      </div>
      <Section title={`${plural} directory`}>
        <div className="toolbar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Search name or phone…"
          />
        </div>
        <State loading={loading} error={error}>
          <Table
            rows={(rows || []).filter((r) =>
              `${r.name} ${r.phone}`
                .toLowerCase()
                .includes(search.toLowerCase()),
            )}
            empty={`Add your first ${kind}`}
            columns={[
              { key: "name", label: "Name", render: (r) => <b>{r.name}</b> },
              { key: "phone", label: "Phone" },
              { key: "address", label: "Address" },
              {
                key: "balance",
                label: "Outstanding",
                render: (r) => (
                  <b className={r.balance ? "maroon-text" : ""}>
                    {money(r.balance)}
                  </b>
                ),
              },
              {
                key: "actions",
                label: "Actions",
                render: (r) => (
                  <div className="row-actions">
                    <button
                      className="text-btn"
                      onClick={async () => {
                        setLedger(
                          await api("party.ledger", { kind, id: r.id }),
                        );
                      }}
                    >
                      Statement
                    </button>
                    {r.balance > 0 && (
                      <button
                        className="btn small-btn"
                        onClick={() =>
                          setPayment({ ...r, request_id: crypto.randomUUID() })
                        }
                      >
                        Record payment
                      </button>
                    )}
                    <button
                      className="icon-btn"
                      title={`Edit ${r.name}`}
                      onClick={() => setEdit(r)}
                    >
                      <Pencil size={16} />
                    </button>
                  </div>
                ),
              },
            ]}
          />
        </State>
      </Section>
      {edit && (
        <Modal
          title={`${edit.id ? "Edit" : "Add"} ${kind}`}
          onClose={() => setEdit(null)}
        >
          <Form
            onCancel={() => setEdit(null)}
            onSubmit={async (f) => {
              await perform(
                `${kind}.save`,
                {
                  id: edit.id,
                  name: f.get("name"),
                  phone: f.get("phone"),
                  address: f.get("address"),
                  ...(kind === "customer"
                    ? {
                        monthly_income: paisa(f.get("monthly_income")),
                        opening_balance_date: edit.id
                          ? undefined
                          : String(f.get("opening_balance_date") || day()),
                      }
                    : {}),
                  opening_balance: edit.id
                    ? edit.opening_balance
                    : paisa(f.get("opening_balance")),
                },
                `${plural.slice(0, -1)} saved`,
              );
              setEdit(null);
            }}
          >
            <div className="modal-body">
              <Field label="Name" name="name" value={edit.name} required />
              <Field label="Phone number" name="phone" value={edit.phone} />
              {kind === "customer" && (
                <Field
                  label="Monthly income / budget (PKR)"
                  name="monthly_income"
                  type="number"
                  min="0"
                  step="0.01"
                  value={(edit.monthly_income || 0) / 100}
                  help="Optional household income or monthly spending budget; this is not a payment."
                />
              )}
              <Field
                label="Address"
                name="address"
                value={edit.address}
                type="textarea"
              />
              {!edit.id && (
                <Field
                  label="Opening balance (PKR)"
                  name="opening_balance"
                  type="number"
                  step="0.01"
                  min="0"
                  value={0}
                  help="Outstanding amount before using this software."
                />
              )}
              {!edit.id && kind === "customer" && (
                <Field
                  label="Opening balance date"
                  name="opening_balance_date"
                  type="date"
                  value={day()}
                  required
                />
              )}
            </div>
          </Form>
        </Modal>
      )}
      {payment && (
        <Modal
          title={`Record ${kind === "customer" ? "customer" : "supplier"} payment`}
          subtitle={`${payment.name} · Outstanding ${money(payment.balance)}`}
          onClose={() => setPayment(null)}
        >
          <Form
            onCancel={() => setPayment(null)}
            submit="Record payment"
            onSubmit={async (f) => {
              await perform(
                "payment.record",
                {
                  kind,
                  party_id: payment.id,
                  amount: paisa(f.get("amount")),
                  payment_method: f.get("method"),
                  note: f.get("note"),
                  date: f.get("date"),
                  request_id: payment.request_id,
                },
                "Payment recorded",
              );
              setPayment(null);
            }}
          >
            <div className="modal-body">
              <Field
                label="Amount (PKR)"
                name="amount"
                type="number"
                step="0.01"
                min="0.01"
                required
              />
              <Field label="Payment method" name="method">
                {catalog?.settings.payment_methods.map((m: string) => (
                  <option key={m}>{m}</option>
                ))}
              </Field>
              <Field
                label="Payment date"
                name="date"
                type="date"
                value={day()}
                required
              />
              <Field label="Note / reference" name="note" />
            </div>
          </Form>
        </Modal>
      )}
      {ledger && (
        <Modal
          title={`${ledger.party.name} — statement`}
          subtitle={`Opening ${money(ledger.party.opening_balance)} · Current balance ${money(ledger.party.balance)}`}
          onClose={() => setLedger(null)}
          wide
        >
          <div className="modal-body">
            <h3>{kind === "customer" ? "Sales" : "Purchases"}</h3>
            {ledger.manual_entries?.length > 0 && (
              <>
                <h3 className="subheading">Past udhar entries</h3>
                <Table
                  rows={ledger.manual_entries}
                  columns={[
                    { key: "date", label: "Purchase date" },
                    { key: "description", label: "Description" },
                    {
                      key: "amount",
                      label: "Udhar added",
                      render: (r) => money(r.amount),
                    },
                  ]}
                />
              </>
            )}
            <Table
              rows={ledger.transactions}
              columns={[
                { key: "invoice", label: "Invoice" },
                { key: "created_at", label: "Date" },
                { key: "total", label: "Total", render: (r) => money(r.total) },
                {
                  key: "paid",
                  label: "Paid at invoice",
                  render: (r) => money(r.paid),
                },
              ]}
            />
            <h3 className="subheading">Payments & refunds</h3>
            <Table
              rows={ledger.payments}
              columns={[
                { key: "created_at", label: "Date" },
                { key: "kind", label: "Type" },
                {
                  key: "amount",
                  label: "Amount",
                  render: (r) => money(r.amount),
                },
                { key: "payment_method", label: "Method" },
                { key: "note", label: "Reference" },
              ]}
            />
            {ledger.returns?.length > 0 && (
              <>
                <h3 className="subheading">Credit adjustments from returns</h3>
                <Table
                  rows={ledger.returns}
                  columns={[
                    { key: "invoice", label: "Return" },
                    {
                      key: "total",
                      label: "Returned",
                      render: (r) => money(r.total),
                    },
                    {
                      key: "credit_refund",
                      label: "Credit reduced",
                      render: (r) => money(r.credit_refund),
                    },
                    { key: "reason", label: "Reason" },
                  ]}
                />
              </>
            )}
            <div className="form-footer">
              <button
                className="btn primary"
                onClick={() =>
                  perform(
                    "party.export",
                    { kind, id: ledger.party.id },
                    "Statement exported as PDF",
                  ).catch(() => {})
                }
              >
                <Download size={16} />
                Export statement PDF
              </button>
              <button
                className="btn"
                onClick={() => {
                  useApp.getState().navigate("Reports");
                  setLedger(null);
                }}
              >
                Open reports
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
