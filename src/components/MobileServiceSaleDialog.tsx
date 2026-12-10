import { useState } from "react";
import type { Row } from "../../shared/types";
import {
  mobileNumber,
  validMobileNumber,
  isVariableMobileService,
  mobileServicePrice,
} from "../../shared/mobile-services";
import { Form, Modal, money, paisa } from "../lib";

export type MobileSaleValues = {
  service_phone: string;
  service_value: number;
  service_reference: string;
  unit_price: number;
};

export default function MobileServiceSaleDialog({
  product,
  balance,
  line,
  canPrice,
  onClose,
  onApply,
}: {
  product: Row;
  balance: number;
  line?: Row;
  canPrice: boolean;
  onClose: () => void;
  onApply: (value: MobileSaleValues) => void;
}) {
  const variable = isVariableMobileService(product);
  const [amount, setAmount] = useState(
    String(
      (line?.service_value ?? (variable ? 0 : product.service_debit)) / 100,
    ),
  );
  const [price, setPrice] = useState(
    String((line?.unit_price ?? product.selling_price) / 100),
  );
  const [phone, setPhone] = useState(line?.service_phone || "");
  const [reference, setReference] = useState(line?.service_reference || "");
  const [differentPrice, setDifferentPrice] = useState(
    !!line &&
      line.unit_price !== mobileServicePrice(product, line.service_value),
  );
  const value = paisa(amount);
  const charge =
    variable && !differentPrice
      ? mobileServicePrice(product, value)
      : paisa(price);
  const valid =
    (!phone || validMobileNumber(phone)) &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= balance &&
    Number.isSafeInteger(charge) &&
    charge > 0 &&
    charge <= 100_000_000_000;
  return (
    <Modal
      title={
        product.service_type === "easyload" ? "Easy Load" : "Direct Payment"
      }
      subtitle={product.name}
      onClose={onClose}
    >
      <Form
        submit={line ? "Update bill item" : "Add to bill"}
        submitDisabled={!valid}
        onCancel={onClose}
        onSubmit={async () => {
          if (!valid)
            throw new Error(
              "Enter an amount within the available balance. Check the mobile number if entered.",
            );
          onApply({
            service_phone: mobileNumber(phone),
            service_value: value,
            service_reference: reference.trim(),
            unit_price: charge,
          });
        }}
      >
        <div className="modal-body">
          <p>
            Available balance: <b>{money(balance)}</b>
          </p>
          <label className="field">
            <span>
              {variable ? "Amount (PKR)" : "Package balance used (PKR)"}{" "}
              <b>*</b>
            </span>
            <input
              autoFocus
              type="number"
              min="0.01"
              max="1000000000"
              step="0.01"
              required
              readOnly={!variable && !canPrice}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
          {value > balance && (
            <p className="danger-text">
              The amount exceeds the available balance.
            </p>
          )}
          <p>
            Selling price: <b>{money(charge)}</b>
          </p>
          <details>
            <summary>More options</summary>
            <div className="form-grid">
              <label className="field">
                <span>Customer mobile number (optional)</span>
                <input
                  type="tel"
                  value={phone}
                  maxLength={25}
                  placeholder="Optional"
                  onChange={(event) => setPhone(event.target.value)}
                  onBlur={() => setPhone(mobileNumber(phone))}
                />
              </label>
              <label className="field">
                <span>Reference (optional)</span>
                <input
                  maxLength={100}
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                />
              </label>
              {variable && canPrice && (
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={differentPrice}
                    onChange={(event) => {
                      setDifferentPrice(event.target.checked);
                      setPrice(
                        String(mobileServicePrice(product, value) / 100),
                      );
                    }}
                  />{" "}
                  Set a different customer price / fee
                </label>
              )}
              {(!variable || differentPrice) && (
                <label className="field">
                  <span>
                    Selling price (PKR) <b>*</b>
                  </span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    readOnly={!canPrice}
                    value={price}
                    onChange={(event) => setPrice(event.target.value)}
                  />
                </label>
              )}
            </div>
          </details>
          <p className="muted">
            Completing the bill saves this service as a sale and deducts the
            amount from the mobile money stock.
          </p>
        </div>
      </Form>
    </Modal>
  );
}
