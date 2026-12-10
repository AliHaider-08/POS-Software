import AccountPdfButton from "./AccountPdfButton";
import { useState } from "react";
import type { Row } from "../../shared/types";
import { displayDate } from "../../shared/display";
import { Modal, money, qty, State, Table, useApp, useData } from "../lib";

export default function SupplierStatement({
  supplierId,
  onClose,
  title = "Company statement",
}: {
  supplierId: number;
  onClose: () => void;
  title?: string;
}) {
  const preferences = useApp((s) => s.preferences);
  const [purchaseId, setPurchaseId] = useState<number | null>(null);
  const purchase = useData<Row>(
    "purchase.detail",
    purchaseId,
    purchaseId !== null,
  );
  const ledger = useData<Row>("party.ledger", {
    kind: "supplier",
    id: supplierId,
  });
  return (
    <>
      {purchaseId === null && (
        <Modal title={title} onClose={onClose} wide>
          <div className="modal-body">
            <State loading={ledger.loading} error={ledger.error}>
              {ledger.data?.party && (
                <>
                  <div
                    className="toolbar wrap"
                    style={{ justifyContent: "space-between" }}
                  >
                    <h3>{ledger.data.party.name}</h3>
                    <AccountPdfButton kind="supplier" id={supplierId} />
                  </div>
                  <p>
                    Opening dues {money(ledger.data.party.opening_balance)} ·
                    Your store must pay{" "}
                    <b>{money(ledger.data.party.balance)}</b>
                  </p>
                  <div className="invoice-totals">
                    <div>
                      Purchase total{" "}
                      <b>{money(ledger.data.party.purchase_total)}</b>
                    </div>
                    <div>
                      Paid at purchase{" "}
                      <b>{money(ledger.data.party.paid_at_purchase)}</b>
                    </div>
                    <div>
                      Later payments{" "}
                      <b>{money(ledger.data.party.later_payments)}</b>
                    </div>
                    <div>
                      Paid so far <b>{money(ledger.data.party.total_paid)}</b>
                    </div>
                    <div>
                      Remaining udhar <b>{money(ledger.data.party.balance)}</b>
                    </div>
                  </div>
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
                      {
                        key: "actions",
                        label: "Bill",
                        render: (r) => (
                          <button
                            className="text-btn"
                            disabled={!r.id}
                            onClick={() => setPurchaseId(r.id)}
                          >
                            View bill
                          </button>
                        ),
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
      {purchaseId !== null && (
        <Modal
          title="Supplier purchase bill"
          subtitle={purchase.data?.invoice}
          onClose={() => setPurchaseId(null)}
          wide
        >
          <div className="modal-body">
            <State loading={purchase.loading} error={purchase.error}>
              {purchase.data && (
                <>
                  <p>
                    <b>Supplier:</b> {purchase.data.supplier} ·{" "}
                    <b>Purchase date:</b>{" "}
                    {displayDate(purchase.data.date, preferences)}
                  </p>
                  {purchase.data.reference && (
                    <p className="muted">
                      Supplier reference: {purchase.data.reference}
                    </p>
                  )}
                  {purchase.data.inventory_status === "pending" && (
                    <p className="info-banner">
                      Awaiting inventory. The supplier bill and payment are
                      saved. Open this bill in Purchases and select Add to
                      inventory to receive its stock.
                    </p>
                  )}
                  <Table
                    rows={purchase.data.items}
                    columns={[
                      { key: "product", label: "Product" },
                      { key: "batch_number", label: "Batch" },
                      {
                        key: "quantity",
                        label: "Quantity",
                        render: (item) => `${qty(item.quantity)} ${item.unit}`,
                      },
                      {
                        key: "unit_cost",
                        label: "Purchase price",
                        render: (item) => money(item.unit_cost),
                      },
                      {
                        key: "total",
                        label: "Total",
                        render: (item) => money(item.total),
                      },
                    ]}
                  />
                  <div className="invoice-totals">
                    <div>
                      Purchase total <b>{money(purchase.data.total)}</b>
                    </div>
                    <div>
                      Paid at purchase ({purchase.data.payment_method}){" "}
                      <b>{money(purchase.data.paid)}</b>
                    </div>
                    <div>
                      Udhar at purchase{" "}
                      <b>{money(purchase.data.total - purchase.data.paid)}</b>
                    </div>
                  </div>
                  <p className="muted">
                    These amounts are recorded on the original bill. Later
                    payments reduce the current supplier balance shown in the
                    company statement.
                  </p>
                </>
              )}
            </State>
          </div>
        </Modal>
      )}
    </>
  );
}
