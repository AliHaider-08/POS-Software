import { useEffect, useRef, useState } from "react";
import {
  Barcode,
  Search,
  Plus,
  Minus,
  Trash2,
  Pause,
  Printer,
  CheckCircle2,
  X,
  CreditCard,
  Banknote,
  ShoppingCart,
  Tag,
  Calculator,
  Users,
  BookOpen,
  Keyboard,
  LayoutGrid,
  Drumstick,
  Milk,
  Apple,
  Carrot,
  ShoppingBasket,
  Smartphone,
} from "lucide-react";
import { create } from "zustand";
import type { Row } from "../../shared/types";
import { isScanTerminator } from "../../shared/devices";
import { isWeighedChicken } from "../../shared/chicken";
import {
  quantityStep,
  validSellingQuantity,
  sellingQuantityError,
} from "../../shared/selling";
import ChickenSaleDialog from "../components/ChickenSaleDialog";
import PacketSaleDialog from "../components/PacketSaleDialog";
import MobileServiceSaleDialog from "../components/MobileServiceSaleDialog";
import {
  isMobileService,
  isMobileServiceCategory,
  isVariableMobileService,
  mobileServiceAliases,
} from "../../shared/mobile-services";
import { packetEnabled, saleMultiplier } from "../../shared/diapers";
import {
  api,
  Badge,
  Confirm,
  Empty,
  Field,
  Form,
  Modal,
  money,
  paisa,
  perform,
  qty,
  State,
  useApp,
  useData,
} from "../lib";
type CartLine = {
  product_id: number;
  line_id?: string;
  service_type?: "easyload" | "package";
  service_wallet_id?: number;
  service_phone?: string;
  service_value?: number;
  service_reference?: string;
  sale_unit?: "base" | "packet";
  packet_size?: number;
  quantity: number;
  unit_price: number;
  discount: number;
};
type CartState = {
  owner_id: number | null;
  items: CartLine[];
  discount: number;
  customer_id: number | null;
  pay_later: boolean;
  held_id?: number;
  request_id: string;
  set: (p: Partial<CartState>) => void;
  clear: () => void;
};
const cartLineKey = (line: CartLine) =>
  line.line_id || `${line.product_id}:${line.sale_unit || "base"}`;
