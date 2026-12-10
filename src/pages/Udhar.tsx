import { useState } from "react";
import { HandCoins, Plus } from "lucide-react";
import {
  Badge,
  day,
  Field,
  Form,
  Modal,
  money,
  PageHeading,
  paisa,
  perform,
  SearchBox,
  Section,
  State,
  Table,
  useApp,
  useData,
} from "../lib";
import type { Row } from "../../shared/types";
import CustomerKhata from "./CustomerKhata";
import { displayDate } from "../../shared/display";
import SupplierDues from "../components/SupplierDues";

const status = (loan: Row) =>
  !loan.balance
    ? "Settled"
    : loan.due_date && loan.due_date < day()
      ? "Overdue"
      : "Outstanding";

export default function Udhar() {
  const [tab, setTab] = useState("customers");
  return (
    <div className="udhar-page">
      <div className="tabs khata-modes" aria-label="Udhar registers">
        <button
          className={tab === "customers" ? "active" : ""}
          onClick={() => setTab("customers")}
        >
          Customer khata
        </button>
        <button
          className={tab === "suppliers" ? "active" : ""}
          onClick={() => setTab("suppliers")}
        >
          Supplier udhar
        </button>
        <button
          className={tab === "other" ? "active" : ""}
          onClick={() => setTab("other")}
        >
          Other money loans
        </button>
      </div>
      {tab === "customers" ? (
        <CustomerKhata />
      ) : tab === "suppliers" ? (
        <SupplierDues />
      ) : (
        <MoneyLoans />
      )}
    </div>
  );
}

