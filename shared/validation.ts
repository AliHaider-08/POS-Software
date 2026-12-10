import { z } from "zod";
export const receiptDevice = z.object({
  printer: z.string().max(200),
  receipt_width: z.enum(["58", "80"]),
  receipt_direct_print: z.boolean(),
});
export const deviceSetup = z.object({
  printer: z.string().max(200),
  receipt_width: z.enum(["58", "80"]),
  receipt_direct_print: z.boolean(),
  scanner_suffix: z.enum(["enter", "tab"]),
  scanner_auto_focus: z.boolean(),
});
export const id = z.number().int().positive();
export const money = z.number().int().min(0).max(100_000_000_000);
export const quantity = z.number().int().positive().max(1_000_000_000);
export const text = z.string().trim().min(1).max(200);
export const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(v);
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "Invalid date");
export const credentials = z.object({
  username: text,
  password: z.string().min(1).max(200),
});
export const newPassword = z
  .string()
  .min(12, "Use a password or passphrase with at least 12 characters.")
  .max(200)
  .refine(
    (value) =>
      !/^(.)\1+$/.test(value) &&
      ![
        "password1234",
        "123456789012",
        "qwerty123456",
        "saleem123456",
      ].includes(value.toLowerCase()),
    "Choose a less predictable password or passphrase.",
  );
export const account = z.object({
  name: text,
  username: z
    .string()
    .trim()
    .min(3)
    .max(50)
    .regex(/^[a-zA-Z0-9_.-]+$/),
  password: newPassword,
  role: z.enum(["admin", "cashier"]).default("cashier"),
});
export const registration = account
  .omit({ role: true })
  .extend({
    business_name: text.optional(),
    address: z.string().trim().max(500).default(""),
    phone: z.string().trim().max(60).default(""),
    confirm_password: z.string().max(200).optional(),
  })
  .refine(
    (value) =>
      value.confirm_password === undefined ||
      value.password === value.confirm_password,
    {
      message: "Passwords do not match.",
      path: ["confirm_password"],
    },
  );
export const product = z.object({
  id: id.optional(),
  name: text,
  variant: z.string().trim().max(80).default(""),
  barcode: z.string().trim().max(100).default(""),
  category_id: id,
  brand: z.string().trim().max(100).default(""),
  unit_id: id,
  purchase_price: money,
  selling_price: money,
  service_type: z.enum(["", "easyload", "package"]).optional(),
  mobile_wallet_id: id.nullable().optional(),
  service_debit: money.optional(),
  service_variable_price: z.boolean().optional(),
  mobile_balance: money.optional(),
  mobile_balance_expected: money.optional(),
  mobile_balance_request_id: z.string().uuid().optional(),
  mobile_purchase: z
    .union([
      z.object({ purchase_price: money, selling_price: money }).strict(),
      z.object({ purchase_price: money, bonus: money }).strict(),
    ])
    .optional(),
  packet_size: z
    .number()
    .int()
    .min(0)
    .max(10000)
    .refine((n) => n !== 1, "A packet must contain at least two pieces.")
    .optional(),
  packet_price: money.optional(),
  min_stock: money,
  expiry_tracking: z.boolean(),
  description: z.string().max(2000).default(""),
  active: z.boolean().default(true),
  opening_stock: z
    .object({
      quantity,
      total_cost: money.optional(),
      expiry_date: date.nullable(),
      request_id: z.string().uuid(),
    })
    .optional(),
});
export const line = z.object({
  product_id: id,
  line_id: z.union([z.string().uuid(), z.literal("")]).optional(),
  service_type: z.enum(["", "easyload", "package"]).optional(),
  service_wallet_id: id.nullable().optional(),
  service_phone: z.string().trim().max(25).optional(),
  service_value: money.optional(),
  service_reference: z.string().trim().max(100).optional(),
  sale_unit: z.enum(["base", "packet"]).optional(),
  packet_size: z.number().int().min(0).max(10000).optional(),
  quantity,
  unit_price: money,
  discount: money.default(0),
});
export const sale = z.object({
  items: z.array(line).min(1).max(500),
  discount: money.default(0),
  received: money,
  payment_method: text,
  customer_id: id.nullable().default(null),
  request_id: z.string().uuid(),
  held_id: id.optional(),
});
export const purchase = z.object({
  supplier_id: id,
  date,
  paid: money,
  payment_method: text,
  reference: z.string().max(200).default(""),
  items: z
    .array(
      z.object({
        product_id: id,
        quantity,
        unit_cost: money,
        total_cost: money.optional(),
        service_value: money.optional(),
        batch_number: z.string().trim().max(200).default(""),
        expiry_date: date.nullable(),
      }),
    )
    .min(1)
    .max(500),
  request_id: z.string().uuid(),
});
export const productPurchase = z
  .object({
    product: product
      .extend({
        id: z.never().optional(),
        opening_stock: z.never().optional(),
      })
      .strict(),
    purchase: purchase
      .omit({ items: true })
      .extend({
        quantity,
        expiry_date: date.nullable(),
        total_cost: money.optional(),
      })
      .strict(),
  })
  .strict();
