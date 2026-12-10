import type { Row } from "../../shared/types";
import { day, money } from "../lib";

export default function SupplierPurchaseFields({
  suppliers,
  settings,
  edit,
  total,
  hasStock,
  onChange,
  onAddSupplier,
  pendingInventory = false,
}: {
  suppliers: Row[];
  settings: Row;
  edit: Row;
  total: number;
  hasStock: boolean;
  onChange: (patch: Row) => void;
  onAddSupplier?: () => void;
  pendingInventory?: boolean;
}) {
  const terms = edit.purchase_terms || "credit";
  const paid =
    terms === "cash" ? (total / 100).toFixed(2) : (edit.purchase_paid ?? "0");
  const paidAmount = Math.round(Number(paid || 0) * 100);
  return (
    <div
      className="product-entry-section"
      role="group"
      aria-label="Supplier purchase"
    >
      <h3>Supplier &amp; purchase bill</h3>
      <p className="muted">
        {pendingInventory
          ? "Choose the supplier and payment terms. Save the purchase bill first, then add it to inventory from Purchases."
          : "Choose who supplied this stock and how you are paying. A purchase bill is saved together with the product and stock."}
      </p>
      <div className="form-grid">
        <label className="field">
          <span>Supplier {hasStock && <b>*</b>}</span>
          <select
            name="purchase_supplier_id"
            aria-label="Supplier"
            required={hasStock}
            value={edit.purchase_supplier_id || ""}
            onChange={(event) =>
              onChange({ purchase_supplier_id: Number(event.target.value) })
            }
          >
            <option value="">Select supplier</option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
          </select>
          {onAddSupplier && (
            <button type="button" className="text-btn" onClick={onAddSupplier}>
              Add supplier
            </button>
          )}
        </label>
        <label className="field">
          <span>Purchase date</span>
          <input
            type="date"
            name="purchase_date"
            aria-label="Purchase date"
            required={hasStock}
            max={day()}
            value={edit.purchase_date || day()}
            onChange={(event) =>
              onChange({ purchase_date: event.target.value })
            }
          />
        </label>
        <label className="field">
          <span>Purchase payment terms</span>
          <select
            name="purchase_terms"
            aria-label="Purchase payment terms"
            value={terms}
            onChange={(event) =>
              onChange({
                purchase_terms: event.target.value,
                purchase_paid: "0",
              })
            }
          >
            <option value="credit">Pay later / supplier udhar</option>
            <option value="cash">Cash / pay in full now</option>
          </select>
        </label>
        <label className="field">
          <span>Amount paid (PKR)</span>
          <input
            type="number"
            name="purchase_paid"
            aria-label="Amount paid (PKR)"
            min="0"
            step="0.01"
            max={hasStock ? total / 100 : undefined}
            required={hasStock}
            readOnly={terms === "cash"}
            value={paid}
            onChange={(event) =>
              onChange({ purchase_paid: event.target.value })
            }
          />
          <small>
            {terms === "cash"
              ? "The full purchase payment is recorded immediately."
              : "Leave zero to pay later, or enter an advance. The remaining balance is added to Supplier udhar."}
          </small>
        </label>
        <label className="field">
          <span>Payment method</span>
          <select
            name="purchase_method"
            aria-label="Payment method"
            value={
              edit.purchase_method || settings.payment_methods?.[0] || "Cash"
            }
            onChange={(event) =>
              onChange({ purchase_method: event.target.value })
            }
          >
            {(settings.payment_methods || ["Cash"]).map((method: string) => (
              <option key={method}>{method}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Supplier invoice / reference</span>
          <input
            name="purchase_reference"
            aria-label="Supplier invoice / reference"
            maxLength={200}
            value={edit.purchase_reference || ""}
            onChange={(event) =>
              onChange({ purchase_reference: event.target.value })
            }
          />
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
          Supplier udhar <b>{money(Math.max(0, total - paidAmount))}</b>
        </div>
      </div>
      {!hasStock && (
        <p className="muted">
          {pendingInventory
            ? "Enter both prices above to record a supplier purchase."
            : "With quantity zero, only the product details are saved. No purchase bill or payment is created."}
        </p>
      )}
    </div>
  );
}
