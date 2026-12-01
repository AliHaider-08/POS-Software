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
import { displayDate } from "../../shared/display";
export function Products() {
  const { data, error, loading } = useData("catalog");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [family, setFamily] = useState("");
  const [edit, setEdit] = useState<Row | null>(null);
  const [label, setLabel] = useState<Row | null>(null);
  const [inactive, setInactive] = useState(false);
  const preferences = useApp((state) => state.preferences);
  const selectedUnit = data?.units.find(
    (unit: Row) => unit.id === Number(edit?.unit_id),
  )?.name;
  const families: Row[] = Array.from(
    new Map<number, Row>(
      (data?.products || [])
        .filter(
          (p: Row) =>
            p.family_id &&
            (inactive || p.active) &&
            (!category || p.category_id === Number(category)),
        )
        .map((p: Row) => [
          p.family_id,
          { id: p.family_id, name: p.family_name, category: p.category },
        ]),
    ).values(),
  ).sort((a, b) => a.name.localeCompare(b.name));
  const suggestedNames = Array.from(
    new Set<string>(
      (data?.products || [])
        .filter(
          (p: Row) =>
            p.family_name &&
            (!edit?.category_id || p.category_id === Number(edit.category_id)),
        )
        .map((p: Row) => p.family_name),
    ),
  );
  const suggestedVariants = Array.from(
    new Set<string>([
      ...(data?.products || [])
        .filter(
          (p: Row) =>
            p.family_name === (edit?.family_name || edit?.name) &&
            (!edit?.category_id || p.category_id === Number(edit.category_id)),
        )
        .map((p: Row) => p.variant)
        .filter(Boolean),
      ...((
        data?.categories.find((c: Row) => c.id === Number(edit?.category_id))
          ?.name || ""
      )
        .toLowerCase()
        .includes("drink")
        ? ["1 L", "1.5 L", "2 L", "Can", "250 mL", "500 mL"]
        : []),
    ]),
  );
  const rows = (data?.products || []).filter(
    (p: Row) =>
      (inactive || p.active) &&
      (!category || p.category_id === Number(category)) &&
      (!family || p.family_id === Number(family)) &&
      `${p.name} ${p.barcode} ${p.brand} ${p.family_name || ""} ${p.variant || ""}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  return (
    <>
      <PageHeading
        title="Products"
        subtitle="Organize categories, products and their sizes or types. Each subtype has its own price and stock."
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
            <button
              className="btn primary"
              onClick={() =>
                setEdit({ opening_request_id: crypto.randomUUID() })
              }
            >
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
            <small>Catalog products / subtypes</small>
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
            <small>Product groups in this view</small>
            <b>{families.length} products with sizes or types</b>
          </span>
        </div>
      </div>
      <State loading={loading} error={error}>
        <Section
          title="Product catalog"
          subtitle={`${rows.length} products / subtypes`}
        >
          <div className="toolbar">
            <SearchBox
              value={search}
              onChange={setSearch}
              placeholder="Search product, subtype, barcode, or brand…"
            />
            <select
              aria-label="Filter category"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setFamily("");
              }}
            >
              <option value="">All categories</option>
              {data?.categories.map((c: Row) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter product"
              value={family}
              onChange={(event) => setFamily(event.target.value)}
            >
              <option value="">All products / subtypes</option>
              {families.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                  {!category ? ` · ${group.category}` : ""}
                </option>
              ))}
            </select>
            <label className="inline-check">
              <input
                type="checkbox"
                checked={inactive}
                onChange={(e) => {
                  setInactive(e.target.checked);
                  setFamily("");
                }}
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
                key: "next_expiry",
                label: "Next expiry",
                render: (p) =>
                  p.next_expiry ? (
                    <span
                      className={p.next_expiry < day() ? "danger-text" : ""}
                    >
                      {displayDate(p.next_expiry, preferences)}
                    </span>
                  ) : (
                    "—"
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
                      title={`Add subtype to ${p.family_name || p.name}`}
                      onClick={() =>
                        setEdit({
                          name: p.family_name || p.name,
                          family_name: p.family_name || p.name,
                          category_id: p.category_id,
                          brand: p.brand,
                          unit_id: p.unit_id,
                          expiry_tracking: !!p.expiry_tracking,
                          adding_variant: true,
                          opening_request_id: crypto.randomUUID(),
                        })
                      }
                    >
                      <Plus size={17} />
                    </button>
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
          title={
            edit.id
              ? "Edit product"
              : edit.adding_variant
                ? "Add subtype"
                : "Add product"
          }
          subtitle={
            edit.id
              ? "Manage product details. Receive additional stock in Inventory & Expiry."
              : "Add product details, quantity and expiry date in the selected selling unit."
          }
          onClose={() => setEdit(null)}
          wide
        >
          <Form
            onCancel={() => setEdit(null)}
            submit={
              edit.id
                ? "Save product"
                : edit.adding_variant
                  ? "Add subtype"
                  : "Add product"
            }
            onSubmit={async (f) => {
              const quantity = edit.id ? 0 : scaled(f.get("quantity"));
              const expiryDate = String(f.get("expiry_date") || "");
              if (!edit.id && expiryDate && quantity <= 0)
                throw new Error(
                  "Enter a quantity greater than zero to save an expiry date.",
                );
              await perform(
                "product.save",
                {
                  id: edit.id,
                  name: f.get("name"),
                  variant: String(f.get("variant") || ""),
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
                  opening_stock:
                    !edit.id && quantity > 0
                      ? {
                          quantity,
                          expiry_date: expiryDate || null,
                          request_id: edit.opening_request_id,
                        }
                      : undefined,
                },
                quantity > 0
                  ? "Product and opening stock saved"
                  : "Product saved",
              );
              setEdit(null);
            }}
          >
            <div className="form-grid modal-body">
              <label className="field">
                <span>
                  Product name <b>*</b>
                </span>
                <input
                  name="name"
                  aria-label="Product name"
                  list="product-family-names"
                  required
                  maxLength={200}
                  value={edit.family_name || edit.name || ""}
                  onChange={(event) =>
                    setEdit({
                      ...edit,
                      name: event.target.value,
                      family_name: event.target.value,
                    })
                  }
                />
                <datalist id="product-family-names">
                  {suggestedNames.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
                <small>
                  Base product, for example Pepsi. Reuse the same name for its
                  sizes and types.
                </small>
              </label>
              <label className="field">
                <span>Subtype / size{edit.adding_variant && <b> *</b>}</span>
                <input
                  name="variant"
                  aria-label="Subtype / size"
                  list="product-variant-sizes"
                  maxLength={80}
                  required={!!edit.adding_variant}
                  placeholder="e.g. 1 L, 1.5 L, Can, 500 g, Large"
                  value={edit.variant || ""}
                  onChange={(event) =>
                    setEdit({ ...edit, variant: event.target.value })
                  }
                />
                <datalist id="product-variant-sizes">
                  {suggestedVariants.map((variant) => (
                    <option key={variant} value={variant} />
                  ))}
                </datalist>
                <small>
                  Optional for a single product. Each subtype has its own
                  barcode, prices, quantity and expiry.
                </small>
              </label>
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
              <label className="field">
                <span>
                  Category <b>*</b>
                </span>
                <select
                  name="category_id"
                  aria-label="Category"
                  required
                  value={edit.category_id || ""}
                  onChange={(event) =>
                    setEdit({
                      ...edit,
                      category_id: Number(event.target.value),
                    })
                  }
                >
                  <option value="">Select category</option>
                  {data.categories
                    .filter((c: Row) => c.active || c.id === edit.category_id)
                    .map((c: Row) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
              <Field name="brand" label="Brand" value={edit.brand} />
              <label className="field">
                <span>
                  Selling unit <b>*</b>
                </span>
                <select
                  name="unit_id"
                  aria-label="Selling unit"
                  required
                  value={edit.unit_id || ""}
                  onChange={(event) =>
                    setEdit({ ...edit, unit_id: Number(event.target.value) })
                  }
                >
                  <option value="">Select selling unit</option>
                  {data.units.map((u: Row) => (
                    <option value={u.id} key={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
                <small>
                  {edit.variant
                    ? "For bottles, cans or packets sold whole, choose Piece or Packet. A 1.5 L size is one piece, not 1.5 litres of stock."
                    : "Choose how this product is counted, weighed or measured."}
                </small>
              </label>
              <Field
                name="min_stock"
                label="Minimum stock level"
                type="number"
                step="0.001"
                min="0"
                value={(edit.min_stock || 0) / 1000}
                help={
                  selectedUnit
                    ? `Measured in ${selectedUnit}.`
                    : "Uses the selected selling unit."
                }
              />
              <Field
                name="purchase_price"
                label="Reference purchase price (PKR)"
                type="number"
                step="0.01"
                min="0"
                value={(edit.purchase_price || 0) / 100}
                help={
                  selectedUnit
                    ? `Cost per ${selectedUnit}; used to value opening stock.`
                    : "Cost per selling unit; used to value opening stock."
                }
              />
              <Field
                name="selling_price"
                label="Selling price (PKR)"
                type="number"
                step="0.01"
                min="0"
                required
                value={(edit.selling_price || 0) / 100}
                help={
                  selectedUnit
                    ? `Price per ${selectedUnit}.`
                    : "Price per selling unit."
                }
              />
              {!edit.id && (
                <>
                  <label className="field">
                    <span>
                      Quantity <b>*</b>
                    </span>
                    <input
                      name="quantity"
                      aria-label="Quantity"
                      type="number"
                      min="0"
                      max="1000000"
                      step="0.001"
                      required
                      value={edit.opening_quantity ?? "0"}
                      onChange={(event) =>
                        setEdit({
                          ...edit,
                          opening_quantity: event.target.value,
                        })
                      }
                    />
                    <small>
                      {selectedUnit
                        ? `Opening quantity in ${selectedUnit}.`
                        : "Select a selling unit for this quantity."}{" "}
                      Use decimals for weighed or liquid products. Enter 0 for a
                      catalog-only product.
                    </small>
                  </label>
                  <label className="field">
                    <span>
                      Expiry date
                      {edit.expiry_tracking &&
                        Number(edit.opening_quantity) > 0 && <b> *</b>}
                    </span>
                    <input
                      name="expiry_date"
                      aria-label="Expiry date"
                      type="date"
                      min={day()}
                      required={
                        !!edit.expiry_tracking &&
                        Number(edit.opening_quantity) > 0
                      }
                      value={edit.opening_expiry || ""}
                      onChange={(event) =>
                        setEdit({
                          ...edit,
                          opening_expiry: event.target.value,
                          expiry_tracking:
                            !!event.target.value || edit.expiry_tracking,
                        })
                      }
                    />
                    <small>
                      Applies to the opening quantity. Required when expiry
                      tracking is enabled.
                    </small>
                  </label>
                  <p className="info-banner span-2">
                    Opening quantity records stock already on hand. It does not
                    record a supplier purchase or payment. For stock bought from
                    a supplier, use Receive stock.
                  </p>
                </>
              )}
              <div className="span-2">
                <Field
                  name="description"
                  label="Description"
                  type="textarea"
                  value={edit.description}
                />
              </div>
              <label className="field checkbox">
                <span>Track expiry dates</span>
                <input
                  type="checkbox"
                  name="expiry_tracking"
                  aria-label="Track expiry dates"
                  checked={!!edit.expiry_tracking}
                  onChange={(event) =>
                    setEdit({
                      ...edit,
                      expiry_tracking: event.target.checked,
                      ...(!event.target.checked ? { opening_expiry: "" } : {}),
                    })
                  }
                />
              </label>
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
