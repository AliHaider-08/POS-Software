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
import { isChickenCategory } from "../../shared/chicken";
import { isDiaperProduct } from "../../shared/diapers";
import {
  isMobileService,
  isMobileServiceCategory,
} from "../../shared/mobile-services";
import MobileServiceProductFields from "./MobileServiceProductFields";
import {
  sellingRecommendation,
  quantityStep,
  unitBasis,
} from "../../shared/selling";
import { getCleaningProfile } from "../../shared/cleaning";
import {
  getHouseholdProfile,
  getHouseholdProductGroups,
  isHouseholdCategory,
} from "../../shared/household";
import { productVariant, productVariantSelection } from "../../shared/variants";
import { findMatchingProduct } from "../../shared/product-identity";
import {
  getCategoryProductSuggestions,
  getProductSizeSuggestions,
  getProductLooseUnit,
  categorySubtypeDefaults,
} from "../../shared/subtypes";
import { day, Field, money, qty } from "../lib";
import SupplierPurchaseFields from "./SupplierPurchaseFields";

const measuredUnits = ["Kilogram", "Gram", "Litre", "Millilitre"];
const companyNameKey = (value: string) =>
  value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const unique = (
  values: string[],
  key = (value: string) => value.toLowerCase(),
) =>
  Array.from(
    new Map(
      values.filter(Boolean).map((value) => [key(value), value]),
    ).values(),
  );

export default function ProductFormFields(
  props: Parameters<typeof StockedProductFormFields>[0],
) {
  const category = props.data.categories.find(
    (c: Row) => c.id === Number(props.edit.category_id),
  );
  if (isMobileServiceCategory(category?.name) || isMobileService(props.edit))
    return (
      <MobileServiceProductFields
        data={props.data}
        edit={props.edit}
        onChange={props.onChange}
        receiptDraft={props.receiptDraft}
        onAddSupplier={props.onAddSupplier}
      />
    );
  return <StockedProductFormFields {...props} />;
}

