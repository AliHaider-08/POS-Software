import type { Row } from "../../shared/types";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  Circle,
  Package,
  Barcode,
  Layers,
  Wallet,
} from "lucide-react";
import { isScanTerminator } from "../../shared/devices";
import {
  getCategoryProductSuggestions,
  getProductSizeSuggestions,
  getProductLooseUnit,
} from "../../shared/subtypes";
import { day, Field, money, qty } from "../lib";

const measuredUnits = ["Kilogram", "Gram", "Litre", "Millilitre"];
const unique = (values: string[]) =>
  Array.from(
    new Map(
      values.filter(Boolean).map((value) => [value.toLowerCase(), value]),
    ).values(),
  );

export default function ProductFormFields({
  data,
  edit,
  onChange,
  duplicateBarcode,
}: {
  data: Row;
  edit: Row;
  onChange: (value: Row) => void;
  duplicateBarcode?: Row;
}) {
  const sections = useRef<Record<string, HTMLElement | null>>({});
  const root = useRef<HTMLDivElement>(null);
  const [activeSection, setActiveSection] = useState("product");
  const [showAllNames, setShowAllNames] = useState(false);
  const [moreOptions, setMoreOptions] = useState(
    !!edit.id || !!edit.brand || !!edit.description,
  );
  const [sellingPrice, setSellingPrice] = useState(
    String((edit.selling_price || 0) / 100),
  );
  const [purchasePrice, setPurchasePrice] = useState(
    String((edit.purchase_price || 0) / 100),
  );
  const navigation = [
    { id: "product", label: "Product", icon: Package },
    { id: "size", label: "Size & unit", icon: Layers },
    { id: "barcode", label: "Barcode", icon: Barcode },
    { id: "stock", label: "Prices & stock", icon: Wallet },
  ];
  function goToSection(id: string) {
    const section = sections.current[id];
    if (!section) return;
    setActiveSection(id);
    section.scrollIntoView({
      block: "start",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
    section
      .querySelector<HTMLElement>(
        "input:not([disabled]), select:not([disabled])",
      )
      ?.focus({ preventScroll: true });
  }
  useEffect(() => {
    const modal = root.current?.closest<HTMLElement>(".modal");
    if (!modal) return;
    const header = modal.querySelector("header");
    const syncHeader = () =>
      modal.style.setProperty(
        "--product-entry-header-height",
        `${header?.getBoundingClientRect().height || 103}px`,
      );
    const observer = new ResizeObserver(syncHeader);
    if (header) observer.observe(header);
    syncHeader();
    const first = root.current?.querySelector<HTMLElement>(
      edit.category_id ? 'input[name="name"]' : 'select[name="category_id"]',
    );
    first?.focus({ preventScroll: true });
    const update = () => {
      const boundary =
        modal.getBoundingClientRect().top +
        (modal.querySelector("header")?.getBoundingClientRect().height || 100) +
        90;
      let current = "product";
      for (const item of navigation) {
        if (
          (sections.current[item.id]?.getBoundingClientRect().top ??
            Infinity) <= boundary
        )
          current = item.id;
      }
      setActiveSection(current);
    };
    modal.addEventListener("scroll", update, { passive: true });
    return () => {
      modal.removeEventListener("scroll", update);
      observer.disconnect();
      modal.style.removeProperty("--product-entry-header-height");
    };
  }, []);
  function updatePricePreview(event: FormEvent<HTMLDivElement>) {
    const input = event.target as HTMLInputElement;
    if (input.name === "selling_price") setSellingPrice(input.value);
    if (input.name === "purchase_price") setPurchasePrice(input.value);
  }
  const category = data.categories.find(
    (c: Row) => c.id === Number(edit.category_id),
  );
  const productName = edit.family_name || edit.name || "";
  const selectedUnit = data.units.find(
    (u: Row) => u.id === Number(edit.unit_id),
  )?.name;
  const looseUnit = getProductLooseUnit(category?.name || "", productName);
  const quantityExample =
    selectedUnit === "Millilitre"
      ? "Quantity 500 means 500 mL."
      : selectedUnit === "Gram"
        ? "Quantity 500 means 500 grams."
        : selectedUnit === "Litre"
          ? "Quantity 0.5 means half a litre."
          : "Quantity 0.5 means half a kilogram.";
  const saleMode =
    edit.selling_mode ??
    (measuredUnits.includes(selectedUnit) ? "loose" : "packaged");
  const names = category
    ? unique([
        ...data.products
          .filter((p: Row) => p.active && p.category_id === category.id)
          .map((p: Row) => p.family_name || p.name),
        ...getCategoryProductSuggestions(category.name),
      ])
    : [];
  const categorySizes = (category?.subtype_suggestions || []).filter(
    (size: string) => {
      if (!productName.trim()) return true;
      if (looseUnit === "Kilogram")
        return /\b(?:kg|g|gram|kilogram)s?\b/i.test(size);
      if (looseUnit === "Litre")
        return /\b(?:ml|l|litre|liter)s?\b/i.test(size);
      return true;
    },
  );
  const variants = category
    ? unique([
        ...data.products
          .filter(
            (p: Row) =>
              p.category_id === category.id &&
              (p.family_name || p.name).toLowerCase() ===
                productName.trim().toLowerCase(),
          )
          .map((p: Row) => p.variant),
        ...getProductSizeSuggestions(category.name, productName),
        ...categorySizes,
      ])
    : [];
  const patch = (value: Row) => onChange({ ...edit, ...value });
  const unitId = (name: string) =>
    data.units.find((u: Row) => u.name === name)?.id;
  function chooseName(name: string, resetVariant = true) {
    const recommendedUnit = getProductLooseUnit(category?.name || "", name);
    const automaticUnit =
      !edit.id && edit.unit_automatic && saleMode === "loose"
        ? unitId(
            recommendedUnit && recommendedUnit !== "Piece"
              ? recommendedUnit
              : selectedUnit || "Kilogram",
          )
        : undefined;
    patch({
      name,
      family_name: name,
      ...(!edit.id &&
      (resetVariant ||
        (edit.suggested_variant === edit.variant &&
          !!edit.variant &&
          productName !== name))
        ? { variant: "", suggested_variant: undefined }
        : {}),
      ...(automaticUnit ? { unit_id: automaticUnit } : {}),
    });
  }
  function chooseMode(mode: string) {
    if (edit.id) return;
    const nextUnit =
      mode === "loose"
        ? looseUnit && looseUnit !== "Piece"
          ? looseUnit
          : "Kilogram"
        : "Piece";
    patch({
      selling_mode: mode,
      unit_id: unitId(nextUnit),
      unit_automatic: true,
    });
  }
  const openingQuantity = edit.id
    ? (edit.stock || 0) / 1000
    : Number(edit.opening_quantity || 0);
  const checks = [
    {
      label: "Product and category",
      complete: !!category && !!productName.trim(),
    },
    {
      label: "Size and selling unit",
      complete:
        !!selectedUnit && (!edit.adding_variant || !!edit.variant?.trim()),
    },
    {
      label: "Selling price",
      complete:
        sellingPrice !== "" &&
        Number.isFinite(Number(sellingPrice)) &&
        Number(sellingPrice) >= 0,
    },
  ];
  return (
    <div
      ref={root}
      className="modal-body product-entry"
      onInput={updatePricePreview}
      onInvalidCapture={(event) => {
        const input = event.target as HTMLInputElement;
        const firstInvalid = input.form?.querySelector(
          "input:invalid, select:invalid, textarea:invalid",
        );
        if (input !== firstInvalid) return;
        if (input.closest("details")) setMoreOptions(true);
        requestAnimationFrame(() => {
          input.focus({ preventScroll: true });
          input.scrollIntoView({ block: "center", behavior: "auto" });
        });
      }}
    >
      <nav className="product-entry-nav" aria-label="Product form sections">
        {navigation.map(({ id, label, icon: Icon }, index) => (
          <button
            key={id}
            type="button"
            className={activeSection === id ? "is-active" : ""}
            aria-current={activeSection === id ? "step" : undefined}
            onClick={() => goToSection(id)}
          >
            <Icon size={16} />
            <span>
              {index + 1}. {label}
            </span>
          </button>
        ))}
      </nav>
      <div className="product-entry-layout">
        <div className="product-entry-main">
          <section
            ref={(element) => {
              sections.current.product = element;
            }}
            className="product-entry-section"
            aria-label="Category and product"
          >
            <div className="product-entry-heading">
              <span>1</span>
              <div>
                <h3>Category &amp; product</h3>
                <p>Start with a category and product name.</p>
              </div>
            </div>
            <div className="form-grid">
              <label className="field">
                <span>
                  Category <b>*</b>
                </span>
                <select
                  name="category_id"
                  aria-label="Category"
                  required
                  value={edit.category_id || ""}
                  onChange={(event) => {
                    const changed =
                      !!edit.category_id &&
                      Number(event.target.value) !== Number(edit.category_id);
                    patch({
                      category_id: Number(event.target.value),
                      ...(!edit.id && changed
                        ? {
                            variant: "",
                            suggested_variant: undefined,
                            selling_mode: "packaged",
                            unit_id: unitId("Piece"),
                            unit_automatic: true,
                          }
                        : {}),
                    });
                    setShowAllNames(false);
                  }}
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
                  placeholder={
                    category
                      ? `Enter a product in ${category.name}`
                      : "Choose a category to see examples"
                  }
                  value={productName}
                  onChange={(event) => chooseName(event.target.value, false)}
                />
                <datalist id="product-family-names">
                  {names.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </label>
            </div>
            {names.length > 0 && (
              <div
                className="product-entry-suggestions"
                role="group"
                aria-label="Suggested products"
              >
                <small>Products in {category.name}</small>
                <div className="category-chips product-subtype-suggestions">
                  {(showAllNames ? names : names.slice(0, 6)).map((name) => (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={productName === name}
                      className={productName === name ? "selected" : ""}
                      onClick={() => chooseName(name)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                {names.length > 6 && (
                  <div className="product-entry-tools">
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => setShowAllNames(!showAllNames)}
                    >
                      {showAllNames
                        ? "Show fewer products"
                        : `Show all ${names.length} products`}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          <section
            ref={(element) => {
              sections.current.size = element;
            }}
            className="product-entry-section"
            aria-label="Size and selling unit"
          >
            <div className="product-entry-heading">
              <span>2</span>
              <div>
                <h3>Size &amp; how you sell it</h3>
                <p>Choose a pack size or sell loose by weight or volume.</p>
              </div>
            </div>
            <div
              className="product-sale-modes"
              role="radiogroup"
              aria-label="How this product is sold"
            >
              <button
                type="button"
                role="radio"
                aria-checked={saleMode === "packaged"}
                disabled={!!edit.id}
                onClick={() => chooseMode("packaged")}
              >
                <b>Pack / bottle / piece</b>
                <small>Count whole packs, bottles, cans or items</small>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={saleMode === "loose"}
                disabled={!!edit.id}
                onClick={() => chooseMode("loose")}
              >
                <b>Loose / by weight or volume</b>
                <small>Measure stock in kilograms, grams or litres</small>
              </button>
            </div>
            <div className="form-grid">
              <div>
                <label className="field">
                  <span>Subtype / size{edit.adding_variant && <b> *</b>}</span>
                  <input
                    name="variant"
                    aria-label="Subtype / size"
                    list="product-variant-sizes"
                    maxLength={80}
                    required={!!edit.adding_variant}
                    placeholder={
                      saleMode === "loose"
                        ? "Optional type, e.g. Basmati or Boneless"
                        : "Choose a size below or type your own"
                    }
                    value={edit.variant || ""}
                    onChange={(event) =>
                      patch({
                        variant: event.target.value,
                        suggested_variant: undefined,
                      })
                    }
                  />
                  <datalist id="product-variant-sizes">
                    {variants.map((variant) => (
                      <option key={variant} value={variant} />
                    ))}
                  </datalist>
                  <small>
                    Each saved subtype has its own barcode, price and stock.
                  </small>
                </label>
                {variants.length > 0 && (
                  <div
                    className="category-chips product-subtype-suggestions"
                    role="group"
                    aria-label="Suggested subtypes"
                  >
                    {variants.map((variant) => (
                      <button
                        key={variant}
                        type="button"
                        aria-pressed={edit.variant === variant}
                        className={edit.variant === variant ? "selected" : ""}
                        onClick={() =>
                          patch({
                            variant,
                            suggested_variant: variant,
                            ...(!edit.id &&
                            !edit.unit_id &&
                            saleMode === "packaged"
                              ? {
                                  unit_id: unitId("Piece"),
                                  unit_automatic: true,
                                }
                              : {}),
                          })
                        }
                      >
                        {variant}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <label className="field">
                <span>
                  Selling unit <b>*</b>
                </span>
                <select
                  name="unit_id"
                  aria-label="Selling unit"
                  required
                  value={edit.unit_id || ""}
                  onChange={(event) => {
                    const id = Number(event.target.value);
                    const name = data.units.find((u: Row) => u.id === id)?.name;
                    patch({
                      unit_id: id,
                      unit_automatic: false,
                      selling_mode: measuredUnits.includes(name)
                        ? "loose"
                        : "packaged",
                    });
                  }}
                >
                  <option value="">Select selling unit</option>
                  {data.units.map((u: Row) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
                <small>
                  {saleMode === "loose"
                    ? `Enter quantity and prices per ${selectedUnit || "selected unit"}. ${quantityExample}`
                    : "Choose Piece or Packet to count whole packs or bottles. One sealed pack or bottle is quantity 1, whatever its labelled size."}{" "}
                  Check prices and quantity if you change the selling unit.
                </small>
              </label>
            </div>
          </section>

          <section
            ref={(element) => {
              sections.current.barcode = element;
            }}
            className="product-entry-section"
            aria-label="Product barcode"
          >
            <div className="product-entry-heading">
              <span>3</span>
              <div>
                <h3>Barcode</h3>
                <p>Scan the code on this product, or generate one.</p>
              </div>
            </div>
            <div className="product-barcode-row">
              <label className="field">
                <span>Barcode / internal code</span>
                <input
                  name="barcode"
                  aria-label="Barcode / internal code"
                  aria-describedby="product-barcode-help"
                  aria-invalid={!!duplicateBarcode}
                  value={edit.barcode || ""}
                  placeholder="Click here and scan the product barcode"
                  maxLength={100}
                  autoComplete="off"
                  spellCheck={false}
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) => patch({ barcode: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return;
                    if (
                      event.key === "Enter" ||
                      (!event.shiftKey &&
                        !!event.currentTarget.value.trim() &&
                        isScanTerminator(
                          event.key,
                          data.settings.scanner_suffix,
                        ))
                    ) {
                      event.preventDefault();
                      patch({ barcode: event.currentTarget.value.trim() });
                      event.currentTarget.select();
                    }
                  }}
                />
                <small
                  id="product-barcode-help"
                  role={duplicateBarcode ? "alert" : undefined}
                >
                  {duplicateBarcode
                    ? `This barcode is already assigned to ${duplicateBarcode.name}. Use a different barcode.`
                    : "Scan or type the printed code. If there is no barcode, generate an internal code and print its label."}
                </small>
              </label>
              <button
                type="button"
                className="text-btn"
                onClick={() =>
                  patch({
                    barcode:
                      "SSS-" +
                      crypto
                        .randomUUID()
                        .slice(0, 12)
                        .replaceAll("-", "")
                        .toUpperCase(),
                  })
                }
              >
                Generate internal barcode
              </button>
            </div>
          </section>

          <section
            ref={(element) => {
              sections.current.stock = element;
            }}
            className="product-entry-section"
            aria-label="Prices and stock"
          >
            <div className="product-entry-heading">
              <span>4</span>
              <div>
                <h3>Prices &amp; stock</h3>
                <p>
                  {selectedUnit
                    ? `All amounts below use ${selectedUnit} as the selling unit.`
                    : "Choose the selling unit before entering prices and quantity."}
                </p>
              </div>
            </div>
            <div className="form-grid">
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
                      patch({ opening_quantity: event.target.value })
                    }
                  />
                  <small>
                    {selectedUnit
                      ? `Opening quantity in ${selectedUnit}.`
                      : "Select a selling unit for this quantity."}{" "}
                    {saleMode === "loose"
                      ? "Decimals are allowed for weighed or liquid stock."
                      : "Enter the number of whole packs or items."}{" "}
                    Enter 0 to add stock later.
                  </small>
                </label>
              )}
              <label className="field checkbox">
                <span>Track expiry dates</span>
                <input
                  type="checkbox"
                  name="expiry_tracking"
                  aria-label="Track expiry dates"
                  checked={!!edit.expiry_tracking}
                  onChange={(event) =>
                    patch({
                      expiry_tracking: event.target.checked,
                      ...(!event.target.checked ? { opening_expiry: "" } : {}),
                    })
                  }
                />
              </label>
              {!edit.id && (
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
                      patch({
                        opening_expiry: event.target.value,
                        expiry_tracking:
                          !!event.target.value || edit.expiry_tracking,
                      })
                    }
                  />
                  <small>
                    Applies to the opening stock. Required when expiry tracking
                    is enabled.
                  </small>
                </label>
              )}
            </div>
            {!edit.id && (
              <p className="product-entry-note">
                Opening quantity records stock already on hand. For a new
                supplier purchase and payment, use Receive stock.
              </p>
            )}
          </section>
          <details
            className="product-entry-optional"
            open={moreOptions}
            onToggle={(event) => setMoreOptions(event.currentTarget.open)}
          >
            <summary>
              More options <span>Brand, low-stock alert and notes</span>
            </summary>
            <div className="product-entry-optional-body form-grid">
              <Field
                name="brand"
                label="Brand"
                value={edit.brand}
                help="Optional company or brand."
              />
              <Field
                name="min_stock"
                label="Minimum stock level"
                type="number"
                step="0.001"
                min="0"
                value={(edit.min_stock || 0) / 1000}
                help={
                  selectedUnit
                    ? `Low stock alert in ${selectedUnit}.`
                    : "Uses the selected selling unit."
                }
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
                name="active"
                label="Active product"
                type="checkbox"
                value={edit.active ?? true}
              />
            </div>
          </details>
        </div>
        <aside className="product-entry-summary" aria-label="Product summary">
          <span className="product-summary-caption">PRODUCT PREVIEW</span>
          <h3 className="product-summary-title">
            {productName.trim() || "Your new product"}
            {edit.variant ? ` · ${edit.variant}` : ""}
          </h3>
          <p className="product-summary-category">
            {category?.name || "Choose a category to get started"}
          </p>
          <div className="product-summary-tags">
            <span>
              {saleMode === "loose" ? "Sold loose" : "Packaged / piece"}
            </span>
            {selectedUnit && <span>Per {selectedUnit}</span>}
          </div>
          <dl className="product-summary-facts">
            <div>
              <dt>Selling price</dt>
              <dd>{money(Math.round(Number(sellingPrice || 0) * 100))}</dd>
            </div>
            <div>
              <dt>{edit.id ? "Current stock" : "Opening stock"}</dt>
              <dd>
                {qty(Math.round(openingQuantity * 1000))}
                {selectedUnit ? ` ${selectedUnit}` : ""}
              </dd>
            </div>
            <div>
              <dt>Barcode</dt>
              <dd>{edit.barcode || "Optional"}</dd>
            </div>
          </dl>
          {!edit.id && (
            <div className="product-summary-total">
              <span>Opening stock value</span>
              <strong>
                {money(
                  Math.round(
                    openingQuantity * Number(purchasePrice || 0) * 100,
                  ),
                )}
              </strong>
              <small>Based on your purchase price</small>
            </div>
          )}
          <ul className="product-summary-checklist">
            {checks.map((check) => (
              <li
                key={check.label}
                className={check.complete ? "is-complete" : ""}
              >
                {check.complete ? (
                  <CheckCircle2 size={15} />
                ) : (
                  <Circle size={15} />
                )}{" "}
                {check.label}
              </li>
            ))}
          </ul>
          <p className="product-summary-tip">
            {duplicateBarcode
              ? "Choose a unique barcode before saving."
              : checks.every((check) => check.complete)
                ? edit.id
                  ? "Ready to save your changes."
                  : "Ready to save. Review your quantity and price, then add the product."
                : "Your product preview updates as you fill in the form."}
          </p>
        </aside>
      </div>
    </div>
  );
}
