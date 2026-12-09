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
  const wallet = data?.wallets.find((w: Row) => w.id === editing);
  function begin(value: "new" | number) {
    setRequestId(crypto.randomUUID());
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
                  : "Add existing balance"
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
                    amount: paisa(f.get("amount")),
                    ...(String(f.get("actual_cost") || "").trim()
                      ? { actual_cost: paisa(f.get("actual_cost")) }
                      : {}),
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
                  <span>
                    {editing === "new"
                      ? "Opening balance already owned (PKR)"
                      : "Additional balance already received (PKR)"}{" "}
                    <b>*</b>
                  </span>
                  <input
                    name="amount"
                    type="number"
                    step="0.01"
                    min={editing === "new" ? "0" : "0.01"}
                    required
                    defaultValue="0"
                  />
                </label>
                <label className="field">
                  <span>Actual cost paid for this balance (PKR, optional)</span>
                  <input
                    name="actual_cost"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Leave empty if it equals the balance amount"
                  />
                  <small>
                    Used to calculate service profit. Enter the actual amount
                    paid if your provider gives a commission or discount.
                  </small>
                </label>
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
                key: "actions",
                label: "Actions",
                render: (r: Row) => (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => begin(r.id)}
                  >
                    Add existing balance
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
                    topup: "Balance added",
                    sale: "Service sale",
                    refund: "Provider refund",
                    adjustment: "Total balance set from product",
                  })[String(r.kind)] || r.kind,
              },
              {
                key: "amount",
                label: "Amount",
                render: (r: Row) => money(r.amount),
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
