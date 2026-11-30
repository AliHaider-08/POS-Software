# Architecture and development phases

## Process boundaries

- `src/`: React renderer, Zustand session/cart state, local CSS/Tailwind, Lucide icons, Recharts. It cannot access Node.js or the filesystem.
- `shared/`: input validation schemas, scaled arithmetic, IPC result types, display helpers.
- `electron/preload.ts`: one narrow request interface with a finite operation allowlist. No raw IPC, SQL, filesystem, shell, or process APIs are exposed.
- `electron/main.ts`: application lifecycle, trusted-frame IPC validation, serialized operations, file/printer dialogs, safe protocol serving, scheduled backups, exports, printing.
- `electron/service.ts`: authenticated domain operations, administrator checks, business transactions, audit logs, reporting.
- `electron/khata.ts`: dated customer accounts, monthly/daily aggregation, loan linking, and atomic debt collections.
- `electron/database.ts`: schema, indexes, defaults, and ordered transactional migrations.
- `electron/files.ts`: SQLite backup/restore, physical-disk verification, CSV, PDF, and escaped receipt HTML.

The window has `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and web security enabled. Navigation, popups, webviews, permissions, and outbound web requests are blocked. Packaged content uses the private `store://app` protocol with a strict CSP. Development permits only the local Vite origin. IPC is accepted only from the main window's top frame. Inputs are parsed in the main process with Zod; SQL values use prepared parameters.

Administrator and cashier accounts share one database within the same Windows installation. New cashiers need no separate catalog or inventory setup. The renderer clamps cashier navigation to POS and clears account-scoped UI state on sign-in/sign-out. An authentication generation prevents delayed requests from a previous login from signing out a newly selected account. The main process applies the explicit `CASHIER_ACTIONS` allowlist to both domain dispatch and system/file operations: POS catalog/checkout, opening the shared register with a validated starting float, own sale details/receipts, own held bills, and session/self-password controls. Dashboard, global sales listing, register balances/closing/withdrawals, inventory, returns, parties, staff, reports, settings, backup and other management actions require an administrator. Receipt reads retain the sale-owner check. Hiding navigation is not the authorization boundary.

The POS catalog includes only a register-open indicator, not register balances. Admins and cashiers can open the shared register from a POS dialog without losing the current bill or entered payment. Opening records the signed-in user's ID and actual starting float in the session and audit log. A transaction checks for an existing open session before inserting; the database's unique index also enforces a single open session. Checkout continues only after the register has opened; opening alone never saves a sale. The administrator retains register reconciliation and withdrawal access. Every sale stores `user_id`; admin activity summaries, history filters and cashier reports distinguish usernames/IDs even when display names match. Stock, cash, supplier purchases and account permissions remain store-wide. This is separate app logins on one computer, not a multi-device server or a database shared over a network drive.

