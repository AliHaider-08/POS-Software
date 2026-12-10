import { createHash } from "node:crypto";
import { z } from "zod";
import * as V from "../shared/validation";
import type { StoreService } from "./service";
import type { Row } from "../shared/types";
import {
  mobileNumber,
  validMobileNumber,
  isVariableMobileService,
  defaultMobileWallet,
  mobileServicePrice,
} from "../shared/mobile-services";

export function mobileWallets(s: StoreService) {
  return s.all(
    "SELECT w.id,w.balance,b.name AS provider FROM mobile_wallets w JOIN brands b ON b.id=w.brand_id ORDER BY b.name",
  );
}

/** Create an empty money account; receiving the supplier bill credits it later. */
export function ensureMobileWallet(s: StoreService, walletId?: number | null) {
  s.requireAdmin();
  const selected = walletId
    ? s.one("SELECT id FROM mobile_wallets WHERE id=?", walletId)
    : defaultMobileWallet(mobileWallets(s));
  if (walletId && !selected)
    throw new Error("Mobile balance account not found.");
  if (selected) return Number(selected.id);
  s.run("INSERT OR IGNORE INTO brands(name) VALUES('Mobile Services')");
  const brand = s.one(
    "SELECT id FROM brands WHERE name='Mobile Services' COLLATE NOCASE",
  );
  return Number(
    s.run(
      "INSERT INTO mobile_wallets(brand_id,balance,cost_balance) VALUES(?,0,0)",
      brand.id,
    ).lastInsertRowid,
  );
}

export function receiveMobilePurchase(
  s: StoreService,
  purchase: Row,
  item: {
    product_id: number;
    quantity: number;
    unit_cost: number;
    service_value?: number;
  },
  lineIndex: number,
) {
  const product = s.one("SELECT * FROM products WHERE id=?", item.product_id);
  const amount = V.money.parse(item.service_value);
  const cost = V.money.parse(item.unit_cost);
  const wallet = s.one(
    "SELECT * FROM mobile_wallets WHERE id=?",
    product.mobile_wallet_id,
  );
  if (!wallet || !amount || item.quantity !== 1000)
    throw new Error(
      "Choose a mobile account and enter the load received for this purchase.",
    );
  V.money.parse(wallet.balance + amount);
  V.money.parse(wallet.cost_balance + cost);
  s.run(
    "UPDATE mobile_wallets SET balance=balance+?,cost_balance=cost_balance+? WHERE id=?",
    amount,
    cost,
    wallet.id,
  );
  s.run(
    "INSERT INTO mobile_purchase_items(purchase_id,product_id,wallet_id,line_index,quantity,unit_cost,total,service_value,product_name) VALUES(?,?,?,?,?,?,?,?,?)",
    purchase.id,
    item.product_id,
    wallet.id,
    lineIndex,
    1000,
    cost,
    cost,
    amount,
    product.name,
  );
  const requestId = `purchase:${purchase.id}:${lineIndex}`;
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(item))
    .digest("hex");
  s.run(
    "INSERT INTO mobile_wallet_movements(wallet_id,amount,cost_change,kind,reference,note,request_id,fingerprint,user_id) VALUES(?,?,?,'topup',?,?,?,?,?)",
    wallet.id,
    amount,
    cost,
    purchase.invoice,
    "Supplier purchase added to inventory",
    requestId,
    fingerprint,
    s.user!.id,
  );
  if (product.service_type === "easyload")
    s.run(
      "UPDATE products SET purchase_price=?,selling_price=? WHERE id=?",
      cost,
      amount,
      product.id,
    );
}

export function mobileWalletDetails(s: StoreService) {
  s.requireAdmin();
  return {
    wallets: s.all(
      "SELECT w.id,w.balance,w.cost_balance,b.name AS provider FROM mobile_wallets w JOIN brands b ON b.id=w.brand_id ORDER BY b.name",
    ),
    movements: s.all(`SELECT m.*,b.name AS provider,u.name AS recorded_by
    FROM mobile_wallet_movements m JOIN mobile_wallets w ON w.id=m.wallet_id
    JOIN brands b ON b.id=w.brand_id JOIN users u ON u.id=m.user_id ORDER BY m.id DESC LIMIT 100`),
  };
}

