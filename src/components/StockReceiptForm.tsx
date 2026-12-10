import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { Row } from "../../shared/types";
import { isChickenCategory, isWeighedChicken } from "../../shared/chicken";
import { quantityStep, unitBasis } from "../../shared/selling";
import {
  day,
  Field,
  Form,
  Modal,
  money,
  paisa,
  perform,
  scaled,
  useApp,
} from "../lib";
import ProductFormFields from "./ProductFormFields";
import { findMatchingProduct } from "../../shared/product-identity";
import { isMobileService } from "../../shared/mobile-services";

export default function StockReceiptForm({
  catalog,
  suppliers,
  onClose,
  purchaseOnly = false,
}: {
  catalog: Row;
  suppliers: Row[];
  onClose: () => void;
  purchaseOnly?: boolean;
}) {
  const [lines, setLines] = useState<Row[]>([]);
  const [requestId] = useState(crypto.randomUUID());
  const [paid, setPaid] = useState("0");
  const [paymentTerms, setPaymentTerms] = useState("credit");
  const [supplierId, setSupplierId] = useState("");
  const [date, setDate] = useState(day());
  const [reference, setReference] = useState("");
  const [method, setMethod] = useState(
    catalog.settings.payment_methods?.[0] || "Cash",
  );
  const [addingSupplier, setAddingSupplier] = useState(false);
  const [draft, setDraft] = useState<Row | null>(null);
  const [draftIndex, setDraftIndex] = useState<number | null>(null);
  const total = lines.reduce(
    (sum, line) =>
      sum +
      (line.total_cost ?? Math.round((line.quantity * line.unit_cost) / 1000)),
    0,
  );
  const paymentValue =
    paymentTerms === "cash" ? (total / 100).toFixed(2) : paid;
  const paidAmount = Math.round(Number(paymentValue || 0) * 100);
  const draftChicken = isChickenCategory(
    catalog.categories.find((c: Row) => c.id === Number(draft?.category_id))
      ?.name || "",
  );
  const draftBarcode = draftChicken ? "" : String(draft?.barcode || "").trim();
  const existingItem = draft
    ? findMatchingProduct<Row>(catalog.products, draft)
    : undefined;
  const duplicateBarcode = draftBarcode
    ? catalog.products.find(
        (product: Row) =>
          product.id !== existingItem?.id && product.barcode === draftBarcode,
      ) ||
      lines.find(
        (line, index) =>
          index !== draftIndex && line.product?.barcode === draftBarcode,
      )
    : undefined;

  function update(index: number, patch: Row) {
    setLines((current) =>
      current.map((line, i) => {
        if (i !== index) return line;
        const next = { ...line, ...patch };
        if (next.total_cost !== undefined)
          next.unit_cost =
            next.quantity > 0
              ? Math.round((next.total_cost * 1000) / next.quantity)
              : 0;
        return next;
      }),
    );
  }

  if (addingSupplier)
    return (
      <Modal title="Add supplier" onClose={() => setAddingSupplier(false)}>
        <Form
          submit="Add supplier"
          onCancel={() => setAddingSupplier(false)}
          onSubmit={async (f) => {
            const id = await perform(
              "supplier.save",
              {
                name: f.get("name"),
                phone: f.get("phone"),
                address: f.get("address"),
                opening_balance: 0,
              },
              "Supplier added",
            );
            setSupplierId(String(id));
            setAddingSupplier(false);
          }}
        >
          <div className="modal-body">
            <Field label="Name" name="name" required />
            <Field label="Phone" name="phone" />
            <Field label="Address" name="address" type="textarea" />
          </div>
        </Form>
      </Modal>
    );

  if (draft)
    return (
      <Modal
        title="Add product to receipt"
        subtitle={
          purchaseOnly
            ? "Enter the purchased product. It appears in Products when this saved purchase is added to inventory."
            : "Enter this product's details and stock. It is added to Products only when the purchase receipt is saved."
        }
        onClose={() => setDraft(null)}
        wide
      >
        <Form
          submit="Add to receipt"
          submitDisabled={!!duplicateBarcode}
          onCancel={() => setDraft(null)}
          onSubmit={async (f) => {
            const quantity = scaled(f.get("quantity"));
            const mobile = f.get("service_type") === "easyload";
            if (quantity <= 0)
              throw new Error(
                "Enter a quantity greater than zero to receive stock.",
              );
            const product = {
              name: String(f.get("name") || ""),
              category_id: Number(f.get("category_id")),
              unit_id: Number(f.get("unit_id")),
              variant: draftChicken ? "" : String(f.get("variant") || ""),
              barcode: draftChicken
                ? ""
                : String(f.get("barcode") || "").trim(),
              brand: draftChicken ? "" : String(f.get("brand") || ""),
              purchase_price: paisa(
                f.get(mobile ? "mobile_purchase_price" : "purchase_price"),
              ),
              selling_price: paisa(
                f.get(
                  mobile ? "mobile_purchase_selling_price" : "selling_price",
                ),
              ),
              ...(mobile
                ? {
                    service_type: "easyload",
                    service_variable_price: true,
                    service_debit: 0,
                    mobile_wallet_id: f.get("mobile_wallet_id")
                      ? Number(f.get("mobile_wallet_id"))
                      : null,
                  }
                : {}),
              packet_size: Number(f.get("packet_size") || 0),
              packet_price: paisa(f.get("packet_price")),
              min_stock: scaled(f.get("min_stock")),
              expiry_tracking: !draftChicken && f.has("expiry_tracking"),
              description: String(f.get("description") || ""),
              active: f.has("active"),
            };
            const matchedProduct = findMatchingProduct<Row>(
              catalog.products,
              product,
            );
            const line = {
              ...(matchedProduct
                ? { product_id: matchedProduct.id }
                : { product }),
              name:
                matchedProduct?.name ||
                (product.variant
                  ? `${product.name} · ${product.variant}`
                  : product.name),
              quantity,
              unit_cost: product.purchase_price,
              unit: catalog.units.find(
                (unit: Row) => unit.id === product.unit_id,
              )?.name,
              chicken: draftChicken,
              mobile,
              ...(mobile ? { service_value: product.selling_price } : {}),
              expiry_tracking:
                !!matchedProduct?.expiry_tracking || product.expiry_tracking,
              expiry_date: draftChicken
                ? ""
                : String(f.get("expiry_date") || ""),
              ...(draftChicken
                ? { total_cost: paisa(f.get("opening_total_cost")) }
                : {}),
            };
            setLines((current) =>
              draftIndex === null
                ? [...current, line]
                : current.map((old, index) =>
                    index === draftIndex ? line : old,
                  ),
            );
            setDraft(null);
          }}
        >
          <ProductFormFields
            data={catalog}
            edit={draft}
            onChange={setDraft}
            duplicateBarcode={duplicateBarcode}
            receiptDraft
            purchaseDraft={purchaseOnly}
          />
        </Form>
      </Modal>
    );

  return (
    <Modal
      title={purchaseOnly ? "New purchase" : "Receive stock"}
      subtitle={
        purchaseOnly
          ? "1. Select supplier → 2. Save purchase bill → 3. Add the saved purchase to inventory."
          : "Select the supplier first, enter this purchase, then save its products, stock and payment together."
      }
      onClose={onClose}
      wide
    >
      <Form
        submit={purchaseOnly ? "Save purchase" : "Receive stock"}
        submitDisabled={!supplierId || !lines.length || paidAmount > total}
        onCancel={onClose}
        onSubmit={async (f) => {
          const result = await perform(
            purchaseOnly ? "purchase.save" : "purchase.receive",
            {
              supplier_id: Number(supplierId),
              date,
              reference,
              paid: paisa(f.get("paid")),
              payment_method: method,
              request_id: requestId,
              items: lines.map((line) => ({
                ...(line.product
                  ? { product: line.product }
                  : { product_id: line.product_id }),
                quantity: line.quantity,
                unit_cost: line.unit_cost,
                ...(line.mobile ? { service_value: line.service_value } : {}),
                expiry_date: line.expiry_date || null,
                ...(line.total_cost !== undefined
                  ? { total_cost: line.total_cost }
                  : {}),
              })),
            },
            purchaseOnly
              ? "Purchase saved; awaiting inventory"
              : "Purchase received and stock updated",
          );
          useApp
            .getState()
            .notify(
              `${result.invoice} saved. ${result.unpaid > 0 ? `${money(result.unpaid)} added to Supplier udhar.` : "Purchase payment recorded in full."}${purchaseOnly ? " Open the bill and select Add to inventory when ready." : ""}`,
            );
          onClose();
        }}
      >
        <div className="modal-body">
          <div className="form-grid">
            <label className="field">
              <span>
                Supplier <b>*</b>
              </span>
              <select
                name="supplier_id"
                aria-label="Supplier"
                required
                value={supplierId}
                onChange={(event) => setSupplierId(event.target.value)}
              >
                <option value="">Select supplier</option>
                {suppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="text-btn"
                onClick={() => setAddingSupplier(true)}
              >
                Add supplier
              </button>
            </label>
            <label className="field">
              <span>
                Purchase date <b>*</b>
              </span>
              <input
                type="date"
                name="date"
                aria-label="Purchase date"
                required
                max={day()}
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </label>
            <label className="field span-2">
              <span>Supplier invoice / reference</span>
              <input
                name="reference"
                aria-label="Supplier invoice / reference"
                maxLength={200}
                value={reference}
                onChange={(event) => setReference(event.target.value)}
              />
            </label>
          </div>
          {!supplierId && (
            <p className="info-banner">
              Select a supplier first, or add the supplier here. Then enter the
              products received.
            </p>
          )}
          <div className="toolbar wrap">
            <select
              aria-label="Add product to purchase"
              disabled={!supplierId}
              value=""
              onChange={(event) => {
                const product = catalog.products.find(
                  (p: Row) => p.id === Number(event.target.value),
                );
                if (!product) return;
                const chicken = isWeighedChicken(
                  product.category,
                  product.unit,
                );
                setLines((current) => [
                  ...current,
                  {
                    product_id: product.id,
                    name: product.name,
                    quantity: 1000,
                    unit_cost: chicken ? 0 : product.purchase_price,
                    expiry_date: "",
                    expiry_tracking: product.expiry_tracking,
                    unit: product.unit,
                    chicken,
                    mobile: isMobileService(product),
                    ...(isMobileService(product)
                      ? { service_value: product.selling_price || 0 }
                      : {}),
                    ...(chicken ? { total_cost: 0 } : {}),
                  },
                ]);
              }}
            >
              <option value="">+ Select an existing product</option>
              {catalog.products
                .filter((p: Row) => p.active)
                .map((product: Row) => (
                  <option key={product.id} value={product.id}>
                    {product.name}
                  </option>
                ))}
            </select>
            <button
              type="button"
              className="btn"
              disabled={!supplierId}
              onClick={() => {
                setDraftIndex(null);
                setDraft({ opening_quantity: "1" });
              }}
            >
              <Plus size={17} />
              Add new product
            </button>
          </div>
          <div className="purchase-lines">
            {lines.length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Quantity</th>
                      <th>Purchase cost (PKR)</th>
                      {lines.some((line) => line.mobile) && (
                        <th>Selling price / load value (PKR)</th>
                      )}
                      <th>Expiry date</th>
                      <th>Total</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line, index) => (
                      <tr key={index}>
                        <td>
                          <b>{line.name}</b>
                          <small className="purchase-unit">
                            {line.product
                              ? purchaseOnly
                                ? "New product · awaits inventory"
                                : "New product · saves with this receipt"
                              : "Existing product"}
                          </small>
                          <small className="purchase-unit">
                            {line.mobile
                              ? "Mobile load purchase"
                              : line.chicken
                                ? "Chicken weight in kg"
                                : `Quantity in ${line.unit}`}
                          </small>
                        </td>
                        <td>
                          {line.mobile ? (
                            "1 purchase"
                          ) : (
                            <input
                              aria-label={`Purchase quantity ${index + 1}`}
                              type="number"
                              min={quantityStep(line.unit)}
                              step={quantityStep(line.unit)}
                              value={line.quantity / 1000}
                              required
                              onChange={(event) =>
                                update(index, {
                                  quantity: Math.round(
                                    Number(event.target.value) * 1000,
                                  ),
                                })
                              }
                            />
                          )}
                        </td>
                        <td>
                          {line.chicken ? (
                            <label className="field">
                              <span>Total purchase cost (PKR)</span>
                              <input
                                aria-label={`Chicken purchase cost ${index + 1}`}
                                type="number"
                                min="0"
                                max="1000000000"
                                step="0.01"
                                required
                                value={(line.total_cost || 0) / 100}
                                onChange={(event) =>
                                  update(index, {
                                    total_cost: Math.round(
                                      Number(event.target.value) * 100,
                                    ),
                                  })
                                }
                              />
                              <small>
                                {money(line.unit_cost)} per kg · selling price
                                is set separately.
                              </small>
                            </label>
                          ) : (
                            <input
                              aria-label={`Purchase cost ${index + 1}`}
                              type="number"
                              min="0"
                              step="0.01"
                              required
                              value={line.unit_cost / 100}
                              onChange={(event) =>
                                update(index, {
                                  unit_cost: Math.round(
                                    Number(event.target.value) * 100,
                                  ),
                                })
                              }
                            />
                          )}
                          <small className="purchase-cost-basis">
                            {line.mobile
                              ? "Total cost paid to supplier."
                              : line.chicken
                                ? "Total cost ÷ weight in kg."
                                : `Cost per ${unitBasis(line.unit)}.`}
                          </small>
                        </td>
                        {lines.some((item) => item.mobile) && (
                          <td>
                            {line.mobile ? (
                              <input
                                aria-label={`Mobile selling price ${index + 1}`}
                                type="number"
                                min="0.01"
                                max="1000000000"
                                step="0.01"
                                required
                                value={(line.service_value || 0) / 100}
                                onChange={(event) =>
                                  update(index, {
                                    service_value: paisa(event.target.value),
                                  })
                                }
                              />
                            ) : (
                              "—"
                            )}
                          </td>
                        )}
                        <td>
                          {line.mobile ||
                          (line.chicken && !line.expiry_tracking) ? (
                            "—"
                          ) : (
                            <input
                              aria-label={`Expiry date ${index + 1}`}
                              type="date"
                              required={!!line.expiry_tracking}
                              value={line.expiry_date}
                              onChange={(event) =>
                                update(index, {
                                  expiry_date: event.target.value,
                                })
                              }
                            />
                          )}
                        </td>
                        <td>
                          {money(
                            line.total_cost ??
                              Math.round(
                                (line.quantity * line.unit_cost) / 1000,
                              ),
                          )}
                        </td>
                        <td>
                          <div className="row-actions">
                            {line.product && (
                              <button
                                type="button"
                                className="text-btn"
                                onClick={() => {
                                  setDraftIndex(index);
                                  setDraft({
                                    ...line.product,
                                    purchase_price: line.unit_cost,
                                    ...(line.mobile
                                      ? {
                                          mobile_purchase_price: String(
                                            line.unit_cost / 100,
                                          ),
                                          mobile_purchase_selling_price: String(
                                            line.service_value / 100,
                                          ),
                                        }
                                      : {}),
                                    opening_quantity: String(
                                      line.quantity / 1000,
                                    ),
                                    opening_total_cost:
                                      line.total_cost === undefined
                                        ? undefined
                                        : String(line.total_cost / 100),
                                    opening_expiry: line.expiry_date,
                                  });
                                }}
                              >
                                Edit details
                              </button>
                            )}
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`Remove purchase item ${index + 1}`}
                              onClick={() =>
                                setLines((current) =>
                                  current.filter((_, i) => i !== index),
                                )
                              }
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="info-banner">
                Add existing products or new products to this supplier's
                receipt. New products appear in Products{" "}
                {purchaseOnly
                  ? "after adding the saved purchase to inventory"
                  : "after you save"}
                .
              </p>
            )}
          </div>
          <label className="field">
            <span>How are you buying this stock?</span>
            <select
              aria-label="Purchase payment terms"
              value={paymentTerms}
              onChange={(event) => {
                setPaymentTerms(event.target.value);
                setPaid("0");
              }}
            >
              <option value="cash">Pay in full now · cash purchase</option>
              <option value="credit">Pay later / supplier udhar</option>
            </select>
            <small>
              {paymentTerms === "cash"
                ? "The full payment is recorded when you save."
                : "Enter any advance below, or leave zero. The unpaid balance is saved in Udhar → Supplier udhar."}
            </small>
          </label>
          <div className="form-grid">
            <label className="field">
              <span>Amount paid (PKR)</span>
              <input
                name="paid"
                aria-label="Amount paid (PKR)"
                type="number"
                min="0"
                max={total / 100}
                step="0.01"
                required
                value={paymentValue}
                readOnly={paymentTerms === "cash"}
                onChange={(event) => setPaid(event.target.value)}
              />
            </label>
            <label className="field">
              <span>Payment method</span>
              <select
                name="method"
                aria-label="Payment method"
                value={method}
                onChange={(event) => setMethod(event.target.value)}
              >
                {catalog.settings.payment_methods.map((value: string) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="invoice-totals">
            <div>
              Purchase total <b>{money(total)}</b>
            </div>
            <div>
              Paid now <b>{money(paidAmount)}</b>
            </div>
            <div>
              Supplier payable <b>{money(Math.max(0, total - paidAmount))}</b>
            </div>
          </div>
          <p className="muted">
            {purchaseOnly
              ? "Saving records the supplier bill, payment and unpaid balance. Stock stays unchanged until you open the saved bill and select Add to inventory. Cancelling does not save a purchase."
              : "Save one receipt per supplier. Products, inventory, the purchase bill and any payment are saved together. Cancelling this receipt does not create products or stock."}
          </p>
        </div>
      </Form>
    </Modal>
  );
}