Passwords use versioned scrypt hashes with a random 16-byte salt, 64-byte output and timing-safe comparison. The current profile is N=32768, r=8, p=3 with a 64 MiB memory ceiling, one of [OWASP's recommended scrypt profiles](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Legacy salted hashes still verify and are upgraded after a successful sign-in; their passwords are never stored or recovered. New passwords and privacy passwords require at least 12 characters and reject basic predictable patterns. Existing passwords remain usable until changed.

Failed password checks are audited without entered secrets and rate limited in `auth_throttles`. Sign-in and administrator/current-password confirmations share an account bucket, so changing the password-check endpoint does not bypass throttling. Unknown usernames share a bounded bucket. Five failures start a one-minute delay; repeated failures increase the delay up to 15 minutes. Throttles survive service/app restart and are cleared on successful verification. Incorrect, missing, disabled and locked accounts use a generic sign-in error; unknown accounts still perform a password hash check.

Main-process sessions lock after 15 minutes without an activity signal or eight hours after authentication, even with continuing activity. The renderer sends throttled activity signals on key presses, clicks and scrolling; ordinary background status requests do not extend the session. The toolbar offers **Lock workspace**, and Windows screen locking revokes the session. Every protected request rechecks active status, current role and password hash, so disabling an account or changing its password invalidates other sessions. Locking clears the user and privacy grant even if audit storage fails. There is no universal recovery password.

Financial privacy uses a separate scrypt-hashed password in a private setting excluded from renderer settings/catalog responses. Setup or reset requires current administrator credentials. Successful privacy verification issues a random, user-bound five-minute grant stored in main-process memory; the renderer keeps its copy only for the open panel. Summary and profit-export requests validate the grant, role, expiration, and current privacy hash. Closing, leaving the window, expiration, logout, and privacy-password changes revoke access. A late close cannot revoke a newer grant. Wrong password attempts are audited without secrets and rate limited. Public dashboard payloads omit profit, cash, invoice costs, and batch costs. Normal administrator transaction-management permissions elsewhere continue to apply.

Schema migration 4 adds financial date indexes and marks the privacy-capable database version. Older application versions reject this newer database rather than opening it with an older dashboard that exposes profit. Existing records are preserved; supported older backups migrate forward on restore.

Schema migration 5 adds `loans` and `loan_repayments`. The Udhar page manages standalone money lent/borrowed with due dates, immutable repayment history, and administrator-only operations. UUID request IDs prevent duplicate loan and repayment retries; transactions atomically save audit events and signed cash movements. Outstanding principal is derived from the original amount less repayments. Loan principal does not enter profit or invoice party balances. Stock receiving is available within Inventory & Expiry. Supported older backups remain valid and migrate forward on restore.

## Arithmetic and stock

Schema migration 6 replaces Beverages with Drinks and removes Grocery Items. Existing beverage products move to Drinks; grocery products move to Other Products. Category references and product records are preserved, including when Drinks already exists.

Schema migration 7 adds customer income/budget and opening dates, dated/idempotent payments, optional customer links on money loans, past credit entries, and collection headers. Customer store-credit balances remain separate from cash-loan principal; khata current outstanding combines both. A collection pays store credit first, then oldest linked loans, within one SQLite transaction. Component payments and loan repayments reference the collection, so the merged dated ledger counts the collection once while each loan keeps its repayment history. Failed cash posting rolls back the header and every component. Backdated store-credit collections cannot make a later daily closing balance negative. Month statements derive from immutable records and carry earlier debt forward; current outstanding is separate from historical month closing. POS bills automatically join by customer ID, and invoice details preserve product/quantity snapshots. Existing loans are linked explicitly; names never merge contacts. Older backups migrate forward; opening balances without historical dates use the earliest saved account activity or migration date.

Schema migration 8 replaces held-bill JSON with `held_sales` headers and `held_sale_items` rows linked by foreign keys. Customer references, quantities, prices, discounts, line order, ownership and pay-later selection are preserved. Deleting a held header cascades only to its own lines. Brand names are consolidated without regard to letter case and protected by a case-insensitive unique index. Additional indexes cover invoice lines, stock allocations, purchase batches, supplier batches, held bills and register movements.

Database triggers reject mismatched product/batch relationships in purchase lines, sale allocations and movements, returns linked to another sale, and inconsistent sale/purchase totals. Migration checks existing records before installing these guards. A product's selling unit cannot change after it has stock history. Historical invoice names, prices and allocated costs are intentional snapshots; cached party balances remain transactionally maintained summaries. These records are not replaced with live catalog values merely to remove repetition.

Before upgrading a file database, SQLite `VACUUM INTO` creates a consistent local recovery snapshot under `database/upgrade-backups/`. A failed migration closes the connection, rolls back its changes and retains the original records and snapshot. Connections explicitly use WAL, FULL synchronous commits, foreign keys, a five-second busy timeout and a bounded WAL journal size. A startup quick check detects structural corruption. The main-process queue is capped at 100 outstanding operations to bound request flooding. These measures improve durability and contention behavior; the local upgrade snapshot does not replace an external backup.

Backup validation opens files read-only with trusted schema disabled. It checks structural integrity, existing references, required tables/columns, foreign-key definitions, unique constraints and the exact allowed integrity triggers. Missing guards, weakened relationships, and unexpected triggers or views are rejected before restore. Supported version-1 through version-7 backups remain importable and migrate forward.

The confidentiality boundary is the signed-in application and the Windows account running it. SQLite databases, recovery snapshots, exports and backups are **not encrypted at rest** by this application. Protect the Windows profile and use device/backup-drive encryption when protection against stolen disks or copied database files is required. An operating-system administrator can bypass application-level access controls. These controls do not establish formal CIA compliance or make the installation immune to compromise.

Money is integer paisa (PKR × 100). Quantities are integer thousandths of the configured selling unit. `1000` means one kilogram when the unit is Kilogram, or one piece when the unit is Piece. Display and receipt formatting convert at the edges; SQL stores integers. Price × quantity is rounded once to paisa, with a safe-integer guard.

Products do not contain a writable stock balance. Stock is derived from batch balances. Purchases, sales, returns, and adjustments update batches and append movement records in the same transaction. Quarantined returns are excluded from available stock. Expired stock is excluded from sellable stock even when physically present.

Sales allocate eligible batches in expiry order, then purchase date and ID. Undated batches follow dated batches. A sale records actual allocated batch costs in `sale_allocations` and snapshots names, prices, discounts, and costs in its invoice items. Current product purchase prices cannot change historical profit. Invoice discounts are allocated across sale items so return refunds match the original invoice exactly.

Critical operations run synchronously inside better-sqlite3 transactions, and asynchronous IPC/file maintenance is serialized by the main process. UUID request IDs make completed sale and purchase retries idempotent. A failed stock check or cash requirement rolls back the entire transaction.

Customer and supplier balances include opening balances, unpaid invoice amounts, payments, and appropriate return adjustments. Cash movements are associated with one open register. Noncash methods do not change the drawer. Cash register closing records expected, counted, and difference values.

Returns are separate invoices. Partial refund rounding is cumulative so a full return refunds exactly the original discounted line total. Returned goods are quarantined by default, with explicit administrator inspection before making them available. The conservative returned-batch expiry is the earliest original allocated expiry, and returned unit cost is derived from the original line cost. This model does not infer that a customer returned a particular physical lot when the original sale spanned multiple lots.

## Printer and scanner integration

Administrators configure devices through `devices.status`, `devices.save` and `devices.testPrint`; preload and main-process allowlists enforce those IPC actions. Cashiers print existing sales through the existing `receipt.print` permission and cannot change device setup. Hardware choices are upserted into the existing settings table; this feature does not change schema version 8 or rewrite business records.

Electron enumerates installed printer queues. Its current PrinterInfo API no longer includes status/default fields, so a fixed, noninteractive Windows PowerShell query obtains the default queue and spooler status. No user-supplied value is interpolated into that command. A bounded timeout permits explicit printer selection even when WMI is unavailable. Reported status is advisory: a Windows queue is not proof of a physical connection or completed paper output.

Every receipt submission resolves the configured queue again. A missing named printer never falls back to another queue. Reported offline/paper/paused errors are checked before submission. Receipt print options use the exact OS queue name, one copy, the configured 58/80 mm width and optional silent printing; reports keep their print dialog. A separate receipt window measures its rendered height under the receipt's restrictive CSP, sandbox and disabled Node integration. Test receipts use synthetic display data without calling sale/purchase services. Failed or cancelled submissions leave the existing sale intact for a later reprint.

Keyboard-mode scanner input remains in the POS barcode field, with persisted Enter/Tab termination and exact product lookup. This avoids intercepting payment/customer editing. The settings test reports received input and suffix without claiming generic HID device detection or adding bill lines. Raw USB/serial device protocols and model-specific cutter/drawer commands are outside this integration.

## History and reporting

The customer khata's daily-purchase form uses the same validated, transactional `sale.complete` operation as POS. Each visit creates its own invoice and keeps product/quantity snapshots, stock allocation, payment, and customer debt changes together. Daily and monthly summaries expose money received at purchase separately from later debt collections, while the running account includes only the unpaid invoice amount to prevent double subtraction. Customer creation opens the account, and saving a daily purchase switches its view to the current month. New company-loan forms always create standalone loans; existing customer-linked loan records remain supported for compatibility. Renderer API errors from a stale desktop backend explain that a complete app restart is needed, and failed khata loads display unavailable metrics instead of false zero balances.

Products and categories can be deactivated/archived. Expenses can be voided with reversal and audit logging. Completed invoices, returns, payments, movements, and login/audit events have no destructive UI operation. Purchase reference prices can change without rewriting old batch costs.

Financial reports calculate revenue less refunds and original cost less reversed cost. Net profit deducts expenses and recorded inventory losses. These are operational management reports, not a general ledger or statutory tax system. CSV exports document integer paisa and scaled quantity fields; PDFs display human-readable PKR and quantities. Product CSV import/export uses human-readable prices and quantities.

## Phased validation

1. Project / Electron setup: TypeScript, Vite build, isolated preload and protocol restrictions.
2. Schema / migrations: required tables, indexes, foreign keys, initialized categories and units.
3. Authentication / permissions: setup, salted passwords, logout, disabled accounts, cashier access checks.
4. Dashboard: SQL-derived totals and empty-state behavior.
5–7. Products / categories / barcodes: catalog persistence, unique codes, archived records, CSV parsing and labels.
8–9. POS / receipts: scaled quantities, repeated scans, unknown codes, sale transactions, change, escaped receipt content.
10–12. Purchases / batches / FEFO: supplier credit, batch costs, expired-stock rejection and rollback.
13–14. Inventory / parties: audited adjustments, credit ledgers, partial payments, stock movements.
15. Returns: separate refunds, quarantine, explicit approval, cumulative rounding and quantity limits.
16. Expenses / cash: expense reversals, drawer movements, closing differences.
17. Reports: historical-cost profit, expenses and stock loss, PDF/CSV output.
18. Backup / restore: live WAL backup API, corrupt-file rejection, recovery, sign-in after restore.
19. Security / regression: real Electron workflow, permission boundaries, blocked outbound access, offline persistence.
20. Deployment / documentation: Windows NSIS configuration, app icon, preserved data, user guide and target-hardware acceptance checks.

Future schema changes must add numbered migrations. Never edit applied migrations for released installations. Back up an existing database before introducing a schema upgrade.
