import { useEffect, useRef, useState } from "react";
import {
  Barcode,
  Search,
  Plus,
  Minus,
  Trash2,
  Pause,
  Play,
  ShoppingCart,
  Printer,
  CheckCircle2,
  X,
  CreditCard,
  Banknote,
  Package,
  RotateCcw,
} from "lucide-react";
import { create } from "zustand";
import type { Row } from "../../shared/types";
import {
  api,
  Badge,
  Confirm,
  Empty,
  Field,
  Form,
  Modal,
  money,
  PageHeading,
  perform,
  qty,
  State,
  useApp,
  useData,
} from "../lib";
type CartLine = {
  product_id: number;
  quantity: number;
  unit_price: number;
  discount: number;
};
type CartState = {
  owner_id: number | null;
  items: CartLine[];
  discount: number;
  customer_id: number | null;
  held_id?: number;
  request_id: string;
  set: (p: Partial<CartState>) => void;
  clear: () => void;
};
const useCart = create<CartState>((set) => ({
  owner_id: null,
  items: [],
  discount: 0,
  customer_id: null,
  request_id: crypto.randomUUID(),
  set: (p) => set(p),
  clear: () =>
    set({
      items: [],
      discount: 0,
      customer_id: null,
      held_id: undefined,
      request_id: crypto.randomUUID(),
    }),
}));
export default function POS() {
  const { data, error, loading } = useData("catalog");
  const cart = useCart();
  const user = useApp((s) => s.user);
  const notify = useApp((s) => s.notify);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [received, setReceived] = useState("");
  const [method, setMethod] = useState("Cash");
  const [busy, setBusy] = useState(false);
  const [held, setHeld] = useState<Row[] | null>(null);
  const [hold, setHold] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [completed, setCompleted] = useState<Row | null>(null);
  const scan = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (user && cart.owner_id !== user.id) {
      cart.clear();
      cart.set({ owner_id: user.id });
    }
  }, [user?.id]);
  useEffect(() => {
    if (data?.settings.scanner_auto_focus) scan.current?.focus();
    if (data?.settings.default_payment)
      setMethod(data.settings.default_payment);
  }, [!!data]);
  const products = (data?.products || []).filter((p: Row) => p.active);
  const canPrice = user?.role === "admin" || data?.settings.allow_cashier_price;
  const canDiscount =
    user?.role === "admin" || data?.settings.allow_cashier_discount;
  const subtotal = cart.items.reduce(
    (s, i) => s + Math.round((i.quantity * i.unit_price) / 1000) - i.discount,
    0,
  );
  const total = Math.max(0, subtotal - cart.discount);
  const paid = Math.round(Number(received || 0) * 100);
  function change(id: number, patch: Partial<CartLine>) {
    cart.set({
      items: cart.items.map((i) =>
        i.product_id === id ? { ...i, ...patch } : i,
      ),
    });
  }
  function add(p: Row) {
    if (p.sellable_stock <= 0) {
      notify("No eligible stock available for this product.", true);
      return;
    }
    const existing = cart.items.find((i) => i.product_id === p.id);
    if (existing) change(p.id, { quantity: existing.quantity + 1000 });
    else
      cart.set({
        items: [
          ...cart.items,
          {
            product_id: p.id,
            quantity: 1000,
            unit_price: p.selling_price,
            discount: 0,
          },
        ],
      });
    setQuery("");
    scan.current?.focus();
  }
  function scanCode() {
    const found = products.find((p: Row) => p.barcode === query.trim());
    if (found) add(found);
    else {
      notify(
        `Unknown barcode: ${query}. Search the product name or register this barcode in Products.`,
        true,
      );
      setQuery("");
      scan.current?.focus();
    }
  }
  async function checkout() {
    if (!cart.items.length) return;
    setBusy(true);
    try {
      const result = await perform(
        "sale.complete",
        {
          items: cart.items,
          discount: cart.discount,
          received: paid,
          payment_method: method,
          customer_id: cart.customer_id,
          request_id: cart.request_id,
          held_id: cart.held_id,
        },
        "Sale completed",
      );
      setCompleted({ ...result, change: Math.max(0, paid - total) });
      cart.clear();
      setReceived("");
    } catch {
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeading
        title="Point of sale"
        subtitle="Scan. Add. Checkout. A simple way to keep your counter moving."
        actions={
          <>
            <button
              className="btn"
              onClick={async () => setHeld(await api("held.list"))}
            >
              <Play size={16} />
              Held bills
            </button>
            <span className="date-chip">
              <span className="status-dot" />
              Cashier: {user?.name}
            </span>
          </>
        }
      />
      <State loading={loading} error={error}>
        {data && (
          <div className="pos-layout">
            <section className="card pos-catalog">
              <div className="pos-search">
                <Barcode size={23} />
                <input
                  ref={scan}
                  aria-label="Scan barcode or search products"
                  placeholder="Scan barcode or search products…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && query.trim()) {
                      e.preventDefault();
                      scanCode();
                    }
                  }}
                />
                <kbd>ENTER</kbd>
              </div>
              <div className="category-chips">
                <button
                  className={!category ? "selected" : ""}
                  onClick={() => setCategory("")}
                >
                  All products
                </button>
                {data.categories
                  .filter(
                    (c: Row) =>
                      c.active &&
                      products.some((p: Row) => p.category_id === c.id),
                  )
                  .map((c: Row) => (
                    <button
                      className={category === String(c.id) ? "selected" : ""}
                      key={c.id}
                      onClick={() => setCategory(String(c.id))}
                    >
                      {c.name}
                    </button>
                  ))}
              </div>
              <div className="pos-products">
                {products.length ? (
                  products
                    .filter(
                      (p: Row) =>
                        (!category || p.category_id === Number(category)) &&
                        `${p.name} ${p.barcode}`
                          .toLowerCase()
                          .includes(query.toLowerCase()),
                    )
                    .map((p: Row) => (
                      <button
                        className="pos-product"
                        key={p.id}
                        onClick={() => add(p)}
                        disabled={!p.sellable_stock}
                      >
                        <div className="pos-product-icon">
                          <Package size={27} />
                          <span className="product-plus">
                            <Plus size={15} />
                          </span>
                        </div>
                        <small>{p.category}</small>
                        <b>{p.name}</b>
                        <div>
                          <strong>{money(p.selling_price)}</strong>
                          <span>/ {p.unit}</span>
                        </div>
                        <span
                          className={
                            p.sellable_stock <= p.min_stock
                              ? "stock-warning"
                              : "stock-count"
                          }
                        >
                          {qty(p.sellable_stock)} available
                        </span>
                      </button>
                    ))
                ) : (
                  <Empty
                    title="Your catalog is empty"
                    detail="Add products and receive stock through Purchases to start billing."
                  />
                )}
              </div>
              <div className="pos-catalog-footer">
                <Barcode size={16} />
                USB scanner ready · Scan a barcode and press Enter
              </div>
            </section>
            <section className="card cart">
              <div className="card-heading">
                <div>
                  <h3>
                    Current bill{" "}
                    <Badge tone="maroon">{cart.items.length} items</Badge>
                  </h3>
                  <p>
                    {cart.held_id ? "Resumed bill" : "New sale"} ·{" "}
                    {new Date().toLocaleDateString("en-PK")}
                  </p>
                </div>
                {cart.items.length > 0 && (
                  <button
                    className="icon-btn"
                    title="Clear current bill"
                    onClick={() => setCancel(true)}
                  >
                    <RotateCcw size={18} />
                  </button>
                )}
              </div>
              <div className="customer-select">
                <UsersIcon />
                <select
                  aria-label="Select customer"
                  value={cart.customer_id || ""}
                  onChange={(e) =>
                    cart.set({
                      customer_id: e.target.value
                        ? Number(e.target.value)
                        : null,
                    })
                  }
                >
                  <option value="">Walk-in customer</option>
                  {data.customers.map((c: Row) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="cart-lines">
                {cart.items.length ? (
                  cart.items.map((line) => {
                    const product = products.find(
                      (p: Row) => p.id === line.product_id,
                    );
                    return (
                      <div className="cart-line" key={line.product_id}>
                        <div className="cart-line-name">
                          <div>
                            <b>
                              {product?.name ||
                                `Unavailable product #${line.product_id}`}
                            </b>
                            <small>
                              {money(line.unit_price)} / {product?.unit}
                            </small>
                          </div>
                          <strong>
                            {money(
                              Math.round(
                                (line.unit_price * line.quantity) / 1000,
                              ) - line.discount,
                            )}
                          </strong>
                          <button
                            className="icon-btn"
                            aria-label={`Remove ${product?.name}`}
                            onClick={() =>
                              cart.set({
                                items: cart.items.filter(
                                  (i) => i.product_id !== line.product_id,
                                ),
                              })
                            }
                          >
                            <X size={16} />
                          </button>
                        </div>
                        <div className="cart-line-controls">
                          <div className="quantity-stepper">
                            <button
                              aria-label={`Decrease ${product?.name}`}
                              onClick={() =>
                                change(line.product_id, {
                                  quantity: Math.max(1, line.quantity - 1000),
                                })
                              }
                            >
                              <Minus size={13} />
                            </button>
                            <input
                              aria-label={`Quantity for ${product?.name}`}
                              type="number"
                              min="0.001"
                              step="0.001"
                              value={line.quantity / 1000}
                              onChange={(e) =>
                                change(line.product_id, {
                                  quantity: Math.max(
                                    1,
                                    Math.round(Number(e.target.value) * 1000),
                                  ),
                                })
                              }
                            />
                            <button
                              aria-label={`Increase ${product?.name}`}
                              onClick={() =>
                                change(line.product_id, {
                                  quantity: line.quantity + 1000,
                                })
                              }
                            >
                              <Plus size={13} />
                            </button>
                          </div>
                          {canPrice && (
                            <label>
                              Price
                              <input
                                aria-label={`Price for ${product?.name}`}
                                type="number"
                                min="0"
                                step="0.01"
                                value={line.unit_price / 100}
                                onChange={(e) =>
                                  change(line.product_id, {
                                    unit_price: Math.round(
                                      Number(e.target.value) * 100,
                                    ),
                                  })
                                }
                              />
                            </label>
                          )}
                          {canDiscount && (
                            <label>
                              Discount
                              <input
                                aria-label={`Discount for ${product?.name}`}
                                type="number"
                                min="0"
                                step="0.01"
                                value={line.discount / 100}
                                onChange={(e) =>
                                  change(line.product_id, {
                                    discount: Math.round(
                                      Number(e.target.value) * 100,
                                    ),
                                  })
                                }
                              />
                            </label>
                          )}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <Empty
                    title="Ready for your next customer"
                    detail="Scan a barcode or choose a product to start a bill."
                  />
                )}
              </div>
              <div className="cart-totals">
                <div>
                  <span>Subtotal</span>
                  <b>{money(subtotal)}</b>
                </div>
                <div>
                  <span>Invoice discount</span>
                  {canDiscount ? (
                    <span className="inline-money">
                      PKR
                      <input
                        aria-label="Invoice discount"
                        type="number"
                        min="0"
                        step="0.01"
                        value={cart.discount / 100}
                        onChange={(e) =>
                          cart.set({
                            discount: Math.round(Number(e.target.value) * 100),
                          })
                        }
                      />
                    </span>
                  ) : (
                    <b>{money(cart.discount)}</b>
                  )}
                </div>
                <div className="grand-total">
                  <b>Total amount</b>
                  <strong>{money(total)}</strong>
                </div>
                <div className="payment-options">
                  {data.settings.payment_methods.map((m: string) => (
                    <button
                      key={m}
                      className={method === m ? "selected" : ""}
                      onClick={() => setMethod(m)}
                    >
                      {m === "Cash" ? (
                        <Banknote size={17} />
                      ) : (
                        <CreditCard size={17} />
                      )}{" "}
                      {m}
                    </button>
                  ))}
                </div>
                <label className="received-field">
                  <span>Amount received (PKR)</span>
                  <input
                    aria-label="Amount received"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder={(total / 100).toFixed(2)}
                    value={received}
                    onChange={(e) => setReceived(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void checkout();
                    }}
                  />
                </label>
                <div className={paid >= total ? "change-due" : "muted"}>
                  <span>
                    {paid >= total ? "Change to return" : "Balance / credit"}
                  </span>
                  <strong>{money(Math.abs(paid - total))}</strong>
                </div>
                <button
                  disabled={busy || !cart.items.length}
                  className="btn primary checkout"
                  onClick={checkout}
                >
                  <CheckCircle2 size={20} />
                  {busy ? "Processing sale…" : "Complete sale"}
                  <span>{money(total)}</span>
                </button>
                <div className="cart-bottom-actions">
                  <button
                    className="text-btn"
                    disabled={!cart.items.length}
                    onClick={() => setHold(true)}
                  >
                    <Pause size={15} />
                    Hold bill
                  </button>
                  <button
                    className="text-btn"
                    disabled={!cart.items.length}
                    onClick={() => setCancel(true)}
                  >
                    <Trash2 size={15} />
                    Cancel bill
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}
      </State>
      {cancel && (
        <Confirm
          title="Cancel current bill?"
          onClose={() => setCancel(false)}
          onConfirm={async () => {
            if (cart.held_id) await api("held.delete", cart.held_id);
            cart.clear();
            setReceived("");
          }}
        >
          <p>
            Items on this incomplete bill will be cleared. Completed sales are
            retained.
          </p>
        </Confirm>
      )}
      {hold && (
        <Modal title="Hold this bill" onClose={() => setHold(false)}>
          <Form
            submit="Hold bill"
            onCancel={() => setHold(false)}
            onSubmit={async (f) => {
              await perform(
                "held.save",
                {
                  id: cart.held_id,
                  label: f.get("label"),
                  items: cart.items,
                  discount: cart.discount,
                  customer_id: cart.customer_id,
                },
                "Bill held",
              );
              cart.clear();
              setReceived("");
              setHold(false);
            }}
          >
            <div className="modal-body">
              <Field
                label="Customer name or bill label"
                name="label"
                required
              />
            </div>
          </Form>
        </Modal>
      )}
      {held && (
        <Modal title="Held bills" onClose={() => setHeld(null)}>
          <div className="modal-body">
            {held.length ? (
              held.map((h) => (
                <div className="held-bill" key={h.id}>
                  <span>
                    <b>{h.label}</b>
                    <small>
                      {h.data.items.length} items · {h.created_at}
                    </small>
                  </span>
                  <button
                    className="btn"
                    disabled={cart.items.length > 0}
                    onClick={() => {
                      cart.set({
                        ...h.data,
                        held_id: h.id,
                        request_id: crypto.randomUUID(),
                      });
                      setHeld(null);
                    }}
                  >
                    Resume
                  </button>
                  <button
                    className="icon-btn"
                    title="Delete held bill"
                    onClick={async () => {
                      await api("held.delete", h.id);
                      setHeld(await api("held.list"));
                    }}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              ))
            ) : (
              <Empty title="No held bills" />
            )}
            {cart.items.length > 0 && (
              <p className="muted">
                Hold or cancel your current bill before resuming another.
              </p>
            )}
          </div>
        </Modal>
      )}
      {completed && (
        <Modal
          title="Sale completed"
          subtitle={completed.invoice}
          onClose={() => {
            setCompleted(null);
            scan.current?.focus();
          }}
        >
          <div className="modal-body sale-success">
            <span>
              <CheckCircle2 size={42} />
            </span>
            <h2>{money(completed.total)}</h2>
            <p>Payment saved and stock updated.</p>
            <div className="receipt-summary">
              <div>
                <span>Paid</span>
                <b>{money(completed.paid)}</b>
              </div>
              <div>
                <span>Change</span>
                <b>{money(completed.change)}</b>
              </div>
              <div>
                <span>Credit balance</span>
                <b>{money(completed.total - completed.paid)}</b>
              </div>
            </div>
            <button
              className="btn primary"
              onClick={() =>
                perform(
                  "receipt.print",
                  { id: completed.id, change: completed.change },
                  "Receipt sent to printer",
                ).catch(() => {})
              }
            >
              <Printer size={18} />
              Print receipt
            </button>
            <button
              className="btn"
              onClick={() =>
                perform(
                  "receipt.pdf",
                  completed.id,
                  "Receipt saved as PDF",
                ).catch(() => {})
              }
            >
              Save PDF
            </button>
            <button
              className="text-btn"
              onClick={() => {
                setCompleted(null);
                scan.current?.focus();
              }}
            >
              Start next sale
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
function UsersIcon() {
  return <ShoppingCart size={18} />;
}