function MoneyLoans() {
  const { data: loans = [], loading, error } = useData<Row[]>("loans");
  const { data: catalog } = useData("catalog");
  const preferences = useApp((s) => s.preferences);
  const [search, setSearch] = useState("");
  const [direction, setDirection] = useState("all");
  const [filter, setFilter] = useState("all");
  const [add, setAdd] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [repay, setRepay] = useState<Row | null>(null);
  const detail = useData<Row>("loan.detail", selectedId, selectedId !== null);
  const methods: string[] = catalog?.settings.payment_methods || ["Cash"];
  const outstanding = (type: string) =>
    loans
      .filter((l) => l.direction === type)
      .reduce((sum, l) => sum + l.balance, 0);
  const rows = loans.filter(
    (l) =>
      `${l.name} ${l.phone} UDH-${l.id} ${l.note}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (direction === "all" || l.direction === direction) &&
      (filter === "all" || status(l).toLowerCase() === filter),
  );
  return (
    <>
      <PageHeading
        title="Other money loans"
        subtitle="Separate cash lending and borrowing. Supplier purchase dues are in Supplier udhar."
        actions={
          <button className="btn primary" onClick={() => setAdd(true)}>
            <Plus size={17} />
            New udhar
          </button>
        }
      />
      <div className="metric-strip">
        <div>
          <HandCoins size={22} />
          <span>
            <small>To receive (lent)</small>
            <b>{money(outstanding("given"))}</b>
          </span>
        </div>
        <div>
          <span>
            <small>To repay (borrowed)</small>
            <b>{money(outstanding("received"))}</b>
          </span>
        </div>
        <div>
          <span>
            <small>Overdue loans</small>
            <b>{loans.filter((l) => status(l) === "Overdue").length}</b>
          </span>
        </div>
        <div>
          <span>
            <small>Settled loans</small>
            <b>{loans.filter((l) => !l.balance).length}</b>
          </span>
        </div>
      </div>
      <Section
        title="Udhar register"
        subtitle="Track money lent to companies and other business parties. Daily retail purchases stay in Customer khata."
      >
        <div className="toolbar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Search name, phone, or loan reference…"
          />
          <select
            aria-label="Loan direction"
            value={direction}
            onChange={(e) => setDirection(e.target.value)}
          >
            <option value="all">Lent & borrowed</option>
            <option value="given">Money lent</option>
            <option value="received">Money borrowed</option>
          </select>
          <select
            aria-label="Loan status"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="outstanding">Outstanding</option>
            <option value="overdue">Overdue</option>
            <option value="settled">Settled</option>
          </select>
        </div>
        <State loading={loading} error={error}>
          <div className="udhar-register">
            <Table
              rows={rows}
              empty="No udhar records found"
              columns={[
                {
                  key: "name",
                  label: "Company / reference",
                  render: (l) => (
                    <div className="udhar-contact">
                      <b>{l.name}</b>
                      <small>
                        UDH-{l.id}
                        {l.phone ? ` · ${l.phone}` : ""}
                        {l.customer_id ? " · Customer khata linked" : ""}
                      </small>
                    </div>
                  ),
                },
                {
                  key: "direction",
                  label: "Type",
                  render: (l) => (
                    <div className="udhar-state">
                      <span>
                        {l.direction === "given" ? "Lent" : "Borrowed"}
                      </span>
                      <Badge
                        tone={
                          !l.balance
                            ? "green"
                            : status(l) === "Overdue"
                              ? "red"
                              : "amber"
                        }
                      >
                        {status(l)}
                      </Badge>
                    </div>
                  ),
                },
                { key: "due_date", label: "Due date" },
                {
                  key: "amount",
                  label: "Amount",
                  render: (l) => money(l.amount),
                },
                {
                  key: "repaid",
                  label: "Repaid",
                  render: (l) => money(l.repaid),
                },
                {
                  key: "balance",
                  label: "Outstanding",
                  render: (l) => <b>{money(l.balance)}</b>,
                },
                {
                  key: "actions",
                  label: "Actions",
                  render: (l) => (
                    <div className="row-actions">
                      <button
                        className="text-btn"
                        onClick={() => setSelectedId(l.id)}
                      >
                        History
                      </button>
                      {l.balance > 0 && (
                        <button
                          className="btn small-btn"
                          onClick={() => setRepay(l)}
                        >
                          Record repayment
                        </button>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </div>
        </State>
      </Section>
      <p className="muted">
        Company lending and repayments are recorded here. Use Customer khata for
        customers who buy products from your store day by day.
      </p>
      {add && (
        <LoanForm
          methods={methods}
          defaultMethod={catalog?.settings.default_payment || "Cash"}
          onClose={() => setAdd(false)}
        />
      )}
      {repay && (
        <RepaymentForm
          loan={repay}
          methods={methods}
          defaultMethod={catalog?.settings.default_payment || "Cash"}
          onClose={() => setRepay(null)}
        />
      )}
      {selectedId !== null && (
        <Modal
          title={`Udhar history · UDH-${selectedId}`}
          onClose={() => setSelectedId(null)}
          wide
        >
          <div className="modal-body">
            <State loading={detail.loading} error={detail.error}>
              {detail.data && (
                <>
                  <h3>
                    {detail.data.name}
                    {detail.data.phone ? ` · ${detail.data.phone}` : ""}
                  </h3>
                  <p>
                    {detail.data.direction === "given"
                      ? "Money lent"
                      : "Money borrowed"}{" "}
                    · {detail.data.payment_method} · {status(detail.data)}
                  </p>
                  <p>
                    Loan date: {displayDate(detail.data.date, preferences)} ·
                    Due date:{" "}
                    {detail.data.due_date
                      ? displayDate(detail.data.due_date, preferences)
                      : "Not set"}
                  </p>
                  {detail.data.note && <p>{detail.data.note}</p>}
                  <div className="invoice-totals">
                    <div>
                      Original amount <b>{money(detail.data.amount)}</b>
                    </div>
                    <div>
                      Repaid <b>{money(detail.data.repaid)}</b>
                    </div>
                    <div>
                      Outstanding <b>{money(detail.data.balance)}</b>
                    </div>
                  </div>
                  <Table
                    rows={detail.data.repayments}
                    empty="No repayments recorded yet"
                    columns={[
                      { key: "date", label: "Repayment date" },
                      {
                        key: "amount",
                        label: "Amount",
                        render: (r) => money(r.amount),
                      },
                      { key: "payment_method", label: "Method" },
                      { key: "note", label: "Note" },
                      { key: "recorded_by", label: "Recorded by" },
                    ]}
                  />
                </>
              )}
            </State>
          </div>
        </Modal>
      )}
    </>
  );
}

function LoanForm({
  methods,
  defaultMethod,
  onClose,
}: {
  methods: string[];
  defaultMethod: string;
  onClose: () => void;
}) {
  const [requestId] = useState(crypto.randomUUID());
  return (
    <Modal
      title="New udhar"
      subtitle="Record a company loan separately from daily customer product purchases."
      onClose={onClose}
    >
      <Form
        submit="Save udhar"
        onCancel={onClose}
        onSubmit={async (f) => {
          await perform(
            "loan.create",
            {
              direction: f.get("direction"),
              name: f.get("name"),
              phone: f.get("phone") || "",
              customer_id: null,
              amount: paisa(f.get("amount")),
              date: f.get("date"),
              due_date: f.get("due_date") || null,
              payment_method: f.get("method"),
              note: f.get("note"),
              request_id: requestId,
            },
            "Udhar recorded",
          );
          onClose();
        }}
      >
        <div className="modal-body">
          <div className="form-grid">
            <Field label="Loan type" name="direction" value="given">
              <option value="given">Money lent to company (to receive)</option>
              <option value="received">Money borrowed (to repay)</option>
            </Field>
            <Field label="Company / party name" name="name" required />
            <Field label="Phone number" name="phone" type="tel" />
            <Field
              label="Amount (PKR)"
              name="amount"
              type="number"
              step="0.01"
              min="0.01"
              required
            />
            <Field
              label="Loan date"
              name="date"
              type="date"
              value={day()}
              required
            />
            <Field label="Due date" name="due_date" type="date" />
            <Field label="Payment method" name="method" value={defaultMethod}>
              {methods.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </Field>
          </div>
          <Field label="Note / reason" name="note" type="textarea" />
          <p className="muted">
            Cash entries update the cash balance automatically. Bank transfers
            do not change drawer cash.
          </p>
        </div>
      </Form>
    </Modal>
  );
}

function RepaymentForm({
  loan,
  methods,
  defaultMethod,
  onClose,
}: {
  loan: Row;
  methods: string[];
  defaultMethod: string;
  onClose: () => void;
}) {
  const [requestId] = useState(crypto.randomUUID());
  return (
    <Modal
      title="Record repayment"
      subtitle={`UDH-${loan.id} · ${loan.name} · Outstanding ${money(loan.balance)}`}
      onClose={onClose}
    >
      <Form
        submit="Save repayment"
        onCancel={onClose}
        onSubmit={async (f) => {
          await perform(
            "loan.repay",
            {
              loan_id: loan.id,
              amount: paisa(f.get("amount")),
              date: f.get("date"),
              payment_method: f.get("method"),
              note: f.get("note"),
              request_id: requestId,
            },
            "Repayment recorded",
          );
          onClose();
        }}
      >
        <div className="modal-body">
          <p>
            {loan.direction === "given" ? "Receive repayment from" : "Pay back"}{" "}
            <b>{loan.name}</b>. Enter a partial amount or the full outstanding
            balance.
          </p>
          <Field
            label="Repayment amount (PKR)"
            name="amount"
            type="number"
            step="0.01"
            min="0.01"
            value={loan.balance / 100}
            required
          />
          <Field
            label="Repayment date"
            name="date"
            type="date"
            value={day()}
            required
          />
          <Field label="Payment method" name="method" value={defaultMethod}>
            {methods.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </Field>
          <Field label="Repayment note" name="note" type="textarea" />
        </div>
      </Form>
    </Modal>
  );
}