export function recordMobileBalance(
  s: StoreService,
  payload: unknown,
  topup: boolean,
) {
  s.requireAdmin();
  const data = z
    .object({
      wallet_id: V.id.optional(),
      provider: z.string().trim().min(1).max(100).optional(),
      amount: V.money,
      actual_cost: V.money.optional(),
      note: z.string().trim().max(500).default(""),
      request_id: z.string().uuid(),
    })
    .strict()
    .parse(payload);
  if (topup && (!data.wallet_id || data.amount <= 0))
    throw new Error("Choose a wallet and enter an amount greater than zero.");
  if (!topup && !data.provider)
    throw new Error("Enter your provider or distributor name.");
  const actualCost = data.actual_cost ?? data.amount;
  if (!data.amount && actualCost)
    throw new Error("A zero balance must have zero cost.");
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ topup, ...data }))
    .digest("hex");
  return s.db.transaction(() => {
    const existing = s.one(
      "SELECT wallet_id,fingerprint FROM mobile_wallet_movements WHERE request_id=?",
      data.request_id,
    );
    if (existing) {
      if (existing.fingerprint !== fingerprint)
        throw new Error(
          "This balance request was already saved with different details.",
        );
      return existing.wallet_id;
    }
    let walletId = data.wallet_id;
    if (!topup) {
      s.run("INSERT OR IGNORE INTO brands(name) VALUES(?)", data.provider!);
      const brand = s.one(
        "SELECT id FROM brands WHERE name=? COLLATE NOCASE",
        data.provider!,
      );
      if (s.one("SELECT id FROM mobile_wallets WHERE brand_id=?", brand.id))
        throw new Error(
          "This provider already has a wallet. Use Add existing balance instead.",
        );
      walletId = Number(
        s.run(
          "INSERT INTO mobile_wallets(brand_id,balance,cost_balance) VALUES(?,?,?)",
          brand.id,
          data.amount,
          actualCost,
        ).lastInsertRowid,
      );
    } else {
      const wallet = s.one(
        "SELECT balance,cost_balance FROM mobile_wallets WHERE id=?",
        walletId!,
      );
      if (!wallet) throw new Error("Mobile wallet not found.");
      V.money.parse(wallet.balance + data.amount);
      V.money.parse(wallet.cost_balance + actualCost);
      s.run(
        "UPDATE mobile_wallets SET balance=balance+?,cost_balance=cost_balance+? WHERE id=?",
        data.amount,
        actualCost,
        walletId!,
      );
    }
    s.run(
      "INSERT INTO mobile_wallet_movements(wallet_id,amount,cost_change,kind,note,request_id,fingerprint,user_id) VALUES(?,?,?,?,?,?,?,?)",
      walletId!,
      data.amount,
      actualCost,
      topup ? "topup" : "opening",
      data.note,
      data.request_id,
      fingerprint,
      s.user!.id,
    );
    s.audit(topup ? "mobile_balance_added" : "mobile_wallet_created", {
      wallet_id: walletId,
      amount: data.amount,
    });
    return walletId;
  })();
}

