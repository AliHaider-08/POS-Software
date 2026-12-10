import { z } from "zod";
import { id } from "../shared/validation";
import type { Row } from "../shared/types";
import { displayDate } from "../shared/display";
import type { StoreService } from "./service";
import { khataEvents } from "./khata";

export const accountStatementRequest = z
  .object({ kind: z.enum(["customer", "supplier"]), id })
  .strict();
export type AccountStatement = ReturnType<typeof accountStatement>;

/** One database snapshot, all dates, no screen pagination or monthly filter. */
export function accountStatement(s: StoreService, payload: unknown) {
  s.requireAdmin();
  const p = accountStatementRequest.parse(payload);
  return s.db.transaction(() => {
    const customer = p.kind === "customer";
    const party = s.one(
      `SELECT * FROM ${customer ? "customers" : "suppliers"} WHERE id=?`,
      p.id,
    );
    if (!party)
      throw new Error(`${customer ? "Customer" : "Supplier"} not found.`);
    const bills = s
      .all(
        `SELECT id FROM ${customer ? "sales" : "purchases"} WHERE ${p.kind}_id=? ORDER BY id`,
        p.id,
      )
      .map((b) => (customer ? s.saleDetail(b.id) : s.purchaseDetail(b.id)))
      .sort(
        (a, b) =>
          (a.date || a.created_at).localeCompare(b.date || b.created_at) ||
          a.id - b.id,
      );
    const payments = s.all(
      `SELECT p.*,COALESCE(s.invoice,b.invoice,'') AS invoice FROM payments p LEFT JOIN sales s ON s.id=p.sale_id LEFT JOIN purchases b ON b.id=p.purchase_id WHERE p.${p.kind}_id=? ORDER BY COALESCE(NULLIF(p.date,''),date(p.created_at)),p.created_at,p.id`,
      p.id,
    );
    const loans: (Row & { repayments: Row[] })[] = customer
      ? s
          .loans()
          .filter((l) => l.customer_id === p.id && l.direction === "given")
          .map((l) => ({
            ...l,
            repayments: s.all(
              "SELECT * FROM loan_repayments WHERE loan_id=? ORDER BY date,created_at,id",
              l.id,
            ),
          }))
      : [];
    const returns: (Row & { items: Row[] })[] = customer
      ? s
          .all(
            "SELECT r.*,s.invoice AS sale_invoice FROM sale_returns r JOIN sales s ON s.id=r.sale_id WHERE s.customer_id=? ORDER BY r.created_at,r.id",
            p.id,
          )
          .map((r) => ({
            ...r,
            items: s.all(
              "SELECT ri.quantity,ri.refund,ri.restock,i.product_name,COALESCE(NULLIF(i.unit_name,''),u.name,'') AS unit,i.service_type FROM sale_return_items ri JOIN sale_items i ON i.id=ri.sale_item_id LEFT JOIN products p ON p.id=i.product_id LEFT JOIN units u ON u.id=p.unit_id WHERE ri.return_id=? ORDER BY ri.id",
              r.id,
            ),
          }))
      : [];
    const collections = customer
      ? s.all(
          "SELECT * FROM khata_collections WHERE customer_id=? ORDER BY date,created_at,id",
          p.id,
        )
      : [];
    // Collection split rows are represented by their single original receipt.
    const paymentHistory: Row[] = [
      ...payments
        .filter((r) => !r.khata_collection_id)
        .map((r) => ({
          date: r.date || r.created_at.slice(0, 10),
          occurred_at: r.created_at,
          reference: `PAY-${r.id}`,
          invoice: r.invoice || (r.kind === "refund" ? r.note : ""),
          type: (
            {
              sale: "Paid with sale",
              purchase: "Paid with purchase",
              customer: "Later customer payment",
              supplier: "Later supplier payment",
              refund: "Customer cash refund",
            } as Record<string, string>
          )[r.kind],
          amount: r.amount,
          payment_method: r.payment_method,
          note: r.note,
          refund: r.kind === "refund",
        })),
      ...collections.map((r) => ({
        date: r.date,
        occurred_at: r.created_at,
        reference: `COL-${r.id}`,
        invoice: "",
        type: "Khata collection",
        amount: r.amount,
        payment_method: r.payment_method,
        note: r.note,
        refund: false,
      })),
      ...loans.flatMap((l) =>
        l.repayments
          .filter((r) => !r.khata_collection_id)
          .map((r) => ({
            date: r.date,
            occurred_at: r.created_at,
            reference: `LR-${r.id}`,
            invoice: `UDH-${l.id}`,
            type: "Loan repayment",
            amount: r.amount,
            payment_method: r.payment_method,
            note: r.note,
            refund: false,
          })),
      ),
    ].sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.occurred_at.localeCompare(b.occurred_at) ||
        a.reference.localeCompare(b.reference),
    );
    const events: Row[] = customer
      ? khataEvents(s, p.id)
          .filter((e) => e.type !== "Opening balance")
          .map((e) => {
            const bill =
              e.sale_id && e.type === "Purchase"
                ? bills.find((b) => b.id === e.sale_id)
                : undefined;
            const returned =
              e.type === "Return"
                ? returns.find((r) => r.id === e.source_id)
                : undefined;
            const payment = paymentHistory.find(
              (r) =>
                r.reference ===
                (e.type === "Loan repayment"
                  ? `LR-${e.source_id}`
                  : e.reference),
            );
            return {
              ...e,
              debit: bill ? bill.total : e.debit,
              description: returned
                ? `${e.description || "Return"}. Returned ${formatMoney(returned.total)}; cash refunded ${formatMoney(returned.cash_refund)}; credit reduced ${formatMoney(returned.credit_refund)}.`
                : e.description,
              payment_method:
                bill?.payment_method ||
                payment?.payment_method ||
                (e.type === "Cash loan"
                  ? loans.find((l) => l.id === e.source_id)?.payment_method
                  : "") ||
                "",
            };
          })
      : [
          ...bills.map((b) => ({
            date: b.date,
            occurred_at: b.created_at,
            sort_order: 1,
            source_id: b.id,
            reference: b.invoice,
            type: "Purchase bill",
            description: b.reference || "Supplier purchase",
            debit: b.total,
            credit: 0,
            payment_method: b.payment_method,
          })),
          ...payments
            .filter((r) => r.kind === "supplier")
            .map((r) => ({
              date: r.date || r.created_at.slice(0, 10),
              occurred_at: r.created_at,
              sort_order: 2,
              source_id: r.id,
              reference: `PAY-${r.id}`,
              type: "Supplier payment",
              description: r.note,
              debit: 0,
              credit: r.amount,
              payment_method: r.payment_method,
            })),
        ];
    // The saved bill amount is authoritative for payments made on that bill.
    // These are separate credits so the ledger shows gross bills without double counting.
    for (const b of bills)
      if (b.paid)
        events.push({
          date: customer ? b.created_at.slice(0, 10) : b.date,
          occurred_at: b.created_at,
          sort_order: 2,
          source_id: b.id,
          reference: b.invoice,
          type: "Payment at bill",
          description: "Payment recorded with this bill",
          debit: 0,
          credit: b.paid,
          payment_method: b.payment_method,
        });
    events.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.occurred_at.localeCompare(b.occurred_at) ||
        a.sort_order - b.sort_order ||
        a.source_id - b.source_id,
    );
    let balance = party.opening_balance;
    const ledger: Row[] = [
      {
        date: customer ? party.opening_balance_date : "",
        reference: "Opening",
        type: "Opening balance",
        description: "Balance before recorded transactions",
        debit: balance,
        credit: 0,
        balance,
        payment_method: "",
      },
      ...events.map((e) => ({
        ...e,
        balance: (balance += e.debit - e.credit),
      })),
    ];
    const loanBalance = loans.reduce((n, l) => n + l.balance, 0);
    return {
      kind: p.kind,
      party,
      settings: s.settings(),
      generated_at: new Date().toLocaleString("en-GB"),
      bills,
      payments: paymentHistory,
      loans,
      returns,
      ledger,
      totals: {
        opening: party.opening_balance,
        bills: bills.reduce((n, b) => n + b.total, 0),
        paid_at_bill: bills.reduce((n, b) => n + b.paid, 0),
        received: paymentHistory
          .filter((r) => !r.refund)
          .reduce((n, r) => n + r.amount, 0),
        refunded: returns.reduce((n, r) => n + r.cash_refund, 0),
        returns: returns.reduce((n, r) => n + r.total, 0),
        store_balance: party.balance,
        loan_balance: loanBalance,
        balance: party.balance + loanBalance,
        ledger_balance: balance,
      },
    };
  })();
}

