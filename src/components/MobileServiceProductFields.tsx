import { useState } from "react";
import type { Row } from "../../shared/types";
import {
  defaultMobileWallet,
  isMobileServiceCategory,
} from "../../shared/mobile-services";
import { money } from "../lib";

export default function MobileServiceProductFields({
  data,
  edit,
  onChange,
}: {
  data: Row;
  edit: Row;
  onChange: (value: Row) => void;
}) {
  const patch = (value: Row) => onChange({ ...edit, ...value });
  const type = edit.service_type || "easyload";
  const wallets: Row[] = data.mobile_wallets || [];
  const initialWallet =
    wallets.find((w) => w.id === Number(edit.mobile_wallet_id)) ||
    defaultMobileWallet(wallets);
  const [walletId, setWalletId] = useState<number>(initialWallet?.id || 0);
  const [expected, setExpected] = useState<number>(initialWallet?.balance || 0);
  const [balance, setBalance] = useState(
    initialWallet ? String(initialWallet.balance / 100) : "",
  );
  const [requestId, setRequestId] = useState(crypto.randomUUID());
  const [variable, setVariable] = useState(
    edit.service_variable_price !== undefined
      ? !!edit.service_variable_price
      : edit.id || edit.adding_variant
        ? type === "easyload"
        : true,
  );
  const variableService = type === "easyload" || variable;
  const serviceName = type === "easyload" ? "Easy Load" : "Direct Payment";
  const name = (edit.family_name || edit.name) ?? serviceName;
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
          <select
            name="service_type"
            value={type}
            onChange={(event) => {
              const next = event.target.value;
              patch({
                service_type: next,
                ...(!edit.name ||
                [
                  "Easyload",
                  "Easy Load",
                  "Direct package",
                  "Direct Package",
                  "Direct Payment",
                ].includes(edit.name)
                  ? {
                      name:
                        next === "easyload" ? "Easy Load" : "Direct Payment",
                      family_name: "",
                    }
                  : {}),
              });
            }}
          >
            <option value="easyload">Easy Load</option>
            <option value="package">Direct Payment</option>
          </select>
        </label>
        <label className="field span-2">
          <span>
            Total Balance / Money Stock (PKR) <b>*</b>
          </span>
          <input
            name="mobile_balance"
            aria-label="Total Balance / Money Stock (PKR)"
            type="number"
            min="0"
            max="1000000000"
            step="0.01"
            required
            placeholder="Example: 10000"
            value={balance}
            onChange={(event) => setBalance(event.target.value)}
          />
          <small>
            Enter the money currently available on the mobile account. Easy Load
            and Direct Payment share this balance. Selling PKR 100 deducts PKR
            100 when the bill completes.
          </small>
        </label>
      </div>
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
                  setBalance(wallet ? String(wallet.balance / 100) : "");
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
          {type === "package" && (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={!variable}
                onChange={(event) => setVariable(!event.target.checked)}
              />{" "}
              Use a fixed package amount and price
            </label>
          )}
          {!variableService && (
            <>
              <label className="field">
                <span>
                  Balance used per package (PKR) <b>*</b>
                </span>
                <input
                  name="service_debit"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={(edit.service_debit || 0) / 100}
                  onChange={(event) =>
                    patch({
                      service_debit: Math.round(
                        Number(event.target.value) * 100,
                      ),
                    })
                  }
                />
              </label>
              <label className="field">
                <span>
                  Customer price (PKR) <b>*</b>
                </span>
                <input
                  name="selling_price"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={(edit.selling_price || 0) / 100}
                  onChange={(event) =>
                    patch({
                      selling_price: Math.round(
                        Number(event.target.value) * 100,
                      ),
                    })
                  }
                />
              </label>
            </>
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
        <>
          <input type="hidden" name="service_debit" value="0" />
          <input type="hidden" name="selling_price" value="0" />
        </>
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
          value={field === "barcode" ? "" : "0"}
        />
      ))}
    </div>
  );
}