export function prepareMobileSale(
  s: StoreService,
  product: Row,
  item: Row,
  wallets: Map<number, Row>,
  canOverride: boolean,
) {
  if (item.quantity !== 1000 || item.sale_unit === "packet")
    throw new Error("Record each mobile service as one transaction.");
  if (item.service_type && item.service_type !== product.service_type)
    throw new Error(
      "This service type has changed. Reopen the service before completing this bill.",
    );
  if (
    item.service_wallet_id &&
    item.service_wallet_id !== product.mobile_wallet_id
  )
    throw new Error(
      "This service provider has changed. Reopen the service before completing this bill.",
    );
  const phone = mobileNumber(item.service_phone || "");
  if (phone && !validMobileNumber(phone))
    throw new Error("Enter a valid customer mobile number for the service.");
  const debit = V.money.parse(item.service_value || 0);
  if (!debit || !item.unit_price)
    throw new Error(
      "Enter a service amount and customer price greater than zero.",
    );
  if (
    !canOverride &&
    isVariableMobileService(product) &&
    item.unit_price !== mobileServicePrice(product, debit)
  )
    throw new Error("Changing the service customer price requires permission.");
  if (
    !canOverride &&
    !isVariableMobileService(product) &&
    debit !== product.service_debit
  )
    throw new Error("Changing the package provider debit requires permission.");
  const wallet =
    wallets.get(product.mobile_wallet_id) ||
    s.one("SELECT * FROM mobile_wallets WHERE id=?", product.mobile_wallet_id);
  if (!wallet || debit > wallet.balance)
    throw new Error(
      `Insufficient easyload balance for ${product.brand || product.name}.`,
    );
  const cost = V.prorate(wallet.cost_balance, debit, wallet.balance);
  wallets.set(wallet.id, {
    ...wallet,
    balance: wallet.balance - debit,
    cost_balance: wallet.cost_balance - cost,
  });
  return {
    cost,
    mobile_wallet_id: wallet.id,
    service_type: product.service_type,
    service_phone: phone,
    service_value: debit,
    service_reference: item.service_reference || "",
  };
}

/** Apply a balance correction and a load purchase without double-crediting retries. */
export function configureProductMobileBalance(
  s: StoreService,
  payload: {
    mobile_wallet_id?: number | null;
    mobile_balance?: number;
    mobile_balance_expected?: number;
    mobile_balance_request_id?: string;
    mobile_purchase?: {
      purchase_price: number;
      selling_price?: number;
      bonus?: number;
    };
  },
) {
  s.requireAdmin();
  if (
    payload.mobile_balance === undefined ||
    !payload.mobile_balance_request_id ||
    payload.mobile_balance_expected === undefined
  )
    throw new Error(
      "Enter the total available mobile balance and reload the product form if needed.",
    );
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex");
  const requestId = `product-balance:${payload.mobile_balance_request_id}`;
  const existing = s.one(
    "SELECT wallet_id,fingerprint FROM mobile_wallet_movements WHERE request_id=?",
    requestId,
  );
  if (existing) {
    if (existing.fingerprint !== fingerprint)
      throw new Error(
        "This balance update was already saved with different details. Reopen the product form.",
      );
    return existing.wallet_id as number;
  }
  let selected = payload.mobile_wallet_id
    ? s.one(
        "SELECT id FROM mobile_wallets WHERE id=?",
        payload.mobile_wallet_id,
      )
    : defaultMobileWallet(mobileWallets(s));
  if (payload.mobile_wallet_id && !selected)
    throw new Error("Mobile balance account not found.");
  if (!selected) {
    if (payload.mobile_balance_expected !== 0)
      throw new Error("Mobile balance changed. Reopen the product form.");
    s.run("INSERT OR IGNORE INTO brands(name) VALUES('Mobile Services')");
    const brand = s.one(
      "SELECT id FROM brands WHERE name='Mobile Services' COLLATE NOCASE",
    );
    const id = Number(
      s.run(
        "INSERT INTO mobile_wallets(brand_id,balance,cost_balance) VALUES(?,0,0)",
        brand.id,
      ).lastInsertRowid,
    );
    selected = { id };
  }
  const wallet = s.one(
    "SELECT balance,cost_balance FROM mobile_wallets WHERE id=?",
    selected.id,
  );
  if (wallet.balance !== payload.mobile_balance_expected)
    throw new Error(
      "Mobile balance changed after this form opened. Reopen the product form to use the latest balance.",
    );
  const delta = payload.mobile_balance - wallet.balance;
  const costDelta =
    delta < 0 ? -V.prorate(wallet.cost_balance, -delta, wallet.balance) : delta;
  const purchasePrice = payload.mobile_purchase?.purchase_price ?? 0;
  const bonus = payload.mobile_purchase?.bonus ?? 0;
  const received = V.money.parse(
    payload.mobile_purchase?.selling_price ?? purchasePrice + bonus,
  );
  if (purchasePrice > 0 && received === 0)
    throw new Error(
      "Enter a selling price greater than zero for this load purchase.",
    );
  const purchaseNote = `Purchase price: PKR ${(purchasePrice / 100).toFixed(2)}; Selling price: PKR ${(received / 100).toFixed(2)}`;
  const totalBalance = V.money.parse(payload.mobile_balance + received);
  const purchaseOnly = delta === 0 && received > 0;
  V.money.parse(wallet.cost_balance + costDelta + purchasePrice);
  s.run(
    "UPDATE mobile_wallets SET balance=?,cost_balance=cost_balance+? WHERE id=?",
    totalBalance,
    costDelta + purchasePrice,
    selected.id,
  );
  s.run(
    "INSERT INTO mobile_wallet_movements(wallet_id,amount,cost_change,kind,note,request_id,fingerprint,user_id) VALUES(?,?,?,?,?,?,?,?)",
    selected.id,
    purchaseOnly ? received : delta,
    purchaseOnly ? purchasePrice : costDelta,
    purchaseOnly ? "topup" : "adjustment",
    purchaseOnly
      ? purchaseNote
      : `Total balance entered in product: ${payload.mobile_balance / 100}`,
    requestId,
    fingerprint,
    s.user!.id,
  );
  if (received > 0 && !purchaseOnly)
    s.run(
      "INSERT INTO mobile_wallet_movements(wallet_id,amount,cost_change,kind,note,request_id,fingerprint,user_id) VALUES(?,?,?,'topup',?,?,?,?)",
      selected.id,
      received,
      purchasePrice,
      purchaseNote,
      `product-purchase:${payload.mobile_balance_request_id}`,
      fingerprint,
      s.user!.id,
    );
  s.audit("mobile_balance_set_from_product", {
    wallet_id: selected.id,
    total: totalBalance,
    change: delta,
    purchase_price: purchasePrice,
    selling_price: received,
  });
  return selected.id as number;
}