const escape = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const formatMoney = (value: number) =>
  `PKR ${(value / 100).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const quantity = (value: number) =>
  (value / 1000).toLocaleString("en-PK", { maximumFractionDigits: 3 });

export function accountStatementHTML(data: AccountStatement) {
  const { party, settings, totals } = data;
  const customer = data.kind === "customer";
  const e = escape,
    m = (n: number) => e(formatMoney(n)),
    d = (v: string) => e(displayDate(v || "Before recorded bills", settings));
  const table = (
    headers: string[],
    rows: string[][],
    classes = "",
    context = "",
  ) =>
    `<table class="${classes}"><thead>${context ? `<tr class="context"><th colspan="${headers.length}">${e(context)}</th></tr>` : ""}<tr>${headers.map((h) => `<th>${e(h)}</th>`).join("")}</tr></thead><tbody>${rows.length ? rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${headers.length}" class="muted">No records.</td></tr>`}</tbody></table>`;
  const metric = (label: string, value: number) =>
    `<div class="metric"><span>${e(label)}</span><strong>${m(value)}</strong></div>`;
  const ledgerRows = data.ledger.map((r) => [
    d(r.date),
    `<b>${e(r.reference)}</b><small>${e(r.type)}</small>`,
    `<div dir="auto">${e(r.description)}</div>${r.payment_method ? `<small>${e(r.payment_method)}</small>` : ""}`,
    m(r.debit),
    m(r.credit),
    m(r.balance),
  ]);
  const invoiceDetails = data.bills
    .map((b) => {
      const rows = b.items.map((i: Row) => {
        const notes = customer
          ? [
              i.service_value ? `Load: ${formatMoney(i.service_value)}` : "",
              i.service_phone ? `Mobile: ${i.service_phone}` : "",
              i.service_reference ? `Provider ref: ${i.service_reference}` : "",
            ]
          : [
              i.batch_number ? `Batch: ${i.batch_number}` : "",
              i.expiry_date
                ? `Expiry: ${displayDate(i.expiry_date, settings)}`
                : "",
            ];
        const product = `<div dir="auto">${e(i.product_name || i.product)}</div>${notes
          .filter(Boolean)
          .map((n) => `<small dir="auto">${e(n)}</small>`)
          .join("")}`;
        return customer
          ? [
              product,
              `${e(quantity(i.quantity))} ${e(i.unit)}`,
              m(i.unit_price),
              m(i.discount),
              m(i.total),
            ]
          : [
              product,
              i.service_value
                ? `${m(i.service_value)} load`
                : `${e(quantity(i.quantity))} ${e(i.unit)}`,
              m(i.unit_cost),
              m(i.total),
            ];
      });
      return `<article><div class="bill-heading"><h3>${e(b.invoice)}</h3><p>${d(customer ? b.created_at : b.date)} | ${e(b.payment_method)}${!customer ? ` | ${b.inventory_status === "pending" ? "Awaiting inventory" : "Added to inventory"}` : ""}</p>${b.reference ? `<p dir="auto">Supplier reference: ${e(b.reference)}</p>` : ""}</div>${table(customer ? ["Product / service", "Quantity", "Selling price", "Discount*", "Line total"] : ["Product / service", "Quantity / load", "Purchase price", "Line total"], rows, "items", b.invoice)}<div class="bill-totals"><span>Invoice: <b>${e(b.invoice)}</b></span>${customer ? `<span>Before bill discount: <b>${m(b.subtotal)}</b></span><span>Bill discount*: <b>${m(b.discount)}</b></span>` : ""}<span>Bill total: <b>${m(b.total)}</b></span><span>Paid at bill: <b>${m(b.paid)}</b></span><span>Unpaid at bill: <b>${m(b.total - b.paid)}</b></span>${customer && b.payment_method === "Cash" ? `<span>Cash tendered: <b>${m(b.received)}</b></span><span>Change: <b>${m(b.change_due)}</b></span>` : ""}</div></article>`;
    })
    .join("");
  const payments = table(
    [
      "Date",
      "Payment / bill reference",
      "Payment type / note",
      "Method",
      "Amount",
    ],
    data.payments.map((r) => [
      d(r.date),
      `<b>${e(r.reference)}</b><small>${e(r.invoice)}</small>`,
      `<b>${e(r.type)}</b><small dir="auto">${e(r.note)}</small>`,
      e(r.payment_method),
      `${m(r.amount)}${r.refund ? "<small>Refund paid out</small>" : ""}`,
    ]),
  );
  const returned = data.returns
    .map(
      (r) =>
        `<article><div class="bill-heading"><h3>${e(r.invoice)} - Return against ${e(r.sale_invoice)}</h3><p>${d(r.created_at)} | ${e(r.payment_method)}</p><p dir="auto">${e(r.reason)}</p></div>${table(
          [
            "Product / service",
            "Returned quantity",
            "Refund",
            "Stock handling",
          ],
          r.items.map((i: Row) => [
            e(i.product_name),
            `${e(quantity(i.quantity))} ${e(i.unit)}`,
            m(i.refund),
            i.service_type
              ? "Mobile service"
              : i.restock
                ? "Restocked"
                : "Not restocked / quarantined",
          ]),
        )}<div class="bill-totals"><span>Total returned: <b>${m(r.total)}</b></span><span>Credit reduced: <b>${m(r.credit_refund)}</b></span><span>Cash refunded: <b>${m(r.cash_refund)}</b></span></div></article>`,
    )
    .join("");
  const loans = data.loans
    .map(
      (l) =>
        `<article><div class="bill-heading"><h3>UDH-${l.id}</h3><p>Loan date: ${d(l.date)} | Due: ${l.due_date ? d(l.due_date) : "Not set"} | ${e(l.payment_method)}</p><p dir="auto">${e(l.note)}</p></div><div class="bill-totals"><span>Money lent: <b>${m(l.amount)}</b></span><span>Repaid: <b>${m(l.repaid)}</b></span><span>Outstanding: <b>${m(l.balance)}</b></span></div>${table(
          [
            "Date",
            "Repayment / collection reference",
            "Method",
            "Note",
            "Amount",
          ],
          l.repayments.map((r) => [
            d(r.date),
            `LR-${r.id}${r.khata_collection_id ? ` / COL-${r.khata_collection_id}` : ""}`,
            e(r.payment_method),
            `<div dir="auto">${e(r.note)}</div>`,
            m(r.amount),
          ]),
        )}</article>`,
    )
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${e(party.name)} - Full khata</title><style>
    *{box-sizing:border-box}body{font:10px/1.5 'Segoe UI',Arial,'Nirmala UI',sans-serif;color:#28232a;margin:0}h1,h2,h3,p{margin:0 0 7px}h1{font-size:25px;color:#702638}h2{font-size:16px;color:#702638;margin-top:22px;border-bottom:2px solid #702638;padding-bottom:6px;break-after:avoid}h3{font-size:12px}small{display:block;font-size:8px;color:#675e66;white-space:pre-wrap;overflow-wrap:anywhere}header{border-bottom:1px solid #d9ccd1;padding-bottom:15px}header p{color:#675e66}.eyebrow{letter-spacing:1.3px;font-size:9px;text-transform:uppercase}.account{padding:13px 0}.account h2{margin-top:0;border:0;padding:0;font-size:19px}.account p{white-space:pre-wrap;overflow-wrap:anywhere}.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:9px 0 14px;break-inside:avoid}.metric{background:#f7f0f3;border:1px solid #e8dce1;padding:9px}.metric span{display:block;color:#675e66;font-size:9px}.metric strong{font-size:13px;color:#702638}.balance{padding:11px 13px;border:1px solid #702638;background:#faf7f9;break-inside:avoid}.balance b{font-size:16px;float:right;color:#702638}table{width:100%;border-collapse:collapse;table-layout:fixed;margin:10px 0 15px;font-size:8px}thead{display:table-header-group}th{color:white;background:#702638;text-align:left;font-weight:600}td,th{padding:7px 6px;vertical-align:top;overflow-wrap:anywhere}td{border-bottom:1px solid #e8e1e5}tbody tr:nth-child(even){background:#faf7f9}tr{break-inside:avoid}table.ledger th:nth-child(1){width:13%}table.ledger th:nth-child(2){width:19%}table.ledger th:nth-child(3){width:26%}table.ledger td:nth-child(n+4){font-variant-numeric:tabular-nums}table.items thead tr:not(.context) th:first-child{width:37%}.context th{background:#f7f0f3;color:#702638;padding:4px 6px}article{margin-top:15px;break-inside:avoid}.bill-heading{break-inside:avoid;break-after:avoid;background:#f7f0f3;padding:9px;border-left:3px solid #702638}.bill-heading p{margin:2px 0;white-space:pre-wrap;overflow-wrap:anywhere}.bill-totals{display:flex;flex-wrap:wrap;gap:5px 16px;margin:6px 0 16px;padding:8px 0;border-top:1px solid #d9ccd1;break-inside:avoid;font-size:9px}.muted,.note{color:#675e66}.note{font-size:9px;margin:9px 0;break-inside:avoid}.difference{color:#983d2b}.empty{padding:12px;background:#faf7f9}@page{size:A4}
    </style></head><body><header><div class="eyebrow">Full account statement</div><h1 dir="auto">${e(settings.business_name)}</h1><p dir="auto">${e([settings.address, settings.phone].filter(Boolean).join(" | "))}</p><p>All saved history | Generated ${e(data.generated_at)} | Currency: PKR</p></header><section class="account"><h2>${customer ? "Customer khata" : "Supplier udhar"}</h2><h3 dir="auto">${e(party.name)}</h3><p dir="auto">${e([party.phone, party.address].filter(Boolean).join(" | "))}</p><p>Account reference: ${customer ? "CUS" : "SUP"}-${party.id}</p></section><div class="summary">${metric("Opening balance", totals.opening)}${metric(customer ? "Total sale bills" : "Total purchase bills", totals.bills)}${metric("Paid with bills", totals.paid_at_bill)}${metric(customer ? "Total payments received" : "Total payments to supplier", totals.received)}${customer ? metric("Returns (full value)", totals.returns) + metric("Cash refunds paid", totals.refunded) : metric("Later supplier payments", totals.received - totals.paid_at_bill) + metric("Remaining supplier dues", totals.balance)}</div>${customer && data.loans.length ? `<div class="bill-totals"><span>Store credit: <b>${m(totals.store_balance)}</b></span><span>Linked loan balance: <b>${m(totals.loan_balance)}</b></span></div>` : ""}<div class="balance">${customer ? "Customer must pay" : "Store must pay supplier"}<b>${m(totals.balance)}</b></div><h2>1. Complete running account</h2><p class="note">Debit increases the amount owed; credit reduces it. Payments made with a bill are shown separately. ${customer ? "Returns reduce this balance only by the credit adjustment; cash refunds are shown in the return details." : "Later payments reduce the account balance; original bills retain their purchase-time unpaid amounts."}</p>${table(["Date", "Reference / type", "Details / method", "Debit", "Credit", "Balance"], ledgerRows, "ledger")}<div class="bill-totals"><span>Ledger closing balance: <b>${m(totals.ledger_balance)}</b></span><span>Current outstanding: <b>${m(totals.balance)}</b></span></div>${totals.ledger_balance !== totals.balance ? `<p class="difference">Account difference: ${m(totals.balance - totals.ledger_balance)}. The saved account balance differs from the recorded transactions; review the original entries.</p>` : ""}<h2>2. All ${customer ? "sale" : "purchase"} bills and product details</h2>${invoiceDetails || '<p class="empty">No bills recorded.</p>'}<p class="note">Unpaid at bill is the original amount. Later payments are included in the running account and current outstanding balance.${customer ? " *Line discounts already include their share of the bill discount; do not subtract the bill discount again." : ""}</p><h2>3. Full payment history</h2>${payments}${customer ? `<p class="note">A khata collection is listed once here, even when it settles both store credit and a linked loan. Loan tables below show the allocation of those collections.</p><h2>4. Returns and refunds</h2>${returned || '<p class="empty">No returns recorded.</p>'}<h2>5. Linked customer loans and repayments</h2>${loans || '<p class="empty">No linked loans recorded.</p>'}` : ""}<p class="note">This statement contains all saved records linked to this account, including settled bills. Permanently deleted invoices are not included. Keep this PDF for your records.</p></body></html>`;
}
