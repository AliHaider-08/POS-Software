import { useState } from "react";
import type { Row } from "../../shared/types";
import { chickenWeightForAmount } from "../../shared/chicken";
import { Form, Modal, money, qty } from "../lib";

export default function ChickenSaleDialog({
  product,
  line,
  canPrice,
  onClose,
  onApply,
}: {
  product: Row;
  line?: { quantity: number; unit_price: number; discount: number };
  canPrice: boolean;
  onClose: () => void;
  onApply: (quantity: number, rate: number) => void;
}) {
  const [mode, setMode] = useState("weight");
  const [weight, setWeight] = useState(
    line ? String(line.quantity / 1000) : "",
  );
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState(
    String((line?.unit_price ?? product.selling_price) / 100),
  );
  const price = Math.round(Number(rate) * 100);
  const quantity =
    mode === "amount"
      ? chickenWeightForAmount(Math.round(Number(amount) * 100), price)
      : Math.round(Number(weight) * 1000);
  const valid =
    Number.isSafeInteger(price) &&
    price > 0 &&
    price <= 100_000_000_000 &&
    Number.isSafeInteger(quantity) &&
    quantity > 0 &&
    quantity <= 1_000_000_000 &&
    Number.isSafeInteger(quantity * price) &&
    quantity <= product.sellable_stock;
  const total = valid ? Math.round((quantity * price) / 1000) : 0;
  return (
    <Modal
      title="Chicken weight / amount"
      subtitle={product.name}
      onClose={onClose}
    >
      <Form
        submit={line ? "Update chicken" : "Add chicken to bill"}
        submitDisabled={!valid}
        onCancel={onClose}
        onSubmit={async () => {
          if (!valid)
            throw new Error(
              "Enter a valid weight and selling rate within available stock.",
            );
          onApply(quantity, price);
        }}
      >
        <div className="modal-body">
          <p>
            Available: <b>{qty(product.sellable_stock)} kg</b>. Enter the actual
            weighed chicken, or calculate a weight from the customer's budget.
          </p>
          <div className="form-grid">
            <label className="field">
              <span>Sell chicken by</span>
              <select
                aria-label="Sell chicken by"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
              >
                <option value="weight">Weight in kg</option>
                <option value="amount">Customer amount in PKR</option>
              </select>
            </label>
            <label className="field">
              <span>Selling price per kg (PKR)</span>
              <input
                aria-label="Selling price per kg (PKR)"
                type="number"
                min="0.01"
                max="1000000000"
                step="0.01"
                required
                readOnly={!canPrice}
                value={rate}
                onChange={(e) => setRate(e.target.value)}
              />
              <small>Selling rate; purchase cost is recorded separately.</small>
            </label>
            {mode === "weight" ? (
              <label className="field">
                <span>Chicken weight (kg)</span>
                <input
                  aria-label="Chicken weight (kg)"
                  type="number"
                  min="0.001"
                  max={product.sellable_stock / 1000}
                  step="0.001"
                  required
                  value={weight}
                  onChange={(e) => setWeight(e.target.value)}
                  autoFocus
                />
                <small>For example, 0.750 kg means 750 grams.</small>
              </label>
            ) : (
              <label className="field">
                <span>Customer amount (PKR, before discounts)</span>
                <input
                  aria-label="Customer chicken amount (PKR)"
                  type="number"
                  min="0.01"
                  max="1000000000"
                  step="0.01"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  autoFocus
                />
                <small>
                  Weight rounds down to the nearest gram. Weigh this quantity;
                  the bill uses its actual price.
                </small>
              </label>
            )}
          </div>
          {quantity > product.sellable_stock && (
            <p className="error-box">
              Requested weight exceeds available chicken stock.
            </p>
          )}
          {valid && (
            <div
              className="invoice-totals"
              aria-label="Chicken sale calculation"
            >
              <div>
                Chicken weight <b>{(quantity / 1000).toFixed(3)} kg</b>
              </div>
              <div>
                Amount before discounts <b>{money(total)}</b>
              </div>
              {!!line?.discount && (
                <div>
                  Existing line discount <b>{money(line.discount)}</b>
                </div>
              )}
            </div>
          )}
          {line && (
            <p className="muted">
              This replaces the chicken weight already on the bill. Existing
              discounts remain applied.
            </p>
          )}
        </div>
      </Form>
    </Modal>
  );
}
