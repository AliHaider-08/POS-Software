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
import AccountPdfButton from "./AccountPdfButton";
import SupplierStatement from "./SupplierStatement";

export default function SupplierDues() {
  const suppliers = useData<Row[]>("suppliers");
  const catalog = useData("catalog");
  const preferences = useApp((s) => s.preferences);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("outstanding");
  const [payment, setPayment] = useState<Row | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const companies = suppliers.data || [];
  const outstanding = companies.filter((company) => company.balance > 0);
  return (
    <>
      <PageHeading
        title="Supplier udhar"
        subtitle="Track each supplier's purchases, payments and remaining balance. Pay any part now and settle the rest later."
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
            <small>Your store must pay suppliers</small>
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
        subtitle="Each supplier has a separate account. Partial payments and later instalments reduce only that supplier's outstanding Udhar."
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
                    {company.opening_balance > 0 && (
                      <small className="purchase-unit">
                        Opening dues: {money(company.opening_balance)}
                      </small>
                    )}
                  </div>
                ),
              },
              {
                key: "purchase_total",
                label: "Purchase total",
                render: (company) => money(company.purchase_total),
              },
              {
                key: "total_paid",
                label: "Paid so far",
                render: (company) => money(company.total_paid),
              },
              {
                key: "balance",
                label: "Remaining udhar",
                render: (company) => <b>{money(company.balance)}</b>,
              },
              {
                key: "last_payment_date",
                label: "Last payment",
                render: (company) =>
                  company.last_payment_date
                    ? displayDate(company.last_payment_date, preferences)
                    : "—",
              },
              {
                key: "status",
                label: "Status",
                render: (company) => (
                  <Badge tone={company.balance ? "amber" : "green"}>
                    {company.balance
                      ? company.total_paid > 0
                        ? "Part-paid"
                        : "Outstanding"
                      : "Settled"}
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
                    <AccountPdfButton
                      kind="supplier"
                      id={company.id}
                      className="btn small-btn"
                      label="Save PDF"
                    />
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
        Record payments whenever they are made, including a week or month later.
        Purchase totals cover saved bills; remaining Udhar also includes any
        opening dues. Statements retain the dates and methods of both initial
        and later payments.
      </p>
      {payment && (
        <CompanyPayment
          company={payment}
          settings={catalog.data?.settings}
          onClose={() => setPayment(null)}
        />
      )}
      {selected !== null && (
        <SupplierStatement
          supplierId={selected}
          onClose={() => setSelected(null)}
        />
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
        submitDisabled={paid <= 0 || paid > company.balance}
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
            `Payment recorded for ${company.name}; supplier dues updated`,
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
          <label className="field">
            <span>
              Payment date <b>*</b>
            </span>
            <input
              name="date"
              aria-label="Payment date"
              type="date"
              defaultValue={day()}
              max={day()}
              required
            />
            <small>
              Enter the actual date this payment was made. You can record any
              later instalment here.
            </small>
          </label>
          <Field label="Note / reference" name="note" />
          <div className="invoice-totals">
            <div>
              Current supplier due <b>{money(company.balance)}</b>
            </div>
            <div>
              Paying now <b>{money(paid)}</b>
            </div>
            <div>
              Remaining company due{" "}
              <b>{money(Math.max(0, company.balance - paid))}</b>
            </div>
          </div>
        </div>
      </Form>
    </Modal>
  );
}
