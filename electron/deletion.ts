import { createHash } from "node:crypto";
import { z } from "zod";
import type { StoreService } from "./service";
import type { Row } from "../shared/types";
import { id } from "../shared/validation";

const entity = z.enum(["product", "purchase", "customer", "supplier"]);
type Entity = z.infer<typeof entity>;
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const money = (amount: number) =>
  `PKR ${(amount / 100).toLocaleString("en-PK", { minimumFractionDigits: 2 })}`;

function state(s: StoreService, kind: Entity, recordId: number) {
  const table = {
    product: "products",
    purchase: "purchases",
    customer: "customers",
    supplier: "suppliers",
  }[kind];
  const record = s.one(`SELECT * FROM ${table} WHERE id=?`, recordId);
  if (!record)
    throw new Error(`This ${kind} no longer exists. Refresh the list.`);
  const details: string[] = [];
  const blockers: string[] = [];
  const data: Row = { record };
  if (kind === "product") {
    data.ids = [
      recordId,
      ...s
        .all(
          "SELECT product_id FROM product_aliases WHERE canonical_id=?",
          recordId,
        )
        .map((r) => r.product_id),
    ];
    const marks = data.ids.map(() => "?").join(",");
    data.products = s.all(
      `SELECT * FROM products WHERE id IN (${marks}) ORDER BY id`,
      ...data.ids,
    );
    data.batches = s.all(
      `SELECT * FROM product_batches WHERE product_id IN (${marks}) ORDER BY id`,
      ...data.ids,
    );
    data.sales = s.all(
      `SELECT * FROM sale_items WHERE product_id IN (${marks}) ORDER BY id`,
      ...data.ids,
    );
    data.held = s.all(
      `SELECT * FROM held_sale_items WHERE product_id IN (${marks}) ORDER BY id`,
      ...data.ids,
    );
    data.barcodes = s.all(
      `SELECT * FROM barcodes WHERE product_id IN (${marks}) ORDER BY id`,
      ...data.ids,
    );
    data.pending = s
      .all(
        "SELECT d.* FROM purchase_documents d JOIN purchases p ON p.id=d.purchase_id WHERE p.inventory_status='pending' ORDER BY d.purchase_id",
      )
      .filter((d) => {
        const saved = JSON.parse(d.data);
        return saved.request.items.some((item: Row, index: number) => {
          if (
            data.ids.includes(
              saved.resolved_product_ids?.[index] ?? item.product_id,
            )
          )
            return true;
          const draft = item.product;
          return (
            draft &&
            data.products.some(
              (p: Row) =>
                (draft.barcode &&
                  data.barcodes.some((b: Row) => b.code === draft.barcode)) ||
                (p.category_id === draft.category_id &&
                  p.unit_id === draft.unit_id &&
                  (p.name === draft.name ||
                    p.name === `${draft.name} · ${draft.variant}`)),
            )
          );
        });
      });
    if (data.pending.length)
      blockers.push(
        "This product is on a purchase awaiting inventory. Add that bill to inventory or delete that purchase first.",
      );
    const quantity = data.batches.reduce(
      (n: number, b: Row) => n + b.remaining,
      0,
    );
    const cost = data.batches.reduce(
      (n: number, b: Row) => n + b.cost_remaining,
      0,
    );
    details.push(
      "Permanently remove this product and its barcodes from Products, Inventory and POS.",
    );
    if (quantity)
      details.push(
        `Remove ${(quantity / 1000).toLocaleString()} remaining stock units and record ${money(cost)} as stock loss.`,
      );
    if (record.mobile_wallet_id)
      details.push(
        "The shared mobile account balance and its transaction history will be kept.",
      );
    if (data.held.length)
      details.push(
        "Remove this product from held bills. Held bills containing only this product will be removed.",
      );
    details.push(
      "Past sale and purchase bills keep their original product details. A deleted physical product can be refunded but cannot be restocked.",
    );
  } else if (kind === "purchase") {
    data.supplier = record.supplier_id
      ? s.one("SELECT * FROM suppliers WHERE id=?", record.supplier_id)
      : null;
    data.batches = s.all(
      "SELECT * FROM product_batches WHERE purchase_id=? ORDER BY id",
      recordId,
    );
    data.items = s.all(
      "SELECT * FROM purchase_items WHERE purchase_id=? ORDER BY id",
      recordId,
    );
    data.mobile = s.all(
      "SELECT * FROM mobile_purchase_items WHERE purchase_id=? ORDER BY id",
      recordId,
    );
    data.payments = s.all(
      "SELECT * FROM payments WHERE purchase_id=? ORDER BY id",
      recordId,
    );
    data.document =
      s.one("SELECT * FROM purchase_documents WHERE purchase_id=?", recordId) ??
      null;
    data.stockEvents = data.batches.map((b: Row) => ({
      allocations: s.all(
        "SELECT * FROM sale_allocations WHERE batch_id=?",
        b.id,
      ),
      returns: s.all("SELECT * FROM sale_return_items WHERE batch_id=?", b.id),
      movements: s.all(
        "SELECT * FROM inventory_movements WHERE batch_id=? ORDER BY id",
        b.id,
      ),
    }));
    if (
      data.batches.some((b: Row) => b.remaining !== b.received) ||
      data.stockEvents.some(
        (e: Row) =>
          e.allocations.length ||
          e.returns.length ||
          e.movements.some((m: Row) => m.type !== "purchase"),
      )
    )
      blockers.push(
        "Stock from this invoice has been sold, returned, adjusted or deleted. This invoice cannot be deleted while those stock records depend on it.",
      );
    data.wallets = [...new Set(data.mobile.map((m: Row) => m.wallet_id))].map(
      (walletId) => ({
        wallet: s.one("SELECT * FROM mobile_wallets WHERE id=?", walletId),
        movements: s.all(
          "SELECT * FROM mobile_wallet_movements WHERE wallet_id=? ORDER BY id",
          walletId,
        ),
      }),
    );
    for (const w of data.wallets) {
      const lines = data.mobile.filter((m: Row) => m.wallet_id === w.wallet.id);
      const originals = lines.map((m: Row) =>
        w.movements.find(
          (v: Row) => v.request_id === `purchase:${recordId}:${m.line_index}`,
        ),
      );
      const first = Math.min(
        ...originals.map((m: Row | undefined) => m?.id ?? Infinity),
      );
      if (
        originals.some((m: Row | undefined) => !m) ||
        w.movements.some(
          (m: Row) =>
            m.id > first && m.kind !== "topup" && (m.amount || m.cost_change),
        ) ||
        w.wallet.balance <
          lines.reduce((n: number, m: Row) => n + m.service_value, 0) ||
        w.wallet.cost_balance <
          lines.reduce((n: number, m: Row) => n + m.total, 0)
      )
        blockers.push(
          "The mobile balance from this invoice has been used or adjusted. This invoice cannot be deleted after that activity.",
        );
    }
    const unpaid = record.total - record.paid;
    if (unpaid > (data.supplier?.balance ?? 0))
      blockers.push(
        "Later supplier payments have already settled part of this bill. This invoice cannot be deleted because it would make the supplier balance negative.",
      );
    if (
      data.payments.reduce((n: number, p: Row) => n + p.amount, 0) !==
        record.paid ||
      data.payments.some((p: Row) => p.kind !== "purchase")
    )
      blockers.push(
        "Payments linked to this invoice need review before it can be deleted.",
      );
    details.push(
      `Permanently delete invoice ${record.invoice} and subtract ${money(record.total)} from total purchases.`,
    );
    if (unpaid) details.push(`Reduce supplier dues by ${money(unpaid)}.`);
    if (record.paid)
      details.push(
        `Reverse the original ${money(record.paid)} payment (${record.payment_method}). Only delete a paid bill if that payment was cancelled or refunded.`,
      );
    if (data.batches.length || data.mobile.length)
      details.push(
        "Remove the unused stock / mobile load received from this invoice.",
      );
    details.push(
      "Existing product entries stay available. Cash and audit history keep a record of the reversal.",
    );
  } else {
    if (record.balance)
      blockers.push(
        `Settle ${money(record.balance)} outstanding ${kind === "customer" ? "customer credit" : "supplier dues"} before deleting this ${kind}.`,
      );
    if (kind === "customer") {
      data.loans = s.all(
        "SELECT l.*,COALESCE((SELECT SUM(amount) FROM loan_repayments r WHERE r.loan_id=l.id),0) AS repaid FROM loans l WHERE l.customer_id=? ORDER BY l.id",
        recordId,
      );
      if (data.loans.some((l: Row) => l.repaid < l.amount))
        blockers.push(
          "This customer has an unpaid linked loan. Settle the loan first.",
        );
    }
    data.bills = s.all(
      `SELECT * FROM ${kind === "customer" ? "sales" : "purchases"} WHERE ${kind}_id=? ORDER BY id`,
      recordId,
    );
    data.payments = s.all(
      `SELECT * FROM payments WHERE ${kind}_id=? ORDER BY id`,
      recordId,
    );
    details.push(
      `Permanently remove ${record.name} from ${kind === "customer" ? "Customers" : "Suppliers"}.`,
    );
    details.push(
      "Past bills and payments keep the original name and amounts. They will no longer link to an active contact.",
    );
  }
  return {
    entity: kind,
    id: recordId,
    label: record.invoice || record.name,
    details,
    blockers: [...new Set(blockers)],
    fingerprint: hash(data),
    can_delete: !blockers.length,
    data,
  };
}

