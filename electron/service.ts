import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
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
import { validSellingQuantity, sellingQuantityError } from "../shared/selling";
import { packetEnabled, saleMultiplier } from "../shared/diapers";
import {
  isMobileService,
  isMobileServiceCategory,
  isVariableMobileService,
} from "../shared/mobile-services";
import {
  mobileWallets,
  ensureMobileWallet,
  receiveMobilePurchase,
  mobileWalletDetails,
  recordMobileBalance,
  configureProductMobileBalance,
  prepareMobileSale,
  consumeMobileBalance,
  refundMobileBalance,
} from "./mobile-services";
import {
  findMatchingProduct,
  matchingProducts,
} from "../shared/product-identity";
import { canonicalProductId } from "./product-merge";
import { assertUnchangedRetry } from "./request-retry";
import { deletePreview, deleteRecord } from "./deletion";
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
const draftIdentity = (product: Row) =>
  product.barcode
    ? `barcode:${product.barcode}`
    : product.variant
      ? JSON.stringify([
          product.category_id,
          product.name.toLowerCase(),
          product.variant.toLowerCase(),
          (product.brand || "").trim().toLowerCase(),
        ])
      : null;
const draftDescription = (product: Row) =>
  JSON.stringify([
    product.category_id,
    product.unit_id,
    product.name.trim().toLowerCase(),
    (product.variant || "").trim().toLowerCase(),
    (product.brand || "").trim().toLowerCase(),
  ]);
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
          "SELECT * FROM settings WHERE key NOT IN ('finance_password_hash','backup_encryption_key')",
        ).map((r) => [r.key, JSON.parse(r.value)]),
      ),
    };
  }
  requireAdmin() {
    this.requireUser();
    if (this.user?.role !== "admin")
      throw new Error("Administrator permission required.");
  }
  confirmAdministrator(password: string) {
    this.requireAdmin();
    const key = `account:${this.user!.id}`;
    const attempt = this.failures.get(key);
    if (attempt && attempt.until > Date.now())
      throw new Error("Too many attempts. Try again later.");
    const row = this.one(
      "SELECT password_hash FROM users WHERE id=?",
      this.user!.id,
    );
    if (!verifyPassword(password, row.password_hash)) {
      this.failures.set(key, { count: (attempt?.count || 0) + 1, until: 0 });
      this.audit("administrator_confirmation_failed", {});
      throw new Error("Administrator password is incorrect.");
    }
    this.failures.delete(key);
  }
  private generateRecoveryCode(payload: unknown) {
    const p = z
      .object({ administrator_password: z.string().min(1).max(200) })
      .parse(payload);
    this.confirmAdministrator(p.administrator_password);
    const code = randomBytes(32).toString("hex");
    this.db.transaction(() => {
      this.run(
        "INSERT INTO account_recovery_codes(user_id,code_hash) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET code_hash=excluded.code_hash,created_at=CURRENT_TIMESTAMP,used_at=NULL",
        this.user!.id,
        createHash("sha256").update(code).digest("hex"),
      );
      this.audit("owner_recovery_code_generated", { user_id: this.user!.id });
    })();
    return {
      code: code
        .toUpperCase()
        .match(/.{1,8}/g)!
        .join("-"),
    };
  }
  private recoverAccount(payload: unknown) {
    const p = z
      .object({
        username: V.text,
        code: z.string().max(200),
        password: V.newPassword,
        confirm_password: z.string().max(200),
      })
      .parse(payload);
    if (p.password !== p.confirm_password)
      throw new Error("Passwords do not match.");
    if (this.user) throw new Error("Sign out before recovering an account.");
    const account = this.one(
      "SELECT u.* FROM users u JOIN roles r ON r.id=u.role_id WHERE u.username=? COLLATE NOCASE AND r.name='admin' AND u.active=1",
      p.username,
    );
    const key = `recovery:${account?.id || "unknown"}`;
    const attempt = this.failures.get(key);
    const message =
      "Recovery details are incorrect or temporarily locked. Use an unused owner recovery code.";
    if (attempt && attempt.until > Date.now()) throw new Error(message);
    const saved = account
      ? this.one(
          "SELECT * FROM account_recovery_codes WHERE user_id=? AND used_at IS NULL",
          account.id,
        )
      : null;
    const hash = createHash("sha256")
      .update(p.code.replace(/[\s-]/g, "").toLowerCase())
      .digest("hex");
    if (
      !saved ||
      !timingSafeEqual(
        Buffer.from(hash, "hex"),
        Buffer.from(saved.code_hash, "hex"),
      )
    ) {
      this.failures.set(key, { count: (attempt?.count || 0) + 1, until: 0 });
      this.audit("owner_recovery_failed", {});
      throw new Error(message);
    }
    const passwordHash = hashPassword(p.password);
    this.db.transaction(() => {
      if (
        !this.run(
          "UPDATE account_recovery_codes SET used_at=CURRENT_TIMESTAMP WHERE user_id=? AND code_hash=? AND used_at IS NULL",
          account.id,
          hash,
        ).changes
      )
        throw new Error(message);
      this.run(
        "UPDATE users SET password_hash=? WHERE id=?",
        passwordHash,
        account.id,
      );
      this.audit("owner_account_recovered", { user_id: account.id });
      this.failures.delete(key);
      this.failures.delete(`account:${account.id}`);
    })();
    this.lockSession("account_recovered");
    return true;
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
    this.db.transaction(() => {
      let session = this.one(
        "SELECT * FROM cash_sessions WHERE closed_at IS NULL",
      );
      if (!session) {
        const previous = this.one(
          "SELECT id,closing FROM cash_sessions WHERE closed_at IS NOT NULL ORDER BY id DESC LIMIT 1",
        );
        const opening = previous?.closing ?? 0;
        const id = Number(
          this.run(
            "INSERT INTO cash_sessions(user_id,opening) VALUES(?,?)",
            this.user!.id,
            opening,
          ).lastInsertRowid,
        );
        session = { id };
        this.audit("cash_tracking_started", {
          opening,
          previous_session_id: previous?.id ?? null,
        });
      }
      this.run(
        "INSERT INTO cash_movements(session_id,amount,type,reference,user_id) VALUES(?,?,?,?,?)",
        session.id,
        amount,
        type,
        reference,
        this.user!.id,
      );
    })();
  }
  method(method: string) {
    if (!(this.settings().payment_methods as string[]).includes(method))
      throw new Error("Select a configured payment method.");
  }
  invoice(prefix: string, table: "sales" | "purchases" | "sale_returns") {
    const next =
      table === "purchases"
        ? this.one(
            "SELECT MAX(COALESCE((SELECT MAX(id) FROM purchases),0),COALESCE((SELECT seq FROM sqlite_sequence WHERE name='purchases'),0))+1 AS n",
          ).n
        : this.one(`SELECT COALESCE(MAX(id),0)+1 AS n FROM ${table}`).n;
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
    const initialized = !!this.one("SELECT id FROM users LIMIT 1");
    const settings = initialized ? this.settings() : {};
    return {
      initialized,
      business: initialized
        ? {
            business_name: settings.business_name,
            logo_data: settings.logo_data || "",
            legacy_branding: settings.branding_mode !== "client",
          }
        : null,
      user: this.user,
    };
  }
  setup(payload: unknown) {
    const registration = V.registration.safeParse(payload);
    if (!registration.success)
      throw new Error(
        registration.error.issues.map((issue) => issue.message).join("\n"),
      );
    const data = registration.data;
    return this.db.transaction(() => {
      if (this.status().initialized)
        throw new Error("Administrator already configured.");
      const business = {
        business_name: data.business_name || `${data.name}'s store`,
        address: data.address,
        phone: data.phone,
        branding_mode: "client",
      };
      for (const [key, value] of Object.entries(business))
        this.run(
          "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
          key,
          JSON.stringify(value),
        );
      this.run(
        "INSERT INTO users(username,name,password_hash,role_id) VALUES(?,?,?,1)",
        data.username,
        data.name,
        hashPassword(data.password),
      );
      this.audit("setup", {
        username: data.username,
        business_name: business.business_name,
      });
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
      `SELECT p.*,c.name AS category,u.name AS unit,COALESCE(br.name,'') AS brand,COALESCE(f.name,'') AS family_name,COALESCE((SELECT code FROM barcodes WHERE product_id=p.id LIMIT 1),'') AS barcode,COALESCE((SELECT SUM(remaining) FROM product_batches b WHERE b.product_id=p.id AND b.status='available'),0) AS stock,COALESCE((SELECT SUM(remaining) FROM product_batches b WHERE b.product_id=p.id AND b.status='available' AND (b.expiry_date IS NULL OR b.expiry_date>=date('now','localtime'))),0) AS sellable_stock,(SELECT MIN(expiry_date) FROM product_batches b WHERE b.product_id=p.id AND b.status='available' AND b.remaining>0) AS next_expiry FROM products p JOIN categories c ON c.id=p.category_id JOIN units u ON u.id=p.unit_id LEFT JOIN brands br ON br.id=p.brand_id LEFT JOIN product_families f ON f.id=p.family_id WHERE NOT EXISTS(SELECT 1 FROM product_aliases WHERE product_id=p.id) ORDER BY p.name`,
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
        if (existing) {
          if (!existing.product_id)
            throw new Error(
              "This product was permanently deleted. Start a new product entry.",
            );
          return existing.product_id;
        }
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
      if (
        opening &&
        !validSellingQuantity(opening.quantity, unit?.name || "Piece")
      )
        throw new Error(sellingQuantityError(unit?.name || "Piece"));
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
      if (p.id && canonicalProductId(this.db, p.id) !== p.id)
        throw new Error(
          "This product was combined with an existing item. Reopen the current product to edit it.",
        );
      const existingProduct = p.id
        ? this.one(
            "SELECT p.*,f.name AS family_name FROM products p LEFT JOIN product_families f ON f.id=p.family_id WHERE p.id=?",
            p.id,
          )
        : null;
      if (p.id && !existingProduct) throw new Error("Product not found.");
      p.service_type ??=
        existingProduct?.service_type ||
        (isMobileServiceCategory(category?.name) ? "easyload" : "");
      p.mobile_wallet_id ??= existingProduct?.mobile_wallet_id || null;
      p.service_debit ??= existingProduct?.service_debit || 0;
      p.service_variable_price ??= !!existingProduct?.service_variable_price;
      if (
        existingProduct &&
        isMobileService(existingProduct) !== isMobileService(p) &&
        this.one(
          "SELECT 1 FROM product_batches WHERE product_id=? UNION ALL SELECT 1 FROM sale_items WHERE product_id=? UNION ALL SELECT 1 FROM purchase_items WHERE product_id=? UNION ALL SELECT 1 FROM mobile_purchase_items WHERE product_id=? LIMIT 1",
          p.id!,
          p.id!,
          p.id!,
          p.id!,
        )
      )
        throw new Error(
          "A product with stock or sales history cannot switch between a service and a physical product. Create a new service product.",
        );
      if (isMobileService(p)) {
        if (p.mobile_purchase && p.mobile_balance === undefined)
          throw new Error(
            "Reopen the product form before recording a load purchase.",
          );
        if (opening)
          throw new Error(
            "Mobile services use a provider balance, not physical opening stock.",
          );
        if (unit?.name !== "Service")
          throw new Error("Mobile services must use the Service selling unit.");
        if (p.mobile_balance !== undefined)
          p.mobile_wallet_id = configureProductMobileBalance(this, {
            mobile_wallet_id: p.mobile_wallet_id,
            mobile_balance: p.mobile_balance,
            mobile_balance_expected: p.mobile_balance_expected,
            mobile_balance_request_id: p.mobile_balance_request_id,
            mobile_purchase: p.mobile_purchase,
          });
        else p.mobile_wallet_id = ensureMobileWallet(this, p.mobile_wallet_id);
        const wallet =
          p.mobile_wallet_id &&
          this.one(
            "SELECT w.id,w.balance,w.cost_balance,b.name AS provider FROM mobile_wallets w JOIN brands b ON b.id=w.brand_id WHERE w.id=?",
            p.mobile_wallet_id,
          );
        if (!wallet)
          throw new Error(
            "Enter the total available balance for this mobile service.",
          );
        if (!isVariableMobileService(p) && !p.service_debit)
          throw new Error(
            "Enter the provider balance used by this direct package.",
          );
        if (!isVariableMobileService(p) && !p.selling_price)
          throw new Error(
            "Enter a customer price greater than zero for this package.",
          );
        p.brand = wallet.provider;
        const loadPurchase =
          p.service_type === "easyload" &&
          p.mobile_purchase &&
          "selling_price" in p.mobile_purchase
            ? p.mobile_purchase
            : undefined;
        if (loadPurchase?.selling_price) {
          p.purchase_price = loadPurchase.purchase_price;
          p.selling_price = loadPurchase.selling_price;
        } else if (p.service_type === "easyload" && existingProduct) {
          p.purchase_price = existingProduct.purchase_price;
          p.selling_price = existingProduct.selling_price;
        } else
          p.purchase_price = wallet.balance
            ? V.money.parse(
                V.prorate(
                  wallet.cost_balance,
                  isVariableMobileService(p) ? 10_000 : p.service_debit || 0,
                  wallet.balance,
                ),
              )
            : 0;
        p.min_stock = 0;
        p.expiry_tracking = false;
        p.packet_size = 0;
        p.packet_price = 0;
      } else {
        if (unit?.name === "Service" || isMobileServiceCategory(category?.name))
          throw new Error(
            "Choose Easyload or Direct package for a Mobile Services product.",
          );
        p.mobile_wallet_id = null;
        p.service_debit = 0;
        p.service_variable_price = false;
      }
      p.packet_size ??= existingProduct?.packet_size || 0;
      p.packet_price ??= existingProduct?.packet_price || 0;
      if (
        (p.packet_size || p.packet_price) &&
        (unit?.name !== "Piece" || Number(p.packet_size) < 2)
      )
        throw new Error(
          "Packet sales require Piece as the stock unit and at least two pieces per packet.",
        );
      const candidates = p.id
        ? []
        : this.all(
            `SELECT p.*,COALESCE(b.name,'') AS brand,COALESCE(f.name,'') AS family_name,
        COALESCE((SELECT code FROM barcodes WHERE product_id=p.id LIMIT 1),'') AS barcode
        FROM products p LEFT JOIN brands b ON b.id=p.brand_id
        LEFT JOIN product_families f ON f.id=p.family_id
        WHERE p.active=1 AND p.category_id=? AND p.unit_id=?
        AND NOT EXISTS(SELECT 1 FROM product_aliases WHERE product_id=p.id)`,
            p.category_id,
            p.unit_id,
          );
      const reused = findMatchingProduct(candidates, p);
      if (
        !p.id &&
        !p.barcode &&
        !reused &&
        matchingProducts(candidates, p).length > 1
      )
        throw new Error(
          "Several products match this name. Select the existing item or scan its barcode before receiving stock.",
        );
      if (opening && reused?.expiry_tracking && !opening.expiry_date)
        throw new Error(`Expiry date required for ${reused.name}.`);
      if (p.barcode) {
        const duplicate = this.one(
          "SELECT p.name FROM barcodes b JOIN products p ON p.id=b.product_id WHERE b.code=? AND b.product_id<>?",
          p.barcode,
          p.id || reused?.id || 0,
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
      let brandId: number | null = null;
      if (p.brand) {
        this.run("INSERT OR IGNORE INTO brands(name) VALUES(?)", p.brand);
        brandId = this.one(
          "SELECT id FROM brands WHERE name=? COLLATE NOCASE",
          p.brand,
        ).id;
      }
      let familyId: number | null = reused?.family_id || null;
      let displayName = reused?.name || p.name;
      if (p.variant && !reused) {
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
            "SELECT id FROM products WHERE family_id=? AND variant=? COLLATE NOCASE AND COALESCE(brand_id,0)=? AND id<>?",
            familyId,
            p.variant,
            brandId || 0,
            p.id || 0,
          )
        )
          throw new Error(
            "This product subtype already exists in this category. Edit its existing entry instead.",
          );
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
        p.packet_size,
        p.packet_price,
        p.service_type,
        p.mobile_wallet_id,
        p.service_debit,
        Number(p.service_variable_price),
      ];
      let productId = p.id || reused?.id;
      if (p.id) {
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
          "UPDATE products SET name=?,category_id=?,brand_id=?,unit_id=?,purchase_price=?,selling_price=?,min_stock=?,expiry_tracking=?,description=?,active=?,family_id=?,variant=?,packet_size=?,packet_price=?,service_type=?,mobile_wallet_id=?,service_debit=?,service_variable_price=? WHERE id=?",
          ...values,
          productId,
        );
      } else if (!reused)
        productId = Number(
          this.run(
            "INSERT INTO products(name,category_id,brand_id,unit_id,purchase_price,selling_price,min_stock,expiry_tracking,description,active,family_id,variant,packet_size,packet_price,service_type,mobile_wallet_id,service_debit,service_variable_price) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            ...values,
          ).lastInsertRowid,
        );
      if (
        !p.id &&
        !reused &&
        this.one(
          "SELECT 1 FROM product_batches WHERE product_id=? UNION ALL SELECT 1 FROM barcodes WHERE product_id=? UNION ALL SELECT 1 FROM product_aliases WHERE product_id=? OR canonical_id=? LIMIT 1",
          productId!,
          productId!,
          productId!,
          productId!,
        )
      )
        throw new Error(
          "Existing records reference a removed product. Check database integrity before adding a new product.",
        );
      if (reused) {
        if (p.barcode && !reused.barcode)
          this.run(
            "INSERT INTO barcodes(product_id,code) VALUES(?,?)",
            productId,
            p.barcode,
          );
      } else if (!p.id || barcodeProvided) {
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
  private assertPurchaseRequestActive(requestId: string) {
    if (
      this.one(
        "SELECT 1 FROM operation_requests WHERE operation='deleted_purchase' AND request_id=?",
        requestId,
      )
    )
      throw new Error(
        "This purchase was permanently deleted. Start a new purchase.",
      );
  }
  purchaseProduct(payload: unknown) {
    this.requireAdmin();
    const p = V.productPurchase.parse(payload);
    this.assertPurchaseRequestActive(p.purchase.request_id);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(p))
      .digest("hex");
    return this.db.transaction(() => {
      const existing = this.one(
        "SELECT id FROM purchases WHERE request_id=?",
        p.purchase.request_id,
      );
      let productId: number;
      let purchaseId: number;
      if (existing) {
        const items = this.purchaseDetail(existing.id).items as Row[];
        const recorded = this.one(
          "SELECT details FROM audit_logs WHERE action='product_purchase_completed' AND json_extract(details,'$.purchase_id')=? ORDER BY id DESC LIMIT 1",
          existing.id,
        );
        const marker = recorded ? JSON.parse(recorded.details) : null;
        if (
          items.length !== 1 ||
          !marker ||
          marker.fingerprint !== fingerprint ||
          canonicalProductId(this.db, marker.product_id) !== items[0].product_id
        )
          throw new Error(
            "This purchase request was already used for different details. Reload before recording another purchase.",
          );
        productId = items[0].product_id;
        purchaseId = existing.id;
      } else {
        productId = this.saveProduct(p.product);
        const { quantity, expiry_date, total_cost, ...purchase } = p.purchase;
        purchaseId = this.completePurchase({
          ...purchase,
          items: [
            {
              product_id: productId,
              quantity,
              unit_cost: p.product.purchase_price,
              expiry_date,
              ...(total_cost !== undefined ? { total_cost } : {}),
            },
          ],
        });
        this.audit("product_purchase_completed", {
          product_id: productId,
          purchase_id: purchaseId,
          request_id: p.purchase.request_id,
          fingerprint,
        });
      }
      const summary = this.one(
        "SELECT p.id AS purchase_id,p.invoice,COALESCE(s.name,p.supplier_name) AS supplier_name,p.total,p.paid,(p.total-p.paid) AS unpaid FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=?",
        purchaseId,
      );
      return { product_id: productId, ...summary };
    })();
  }
  receiveStock(payload: unknown) {
    this.requireAdmin();
    const p = V.receivedPurchase.parse(payload);
    this.assertPurchaseRequestActive(p.request_id);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(p))
      .digest("hex");
    return this.db.transaction(() => {
      const existing = this.one(
        "SELECT id FROM purchases WHERE request_id=?",
        p.request_id,
      );
      let productIds: number[];
      let purchaseId: number;
      if (existing) {
        const items = this.purchaseDetail(existing.id).items as Row[];
        const recorded = this.one(
          "SELECT details FROM audit_logs WHERE action='stock_receipt_completed' AND json_extract(details,'$.purchase_id')=? ORDER BY id DESC LIMIT 1",
          existing.id,
        );
        const marker = recorded ? JSON.parse(recorded.details) : null;
        productIds = items.map((item) => item.product_id);
        if (
          !marker ||
          marker.fingerprint !== fingerprint ||
          items.length !== p.items.length ||
          !Array.isArray(marker.product_ids) ||
          JSON.stringify(
            marker.product_ids.map((id: number) =>
              canonicalProductId(this.db, id),
            ),
          ) !== JSON.stringify(productIds)
        )
          throw new Error(
            "This purchase request was already used for different details. Reload before recording another purchase.",
          );
        purchaseId = existing.id;
      } else {
        const items = p.items.map(({ product, product_id, ...item }) => ({
          ...item,
          product_id: product_id ?? this.saveProduct(product),
        }));
        productIds = items.map((item) => item.product_id);
        purchaseId = this.completePurchase({ ...p, items });
        this.audit("stock_receipt_completed", {
          purchase_id: purchaseId,
          request_id: p.request_id,
          product_ids: productIds,
          fingerprint,
        });
      }
      const summary = this.one(
        "SELECT id AS purchase_id,invoice,total,paid,(total-paid) AS unpaid FROM purchases WHERE id=?",
        purchaseId,
      );
      return { ...summary, product_ids: productIds };
    })();
  }
  private registerPurchaseProduct(product: Row) {
    const identity = draftIdentity(product);
    if (!identity) return null;
    const description = draftDescription(product);
    const link = this.one(
      "SELECT * FROM purchase_product_links WHERE identity=?",
      identity,
    );
    if (link && link.description !== description)
      throw new Error(
        "This pending barcode or subtype belongs to different product details. Select the correct existing product or use a different barcode.",
      );
    this.run(
      "INSERT OR IGNORE INTO purchase_product_links(identity,description) VALUES(?,?)",
      identity,
      description,
    );
    return this.one(
      "SELECT * FROM purchase_product_links WHERE identity=?",
      identity,
    );
  }
  private receivePurchaseProduct(product: Row) {
    const link = this.registerPurchaseProduct(product);
    if (link?.product_id) return canonicalProductId(this.db, link.product_id);
    const candidate = product.barcode
      ? this.one(
          "SELECT p.*,COALESCE(f.name,p.name) AS name,COALESCE(b.name,'') AS brand FROM barcodes c JOIN products p ON p.id=c.product_id LEFT JOIN product_families f ON f.id=p.family_id LEFT JOIN brands b ON b.id=p.brand_id WHERE c.code=?",
          product.barcode,
        )
      : product.variant
        ? this.one(
            "SELECT p.*,f.name AS name,COALESCE(b.name,'') AS brand FROM products p JOIN product_families f ON f.id=p.family_id LEFT JOIN brands b ON b.id=p.brand_id WHERE f.category_id=? AND f.name=? COLLATE NOCASE AND p.variant=? COLLATE NOCASE AND COALESCE(b.name,'')=? COLLATE NOCASE",
            product.category_id,
            product.name,
            product.variant,
            product.brand || "",
          )
        : null;
    if (candidate && draftDescription(candidate) !== draftDescription(product))
      throw new Error(
        "This barcode or subtype now belongs to a different product. Resolve this purchase line to the correct existing product before receiving it.",
      );
    const id = candidate?.id ?? this.saveProduct(product);
    if (link)
      this.run(
        "UPDATE purchase_product_links SET product_id=? WHERE identity=?",
        id,
        link.identity,
      );
    return id as number;
  }
  resolvePurchaseProduct(payload: unknown) {
    this.requireAdmin();
    const p = z
      .object({
        purchase_id: V.id,
        line_index: z.number().int().min(0),
        product_id: V.id,
      })
      .strict()
      .parse(payload);
    return this.db.transaction(() => {
      const purchase = this.purchaseDetail(p.purchase_id);
      if (purchase.inventory_status !== "pending")
        throw new Error("Only pending purchase lines can be resolved.");
      const document = this.one(
        "SELECT data FROM purchase_documents WHERE purchase_id=?",
        p.purchase_id,
      );
      const saved = JSON.parse(document.data);
      const item = saved.items[p.line_index];
      const product = this.one(
        "SELECT * FROM products WHERE id=? AND active=1",
        p.product_id,
      );
      if (
        !item ||
        !product ||
        product.unit_id !== item.unit_id ||
        !!item.service_value !== isMobileService(product)
      )
        throw new Error(
          "Choose an active product with the same selling unit as this purchase line.",
        );
      saved.resolved_product_ids = {
        ...saved.resolved_product_ids,
        [p.line_index]: p.product_id,
      };
      this.run(
        "UPDATE purchase_documents SET data=? WHERE purchase_id=?",
        JSON.stringify(saved),
        p.purchase_id,
      );
      this.audit("purchase_product_resolved", p);
      return this.purchaseDetail(p.purchase_id);
    })();
  }
  private validatePurchaseService(
    product: Row,
    item: {
      quantity: number;
      service_value?: number;
      expiry_date: string | null;
      total_cost?: number;
      batch_number: string;
    },
  ) {
    const mobile =
      isMobileService(product) || isMobileServiceCategory(product.category);
    if (mobile) {
      if (
        product.unit !== "Service" ||
        item.quantity !== 1000 ||
        !item.service_value
      )
        throw new Error(
          "Mobile purchases require one service entry and a selling price / load value greater than zero.",
        );
      if (
        item.expiry_date ||
        item.batch_number ||
        item.total_cost !== undefined
      )
        throw new Error(
          "Mobile load purchases use a money balance without a physical batch or expiry date.",
        );
    } else if (item.service_value !== undefined)
      throw new Error(
        "Load value can only be entered for a mobile service purchase.",
      );
    return mobile;
  }
  savePurchase(payload: unknown) {
    this.requireAdmin();
    const p = V.receivedPurchase.parse(payload);
    this.assertPurchaseRequestActive(p.request_id);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(p))
      .digest("hex");
    return this.db.transaction(() => {
      const existing = this.one(
        "SELECT id FROM purchases WHERE request_id=?",
        p.request_id,
      );
      if (existing) {
        const document = this.one(
          "SELECT fingerprint FROM purchase_documents WHERE purchase_id=?",
          existing.id,
        );
        if (document?.fingerprint !== fingerprint)
          throw new Error(
            "This purchase request was already used for different details. Reload before recording another purchase.",
          );
        return this.purchaseDetail(existing.id);
      }
      this.method(p.payment_method);
      if (!this.one("SELECT id FROM suppliers WHERE id=?", p.supplier_id))
        throw new Error("Supplier not found.");
      if (p.date > today())
        throw new Error("Purchase date cannot be in the future.");
      const barcodes = new Set<string>();
      const variants = new Set<string>();
      const items = p.items.map((item) => {
        const product = item.product
          ? {
              ...item.product,
              category: this.one(
                "SELECT name FROM categories WHERE id=?",
                item.product.category_id,
              )?.name,
              unit: this.one(
                "SELECT name FROM units WHERE id=?",
                item.product.unit_id,
              )?.name,
            }
          : this.one(
              "SELECT p.*,c.name AS category,u.name AS unit FROM products p JOIN categories c ON c.id=p.category_id JOIN units u ON u.id=p.unit_id WHERE p.id=?",
              item.product_id,
            );
        if (!product?.active || !product.category || !product.unit)
          throw new Error("Product, category or selling unit unavailable.");
        const mobile = this.validatePurchaseService(product, item);
        if (
          mobile &&
          item.product &&
          (item.product.mobile_purchase ||
            item.product.mobile_balance !== undefined)
        )
          throw new Error(
            "Enter load on the purchase line. It is credited only when this bill is added to inventory.",
          );
        if (!validSellingQuantity(item.quantity, product.unit))
          throw new Error(
            `${product.name}: ${sellingQuantityError(product.unit)}`,
          );
        if (isChickenCategory(product.category) && product.unit !== "Kilogram")
          throw new Error(
            "Chicken products must use Kilogram as their selling unit.",
          );
        if (item.product?.barcode) {
          if (
            barcodes.has(item.product.barcode) ||
            this.one(
              "SELECT id FROM barcodes WHERE code=?",
              item.product.barcode,
            )
          )
            throw new Error(
              "This barcode is already assigned. Select its existing product or use a different barcode.",
            );
          barcodes.add(item.product.barcode);
        }
        if (item.product?.variant) {
          const key = JSON.stringify([
            product.category_id,
            product.name.toLowerCase(),
            product.variant.toLowerCase(),
            (product.brand || "").toLowerCase(),
          ]);
          if (
            variants.has(key) ||
            this.one(
              "SELECT p.id FROM products p JOIN product_families f ON f.id=p.family_id LEFT JOIN brands b ON b.id=p.brand_id WHERE f.category_id=? AND f.name=? COLLATE NOCASE AND p.variant=? COLLATE NOCASE AND COALESCE(b.name,'')=? COLLATE NOCASE",
              product.category_id,
              product.name,
              product.variant,
              product.brand || "",
            )
          )
            throw new Error(
              "This product subtype already exists. Select its existing product instead.",
            );
          variants.add(key);
        }
        const baseName = item.product?.variant
          ? `${product.name} · ${product.variant}`
          : product.name;
        const company =
          product.brand ||
          (product.brand_id
            ? this.one("SELECT name FROM brands WHERE id=?", product.brand_id)
                ?.name
            : "");
        const name = company ? `${baseName} · ${company}` : baseName;
        if (baseName.length > 200)
          throw new Error(
            "Product name and subtype together must be 200 characters or fewer.",
          );
        if (product.expiry_tracking && !item.expiry_date)
          throw new Error(`Expiry date required for ${name}.`);
        if (item.expiry_date && item.expiry_date < p.date)
          throw new Error("Expiry cannot precede purchase date.");
        if (
          item.total_cost !== undefined &&
          !isWeighedChicken(product.category, product.unit)
        )
          throw new Error(
            "Total purchase cost entry requires a Chicken product sold by Kilogram.",
          );
        const unitCost =
          item.total_cost === undefined
            ? item.unit_cost
            : V.money.parse(V.prorate(item.total_cost, 1000, item.quantity));
        if (item.product) this.registerPurchaseProduct(item.product);
        return {
          product_id: item.product_id ?? null,
          product: name,
          unit: product.unit,
          unit_id: product.unit_id,
          quantity: item.quantity,
          unit_cost: unitCost,
          total: item.total_cost ?? V.rounded(unitCost, item.quantity),
          batch_number: item.batch_number,
          expiry_date: item.expiry_date,
          ...(mobile ? { service_value: item.service_value } : {}),
        };
      });
      const total = V.money.parse(
        items.reduce((sum, item) => sum + item.total, 0),
      );
      if (p.paid > total)
        throw new Error("Paid amount exceeds purchase total.");
      const invoice = this.invoice("PUR", "purchases");
      const id = Number(
        this.run(
          "INSERT INTO purchases(invoice,supplier_id,date,total,paid,reference,payment_method,user_id,request_id,inventory_status) VALUES(?,?,?,?,?,?,?,?,?,'pending')",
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
      this.run(
        "INSERT INTO purchase_documents(purchase_id,fingerprint,data) VALUES(?,?,?)",
        id,
        fingerprint,
        JSON.stringify({ request: p, items }),
      );
      this.run(
        "UPDATE suppliers SET balance=balance+? WHERE id=?",
        total - p.paid,
        p.supplier_id,
      );
      if (p.paid)
        this.run(
          "INSERT INTO payments(kind,supplier_id,purchase_id,amount,payment_method,user_id,date) VALUES('purchase',?,?,?,?,?,?)",
          p.supplier_id,
          id,
          p.paid,
          p.payment_method,
          this.user!.id,
          p.date,
        );
      this.cash(-p.paid, "purchase", invoice, p.payment_method);
      this.audit("purchase_saved", { id, total, inventory_status: "pending" });
      return this.purchaseDetail(id);
    })();
  }
  stockPurchase(payload: unknown) {
    this.requireAdmin();
    const id = V.id.parse(payload);
    return this.db.transaction(() => {
      const purchase = this.purchaseDetail(id);
      if (purchase.inventory_status === "received") return purchase;
      const document = this.one(
        "SELECT data FROM purchase_documents WHERE purchase_id=?",
        id,
      );
      if (!document) throw new Error("Saved purchase details are unavailable.");
      const saved = JSON.parse(document.data);
      const request = V.receivedPurchase.parse(saved.request);
      const items = request.items.map((item, index) => {
        const productId = canonicalProductId(
          this.db,
          saved.resolved_product_ids?.[index] ??
            item.product_id ??
            this.receivePurchaseProduct(item.product!),
        );
        const product = this.one(
          "SELECT p.*,u.name AS unit,c.name AS category FROM products p JOIN units u ON u.id=p.unit_id JOIN categories c ON c.id=p.category_id WHERE p.id=?",
          productId,
        );
        if (!product?.active)
          throw new Error(
            "A purchased product is unavailable. Reactivate it before adding this purchase to inventory.",
          );
        if (product.unit_id !== saved.items[index].unit_id)
          throw new Error(
            "A purchased product's selling unit has changed. Restore its original unit before adding this purchase to inventory.",
          );
        this.validatePurchaseService(product, item);
        if (isChickenCategory(product.category) && product.unit !== "Kilogram")
          throw new Error(
            "Chicken products must use Kilogram as their selling unit.",
          );
        if (product.expiry_tracking && !item.expiry_date)
          throw new Error(
            `Expiry date required for ${product.name}. Restore its purchase-time expiry setting before receiving this bill.`,
          );
        return {
          ...item,
          product_id: productId,
          unit_cost: saved.items[index].unit_cost,
        };
      });
      this.addPurchaseStock(purchase, items);
      this.run(
        "UPDATE purchases SET inventory_status='received',received_at=datetime('now','localtime') WHERE id=?",
        id,
      );
      this.audit("purchase_stock_received", {
        id,
        product_ids: items.map((item) => item.product_id),
      });
      return this.purchaseDetail(id);
    })();
  }
  purchaseDetail(id: number): Row {
    const purchase = this.one(
      "SELECT p.*,COALESCE(s.name,NULLIF(p.supplier_name,''),'Deleted supplier') AS supplier FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=?",
      id,
    );
    if (!purchase) throw new Error("Purchase invoice not found.");
    const stocked = this.all(
      `
      SELECT i.id,i.purchase_id,i.product_id,i.batch_id,i.quantity,i.unit_cost,i.total,
        i.product_name AS product,i.unit_name AS unit,i.line_index,0 AS service_value,b.batch_number,b.expiry_date
      FROM purchase_items i JOIN product_batches b ON b.id=i.batch_id WHERE i.purchase_id=?
      UNION ALL
      SELECT m.id,m.purchase_id,m.product_id,NULL,m.quantity,m.unit_cost,m.total,
        m.product_name,m.unit_name,m.line_index,m.service_value,'',NULL
      FROM mobile_purchase_items m WHERE m.purchase_id=? ORDER BY line_index`,
      id,
      id,
    );
    const stockedByLine = new Map(
      stocked.map((item) => [item.line_index, item]),
    );
    const document = this.one(
      "SELECT data FROM purchase_documents WHERE purchase_id=?",
      id,
    );
    const saved = document ? JSON.parse(document.data) : null;
    const items = saved
      ? (saved.items as Row[]).map((item, index) => ({
          ...item,
          ...stockedByLine.get(index),
          product: item.product,
          unit: item.unit,
          resolved_product_id: saved.resolved_product_ids?.[index] ?? null,
        }))
      : stocked;
    return { ...purchase, unpaid: purchase.total - purchase.paid, items };
  }
  private addPurchaseStock(
    purchase: Row,
    items: z.infer<typeof V.purchase>["items"],
  ) {
    for (const [index, item] of items.entries()) {
      const lineTotal =
        item.total_cost ?? V.rounded(item.unit_cost, item.quantity);
      const product = this.one(
        "SELECT p.*,u.name AS unit,c.name AS category FROM products p JOIN units u ON u.id=p.unit_id JOIN categories c ON c.id=p.category_id WHERE p.id=?",
        item.product_id,
      );
      if (this.validatePurchaseService(product, item)) {
        receiveMobilePurchase(this, purchase, item, index);
        continue;
      }
      const batch = Number(
        this.run(
          "INSERT INTO product_batches(product_id,purchase_id,batch_number,purchase_date,expiry_date,received,remaining,unit_cost,supplier_id,cost_remaining) VALUES(?,?,?,?,?,?,?,?,?,?)",
          item.product_id,
          purchase.id,
          item.batch_number || `${purchase.invoice}-${index + 1}`,
          purchase.date,
          item.expiry_date,
          item.quantity,
          item.quantity,
          item.unit_cost,
          purchase.supplier_id,
          lineTotal,
        ).lastInsertRowid,
      );
      this.run(
        "INSERT INTO purchase_items(purchase_id,product_id,batch_id,quantity,unit_cost,total,product_name,unit_name,line_index) VALUES(?,?,?,?,?,?,?,?,?)",
        purchase.id,
        item.product_id,
        batch,
        item.quantity,
        item.unit_cost,
        lineTotal,
        this.one("SELECT name FROM products WHERE id=?", item.product_id).name,
        this.one(
          "SELECT u.name FROM products p JOIN units u ON u.id=p.unit_id WHERE p.id=?",
          item.product_id,
        ).name,
        index,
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
        purchase.invoice,
        "",
        lineTotal,
      );
    }
  }
  private fingerprint(payload: unknown) {
    return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  }
  private checkRetry(
    operation: string,
    requestId: string,
    fingerprint: string,
  ) {
    const saved = this.one(
      "SELECT fingerprint FROM operation_requests WHERE operation=? AND request_id=?",
      operation,
      requestId,
    );
    if (!saved || saved.fingerprint !== fingerprint)
      throw new Error(
        "This request was already saved with different or older details. Open the original invoice or payment to verify it before starting a new transaction.",
      );
  }
  private rememberRequest(
    operation: string,
    requestId: string,
    fingerprint: string,
  ) {
    this.run(
      "INSERT INTO operation_requests(operation,request_id,fingerprint) VALUES(?,?,?)",
      operation,
      requestId,
      fingerprint,
    );
  }
  completePurchase(payload: unknown) {
    this.requireAdmin();
    const p = V.purchase.parse(payload);
    this.assertPurchaseRequestActive(p.request_id);
    const fingerprint = this.fingerprint(p);
    return this.db.transaction(() => {
      const existing = this.one(
        "SELECT id FROM purchases WHERE request_id=?",
        p.request_id,
      );
      if (existing) {
        this.checkRetry("purchase", p.request_id, fingerprint);
        return existing.id;
      }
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
        this.validatePurchaseService(product, item);
        if (!validSellingQuantity(item.quantity, product.unit))
          throw new Error(
            `${product.name}: ${sellingQuantityError(product.unit)}`,
          );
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
      this.addPurchaseStock(
        { id: purchaseId, invoice, date: p.date, supplier_id: p.supplier_id },
        p.items,
      );
      this.run(
        "UPDATE purchases SET received_at=datetime('now','localtime') WHERE id=?",
        purchaseId,
      );
      this.run(
        "UPDATE suppliers SET balance=balance+? WHERE id=?",
        total - p.paid,
        p.supplier_id,
      );
      if (p.paid)
        this.run(
          "INSERT INTO payments(kind,supplier_id,purchase_id,amount,payment_method,user_id,date) VALUES('purchase',?,?,?,?,?,?)",
          p.supplier_id,
          purchaseId,
          p.paid,
          p.payment_method,
          this.user!.id,
          p.date,
        );
      this.cash(-p.paid, "purchase", invoice, p.payment_method);
      this.audit("purchase_completed", { id: purchaseId, total });
      this.rememberRequest("purchase", p.request_id, fingerprint);
      return purchaseId;
    })();
  }
  completeSale(payload: unknown) {
    const p = V.sale.parse(payload);
    const fingerprint = this.fingerprint(p);
    return this.db.transaction(() => {
      const existing = this.one(
        "SELECT id,user_id FROM sales WHERE request_id=?",
        p.request_id,
      );
      if (existing) {
        if (this.user!.role !== "admin" && existing.user_id !== this.user!.id)
          throw new Error("This sale belongs to another cashier.");
        this.checkRetry("sale", p.request_id, fingerprint);
        return this.saleDetail(existing.id);
      }
      const settings = this.settings();
      this.method(p.payment_method);
      const productIds = new Set<string>();
      const availableBatches = new Map<number, Row[]>();
      const availableWallets = new Map<number, Row>();
      const computed = p.items.map((item) => {
        const product = this.one(
          "SELECT p.*,u.name AS unit,COALESCE(br.name,'') AS brand FROM products p JOIN units u ON u.id=p.unit_id LEFT JOIN brands br ON br.id=p.brand_id WHERE p.id=? AND p.active=1",
          item.product_id,
        );
        if (!product) throw new Error("Product unavailable.");
        const service = isMobileService(product);
        const key = service
          ? `service:${item.line_id || `${item.product_id}:${item.service_phone || ""}`}`
          : `${item.product_id}:${item.sale_unit || "base"}`;
        if (productIds.has(key))
          throw new Error("Combine duplicate product lines.");
        productIds.add(key);
        const mobile = service
          ? prepareMobileSale(
              this,
              product,
              item,
              availableWallets,
              this.user!.role === "admin" || !!settings.allow_cashier_price,
            )
          : {
              cost: 0,
              mobile_wallet_id: null,
              service_type: "",
              service_phone: "",
              service_value: 0,
              service_reference: "",
            };
        if (item.sale_unit === "packet" && !packetEnabled(product))
          throw new Error("Packet sales are not configured for this product.");
        if (
          item.sale_unit === "packet" &&
          item.packet_size !== undefined &&
          item.packet_size !== product.packet_size
        )
          throw new Error(
            `The packet count for ${product.name} has changed. Open Piece / packet and confirm the current count before completing this bill.`,
          );
        const multiplier = saleMultiplier(product, item.sale_unit);
        const sellingUnit =
          item.sale_unit === "packet" ? "Packet" : product.unit;
        const stockQuantity = V.quantity.parse(item.quantity * multiplier);
        if (!validSellingQuantity(item.quantity, sellingUnit))
          throw new Error(
            `${product.name}: ${sellingQuantityError(sellingUnit)}`,
          );
        if (
          this.user!.role !== "admin" &&
          !isVariableMobileService(product) &&
          item.unit_price !==
            (item.sale_unit === "packet"
              ? product.packet_price
              : product.selling_price) &&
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
        const batches = service
          ? []
          : availableBatches.get(item.product_id) ||
            this.all(
              "SELECT * FROM product_batches WHERE product_id=? AND status='available' AND remaining>0 AND (expiry_date IS NULL OR expiry_date>=?) ORDER BY expiry_date IS NULL,expiry_date,purchase_date,id",
              item.product_id,
              today(),
            );
        availableBatches.set(item.product_id, batches);
        let needed = service ? 0 : stockQuantity;
        let cost = mobile.cost;
        const allocated: Row[] = [];
        for (const batch of batches) {
          const qty = Math.min(batch.remaining, needed);
          if (qty) {
            const c = V.prorate(batch.cost_remaining, qty, batch.remaining);
            allocated.push({ batch_id: batch.id, quantity: qty, cost: c });
            cost += c;
            needed -= qty;
            batch.remaining -= qty;
            batch.cost_remaining -= c;
          }
          if (!needed) break;
        }
        if (needed)
          throw new Error(
            `Insufficient eligible stock for ${product.name}. Expired or quarantined stock cannot be sold.`,
          );
        return {
          ...item,
          ...mobile,
          product_name: product.brand
            ? `${product.name} · ${product.brand}`
            : product.name,
          units_per_sale: multiplier,
          unit_name: sellingUnit,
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
            "INSERT INTO sale_items(sale_id,product_id,product_name,quantity,unit_price,discount,total,cost,units_per_sale,unit_name,service_type,mobile_wallet_id,service_phone,service_value,service_reference) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            saleId,
            item.product_id,
            item.product_name,
            item.quantity,
            item.unit_price,
            item.discount + share,
            item.total - share,
            item.cost,
            item.units_per_sale,
            item.unit_name,
            item.service_type,
            item.mobile_wallet_id,
            item.service_phone,
            item.service_value,
            item.service_reference,
          ).lastInsertRowid,
        );
        if (item.service_type)
          consumeMobileBalance(this, item, itemId, invoice, fingerprint);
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
      this.rememberRequest("sale", p.request_id, fingerprint);
      return this.saleDetail(saleId);
    })();
  }
  saleDetail(id: number): Row {
    const sale = this.one(
      "SELECT s.*,u.name AS cashier,u.username AS cashier_username,COALESCE(c.name,NULLIF(s.customer_name,'')) AS customer FROM sales s JOIN users u ON u.id=s.user_id LEFT JOIN customers c ON c.id=s.customer_id WHERE s.id=?",
      id,
    );
    if (!sale) throw new Error("Invoice not found.");
    return {
      ...sale,
      items: this.all(
        "SELECT i.*,CASE WHEN i.unit_name<>'' THEN i.unit_name ELSE u.name END AS unit FROM sale_items i LEFT JOIN products p ON p.id=i.product_id LEFT JOIN units u ON u.id=p.unit_id WHERE i.sale_id=?",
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
        if (!validSellingQuantity(item.quantity, original.unit))
          throw new Error(sellingQuantityError(original.unit));
        if (original.service_type && item.restock)
          throw new Error(
            "Mobile services have no physical stock. Only confirm a provider balance refund when the provider has actually reversed the service.",
          );
        if (!original.product_id && !original.service_type && item.restock)
          throw new Error(
            "This product was permanently deleted. Refund without restocking, or add a new product separately.",
          );
        const cumulative = original.returned + item.quantity;
        const refund =
          V.prorate(original.total, cumulative, original.quantity) -
          V.prorate(original.total, original.returned, original.quantity);
        const cost =
          (!original.product_id && !original.service_type) ||
          (original.service_type && !item.restore_mobile_balance)
            ? 0
            : V.prorate(original.cost, cumulative, original.quantity) -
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
        if (original.service_type || !original.product_id) {
          const returnItemId = Number(
            this.run(
              "INSERT INTO sale_return_items(return_id,sale_item_id,quantity,refund,cost,restock,batch_id) VALUES(?,?,?,?,?,0,NULL)",
              returnId,
              original.id,
              line.quantity,
              line.refund,
              line.cost,
            ).lastInsertRowid,
          );
          this.run(
            "UPDATE sale_items SET returned=returned+? WHERE id=?",
            line.quantity,
            original.id,
          );
          if (original.service_type && line.restore_mobile_balance)
            refundMobileBalance(
              this,
              original,
              line.quantity,
              line.cost,
              returnItemId,
              invoice,
            );
          continue;
        }
        const stockQuantity = line.quantity * original.units_per_sale;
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
            stockQuantity,
            stockQuantity,
            V.prorate(line.cost, 1000, stockQuantity),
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
          stockQuantity,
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
          "INSERT INTO payments(kind,customer_id,sale_id,amount,payment_method,note,user_id,party_name) VALUES('refund',?,?,?,?,?,?,?)",
          sale.customer_id,
          sale.id,
          cashRefund,
          p.payment_method,
          invoice,
          this.user!.id,
          sale.customer || "",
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
    const purchases = this.one(`SELECT COALESCE(SUM(total),0) AS total,
      COALESCE(SUM(CASE WHEN date=date('now','localtime') THEN total ELSE 0 END),0) AS today
      FROM purchases`);
    return {
      sales: sales.total - refunds.total,
      expiry_days: this.settings().expiry_days,
      backup_configured: !!this.settings().backup_directory,
      sale_count: sales.count,
      purchases: purchases.total,
      purchases_today: purchases.today,
      expenses,
      products: products.filter((p) => p.active).length,
      stocked_products: products.filter((p) => p.active && p.sellable_stock > 0)
        .length,
      customers: this.one("SELECT COUNT(*) AS n FROM customers").n,
      suppliers: this.one("SELECT COUNT(*) AS n FROM suppliers").n,
      lowStock: products
        .filter(
          (p) =>
            p.active && !isMobileService(p) && p.sellable_stock <= p.min_stock,
        )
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
        "SELECT i.product_name,SUM((i.quantity-i.returned)*i.units_per_sale) AS quantity,SUM(i.total)-COALESCE((SELECT SUM(ri.refund) FROM sale_return_items ri JOIN sale_items si ON si.id=ri.sale_item_id WHERE COALESCE(si.product_id,si.product_reference)=COALESCE(i.product_id,i.product_reference)),0) AS revenue FROM sale_items i GROUP BY COALESCE(i.product_id,i.product_reference) ORDER BY quantity DESC LIMIT 5",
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
      register_open: true,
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
      "SELECT b.*,p.name || COALESCE((SELECT ' · ' || br.name FROM brands br WHERE br.id=p.brand_id),'') AS product,p.expiry_tracking,p.category_id,c.name AS category,p.selling_price,COALESCE((SELECT code FROM barcodes WHERE product_id=p.id LIMIT 1),'') AS barcode,u.name AS unit,s.name AS supplier,CAST(julianday(b.expiry_date)-julianday(date('now','localtime')) AS INTEGER) AS days_left FROM product_batches b JOIN products p ON p.id=b.product_id JOIN categories c ON c.id=p.category_id JOIN units u ON u.id=p.unit_id LEFT JOIN suppliers s ON s.id=b.supplier_id ORDER BY b.expiry_date IS NULL,b.expiry_date,b.id",
    );
  }
  cashStatus() {
    const session = this.one(
      "SELECT * FROM cash_sessions WHERE closed_at IS NULL",
    );
    const lastClosed = session
      ? null
      : this.one(
          "SELECT closing FROM cash_sessions WHERE closed_at IS NOT NULL ORDER BY id DESC LIMIT 1",
        );
    const today = this.one(`SELECT
      COALESCE(SUM(CASE WHEN amount>0 THEN amount ELSE 0 END),0) AS received,
      COALESCE(SUM(CASE WHEN amount<0 THEN -amount ELSE 0 END),0) AS paid
      FROM cash_movements WHERE date(created_at)=date('now','localtime')`);
    return {
      session: session || null,
      available: session
        ? session.opening +
          this.one(
            "SELECT COALESCE(SUM(amount),0) AS total FROM cash_movements WHERE session_id=?",
            session.id,
          ).total
        : (lastClosed?.closing ?? 0),
      received_today: today.received,
      paid_today: today.paid,
      movements: this.all(
        "SELECT m.*,u.name AS recorded_by FROM cash_movements m JOIN users u ON u.id=m.user_id ORDER BY m.id DESC LIMIT 1000",
      ),
      history: this.all(
        "SELECT c.*,u.name AS cashier FROM cash_sessions c JOIN users u ON u.id=c.user_id ORDER BY c.id DESC LIMIT 30",
      ),
    };
  }
  suppliers(id?: number) {
    return this.all(
      `SELECT s.*,
        COALESCE(p.purchase_total,0) AS purchase_total,
        COALESCE(p.paid_at_purchase,0) AS paid_at_purchase,
        COALESCE(pay.later_payments,0) AS later_payments,
        COALESCE(p.paid_at_purchase,0)+COALESCE(pay.later_payments,0) AS total_paid,
        pay.last_payment_date
      FROM suppliers s
      LEFT JOIN (
        SELECT supplier_id,SUM(total) AS purchase_total,SUM(paid) AS paid_at_purchase
        FROM purchases GROUP BY supplier_id
      ) p ON p.supplier_id=s.id
      LEFT JOIN (
        SELECT supplier_id,
          SUM(CASE WHEN kind='supplier' THEN amount ELSE 0 END) AS later_payments,
          MAX(CASE WHEN date(date,'+0 days')=date THEN date ELSE date(created_at) END) AS last_payment_date
        FROM payments WHERE kind IN ('purchase','supplier') GROUP BY supplier_id
      ) pay ON pay.supplier_id=s.id
      ${id === undefined ? "" : "WHERE s.id=?"}
      ORDER BY s.name`,
      ...(id === undefined ? [] : [id]),
    );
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
    const fingerprint = this.fingerprint(p);
    const table = p.kind === "customer" ? "customers" : "suppliers";
    return this.db.transaction(() => {
      if (p.request_id) {
        const existing = this.one(
          "SELECT id FROM payments WHERE request_id=?",
          p.request_id,
        );
        if (existing) {
          this.checkRetry("payment", p.request_id, fingerprint);
          return existing.id;
        }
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
      if (p.request_id)
        this.rememberRequest("payment", p.request_id, fingerprint);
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
        "SELECT * FROM loans WHERE request_id=?",
        p.request_id,
      );
      if (existing) {
        assertUnchangedRetry(existing, p, [
          "customer_id",
          "direction",
          "amount",
          "date",
          "due_date",
          "payment_method",
          "note",
          ...(p.customer_id ? [] : ["name", "phone"]),
        ]);
        return existing.id;
      }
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
        "SELECT * FROM loan_repayments WHERE request_id=?",
        p.request_id,
      );
      if (existing) {
        assertUnchangedRetry(existing, p, [
          "loan_id",
          "amount",
          "date",
          "payment_method",
          "note",
        ]);
        return existing.id;
      }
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
          `SELECT s.invoice,s.created_at,u.name AS cashier,COALESCE(c.name,NULLIF(s.customer_name,'')) AS customer,s.total,${p.finance_token ? "s.cost,(s.total-s.cost) AS gross_profit," : ""}s.paid,s.payment_method FROM sales s JOIN users u ON u.id=s.user_id LEFT JOIN customers c ON c.id=s.customer_id WHERE date(s.created_at) BETWEEN ? AND ? ORDER BY s.id DESC`,
          ...range,
        );
      case "purchases":
        return this.all(
          "SELECT p.invoice,p.date,COALESCE(s.name,NULLIF(p.supplier_name,''),'Deleted supplier') AS supplier,p.total,p.paid,(p.total-p.paid) AS credit,p.payment_method FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.date BETWEEN ? AND ? ORDER BY p.id DESC",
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
          .filter(
            (p) =>
              p.active &&
              !isMobileService(p) &&
              p.sellable_stock <= p.min_stock,
          )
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
          `SELECT m.created_at,COALESCE(p.name,m.product_name) || COALESCE((SELECT ' · ' || br.name FROM brands br WHERE br.id=p.brand_id),'') AS product,b.batch_number,m.quantity,m.type,m.reference,m.note FROM inventory_movements m LEFT JOIN products p ON p.id=m.product_id JOIN product_batches b ON b.id=m.batch_id WHERE date(m.created_at) BETWEEN ? AND ? ${p.type === "damage" ? "AND m.type IN ('damage','wastage','expired')" : ""} ORDER BY m.id DESC`,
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
          "SELECT m.created_at,m.type,m.reference,m.amount,u.name AS recorded_by FROM cash_movements m JOIN users u ON u.id=m.user_id WHERE date(m.created_at) BETWEEN ? AND ? ORDER BY m.id DESC",
          ...range,
        );
      case "customer-payments":
      case "supplier-payments": {
        const customer = p.type === "customer-payments";
        return this.all(
          `SELECT COALESCE(NULLIF(p.date,''),date(p.created_at)) AS date,p.created_at,COALESCE(t.name,p.party_name) AS name,p.kind,p.amount,p.payment_method,p.note FROM payments p LEFT JOIN ${customer ? "customers" : "suppliers"} t ON t.id=p.${customer ? "customer" : "supplier"}_id WHERE p.kind IN (${customer ? "'customer','sale','refund'" : "'supplier','purchase'"}) AND COALESCE(NULLIF(p.date,''),date(p.created_at)) BETWEEN ? AND ? ORDER BY COALESCE(NULLIF(p.date,''),date(p.created_at)) DESC,p.id DESC`,
          ...range,
        );
      }
      case "payment-methods":
        return this.all(
          "SELECT payment_method,SUM(CASE WHEN kind IN ('sale','customer') THEN amount WHEN kind IN ('refund','purchase','supplier') THEN -amount END) AS net_amount FROM payments WHERE COALESCE(NULLIF(date,''),date(created_at)) BETWEEN ? AND ? GROUP BY payment_method",
          ...range,
        );
      case "product-sales":
      case "category-sales":
      case "cashier-sales": {
        const expression =
          p.type === "product-sales"
            ? "e.product_name"
            : p.type === "category-sales"
              ? "COALESCE(c.name,e.category_name,'Deleted category')"
              : "u.name || ' (@' || u.username || ')'";
        return this.all(
          `WITH events AS (
             SELECT COALESCE(i.product_id,i.product_reference) AS product_key,i.product_id,i.product_name,i.category_reference,i.category_name,s.user_id,i.quantity*i.units_per_sale AS quantity,i.total AS revenue,i.cost FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE date(s.created_at) BETWEEN ? AND ?
             UNION ALL
             SELECT COALESCE(i.product_id,i.product_reference) AS product_key,i.product_id,i.product_name,i.category_reference,i.category_name,s.user_id,-ri.quantity*i.units_per_sale,-ri.refund,-ri.cost FROM sale_return_items ri JOIN sale_returns r ON r.id=ri.return_id JOIN sale_items i ON i.id=ri.sale_item_id JOIN sales s ON s.id=i.sale_id WHERE date(r.created_at) BETWEEN ? AND ?
           ) SELECT ${expression} AS name,SUM(e.quantity) AS quantity,SUM(e.revenue) AS revenue${p.finance_token ? ",SUM(e.cost) AS cost" : ""} FROM events e LEFT JOIN products p ON p.id=e.product_id LEFT JOIN categories c ON c.id=COALESCE(p.category_id,e.category_reference) AND (p.id IS NOT NULL OR c.name=e.category_name) JOIN users u ON u.id=e.user_id GROUP BY ${p.type === "product-sales" ? "e.product_key" : p.type === "category-sales" ? "COALESCE(c.id,'deleted:' || e.category_reference || ':' || e.category_name)" : "u.id"} ORDER BY revenue DESC`,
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
  private historyPage(kind: "sales" | "purchases", payload: unknown) {
    this.requireAdmin();
    const p = z
      .object({
        page: z.number().int().min(1).max(10_000_000).default(1),
        page_size: z.number().int().min(1).max(100).default(50),
        search: z.string().max(200).default(""),
        date: z.union([V.date, z.literal("")]).default(""),
        payment_method: z.string().max(200).default(""),
        cashier_id: V.id.nullable().default(null),
        status: z.enum(["all", "pending", "received"]).default("all"),
      })
      .strict()
      .parse(payload ?? {});
    const sales = kind === "sales";
    const alias = sales ? "s" : "p";
    const join = sales
      ? "sales s JOIN users u ON u.id=s.user_id LEFT JOIN customers c ON c.id=s.customer_id"
      : "purchases p LEFT JOIN suppliers t ON t.id=p.supplier_id";
    const conditions: string[] = [];
    const values: (string | number)[] = [];
    if (p.search) {
      conditions.push(
        `instr(lower(${sales ? "s.invoice || ' ' || COALESCE(c.name,NULLIF(s.customer_name,''),'Walk-in')" : "p.invoice || ' ' || COALESCE(t.name,p.supplier_name) || ' ' || p.reference"}),lower(?))>0`,
      );
      values.push(p.search);
    }
    if (p.date) {
      conditions.push(
        sales
          ? "s.created_at>=? AND s.created_at<date(?,'+1 day')"
          : "p.date=?",
      );
      values.push(p.date);
      if (sales) values.push(p.date);
    }
    if (p.payment_method) {
      conditions.push(`${alias}.payment_method=?`);
      values.push(p.payment_method);
    }
    if (sales && p.cashier_id) {
      conditions.push("s.user_id=?");
      values.push(p.cashier_id);
    }
    if (!sales && p.status !== "all") {
      conditions.push("p.inventory_status=?");
      values.push(p.status);
    }
    const where = conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "";
    const total = this.one(
      `SELECT COUNT(*) AS n FROM ${join}${where}`,
      ...values,
    ).n;
    const page = Math.min(p.page, Math.max(1, Math.ceil(total / p.page_size)));
    const rows = this.all(
      `SELECT ${alias}.*,${sales ? "u.name AS cashier,u.username AS cashier_username,COALESCE(c.name,NULLIF(s.customer_name,'')) AS customer" : "COALESCE(t.name,NULLIF(p.supplier_name,''),'Deleted supplier') AS supplier"} FROM ${join}${where} ORDER BY ${alias}.id DESC LIMIT ? OFFSET ?`,
      ...values,
      p.page_size,
      (page - 1) * p.page_size,
    );
    return {
      rows: sales ? rows.map((row) => this.visibleSale(row)) : rows,
      total,
      page,
      page_size: p.page_size,
      ...(sales
        ? {
            cashiers: this.all(
              "SELECT DISTINCT u.id,u.name,u.username FROM users u JOIN sales s ON s.user_id=u.id ORDER BY u.name,u.id",
            ),
          }
        : {}),
    };
  }
  dispatch(action: string, payload: unknown = {}): any {
    if (action === "status") return this.status();
    if (action === "setup") return this.setup(payload);
    if (action === "login") return this.login(payload);
    if (action === "account.recover") return this.recoverAccount(payload);
    this.requireOperation(action);
    switch (action) {
      case "recovery.status": {
        this.requireAdmin();
        const row = this.one(
          "SELECT created_at,used_at FROM account_recovery_codes WHERE user_id=?",
          this.user!.id,
        );
        return {
          configured: !!row && !row.used_at,
          created_at: row?.created_at || null,
        };
      }
      case "recovery.generate":
        return this.generateRecoveryCode(payload);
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
      case "delete.preview":
        return deletePreview(this, payload);
      case "product.delete":
      case "purchase.delete":
      case "customer.delete":
      case "supplier.delete":
        return deleteRecord(
          this,
          action.split(".")[0] as
            "product" | "purchase" | "customer" | "supplier",
          payload,
        );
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
          mobile_wallets: mobileWallets(this),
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
          register_open: true,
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
      case "mobile.wallets":
        return mobileWalletDetails(this);
      case "mobile.wallet.create":
        return recordMobileBalance(this, payload, false);
      case "mobile.wallet.topup":
        return recordMobileBalance(this, payload, true);
      case "product.purchase":
        return this.purchaseProduct(payload);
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
      case "purchase.receive":
        return this.receiveStock(payload);
      case "purchase.save":
        return this.savePurchase(payload);
      case "purchase.stock":
        return this.stockPurchase(payload);
      case "purchase.resolve":
        return this.resolvePurchaseProduct(payload);
      case "sales": {
        const rows = this.all(
          "SELECT s.*,u.name AS cashier,u.username AS cashier_username,COALESCE(c.name,NULLIF(s.customer_name,'')) AS customer FROM sales s JOIN users u ON u.id=s.user_id LEFT JOIN customers c ON c.id=s.customer_id " +
            (this.user!.role === "admin" ? "" : "WHERE s.user_id=? ") +
            "ORDER BY s.id DESC",
          ...(this.user!.role === "admin" ? [] : [this.user!.id]),
        );
        return rows.map((row) => this.visibleSale(row));
      }
      case "sales.page":
        return this.historyPage("sales", payload);
      case "purchases.page":
        return this.historyPage("purchases", payload);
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
          "SELECT p.*,COALESCE(s.name,NULLIF(p.supplier_name,''),'Deleted supplier') AS supplier FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id ORDER BY p.id DESC",
        );
      case "purchase.detail": {
        this.requireAdmin();
        const p = V.id.parse(payload);
        return this.purchaseDetail(p);
      }
      case "inventory":
        this.requireAdmin();
        return {
          mobile_wallets: mobileWalletDetails(this).wallets,
          batches: this.batches(),
          movements: this.all(
            "SELECT m.*,COALESCE(p.name,m.product_name) || COALESCE((SELECT ' · ' || br.name FROM brands br WHERE br.id=p.brand_id),'') AS product,COALESCE((SELECT code FROM barcodes WHERE product_id=p.id LIMIT 1),'') AS barcode,b.batch_number FROM inventory_movements m LEFT JOIN products p ON p.id=m.product_id JOIN product_batches b ON b.id=m.batch_id ORDER BY m.id DESC LIMIT 1000",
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
        this.requireAdmin();
        return this.all("SELECT * FROM customers ORDER BY name");
      case "suppliers":
        this.requireAdmin();
        return this.suppliers();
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
          party:
            p.kind === "supplier"
              ? this.suppliers(p.id)[0]
              : this.one("SELECT * FROM customers WHERE id=?", p.id),
          transactions:
            p.kind === "customer"
              ? this.all(
                  "SELECT invoice,created_at,total,paid FROM sales WHERE customer_id=? ORDER BY id DESC",
                  p.id,
                )
              : this.all(
                  "SELECT id,invoice,date AS created_at,total,paid FROM purchases WHERE supplier_id=? ORDER BY id DESC",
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
      case "cash.add":
      case "cash.withdraw": {
        this.requireAdmin();
        const p = z
          .object({
            amount: V.money.refine((v) => v > 0),
            note: V.text,
            request_id: z.string().uuid(),
          })
          .parse(payload);
        return this.db.transaction(() => {
          const operation =
            action === "cash.add" ? "cash_added" : "cash_withdrawal";
          const fingerprint = this.fingerprint(p);
          if (
            this.one(
              "SELECT 1 FROM operation_requests WHERE operation=? AND request_id=?",
              operation,
              p.request_id,
            )
          ) {
            this.checkRetry(operation, p.request_id, fingerprint);
            return;
          }
          if (
            action === "cash.withdraw" &&
            p.amount > this.cashStatus().available
          )
            throw new Error("Withdrawal exceeds available cash.");
          this.cash(
            action === "cash.add" ? p.amount : -p.amount,
            action === "cash.add" ? "cash_added" : "withdrawal",
            p.note,
          );
          this.audit(operation, p);
          this.rememberRequest(operation, p.request_id, fingerprint);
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
              "SELECT product_id,quantity,unit_price,discount,sale_unit,packet_size,line_id,service_type,service_wallet_id,service_phone,service_value,service_reference FROM held_sale_items WHERE held_sale_id=? ORDER BY id",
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
              "INSERT INTO held_sale_items(held_sale_id,product_id,quantity,unit_price,discount,sale_unit,packet_size,line_id,service_type,service_wallet_id,service_phone,service_value,service_reference) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
              heldId,
              item.product_id,
              item.quantity,
              item.unit_price,
              item.discount,
              item.sale_unit || "base",
              item.sale_unit === "packet"
                ? (item.packet_size ??
                    this.one(
                      "SELECT packet_size FROM products WHERE id=?",
                      item.product_id,
                    )?.packet_size ??
                    0)
                : 0,
              item.line_id || "",
              item.service_type || "",
              item.service_wallet_id || null,
              item.service_phone || "",
              item.service_value || 0,
              item.service_reference || "",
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
            if (p.password || previous!.role_id !== newRole || !p.active)
              this.run(
                "DELETE FROM account_recovery_codes WHERE user_id=?",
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
        this.db.transaction(() => {
          this.run(
            "UPDATE users SET password_hash=? WHERE id=?",
            passwordHash,
            this.user!.id,
          );
          this.run(
            "DELETE FROM account_recovery_codes WHERE user_id=?",
            this.user!.id,
          );
          this.audit("password_changed", {});
        })();
        this.sessionPasswordHash = passwordHash;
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
