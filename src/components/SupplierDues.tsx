import { useState } from "react";
import { HandCoins } from "lucide-react";
import type { Row } from "../../shared/types";
import { displayDate } from "../../shared/display";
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

export default function SupplierDues() {
  const suppliers = useData<Row[]>("suppliers");
  const catalog = useData("catalog");
  const preferences = useApp((s) => s.preferences);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("outstanding");
  const [payment, setPayment] = useState<Row | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const ledger = useData<Row>(
    "party.ledger",
    { kind: "supplier", id: selected },
    selected !== null,
  );
  const companies = suppliers.data || [];
  const outstanding = companies.filter((company) => company.balance > 0);
  return (
    <>
      <PageHeading
        title="Money loans · Company dues"
        subtitle="Money Saleem Super Store must pay to supplier companies for stock received."
        actions={
          <button
            className="btn"
            onClick={() => useApp.getState().navigate("Inventory & Expiry")}
          >
            Receive stock
          </button>
        }
      />
      <div className="metric-strip">
        <div>
          <HandCoins size={22} />
          <span>
            <small>Saleem must pay companies</small>
            <b>
              {money(
                companies.reduce(
                  (total, company) => total + company.balance,
                  0,
                ),
              )}
            </b>
          </span>
        </div>
        <div>
          <span>
            <small>Companies with dues</small>
            <b>{outstanding.length}</b>
          </span>
        </div>
        <div>
          <span>
            <small>Settled company accounts</small>
            <b>{companies.length - outstanding.length}</b>
          </span>
        </div>
      </div>
      <Section
        title="Supplier company udhar"
        subtitle="Unpaid stock purchases appear here automatically. Customer khata tracks money customers must pay to Saleem."
      >
        <div className="toolbar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Search supplier company or phone…"
          />
          <select
            aria-label="Company payment status"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            <option value="outstanding">Outstanding companies</option>
            <option value="all">All companies</option>
            <option value="settled">Settled companies</option>
          </select>
        </div>
        <State loading={suppliers.loading} error={suppliers.error}>
          <Table
            rows={companies.filter(
              (company) =>
                `${company.name} ${company.phone}`
                  .toLowerCase()
                  .includes(search.toLowerCase()) &&
                (filter === "all" ||
                  (filter === "settled"
                    ? company.balance === 0
                    : company.balance > 0)),
            )}
            empty="No company dues found"
            columns={[
              {
                key: "name",
                label: "Supplier company",
                render: (company) => (
                  <div>
                    <b>{company.name}</b>
                    <small className="purchase-unit">{company.phone}</small>
                  </div>
                ),
              },
              {
                key: "balance",
                label: "Saleem must pay",
                render: (company) => <b>{money(company.balance)}</b>,
              },
              {
                key: "status",
                label: "Status",
                render: (company) => (
                  <Badge tone={company.balance ? "amber" : "green"}>
                    {company.balance ? "Outstanding" : "Settled"}
                  </Badge>
                ),
              },
              {
                key: "actions",
                label: "Actions",
                render: (company) => (
                  <div className="row-actions">
                    <button
                      className="text-btn"
                      onClick={() => setSelected(company.id)}
                    >
                      Statement
                    </button>
                    {company.balance > 0 && (
                      <button
                        className="btn small-btn"
                        onClick={() => setPayment(company)}
                      >
                        Pay company
                      </button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </State>
      </Section>
      <p className="muted">
        Example: purchase PKR 100,000, pay PKR 30,000 now, and PKR 70,000
        appears as company udhar. Later payments reduce this same supplier
        balance. Existing supplier opening balances are included.
      </p>
      {payment && (
        <CompanyPayment
          company={payment}
          settings={catalog.data?.settings}
          onClose={() => setPayment(null)}
        />
      )}
      {selected !== null && (
        <Modal title="Company statement" onClose={() => setSelected(null)} wide>
          <div className="modal-body">
            <State loading={ledger.loading} error={ledger.error}>
              {ledger.data?.party && (
                <>
                  <h3>{ledger.data.party.name}</h3>
                  <p>
                    Opening dues {money(ledger.data.party.opening_balance)} ·
                    Saleem must pay <b>{money(ledger.data.party.balance)}</b>
                  </p>
                  <h3 className="subheading">Stock purchases</h3>
                  <Table
                    rows={ledger.data.transactions}
                    columns={[
                      { key: "invoice", label: "Invoice" },
                      {
                        key: "created_at",
                        label: "Date",
                        render: (r) => displayDate(r.created_at, preferences),
                      },
                      {
                        key: "total",
                        label: "Purchase total",
                        render: (r) => money(r.total),
                      },
                      {
                        key: "paid",
                        label: "Paid at purchase",
                        render: (r) => money(r.paid),
                      },
                      {
                        key: "unpaid",
                        label: "Udhar at purchase",
                        render: (r) => money(r.total - r.paid),
                      },
                    ]}
                  />
                  <p className="muted">
                    Invoice figures show the amounts at purchase. Payments below
                    reduce the current company balance shown above.
                  </p>
                  <h3 className="subheading">Payments to company</h3>
                  <Table
                    rows={ledger.data.payments}
                    columns={[
                      {
                        key: "date",
                        label: "Date",
                        render: (r) =>
                          displayDate(r.date || r.created_at, preferences),
                      },
                      {
                        key: "amount",
                        label: "Paid",
                        render: (r) => money(r.amount),
                      },
                      {
                        key: "kind",
                        label: "Payment",
                        render: (r) =>
                          r.kind === "purchase"
                            ? "Paid with purchase"
                            : "Later company payment",
                      },
                      { key: "payment_method", label: "Method" },
                      { key: "note", label: "Reference" },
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

function CompanyPayment({
  company,
  settings,
  onClose,
}: {
  company: Row;
  settings?: Row;
  onClose: () => void;
}) {
  const [requestId] = useState(crypto.randomUUID());
  const [amount, setAmount] = useState("");
  const paid = Math.round(Number(amount || 0) * 100);
  return (
    <Modal
      title="Pay supplier company"
      subtitle={`${company.name} · Outstanding ${money(company.balance)}`}
      onClose={onClose}
    >
      <Form
        submit="Record company payment"
        onCancel={onClose}
        onSubmit={async (f) => {
          await perform(
            "payment.record",
            {
              kind: "supplier",
              party_id: company.id,
              amount: paisa(f.get("amount")),
              payment_method: f.get("method"),
              date: f.get("date"),
              note: f.get("note"),
              request_id: requestId,
            },
            "Company payment recorded; supplier dues updated",
          );
          onClose();
        }}
      >
        <div className="modal-body">
          <label className="field">
            <span>
              Payment amount (PKR) <b>*</b>
            </span>
            <input
              aria-label="Payment amount (PKR)"
              name="amount"
              type="number"
              min="0.01"
              max={company.balance / 100}
              step="0.01"
              required
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
          <button
            className="text-btn"
            type="button"
            onClick={() => setAmount((company.balance / 100).toFixed(2))}
          >
            Pay full balance
          </button>
          <Field
            label="Payment method"
            name="method"
            value={settings?.default_payment || "Cash"}
          >
            {(settings?.payment_methods || ["Cash"]).map((method: string) => (
              <option key={method}>{method}</option>
            ))}
          </Field>
          <Field
            label="Payment date"
            name="date"
            type="date"
            value={day()}
            required
          />
          <Field label="Note / reference" name="note" />
          <p className="info-banner">
            Remaining company due:{" "}
            <b>{money(Math.max(0, company.balance - paid))}</b>
          </p>
        </div>
      </Form>
    </Modal>
  );
}