export function consumeMobileBalance(
  s: StoreService,
  item: Row,
  itemId: number,
  invoice: string,
  fingerprint: string,
) {
  s.run(
    "UPDATE mobile_wallets SET balance=balance-?,cost_balance=cost_balance-? WHERE id=?",
    item.service_value,
    item.cost,
    item.mobile_wallet_id,
  );
  s.run(
    "INSERT INTO mobile_wallet_movements(wallet_id,amount,cost_change,kind,reference,note,sale_item_id,request_id,fingerprint,user_id) VALUES(?,?,?,'sale',?,?,?,?,?,?)",
    item.mobile_wallet_id,
    -item.service_value,
    -item.cost,
    invoice,
    `${item.service_phone}${item.service_reference ? " · " + item.service_reference : ""}`,
    itemId,
    `sale:${itemId}`,
    fingerprint,
    s.user!.id,
  );
}

export function refundMobileBalance(
  s: StoreService,
  original: Row,
  quantity: number,
  cost: number,
  returnItemId: number,
  invoice: string,
) {
  const amount = V.prorate(original.service_value, quantity, original.quantity);
  const wallet = s.one(
    "SELECT balance,cost_balance FROM mobile_wallets WHERE id=?",
    original.mobile_wallet_id,
  );
  if (!wallet) throw new Error("The original service wallet is unavailable.");
  V.money.parse(wallet.balance + amount);
  V.money.parse(wallet.cost_balance + cost);
  s.run(
    "UPDATE mobile_wallets SET balance=balance+?,cost_balance=cost_balance+? WHERE id=?",
    amount,
    cost,
    original.mobile_wallet_id,
  );
  s.run(
    "INSERT INTO mobile_wallet_movements(wallet_id,amount,cost_change,kind,reference,note,sale_item_id,return_item_id,request_id,fingerprint,user_id) VALUES(?,?,?,'refund',?,?,?,?,?,?,?)",
    original.mobile_wallet_id,
    amount,
    cost,
    invoice,
    original.service_phone,
    original.id,
    returnItemId,
    `refund:${returnItemId}`,
    invoice,
    s.user!.id,
  );
}
