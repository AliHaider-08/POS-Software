import { useState } from "react";
import type { Row } from "../../shared/types";
import {
  defaultMobileWallet,
  isMobileServiceCategory,
  isVariableMobileService,
} from "../../shared/mobile-services";
import { money, paisa } from "../lib";
import SupplierPurchaseFields from "./SupplierPurchaseFields";

export default function MobileServiceProductFields({
  data,
  edit,
  onChange,
  receiptDraft = false,
  onAddSupplier,
}: {
  data: Row;
  edit: Row;
  onChange: (value: Row) => void;
  receiptDraft?: boolean;
  onAddSupplier?: () => void;
}) {
  const patch = (value: Row) => onChange({ ...edit, ...value });
  const type = edit.id ? edit.service_type || "easyload" : "easyload";
  const wallets: Row[] = data.mobile_wallets || [];
  const initialWallet =
    wallets.find((w) => w.id === Number(edit.mobile_wallet_id)) ||
    defaultMobileWallet(wallets);
  const [walletId, setWalletId] = useState<number>(initialWallet?.id || 0);
  const [expected, setExpected] = useState<number>(initialWallet?.balance || 0);
  const [balance, setBalance] = useState(
    String((initialWallet?.balance || 0) / 100),
  );
  const [purchasePrice, setPurchasePrice] = useState(
    edit.mobile_purchase_price ?? "",
  );
  const [requestId, setRequestId] = useState(crypto.randomUUID());
  const variableService = isVariableMobileService({
    service_type: type,
    service_variable_price: edit.service_variable_price,
  });
  const [sellingPrice, setSellingPrice] = useState(
    type === "easyload"
      ? (edit.mobile_purchase_selling_price ?? "")
      : String((edit.selling_price || 0) / 100),
  );
  const purchaseEntered =
    purchasePrice !== "" || (type === "easyload" && sellingPrice !== "");
  const received =
    type === "easyload" ? paisa(sellingPrice) : paisa(purchasePrice);
  const serviceName = type === "easyload" ? "Easy Load" : "Direct Payment";
  const name = edit.family_name || edit.name || serviceName;
  return (
    <div className="modal-body">
      <div className="form-grid">
        <label className="field">
          <span>
            Category <b>*</b>
          </span>
          <select
            name="category_id"
            value={edit.category_id || ""}
            required
            onChange={(event) => {
              const id = Number(event.target.value);
              patch({
                category_id: id,
                ...(!isMobileServiceCategory(
                  data.categories.find((c: Row) => c.id === id)?.name,
                )
                  ? {
                      service_type: "",
                      mobile_wallet_id: null,
                      unit_id: data.units.find((u: Row) => u.name === "Piece")
                        ?.id,
                    }
                  : {}),
              });
            }}
          >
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
            Service <b>*</b>
          </span>
          <select name="service_type" defaultValue={type}>
            {type === "package" ? (
              <option value="package">Direct Payment</option>
            ) : (
              <option value="easyload">Easy Load</option>
            )}
          </select>
        </label>
        <label className="field">
          <span>Purchase price (PKR)</span>
          <input
            name="mobile_purchase_price"
            aria-label="Purchase price (PKR)"
            type="number"
            min="0"
            max="1000000000"
            step="0.01"
            required={
              receiptDraft ||
              !edit.id ||
              (type === "easyload" && sellingPrice !== "")
            }
            value={purchasePrice}
            onChange={(event) => setPurchasePrice(event.target.value)}
          />
          <small>
            {receiptDraft
              ? "Amount charged by this supplier for the load."
              : "Supplier purchase cost. Leave both prices empty when only editing the service."}
          </small>
        </label>
        <label className="field">
          <span>Selling price (PKR)</span>
          <input
            name={
              type === "easyload"
                ? "mobile_purchase_selling_price"
                : "selling_price"
            }
            aria-label="Selling price (PKR)"
            type="number"
            min={
              receiptDraft || !edit.id || purchaseEntered || type !== "easyload"
                ? "0.01"
                : "0"
            }
            max="1000000000"
            step="0.01"
            required={
              receiptDraft ||
              !edit.id ||
              purchasePrice !== "" ||
              type !== "easyload"
            }
            value={sellingPrice}
            onChange={(event) => setSellingPrice(event.target.value)}
          />
          {type === "easyload" && (
            <small>Total load value received from the company.</small>
          )}
        </label>
      </div>
      {receiptDraft ? (
        <p className="muted">
          The load becomes available in inventory and POS after this supplier
          purchase is received.
        </p>
      ) : (
        <p className="muted" aria-live="polite">
          Available balance: <b>{money(paisa(balance))}</b>
          {purchaseEntered && (
            <>
              {" "}
              · After adding to inventory:{" "}
              <b>{money(paisa(balance) + received)}</b>
            </>
          )}
        </p>
      )}
      {!receiptDraft &&
        type === "easyload" &&
        (!edit.id || purchaseEntered) && (
          <SupplierPurchaseFields
            suppliers={data.suppliers || []}
            settings={data.settings || {}}
            edit={edit}
            total={paisa(purchasePrice)}
            hasStock={received > 0}
            onChange={patch}
            onAddSupplier={onAddSupplier}
            pendingInventory
          />
        )}
      <details open={!!edit.adding_variant}>
        <summary>More options</summary>
        <div className="form-grid">
          <label className="field">
            <span>Service name</span>
            <input
              name="name"
              required
              maxLength={200}
              value={name}
              onChange={(event) =>
                patch({
                  name: event.target.value,
                  family_name: event.target.value,
                })
              }
            />
          </label>
          {wallets.length > 1 && (
            <label className="field">
              <span>Balance account</span>
              <select
                value={walletId || ""}
                onChange={(event) => {
                  const id = Number(event.target.value),
                    wallet = wallets.find((w) => w.id === id);
                  setWalletId(id);
                  setExpected(wallet?.balance || 0);
                  setBalance(String((wallet?.balance || 0) / 100));
                  setRequestId(crypto.randomUUID());
                }}
              >
                {!defaultMobileWallet(wallets) && (
                  <option value="">Shared Mobile Services balance</option>
                )}
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.provider + " — " + money(w.balance)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            <span>Subtype / duration (optional)</span>
            <input
              name="variant"
              required={!!edit.adding_variant}
              maxLength={80}
              value={edit.variant || ""}
              onChange={(event) => patch({ variant: event.target.value })}
              placeholder="Optional package name or duration"
            />
          </label>
          {!variableService && (
            <label className="field">
              <span>Balance used per package (PKR)</span>
              <input
                name="service_debit"
                type="number"
                min="0.01"
                max="1000000000"
                step="0.01"
                required
                value={(edit.service_debit || 0) / 100}
                onChange={(event) =>
                  patch({ service_debit: paisa(event.target.value) })
                }
              />{" "}
            </label>
          )}
          {!receiptDraft && (
            <label className="field span-2">
              <span>Existing balance before this purchase (PKR)</span>
              <input
                name="mobile_balance"
                aria-label="Existing balance before this purchase (PKR)"
                type="number"
                min="0"
                max="1000000000"
                step="0.01"
                required
                value={balance}
                onChange={(event) => setBalance(event.target.value)}
              />
              <small>
                Change this only to correct an existing balance; enter new
                purchases above.
              </small>
            </label>
          )}
          <label className="field span-2">
            <span>Notes</span>
            <textarea
              name="description"
              maxLength={2000}
              value={edit.description || ""}
              onChange={(event) => patch({ description: event.target.value })}
            />
          </label>
          <label className="checkbox">
            <input
              name="active"
              type="checkbox"
              checked={edit.active !== false && edit.active !== 0}
              onChange={(event) => patch({ active: event.target.checked })}
            />{" "}
            Active
          </label>
        </div>
      </details>
      <input type="hidden" name="mobile_wallet_id" value={walletId || ""} />
      <input type="hidden" name="mobile_balance_expected" value={expected} />
      <input type="hidden" name="mobile_balance_request_id" value={requestId} />
      <input
        type="hidden"
        name="service_variable_price"
        value={variableService ? "true" : "false"}
      />
      <input
        type="hidden"
        name="unit_id"
        value={data.units.find((u: Row) => u.name === "Service")?.id || ""}
      />
      <input
        type="hidden"
        name="brand"
        value={wallets.find((w) => w.id === walletId)?.provider || ""}
      />
      {variableService && (
        <input type="hidden" name="service_debit" value="0" />
      )}
      {type === "easyload" && (
        <input type="hidden" name="selling_price" value="0" />
      )}
      {[
        "barcode",
        "purchase_price",
        "min_stock",
        "quantity",
        "packet_size",
        "packet_price",
      ].map((field) => (
        <input
          key={field}
          type="hidden"
          name={field}
          value={
            field === "barcode"
              ? ""
              : field === "quantity" && receiptDraft
                ? "1"
                : "0"
          }
        />
      ))}
    </div>
  );
}