const useCart = create<CartState>((set) => ({
  owner_id: null,
  items: [],
  discount: 0,
  customer_id: null,
  pay_later: false,
  request_id: crypto.randomUUID(),
  set: (p) => set(p),
  clear: () =>
    set({
      items: [],
      discount: 0,
      customer_id: null,
      pay_later: false,
      held_id: undefined,
      request_id: crypto.randomUUID(),
    }),
}));
export function beginCustomerSale(customerId: number) {
  const user = useApp.getState().user;
  const cart = useCart.getState();
  if (
    cart.owner_id === user?.id &&
    cart.items.length &&
    cart.customer_id !== customerId
  ) {
    useApp
      .getState()
      .notify(
        "Finish or hold the current bill before starting a different customer's sale.",
        true,
      );
    return;
  }
  if (cart.owner_id !== user?.id) cart.clear();
  cart.set({
    owner_id: user?.id ?? null,
    customer_id: customerId,
    pay_later: true,
  });
  useApp.getState().navigate("POS / New Sale");
}
function categoryIcon(name: string) {
  if (isMobileServiceCategory(name)) return Smartphone;
  if (/chicken|meat/i.test(name)) return Drumstick;
  if (/dairy|milk/i.test(name)) return Milk;
  if (/fruit/i.test(name)) return Apple;
  if (/vegetable/i.test(name)) return Carrot;
  return ShoppingBasket;
}
export default function POS() {
  const { data, error, loading } = useData("catalog");
  const cart = useCart();
  const user = useApp((s) => s.user);
  const notify = useApp((s) => s.notify);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [family, setFamily] = useState("");
  const [received, setReceived] = useState("");
  const [method, setMethod] = useState("Cash");
  const [busy, setBusy] = useState(false);
  const [openRegister, setOpenRegister] = useState(false);
  const [held, setHeld] = useState<Row[] | null>(null);
  const [hold, setHold] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [completed, setCompleted] = useState<Row | null>(null);
  const [printing, setPrinting] = useState(false);
  const [scanFocused, setScanFocused] = useState(false);
  const [lastScan, setLastScan] = useState<{
    id: number;
    name: string;
    quantity: number;
  } | null>(null);
  const [editPrices, setEditPrices] = useState(false);
  const [chicken, setChicken] = useState<Row | null>(null);
  const [packet, setPacket] = useState<Row | null>(null);
  const [mobileService, setMobileService] = useState<{
    product: Row;
    line?: CartLine;
  } | null>(null);
  const scan = useRef<HTMLInputElement>(null);
  const billLines = useRef<HTMLDivElement>(null);
  const scannedLine = useRef<HTMLDivElement>(null);
  const paymentInput = useRef<HTMLInputElement>(null);
  const customerInput = useRef<HTMLSelectElement>(null);
  const checkoutLock = useRef(false);
  const printLock = useRef(false);
  const modalOpen = !!(
    held ||
    hold ||
    cancel ||
    completed ||
    openRegister ||
    chicken ||
    packet ||
    mobileService
  );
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
  const families: Row[] = Array.from(
    new Map<number, Row>(
      products
        .filter(
          (p: Row) =>
            p.family_id && (!category || p.category_id === Number(category)),
        )
        .map((p: Row) => [
          p.family_id,
          { id: p.family_id, name: p.family_name, category: p.category },
        ]),
    ).values(),
  ).sort((a, b) => a.name.localeCompare(b.name));
  const canPrice = user?.role === "admin" || data?.settings.allow_cashier_price;
  const canDiscount =
    user?.role === "admin" || data?.settings.allow_cashier_discount;
  const subtotal = cart.items.reduce(
    (s, i) => s + Math.round((i.quantity * i.unit_price) / 1000) - i.discount,
    0,
  );
  const total = Math.max(0, subtotal - cart.discount);
  const paid = cart.pay_later ? 0 : Math.round(Number(received || 0) * 100);
  const canCredit =
    user?.role === "admin" || data?.settings.allow_cashier_credit;
  const credit = Math.max(0, total - paid);
  const registerError =
    cart.items.length &&
    paid > 0 &&
    method === "Cash" &&
    data?.register_open === false
      ? "Open the cash register and enter the starting cash to take this payment. Your current bill will be kept."
      : "";
  const selectedCustomer = data?.customers.find(
    (c: Row) => c.id === cart.customer_id,
  );
  const paymentError =
    registerError ||
    (cart.items.length && (credit > 0 || cart.pay_later)
      ? !selectedCustomer
        ? "Select a registered customer for Pay later / Khata, or enter full payment."
        : !canCredit
          ? "Credit sales require administrator permission."
          : ""
      : method !== "Cash" && paid > total
        ? "Noncash payment cannot exceed the bill total."
        : "");
  const visibleProducts = products.filter(
    (p: Row) =>
      (!category || p.category_id === Number(category)) &&
      (!family || p.family_id === Number(family)) &&
      `${p.name} ${p.barcode} ${p.brand || ""} ${mobileServiceAliases(p)}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  useEffect(() => {
    const container = billLines.current;
    const line = scannedLine.current;
    if (!container || !line) return;
    const viewport = container.getBoundingClientRect();
    const item = line.getBoundingClientRect();
    if (item.bottom > viewport.bottom)
      container.scrollTop += item.bottom - viewport.bottom;
    else if (item.top < viewport.top)
      container.scrollTop += item.top - viewport.top;
  }, [lastScan]);
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (modalOpen || busy || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "F2") {
        e.preventDefault();
        scan.current?.focus();
        scan.current?.select();
      }
      if (e.key === "F4") {
        e.preventDefault();
        paymentInput.current?.focus();
        paymentInput.current?.select();
      }
      if (e.key === "F8") {
        e.preventDefault();
        void checkout();
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });
  useEffect(() => {
    if (!loading && !modalOpen && data?.settings.scanner_auto_focus)
      scan.current?.focus();
  }, [modalOpen, loading]);
  function change(
    id: number,
    patch: Partial<CartLine>,
    saleUnit?: "base" | "packet",
    lineId?: string,
  ) {
    const product = products.find((p: Row) => p.id === id);
    if (
      isMobileService(product) &&
      patch.quantity !== undefined &&
      patch.quantity !== 1000
    ) {
      notify("Record each mobile service as one transaction.", true);
      return;
    }
    const unit = saleUnit === "packet" ? "Packet" : product?.unit;
    const otherStock = cart.items
      .filter(
        (i) =>
          i.product_id === id &&
          (i.sale_unit || "base") !== (saleUnit || "base"),
      )
      .reduce(
        (sum, line) =>
          sum + line.quantity * saleMultiplier(product || {}, line.sale_unit),
        0,
      );
    if (
      patch.quantity !== undefined &&
      product &&
      !validSellingQuantity(patch.quantity, unit)
    ) {
      notify(sellingQuantityError(unit), true);
      return;
    }
    if (
      patch.quantity !== undefined &&
      (!Number.isSafeInteger(patch.quantity) ||
        patch.quantity <= 0 ||
        (product &&
          !isMobileService(product) &&
          patch.quantity * saleMultiplier(product, saleUnit) + otherStock >
            product.sellable_stock))
    ) {
      notify(
        `Only ${qty(product?.sellable_stock || 0)} ${product?.unit || ""} available for ${product?.name || "this product"}.`,
        true,
      );
      return;
    }
    cart.set({
      items: cart.items.map((i) =>
        i.product_id === id &&
        (i.sale_unit || "base") === (saleUnit || "base") &&
        (i.line_id || "") === (lineId || "")
          ? { ...i, ...patch }
          : i,
      ),
    });
  }
  function add(p: Row) {
    if (modalOpen || busy || checkoutLock.current) return;
    if (isMobileService(p)) {
      setMobileService({ product: p });
      setQuery("");
      return;
    }
    if (p.sellable_stock <= 0) {
      notify("No eligible stock available for this product.", true);
      setLastScan(null);
      setQuery("");
      scan.current?.focus();
      return;
    }
    // Read the current bill so consecutive scans cannot use an older render.
    if (packetEnabled(p)) {
      setPacket(p);
      setQuery("");
      return;
    }
    if (isWeighedChicken(p.category, p.unit)) {
      setChicken(p);
      setQuery("");
      return;
    }
    const current = useCart.getState();
    const existing = current.items.find((i) => i.product_id === p.id);
    const quantity = existing
      ? existing.quantity + 1000
      : Math.min(1000, p.sellable_stock);
    if (!validSellingQuantity(quantity, p.unit)) {
      notify(sellingQuantityError(p.unit), true);
      return;
    }
    if (quantity > p.sellable_stock) {
      notify(
        `Only ${qty(p.sellable_stock)} ${p.unit} available for ${p.name}.`,
        true,
      );
      setLastScan(null);
      setQuery("");
      scan.current?.focus();
      return;
    }
    current.set({
      items: existing
        ? current.items.map((line) =>
            line.product_id === p.id ? { ...line, quantity } : line,
          )
        : [
            ...current.items,
            {
              product_id: p.id,
              quantity,
              unit_price: p.selling_price,
              discount: 0,
            },
          ],
    });
    setQuery("");
    setLastScan({ id: p.id, name: p.name, quantity });
    scan.current?.focus();
  }
  function scanCode(value = scan.current?.value || "") {
    const code = value.trim();
    if (!code || modalOpen || busy || checkoutLock.current) return;
    const found = products.find((p: Row) => p.barcode === code);
    if (found) add(found);
    else {
      setLastScan(null);
      notify(
        `Unknown barcode: ${code}. Search the product name or register this barcode in Products.`,
        true,
      );
      setQuery("");
      scan.current?.focus();
    }
  }
  function receive(value: string) {
    cart.set({ pay_later: false });
    setReceived(value);
  }
  async function checkout() {
    if (!cart.items.length || checkoutLock.current || modalOpen) return;
    for (const line of cart.items) {
      const product = products.find((p: Row) => p.id === line.product_id);
      if (product && !validSellingQuantity(line.quantity, product.unit)) {
        notify(`${product.name}: ${sellingQuantityError(product.unit)}`, true);
        return;
      }
    }
    if (registerError) {
      setOpenRegister(true);
      return;
    }
    if (paymentError) {
      notify(paymentError, true);
      if (!selectedCustomer && (credit > 0 || cart.pay_later))
        customerInput.current?.focus();
      else paymentInput.current?.focus();
      return;
    }
    checkoutLock.current = true;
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
      setLastScan(null);
    } catch {
    } finally {
      setBusy(false);
      checkoutLock.current = false;
    }
  }
  return (
    <>
      <div className="pos-workspace">
        <State loading={loading} error={error}>
          {data && (
            <fieldset
              className="pos-layout"
              disabled={busy}
              aria-label="Checkout workspace"
            >
              <section
                className="card pos-catalog"
                aria-label="Barcode scanning and products"
              >
                <div
                  className="pos-category-rail"
                  aria-label="Quick category filters"
                >
                  <button
                    className={!category ? "selected" : ""}
                    aria-pressed={!category}
                    onClick={() => {
                      setCategory("");
                      setFamily("");
                      scan.current?.focus();
                    }}
                  >
                    <LayoutGrid size={22} /> All products
                  </button>
                  {data.categories
                    .filter(
                      (c: Row) =>
                        c.active &&
                        products.some((p: Row) => p.category_id === c.id),
                    )
                    .map((c: Row) => {
                      const Icon = categoryIcon(c.name);
                      return (
                        <button
                          key={c.id}
                          className={
                            category === String(c.id) ? "selected" : ""
                          }
                          aria-pressed={category === String(c.id)}
                          onClick={() => {
                            setCategory(String(c.id));
                            setFamily("");
                            scan.current?.focus();
                          }}
                        >
                          <Icon size={23} /> {c.name}
                        </button>
                      );
                    })}
                </div>
                <header className="pos-scan-heading">
                  <span className="pos-scan-icon">
                    <Barcode size={26} />
                  </span>
                  <div>
                    <h2>Scan or search products</h2>
                    <p>Use your barcode scanner, or search by name.</p>
                  </div>
                  <kbd>F2</kbd>
                </header>
                <div
                  className={`pos-search ${scanFocused ? "is-focused" : ""}`}
                >
                  <Search size={20} />
                  <input
                    ref={scan}
                    aria-label="Scan barcode or search products"
                    placeholder="Scan barcode or type product name"
                    value={query}
                    autoComplete="off"
                    maxLength={100}
                    spellCheck={false}
                    onFocus={() => setScanFocused(true)}
                    onBlur={() => setScanFocused(false)}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        !e.nativeEvent.isComposing &&
                        !e.repeat &&
                        !e.shiftKey &&
                        !e.ctrlKey &&
                        !e.altKey &&
                        !e.metaKey &&
                        isScanTerminator(e.key, data.settings.scanner_suffix) &&
                        e.currentTarget.value.trim()
                      ) {
                        e.preventDefault();
                        scanCode(e.currentTarget.value);
                      }
                    }}
                  />
                  {query && (
                    <button
                      className="icon-btn"
                      aria-label="Clear product search"
                      onClick={() => {
                        setQuery("");
                        scan.current?.focus();
                      }}
                    >
                      <X size={16} />
                    </button>
                  )}
                  <button
                    className="pos-scan-submit"
                    aria-label="Add scanned barcode"
                    disabled={!query.trim()}
                    onClick={() => scanCode()}
                  >
                    Add{" "}
                    <kbd>
                      {data.settings.scanner_suffix === "tab" ? "Tab" : "↵"}
                    </kbd>
                  </button>
                </div>
                <div className="pos-scan-feedback" aria-live="polite">
                  {lastScan &&
                  cart.items.some((line) => line.product_id === lastScan.id) ? (
                    <>
                      <CheckCircle2 size={16} />
                      <span>
                        <b>{lastScan.name}</b> added ·{" "}
                        {qty(
                          cart.items.find(
                            (line) => line.product_id === lastScan.id,
                          )?.quantity || 0,
                        )}{" "}
                        on bill
                      </span>
                    </>
                  ) : (
                    <>
                      <Barcode size={16} />
                      <span>
                        {scanFocused
                          ? "Ready to scan. Each scan adds to the current bill."
                          : "Press F2 or click the scan field to scan a product."}
                      </span>
                    </>
                  )}
                </div>
                {families.length > 0 && (
                  <label className="pos-family-filter">
                    <span>Product</span>
                    <select
                      aria-label="Filter product family"
                      value={family}
                      onChange={(event) => {
                        setFamily(event.target.value);
                        scan.current?.focus();
                      }}
                    >
                      <option value="">All products / subtypes</option>
                      {families.map((group) => (
                        <option key={group.id} value={group.id}>
                          {group.name}
                          {!category ? ` · ${group.category}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="pos-products">
                  {visibleProducts.length ? (
                    visibleProducts.map((p: Row) => {
                      const ProductIcon = categoryIcon(p.category || "");
                      return (
                        <button
                          className="pos-product"
                          key={p.id}
                          onClick={() => add(p)}
                          disabled={
                            !isMobileService(p) && p.sellable_stock <= 0
                          }
                        >
                          <span className="pos-product-icon">
                            <ProductIcon size={28} />
                          </span>
                          <span className="pos-product-copy">
                            <b>{p.name}</b>
                            <small>
                              {[p.brand, p.barcode || p.category]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                            <span
                              className={
                                p.sellable_stock <= p.min_stock
                                  ? "stock-warning"
                                  : "stock-count"
                              }
                            >
                              {isMobileService(p)
                                ? `Balance ${money(data?.mobile_wallets.find((w: Row) => w.id === p.mobile_wallet_id)?.balance || 0)}`
                                : p.sellable_stock > 0
                                  ? `${qty(p.sellable_stock)} ${p.unit} available`
                                  : "Out of stock"}
                            </span>
                          </span>
                          <span className="pos-product-price">
                            <strong>
                              {isVariableMobileService(p)
                                ? "Enter amount"
                                : money(p.selling_price)}
                            </strong>
                            {packetEnabled(p) && (
                              <small>
                                {money(p.packet_price)} / packet of{" "}
                                {p.packet_size}
                              </small>
                            )}
                            <Plus size={16} />
                          </span>
                        </button>
                      );
                    })
                  ) : (
                    <Empty
                      title={
                        products.length
                          ? "No matching products"
                          : "Your catalog is empty"
                      }
                      detail={
                        products.length
                          ? "Try another name or barcode, or choose All products."
                          : "Add products and receive stock in Inventory & Expiry to start billing."
                      }
                    />
                  )}
                </div>
                <div className="pos-catalog-footer">
                  <Keyboard size={16} />
                  <span>
                    Scanner setup: keyboard mode with{" "}
                    {data.settings.scanner_suffix === "tab" ? "Tab" : "Enter"}{" "}
                    ending.
                  </span>
                </div>
              </section>
              <section className="card cart" aria-label="Current bill">
                <header className="pos-bill-heading">
                  <span className="pos-receipt-icon">
                    <ShoppingCart size={28} />
                  </span>
                  <span className="pos-checkout-title">Checkout</span>
                  <div>
                    <h2>
                      Current bill{" "}
                      <Badge tone="maroon">
                        {cart.items.length}{" "}
                        {cart.items.length === 1 ? "product" : "products"}
                      </Badge>
                    </h2>
                    {cart.held_id && <p>Resumed bill</p>}
                  </div>
                  <button
                    className="pos-hold-bill"
                    disabled={!cart.items.length}
                    onClick={() => setHold(true)}
                  >
                    <Pause size={17} />
                    Hold bill
                  </button>
                </header>
                <div className="pos-bill-tools">
                  <label className="customer-select">
                    <Users size={17} />
                    <select
                      ref={customerInput}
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
                          {c.phone ? ` · ${c.phone}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  {(canPrice || canDiscount) && (
                    <button
                      className={`pos-price-toggle ${editPrices ? "selected" : ""}`}
                      aria-pressed={editPrices}
                      onClick={() => setEditPrices(!editPrices)}
                    >
                      {editPrices ? "Hide adjustments" : "Price / discount"}
                    </button>
                  )}
                </div>
                <div className="pos-bill-columns" aria-hidden="true">
                  <span>#</span>
                  <span>Product</span>
                  <span>Qty</span>
                  <span className="pos-price-column">Price</span>
                  <span className="pos-amount-column">Amount</span>
                  <span />
                </div>
                <div
                  className="cart-lines"
                  ref={billLines}
                  aria-label="Bill items"
                  aria-live="polite"
                >
                  {cart.items.length ? (
                    cart.items.map((line, index) => {
                      const product = products.find(
                        (p: Row) => p.id === line.product_id,
                      );
                      return (
                        <div
                          className={`cart-line ${lastScan?.id === line.product_id ? "last-scanned" : ""}`}
                          ref={
                            lastScan?.id === line.product_id
                              ? scannedLine
                              : null
                          }
                          key={cartLineKey(line)}
                        >
                          <div className="pos-bill-row">
                            <span className="pos-line-number">{index + 1}</span>
                            <div className="pos-line-product">
                              <b>
                                {product?.name ||
                                  `Unavailable product #${line.product_id}`}
                              </b>
                              <small>
                                <span className="pos-line-unit-rate">
                                  {money(line.unit_price)} /{" "}
                                </span>
                                {line.sale_unit === "packet"
                                  ? `Packet (${line.packet_size || product?.packet_size} pieces)`
                                  : product?.unit}
                                {product?.brand ? ` · ${product.brand}` : ""}
                                {line.discount > 0
                                  ? ` · Discount ${money(line.discount)}`
                                  : ""}
                              </small>
                              {line.service_phone && (
                                <small>
                                  Mobile: {line.service_phone}
                                  {line.service_reference
                                    ? ` · ${line.service_reference}`
                                    : ""}
                                </small>
                              )}
                              {product && isMobileService(product) && (
                                <button
                                  className="text-btn"
                                  type="button"
                                  onClick={() =>
                                    setMobileService({ product, line })
                                  }
                                >
                                  Edit service
                                </button>
                              )}
                              {product && packetEnabled(product) && (
                                <button
                                  type="button"
                                  className="text-btn"
                                  onClick={() => setPacket(product)}
                                >
                                  Piece / packet
                                </button>
                              )}
                              {product &&
                                isWeighedChicken(
                                  product.category,
                                  product.unit,
                                ) && (
                                  <button
                                    type="button"
                                    className="text-btn"
                                    aria-label={`Weight / amount for ${product.name}`}
                                    onClick={() => setChicken(product)}
                                  >
                                    Weight / amount
                                  </button>
                                )}
                            </div>
                            <div className="quantity-stepper">
                              <button
                                aria-label={`Decrease ${product?.name}`}
                                disabled={isMobileService(product)}
                                onClick={() =>
                                  change(
                                    line.product_id,
                                    {
                                      quantity: Math.max(
                                        Number(
                                          quantityStep(
                                            product?.unit || "Piece",
                                          ),
                                        ) * 1000,
                                        line.quantity - 1000,
                                      ),
                                    },
                                    line.sale_unit,
                                    line.line_id,
                                  )
                                }
                              >
                                <Minus size={14} />
                              </button>
                              <input
                                aria-label={`Quantity for ${product?.name}`}
                                type="number"
                                readOnly={isMobileService(product)}
                                min={quantityStep(product?.unit || "Piece")}
                                step={quantityStep(product?.unit || "Piece")}
                                value={line.quantity / 1000}
                                onChange={(e) =>
                                  change(
                                    line.product_id,
                                    {
                                      quantity: Math.max(
                                        Number(
                                          quantityStep(
                                            product?.unit || "Piece",
                                          ),
                                        ) * 1000,
                                        Math.round(
                                          Number(e.target.value) * 1000,
                                        ),
                                      ),
                                    },
                                    line.sale_unit,
                                    line.line_id,
                                  )
                                }
                              />
                              <button
                                aria-label={`Increase ${product?.name}`}
                                disabled={isMobileService(product)}
                                onClick={() =>
                                  change(
                                    line.product_id,
                                    {
                                      quantity: line.quantity + 1000,
                                    },
                                    line.sale_unit,
                                    line.line_id,
                                  )
                                }
                              >
                                <Plus size={14} />
                              </button>
                            </div>
                            <span className="pos-line-price pos-price-column">
                              {money(line.unit_price)}
                            </span>
                            <strong className="pos-line-amount">
                              {money(
                                Math.round(
                                  (line.unit_price * line.quantity) / 1000,
                                ) - line.discount,
                              )}
                            </strong>
                            <button
                              className="icon-btn pos-remove-line"
                              aria-label={`Remove ${product?.name}`}
                              onClick={() =>
                                cart.set({
                                  items: cart.items.filter(
                                    (i) => cartLineKey(i) !== cartLineKey(line),
                                  ),
                                })
                              }
                            >
                              <X size={16} />
                            </button>
                          </div>
                          {editPrices && (
                            <div className="cart-line-controls">
                              {canPrice && (
                                <label>
                                  Unit price (PKR)
                                  <input
                                    aria-label={`Price for ${product?.name}`}
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={line.unit_price / 100}
                                    onChange={(e) =>
                                      change(
                                        line.product_id,
                                        {
                                          unit_price: Math.round(
                                            Number(e.target.value) * 100,
                                          ),
                                        },
                                        line.sale_unit,
                                        line.line_id,
                                      )
                                    }
                                  />
                                </label>
                              )}
                              {canDiscount && (
                                <label>
                                  Line discount (PKR)
                                  <input
                                    aria-label={`Discount for ${product?.name}`}
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={line.discount / 100}
                                    onChange={(e) =>
                                      change(
                                        line.product_id,
                                        {
                                          discount: Math.round(
                                            Number(e.target.value) * 100,
                                          ),
                                        },
                                        line.sale_unit,
                                        line.line_id,
                                      )
                                    }
                                  />
                                </label>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <div className="empty pos-empty-bill">
                      <div className="empty-icon">
                        <ShoppingBasket size={40} />
                      </div>
                      <h3>Ready for your next customer</h3>
                      <p>Scan the first product to begin</p>
                    </div>
                  )}
                </div>
                <div className="cart-totals">
                  <div className="pos-summary-row">
                    <span>Subtotal</span>
                    <b>{money(subtotal)}</b>
                    <label>
                      <Tag size={16} />
                      Discount{" "}
                      <span className="pos-discount-currency">(PKR)</span>
                      {canDiscount ? (
                        <input
                          aria-label="Invoice discount"
                          type="number"
                          min="0"
                          step="0.01"
                          value={cart.discount / 100}
                          onChange={(e) =>
                            cart.set({
                              discount: Math.round(
                                Number(e.target.value) * 100,
                              ),
                            })
                          }
                        />
                      ) : (
                        <b>{money(cart.discount)}</b>
                      )}
                    </label>
                  </div>
                  <div className="grand-total">
                    <span>
                      <Calculator size={23} />
                      Total amount
                    </span>
                    <strong>{money(total)}</strong>
                  </div>
                  <div className="pos-payment-grid">
                    <div className="pos-payment-method">
                      <label>Payment method</label>
                      <div className="payment-options">
                        {data.settings.payment_methods.map((m: string) => (
                          <button
                            key={m}
                            aria-pressed={!cart.pay_later && method === m}
                            className={
                              !cart.pay_later && method === m ? "selected" : ""
                            }
                            onClick={() => {
                              if (cart.pay_later) receive("");
                              setMethod(m);
                            }}
                          >
                            {m === "Cash" ? (
                              <Banknote size={17} />
                            ) : (
                              <CreditCard size={17} />
                            )}
                            {m}
                          </button>
                        ))}
                        <button
                          className={`pos-pay-later ${cart.pay_later ? "selected" : ""}`}
                          aria-pressed={cart.pay_later}
                          disabled={!canCredit}
                          title={
                            !canCredit
                              ? "Credit sales require administrator permission."
                              : "Save the full bill to the customer's khata"
                          }
                          onClick={() => {
                            cart.set({ pay_later: true });
                            setReceived("");
                            if (!selectedCustomer)
                              customerInput.current?.focus();
                          }}
                        >
                          <BookOpen size={17} />
                          Pay later / Khata
                        </button>
                      </div>
                    </div>
                    <label className="received-field">
                      <span>Amount received (PKR)</span>
                      <input
                        ref={paymentInput}
                        aria-label="Amount received"
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0.00"
                        value={cart.pay_later ? "0" : received}
                        onChange={(e) => receive(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void checkout();
                          }
                        }}
                      />
                    </label>
                  </div>
                  <div className="pos-tender-row">
                    <div className="pos-quick-cash">
                      <button
                        disabled={!cart.items.length}
                        onClick={() => receive((total / 100).toFixed(2))}
                      >
                        Exact amount
                      </button>
                      {!cart.pay_later &&
                        method === "Cash" &&
                        [500, 1000, 5000]
                          .filter((amount) => amount * 100 > total)
                          .map((amount) => (
                            <button
                              key={amount}
                              disabled={!cart.items.length}
                              onClick={() => receive(String(amount))}
                            >
                              {amount.toLocaleString("en-PK")}
                            </button>
                          ))}
                    </div>
                    <div
                      className={`pos-payment-balance ${paid >= total ? "change-due" : "credit-due"}`}
                    >
                      <span>
                        {paid >= total ? "Change to return" : "Add to khata"}
                      </span>
                      <strong>{money(Math.abs(paid - total))}</strong>
                    </div>
                  </div>
                  {paymentError && (
                    <p className="pos-payment-hint">{paymentError}</p>
                  )}
                  {!paymentError && selectedCustomer && credit > 0 && (
                    <p className="pos-khata-hint" aria-live="polite">
                      {money(credit)} will be added to {selectedCustomer.name}'s
                      khata.
                      {cart.pay_later &&
                        " Enter any payment received now for a partial payment."}
                    </p>
                  )}
                  <div className="pos-checkout-actions">
                    <button
                      className="btn pos-clear-cart"
                      title="Clear current bill"
                      disabled={!cart.items.length}
                      onClick={() => setCancel(true)}
                    >
                      <Trash2 size={19} />
                      Cancel bill
                    </button>
                    <button
                      disabled={busy || !cart.items.length}
                      className="btn primary checkout"
                      onClick={checkout}
                    >
                      <CreditCard size={20} />
                      {busy
                        ? "Processing sale…"
                        : registerError
                          ? "Open register to continue"
                          : "Complete sale"}
                      <kbd>F8</kbd>
                    </button>
                  </div>
                  <div className="cart-bottom-actions">
                    {data.register_open === false && (
                      <button
                        className="text-btn"
                        disabled={busy}
                        onClick={() => setOpenRegister(true)}
                      >
                        <Banknote size={14} /> Open register
                      </button>
                    )}
                    <button
                      className="text-btn"
                      onClick={async () => {
                        try {
                          setHeld(await api("held.list"));
                        } catch (e) {
                          notify(
                            e instanceof Error
                              ? e.message
                              : "Unable to load held bills.",
                            true,
                          );
                        }
                      }}
                    >
                      <Pause size={14} /> Held bills
                    </button>
                    <span>
                      Scan <kbd>F2</kbd> · Payment <kbd>F4</kbd>
                    </span>
                  </div>
                </div>
              </section>
            </fieldset>
          )}
        </State>
      </div>

      {openRegister && (
        <Modal
          title="Open cash register"
          subtitle="Start taking cash payments without leaving your current bill."
          onClose={() => setOpenRegister(false)}
        >
          <Form
            submit="Open register"
            onCancel={() => setOpenRegister(false)}
            onSubmit={async (f) => {
              await perform(
                "cash.open",
                { opening: paisa(f.get("opening")) },
                "Cash register opened. You can now complete the sale.",
              );
              setOpenRegister(false);
            }}
          >
            <div className="modal-body">
              <p>
                Count the cash already in the drawer before this sale. Enter
                zero if the drawer is empty. This opens the shared register for
                all cashiers.
              </p>
              <Field
                label="Opening float (PKR)"
                name="opening"
                type="number"
                step="0.01"
                min="0"
                required
              />
            </div>
          </Form>
        </Modal>
      )}
      {mobileService && (
        <MobileServiceSaleDialog
          product={mobileService.product}
          line={mobileService.line}
          canPrice={!!canPrice}
          balance={Math.max(
            0,
            (data?.mobile_wallets.find(
              (w: Row) => w.id === mobileService.product.mobile_wallet_id,
            )?.balance || 0) -
              cart.items
                .filter(
                  (line) =>
                    line.service_wallet_id ===
                      mobileService.product.mobile_wallet_id &&
                    (!mobileService.line ||
                      line.line_id !== mobileService.line.line_id),
                )
                .reduce((sum, line) => sum + (line.service_value || 0), 0),
          )}
          onClose={() => setMobileService(null)}
          onApply={(value) => {
            const current = useCart.getState();
            const line: CartLine = {
              ...value,
              product_id: mobileService.product.id,
              line_id: mobileService.line?.line_id || crypto.randomUUID(),
              service_type: mobileService.product.service_type,
              service_wallet_id: mobileService.product.mobile_wallet_id,
              quantity: 1000,
              discount: mobileService.line?.discount || 0,
            };
            current.set({
              items: mobileService.line
                ? current.items.map((item) =>
                    item.line_id === line.line_id ? line : item,
                  )
                : [...current.items, line],
            });
            setLastScan({
              id: line.product_id,
              name: mobileService.product.name,
              quantity: 1000,
            });
            setMobileService(null);
          }}
        />
      )}
      {packet && (
        <PacketSaleDialog
          product={packet}
          lines={cart.items.filter((line) => line.product_id === packet.id)}
          onClose={() => setPacket(null)}
          onApply={(pieces, packets) => {
            const current = useCart.getState();
            const existing = current.items.filter(
              (line) => line.product_id === packet.id,
            );
            const next: CartLine[] = [];
            for (const saleUnit of ["base", "packet"] as const) {
              const quantity = saleUnit === "packet" ? packets : pieces;
              if (!quantity) continue;
              const old = existing.find(
                (line) => (line.sale_unit || "base") === saleUnit,
              );
              next.push({
                product_id: packet.id,
                sale_unit: saleUnit,
                ...(saleUnit === "packet"
                  ? { packet_size: packet.packet_size }
                  : {}),
                quantity,
                unit_price:
                  old?.unit_price ??
                  (saleUnit === "packet"
                    ? packet.packet_price
                    : packet.selling_price),
                discount: old?.discount || 0,
              });
            }
            current.set({
              items: [
                ...current.items.filter(
                  (line) => line.product_id !== packet.id,
                ),
                ...next,
              ],
            });
            setLastScan({
              id: packet.id,
              name: packet.name,
              quantity: pieces + packets * packet.packet_size,
            });
            setPacket(null);
          }}
        />
      )}
      {chicken && (
        <ChickenSaleDialog
          product={chicken}
          line={cart.items.find((line) => line.product_id === chicken.id)}
          canPrice={!!canPrice}
          onClose={() => setChicken(null)}
          onApply={(quantity, rate) => {
            const current = useCart.getState();
            const existing = current.items.find(
              (line) => line.product_id === chicken.id,
            );
            current.set({
              items: existing
                ? current.items.map((line) =>
                    line.product_id === chicken.id
                      ? { ...line, quantity, unit_price: rate }
                      : line,
                  )
                : [
                    ...current.items,
                    {
                      product_id: chicken.id,
                      quantity,
                      unit_price: rate,
                      discount: 0,
                    },
                  ],
            });
            setLastScan({ id: chicken.id, name: chicken.name, quantity });
            setChicken(null);
          }}
        />
      )}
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
                  pay_later: cart.pay_later,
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
                        pay_later: h.data.pay_later ?? false,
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
            <p>
              {completed.total > completed.paid
                ? `${money(completed.total - completed.paid)} added to ${completed.customer}'s khata. Stock updated.`
                : "Payment saved and stock updated."}
            </p>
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
                <span>Added to khata</span>
                <b>{money(completed.total - completed.paid)}</b>
              </div>
            </div>
            <div className="sale-receipt-actions">
              <button
                className="btn primary"
                disabled={printing}
                onClick={async () => {
                  if (printLock.current) return;
                  printLock.current = true;
                  setPrinting(true);
                  try {
                    await perform(
                      "receipt.print",
                      { id: completed.id, change: completed.change },
                      "Receipt sent to printer",
                    );
                  } catch {
                    // Keep the saved bill open so printing can be retried.
                  } finally {
                    printLock.current = false;
                    setPrinting(false);
                  }
                }}
              >
                <Printer size={18} />
                {printing ? "Printing…" : "Print receipt"}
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
                className="btn"
                onClick={() => {
                  setCompleted(null);
                  scan.current?.focus();
                }}
              >
                Done
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