function StockedProductFormFields({
  data,
  edit,
  onChange,
  duplicateBarcode,
  onAddSupplier,
  receiptDraft = false,
  purchaseDraft = false,
}: {
  data: Row;
  edit: Row;
  onChange: (value: Row) => void;
  duplicateBarcode?: Row;
  onAddSupplier?: () => void;
  receiptDraft?: boolean;
  purchaseDraft?: boolean;
}) {
  const category = data.categories.find(
    (c: Row) => c.id === Number(edit.category_id),
  );
  const chickenCategory = isChickenCategory(category?.name || "");
  const householdCategory = isHouseholdCategory(category?.name || "");
  const sections = useRef<Record<string, HTMLElement | null>>({});
  const root = useRef<HTMLDivElement>(null);
  const [activeSection, setActiveSection] = useState("product");
  useEffect(() => {
    if (chickenCategory)
      setActiveSection((current) =>
        current === "barcode" ? "product" : current,
      );
  }, [chickenCategory]);
  const [showAllNames, setShowAllNames] = useState(false);
  const [otherName, setOtherName] = useState(false);
  const [moreOptions, setMoreOptions] = useState(
    !!edit.id || !!edit.description,
  );
  const [sellingPrice, setSellingPrice] = useState(
    String((edit.selling_price || 0) / 100),
  );
  const [purchasePrice, setPurchasePrice] = useState(
    String((edit.purchase_price || 0) / 100),
  );
  const navigation = [
    { id: "product", label: "Product", icon: Package },
    {
      id: "size",
      label: chickenCategory ? "Weight unit" : "Size & unit",
      icon: Layers,
    },
    ...(!chickenCategory
      ? [{ id: "barcode", label: "Barcode", icon: Barcode }]
      : []),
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
  const productName = edit.family_name || edit.name || "";
  const diaperProduct = isDiaperProduct(category?.name || "", productName);
  const existingItem = !edit.id
    ? findMatchingProduct<Row>(data.products, { ...edit, name: productName })
    : undefined;
  const effectiveSellingPrice = existingItem
    ? String(existingItem.selling_price / 100)
    : sellingPrice;
  useEffect(() => {
    if (existingItem?.expiry_tracking && !edit.expiry_tracking)
      onChange({ ...edit, expiry_tracking: true });
  }, [existingItem?.id]);
  const brandNames = unique(
    category?.brand_suggestions ??
      data.products.map((product: Row) => product.brand || ""),
    companyNameKey,
  ).sort((a, b) => a.localeCompare(b));
  const companyChoices = new Set(
    (category?.brand_suggestions?.length ? brandNames : []).map(companyNameKey),
  );
  const cleaningProfile = getCleaningProfile(category?.name || "", productName);
  const householdProfile = getHouseholdProfile(
    category?.name || "",
    productName,
  );
  const subtypeProfile = cleaningProfile || householdProfile;
  const productTypes = subtypeProfile?.types || [];
  const typeSelection = productVariantSelection(
    edit.variant || "",
    productTypes,
  );
  const selectedUnit = data.units.find(
    (u: Row) => u.id === Number(edit.unit_id),
  )?.name;
  const priceBasis =
    selectedUnit === "Piece" && (diaperProduct || Number(edit.packet_size) >= 2)
      ? "individual piece"
      : unitBasis(selectedUnit || "");
  const legacyChickenUnit =
    chickenCategory &&
    !!edit.id &&
    !!selectedUnit &&
    selectedUnit !== "Kilogram";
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
    chickenCategory && !legacyChickenUnit
      ? "loose"
      : (edit.selling_mode ??
        (measuredUnits.includes(selectedUnit) ? "loose" : "packaged"));
  const recommendation = sellingRecommendation(
    category?.name || "",
    productName,
    edit.variant || "",
    edit.selling_mode_automatic === false ? saleMode : undefined,
  );
  const productSizes = getProductSizeSuggestions(
    category?.name || "",
    productName,
  );
  const names = category
    ? unique([
        ...data.products
          .filter((p: Row) => p.active && p.category_id === category.id)
          .map((p: Row) => p.family_name || p.name),
        ...getCategoryProductSuggestions(category.name),
      ]).filter((name) => !companyChoices.has(companyNameKey(name)))
    : [];
  const categorySizes = (category?.subtype_suggestions || []).filter(
    (size: string) => {
      if (!productName.trim()) return true;
      if (
        productName.trim() &&
        categorySubtypeDefaults(category.name).includes(size)
      )
        return productSizes.includes(size);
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
        ...productSizes,
        ...categorySizes,
      ])
    : [];
  const patch = (value: Row) => onChange({ ...edit, ...value });
  useEffect(() => {
    if (chickenCategory && !edit.id && edit.unit_id !== unitId("Kilogram")) {
      patch({
        unit_id: unitId("Kilogram"),
        selling_mode: "loose",
        unit_automatic: true,
      });
      return;
    }
    if (!edit.id && category && edit.unit_automatic !== false) {
      const nextUnit = unitId(recommendation.unit);
      if (
        nextUnit &&
        (nextUnit !== edit.unit_id || recommendation.mode !== saleMode)
      )
        patch({
          selling_mode: recommendation.mode,
          unit_id: nextUnit,
          unit_automatic: true,
        });
    }
  }, [
    edit.category_id,
    productName,
    edit.variant,
    edit.selling_mode_automatic,
  ]);
  const unitId = (name: string) =>
    data.units.find((u: Row) => u.name === name)?.id;
  function chooseName(name: string, resetVariant = true) {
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
    });
  }
  function chooseCompany(brand: string) {
    const nameFollowsCompany =
      !edit.id &&
      !edit.adding_variant &&
      !otherName &&
      (!productName.trim() ||
        (!!edit.brand?.trim() &&
          companyNameKey(productName) === companyNameKey(edit.brand)));
    patch({
      brand,
      ...(nameFollowsCompany ? { name: brand, family_name: brand } : {}),
    });
  }
  function chooseMode(mode: string) {
    if (edit.id || chickenCategory) return;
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
      selling_mode_automatic: false,
    });
  }
  const openingQuantity = edit.id
    ? (edit.stock || 0) / 1000
    : Number(edit.opening_quantity || 0);
  const chickenOpening = chickenCategory && !edit.id;
  const chickenTotalCost = Math.round(
    Number(edit.opening_total_cost || 0) * 100,
  );
  const chickenWeight = Math.round(openingQuantity * 1000);
  const chickenCostPerKg =
    chickenWeight > 0
      ? Math.round((chickenTotalCost * 1000) / chickenWeight)
      : 0;
  const stockSource = edit.stock_source || "purchase";
  const purchaseTotal = chickenOpening
    ? chickenTotalCost
    : Math.round(openingQuantity * Number(purchasePrice || 0) * 100);
  const openingQuantityField = !edit.id && (
    <label className="field">
      <span>
        {chickenOpening ? "Chicken weight" : "Quantity"}{" "}
        {selectedUnit ? `(${priceBasis})` : ""} <b>*</b>
      </span>
      <input
        name="quantity"
        aria-label="Quantity"
        type="number"
        min="0"
        max="1000000"
        step={quantityStep(selectedUnit || "Piece")}
        required
        value={edit.opening_quantity ?? "0"}
        onChange={(event) => patch({ opening_quantity: event.target.value })}
      />
      <small>
        {selectedUnit
          ? `${stockSource === "purchase" ? "Quantity received" : "Opening quantity"} in ${selectedUnit}.`
          : "Select a selling unit for this quantity."}{" "}
        {saleMode === "loose"
          ? "Decimals are allowed for weighed or liquid stock."
          : Number(edit.packet_size) >= 2 && selectedUnit === "Piece"
            ? `Enter total individual pieces. For example, 5 packets of ${edit.packet_size} contain ${5 * Number(edit.packet_size)} pieces. Purchase and selling prices below are per piece.`
            : "Enter the number of whole packs or items."}{" "}
        Enter 0 to add stock later.
      </small>
    </label>
  );
  const checks = [
    {
      label: "Product and category",
      complete: !!category && !!productName.trim(),
    },
    {
      label: chickenCategory ? "Weight unit" : "Size and selling unit",
      complete:
        !!selectedUnit &&
        (chickenCategory || !edit.adding_variant || !!edit.variant?.trim()),
    },
    {
      label: "Selling price",
      complete:
        effectiveSellingPrice !== "" &&
        Number.isFinite(Number(effectiveSellingPrice)) &&
        Number(effectiveSellingPrice) >= 0,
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
      <nav
        className="product-entry-nav"
        aria-label="Product form sections"
        style={{
          gridTemplateColumns: `repeat(${navigation.length}, minmax(0, 1fr))`,
        }}
      >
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
                <p>
                  {chickenCategory
                    ? "Choose a category and chicken product name."
                    : "Choose a category, product name and company or brand."}
                </p>
              </div>
            </div>
            <div className="form-grid">
              {existingItem && (
                <div
                  className="info-banner span-2"
                  role="status"
                  aria-label="Existing product stock"
                >
                  <span>
                    <b>{existingItem.name}</b> already exists. This quantity
                    will be added to its existing stock. The selling price stays{" "}
                    {money(existingItem.selling_price)}. Use Edit product to
                    change that price.
                  </span>
                </div>
              )}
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
                    const nextCategory = data.categories.find(
                      (c: Row) => c.id === Number(event.target.value),
                    );
                    const chicken = isChickenCategory(nextCategory?.name || "");
                    patch({
                      category_id: Number(event.target.value),
                      ...(!edit.id && changed && otherName
                        ? { name: "", family_name: "" }
                        : {}),
                      ...(!edit.id && changed
                        ? {
                            variant: "",
                            suggested_variant: undefined,
                            selling_mode: chicken ? "loose" : "packaged",
                            unit_id: unitId(chicken ? "Kilogram" : "Piece"),
                            unit_automatic: true,
                            selling_mode_automatic: true,
                          }
                        : {}),
                    });
                    setShowAllNames(false);
                    setOtherName(false);
                  }}
                >
                  <option value="">Select category</option>
                  {data.categories
                    .filter(
                      (c: Row) =>
                        (c.active || c.id === edit.category_id) &&
                        (!receiptDraft || !isMobileServiceCategory(c.name)),
                    )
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
                  name={otherName ? undefined : "name"}
                  aria-label="Product name"
                  list={otherName ? undefined : "product-family-names"}
                  required={!otherName}
                  readOnly={otherName}
                  maxLength={200}
                  placeholder={
                    category
                      ? `Enter a product in ${category.name}`
                      : "Choose a category to see examples"
                  }
                  value={otherName ? "Other" : productName}
                  onChange={(event) => chooseName(event.target.value, false)}
                />
                <datalist id="product-family-names">
                  {names.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </label>
              {householdCategory && (
                <label className="field span-2">
                  <span>Household product type</span>
                  <select
                    aria-label="Household product type"
                    value={
                      otherName ? "__other__" : householdProfile?.name || ""
                    }
                    onChange={(event) => {
                      const name = event.target.value;
                      if (!name) return;
                      if (name === "__other__") {
                        chooseName(edit.id ? productName : "");
                        setOtherName(true);
                      } else {
                        setOtherName(false);
                        chooseName(name);
                      }
                    }}
                  >
                    <option value="">
                      Choose an item or enter its name above
                    </option>
                    {getHouseholdProductGroups().map(({ group, products }) => (
                      <optgroup key={group} label={group}>
                        {products.map(({ name, label }) => (
                          <option key={name} value={name}>
                            {label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                    <option value="__other__">Other / custom product</option>
                  </select>
                  <small>
                    Daily pantry and household items. Choose an item, then its
                    subtype and pack size below. Product names remain editable.
                  </small>
                </label>
              )}
              {otherName && (
                <label className="field span-2">
                  <span>
                    Custom product name <b>*</b>
                  </span>
                  <input
                    id="custom-product-name"
                    name="name"
                    aria-label="Custom product name"
                    maxLength={200}
                    required
                    autoFocus
                    placeholder={`Enter the product name for ${category?.name || "this category"}`}
                    value={productName}
                    onChange={(event) => chooseName(event.target.value, false)}
                  />
                  <small>
                    This name will be saved in the selected category and appear
                    in its product choices.
                  </small>
                </label>
              )}
              {chickenCategory ? (
                <input
                  type="hidden"
                  name="brand"
                  value={edit.id ? edit.brand || "" : ""}
                />
              ) : (
                <label className="field span-2">
                  <span>Company / brand name</span>
                  <input
                    name="brand"
                    aria-label="Company / brand name"
                    list="product-brand-names"
                    maxLength={100}
                    placeholder={
                      category?.brand_suggestions?.length
                        ? "Choose a suggestion or enter a company / brand"
                        : "e.g. Lux"
                    }
                    value={edit.brand || ""}
                    onChange={(event) => patch({ brand: event.target.value })}
                  />
                  <datalist id="product-brand-names">
                    {brandNames.map((brand) => (
                      <option key={brand} value={brand} />
                    ))}
                  </datalist>
                  <small>
                    Enter the company, manufacturer or brand this product
                    belongs to. Optional for unbranded products.
                  </small>
                </label>
              )}
            </div>
            {!chickenCategory && !!category?.brand_suggestions?.length && (
              <div
                className="product-entry-suggestions"
                role="group"
                aria-label="Suggested companies / brands"
              >
                <small>Companies / brands in {category.name}</small>
                <div className="category-chips product-subtype-suggestions">
                  {brandNames.map((brand) => (
                    <button
                      key={brand}
                      type="button"
                      aria-pressed={
                        companyNameKey(edit.brand || "") ===
                        companyNameKey(brand)
                      }
                      className={
                        companyNameKey(edit.brand || "") ===
                        companyNameKey(brand)
                          ? "selected"
                          : ""
                      }
                      onClick={() => chooseCompany(brand)}
                    >
                      {brand}
                    </button>
                  ))}
                </div>
                <small>
                  Add or remove suggestions in Categories → Edit. You can also
                  type any company or brand above.
                </small>
              </div>
            )}
            {category && (
              <div
                className="product-entry-suggestions"
                role="group"
                aria-label="Suggested products"
              >
                <small>Products in {category.name}</small>
                <div className="category-chips product-subtype-suggestions">
                  {(showAllNames ? names : names.slice(0, 6))
                    .filter((name) => name.toLowerCase() !== "other")
                    .map((name) => (
                      <button
                        key={name}
                        type="button"
                        aria-pressed={!otherName && productName === name}
                        className={
                          !otherName && productName === name ? "selected" : ""
                        }
                        onClick={() => {
                          setOtherName(false);
                          chooseName(name);
                        }}
                      >
                        {name}
                      </button>
                    ))}
                  <button
                    type="button"
                    aria-pressed={otherName}
                    aria-expanded={otherName}
                    aria-controls="custom-product-name"
                    className={otherName ? "selected" : ""}
                    onClick={() => {
                      if (!otherName) chooseName(edit.id ? productName : "");
                      setOtherName(!otherName);
                    }}
                  >
                    Other
                  </button>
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
                <h3>
                  {chickenCategory ? "Weight unit" : "Size & how you sell it"}
                </h3>
                <p>
                  {chickenCategory
                    ? "Chicken is purchased and sold in kilograms only."
                    : "Choose a pack size or sell loose by weight or volume."}
                </p>
              </div>
            </div>
            <div
              className="product-sale-modes"
              role="radiogroup"
              aria-label="How this product is sold"
            >
              {!chickenCategory && (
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
              )}
              <button
                type="button"
                role="radio"
                aria-checked={saleMode === "loose"}
                disabled={!!edit.id}
                onClick={() => chooseMode("loose")}
              >
                <b>Loose / by weight or volume</b>
                <small>
                  {chickenCategory
                    ? "Weigh chicken in kilograms; decimal kg are supported"
                    : "Measure stock in kilograms, grams or litres"}
                </small>
              </button>
            </div>
            <p
              className="product-entry-note"
              role="status"
              aria-label="Selling recommendation"
            >
              Suggested for{" "}
              {productName.trim() || category?.name || "this product"}:{" "}
              {recommendation.unit}.{" "}
              {selectedUnit && selectedUnit !== recommendation.unit
                ? `Currently priced and stocked per ${priceBasis}.`
                : recommendation.guidance}{" "}
              {!chickenCategory &&
                "Choose a different selling mode or unit when needed."}
            </p>
            <div className="form-grid">
              {!chickenCategory && (
                <div>
                  <label className="field">
                    <span>
                      Subtype / size{edit.adding_variant && <b> *</b>}
                    </span>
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
                  {productTypes.length > 0 && (
                    <div
                      role="group"
                      aria-label={
                        householdProfile
                          ? "Suggested household subtypes"
                          : "Suggested cleaning types"
                      }
                      className="product-entry-suggestions"
                    >
                      <small>
                        Choose a type, then a size. Both are saved as one
                        subtype.
                      </small>
                      <div className="category-chips product-subtype-suggestions">
                        {["", ...productTypes].map((type) => (
                          <button
                            key={type || "size-only"}
                            type="button"
                            aria-pressed={typeSelection.type === type}
                            className={
                              typeSelection.type === type ? "selected" : ""
                            }
                            onClick={() => {
                              const variant = productVariant(
                                type,
                                typeSelection.size,
                              );
                              patch({ variant, suggested_variant: variant });
                            }}
                          >
                            {type || "Size only"}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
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
                          aria-pressed={
                            edit.variant === variant ||
                            (!!subtypeProfile && typeSelection.size === variant)
                          }
                          className={
                            edit.variant === variant ||
                            (!!subtypeProfile && typeSelection.size === variant)
                              ? "selected"
                              : ""
                          }
                          onClick={() => {
                            const selectedVariant =
                              subtypeProfile &&
                              (subtypeProfile.sizes.includes(variant) ||
                                categorySizes.includes(variant))
                                ? productVariant(typeSelection.type, variant)
                                : variant;
                            patch({
                              variant: selectedVariant,
                              suggested_variant: selectedVariant,
                            });
                          }}
                        >
                          {variant}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <label className="field">
                <span>
                  Selling unit <b>*</b>
                </span>
                <select
                  name={legacyChickenUnit ? undefined : "unit_id"}
                  aria-label="Selling unit"
                  disabled={legacyChickenUnit}
                  required
                  value={edit.unit_id || ""}
                  onChange={(event) => {
                    const id = Number(event.target.value);
                    const name = data.units.find((u: Row) => u.id === id)?.name;
                    patch({
                      unit_id: id,
                      unit_automatic: false,
                      selling_mode_automatic: false,
                      selling_mode: measuredUnits.includes(name)
                        ? "loose"
                        : "packaged",
                    });
                  }}
                >
                  {!chickenCategory && (
                    <option value="">Select selling unit</option>
                  )}
                  {data.units
                    .filter(
                      (u: Row) =>
                        u.name !== "Service" &&
                        (!chickenCategory ||
                          u.name === "Kilogram" ||
                          (legacyChickenUnit && u.id === edit.unit_id)),
                    )
                    .map((u: Row) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                </select>
                {legacyChickenUnit && (
                  <input type="hidden" name="unit_id" value={edit.unit_id} />
                )}
                <small>
                  {legacyChickenUnit ? (
                    "Historical stock retains its original unit. Create a new Chicken product in kilograms; existing quantities cannot be converted here."
                  ) : diaperProduct && selectedUnit === "Piece" ? (
                    "Stock and prices are per individual diaper. Configure the packet count and price below to sell packets too."
                  ) : chickenCategory ? (
                    "Fixed to kg. Enter the actual weight; decimal kilograms are supported."
                  ) : (
                    <>
                      {saleMode === "loose"
                        ? `Enter quantity and prices per ${selectedUnit || "selected unit"}. ${quantityExample}`
                        : "Choose Piece or Packet to count whole packs or bottles. One sealed pack or bottle is quantity 1, whatever its labelled size."}{" "}
                      Check prices and quantity if you change the selling unit.
                    </>
                  )}
                </small>
              </label>
            </div>
            {selectedUnit === "Piece" && (
              <div className="form-grid">
                <label className="field">
                  <span>
                    {diaperProduct
                      ? "Diapers per packet"
                      : "Pieces per packet (optional)"}
                  </span>
                  <input
                    name="packet_size"
                    type="number"
                    min="2"
                    max="10000"
                    step="1"
                    placeholder="Example: 40"
                    value={edit.packet_size || ""}
                    onChange={(event) =>
                      patch({
                        packet_size:
                          event.target.value === ""
                            ? 0
                            : Number(event.target.value),
                      })
                    }
                  />
                  <small>
                    Enter the count printed on the packet. Leave empty to sell
                    individual pieces only.
                  </small>
                </label>
                <label className="field">
                  <span>Packet selling price (PKR)</span>
                  <input
                    name="packet_price"
                    type="number"
                    min="0"
                    step="0.01"
                    required={Number(edit.packet_size) >= 2}
                    disabled={!Number(edit.packet_size)}
                    value={(edit.packet_price || 0) / 100}
                    onChange={(event) =>
                      patch({
                        packet_price: Math.round(
                          Number(event.target.value) * 100,
                        ),
                      })
                    }
                  />
                  <small>
                    POS offers Individual or Packet. Both use the same stock of
                    pieces.
                  </small>
                </label>
              </div>
            )}
          </section>

          {!chickenCategory && (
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
          )}

          <section
            ref={(element) => {
              sections.current.stock = element;
            }}
            className="product-entry-section"
            aria-label="Prices and stock"
          >
            <div className="product-entry-heading">
              <span>{chickenCategory ? 3 : 4}</span>
              <div>
                <h3>Prices &amp; stock</h3>
                <p>
                  {chickenOpening
                    ? "Enter total chicken purchase cost and weight in kg. Cost per kg is calculated automatically."
                    : selectedUnit
                      ? `Enter purchase cost and selling price per ${priceBasis}.`
                      : "Choose the selling unit before entering prices and quantity."}
                </p>
              </div>
            </div>
            {!edit.id && !receiptDraft && (
              <>
                <label className="field">
                  <span>Stock source</span>
                  <select
                    aria-label="Stock source"
                    name="stock_source"
                    value={stockSource}
                    onChange={(event) =>
                      patch({ stock_source: event.target.value })
                    }
                  >
                    <option value="purchase">Supplier purchase</option>
                    <option value="opening">Opening stock already owned</option>
                  </select>
                  <small>
                    {stockSource === "purchase"
                      ? "Stock is received against a supplier purchase bill. Choose cash or pay later below."
                      : "Use only for stock the store already owns. This creates no supplier bill or payment."}
                  </small>
                </label>
                {stockSource === "purchase" && (
                  <SupplierPurchaseFields
                    suppliers={data.suppliers || []}
                    settings={data.settings}
                    edit={edit}
                    total={purchaseTotal}
                    hasStock={openingQuantity > 0}
                    onChange={patch}
                    onAddSupplier={onAddSupplier}
                  />
                )}
              </>
            )}
            <div className="form-grid">
              {chickenOpening ? (
                <>
                  <label className="field">
                    <span>Total chicken purchase cost (PKR)</span>
                    <input
                      name="opening_total_cost"
                      aria-label="Chicken total purchase cost (PKR)"
                      type="number"
                      min="0"
                      max="1000000000"
                      step="0.01"
                      required
                      value={edit.opening_total_cost ?? "0"}
                      onChange={(event) =>
                        patch({ opening_total_cost: event.target.value })
                      }
                    />
                    <small>
                      Total cost for this chicken weight, e.g. 15,000 for 20 kg.
                    </small>
                  </label>
                  {openingQuantityField}
                  <div className="product-entry-note span-2">
                    <strong>Purchase price per kg: </strong>
                    <output aria-label="Calculated purchase cost per kg (PKR)">
                      {chickenWeight > 0
                        ? `${money(chickenCostPerKg)} per kg`
                        : "Enter the total weight in kg"}
                    </output>
                    <div>
                      {money(chickenTotalCost)} ÷ {qty(chickenWeight)} kg
                    </div>
                    <input
                      type="hidden"
                      name="purchase_price"
                      value={(chickenCostPerKg / 100).toFixed(2)}
                    />
                  </div>
                </>
              ) : (
                <Field
                  name="purchase_price"
                  label={
                    !edit.id && stockSource === "purchase"
                      ? "Purchase price (PKR)"
                      : "Reference purchase price (PKR)"
                  }
                  type="number"
                  step="0.01"
                  min="0"
                  value={(edit.purchase_price || 0) / 100}
                  help={
                    selectedUnit
                      ? `Cost per ${priceBasis}; ${stockSource === "purchase" && !edit.id ? "used on the supplier purchase bill" : "used to value opening stock"}.`
                      : "Cost per selling unit; used to value opening stock."
                  }
                />
              )}
              <label className="field">
                <span>
                  Selling price (PKR) <b>*</b>
                </span>
                <input
                  name="selling_price"
                  aria-label="Selling price (PKR)"
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={effectiveSellingPrice}
                  readOnly={!!existingItem}
                  onChange={(event) => setSellingPrice(event.target.value)}
                />
                <small>
                  {existingItem
                    ? "Uses the existing item's selling price. Change it through Edit product."
                    : selectedUnit
                      ? `Price per ${priceBasis}. Quantity × this rate calculates the bill.`
                      : "Price per selling unit."}
                </small>
              </label>
              {!chickenOpening && openingQuantityField}
              {!chickenCategory && (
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
                        ...(!event.target.checked
                          ? { opening_expiry: "" }
                          : {}),
                      })
                    }
                  />
                </label>
              )}
              {!chickenCategory && !edit.id && (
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
                {receiptDraft
                  ? purchaseDraft
                    ? "This product is staged on the purchase bill. Save the purchase first, then use Add to inventory on the saved bill to make the stock available."
                    : "This product is staged on the supplier receipt. Finish Receive stock to save the product, stock and purchase bill together."
                  : stockSource === "purchase"
                    ? "Saving stock creates the supplier bill, stock and payment together. Pay-later balances are available in Udhar → Supplier udhar."
                    : "Opening quantity records stock already on hand. For a new supplier purchase and payment, choose Supplier purchase."}
              </p>
            )}
          </section>
          <details
            className="product-entry-optional"
            open={moreOptions}
            onToggle={(event) => setMoreOptions(event.currentTarget.open)}
          >
            <summary>
              More options <span>Low-stock alert and notes</span>
            </summary>
            <div className="product-entry-optional-body form-grid">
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
              {receiptDraft ? (
                <input type="hidden" name="active" value="1" />
              ) : (
                <Field
                  name="active"
                  label="Active product"
                  type="checkbox"
                  value={edit.active ?? true}
                />
              )}
            </div>
          </details>
        </div>
        <aside className="product-entry-summary" aria-label="Product summary">
          <span className="product-summary-caption">PRODUCT PREVIEW</span>
          <h3 className="product-summary-title">
            {productName.trim() || "Your new product"}
            {edit.variant && (!chickenCategory || edit.id)
              ? ` · ${edit.variant}`
              : ""}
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
              <dt>Price basis</dt>
              <dd>Per {priceBasis}</dd>
            </div>
            {!chickenCategory && (
              <div>
                <dt>Company / brand</dt>
                <dd>{edit.brand?.trim() || "Not specified"}</dd>
              </div>
            )}
            <div>
              <dt>Selling price</dt>
              <dd>
                {money(Math.round(Number(effectiveSellingPrice || 0) * 100))}
              </dd>
            </div>
            {chickenOpening && (
              <div>
                <dt>Purchase cost per kg</dt>
                <dd>{money(chickenCostPerKg)}</dd>
              </div>
            )}
            <div>
              <dt>
                {edit.id
                  ? "Current stock"
                  : stockSource === "purchase"
                    ? "Stock to receive"
                    : "Opening stock"}
              </dt>
              <dd>
                {qty(Math.round(openingQuantity * 1000))}
                {selectedUnit ? ` ${selectedUnit}` : ""}
              </dd>
            </div>
            {!chickenCategory && (
              <div>
                <dt>Barcode</dt>
                <dd>{edit.barcode || "Optional"}</dd>
              </div>
            )}
          </dl>
          {!edit.id && (
            <div className="product-summary-total">
              <span>
                {stockSource === "purchase"
                  ? "Purchase total"
                  : "Opening stock value"}
              </span>
              <strong>
                {money(
                  chickenOpening
                    ? chickenTotalCost
                    : Math.round(
                        openingQuantity * Number(purchasePrice || 0) * 100,
                      ),
                )}
              </strong>
              <small>
                {chickenOpening
                  ? "Exact total cost for the entered weight"
                  : "Based on your purchase price"}
              </small>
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
