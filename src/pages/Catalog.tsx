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
  Layers3,
  Store,
  Croissant,
  Drumstick,
  SprayCan,
  Milk,
  CupSoda,
  Cookie,
  Snowflake,
  ShoppingBasket,
  Trash2,
  Coins,
  FileText,
  CreditCard,
  Wallet,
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
import DeleteRecordDialog from "../components/DeleteRecordDialog";
import ProductFormFields from "../components/ProductFormFields";
import MobileWallets from "../components/MobileWallets";
import {
  isMobileService,
  isMobileServiceCategory,
  isVariableMobileService,
  mobileServiceAliases,
} from "../../shared/mobile-services";
import { categorySubtypeDefaults } from "../../shared/subtypes";
import { categoryBrandDefaults } from "../../shared/brands";
import { isChickenCategory } from "../../shared/chicken";
import { findMatchingProduct } from "../../shared/product-identity";
import wholeChickenThumbnail from "../Images/product-whole-chicken.png";
export function Products() {
  const { data, error, loading } = useData("catalog");
  const supplierState = useData<Row[]>("suppliers");
  const [addSupplier, setAddSupplier] = useState(false);
  const [mobileBalances, setMobileBalances] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [family, setFamily] = useState("");
  const [edit, setEdit] = useState<Row | null>(null);
  const [remove, setRemove] = useState<Row | null>(null);
  const [label, setLabel] = useState<Row | null>(null);
  const [inactive, setInactive] = useState(false);
  const preferences = useApp((state) => state.preferences);
  const chickenProduct = isChickenCategory(
    data?.categories.find((c: Row) => c.id === Number(edit?.category_id))
      ?.name || "",
  );
  const mobileProduct =
    isMobileService(edit) ||
    isMobileServiceCategory(
      data?.categories.find((c: Row) => c.id === Number(edit?.category_id))
        ?.name,
    );
  const barcode = String(edit?.barcode || "").trim();
  const existingItem =
    edit && !edit.id && data
      ? findMatchingProduct<Row>(data.products, edit)
      : undefined;
  const legacyChickenUnit =
    !!edit?.id &&
    isChickenCategory(
      data?.categories.find((c: Row) => c.id === edit.category_id)?.name || "",
    ) &&
    data?.units.find((u: Row) => u.id === edit.unit_id)?.name !== "Kilogram";
  const duplicateBarcode =
    !chickenProduct && barcode
      ? data?.products.find(
          (p: Row) =>
            p.id !== edit?.id &&
            p.id !== existingItem?.id &&
            p.barcode === barcode,
        )
      : undefined;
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
          {
            id: p.family_id,
            name: p.family_name,
            category: p.category,
            category_id: p.category_id,
          },
        ]),
    ).values(),
  ).sort((a, b) => a.name.localeCompare(b.name));
  const selectedCategory = data?.categories.find(
    (c: Row) => c.id === Number(category),
  );
  const rows = (data?.products || [])
    .filter(
      (p: Row) =>
        (inactive || p.active) &&
        (!category || p.category_id === Number(category)) &&
        (!family || p.family_id === Number(family)) &&
        `${p.name} ${p.barcode} ${p.brand} ${p.family_name || ""} ${p.variant || ""} ${mobileServiceAliases(p)}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort(
      (a: Row, b: Row) =>
        a.category.localeCompare(b.category) || a.name.localeCompare(b.name),
    );
  return (
    <>
      <div className="products-page">
        <PageHeading
          title="Products"
          subtitle="Products received from suppliers appear here automatically. Manage their details, selling prices and categories."
          actions={
            <>
              <button
                className="btn primary"
                onClick={() => useApp.getState().navigate("Purchases")}
              >
                <Package size={16} />
                View purchases
              </button>
              <button
                className="btn"
                onClick={() => useApp.getState().navigate("Inventory & Expiry")}
              >
                <Package size={16} />
                Receive stock
              </button>
              <button className="btn" onClick={() => setMobileBalances(true)}>
                <Wallet size={16} /> Mobile balances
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
                className="btn"
                onClick={() =>
                  setEdit({
                    category_id:
                      Number(category) ||
                      families.find((group) => group.id === Number(family))
                        ?.category_id,
                    opening_request_id: crypto.randomUUID(),
                  })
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
            <span className="products-metric-icon">
              <Package size={29} aria-hidden="true" />
            </span>
            <span>
              <small>Catalog products</small>
              <b>{data?.products.filter((p: Row) => p.active).length || 0}</b>
            </span>
          </div>
          <div>
            <span className="products-metric-icon">
              <Barcode size={29} aria-hidden="true" />
            </span>
            <span>
              <small>With barcodes</small>
              <b>
                {data?.products.filter((p: Row) => p.barcode && p.active)
                  .length || 0}
              </b>
            </span>
          </div>
          <div>
            <span className="products-metric-icon">
              <Layers3 size={29} aria-hidden="true" />
            </span>
            <span>
              <small>Product groups in this view</small>
              <b title="Products with sizes or types">{families.length}</b>
            </span>
          </div>
        </div>
        <State loading={loading} error={error}>
          <Section
            title="Product catalog"
            icon={<Package size={33} aria-hidden="true" />}
            subtitle={`${selectedCategory ? `${selectedCategory.name} · ` : ""}${rows.length} products / subtypes`}
          >
            <div className="toolbar">
              <SearchBox
                value={search}
                onChange={setSearch}
                placeholder="Search product, subtype, barcode, or company / brand…"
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
                  label: "Product / Category",
                  render: (p) => (
                    <div className="product-cell">
                      <span className="product-avatar">
                        {isChickenCategory(p.category) &&
                        String(p.name).trim().toLowerCase() ===
                          "whole chicken" ? (
                          <img src={wholeChickenThumbnail} alt="" />
                        ) : (
                          <Package size={31} aria-hidden="true" />
                        )}
                      </span>
                      <span className="products-product-copy">
                        <b>{p.name}</b>
                        <small className="products-category">
                          Category: {p.category}
                        </small>
                        <small>{p.barcode || "No barcode"}</small>
                      </span>
                    </div>
                  ),
                },
                ...(!isChickenCategory(
                  data?.categories.find((c: Row) => c.id === Number(category))
                    ?.name || "",
                )
                  ? [
                      {
                        key: "brand",
                        label: "Company / brand",
                        render: (p: Row) => p.brand || "—",
                      },
                    ]
                  : []),
                {
                  key: "selling_price",
                  label: "Selling price",
                  render: (p) => (
                    <strong className="products-price">
                      {isVariableMobileService(p)
                        ? "Amount entered at POS"
                        : money(p.selling_price)}
                      {p.packet_size >= 2 && (
                        <small>
                          {" "}
                          / piece · {money(p.packet_price)} / packet (
                          {p.packet_size})
                        </small>
                      )}
                    </strong>
                  ),
                },
                {
                  key: "stock",
                  label: "Stock",
                  render: (p) =>
                    isMobileService(p) ? (
                      <span className="products-stock">
                        Money stock:{" "}
                        <b>
                          {money(
                            data?.mobile_wallets.find(
                              (w: Row) => w.id === p.mobile_wallet_id,
                            )?.balance || 0,
                          )}
                        </b>
                      </span>
                    ) : (
                      <span className="products-stock">
                        <span>
                          <b>{qty(p.sellable_stock)}</b> {p.unit}
                        </span>
                        {p.next_expiry && (
                          <small
                            className={
                              p.next_expiry < day() ? "danger-text" : "muted"
                            }
                          >
                            Next expiry:{" "}
                            {displayDate(p.next_expiry, preferences)}
                          </small>
                        )}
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
                          : isMobileService(p)
                            ? "green"
                            : p.sellable_stock <= p.min_stock
                              ? "amber"
                              : "green"
                      }
                    >
                      {!p.active
                        ? "Inactive"
                        : isMobileService(p)
                          ? "Service"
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
                        title={`Edit ${p.name}`}
                        onClick={() => setEdit(p)}
                      >
                        <Pencil size={19} />
                      </button>
                      <button
                        className="icon-btn"
                        title="Print barcode labels"
                        disabled={isMobileService(p)}
                        onClick={() => setLabel(p)}
                      >
                        <Barcode size={20} />
                      </button>
                      <button
                        className="text-btn danger-text"
                        aria-label={`Delete ${p.name}`}
                        title="Delete permanently"
                        onClick={() => setRemove(p)}
                      >
                        <Trash2 size={17} /> Delete
                      </button>
                      {!isChickenCategory(p.category) &&
                        !isMobileService(p) && (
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
                                service_type: p.service_type,
                                mobile_wallet_id: p.mobile_wallet_id,
                                service_debit: p.service_debit,
                                service_variable_price:
                                  p.service_variable_price,
                                expiry_tracking: !!p.expiry_tracking,
                                adding_variant: true,
                                opening_request_id: crypto.randomUUID(),
                              })
                            }
                          >
                            <Plus size={17} />
                          </button>
                        )}
                    </div>
                  ),
                },
              ]}
            />
          </Section>
        </State>
      </div>
      {remove && (
        <DeleteRecordDialog
          entity="product"
          id={remove.id}
          onClose={() => setRemove(null)}
        />
      )}
      {edit && data && (
        <Modal
          title={
            edit.id
              ? "Edit product"
              : edit.adding_variant && !chickenProduct
                ? "Add subtype"
                : "Add product"
          }
          subtitle={
            mobileProduct
              ? "Choose Easy Load and enter the purchase and selling prices."
              : edit.id
                ? "Manage product details. Receive additional stock in Inventory & Expiry."
                : chickenProduct
                  ? "Choose a chicken product and enter its prices and stock in kilograms."
                  : "Choose a category, product and size. Then add its barcode, prices and opening stock."
          }
          onClose={() => {
            if (!addSupplier) setEdit(null);
          }}
          wide
        >
          <Form
            onCancel={() => setEdit(null)}
            submitDisabled={!!duplicateBarcode || legacyChickenUnit}
            submit={
              mobileProduct && !edit.id
                ? "Save purchase"
                : edit.id
                  ? "Save product"
                  : edit.adding_variant && !chickenProduct
                    ? "Add subtype"
                    : "Add product"
            }
            onSubmit={async (f) => {
              const quantity = edit.id ? 0 : scaled(f.get("quantity"));
              const expiryDate = String(f.get("expiry_date") || "");
              if (
                !edit.id &&
                f.has("opening_total_cost") &&
                paisa(f.get("opening_total_cost")) > 0 &&
                quantity <= 0
              )
                throw new Error(
                  "Enter a chicken weight greater than zero for the total purchase cost.",
                );
              if (!edit.id && expiryDate && quantity <= 0)
                throw new Error(
                  "Enter a quantity greater than zero to save an expiry date.",
                );
              const product = {
                ...(edit.id ? { id: edit.id } : {}),
                name: f.get("name"),
                ...(chickenProduct
                  ? edit.id
                    ? {}
                    : { variant: "" }
                  : { variant: String(f.get("variant") || "") }),
                ...(!chickenProduct ? { barcode: f.get("barcode") } : {}),
                category_id: Number(f.get("category_id")),
                brand: f.get("brand"),
                unit_id: Number(f.get("unit_id")),
                purchase_price: paisa(f.get("purchase_price")),
                selling_price: paisa(f.get("selling_price")),
                service_type: String(f.get("service_type") || ""),
                mobile_wallet_id: f.get("mobile_wallet_id")
                  ? Number(f.get("mobile_wallet_id"))
                  : null,
                service_debit: paisa(f.get("service_debit")),
                service_variable_price:
                  f.get("service_variable_price") === "true",
                ...(f.has("mobile_balance")
                  ? {
                      mobile_balance: paisa(f.get("mobile_balance")),
                      mobile_balance_expected: Number(
                        f.get("mobile_balance_expected") || 0,
                      ),
                      mobile_balance_request_id: String(
                        f.get("mobile_balance_request_id") || "",
                      ),
                      mobile_purchase: {
                        purchase_price: paisa(f.get("mobile_purchase_price")),
                        ...(f.has("mobile_purchase_selling_price")
                          ? {
                              selling_price: paisa(
                                f.get("mobile_purchase_selling_price"),
                              ),
                            }
                          : { bonus: 0 }),
                      },
                    }
                  : {}),
                packet_size: Number(f.get("packet_size") || 0),
                packet_price: paisa(f.get("packet_price")),
                min_stock: scaled(f.get("min_stock")),
                expiry_tracking: chickenProduct
                  ? !!edit.id && !!edit.expiry_tracking
                  : f.has("expiry_tracking"),
                description: f.get("description"),
                active: f.has("active"),
              };
              const stock =
                !edit.id && quantity > 0
                  ? {
                      quantity,
                      expiry_date: chickenProduct ? null : expiryDate || null,
                      request_id: edit.opening_request_id,
                      ...(f.has("opening_total_cost")
                        ? { total_cost: paisa(f.get("opening_total_cost")) }
                        : {}),
                    }
                  : undefined;
              const mobilePurchase = product.mobile_purchase;
              if (
                product.service_type === "easyload" &&
                mobilePurchase &&
                "selling_price" in mobilePurchase &&
                mobilePurchase.selling_price > 0
              ) {
                const {
                  id,
                  mobile_balance,
                  mobile_balance_expected,
                  mobile_balance_request_id,
                  mobile_purchase,
                  ...details
                } = { ...product, id: edit.id };
                const result = await perform(
                  "purchase.save",
                  {
                    supplier_id: Number(f.get("purchase_supplier_id")),
                    date: f.get("purchase_date"),
                    paid: paisa(f.get("purchase_paid")),
                    payment_method: f.get("purchase_method"),
                    reference: f.get("purchase_reference"),
                    request_id: String(f.get("mobile_balance_request_id")),
                    items: [
                      {
                        ...(id
                          ? { product_id: id }
                          : {
                              product: {
                                ...details,
                                purchase_price: mobilePurchase.purchase_price,
                                selling_price: mobilePurchase.selling_price,
                              },
                            }),
                        quantity: 1000,
                        unit_cost: mobilePurchase.purchase_price,
                        service_value: mobilePurchase.selling_price,
                        expiry_date: null,
                      },
                    ],
                  },
                  "Supplier purchase saved; awaiting inventory",
                );
                useApp
                  .getState()
                  .notify(
                    `${result.invoice} saved. Open Purchases and choose Add to inventory to make this load available in POS.`,
                  );
              } else if (
                stock &&
                (edit.stock_source || "purchase") === "purchase"
              ) {
                const result = await perform(
                  "product.purchase",
                  {
                    product,
                    purchase: {
                      supplier_id: Number(f.get("purchase_supplier_id")),
                      date: f.get("purchase_date"),
                      paid: paisa(f.get("purchase_paid")),
                      payment_method: f.get("purchase_method"),
                      reference: f.get("purchase_reference"),
                      quantity: stock.quantity,
                      expiry_date: stock.expiry_date,
                      request_id: stock.request_id,
                      ...(stock.total_cost !== undefined
                        ? { total_cost: stock.total_cost }
                        : {}),
                    },
                  },
                  "Product and supplier purchase saved",
                );
                useApp
                  .getState()
                  .notify(
                    result.unpaid > 0
                      ? `${result.invoice} saved. ${money(result.unpaid)} added to Supplier udhar.`
                      : `${result.invoice} saved and paid in full. Purchase payment recorded.`,
                  );
              } else
                await perform(
                  "product.save",
                  { ...product, opening_stock: stock },
                  quantity > 0
                    ? "Product and opening stock saved"
                    : "Product saved",
                );
              if (!edit.id) {
                setCategory(String(product.category_id));
                setFamily("");
                setSearch("");
                if (!product.active) setInactive(true);
              }
              setEdit(null);
            }}
          >
            <ProductFormFields
              data={{ ...data, suppliers: supplierState.data || [] }}
              edit={edit}
              onChange={setEdit}
              duplicateBarcode={duplicateBarcode}
              onAddSupplier={() => setAddSupplier(true)}
            />
          </Form>
        </Modal>
      )}
      {addSupplier && (
        <Modal title="Add supplier" onClose={() => setAddSupplier(false)}>
          <Form
            submit="Add supplier"
            onCancel={() => setAddSupplier(false)}
            onSubmit={async (f) => {
              const supplierId = await perform(
                "supplier.save",
                {
                  name: f.get("name"),
                  phone: f.get("phone"),
                  address: f.get("address"),
                  opening_balance: 0,
                },
                "Supplier added",
              );
              setEdit((current) =>
                current
                  ? { ...current, purchase_supplier_id: supplierId }
                  : current,
              );
              setAddSupplier(false);
            }}
          >
            <div className="modal-body">
              <Field label="Name" name="name" required />
              <Field label="Phone" name="phone" />
              <Field label="Address" name="address" type="textarea" />
            </div>
          </Form>
        </Modal>
      )}
      {mobileBalances && (
        <MobileWallets onClose={() => setMobileBalances(false)} />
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
function CategoryIcon({ name }: { name: string }) {
  const Icon = /bakery|bread/i.test(name)
    ? Croissant
    : /chicken|poultry/i.test(name)
      ? Drumstick
      : /cleaning/i.test(name)
        ? SprayCan
        : /dairy|milk/i.test(name)
          ? Milk
          : /drink|beverage/i.test(name)
            ? CupSoda
            : /snack|sweet/i.test(name)
              ? Cookie
              : /frozen/i.test(name)
                ? Snowflake
                : ShoppingBasket;
  return (
    <span className="category-icon">
      <Icon aria-hidden="true" />
    </span>
  );
}

export function Categories() {
  const { data, error, loading } = useData("catalog");
  const [edit, setEdit] = useState<Row | null>(null);
  const [search, setSearch] = useState("");
  const [remove, setRemove] = useState<Row | null>(null);
  return (
    <div className="categories-page">
      <div className="page-heading categories-heading">
        <div className="categories-heading-copy">
          <span className="categories-heading-icon">
            <Store aria-hidden="true" />
          </span>
          <div>
            <h1>Categories</h1>
            <p>Keep supermarket products easy to find and manage.</p>
          </div>
        </div>
        <div className="actions">
          <button className="btn primary" onClick={() => setEdit({})}>
            <Plus size={17} />
            Add category
          </button>
        </div>
      </div>
      <Section title="Product categories">
        <div className="toolbar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Search categories…"
          />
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
                render: (r) => (
                  <div className="category-name">
                    <CategoryIcon name={r.name} />
                    <b>{r.name}</b>
                  </div>
                ),
              },
              {
                key: "count",
                label: "Products",
                render: (r) =>
                  data.products.filter((p: Row) => p.category_id === r.id)
                    .length,
              },
              {
                key: "subtype_suggestions",
                label: "Suggested subtypes / sizes",
                render: (r) =>
                  r.subtype_suggestions.length
                    ? r.subtype_suggestions.join(" · ")
                    : "Custom sizes when adding products",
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
                      <Trash2 size={16} aria-hidden="true" />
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
                {
                  id: edit.id,
                  name: f.get("name"),
                  active: f.has("active"),
                  brand_suggestions:
                    edit.brand_suggestion_text !== undefined ||
                    edit.brand_suggestions != null ||
                    !edit.id
                      ? String(f.get("brand_suggestions") || "")
                          .split(/[\n,]/)
                          .map((value) => value.trim())
                          .filter(Boolean)
                      : undefined,
                  subtype_suggestions: String(
                    f.get("subtype_suggestions") || "",
                  )
                    .split(/[\n,]/)
                    .map((value) => value.trim())
                    .filter(Boolean),
                },
                "Category saved",
              );
              setEdit(null);
            }}
          >
            <div className="modal-body">
              <label className="field">
                <span>
                  Category name <b>*</b>
                </span>
                <input
                  aria-label="Category name"
                  name="name"
                  required
                  maxLength={200}
                  value={edit.name || ""}
                  onChange={(event) =>
                    setEdit({ ...edit, name: event.target.value })
                  }
                />
              </label>
              <label className="field">
                <span>Suggested companies / brands</span>
                <textarea
                  aria-label="Suggested companies / brands"
                  name="brand_suggestions"
                  rows={6}
                  placeholder="One per line, e.g. Pepsi, Coca-Cola, Fanta"
                  value={
                    edit.brand_suggestion_text ??
                    (
                      edit.brand_suggestions ??
                      categoryBrandDefaults(edit.name || "") ??
                      []
                    ).join("\n")
                  }
                  onChange={(event) =>
                    setEdit({
                      ...edit,
                      brand_suggestion_text: event.target.value,
                    })
                  }
                />
                <small>
                  Add, edit or remove names, one per line or separated by commas
                  (up to 40). These suggestions appear in the product's company
                  / brand field. Removing a suggestion keeps existing products
                  and stock unchanged.
                </small>
              </label>
              <button
                type="button"
                className="text-btn"
                onClick={() =>
                  setEdit({
                    ...edit,
                    brand_suggestion_text: (
                      categoryBrandDefaults(edit.name || "") ?? []
                    ).join("\n"),
                  })
                }
              >
                Use common companies / brands
              </button>
              <label className="field">
                <span>Suggested subtypes / sizes</span>
                <textarea
                  aria-label="Suggested subtypes / sizes"
                  name="subtype_suggestions"
                  rows={5}
                  placeholder="One per line, e.g. 500 mL, 1 L, 1.5 L, Can"
                  value={
                    edit.suggestion_text ??
                    (
                      edit.subtype_suggestions ??
                      categorySubtypeDefaults(edit.name || "")
                    ).join("\n")
                  }
                  onChange={(event) =>
                    setEdit({ ...edit, suggestion_text: event.target.value })
                  }
                />
                <small>
                  Enter up to 40 suggestions, one per line or separated by
                  commas. These appear when adding products in this category.
                  Custom product subtypes are still allowed.
                </small>
              </label>
              <button
                type="button"
                className="text-btn"
                onClick={() =>
                  setEdit({
                    ...edit,
                    suggestion_text: categorySubtypeDefaults(
                      edit.name || "",
                    ).join("\n"),
                  })
                }
              >
                Use common suggestions
              </button>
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
    </div>
  );
}
export function Parties({ kind }: { kind: "customer" | "supplier" }) {
  const plural = kind === "customer" ? "Customers" : "Suppliers";
  const { data: rows, error, loading } = useData<Row[]>(plural.toLowerCase());
  const { data: catalog } = useData("catalog");
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState<Row | null>(null);
  const [remove, setRemove] = useState<Row | null>(null);
  const [payment, setPayment] = useState<Row | null>(null);
  const [ledger, setLedger] = useState<Row | null>(null);
  const Icon = kind === "customer" ? Users : ContactRound;
  const content = (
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
          {kind === "supplier" ? (
            <Coins size={22} aria-hidden="true" />
          ) : (
            <Wallet size={22} aria-hidden="true" />
          )}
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
      <Section
        title={`${plural} directory`}
        icon={<Users aria-hidden="true" />}
      >
        <div className="toolbar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Search name or phone…"
          />
        </div>
        <State loading={loading} error={error}>
          {kind === "customer" && rows?.length === 0 ? (
            <div className="customers-empty">
              <span className="customers-empty-icon">
                <Users aria-hidden="true" />
              </span>
              <h3>Add your first customer</h3>
              <p>Your saved records will appear here.</p>
              <button
                className="btn primary"
                aria-label="Add your first customer"
                onClick={() => setEdit({})}
              >
                <Plus size={17} aria-hidden="true" />
                Add customer
              </button>
            </div>
          ) : (
            <Table
              rows={(rows || []).filter((r) =>
                `${r.name} ${r.phone}`
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              )}
              empty={
                kind === "customer" && rows?.length
                  ? "No customers match your search"
                  : `Add your first ${kind}`
              }
              columns={[
                { key: "name", label: "Name", render: (r) => <b>{r.name}</b> },
                { key: "phone", label: "Phone" },
                { key: "address", label: "Address" },
                {
                  key: "balance",
                  label: "Outstanding",
                  render: (r) => (
                    <b
                      className={`${r.balance ? "maroon-text" : ""} ${kind}-outstanding`}
                    >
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
                        className={
                          kind === "supplier"
                            ? "btn small-btn supplier-statement"
                            : "text-btn customer-statement"
                        }
                        onClick={async () => {
                          setLedger(
                            await api("party.ledger", { kind, id: r.id }),
                          );
                        }}
                      >
                        <FileText size={15} aria-hidden="true" />
                        Statement
                      </button>
                      {r.balance > 0 && (
                        <button
                          className={
                            kind === "supplier"
                              ? "btn small-btn supplier-payment"
                              : "btn small-btn customer-payment"
                          }
                          onClick={() =>
                            setPayment({
                              ...r,
                              request_id: crypto.randomUUID(),
                            })
                          }
                        >
                          <CreditCard size={16} aria-hidden="true" />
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
                      <button
                        className="text-btn danger-text"
                        aria-label={`Delete ${r.name}`}
                        title="Delete permanently"
                        onClick={() => setRemove(r)}
                      >
                        <Trash2 size={17} /> Delete
                      </button>
                    </div>
                  ),
                },
              ]}
            />
          )}
        </State>
      </Section>
      {remove && (
        <DeleteRecordDialog
          key={`${kind}:${remove.id}`}
          entity={kind}
          id={remove.id}
          onClose={() => setRemove(null)}
          onDeleted={() => {
            setLedger(null);
            setPayment(null);
          }}
        />
      )}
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
  return kind === "supplier" ? (
    <div className="suppliers-page">{content}</div>
  ) : (
    <div className="customers-page">{content}</div>
  );
}
