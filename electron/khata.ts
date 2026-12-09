import { randomUUID } from "node:crypto";
import { z } from "zod";
import * as V from "../shared/validation";
import type { Row } from "../shared/types";
import type { StoreService } from "./service";
import { assertUnchangedRetry } from "./request-retry";

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
function period(payload: unknown) {
  const { month } = V.khataPeriod.parse(payload);
  const last = new Date(`${month}-01T12:00:00`);
  last.setMonth(last.getMonth() + 1, 0);
  return {
    month,
    from: `${month}-01`,
    to: `${month}-${String(last.getDate()).padStart(2, "0")}`,
  };
}
function customer(s: StoreService, id: number) {
  const row = s.one("SELECT * FROM customers WHERE id=?", id);
  if (!row) throw new Error("Customer not found.");
  return row;
}

/** Each debt or payment appears once, including collections split between credit and loans. */
export function khataEvents(s: StoreService, customerId?: number): Row[] {
  const rows = s.all(
    `SELECT * FROM (
    SELECT id AS customer_id,id AS source_id,'Opening balance' AS type,opening_balance_date AS date,
      opening_balance_date || ' 00:00:00' AS occurred_at,0 AS sort_order,'Opening' AS reference,
      'Balance before using this software' AS description,opening_balance AS debit,0 AS credit,0 AS purchase_total,NULL AS sale_id,NULL AS loan_id
      FROM customers WHERE opening_balance>0
    UNION ALL SELECT customer_id,id,'Purchase',substr(created_at,1,10),created_at,1,invoice,
      'POS purchase',total-paid,0,total,id,NULL FROM sales WHERE customer_id IS NOT NULL
    UNION ALL SELECT customer_id,id,'Past udhar',date,created_at,1,'KH-' || id,description,amount,0,amount,NULL,NULL FROM customer_credit_entries
    UNION ALL SELECT customer_id,id,'Cash loan',date,created_at,1,'UDH-' || id,note,amount,0,0,NULL,id FROM loans WHERE customer_id IS NOT NULL AND direction='given'
    UNION ALL SELECT customer_id,id,'Payment',date,created_at,2,'PAY-' || id,note,0,amount,0,NULL,NULL FROM payments WHERE kind='customer' AND khata_collection_id IS NULL
    UNION ALL SELECT customer_id,id,'Collection',date,created_at,2,'COL-' || id,note,0,amount,0,NULL,NULL FROM khata_collections
    UNION ALL SELECT l.customer_id,r.id,'Loan repayment',r.date,r.created_at,2,'UDH-' || l.id,r.note,0,r.amount,0,NULL,l.id
      FROM loan_repayments r JOIN loans l ON l.id=r.loan_id WHERE l.customer_id IS NOT NULL AND l.direction='given' AND r.khata_collection_id IS NULL
    UNION ALL SELECT s.customer_id,r.id,'Return',substr(r.created_at,1,10),r.created_at,3,r.invoice,r.reason,0,r.credit_refund,0,r.sale_id,NULL
      FROM sale_returns r JOIN sales s ON s.id=r.sale_id WHERE s.customer_id IS NOT NULL
  ) WHERE (? IS NULL OR customer_id=?) ORDER BY date,CASE WHEN sort_order=0 THEN 0 ELSE 1 END,occurred_at,sort_order,source_id`,
    customerId ?? null,
    customerId ?? null,
  );
  return rows.map((r) => ({ ...r, id: `${r.type}-${r.source_id}` }));
}
function monthlyTotals(events: Row[]) {
  const total = {
    purchases: 0,
    udhar: 0,
    loans: 0,
    collected: 0,
    paid_at_purchase: 0,
    returns: 0,
  };
  for (const event of events) {
    total.purchases += event.purchase_total;
    if (event.type === "Purchase")
      total.paid_at_purchase += event.purchase_total - event.debit;
    if (["Purchase", "Past udhar"].includes(event.type))
      total.udhar += event.debit;
    if (event.type === "Cash loan") total.loans += event.debit;
    if (["Payment", "Loan repayment", "Collection"].includes(event.type))
      total.collected += event.credit;
    if (event.type === "Return") total.returns += event.credit;
  }
  return total;
}
function linkedLoans(s: StoreService, customerId?: number) {
  return s
    .loans()
    .filter(
      (l) =>
        l.direction === "given" &&
        l.customer_id &&
        (!customerId || l.customer_id === customerId),
    );
}
export function khataSummary(s: StoreService, payload: unknown) {
  s.requireAdmin();
  const p = period(payload);
  const events = khataEvents(s).filter(
    (e) => e.date >= p.from && e.date <= p.to,
  );
  const byCustomer = new Map<number, Row[]>();
  for (const event of events) {
    if (!byCustomer.has(event.customer_id))
      byCustomer.set(event.customer_id, []);
    byCustomer.get(event.customer_id)!.push(event);
  }
  const loans = linkedLoans(s);
  const loanBalances = new Map<number, number>();
  for (const loan of loans)
    loanBalances.set(
      loan.customer_id,
      (loanBalances.get(loan.customer_id) || 0) + loan.balance,
    );
  const customers = s
    .all("SELECT * FROM customers ORDER BY name,id")
    .map((c) => ({
      ...c,
      loan_balance: loanBalances.get(c.id) || 0,
      total_balance: c.balance + (loanBalances.get(c.id) || 0),
      ...monthlyTotals(byCustomer.get(c.id) || []),
    }));
  return {
    ...p,
    customers,
    ...monthlyTotals(events),
    outstanding: customers.reduce((sum, c) => sum + c.total_balance, 0),
  };
}
export function khataDetail(s: StoreService, payload: unknown) {
  s.requireAdmin();
  const p = V.khataPeriod.extend({ customer_id: V.id }).parse(payload);
  const range = period(p);
  const party = customer(s, p.customer_id);
  let running = 0,
    opening = 0;
  const allEvents: Row[] = khataEvents(s, p.customer_id).map((e): Row => {
    running += e.debit - e.credit;
    if (e.date < range.from) opening = running;
    return { ...e, balance: running };
  });
  const events = allEvents.filter(
    (e) => e.date >= range.from && e.date <= range.to,
  );
  const daily = new Map<string, Row>();
  for (const event of events) {
    const d = daily.get(event.date) || {
      id: event.date,
      date: event.date,
      purchases: 0,
      udhar: 0,
      loans: 0,
      collected: 0,
      paid_at_purchase: 0,
      returns: 0,
      balance: opening,
    };
    const totals = monthlyTotals([event]);
    for (const key of [
      "purchases",
      "udhar",
      "loans",
      "collected",
      "paid_at_purchase",
      "returns",
    ])
      d[key] += totals[key as keyof typeof totals];
    d.balance = event.balance;
    daily.set(event.date, d);
  }
  const loans = linkedLoans(s, p.customer_id);
  const loanBalance = loans.reduce((sum, l) => sum + l.balance, 0);
  return {
    ...range,
    party,
    events,
    daily: [...daily.values()],
    linked_loans: loans,
    opening,
    closing: events.length ? events[events.length - 1].balance : opening,
    current_balance: party.balance + loanBalance,
    store_credit: party.balance,
    loan_balance: loanBalance,
    ...monthlyTotals(events),
  };
}
export function recordKhataEntry(s: StoreService, payload: unknown) {
  s.requireAdmin();
  const p = V.khataEntry.parse(payload);
  return s.db.transaction(() => {
    const existing = s.one(
      "SELECT * FROM customer_credit_entries WHERE request_id=?",
      p.request_id,
    );
    if (existing) {
      assertUnchangedRetry(existing, p, [
        "customer_id",
        "amount",
        "date",
        "description",
      ]);
      return existing.id;
    }
    customer(s, p.customer_id);
    if (p.date > today())
      throw new Error("Udhar date cannot be in the future.");
    const id = Number(
      s.run(
        "INSERT INTO customer_credit_entries(customer_id,amount,date,description,request_id,user_id) VALUES(?,?,?,?,?,?)",
        p.customer_id,
        p.amount,
        p.date,
        p.description,
        p.request_id,
        s.user!.id,
      ).lastInsertRowid,
    );
    s.run(
      "UPDATE customers SET balance=balance+? WHERE id=?",
      p.amount,
      p.customer_id,
    );
    s.audit("khata_entry_recorded", { id, ...p });
    return id;
  })();
}
function tradeBalanceOn(s: StoreService, id: number, date: string) {
  return s.one(
    `SELECT
    CASE WHEN opening_balance_date<=? THEN opening_balance ELSE 0 END
    + COALESCE((SELECT SUM(total-paid) FROM sales WHERE customer_id=c.id AND substr(created_at,1,10)<=?),0)
    + COALESCE((SELECT SUM(amount) FROM customer_credit_entries WHERE customer_id=c.id AND date<=?),0)
    - COALESCE((SELECT SUM(amount) FROM payments WHERE customer_id=c.id AND kind='customer' AND date<=?),0)
    - COALESCE((SELECT SUM(r.credit_refund) FROM sale_returns r JOIN sales s ON s.id=r.sale_id WHERE s.customer_id=c.id AND substr(r.created_at,1,10)<=?),0)
    AS balance FROM customers c WHERE c.id=?`,
    date,
    date,
    date,
    date,
    date,
    id,
  ).balance;
}
export function tradeAvailableOn(s: StoreService, id: number, date: string) {
  let available = tradeBalanceOn(s, id, date),
    running = 0;
  const daily = s.all(
    `SELECT date,SUM(change) AS change FROM (
    SELECT opening_balance_date AS date,opening_balance AS change FROM customers WHERE id=?
    UNION ALL SELECT substr(created_at,1,10),total-paid FROM sales WHERE customer_id=?
    UNION ALL SELECT date,amount FROM customer_credit_entries WHERE customer_id=?
    UNION ALL SELECT date,-amount FROM payments WHERE customer_id=? AND kind='customer'
    UNION ALL SELECT substr(r.created_at,1,10),-r.credit_refund FROM sale_returns r JOIN sales s ON s.id=r.sale_id WHERE s.customer_id=?
  ) GROUP BY date ORDER BY date`,
    id,
    id,
    id,
    id,
    id,
  );
  for (const day of daily) {
    running += day.change;
    if (day.date >= date) available = Math.min(available, running);
  }
  return Math.max(0, available);
}
export function collectKhata(s: StoreService, payload: unknown) {
  s.requireAdmin();
  const p = V.khataCollection.parse(payload);
  return s.db.transaction(() => {
    const existing = s.one(
      "SELECT * FROM khata_collections WHERE request_id=?",
      p.request_id,
    );
    if (existing) {
      assertUnchangedRetry(existing, p, [
        "customer_id",
        "amount",
        "date",
        "payment_method",
        "note",
      ]);
      return existing.id;
    }
    const party = customer(s, p.customer_id);
    s.method(p.payment_method);
    if (p.date > today())
      throw new Error("Payment date cannot be in the future.");
    const loans = linkedLoans(s, p.customer_id)
      .filter((l) => l.date <= p.date && l.balance > 0)
      .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    const trade = Math.max(
      0,
      Math.min(party.balance, tradeAvailableOn(s, p.customer_id, p.date)),
    );
    if (p.amount > trade + loans.reduce((sum, l) => sum + l.balance, 0))
      throw new Error(
        "Payment exceeds the outstanding balance available on this date.",
      );
    const id = Number(
      s.run(
        "INSERT INTO khata_collections(customer_id,amount,date,payment_method,note,request_id,user_id) VALUES(?,?,?,?,?,?,?)",
        p.customer_id,
        p.amount,
        p.date,
        p.payment_method,
        p.note,
        p.request_id,
        s.user!.id,
      ).lastInsertRowid,
    );
    let remaining = p.amount;
    const creditPayment = Math.min(trade, remaining);
    if (creditPayment) {
      const paymentId = s.recordPayment({
        kind: "customer",
        party_id: p.customer_id,
        amount: creditPayment,
        date: p.date,
        payment_method: p.payment_method,
        note: p.note,
        request_id: randomUUID(),
      });
      s.run(
        "UPDATE payments SET khata_collection_id=? WHERE id=?",
        id,
        paymentId,
      );
      remaining -= creditPayment;
    }
    for (const loan of loans) {
      if (!remaining) break;
      const amount = Math.min(loan.balance, remaining);
      const repaymentId = s.repayLoan({
        loan_id: loan.id,
        amount,
        date: p.date,
        payment_method: p.payment_method,
        note: p.note,
        request_id: randomUUID(),
      });
      s.run(
        "UPDATE loan_repayments SET khata_collection_id=? WHERE id=?",
        id,
        repaymentId,
      );
      remaining -= amount;
    }
    s.audit("khata_collection_recorded", { id, ...p });
    return id;
  })();
}
export function linkLoan(s: StoreService, payload: unknown) {
  s.requireAdmin();
  const p = z.object({ id: V.id, customer_id: V.id }).parse(payload);
  return s.db.transaction(() => {
    const loan = s.one("SELECT * FROM loans WHERE id=?", p.id);
    const party = customer(s, p.customer_id);
    if (!loan || loan.direction !== "given")
      throw new Error(
        "Only money lent to a customer can be linked to their khata.",
      );
    if (loan.customer_id && loan.customer_id !== p.customer_id)
      throw new Error("This loan is already linked to another customer.");
    s.run(
      "UPDATE loans SET customer_id=?,name=?,phone=? WHERE id=?",
      p.customer_id,
      party.name,
      party.phone,
      p.id,
    );
    s.audit("loan_linked_to_customer", p);
  })();
}