export const receivedPurchase = purchase
  .extend({
    items: z
      .array(
        z
          .object({
            product_id: id.optional(),
            product: productPurchase.shape.product.optional(),
            quantity,
            unit_cost: money,
            total_cost: money.optional(),
            service_value: money.optional(),
            batch_number: z.string().trim().max(200).default(""),
            expiry_date: date.nullable(),
          })
          .strict()
          .refine(
            (item) =>
              (item.product_id !== undefined) !== (item.product !== undefined),
            "Choose an existing product or enter a new product, not both.",
          ),
      )
      .min(1)
      .max(500),
  })
  .strict();
export const party = z.object({
  id: id.optional(),
  name: text,
  phone: z.string().max(60).default(""),
  address: z.string().max(500).default(""),
  opening_balance: money.default(0),
  opening_balance_date: date.optional(),
  monthly_income: money.optional(),
});
export const adjustment = z.object({
  batch_id: id,
  quantity: z
    .number()
    .int()
    .refine((v) => v !== 0 && Math.abs(v) <= 1_000_000_000),
  reason: z.enum(["damage", "wastage", "expired", "count", "adjustment"]),
  note: z.string().trim().min(3).max(500),
});
export const expense = z.object({
  id: id.optional(),
  category: text,
  amount: money.refine((v) => v > 0),
  date,
  description: z.string().max(500).default(""),
  payment_method: text,
});
export const payment = z.object({
  kind: z.enum(["customer", "supplier"]),
  party_id: id,
  amount: money.refine((v) => v > 0),
  payment_method: text,
  note: z.string().max(500).default(""),
  date: date.optional(),
  request_id: z.string().uuid().optional(),
});
export const loan = z.object({
  customer_id: id.nullable().default(null),
  direction: z.enum(["given", "received"]),
  name: text,
  phone: z.string().trim().max(60).default(""),
  amount: money.refine((v) => v > 0),
  date,
  due_date: date.nullable().default(null),
  payment_method: text,
  note: z.string().trim().max(500).default(""),
  request_id: z.string().uuid(),
});
export const khataPeriod = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .refine((v) => Number(v.slice(0, 4)) >= 1, "Invalid month"),
});
export const khataEntry = z.object({
  customer_id: id,
  amount: money.refine((v) => v > 0),
  date,
  description: z.string().trim().min(3).max(500),
  request_id: z.string().uuid(),
});
export const khataCollection = z.object({
  customer_id: id,
  amount: money.refine((v) => v > 0),
  date,
  payment_method: text,
  note: z.string().trim().max(500).default(""),
  request_id: z.string().uuid(),
});
export const loanRepayment = z.object({
  loan_id: id,
  amount: money.refine((v) => v > 0),
  date,
  payment_method: text,
  note: z.string().trim().max(500).default(""),
  request_id: z.string().uuid(),
});
export const returns = z.object({
  sale_id: id,
  items: z
    .array(
      z.object({
        sale_item_id: id,
        quantity,
        restock: z.boolean(),
        restore_mobile_balance: z.boolean().optional(),
      }),
    )
    .min(1),
  payment_method: text,
  reason: z.string().trim().min(3).max(500),
});
export const rounded = (price: number, qty: number) => {
  const value = Math.round((price * qty) / 1000);
  if (!Number.isSafeInteger(price * qty) || !Number.isSafeInteger(value))
    throw new Error("Amount is too large");
  return value;
};
/** Round a nonnegative integer proportion without floating-point multiplication. */
export const prorate = (total: number, part: number, whole: number) => {
  if (
    ![total, part, whole].every(Number.isSafeInteger) ||
    total < 0 ||
    part < 0 ||
    whole <= 0
  )
    throw new Error("Invalid proportional amount.");
  const result = Number(
    (BigInt(total) * BigInt(part) * 2n + BigInt(whole)) / (2n * BigInt(whole)),
  );
  if (!Number.isSafeInteger(result)) throw new Error("Amount is too large.");
  return result;
};
