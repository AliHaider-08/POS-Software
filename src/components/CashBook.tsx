import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, Wallet } from "lucide-react";
import type { Row } from "../../shared/types";
import {
  Badge,
  Field,
  Form,
  Modal,
  money,
  PageHeading,
  paisa,
  perform,
  Section,
  State,
  Table,
  useData,
} from "../lib";

export default function CashBook({ expenses }: { expenses: ReactNode }) {
  const { data: cash, error, loading } = useData<Row>("cash");
  const [tab, setTab] = useState("expenses");
  const [action, setAction] = useState<"add" | "withdraw" | null>(null);
  const [requestId, setRequestId] = useState(crypto.randomUUID());
  function begin(next: "add" | "withdraw") {
    setRequestId(crypto.randomUUID());
    setAction(next);
  }
  return (
    <div className="expenses-cash-page">
      <PageHeading
        title="Expenses & cash"
        subtitle="Cash sales, purchases, payments and expenses are recorded automatically."
        actions={
          <>
            <button
              type="button"
              className="btn primary"
              onClick={() => begin("add")}
            >
              <Plus size={16} /> Add cash
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => begin("withdraw")}
            >
              Record withdrawal
            </button>
          </>
        }
      />
      <div className="stats-grid compact-stats cash-summary cash-book-summary">
        {[
          {
            label: "Cash balance",
            amount: cash?.available,
            detail: "Based on recorded cash in and out",
            Icon: Wallet,
          },
          {
            label: "Cash received today",
            amount: cash?.received_today,
            detail: "Cash sales, collections and cash added",
            Icon: ArrowDown,
          },
          {
            label: "Cash paid today",
            amount: cash?.paid_today,
            detail: "Purchases, expenses, refunds and withdrawals",
            Icon: ArrowUp,
          },
        ].map(({ label, amount, detail, Icon }) => (
          <div className="stat-card" key={label}>
            <div>
              <span>{label}</span> <Icon size={20} />
            </div>
            <h2>{money(amount)}</h2>
            <p>{detail}</p>
          </div>
        ))}
      </div>
      <div className="tabs cash-tabs">
        <button
          type="button"
          className={tab === "expenses" ? "active" : ""}
          onClick={() => setTab("expenses")}
        >
          Expenses
        </button>
        <button
          type="button"
          className={tab === "cash" ? "active" : ""}
          onClick={() => setTab("cash")}
        >
          Cash movements
        </button>
      </div>
      {tab === "expenses" ? (
        expenses
      ) : (
        <State loading={loading} error={error}>
          <Section
            title="Cash movements"
            subtitle="Cash received and paid, including previous records."
          >
            <Table
              rows={cash?.movements || []}
              columns={[
                { key: "created_at", label: "Date & time" },
                {
                  key: "type",
                  label: "Type",
                  render: (row) => (
                    <Badge>{row.type.replaceAll("_", " ")}</Badge>
                  ),
                },
                { key: "reference", label: "Reference / description" },
                {
                  key: "amount",
                  label: "Cash change",
                  render: (row) => (
                    <b
                      className={
                        row.amount >= 0 ? "success-text" : "danger-text"
                      }
                    >
                      {row.amount > 0 ? "+" : ""}
                      {money(row.amount)}
                    </b>
                  ),
                },
                { key: "recorded_by", label: "Recorded by" },
              ]}
            />
          </Section>
        </State>
      )}
      {action && (
        <Modal
          title={action === "add" ? "Add cash" : "Record withdrawal"}
          onClose={() => setAction(null)}
        >
          <Form
            key={requestId}
            submit={action === "add" ? "Add cash" : "Save withdrawal"}
            onCancel={() => setAction(null)}
            onSubmit={async (form) => {
              await perform(
                `cash.${action}`,
                {
                  amount: paisa(form.get("amount")),
                  note: String(
                    form.get("note") ||
                      (action === "add" ? "Cash added" : "Cash withdrawal"),
                  ),
                  request_id: requestId,
                },
                action === "add" ? "Cash added" : "Withdrawal recorded",
              );
              setAction(null);
            }}
          >
            <div className="modal-body">
              <p className="muted">
                {action === "add"
                  ? "Record starting cash or extra money placed in the drawer. Sales and customer payments are recorded automatically."
                  : `Record cash taken out of the drawer. Current recorded balance: ${money(cash?.available)}.`}
              </p>
              <Field
                label="Amount (PKR)"
                name="amount"
                type="number"
                min="0.01"
                step="0.01"
                required
              />
              <Field label="Description (optional)" name="note" />
            </div>
          </Form>
        </Modal>
      )}
    </div>
  );
}
