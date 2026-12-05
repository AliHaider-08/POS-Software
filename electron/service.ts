import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  AuthenticationAttempts,
  dummyPasswordHash,
  hashPassword,
  needsPasswordUpgrade,
  verifyPassword,
} from "./security";
export { hashPassword, verifyPassword } from "./security";
import { z } from "zod";
import * as V from "../shared/validation";
import type { Row, User } from "../shared/types";
import type { DB } from "./database";
import { CASHIER_ACTIONS } from "../shared/access";
import { categorySubtypeDefaults } from "../shared/subtypes";
import { categoryBrandDefaults } from "../shared/brands";
import { isChickenCategory, isWeighedChicken } from "../shared/chicken";
import {
  khataSummary,
  khataDetail,
  recordKhataEntry,
  collectKhata,
  linkLoan,
  tradeAvailableOn,
} from "./khata";

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export class StoreService {
  user: User | null = null;
  private failures: AuthenticationAttempts;
  private sessionStartedAt = 0;
  private lastActivityAt = 0;
  private sessionPasswordHash = "";
  private financeAccess: {
    token: string;
    userId: number;
    expiresAt: number;
    passwordHash: string;
  } | null = null;
  constructor(public db: DB) {
    this.failures = new AuthenticationAttempts(() => this.db);
  }
  lockSession(reason = "manual") {
    const userId = this.user?.id;
    this.user = null;
    this.financeAccess = null;
    this.sessionPasswordHash = "";
    if (userId) {
      try {
        this.run(
          "INSERT INTO audit_logs(user_id,action,details) VALUES(?,'session_locked',?)",
          userId,
          JSON.stringify({ reason }),
        );
      } catch {
        /* A disk or audit failure must never prevent the workspace from locking. */
      }
    }
  }
  all(sql: string, ...args: any[]): Row[] {
    return this.db.prepare(sql).all(...args) as Row[];
  }
  one(sql: string, ...args: any[]): Row {
    return this.db.prepare(sql).get(...args) as Row;
  }
  run(sql: string, ...args: any[]) {
    return this.db.prepare(sql).run(...args);
  }
  audit(action: string, details: unknown) {
    this.run(
      "INSERT INTO audit_logs(user_id,action,details) VALUES(?,?,?)",
      this.user?.id ?? null,
      action,
      JSON.stringify(details),
    );
  }
  settings(): Row {
    return {
      scanner_suffix: "enter",
      receipt_direct_print: false,
      ...Object.fromEntries(
        this.all(
          "SELECT * FROM settings WHERE key <> 'finance_password_hash'",
        ).map((r) => [r.key, JSON.parse(r.value)]),
      ),
    };
  }
  requireAdmin() {
    this.requireUser();
    if (this.user?.role !== "admin")
      throw new Error("Administrator permission required.");
  }
  requireOperation(action: string) {
    this.requireUser();
    if (this.user!.role === "cashier" && !CASHIER_ACTIONS.has(action))
      throw new Error(
        "Administrator permission required. Cashier accounts can use POS only.",
      );
  }
  requireUser() {
    if (!this.user) throw new Error("Please sign in.");
    const row = this.one(
      "SELECT u.active,u.password_hash,r.name AS role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=?",
      this.user.id,
    );
    if (!row?.active) {
      this.lockSession("account_disabled");
      throw new Error("Account disabled.");
    }
    if (
      row.password_hash !== this.sessionPasswordHash ||
      Date.now() - this.lastActivityAt >= 15 * 60_000 ||
      Date.now() - this.sessionStartedAt >= 8 * 60 * 60_000
    ) {
      this.lockSession("expired_or_credentials_changed");
      throw new Error("Session expired. Please sign in again.");
    }
    this.user.role = row.role;
  }
  cash(amount: number, type: string, reference: string, method = "Cash") {
    if (!amount || method !== "Cash") return;
    const session = this.one(
      "SELECT * FROM cash_sessions WHERE closed_at IS NULL",
    );
    if (!session)
      throw new Error(
        "Open the cash register before recording a cash transaction.",
      );
    this.run(
      "INSERT INTO cash_movements(session_id,amount,type,reference,user_id) VALUES(?,?,?,?,?)",
      session.id,
      amount,
      type,
      reference,
      this.user!.id,
    );
  }
  method(method: string) {
    if (!(this.settings().payment_methods as string[]).includes(method))
      throw new Error("Select a configured payment method.");
  }
  invoice(prefix: string, table: "sales" | "purchases" | "sale_returns") {
    const next = this.one(`SELECT COALESCE(MAX(id),0)+1 AS n FROM ${table}`).n;
    return `${prefix}-${today().replaceAll("-", "")}-${String(next).padStart(6, "0")}`;
  }
  move(
    product: number,
    batch: number,
    qty: number,
    type: string,
    ref: string,
    note = "",
    costChange = 0,
  ) {
    this.run(
      "INSERT INTO inventory_movements(product_id,batch_id,quantity,type,reference,note,user_id,cost_change) VALUES(?,?,?,?,?,?,?,?)",
      product,
      batch,
      qty,
      type,
      ref,
      note,
      this.user!.id,
      costChange,
    );
  }
  status() {
    if (this.user) {
      try {
        this.requireUser();
      } catch {
        /* The sign-in screen receives a locked session. */
      }
    }
    return {
      initialized: !!this.one("SELECT id FROM users LIMIT 1"),
      user: this.user,
    };
  }
  setup(payload: unknown) {
    const data = V.account.parse(payload);
    return this.db.transaction(() => {
      if (this.status().initialized)
        throw new Error("Administrator already configured.");
      this.run(
        "INSERT INTO users(username,name,password_hash,role_id) VALUES(?,?,?,1)",
        data.username,
        data.name,
        hashPassword(data.password),
      );
      this.audit("setup", { username: data.username });
      return this.login(data);
    })();
  }
  login(payload: unknown) {
    const data = V.credentials.parse(payload);
    const row = this.one(
      "SELECT u.*,r.name AS role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.username=? COLLATE NOCASE",
      data.username,
    );
    const key = `account:${row?.id ?? "unknown"}`;
    const attempt = this.failures.get(key);
    this.user = null;
    this.financeAccess = null;
    if (attempt && attempt.until > Date.now())
      throw new Error(
        "Incorrect username or password, or sign-in temporarily locked. Try again later.",
      );
    const validPassword = verifyPassword(
      data.password,
      row?.password_hash || dummyPasswordHash,
    );
    if (!row?.active || !validPassword) {
      const count = (attempt?.count || 0) + 1;
      this.failures.set(key, {
        count,
        until: count >= 5 ? Date.now() + 60_000 : 0,
      });
      this.audit("login_failed", { username: data.username });
      throw new Error(
        "Incorrect username or password, or sign-in temporarily locked. Try again later.",
      );
    }
    this.failures.delete(key);
    this.financeAccess = null;
    if (needsPasswordUpgrade(row.password_hash)) {
      row.password_hash = hashPassword(data.password);
      this.run(
        "UPDATE users SET password_hash=? WHERE id=?",
        row.password_hash,
        row.id,
      );
    }
    this.sessionPasswordHash = row.password_hash;
    this.sessionStartedAt = this.lastActivityAt = Date.now();
    this.user = {
      id: row.id,
      username: row.username,
      name: row.name,
      role: row.role,
    };
    this.audit("login", {});
    return this.user;
  }
  products() {
    return this.all(
      `SELECT p.*,c.name AS category,u.name AS unit,COALESCE(br.name,'') AS brand,COALESCE(f.name,'') AS family_name,COALESCE((SELECT code FROM barcodes WHERE product_id=p.id LIMIT 1),'') AS barcode,COALESCE((SELECT SUM(remaining) FROM product_batches b WHERE b.product_id=p.id AND b.status='available'),0) AS stock,COALESCE((SELECT SUM(remaining) FROM product_batches b WHERE b.product_id=p.id AND b.status='available' AND (b.expiry_date IS NULL OR b.expiry_date>=date('now','localtime'))),0) AS sellable_stock,(SELECT MIN(expiry_date) FROM product_batches b WHERE b.product_id=p.id AND b.status='available' AND b.remaining>0) AS next_expiry FROM products p JOIN categories c ON c.id=p.category_id JOIN units u ON u.id=p.unit_id LEFT JOIN brands br ON br.id=p.brand_id LEFT JOIN product_families f ON f.id=p.family_id ORDER BY p.name`,
    );
  }
  saveProduct(payload: unknown) {
    this.requireAdmin();
    const p = V.product.parse(payload);
    const variantProvided =
      typeof payload === "object" &&
      payload !== null &&
      Object.hasOwn(payload, "variant");
    const barcodeProvided =
      typeof payload === "object" &&
      payload !== null &&
      Object.hasOwn(payload, "barcode");
    return this.db.transaction(() => {
      const opening = p.opening_stock;
      if (opening && p.id)
        throw new Error(
          "Opening stock can only be entered when adding a new product. Receive further stock through a purchase invoice.",
        );
      if (opening) {
        const existing = this.one(
          "SELECT product_id FROM inventory_movements WHERE type='opening' AND reference=? LIMIT 1",
          opening.request_id,
        );
        if (existing) return existing.product_id;
        if (p.expiry_tracking && !opening.expiry_date)
          throw new Error(`Expiry date required for ${p.name}.`);
        if (opening.expiry_date && opening.expiry_date < today())
          throw new Error("Opening stock expiry cannot be before today.");
        if (opening.expiry_date) p.expiry_tracking = true;
      }
      const category = this.one(
        "SELECT name FROM categories WHERE id=?",
        p.category_id,
      );
      const unit = this.one("SELECT name FROM units WHERE id=?", p.unit_id);
      if (isChickenCategory(category?.name || "") && unit?.name !== "Kilogram")
        throw new Error(
          "Chicken products must use Kilogram as their selling unit.",
        );
      if (opening?.total_cost !== undefined) {
        if (!isWeighedChicken(category?.name || "", unit?.name || ""))
          throw new Error(
            "Total opening purchase cost entry requires a Chicken product sold by Kilogram.",
          );
        p.purchase_price = V.money.parse(
          V.prorate(opening.total_cost, 1000, opening.quantity),
        );
      }
      const existingProduct = p.id
        ? this.one(
            "SELECT p.*,f.name AS family_name FROM products p LEFT JOIN product_families f ON f.id=p.family_id WHERE p.id=?",
            p.id,
          )
        : null;
      if (p.id && !existingProduct) throw new Error("Product not found.");
      if (p.barcode) {
        const duplicate = this.one(
          "SELECT p.name FROM barcodes b JOIN products p ON p.id=b.product_id WHERE b.code=? AND b.product_id<>?",
          p.barcode,
          p.id || 0,
        );
        if (duplicate)
          throw new Error(
            `This barcode is already assigned to ${duplicate.name}. Use a different barcode.`,
          );
      }
      if (existingProduct?.family_id && !variantProvided) {
        p.variant = existingProduct.variant;
        if (p.name === existingProduct.name)
          p.name = existingProduct.family_name;
      }
      let familyId: number | null = null;
      let displayName = p.name;
      if (p.variant) {
        this.run(
          "INSERT OR IGNORE INTO product_families(name,category_id) VALUES(?,?)",
          p.name,
          p.category_id,
        );
        const family = this.one(
          "SELECT id,name FROM product_families WHERE category_id=? AND name=? COLLATE NOCASE",
          p.category_id,
          p.name,
        );
        familyId = family.id;
        displayName = `${family.name} · ${p.variant}`;
        if (displayName.length > 200)
          throw new Error(
            "Product name and subtype together must be 200 characters or fewer.",
          );
        if (
          this.one(
            "SELECT id FROM products WHERE family_id=? AND variant=? COLLATE NOCASE AND id<>?",
            familyId,
            p.variant,
            p.id || 0,
          )
        )
          throw new Error(
            "This product subtype already exists in this category. Edit its existing entry instead.",
          );
      }
      let brandId: number | null = null;
      if (p.brand) {
        this.run("INSERT OR IGNORE INTO brands(name) VALUES(?)", p.brand);
        brandId = this.one(
          "SELECT id FROM brands WHERE name=? COLLATE NOCASE",
          p.brand,
        ).id;
      }
      const values = [
        displayName,
        p.category_id,
        brandId,
        p.unit_id,
        p.purchase_price,
        p.selling_price,
        p.min_stock,
        Number(p.expiry_tracking),
        p.description,
        Number(p.active),
        familyId,
        p.variant,
      ];
      let productId = p.id;
      if (productId) {
        const existing = this.one(
          "SELECT unit_id FROM products WHERE id=?",
          productId,
        );
        if (!existing) throw new Error("Product not found.");
        if (
          existing.unit_id !== p.unit_id &&
          this.one(
            "SELECT 1 FROM product_batches WHERE product_id=? LIMIT 1",
            productId,
          )
        )
          throw new Error(
            "A product with stock history must keep its selling unit. Create a separate product for a different unit.",
          );
        this.run(
          "UPDATE products SET name=?,category_id=?,brand_id=?,unit_id=?,purchase_price=?,selling_price=?,min_stock=?,expiry_tracking=?,description=?,active=?,family_id=?,variant=? WHERE id=?",
          ...values,
          productId,
        );
      } else
        productId = Number(
          this.run(
            "INSERT INTO products(name,category_id,brand_id,unit_id,purchase_price,selling_price,min_stock,expiry_tracking,description,active,family_id,variant) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
            ...values,
          ).lastInsertRowid,
        );
      if (!p.id || barcodeProvided) {
        this.run("DELETE FROM barcodes WHERE product_id=?", productId);
        if (p.barcode)
          this.run(
            "INSERT INTO barcodes(product_id,code) VALUES(?,?)",
            productId,
            p.barcode,
          );
      }
      if (opening) {
        const cost =
          opening.total_cost ?? V.rounded(p.purchase_price, opening.quantity);
        const batch = Number(
          this.run(
            "INSERT INTO product_batches(product_id,batch_number,purchase_date,expiry_date,received,remaining,unit_cost,cost_remaining) VALUES(?,?,?,?,?,?,?,?)",
            productId,
            `OPEN-${opening.request_id}`,
            today(),
            opening.expiry_date,
            opening.quantity,
            opening.quantity,
            p.purchase_price,
            cost,
          ).lastInsertRowid,
        );
        this.move(
          productId,
          batch,
          opening.quantity,
          "opening",
          opening.request_id,
          "Opening stock entered when the product was added",
          cost,
        );
        this.audit("opening_stock_added", {
          product_id: productId,
          batch_id: batch,
          quantity: opening.quantity,
          expiry_date: opening.expiry_date,
          unit_cost: p.purchase_price,
        });
      }
      this.audit("product_saved", { id: productId });
      return productId;
    })();
  }
  completePurchase(payload: unknown) {
    this.requireAdmin();
    const p = V.purchase.parse(payload);
    return this.db.transaction(() => {
      const existing = this.one(
        "SELECT id FROM purchases WHERE request_id=?",
        p.request_id,
      );
      if (existing) return existing.id;
      this.method(p.payment_method);
      if (!this.one("SELECT id FROM suppliers WHERE id=?", p.supplier_id))
        throw new Error("Supplier not found.");
      if (p.date > today())
        throw new Error("Purchase date cannot be in the future.");
      let total = 0;
      for (const item of p.items) {
        const product = this.one(
          "SELECT p.*,c.name AS category,u.name AS unit FROM products p JOIN categories c ON c.id=p.category_id JOIN units u ON u.id=p.unit_id WHERE p.id=? AND p.active=1",
          item.product_id,
        );
        if (!product) throw new Error("Product unavailable.");
        if (isChickenCategory(product.category) && product.unit !== "Kilogram")
          throw new Error(
            "Chicken purchases require a product sold by Kilogram.",
          );
        if (product.expiry_tracking && !item.expiry_date)
          throw new Error(`Expiry date required for ${product.name}.`);
        if (item.expiry_date && item.expiry_date < p.date)
          throw new Error("Expiry cannot precede purchase date.");
        if (item.total_cost !== undefined) {
          if (!isWeighedChicken(product.category, product.unit))
            throw new Error(
              "Total purchase cost entry requires a Chicken product sold by Kilogram.",
            );
          item.unit_cost = V.money.parse(
            V.prorate(item.total_cost, 1000, item.quantity),
          );
        }
        total += item.total_cost ?? V.rounded(item.unit_cost, item.quantity);
      }
      if (p.paid > total)
        throw new Error("Paid amount exceeds purchase total.");
      const invoice = this.invoice("PUR", "purchases");
      const purchaseId = Number(
        this.run(
          "INSERT INTO purchases(invoice,supplier_id,date,total,paid,reference,payment_method,user_id,request_id) VALUES(?,?,?,?,?,?,?,?,?)",
          invoice,
          p.supplier_id,
          p.date,
          total,
          p.paid,
          p.reference,
          p.payment_method,
          this.user!.id,
          p.request_id,
        ).lastInsertRowid,
      );
      for (const [index, item] of p.items.entries()) {
        const lineTotal =
          item.total_cost ?? V.rounded(item.unit_cost, item.quantity);
        const batch = Number(
          this.run(
            "INSERT INTO product_batches(product_id,purchase_id,batch_number,purchase_date,expiry_date,received,remaining,unit_cost,supplier_id,cost_remaining) VALUES(?,?,?,?,?,?,?,?,?,?)",
            item.product_id,
            purchaseId,
            item.batch_number || `${invoice}-${index + 1}`,
            p.date,
            item.expiry_date,
            item.quantity,
            item.quantity,
            item.unit_cost,
            p.supplier_id,
            lineTotal,
          ).lastInsertRowid,
        );
        this.run(
          "INSERT INTO purchase_items(purchase_id,product_id,batch_id,quantity,unit_cost,total) VALUES(?,?,?,?,?,?)",
          purchaseId,
          item.product_id,
          batch,
          item.quantity,
          item.unit_cost,
          lineTotal,
        );
        this.run(
          "UPDATE products SET purchase_price=? WHERE id=?",
          item.unit_cost,
          item.product_id,
        );
        this.move(
          item.product_id,
          batch,
          item.quantity,
          "purchase",
          invoice,
          "",
          lineTotal,
        );
      }
      this.run(
        "UPDATE suppliers SET balance=balance+? WHERE id=?",
        total - p.paid,
        p.supplier_id,
      );
      if (p.paid)
        this.run(
          "INSERT INTO payments(kind,supplier_id,purchase_id,amount,payment_method,user_id) VALUES('purchase',?,?,?,?,?)",
          p.supplier_id,
          purchaseId,
          p.paid,
          p.payment_method,
          this.user!.id,
        );
      this.cash(-p.paid, "purchase", invoice, p.payment_method);
      this.audit("purchase_completed", { id: purchaseId, total });
      return purchaseId;
    })();
  }
  completeSale(payload: unknown) {
    const p = V.sale.parse(payload);
    return this.db.transaction(() => {
      const existing = this.one(
        "SELECT id,user_id FROM sales WHERE request_id=?",
        p.request_id,
      );
      if (existing) {
        if (this.user!.role !== "admin" && existing.user_id !== this.user!.id)
          throw new Error("This sale belongs to another cashier.");
        return this.saleDetail(existing.id);
      }
      const settings = this.settings();
      this.method(p.payment_method);
      const productIds = new Set<number>();
      const computed = p.items.map((item) => {
        if (productIds.has(item.product_id))
          throw new Error("Combine duplicate product lines.");
        productIds.add(item.product_id);
        const product = this.one(
          "SELECT * FROM products WHERE id=? AND active=1",
          item.product_id,
        );
        if (!product) throw new Error("Product unavailable.");
        if (
          this.user!.role !== "admin" &&
          item.unit_price !== product.selling_price &&
          !settings.allow_cashier_price
        )
          throw new Error("Price override requires permission.");
        if (
          this.user!.role !== "admin" &&
          (item.discount || p.discount) &&
          !settings.allow_cashier_discount
        )
          throw new Error("Discount requires permission.");
        const amount = V.rounded(item.unit_price, item.quantity);
        if (item.discount > amount)
          throw new Error("Item discount exceeds amount.");
        const batches = this.all(
          "SELECT * FROM product_batches WHERE product_id=? AND status='available' AND remaining>0 AND (expiry_date IS NULL OR expiry_date>=?) ORDER BY expiry_date IS NULL,expiry_date,purchase_date,id",
          item.product_id,
          today(),
        );
        let needed = item.quantity;
        let cost = 0;
        const allocated: Row[] = [];
        for (const batch of batches) {
          const qty = Math.min(batch.remaining, needed);
          if (qty) {
            const c = V.prorate(batch.cost_remaining, qty, batch.remaining);
            allocated.push({ batch_id: batch.id, quantity: qty, cost: c });
            cost += c;
            needed -= qty;
          }
          if (!needed) break;
        }
        if (needed)
          throw new Error(
            `Insufficient eligible stock for ${product.name}. Expired or quarantined stock cannot be sold.`,
          );
        return {
          ...item,
          product_name: product.name,
          total: amount - item.discount,
          cost,
          allocated,
        };
      });
      const subtotal = computed.reduce((s, i) => s + i.total, 0);
      if (p.discount > subtotal)
        throw new Error("Invoice discount exceeds subtotal.");
      const total = subtotal - p.discount;
      const paid = Math.min(total, p.received);
      if (
        p.customer_id &&
        !this.one("SELECT id FROM customers WHERE id=?", p.customer_id)
      )
        throw new Error("Customer not found.");
      if (paid < total) {
        if (!p.customer_id)
          throw new Error("Select a registered customer for a credit sale.");
        if (this.user!.role !== "admin" && !settings.allow_cashier_credit)
          throw new Error("Credit sale requires permission.");
      }
      if (p.received > total && p.payment_method !== "Cash")
        throw new Error("Non-cash payments must not exceed the total.");
      const invoice = this.invoice("SAL", "sales");
      const cost = computed.reduce((s, i) => s + i.cost, 0);
      const saleId = Number(
        this.run(
          "INSERT INTO sales(invoice,customer_id,user_id,subtotal,discount,total,cost,paid,payment_method,request_id) VALUES(?,?,?,?,?,?,?,?,?,?)",
          invoice,
          p.customer_id,
          this.user!.id,
          subtotal,
          p.discount,
          total,
          cost,
          paid,
          p.payment_method,
          p.request_id,
        ).lastInsertRowid,
      );
      let assignedDiscount = 0;
      computed.forEach((item, index) => {
        const share =
          index === computed.length - 1
            ? p.discount - assignedDiscount
            : Number(
                (BigInt(p.discount) * BigInt(item.total)) /
                  BigInt(subtotal || 1),
              );
        assignedDiscount += share;
        const itemId = Number(
          this.run(
            "INSERT INTO sale_items(sale_id,product_id,product_name,quantity,unit_price,discount,total,cost) VALUES(?,?,?,?,?,?,?,?)",
            saleId,
            item.product_id,
            item.product_name,
            item.quantity,
            item.unit_price,
            item.discount + share,
            item.total - share,
            item.cost,
          ).lastInsertRowid,
        );
        for (const allocation of item.allocated) {
          this.run(
            "UPDATE product_batches SET remaining=remaining-?,cost_remaining=cost_remaining-? WHERE id=?",
            allocation.quantity,
            allocation.cost,
            allocation.batch_id,
          );
          this.run(
            "INSERT INTO sale_allocations(sale_item_id,batch_id,quantity,cost) VALUES(?,?,?,?)",
            itemId,
            allocation.batch_id,
            allocation.quantity,
            allocation.cost,
          );
          this.move(
            item.product_id,
            allocation.batch_id,
            -allocation.quantity,
            "sale",
            invoice,
            "",
            -allocation.cost,
          );
        }
      });
      if (p.customer_id)
        this.run(
          "UPDATE customers SET balance=balance+? WHERE id=?",
          total - paid,
          p.customer_id,
        );
      if (paid)
        this.run(
          "INSERT INTO payments(kind,customer_id,sale_id,amount,payment_method,user_id) VALUES('sale',?,?,?,?,?)",
          p.customer_id,
          saleId,
          paid,
          p.payment_method,
          this.user!.id,
        );
      this.run(
        "UPDATE sales SET received=?,change_due=? WHERE id=?",
        p.received,
        Math.max(0, p.received - total),
        saleId,
      );
      this.cash(paid, "sale", invoice, p.payment_method);
      if (p.held_id) {
        if (
          !this.run(
            "DELETE FROM held_sales WHERE id=? AND user_id=?",
            p.held_id,
            this.user!.id,
          ).changes
        )
          throw new Error(
            "Held bill is unavailable or belongs to another cashier.",
          );
      }
      this.audit("sale_completed", { id: saleId, total, cost });
      return this.saleDetail(saleId);
    })();
  }
  saleDetail(id: number): Row {
    const sale = this.one(
      "SELECT s.*,u.name AS cashier,u.username AS cashier_username,c.name AS customer FROM sales s JOIN users u ON u.id=s.user_id LEFT JOIN customers c ON c.id=s.customer_id WHERE s.id=?",
      id,
    );
    if (!sale) throw new Error("Invoice not found.");
    return {
      ...sale,
      items: this.all(
        "SELECT i.*,u.name AS unit FROM sale_items i JOIN products p ON p.id=i.product_id JOIN units u ON u.id=p.unit_id WHERE i.sale_id=?",
        id,
      ),
      returns: this.all("SELECT * FROM sale_returns WHERE sale_id=?", id),
      settings: this.settings(),
    };
  }
  visibleSale(sale: Row): Row {
    if (this.user?.role === "admin") return sale;
    const { cost, ...publicSale } = sale;
    if (sale.items)
      publicSale.items = sale.items.map(({ cost, ...item }: Row) => item);
    if (sale.returns)
      publicSale.returns = sale.returns.map((row: Row) =>
        this.visibleSale(row),
      );
    if (sale.settings)
      publicSale.settings = Object.fromEntries(
        Object.entries(sale.settings).filter(
          ([key]) => !key.includes("backup"),
        ),
      );
    return publicSale;
  }
  completeReturn(payload: unknown) {
    this.requireAdmin();
    const p = V.returns.parse(payload);
    return this.db.transaction(() => {
      this.method(p.payment_method);
      const sale = this.saleDetail(p.sale_id);
      const unique = new Set<number>();
      let total = 0;
      let totalCost = 0;
      const lines = p.items.map((item) => {
        if (unique.has(item.sale_item_id))
          throw new Error("Duplicate return line.");
        unique.add(item.sale_item_id);
        const original = sale.items.find(
          (i: Row) => i.id === item.sale_item_id,
        );
        if (!original || item.quantity > original.quantity - original.returned)
          throw new Error("Return quantity exceeds unreturned quantity.");
        const cumulative = original.returned + item.quantity;
        const refund =
          V.prorate(original.total, cumulative, original.quantity) -
          V.prorate(original.total, original.returned, original.quantity);
        const cost =
          V.prorate(original.cost, cumulative, original.quantity) -
          V.prorate(original.cost, original.returned, original.quantity);
        total += refund;
        totalCost += cost;
        return { ...item, original, refund, cost };
      });
      const previous = this.one(
        "SELECT COALESCE(SUM(total),0) AS total FROM sale_returns WHERE sale_id=?",
        sale.id,
      ).total;
      const creditRefund = Math.min(
        total,
        Math.max(0, sale.total - sale.paid - previous),
        sale.customer_id
          ? this.one(
              "SELECT balance FROM customers WHERE id=?",
              sale.customer_id,
            ).balance
          : 0,
      );
      const cashRefund = total - creditRefund;
      const invoice = this.invoice("RET", "sale_returns");
      const returnId = Number(
        this.run(
          "INSERT INTO sale_returns(invoice,sale_id,total,cost,cash_refund,credit_refund,payment_method,reason,user_id) VALUES(?,?,?,?,?,?,?,?,?)",
          invoice,
          sale.id,
          total,
          totalCost,
          cashRefund,
          creditRefund,
          p.payment_method,
          p.reason,
          this.user!.id,
        ).lastInsertRowid,
      );
      for (const line of lines) {
        const original = line.original;
        const expired = this.one(
          "SELECT COUNT(*) AS n FROM sale_allocations a JOIN product_batches b ON b.id=a.batch_id WHERE a.sale_item_id=? AND b.expiry_date<?",
          original.id,
          today(),
        ).n;
        if (line.restock && expired)
          throw new Error("Expired returns must remain quarantined.");
        const batch = Number(
          this.run(
            "INSERT INTO product_batches(product_id,batch_number,purchase_date,expiry_date,received,remaining,unit_cost,status,cost_remaining) VALUES(?,?,?,?,?,?,?,?,?)",
            original.product_id,
            invoice,
            today(),
            this.one(
              "SELECT MIN(b.expiry_date) AS expiry FROM sale_allocations a JOIN product_batches b ON b.id=a.batch_id WHERE a.sale_item_id=?",
              original.id,
            ).expiry,
            line.quantity,
            line.quantity,
            V.prorate(line.cost, 1000, line.quantity),
            line.restock ? "available" : "quarantine",
            line.cost,
          ).lastInsertRowid,
        );
        this.run(
          "INSERT INTO sale_return_items(return_id,sale_item_id,quantity,refund,cost,restock,batch_id) VALUES(?,?,?,?,?,?,?)",
          returnId,
          original.id,
          line.quantity,
          line.refund,
          line.cost,
          Number(line.restock),
          batch,
        );
        this.run(
          "UPDATE sale_items SET returned=returned+? WHERE id=?",
          line.quantity,
          original.id,
        );
        this.move(
          original.product_id,
          batch,
          line.quantity,
          line.restock ? "return_approved" : "return_quarantine",
          invoice,
          p.reason,
          line.cost,
        );
      }
      if (creditRefund)
        this.run(
          "UPDATE customers SET balance=balance-? WHERE id=?",
          creditRefund,
          sale.customer_id,
        );
      if (cashRefund)
        this.run(
          "INSERT INTO payments(kind,customer_id,sale_id,amount,payment_method,note,user_id) VALUES('refund',?,?,?,?,?,?)",
          sale.customer_id,
          sale.id,
          cashRefund,
          p.payment_method,
          invoice,
          this.user!.id,
        );
      this.cash(-cashRefund, "refund", invoice, p.payment_method);
      this.audit("sale_return", { id: returnId, total });
      return { id: returnId, total, cashRefund, creditRefund };
    })();
  }
  dashboard() {
    this.requireAdmin();
    const sales = this.one(
      "SELECT COALESCE(SUM(total),0) AS total,COALESCE(SUM(cost),0) AS cost,COUNT(*) AS count FROM sales WHERE date(created_at)=date('now','localtime')",
    );
    const refunds = this.one(
      "SELECT COALESCE(SUM(total),0) AS total,COALESCE(SUM(cost),0) AS cost FROM sale_returns WHERE date(created_at)=date('now','localtime')",
    );
    const expenses = this.one(
      "SELECT COALESCE(SUM(amount),0) AS total FROM expenses WHERE date=date('now','localtime') AND voided=0",
    ).total;
    const batches = this.batches();
    const products = this.products();
    return {
      sales: sales.total - refunds.total,
      expiry_days: this.settings().expiry_days,
      backup_configured: !!this.settings().backup_directory,
      sale_count: sales.count,
      purchases: this.one(
        "SELECT COALESCE(SUM(total),0) AS total FROM purchases WHERE date=date('now','localtime')",
      ).total,
      expenses,
      products: products.filter((p) => p.active).length,
      stocked_products: products.filter((p) => p.active && p.sellable_stock > 0)
        .length,
      customers: this.one("SELECT COUNT(*) AS n FROM customers").n,
      suppliers: this.one("SELECT COUNT(*) AS n FROM suppliers").n,
      lowStock: products
        .filter((p) => p.active && p.sellable_stock <= p.min_stock)
        .map(({ purchase_price, ...product }) => product),
      expiring: batches
        .filter(
          (b) =>
            b.remaining > 0 &&
            b.days_left !== null &&
            b.days_left >= 0 &&
            b.days_left <= this.settings().expiry_days,
        )
        .map(({ unit_cost, cost_remaining, ...batch }) => batch),
      expired: batches
        .filter(
          (b) => b.remaining > 0 && b.days_left !== null && b.days_left < 0,
        )
        .map(({ unit_cost, cost_remaining, ...batch }) => batch),
      recent: this.all(
        "SELECT s.id,s.invoice,s.created_at,s.total,s.paid,s.payment_method,u.name AS cashier,u.username AS cashier_username FROM sales s JOIN users u ON u.id=s.user_id ORDER BY s.id DESC LIMIT 6",
      ),
      cashier_activity: this.all(`WITH events AS (
        SELECT user_id,1 AS bills,total AS amount FROM sales WHERE date(created_at)=date('now','localtime')
        UNION ALL SELECT s.user_id,0,-r.total FROM sale_returns r JOIN sales s ON s.id=r.sale_id WHERE date(r.created_at)=date('now','localtime')
        ) SELECT u.id AS user_id,u.name,u.username,u.active,
        COALESCE(SUM(e.bills),0) AS sale_count,COALESCE(SUM(e.amount),0) AS sales
        FROM users u JOIN roles r ON r.id=u.role_id LEFT JOIN events e ON e.user_id=u.id
        WHERE r.name='cashier' GROUP BY u.id ORDER BY u.active DESC,u.name,u.username`),
      chart: this.all(
        "SELECT date(created_at) AS date,SUM(amount) AS sales FROM (SELECT created_at,total AS amount FROM sales UNION ALL SELECT created_at,-total FROM sale_returns) WHERE created_at>=date('now','localtime','-29 days') GROUP BY date(created_at) ORDER BY date",
      ),
      monthly: this.all(
        "SELECT strftime('%Y-%m',created_at) AS date,SUM(amount) AS sales FROM (SELECT created_at,total AS amount FROM sales UNION ALL SELECT created_at,-total FROM sale_returns) WHERE created_at>=date('now','localtime','start of month','-11 months') GROUP BY strftime('%Y-%m',created_at) ORDER BY date",
      ),
      top: this.all(
        "SELECT i.product_name,SUM(i.quantity-i.returned) AS quantity,SUM(i.total)-COALESCE((SELECT SUM(ri.refund) FROM sale_return_items ri JOIN sale_items si ON si.id=ri.sale_item_id WHERE si.product_id=i.product_id),0) AS revenue FROM sale_items i GROUP BY i.product_id ORDER BY quantity DESC LIMIT 5",
      ),
    };
  }
  private financePasswordHash(): string | null {
    const setting = this.one(
      "SELECT value FROM settings WHERE key='finance_password_hash'",
    );
    return setting ? JSON.parse(setting.value) : null;
  }
  financeStatus() {
    this.requireAdmin();
    return { configured: !!this.financePasswordHash() };
  }
  setFinancePassword(payload: unknown) {
    this.requireAdmin();
    const p = z
      .object({
        administrator_password: z.string().min(1).max(200),
        privacy_password: V.newPassword,
      })
      .parse(payload);
    const key = `account:${this.user!.id}`;
    const attempt = this.failures.get(key);
    if (attempt && attempt.until > Date.now())
      throw new Error("Too many attempts. Try again in a minute.");
    const user = this.one(
      "SELECT password_hash FROM users WHERE id=?",
      this.user!.id,
    );
    if (!verifyPassword(p.administrator_password, user.password_hash)) {
      const count = (attempt?.count || 0) + 1;
      this.failures.set(key, {
        count,
        until: count >= 5 ? Date.now() + 60_000 : 0,
      });
      this.audit("privacy_password_setup_failed", {});
      throw new Error("Administrator password is incorrect.");
    }
    const passwordHash = hashPassword(p.privacy_password);
    this.db.transaction(() => {
      this.run(
        "INSERT INTO settings(key,value) VALUES('finance_password_hash',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        JSON.stringify(passwordHash),
      );
      this.audit("privacy_password_changed", {});
    })();
    this.failures.delete(key);
    this.failures.delete(`privacy:${this.user!.id}`);
    this.financeAccess = null;
    return { configured: true };
  }
  unlockFinance(payload: unknown) {
    this.requireAdmin();
    const p = z.object({ password: z.string().min(1).max(200) }).parse(payload);
    const key = `privacy:${this.user!.id}`;
    const attempt = this.failures.get(key);
    if (attempt && attempt.until > Date.now())
      throw new Error("Too many attempts. Try again in a minute.");
    let passwordHash = this.financePasswordHash();
    if (!passwordHash) throw new Error("Set your privacy password first.");
    if (!verifyPassword(p.password, passwordHash)) {
      const count = (attempt?.count || 0) + 1;
      this.failures.set(key, {
        count,
        until: count >= 5 ? Date.now() + 60_000 : 0,
      });
      this.audit("privacy_unlock_failed", {});
      throw new Error("Privacy password is incorrect.");
    }
    this.failures.delete(key);
    if (needsPasswordUpgrade(passwordHash)) {
      passwordHash = hashPassword(p.password);
      this.run(
        "UPDATE settings SET value=? WHERE key='finance_password_hash'",
        JSON.stringify(passwordHash),
      );
    }
    const access = {
      token: randomBytes(32).toString("base64url"),
      userId: this.user!.id,
      expiresAt: Date.now() + 5 * 60_000,
      passwordHash,
    };
    this.audit("private_finances_opened", {});
    this.financeAccess = access;
    return { token: access.token, expiresAt: access.expiresAt };
  }
  private requireFinance(token: unknown) {
    this.requireAdmin();
    const access = this.financeAccess;
    if (
      !access ||
      access.userId !== this.user!.id ||
      access.expiresAt <= Date.now() ||
      access.passwordHash !== this.financePasswordHash()
    ) {
      this.financeAccess = null;
      throw new Error(
        "Private finances are locked. Enter your privacy password.",
      );
    }
    if (
      typeof token !== "string" ||
      Buffer.byteLength(token) !== Buffer.byteLength(access.token) ||
      !timingSafeEqual(Buffer.from(token), Buffer.from(access.token))
    )
      throw new Error(
        "Private finances are locked. Enter your privacy password.",
      );
  }
  financeSummary(payload: unknown): Row {
    const access = { token: z.string().min(1).max(128) };
    const p = z
      .discriminatedUnion("period", [
        z.object({
          ...access,
          period: z.enum(["daily", "monthly", "yearly"]),
          date: V.date,
        }),
        z.object({
          ...access,
          period: z.literal("range"),
          from: V.date,
          to: V.date,
        }),
        z.object({ ...access, period: z.literal("all") }),
      ])
      .parse(payload);
    this.requireFinance(p.token);
    let from: string, to: string;
    if (p.period === "all") {
      const bounds = this.one(
        `SELECT MIN(day) AS first,MAX(day) AS last FROM (
          SELECT date(created_at) AS day FROM sales
          UNION ALL SELECT date(created_at) FROM sale_returns
          UNION ALL SELECT date FROM expenses WHERE voided=0
          UNION ALL SELECT date(created_at) FROM inventory_movements
            WHERE type IN ('damage','wastage','expired','adjustment','count') AND quantity<0
        )`,
      );
      from = bounds.first || today();
      to = bounds.last || today();
    } else if (p.period === "range") {
      from = p.from;
      to = p.to;
    } else {
      from = to = p.date;
    }
    if (from > to) throw new Error("From date must be on or before To date.");
    if (p.period === "monthly") {
      from = p.date.slice(0, 7) + "-01";
      const last = new Date(from + "T12:00:00");
      last.setMonth(last.getMonth() + 1, 0);
      to = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, "0")}-${String(last.getDate()).padStart(2, "0")}`;
    } else if (p.period === "yearly") {
      from = p.date.slice(0, 4) + "-01-01";
      to = p.date.slice(0, 4) + "-12-31";
    }
    const profit = this.report({
      type: "profit",
      from,
      to,
      finance_token: p.token,
    })[0];
    const cash = this.cashStatus();
    return {
      period: p.period,
      from,
      to,
      ...profit,
      cash_available: cash.available,
      register_open: !!cash.session,
      customer_balance: this.one(
        "SELECT COALESCE(SUM(balance),0) AS total FROM customers",
      ).total,
      supplier_balance: this.one(
        "SELECT COALESCE(SUM(balance),0) AS total FROM suppliers",
      ).total,
      as_of: new Date().toISOString(),
    };
  }
  batches() {
    return this.all(
      "SELECT b.*,p.name AS product,p.expiry_tracking,p.category_id,c.name AS category,p.selling_price,COALESCE((SELECT code FROM barcodes WHERE product_id=p.id LIMIT 1),'') AS barcode,u.name AS unit,s.name AS supplier,CAST(julianday(b.expiry_date)-julianday(date('now','localtime')) AS INTEGER) AS days_left FROM product_batches b JOIN products p ON p.id=b.product_id JOIN categories c ON c.id=p.category_id JOIN units u ON u.id=p.unit_id LEFT JOIN suppliers s ON s.id=b.supplier_id ORDER BY b.expiry_date IS NULL,b.expiry_date,b.id",
    );
  }
  cashStatus() {
    const session = this.one(
      "SELECT * FROM cash_sessions WHERE closed_at IS NULL",
    );
    return {
      session: session || null,
      available: session
        ? session.opening +
          this.one(
            "SELECT COALESCE(SUM(amount),0) AS total FROM cash_movements WHERE session_id=?",
            session.id,
          ).total
        : 0,
      movements: session
        ? this.all(
            "SELECT * FROM cash_movements WHERE session_id=? ORDER BY id DESC",
            session.id,
          )
        : [],
      history: this.all(
        "SELECT c.*,u.name AS cashier FROM cash_sessions c JOIN users u ON u.id=c.user_id ORDER BY c.id DESC LIMIT 30",
      ),
    };
  }
  saveParty(kind: "customers" | "suppliers", payload: unknown) {
    this.requireAdmin();
    const p = V.party.parse(payload);
    const creating = !p.id;
    if (p.opening_balance_date && p.opening_balance_date > today())
      throw new Error("Opening balance date cannot be in the future.");
    return this.db.transaction(() => {
      if (p.id) {
        if (
          !this.run(
            `UPDATE ${kind} SET name=?,phone=?,address=? WHERE id=?`,
            p.name,
            p.phone,
            p.address,
            p.id,
          ).changes
        )
          throw new Error("Record not found.");
      } else
        p.id = Number(
          this.run(
            `INSERT INTO ${kind}(name,phone,address,opening_balance,balance) VALUES(?,?,?,?,?)`,
            p.name,
            p.phone,
            p.address,
            p.opening_balance,
            p.opening_balance,
          ).lastInsertRowid,
        );
      if (kind === "customers") {
        if (p.monthly_income !== undefined)
          this.run(
            "UPDATE customers SET monthly_income=? WHERE id=?",
            p.monthly_income,
            p.id,
          );
        if (creating)
          this.run(
            "UPDATE customers SET opening_balance_date=? WHERE id=?",
            p.opening_balance_date || today(),
            p.id,
          );
      }
      this.audit(`${kind}_saved`, { id: p.id });
      return p.id;
    })();
  }
  recordPayment(payload: unknown) {
    this.requireAdmin();
    const p = V.payment.parse(payload);
    const table = p.kind === "customer" ? "customers" : "suppliers";
    return this.db.transaction(() => {
      if (p.request_id) {
        const existing = this.one(
          "SELECT id FROM payments WHERE request_id=?",
          p.request_id,
        );
        if (existing) return existing.id;
      }
      this.method(p.payment_method);
      const date = p.date || today();
      if (date > today())
        throw new Error("Payment date cannot be in the future.");
      const party = this.one(`SELECT * FROM ${table} WHERE id=?`, p.party_id);
      if (!party || p.amount > party.balance)
        throw new Error("Payment exceeds outstanding balance.");
      if (
        p.kind === "customer" &&
        p.date &&
        p.amount > tradeAvailableOn(this, p.party_id, date)
      )
        throw new Error(
          "Payment exceeds the outstanding balance available on this date.",
        );
      this.run(
        `UPDATE ${table} SET balance=balance-? WHERE id=?`,
        p.amount,
        p.party_id,
      );
      const paymentId = Number(
        this.run(
          `INSERT INTO payments(kind,${p.kind}_id,amount,payment_method,note,user_id,date,request_id) VALUES(?,?,?,?,?,?,?,?)`,
          p.kind,
          p.party_id,
          p.amount,
          p.payment_method,
          p.note,
          this.user!.id,
          date,
          p.request_id || null,
        ).lastInsertRowid,
      );
      this.cash(
        p.kind === "customer" ? p.amount : -p.amount,
        `${p.kind}_payment`,
        party.name,
        p.payment_method,
      );
      this.audit("payment_recorded", p);
      return paymentId;
    })();
  }
  loans() {
    this.requireAdmin();
    return this.all(`SELECT l.*,COALESCE(r.repaid,0) AS repaid,
      l.amount-COALESCE(r.repaid,0) AS balance FROM loans l
      LEFT JOIN (SELECT loan_id,SUM(amount) AS repaid FROM loan_repayments GROUP BY loan_id) r
      ON r.loan_id=l.id ORDER BY l.date DESC,l.id DESC`);
  }
  createLoan(payload: unknown) {
    this.requireAdmin();
    const p = V.loan.parse(payload);
    return this.db.transaction(() => {
      const existing = this.one(
        "SELECT id FROM loans WHERE request_id=?",
        p.request_id,
      );
      if (existing) return existing.id;
      this.method(p.payment_method);
      if (p.date > today())
        throw new Error("Loan date cannot be in the future.");
      if (p.customer_id) {
        if (p.direction !== "given")
          throw new Error("Only money lent can be linked to a customer khata.");
        const customer = this.one(
          "SELECT name,phone FROM customers WHERE id=?",
          p.customer_id,
        );
        if (!customer) throw new Error("Customer not found.");
        p.name = customer.name;
        p.phone = customer.phone;
      }
      if (p.due_date && p.due_date < p.date)
        throw new Error("Due date cannot precede the loan date.");
      const id = Number(
        this.run(
          "INSERT INTO loans(direction,name,phone,amount,date,due_date,payment_method,note,user_id,request_id,customer_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
          p.direction,
          p.name,
          p.phone,
          p.amount,
          p.date,
          p.due_date,
          p.payment_method,
          p.note,
          this.user!.id,
          p.request_id,
          p.customer_id,
        ).lastInsertRowid,
      );
      this.cash(
        p.direction === "given" ? -p.amount : p.amount,
        `loan_${p.direction}`,
        `UDH-${id} · ${p.name}`,
        p.payment_method,
      );
      this.audit("loan_created", { id, ...p });
      return id;
    })();
  }
  repayLoan(payload: unknown) {
    this.requireAdmin();
    const p = V.loanRepayment.parse(payload);
    return this.db.transaction(() => {
      const existing = this.one(
        "SELECT id FROM loan_repayments WHERE request_id=?",
        p.request_id,
      );
      if (existing) return existing.id;
      this.method(p.payment_method);
      const loan = this.one("SELECT * FROM loans WHERE id=?", p.loan_id);
      if (!loan) throw new Error("Loan not found.");
      if (p.date > today() || p.date < loan.date)
        throw new Error(
          "Repayment date must be between the loan date and today.",
        );
      const repaid = this.one(
        "SELECT COALESCE(SUM(amount),0) AS total FROM loan_repayments WHERE loan_id=?",
        p.loan_id,
      ).total;
      if (p.amount > loan.amount - repaid)
        throw new Error("Repayment exceeds outstanding balance.");
      const id = Number(
        this.run(
          "INSERT INTO loan_repayments(loan_id,amount,date,payment_method,note,user_id,request_id) VALUES(?,?,?,?,?,?,?)",
          p.loan_id,
          p.amount,
          p.date,
          p.payment_method,
          p.note,
          this.user!.id,
          p.request_id,
        ).lastInsertRowid,
      );
      this.cash(
        loan.direction === "given" ? p.amount : -p.amount,
        "loan_repayment",
        `UDH-${loan.id} · ${loan.name}`,
        p.payment_method,
      );
      this.audit("loan_repayment_recorded", { id, ...p });
      return id;
    })();
  }
  report(payload: unknown): Row[] {
    this.requireAdmin();
    const p = z
      .object({
        type: z.enum([
          "sales",
          "purchases",
          "expenses",
          "stock",
          "movements",
          "customers",
          "suppliers",
          "profit",
          "returns",
          "cash",
          "low-stock",
          "expired",
          "expiring",
          "damage",
          "product-sales",
          "category-sales",
          "cashier-sales",
          "payment-methods",
          "customer-payments",
          "supplier-payments",
        ]),
        from: V.date,
        to: V.date,
        finance_token: z.string().min(1).max(128).optional(),
      })
      .parse(payload);
    if (p.from > p.to) throw new Error("Start date must precede end date.");
    if (p.type === "profit" || p.finance_token)
      this.requireFinance(p.finance_token);
    const range = [p.from, p.to];
    switch (p.type) {
      case "sales":
        return this.all(
          `SELECT s.invoice,s.created_at,u.name AS cashier,c.name AS customer,s.total,${p.finance_token ? "s.cost,(s.total-s.cost) AS gross_profit," : ""}s.paid,s.payment_method FROM sales s JOIN users u ON u.id=s.user_id LEFT JOIN customers c ON c.id=s.customer_id WHERE date(s.created_at) BETWEEN ? AND ? ORDER BY s.id DESC`,
          ...range,
        );
      case "purchases":
        return this.all(
          "SELECT p.invoice,p.date,s.name AS supplier,p.total,p.paid,(p.total-p.paid) AS credit,p.payment_method FROM purchases p JOIN suppliers s ON s.id=p.supplier_id WHERE p.date BETWEEN ? AND ? ORDER BY p.id DESC",
          ...range,
        );
      case "expenses":
        return this.all(
          "SELECT date,category,description,amount,payment_method FROM expenses WHERE voided=0 AND date BETWEEN ? AND ? ORDER BY date DESC",
          ...range,
        );
      case "stock":
        return this.batches().map((b) => ({
          product: b.product,
          batch: b.batch_number,
          expiry_date: b.expiry_date,
          quantity: b.remaining,
          status: b.status,
          valuation: b.cost_remaining,
        }));
      case "low-stock":
        return this.products()
          .filter((p) => p.active && p.sellable_stock <= p.min_stock)
          .map((p) => ({
            product: p.name,
            quantity: p.sellable_stock,
            minimum_quantity: p.min_stock,
          }));
      case "expired":
      case "expiring":
        return this.batches()
          .filter(
            (b) =>
              b.remaining > 0 &&
              b.days_left !== null &&
              (p.type === "expired"
                ? b.days_left < 0
                : b.days_left >= 0 &&
                  b.days_left <= this.settings().expiry_days),
          )
          .map((b) => ({
            product: b.product,
            batch: b.batch_number,
            expiry_date: b.expiry_date,
            quantity: b.remaining,
            status: b.status,
          }));
      case "damage":
      case "movements":
        return this.all(
          `SELECT m.created_at,p.name AS product,b.batch_number,m.quantity,m.type,m.reference,m.note FROM inventory_movements m JOIN products p ON p.id=m.product_id JOIN product_batches b ON b.id=m.batch_id WHERE date(m.created_at) BETWEEN ? AND ? ${p.type === "damage" ? "AND m.type IN ('damage','wastage','expired')" : ""} ORDER BY m.id DESC`,
          ...range,
        );
      case "customers":
      case "suppliers":
        return this.all(
          `SELECT name,phone,opening_balance,balance FROM ${p.type} ORDER BY name`,
        );
      case "returns":
        return this.all(
          "SELECT r.invoice,s.invoice AS sale,r.created_at,r.total,r.cash_refund,r.credit_refund,r.reason FROM sale_returns r JOIN sales s ON s.id=r.sale_id WHERE date(r.created_at) BETWEEN ? AND ? ORDER BY r.id DESC",
          ...range,
        );
      case "cash":
        return this.all(
          "SELECT opened_at,closed_at,opening,closing,expected,difference FROM cash_sessions WHERE date(opened_at) BETWEEN ? AND ? ORDER BY id DESC",
          ...range,
        );
      case "customer-payments":
      case "supplier-payments": {
        const customer = p.type === "customer-payments";
        return this.all(
          `SELECT p.created_at,t.name,p.kind,p.amount,p.payment_method,p.note FROM payments p JOIN ${customer ? "customers" : "suppliers"} t ON t.id=p.${customer ? "customer" : "supplier"}_id WHERE date(p.created_at) BETWEEN ? AND ? ORDER BY p.id DESC`,
          ...range,
        );
      }
      case "payment-methods":
        return this.all(
          "SELECT payment_method,SUM(CASE WHEN kind IN ('sale','customer') THEN amount WHEN kind IN ('refund','purchase','supplier') THEN -amount END) AS net_amount FROM payments WHERE date(created_at) BETWEEN ? AND ? GROUP BY payment_method",
          ...range,
        );
      case "product-sales":
      case "category-sales":
      case "cashier-sales": {
        const expression =
          p.type === "product-sales"
            ? "e.product_name"
            : p.type === "category-sales"
              ? "c.name"
              : "u.name || ' (@' || u.username || ')'";
        return this.all(
          `WITH events AS (
             SELECT i.product_id,i.product_name,s.user_id,i.quantity,i.total AS revenue,i.cost FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE date(s.created_at) BETWEEN ? AND ?
             UNION ALL
             SELECT i.product_id,i.product_name,s.user_id,-ri.quantity,-ri.refund,-ri.cost FROM sale_return_items ri JOIN sale_returns r ON r.id=ri.return_id JOIN sale_items i ON i.id=ri.sale_item_id JOIN sales s ON s.id=i.sale_id WHERE date(r.created_at) BETWEEN ? AND ?
           ) SELECT ${expression} AS name,SUM(e.quantity) AS quantity,SUM(e.revenue) AS revenue${p.finance_token ? ",SUM(e.cost) AS cost" : ""} FROM events e JOIN products p ON p.id=e.product_id JOIN categories c ON c.id=p.category_id JOIN users u ON u.id=e.user_id GROUP BY ${p.type === "product-sales" ? "e.product_id" : p.type === "category-sales" ? "c.id" : "u.id"} ORDER BY revenue DESC`,
          ...range,
          ...range,
        );
      }
      case "profit": {
        const s = this.one(
          "SELECT COALESCE(SUM(total),0) AS revenue,COALESCE(SUM(cost),0) AS cost FROM sales WHERE date(created_at) BETWEEN ? AND ?",
          ...range,
        );
        const r = this.one(
          "SELECT COALESCE(SUM(total),0) AS total,COALESCE(SUM(cost),0) AS cost FROM sale_returns WHERE date(created_at) BETWEEN ? AND ?",
          ...range,
        );
        const e = this.one(
          "SELECT COALESCE(SUM(amount),0) AS total FROM expenses WHERE voided=0 AND date BETWEEN ? AND ?",
          ...range,
        ).total;
        const losses = this.one(
          "SELECT COALESCE(SUM(-m.cost_change),0) AS total FROM inventory_movements m JOIN product_batches b ON b.id=m.batch_id WHERE m.type IN ('damage','wastage','expired','adjustment','count') AND m.quantity<0 AND date(m.created_at) BETWEEN ? AND ?",
          ...range,
        ).total;
        return [
          {
            revenue: s.revenue - r.total,
            cost: s.cost - r.cost,
            gross_profit: s.revenue - r.total - s.cost + r.cost,
            expenses: e,
            stock_loss: losses,
            net_profit: s.revenue - r.total - s.cost + r.cost - e - losses,
          },
        ];
      }
    }
  }
  dispatch(action: string, payload: unknown = {}): any {
    if (action === "status") return this.status();
    if (action === "setup") return this.setup(payload);
    if (action === "login") return this.login(payload);
    this.requireOperation(action);
    switch (action) {
      case "finance.status":
        return this.financeStatus();
      case "finance.password.set":
        return this.setFinancePassword(payload);
      case "finance.unlock":
        return this.unlockFinance(payload);
      case "finance.summary":
        return this.financeSummary(payload);
      case "finance.lock": {
        this.requireAdmin();
        const p = z
          .object({ token: z.string().min(1).max(128) })
          .parse(payload);
        if (this.financeAccess?.token === p.token) this.financeAccess = null;
        return;
      }
      case "category.delete": {
        this.requireAdmin();
        const p = V.id.parse(payload);
        return this.db.transaction(() => {
          if (
            this.one(
              "SELECT COUNT(*) AS n FROM products WHERE category_id=?",
              p,
            ).n
          )
            throw new Error(
              "This category has products. Archive it instead to preserve the catalog.",
            );
          this.run("DELETE FROM product_families WHERE category_id=?", p);
          if (!this.run("DELETE FROM categories WHERE id=?", p).changes)
            throw new Error("Category not found.");
          this.audit("category_deleted", { id: p });
        })();
      }
      case "logout":
        this.audit("logout", {});
        this.lockSession("logout");
        return;
      case "session.touch":
        this.lastActivityAt = Date.now();
        return;
      case "session.lock":
        this.lockSession();
        return;
      case "catalog":
        return {
          products: this.products().map((product) => {
            if (this.user!.role === "admin") return product;
            const { purchase_price, ...visible } = product;
            return visible;
          }),
          categories: this.all("SELECT * FROM categories ORDER BY name").map(
            (category) => ({
              ...category,
              subtype_suggestions: JSON.parse(category.subtype_suggestions),
              brand_suggestions:
                category.brand_suggestions === null
                  ? null
                  : JSON.parse(category.brand_suggestions),
            }),
          ),
          units: this.all("SELECT * FROM units"),
          customers: this.all(
            "SELECT id,name,phone FROM customers ORDER BY name",
          ),
          register_open: !!this.one(
            "SELECT id FROM cash_sessions WHERE closed_at IS NULL",
          ),
          settings: Object.fromEntries(
            Object.entries(this.settings()).filter(
              ([key]) => !key.includes("backup"),
            ),
          ),
        };
      case "dashboard":
        return this.dashboard();
      case "product.save":
        return this.saveProduct(payload);
      case "category.save": {
        this.requireAdmin();
        const p = z
          .object({
            id: V.id.optional(),
            name: V.text,
            active: z.boolean().default(true),
            subtype_suggestions: z
              .array(z.string().trim().min(1).max(80))
              .max(40)
              .optional(),
            brand_suggestions: z
              .array(z.string().trim().min(1).max(100))
              .max(40)
              .nullable()
              .optional(),
          })
          .parse(payload);
        return this.db.transaction(() => {
          if (p.id)
            this.run(
              "UPDATE categories SET name=?,active=? WHERE id=?",
              p.name,
              Number(p.active),
              p.id,
            );
          else
            this.run(
              "INSERT INTO categories(name,active) VALUES(?,?)",
              p.name,
              Number(p.active),
            );
          const suggestions =
            p.subtype_suggestions ??
            (p.id ? undefined : categorySubtypeDefaults(p.name));
          if (suggestions) {
            const unique = Array.from(
              new Map(
                suggestions.map((value) => [value.toLowerCase(), value]),
              ).values(),
            );
            this.run(
              "UPDATE categories SET subtype_suggestions=? WHERE id=?",
              JSON.stringify(unique),
              p.id ??
                this.one("SELECT id FROM categories WHERE name=?", p.name).id,
            );
          }
          const brands =
            p.brand_suggestions !== undefined
              ? p.brand_suggestions
              : p.id
                ? undefined
                : categoryBrandDefaults(p.name);
          if (brands !== undefined) {
            const unique =
              brands === null
                ? null
                : Array.from(
                    new Map(
                      brands.map((value) => [value.toLowerCase(), value]),
                    ).values(),
                  );
            this.run(
              "UPDATE categories SET brand_suggestions=? WHERE id=?",
              unique === null ? null : JSON.stringify(unique),
              p.id ??
                this.one("SELECT id FROM categories WHERE name=?", p.name).id,
            );
          }
          this.audit("category_saved", p);
        })();
      }
      case "sale.complete":
        return this.visibleSale(this.completeSale(payload));
      case "purchase.complete":
        return this.completePurchase(payload);
      case "sales": {
        const rows = this.all(
          "SELECT s.*,u.name AS cashier,u.username AS cashier_username,c.name AS customer FROM sales s JOIN users u ON u.id=s.user_id LEFT JOIN customers c ON c.id=s.customer_id " +
            (this.user!.role === "admin" ? "" : "WHERE s.user_id=? ") +
            "ORDER BY s.id DESC",
          ...(this.user!.role === "admin" ? [] : [this.user!.id]),
        );
        return rows.map((row) => this.visibleSale(row));
      }
      case "sale.detail": {
        const p = V.id.parse(payload);
        const sale = this.saleDetail(p);
        if (this.user!.role !== "admin" && sale.user_id !== this.user!.id)
          throw new Error("Permission denied.");
        return this.visibleSale(sale);
      }
      case "return.complete":
        return this.completeReturn(payload);
      case "purchases":
        this.requireAdmin();
        return this.all(
          "SELECT p.*,s.name AS supplier FROM purchases p JOIN suppliers s ON s.id=p.supplier_id ORDER BY p.id DESC",
        );
      case "purchase.detail": {
        this.requireAdmin();
        const p = V.id.parse(payload);
        return {
          ...this.one(
            "SELECT p.*,s.name AS supplier FROM purchases p JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=?",
            p,
          ),
          items: this.all(
            "SELECT i.*,p.name AS product,u.name AS unit,b.batch_number,b.expiry_date FROM purchase_items i JOIN products p ON p.id=i.product_id JOIN units u ON u.id=p.unit_id JOIN product_batches b ON b.id=i.batch_id WHERE i.purchase_id=?",
            p,
          ),
        };
      }
      case "inventory":
        this.requireAdmin();
        return {
          batches: this.batches(),
          movements: this.all(
            "SELECT m.*,p.name AS product,COALESCE((SELECT code FROM barcodes WHERE product_id=p.id LIMIT 1),'') AS barcode,b.batch_number FROM inventory_movements m JOIN products p ON p.id=m.product_id JOIN product_batches b ON b.id=m.batch_id ORDER BY m.id DESC LIMIT 1000",
          ),
        };
      case "inventory.adjust": {
        this.requireAdmin();
        const p = V.adjustment.parse(payload);
        return this.db.transaction(() => {
          const b = this.one(
            "SELECT * FROM product_batches WHERE id=?",
            p.batch_id,
          );
          if (!b || b.remaining + p.quantity < 0)
            throw new Error("Adjustment would make stock negative.");
          if (b.status === "closed")
            throw new Error(
              "This batch is closed. Receive a new batch instead.",
            );
          if (
            p.reason !== "count" &&
            p.reason !== "adjustment" &&
            p.quantity > 0
          )
            throw new Error("Loss quantity must be negative.");
          const costChange =
            p.quantity < 0
              ? -V.prorate(b.cost_remaining, -p.quantity, b.remaining)
              : V.rounded(b.unit_cost, p.quantity);
          this.run(
            "UPDATE product_batches SET remaining=remaining+?,cost_remaining=cost_remaining+? WHERE id=?",
            p.quantity,
            costChange,
            b.id,
          );
          this.move(
            b.product_id,
            b.id,
            p.quantity,
            p.reason,
            "ADJ",
            p.note,
            costChange,
          );
          this.audit("stock_adjusted", p);
        })();
      }
      case "inventory.approve": {
        this.requireAdmin();
        const p = z
          .object({ id: V.id, note: z.string().trim().min(3).max(500) })
          .parse(payload);
        return this.db.transaction(() => {
          const b = this.one(
            "SELECT * FROM product_batches WHERE id=? AND status='quarantine'",
            p.id,
          );
          if (!b || (b.expiry_date && b.expiry_date < today()))
            throw new Error(
              "Only inspected, unexpired quarantined stock can be approved.",
            );
          if (!b.remaining) throw new Error("This batch is depleted.");
          const approved = Number(
            this.run(
              "INSERT INTO product_batches(product_id,batch_number,purchase_date,expiry_date,received,remaining,unit_cost,supplier_id,status,cost_remaining) VALUES(?,?,?,?,?,?,?,?,'available',?)",
              b.product_id,
              `${b.batch_number}-OK`,
              b.purchase_date,
              b.expiry_date,
              b.remaining,
              b.remaining,
              b.unit_cost,
              b.supplier_id,
              b.cost_remaining,
            ).lastInsertRowid,
          );
          this.run(
            "UPDATE product_batches SET remaining=0,cost_remaining=0,status='closed' WHERE id=?",
            p.id,
          );
          this.move(
            b.product_id,
            b.id,
            -b.remaining,
            "quarantine_release",
            `INSPECT-${b.id}`,
            p.note,
            -b.cost_remaining,
          );
          this.move(
            b.product_id,
            approved,
            b.remaining,
            "quarantine_approved",
            `INSPECT-${b.id}`,
            p.note,
            b.cost_remaining,
          );
          this.audit("quarantine_approved", p);
        })();
      }
      case "loans":
        return this.loans();
      case "khata.summary":
        return khataSummary(this, payload);
      case "khata.detail":
        return khataDetail(this, payload);
      case "khata.entry":
        return recordKhataEntry(this, payload);
      case "khata.collect":
        return collectKhata(this, payload);
      case "loan.link":
        return linkLoan(this, payload);
      case "loan.create":
        return this.createLoan(payload);
      case "loan.repay":
        return this.repayLoan(payload);
      case "loan.detail": {
        this.requireAdmin();
        const id = V.id.parse(payload);
        const loan = this.loans().find((r) => r.id === id);
        if (!loan) throw new Error("Loan not found.");
        return {
          ...loan,
          repayments: this.all(
            "SELECT r.*,u.name AS recorded_by FROM loan_repayments r JOIN users u ON u.id=r.user_id WHERE loan_id=? ORDER BY r.date DESC,r.id DESC",
            id,
          ),
        };
      }
      case "customers":
      case "suppliers":
        this.requireAdmin();
        return this.all(`SELECT * FROM ${action} ORDER BY name`);
      case "customer.save":
        return this.saveParty("customers", payload);
      case "supplier.save":
        return this.saveParty("suppliers", payload);
      case "party.ledger": {
        this.requireAdmin();
        const p = z
          .object({ kind: z.enum(["customer", "supplier"]), id: V.id })
          .parse(payload);
        return {
          manual_entries:
            p.kind === "customer"
              ? this.all(
                  "SELECT * FROM customer_credit_entries WHERE customer_id=? ORDER BY date,id",
                  p.id,
                )
              : [],
          party: this.one(
            `SELECT * FROM ${p.kind === "customer" ? "customers" : "suppliers"} WHERE id=?`,
            p.id,
          ),
          transactions:
            p.kind === "customer"
              ? this.all(
                  "SELECT invoice,created_at,total,paid FROM sales WHERE customer_id=? ORDER BY id DESC",
                  p.id,
                )
              : this.all(
                  "SELECT invoice,date AS created_at,total,paid FROM purchases WHERE supplier_id=? ORDER BY id DESC",
                  p.id,
                ),
          payments: this.all(
            `SELECT * FROM payments WHERE ${p.kind}_id=? ORDER BY id DESC`,
            p.id,
          ),
          returns:
            p.kind === "customer"
              ? this.all(
                  "SELECT r.* FROM sale_returns r JOIN sales s ON s.id=r.sale_id WHERE s.customer_id=?",
                  p.id,
                )
              : [],
        };
      }
      case "payment.record":
        return this.recordPayment(payload);
      case "expenses":
        this.requireAdmin();
        return this.all("SELECT * FROM expenses ORDER BY date DESC,id DESC");
      case "expense.save": {
        this.requireAdmin();
        const p = V.expense.parse(payload);
        this.method(p.payment_method);
        return this.db.transaction(() => {
          if (p.id) {
            const old = this.one(
              "SELECT * FROM expenses WHERE id=? AND voided=0",
              p.id,
            );
            if (!old) throw new Error("Expense unavailable.");
            this.cash(
              old.amount,
              "expense_reversal",
              String(p.id),
              old.payment_method,
            );
            this.run(
              "UPDATE expenses SET category=?,amount=?,date=?,description=?,payment_method=? WHERE id=?",
              p.category,
              p.amount,
              p.date,
              p.description,
              p.payment_method,
              p.id,
            );
          } else
            p.id = Number(
              this.run(
                "INSERT INTO expenses(category,amount,date,description,payment_method,user_id) VALUES(?,?,?,?,?,?)",
                p.category,
                p.amount,
                p.date,
                p.description,
                p.payment_method,
                this.user!.id,
              ).lastInsertRowid,
            );
          this.cash(-p.amount, "expense", String(p.id), p.payment_method);
          this.audit("expense_saved", p);
        })();
      }
      case "expense.void": {
        this.requireAdmin();
        const p = V.id.parse(payload);
        return this.db.transaction(() => {
          const old = this.one(
            "SELECT * FROM expenses WHERE id=? AND voided=0",
            p,
          );
          if (!old) throw new Error("Expense unavailable.");
          this.cash(old.amount, "expense_void", String(p), old.payment_method);
          this.run("UPDATE expenses SET voided=1 WHERE id=?", p);
          this.audit("expense_voided", { id: p });
        })();
      }
      case "cash":
        return this.cashStatus();
      case "cash.open": {
        const p = z.object({ opening: V.money }).parse(payload);
        return this.db.transaction(() => {
          if (this.one("SELECT id FROM cash_sessions WHERE closed_at IS NULL"))
            throw new Error("The cash register is already open.");
          this.run(
            "INSERT INTO cash_sessions(user_id,opening) VALUES(?,?)",
            this.user!.id,
            p.opening,
          );
          this.audit("cash_opened", p);
        })();
      }
      case "cash.close": {
        const p = z.object({ closing: V.money }).parse(payload);
        return this.db.transaction(() => {
          const status = this.cashStatus();
          if (!status.session) throw new Error("Register is not open.");
          this.run(
            "UPDATE cash_sessions SET closing=?,expected=?,difference=?,closed_at=datetime('now','localtime') WHERE id=?",
            p.closing,
            status.available,
            p.closing - status.available,
            status.session.id,
          );
          this.audit("cash_closed", { ...p, expected: status.available });
        })();
      }
      case "cash.withdraw": {
        this.requireAdmin();
        const p = z
          .object({ amount: V.money.refine((v) => v > 0), note: V.text })
          .parse(payload);
        return this.db.transaction(() => {
          if (p.amount > this.cashStatus().available)
            throw new Error("Withdrawal exceeds available cash.");
          this.cash(-p.amount, "withdrawal", p.note);
          this.audit("cash_withdrawal", p);
        })();
      }
      case "held.list":
        return this.all(
          "SELECT * FROM held_sales WHERE user_id=? ORDER BY id DESC",
          this.user!.id,
        ).map((r) => ({
          ...r,
          data: {
            customer_id: r.customer_id,
            discount: r.discount,
            pay_later: !!r.pay_later,
            items: this.all(
              "SELECT product_id,quantity,unit_price,discount FROM held_sale_items WHERE held_sale_id=? ORDER BY id",
              r.id,
            ),
          },
        }));
      case "held.save": {
        const p = z
          .object({
            id: V.id.optional(),
            label: V.text,
            items: V.sale.shape.items,
            discount: V.money,
            customer_id: V.id.nullable(),
            pay_later: z.boolean().default(false),
          })
          .parse(payload);
        return this.db.transaction(() => {
          let heldId = p.id;
          if (heldId) {
            if (
              !this.run(
                "UPDATE held_sales SET label=?,customer_id=?,discount=?,pay_later=? WHERE id=? AND user_id=?",
                p.label,
                p.customer_id,
                p.discount,
                Number(p.pay_later),
                heldId,
                this.user!.id,
              ).changes
            )
              throw new Error(
                "Held bill is unavailable or belongs to another cashier.",
              );
            this.run(
              "DELETE FROM held_sale_items WHERE held_sale_id=?",
              heldId,
            );
          } else
            heldId = Number(
              this.run(
                "INSERT INTO held_sales(label,user_id,customer_id,discount,pay_later) VALUES(?,?,?,?,?)",
                p.label,
                this.user!.id,
                p.customer_id,
                p.discount,
                Number(p.pay_later),
              ).lastInsertRowid,
            );
          for (const item of p.items)
            this.run(
              "INSERT INTO held_sale_items(held_sale_id,product_id,quantity,unit_price,discount) VALUES(?,?,?,?,?)",
              heldId,
              item.product_id,
              item.quantity,
              item.unit_price,
              item.discount,
            );
          this.audit("sale_held", { label: p.label });
        })();
      }
      case "held.delete": {
        const p = V.id.parse(payload);
        this.run(
          "DELETE FROM held_sales WHERE id=? AND user_id=?",
          p,
          this.user!.id,
        );
        this.audit("held_deleted", { id: p });
        return;
      }
      case "reports":
        return this.report(payload);
      case "settings":
        this.requireAdmin();
        return this.settings();
      case "settings.save": {
        this.requireAdmin();
        const p = z
          .object({
            business_name: V.text,
            address: z.string().max(500),
            phone: z.string().max(60),
            receipt_width: z.enum(["58", "80"]),
            receipt_footer: z.string().max(500),
            printer: z.string().max(200),
            payment_methods: z
              .array(V.text)
              .min(1)
              .max(20)
              .refine(
                (v) => v.includes("Cash") && new Set(v).size === v.length,
              ),
            expiry_days: z.number().int().min(1).max(365),
            allow_cashier_discount: z.boolean(),
            allow_cashier_price: z.boolean(),
            allow_cashier_credit: z.boolean(),
            date_format: z.enum(["DD/MM/YYYY", "YYYY-MM-DD"]),
            time_format: z.enum(["24h", "12h"]),
            default_payment: V.text,
            scanner_auto_focus: z.boolean().default(true),
          })
          .parse(payload);
        if (!p.payment_methods.includes(p.default_payment))
          throw new Error("Default payment method must be configured.");
        return this.db.transaction(() => {
          for (const [key, value] of Object.entries(p))
            this.run(
              "UPDATE settings SET value=? WHERE key=?",
              JSON.stringify(value),
              key,
            );
          this.audit("settings_saved", {});
        })();
      }
      case "devices.save": {
        this.requireAdmin();
        const settings = {
          ...V.deviceSetup.parse(payload),
          receipt_direct_print: true,
        };
        return this.db.transaction(() => {
          for (const [key, value] of Object.entries(settings))
            this.run(
              "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
              key,
              JSON.stringify(value),
            );
          this.audit("devices_configured", settings);
        })();
      }
      case "users":
        this.requireAdmin();
        return this.all(
          "SELECT u.id,u.username,u.name,u.active,r.name AS role FROM users u JOIN roles r ON r.id=u.role_id ORDER BY u.id",
        );
      case "user.save": {
        this.requireAdmin();
        const p = V.account
          .extend({
            id: V.id.optional(),
            password: z.string().max(200).default(""),
            active: z.boolean().default(true),
            administrator_password: z.string().max(200).default(""),
          })
          .parse(payload);
        const previous = p.id
          ? this.one("SELECT role_id,active FROM users WHERE id=?", p.id)
          : null;
        if (p.id && !previous) throw new Error("User account not found.");
        const newRole = p.role === "admin" ? 1 : 2;
        const privilegedChange =
          (!p.id && newRole === 1) ||
          !!(
            previous &&
            (previous.role_id === 1 || newRole === 1) &&
            (p.password ||
              previous.role_id !== newRole ||
              previous.active !== Number(p.active))
          );
        if (privilegedChange) {
          const key = `account:${this.user!.id}`;
          const attempt = this.failures.get(key);
          if (attempt && attempt.until > Date.now())
            throw new Error("Too many attempts. Try again in a minute.");
          const current = this.one(
            "SELECT password_hash FROM users WHERE id=?",
            this.user!.id,
          );
          if (
            !p.administrator_password ||
            !verifyPassword(p.administrator_password, current.password_hash)
          ) {
            const count = (attempt?.count || 0) + 1;
            this.failures.set(key, {
              count,
              until: count >= 5 ? Date.now() + 60_000 : 0,
            });
            this.audit("administrator_change_verification_failed", {
              target_id: p.id ?? null,
            });
            throw new Error(
              "Confirm your current administrator password to change administrator access.",
            );
          }
          this.failures.delete(key);
        }
        return this.db.transaction(() => {
          if (p.id === this.user!.id && (!p.active || p.role !== "admin"))
            throw new Error("You cannot disable or demote your own account.");
          if (!p.id || p.password) V.newPassword.parse(p.password);
          if (p.id) {
            this.run(
              "UPDATE users SET username=?,name=?,role_id=?,active=? WHERE id=?",
              p.username,
              p.name,
              p.role === "admin" ? 1 : 2,
              Number(p.active),
              p.id,
            );
            if (p.password) {
              const hash = hashPassword(p.password);
              this.run(
                "UPDATE users SET password_hash=? WHERE id=?",
                hash,
                p.id,
              );
              if (p.id === this.user!.id) this.sessionPasswordHash = hash;
            }
          } else
            this.run(
              "INSERT INTO users(username,name,password_hash,role_id,active) VALUES(?,?,?,?,?)",
              p.username,
              p.name,
              hashPassword(p.password),
              p.role === "admin" ? 1 : 2,
              Number(p.active),
            );
          this.audit("user_saved", {
            id: p.id,
            username: p.username,
            role: p.role,
            active: p.active,
          });
          if (privilegedChange) this.financeAccess = null;
        })();
      }
      case "password.change": {
        const p = z
          .object({
            current: z.string().min(1).max(200),
            password: V.newPassword,
          })
          .parse(payload);
        const key = `account:${this.user!.id}`;
        const attempt = this.failures.get(key);
        if (attempt && attempt.until > Date.now())
          throw new Error("Too many attempts. Try again later.");
        const user = this.one(
          "SELECT password_hash FROM users WHERE id=?",
          this.user!.id,
        );
        if (!verifyPassword(p.current, user.password_hash)) {
          this.failures.set(key, {
            count: (attempt?.count || 0) + 1,
            until: 0,
          });
          this.audit("password_change_failed", {});
          throw new Error("Current password is incorrect.");
        }
        this.failures.delete(key);
        const passwordHash = hashPassword(p.password);
        this.run(
          "UPDATE users SET password_hash=? WHERE id=?",
          passwordHash,
          this.user!.id,
        );
        this.sessionPasswordHash = passwordHash;
        this.audit("password_changed", {});
        this.financeAccess = null;
        return;
      }
      case "audit":
        this.requireAdmin();
        return this.all(
          "SELECT a.*,u.name AS user FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 1000",
        );
      default:
        throw new Error("Unknown operation.");
    }
  }
}