export function deletePreview(s: StoreService, payload: unknown) {
  s.requireAdmin();
  const p = z.object({ entity, id }).strict().parse(payload);
  const { data, ...preview } = state(s, p.entity, p.id);
  return preview;
}

function cleanPurchaseLinks(s: StoreService) {
  // Reservations belong to pending draft lines, not to removed invoices.
  const identities = new Set<string>();
  for (const d of s.all(
    "SELECT d.data FROM purchase_documents d JOIN purchases p ON p.id=d.purchase_id WHERE p.inventory_status='pending'",
  )) {
    for (const item of JSON.parse(d.data).request.items) {
      const p = item.product;
      if (p?.barcode) identities.add(`barcode:${p.barcode}`);
      else if (p?.variant)
        identities.add(
          JSON.stringify([
            p.category_id,
            p.name.toLowerCase(),
            p.variant.toLowerCase(),
            (p.brand || "").trim().toLowerCase(),
          ]),
        );
    }
  }
  for (const link of s.all(
    "SELECT identity FROM purchase_product_links WHERE product_id IS NULL",
  ))
    if (!identities.has(link.identity))
      s.run(
        "DELETE FROM purchase_product_links WHERE identity=?",
        link.identity,
      );
}

export function deleteRecord(s: StoreService, kind: Entity, payload: unknown) {
  s.requireAdmin();
  const p = z
    .object({
      id,
      request_id: z.string().uuid(),
      expected_fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
      confirmation: z.literal("DELETE"),
    })
    .strict()
    .parse(payload);
  return s.db.transaction(() => {
    const fingerprint = hash(p);
    const operation = `${kind}_deleted`;
    const retry = s.one(
      "SELECT fingerprint FROM operation_requests WHERE operation=? AND request_id=?",
      operation,
      p.request_id,
    );
    if (retry) {
      if (retry.fingerprint !== fingerprint)
        throw new Error(
          "This deletion request was already used for different details.",
        );
      return { id: p.id, deleted: true };
    }
    const preview = state(s, kind, p.id);
    if (preview.fingerprint !== p.expected_fingerprint)
      throw new Error(
        "This record changed. Close this dialog and review Delete again.",
      );
    if (!preview.can_delete) throw new Error(preview.blockers.join(" "));
    const { record } = preview.data;
    if (kind === "product") {
      const ids = preview.data.ids as number[];
      const marks = ids.map(() => "?").join(",");
      for (const b of preview.data.batches)
        if (b.remaining) {
          s.move(
            b.product_id,
            b.id,
            -b.remaining,
            "adjustment",
            `Deleted product #${p.id}`,
            "Product permanently deleted",
            -b.cost_remaining,
          );
          s.run(
            "UPDATE product_batches SET remaining=0,cost_remaining=0,status='closed' WHERE id=?",
            b.id,
          );
        }
      s.run(
        `UPDATE sale_items SET product_reference=COALESCE(product_reference,product_id),category_reference=COALESCE(category_reference,(SELECT category_id FROM products WHERE id=product_id)),category_name=COALESCE(NULLIF(category_name,''),(SELECT c.name FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id=product_id),''),unit_name=COALESCE(NULLIF(unit_name,''),(SELECT u.name FROM products p JOIN units u ON u.id=p.unit_id WHERE p.id=product_id),'') WHERE product_id IN (${marks})`,
        ...ids,
      );
      s.run(
        `UPDATE inventory_movements SET product_name=(SELECT name FROM products WHERE id=product_id) WHERE product_id IN (${marks})`,
        ...ids,
      );
      const heldIds = [
        ...new Set((preview.data.held as Row[]).map((r) => r.held_sale_id)),
      ];
      s.run(
        `DELETE FROM held_sale_items WHERE product_id IN (${marks})`,
        ...ids,
      );
      for (const heldId of heldIds)
        s.run(
          "DELETE FROM held_sales WHERE id=? AND NOT EXISTS(SELECT 1 FROM held_sale_items WHERE held_sale_id=?)",
          heldId,
          heldId,
        );
      // Batch matching guards accept detached historical product references.
      for (const table of [
        "product_batches",
        "purchase_items",
        "sale_items",
        "inventory_movements",
        "mobile_purchase_items",
        "purchase_product_links",
      ])
        s.run(
          `UPDATE ${table} SET product_id=NULL WHERE product_id IN (${marks})`,
          ...ids,
        );
      s.run(`DELETE FROM barcodes WHERE product_id IN (${marks})`, ...ids);
      s.run(
        `DELETE FROM product_aliases WHERE product_id IN (${marks}) OR canonical_id IN (${marks})`,
        ...ids,
        ...ids,
      );
      s.run(`DELETE FROM products WHERE id IN (${marks})`, ...ids);
      cleanPurchaseLinks(s);
    } else if (kind === "purchase") {
      s.run("DELETE FROM purchase_items WHERE purchase_id=?", p.id);
      for (const b of preview.data.batches) {
        s.run("DELETE FROM inventory_movements WHERE batch_id=?", b.id);
        s.run("DELETE FROM product_batches WHERE id=?", b.id);
      }
      for (const w of preview.data.wallets) {
        const lines = preview.data.mobile.filter(
          (m: Row) => m.wallet_id === w.wallet.id,
        );
        const amount = lines.reduce(
          (n: number, m: Row) => n + m.service_value,
          0,
        );
        const cost = lines.reduce((n: number, m: Row) => n + m.total, 0);
        s.run(
          "UPDATE mobile_wallets SET balance=balance-?,cost_balance=cost_balance-? WHERE id=?",
          amount,
          cost,
          w.wallet.id,
        );
        s.run(
          "INSERT INTO mobile_wallet_movements(wallet_id,amount,cost_change,kind,reference,note,request_id,fingerprint,user_id) VALUES(?,?,?,'adjustment',?,'Purchase invoice permanently deleted',?,?,?)",
          w.wallet.id,
          -amount,
          -cost,
          record.invoice,
          `delete-purchase:${p.id}:${w.wallet.id}`,
          fingerprint,
          s.user!.id,
        );
      }
      s.run("DELETE FROM mobile_purchase_items WHERE purchase_id=?", p.id);
      if (record.supplier_id)
        s.run(
          "UPDATE suppliers SET balance=balance-? WHERE id=?",
          record.total - record.paid,
          record.supplier_id,
        );
      s.cash(
        record.paid,
        "purchase_deleted",
        record.invoice,
        record.payment_method,
      );
      s.run("DELETE FROM payments WHERE purchase_id=?", p.id);
      s.run("DELETE FROM purchase_documents WHERE purchase_id=?", p.id);
      s.run(
        "INSERT INTO operation_requests(operation,request_id,fingerprint) VALUES('deleted_purchase',?,?)",
        record.request_id,
        fingerprint,
      );
      s.run("DELETE FROM purchases WHERE id=?", p.id);
      cleanPurchaseLinks(s);
    } else {
      const customer = kind === "customer";
      s.run(
        `UPDATE ${customer ? "sales" : "purchases"} SET ${customer ? "customer_name" : "supplier_name"}=?,${kind}_id=NULL WHERE ${kind}_id=?`,
        record.name,
        p.id,
      );
      s.run(
        `UPDATE payments SET party_name=?,${kind}_id=NULL WHERE ${kind}_id=?`,
        record.name,
        p.id,
      );
      for (const table of customer
        ? [
            "held_sales",
            "loans",
            "customer_credit_entries",
            "khata_collections",
          ]
        : ["product_batches"])
        s.run(`UPDATE ${table} SET ${kind}_id=NULL WHERE ${kind}_id=?`, p.id);
      s.run(
        `DELETE FROM ${customer ? "customers" : "suppliers"} WHERE id=?`,
        p.id,
      );
    }
    s.audit(operation, {
      id: p.id,
      label: preview.label,
      effects: preview.details,
    });
    s.run(
      "INSERT INTO operation_requests(operation,request_id,fingerprint) VALUES(?,?,?)",
      operation,
      p.request_id,
      fingerprint,
    );
    return { id: p.id, deleted: true };
  })();
}
