import { useState } from "react";
import type { Row } from "../../shared/types";
import {
  Form,
  Modal,
  State,
  Table,
  money,
  paisa,
  perform,
  useData,
} from "../lib";

export default function MobileWallets({ onClose }: { onClose: () => void }) {
  const { data, error, loading } = useData<Row>("mobile.wallets");
  const [editing, setEditing] = useState<"new" | number | null>(null);
  const [requestId, setRequestId] = useState(crypto.randomUUID());
  const [purchasePrice, setPurchasePrice] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");
  const received = paisa(sellingPrice);
  const wallet = data?.wallets.find((w: Row) => w.id === editing);
  function begin(value: "new" | number) {
    setRequestId(crypto.randomUUID());
    setPurchasePrice("");
    setSellingPrice("");
    setEditing(value);
  }
  return (
    <Modal
      title="Mobile services balances"
      subtitle="Keep a separate easyload balance for each provider or distributor."
      onClose={onClose}
      wide
    >
      <div className="modal-body">
        <div className="info-banner">
          These are recorded balances. Enter the amount already available with
          your provider. Adding a balance here does not buy airtime or send
          money to the provider.
        </div>
        <State loading={loading} error={error}>
          <p>
            Total easyload balance:{" "}
            <b>
              {money(
                (data?.wallets || []).reduce(
                  (total: number, w: Row) => total + w.balance,
                  0,
                ),
              )}
            </b>
          </p>
          {editing !== null ? (
            <Form
              key={String(editing)}
              submit={
                editing === "new"
                  ? "Create provider balance"
                  : "Record load purchase"
              }
              submitDisabled={
                !Number.isSafeInteger(received) ||
                received < (editing === "new" ? 0 : 1) ||
                received + (wallet?.balance || 0) > 100_000_000_000
              }
              onCancel={() => setEditing(null)}
              onSubmit={async (f) => {
                await perform(
                  editing === "new"
                    ? "mobile.wallet.create"
                    : "mobile.wallet.topup",
                  {
                    ...(editing === "new"
                      ? { provider: String(f.get("provider") || "") }
                      : { wallet_id: editing }),
                    amount: received,
                    actual_cost: paisa(purchasePrice),
                    note: String(f.get("note") || ""),
                    request_id: requestId,
                  },
                  "Provider balance recorded",
                );
                setEditing(null);
              }}
            >
              <div className="form-grid">
                {editing === "new" ? (
                  <label className="field">
                    <span>
                      Provider / distributor name <b>*</b>
                    </span>
                    <input
                      name="provider"
                      required
                      maxLength={100}
                      placeholder="Name shown in your easyload account"
                    />
                  </label>
                ) : (
                  <p>
                    <b>{wallet?.provider}</b> · Current recorded balance:{" "}
                    {money(wallet?.balance || 0)}
                  </p>
                )}
                <label className="field">
                  <span>Purchase price (PKR)</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="1000000000"
                    required={sellingPrice !== ""}
                    value={purchasePrice}
                    onChange={(event) => setPurchasePrice(event.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Selling price (PKR)</span>
                  <input
                    type="number"
                    min={purchasePrice !== "" ? "0.01" : "0"}
                    max="1000000000"
                    step="0.01"
                    required={purchasePrice !== ""}
                    value={sellingPrice}
                    onChange={(event) => setSellingPrice(event.target.value)}
                  />
                  <small>Total load value received from the company.</small>
                </label>
                <p className="span-2" aria-live="polite">
                  Load received: <b>{money(received)}</b>
                  {" · "}Balance after saving:{" "}
                  <b>{money((wallet?.balance || 0) + received)}</b>
                </p>
                <label className="field span-2">
                  <span>Reference / note</span>
                  <input
                    name="note"
                    maxLength={500}
                    placeholder="Optional provider receipt or transfer reference"
                  />
                </label>
              </div>
            </Form>
          ) : (
            <button
              type="button"
              className="btn primary"
              onClick={() => begin("new")}
            >
              Add provider balance
            </button>
          )}
          <Table
            rows={data?.wallets || []}
            empty="No provider balances yet"
            columns={[
              { key: "provider", label: "Provider / distributor" },
              {
                key: "balance",
                label: "Recorded balance",
                render: (r: Row) => money(r.balance),
              },
              {
                key: "cost_balance",
                label: "Remaining purchase cost",
                render: (r: Row) => money(r.cost_balance),
              },
              {
                key: "actions",
                label: "Actions",
                render: (r: Row) => (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => begin(r.id)}
                  >
                    Record load purchase
                  </button>
                ),
              },
            ]}
          />
          <h3>Balance history</h3>
          <Table
            rows={data?.movements || []}
            empty="No balance entries yet"
            columns={[
              { key: "created_at", label: "Recorded at" },
              { key: "provider", label: "Provider" },
              {
                key: "kind",
                label: "Entry",
                render: (r: Row) =>
                  ({
                    opening: "Opening balance",
                    topup: "Load purchase",
                    sale: "Service sale",
                    refund: "Provider refund",
                    adjustment: "Total balance set from product",
                  })[String(r.kind)] || r.kind,
              },
              {
                key: "amount",
                label: "Load balance change",
                render: (r: Row) => money(r.amount),
              },
              {
                key: "cost_change",
                label: "Purchase cost change",
                render: (r: Row) => money(r.cost_change),
              },
              { key: "note", label: "Reference / note" },
              { key: "reference", label: "Invoice" },
            ]}
          />
        </State>
      </div>
    </Modal>
  );
}
