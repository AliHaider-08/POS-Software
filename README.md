# Devzone POS

Each new installation registers its own business and owner before using the store. First launch collects the store name, optional contact details, owner's name, username, password and password confirmation. Successful registration shows a fresh Sign in form with an account-created message; the owner must enter their credentials before accessing the dashboard. Accounts and business records remain local to that installation. Later launches show Sign in; registration cannot overwrite an existing store. The workspace and receipts use the store's identity, with optional logo upload in Settings. Existing Saleem Super Store installations retain their records and branding. The internal app ID and `%APPDATA%/SaleemSuperStore` location are retained for upgrade compatibility. Registration is local and does not provide cloud accounts or paid-license activation.

An offline Windows desktop application built with Electron, React, TypeScript, Tailwind CSS, Zustand, Zod, and SQLite (`better-sqlite3`). Business records are stored on the computer; the installed application does not need internet access.

## Run the application

Release 1.5.7 keeps repeat deliveries in the existing product instead of creating duplicate POS cards. Matching uses the product name, category, selling unit, size, brand and barcode. The existing selling price is retained, while each delivery keeps its own cost and stock batch. Database version 17 combines unambiguous existing duplicates without barcodes or subtypes, preserving stock, invoices, payments and sale returns. A recovery snapshot is saved before upgrading. Registration now returns to Sign in, and newly added items remain visible with their selected category's products.

Release 1.5.6 adds optional encrypted backup files (`.posbak`), configurable retention and single-use owner recovery codes. In **Backup & Restore → Backup protection**, verify your administrator password to select encryption and keep all backups or the latest 30, 90 or 365 tracked copies. Save the separate backup passphrase securely; it is required to validate or restore encrypted files. In **Settings → Owner recovery**, generate an offline code for use through **Forgot owner password?** on the sign-in screen. Database version 16 preserves existing store records and creates a recovery snapshot before upgrading.

Release 1.5.5 adds **Backup & Restore → Use Google Drive folder**. Select a folder inside Google Drive for desktop's mirrored My Drive once; POS creates a verified snapshot, retains the selected destination across restarts, and uses it for manual, scheduled and closing backups. The interface explicitly distinguishes local backup verification from Google Drive upload status, which POS cannot monitor. No Google credentials or direct cloud-upload API are added.

Release 1.5.4 makes **Back up now** and **Back up & close** run directly with no folder picker or second confirmation. They use the saved backup location, or configure `%APPDATA%/SaleemSuperStore/backups` automatically on first use. **Choose backup folder** remains available for selecting an external drive. A local backup on the same computer does not protect against failure or loss of that computer.

Release 1.5.3 adds a backup reminder before normal closing: **Back up & close**, **Cancel**, or **Close without backup**. Backup creation and verification finish before exit; failures keep the app open. A folder picker appears if no backup folder is configured. The reminder applies to configured stores, including when signed out. Saved records are backed up; unsaved forms, force termination and power loss require separate precautions. Existing automatic backups continue.

Release 1.5.2 fixes **Unknown operation** on Purchases and Sales History when an updated renderer is connected to an older running Electron backend or preload. These two read-only screens use the existing invoice-list operations when pagination is unavailable, preserving search, filters and navigation. Updated runtimes continue to paginate in SQLite. Authentication, permission and database errors are propagated, and writes are never retried through this compatibility path.

During `npm run dev`, Vite updates renderer code while the Electron main process and preload stay loaded until the app is restarted. Restart the development app after backend/preload changes to load their new capabilities; rebuilding files alone does not update a running main process.

Release 1.5.1 strengthens pending-purchase product identity and adds owner-only product resolution without changing bill values or dues. Purchase descriptions are frozen, payment reports follow recorded dates, POS enforces whole-count units (and half-dozen steps), and sales/purchase history uses database pagination. Backup status detects a missing/empty last-success file or a success over two hours old. Database version 15 preserves existing data and takes a recovery snapshot before upgrading older stores. Legacy one-step purchase descriptions can only be frozen from the best text still available at upgrade.

Use Node.js 22.12 or later and npm on Windows:

```powershell
npm ci
npm run dev
```

Create an administrator account on first launch. There are **no default credentials**, sample products, invented contact details, or demo sales in the business database. Add the store address, phone, logo, and printers in Settings.

Receipts use each client's store name, configured contact details and uploaded logo, with a neutral application icon as the default. Existing Saleem Super Store records retain their legacy logo fallback. No phone number is invented for stores without one. Printing and PDF export support 58 mm and 80 mm paper, and short receipt PDFs fit the bill instead of leaving a full-length blank tail.

Connect devices on the client laptop through **Settings → Printer & scanner**. The app refreshes installed Windows printers, shows missing/offline/paper warnings when reported by Windows, saves the selected printer and roll width, and provides a test receipt without recording a sale. Direct receipt printing is optional and requires an explicit printer selection; reports retain their print dialog. The scanner test supports USB/Bluetooth keyboard-mode scanners ending in Enter or Tab. Match the scanner's configured ending key and save; POS uses that key for exact barcode lookup and repeated scans. Install the manufacturer's Windows printer driver first. Physical output must be confirmed on the actual hardware.

Receipt printing uses the selected Windows driver's configured paper size. Match **Windows Printing preferences → Paper size** and the app's **Receipt width** to the actual roll. Forcing a custom page size can make some thermal drivers accept a job without producing paper; the app therefore leaves the print form to the driver. PDF exports still fit short receipts to their content.

New passwords require at least 12 characters and use versioned scrypt hashes. Failed password checks are rate limited across restarts. Use **Lock workspace** in the toolbar; sessions also lock after 15 minutes idle, eight hours signed in, or Windows screen locking. Schema upgrades retain a local recovery snapshot before migrating records. Optional encryption protects future backup files; the active database, local recovery snapshots and exports remain unencrypted. Protect the Windows account and storage devices. See the security and normalization notes in [the architecture guide](docs/ARCHITECTURE.md).

On this computer, admin and cashier logins share the same store. Create cashiers in **Settings → User accounts → Add user** with role **Cashier**. They open POS only and automatically use the admin's products, stock, customers and POS permissions. Admins and cashiers can use **Open register** in POS to enter the actual starting cash without losing the current bill. The admin closes the register, manages withdrawals and sees each cashier's bills and net sales in **Cashier activity today** and **Sales History**. Separate usernames/IDs keep accounts distinct even when staff names match.

```powershell
npm run build       # TypeScript check, production React build, Electron bundles
npm start           # Run the production desktop application
npm test            # Vitest database / transaction / file tests
npm run test:e2e     # Playwright tests against the real Electron application
npm run dist        # Windows NSIS installer in release/
node scripts/check-package.mjs # Verify SQLite, PDF fonts, and barcodes inside the packaged app
```

Dependency installation and building an installer may download development tools. Daily operation of the installed software is entirely local. The SQLite native library uses bundled N-API binaries; a C++ toolchain is not needed for the supported Windows x64 build. The installer preserves the application-data folder on upgrades and uninstall.

Windows builds generate a neutral storefront application icon for Devzone POS. Client branding remains inside each store's workspace and receipts. `npm run build:icons` regenerates the PNG and multi-resolution ICO assets; the original Saleem logo remains available for existing store records.

Vite/esbuild bundle the renderer libraries and Zod, so those packages are build dependencies rather than additional installed copies. The Windows package retains the runtime SQLite, PDF and barcode dependencies, the matching Windows SQLite binary, and English Electron language packs. Packaging excludes test/example folders, source maps, SQLite compiler sources, and unused browser/ES-module library variants. Builds preserve bundled libraries' license notices in `assets/THIRD-PARTY-NOTICES.txt`. `scripts/check-package.mjs` checks these exclusions and exercises the packaged SQLite, PDF fonts and text-bearing barcodes. Source tests remain in the development project and are not shipped.

## Start using the store

1. In **Backup & Restore**, select **Choose backup folder** and choose or create a folder such as `E:\POS backup`. Local folders, other partitions and USB drives are supported. The first verified backup is created immediately, and the folder is saved for future automatic backups.
2. Add or review categories, then open **Purchases → New purchase**. Select a supplier or use **Add supplier** there; products do not need to exist in the catalog first. Enter opening supplier balances only for older debt not recorded through a purchase bill.
3. Enter the purchase date and supplier invoice/reference. Select existing products or use **Add new product** to enter product names, selling units, costs, selling prices, quantities, and barcode/expiry details where applicable. **Add to receipt** stages a new product on the current bill. Existing and new products can share one supplier invoice. Add customers with opening credit balances as needed.
4. Use **Open register** in **POS / New Sale** (available to admins and cashiers), entering the actual cash float in the drawer, or zero for an empty drawer. Admins can also open it in **Expenses & Cash**. If cash checkout is blocked by a closed register, **Open register to continue** opens the same dialog and keeps the bill and payment amount; then select **Complete sale**.
5. Review **Amount paid**, **Payment method** and payment terms, then select **Save purchase**. The supplier bill, payment and unpaid supplier balance are saved first, with status **Awaiting inventory**. Stock is unchanged. Open the saved invoice and select **Add to inventory** when ready: its new products appear in **Products**, batches are created, and the bill becomes **Added to inventory**, without recording the payment or debt again. Pending bills survive a restart and can also be opened in **Inventory & Expiry → Supplier purchases**. Cancelling an unsaved purchase creates no bill, products or stock. Existing purchases remain received on upgrade. **Inventory & Expiry → Receive stock** retains the shortcut for buying and receiving together; standalone **Products → Add product** remains available for catalog maintenance and **Opening stock already owned**.
6. Open **POS / New Sale**. A USB keyboard-wedge scanner should enter the barcode followed by Enter. Repeated scans increase quantity. Products can also be found by name and clicked. Decimal quantity entry supports weighed products.
7. Enter the amount received, select the payment method and customer, and complete the sale. For an unpaid bill, select the customer and **Pay later / Khata**; the full bill is added to that customer's khata. For a partial payment, enter the amount received now and only the unpaid remainder is added. The completion screen confirms the amount added. Print or save the receipt. Credit requires a registered customer and appropriate permission.
8. Open **Udhar / Loans → Customer khata** for daily customer purchases, income/budget, monthly statements, repayments, and total outstanding. Select the customer in POS to record credit bills automatically. Add each customer once, then use **Add daily purchase** on every visit. **Supplier udhar → Statement → View bill** shows supplier purchase bills and payments. Later company payments reduce the current supplier balance; original bill amounts stay recorded. Use **Other money loans** for separate cash lending and borrowing.
9. Record customer collections, supplier payments, expenses, and cash withdrawals as they occur. At closing, count the drawer and close the register; any difference is retained.

See [the user guide](docs/USER-GUIDE.md) and [architecture notes](docs/ARCHITECTURE.md) for details.

## Local data

```text
%APPDATA%/SaleemSuperStore/
  database/saleem_store.db
  backups/
  exports/
  receipts/
  logs/
  settings/
```

SQLite is opened with WAL, foreign keys, a busy timeout, and versioned migrations. The installation directory contains application files only. Never delete or replace the database to update the app.

Backups use the SQLite backup API and are checked for integrity before being reported as successful. Daily operations continue to be saved in the local database; the chosen backup folder receives dated snapshots containing all saved records up to that time. Automatic backups run when due at startup, every hour, and at the start of each new local day **while the application is open**. The app checks each minute and retries unavailable folders automatically. All versions are retained by default. An optional limit removes older tracked copies in the selected folder only after a new verified backup; untracked files are preserved. If the configured folder or drive is absent, reconnect it or choose another folder. **Back up now** creates an additional snapshot whenever needed. The app must be open and the computer running to perform scheduled backups. A folder on a separate physical drive provides protection against failure of the database drive.

Restore validates the selected file, makes a recovery snapshot, checkpoints and closes the active database, replaces it, applies supported migrations, and requires sign-in again. Recovery copies remain in `database/`; these are supplemental copies, not the external backup.

## Delivery checks

Version 1.4.1 fixes direct receipt printing on thermal drivers that accept custom page sizes without producing paper. Receipts use the selected driver's paper form and fit its printable width. Printer setup reads back saved settings, identifies the saved printer and unsaved changes, and normalizes the legacy direct-print setting when saving. Existing store data and printer selections are retained during installation.

Version 1.4.0 adds Category → Product → Subtype organization, such as Drinks → Pepsi → 1 L / 1.5 L / 2 L / Can. Add product accepts a subtype, and the + action creates another subtype with its own barcode, prices, stock and expiry. Product-family filters are available in the catalog and POS. Pack size remains separate from selling units, so a sealed 1.5 L bottle can be counted as one Piece. Migration 9 preserves existing product IDs, names, stock, costs and historical invoice snapshots while adding optional grouping metadata. TypeScript/production compilation, backend migration/backup smoke checks, eleven desktop scenarios, and packaged SQLite/PDF/barcode checks passed. Coverage includes independent subtype sales/returns, duplicate protection, category-scoped families, CSV round trips/legacy import preservation, and a genuine version-8 upgrade with stock and expiry retained.

Version 1.3.8 adds opening Quantity and Expiry date to Add product, with measurement and per-unit price guidance based on the selected selling unit. Expiry entry enables tracking, and the catalog shows Next expiry. Batch-number inputs were removed from supplier receipts; references are generated internally. Opening inventory is valued and audited without adding supplier debt or cash payments, and metadata edits cannot add it again. TypeScript/production compilation, backend smoke checks, nine desktop workflows and packaged SQLite/PDF/barcode checks passed. Coverage includes fractional quantities, expiry validation, creation retries, rollback, unchanged catalog-only imports, supplier balances, laptop layouts, and selling 0.5 kg from opening stock at its original batch cost. Existing stock records require no schema migration.

Version 1.3.7 adds inclusive From/To date filters and All time totals to the administrator's private financial panel. Total sales, gross profit and total net profit share the existing invoice/return/cost/expense/stock-loss calculations; current balances remain separate from the selected dates. Existing daily/monthly/yearly modes and protected exports remain available. TypeScript/production compilation and two desktop scenarios passed, including exact date boundaries, cross-period returns, discounts, unpaid khata sales, voided expenses, stock losses, empty periods, invalid ranges, matching CSV exports, locked grants and cashier denial. Desktop/laptop previews were checked at 1366×768 and 1024×700. The same admin/privacy-password and five-minute grant protections cover both new reporting modes.

Version 1.3.6 restyles the POS bill panel with a maroon header and Hold bill action, numbered product rows, separate price/amount columns, visible discount entry, a pink totals area, and adjacent cancel/checkout buttons. Compact layouts show the unit rate beneath the product name. The catalog layout and billing/payment handlers retain their existing behavior. TypeScript/production compilation, nine desktop scenarios, and packaged SQLite/PDF/barcode checks passed. The scenarios cover scanning, long bills at 1366×768 and 1280×720 without horizontal overflow, discounts, held bills, sales/returns, khata and partial payments, and admin/cashier register opening. Visual previews were inspected at 1672×980, 1366×768, 1280×720 and 1024×700. Package verification now also compares all built renderer assets with the archive to catch stale UI files. The app retains the previous size reduction (339,594,347 unpacked bytes).

Version 1.3.5 reduces the unpacked Windows app from 496,293,994 to 339,590,420 bytes (31.6%) and the installer from 142,802,367 to 117,501,477 bytes (17.7%). The application archive now contains 701 files instead of 9,961; the required Electron executable/runtime accounts for most remaining space. TypeScript/production compilation, package-content checks, SQLite/PDF/barcode smoke checks, and two desktop workflows loaded directly from the reduced ASAR passed. Those workflows cover setup, sales, returns, persistence, offline permissions, purchases, expenses, held bills, reports, PDFs and barcode labels. The full Vitest runner stalled before producing test results in this environment and is not reported as passing. Older installer copies and generated test screenshots/PDF previews were removed; recovery databases were retained.

To run the desktop workflow tests against a built package while using an isolated test database:

```powershell
$env:SALEEM_TEST_ASAR = (Resolve-Path 'release/win-unpacked/resources/app.asar').Path
npx playwright test tests/e2e/desktop.spec.ts --grep 'desktop first run|stock receipt and expense'
Remove-Item Env:SALEEM_TEST_ASAR
```

Version 1.3.4 replaces the placeholder storefront icon with the bundled Saleem Super Store logo. The TypeScript/production build and all nine ICO sizes (16–256 pixels) passed validation. The packaged executable's extracted icon shows the store logo, and packaged bundle/icon matching plus SQLite, PDF-font and barcode smoke checks passed.

Version 1.3.3 adds a **Developed by Devzone System** credit beneath the sign-in form, with a separated footer and matching maroon branding. The TypeScript/production build passed; 1366×768 and 1024×700 desktop previews confirmed that the credit remains visible without overlapping the form or introducing horizontal overflow.

Version 1.3.2 removes dotted separators between receipt product rows in the shared print/PDF receipt template. The TypeScript/production build passed; rendered 58 mm and 80 mm previews confirmed borderless product cells with the existing heading/totals borders retained.

Version 1.3.1 adds **Done** to the right of **Print receipt** and **Save PDF** in the saved-sale confirmation. Done closes the confirmation without requesting either receipt output; the already-committed sale, payment and stock movements remain saved. The TypeScript/production build and two desktop scenarios passed, including a check that Done requests neither printing nor PDF saving and retains the saved sale and stock balance.

Version 1.3.0 passed 81 Vitest unit/integration tests, the TypeScript/production build, six existing desktop scenarios and the new device setup scenario. The device scenario simulates printer installation/removal, offline status, reconnection, direct 58 mm test printing, scanner suffix validation, repeated Tab-terminated scans by a cashier, and failed/successful receipt retries without duplicating sales. Printer enumeration and spooler submissions are mocked in that scenario; receipt rendering and application IPC are real. The 1.3.0 NSIS installer passed bundle matching and packaged SQLite, PDF-font and barcode checks. Physical printer/scanner acceptance remains a check on the client's hardware.

The 1.2.0 startup fix passed 76 Vitest unit/integration tests and the TypeScript/production build. The rebuilt installer passed packaged SQLite, PDF-font and barcode checks. The installed update reached the sign-in screen with the existing version-8 database; all 27 checked business tables retained identical records and database integrity checks passed. Packaging now verifies that the shipped Electron bundles match the current build. Earlier validation passed ten Playwright Electron scenarios covering first setup, admin-created POS-only cashiers sharing stock and register data, separate cashier attribution/filtering/receipts, product CSV import followed by purchases from multiple supplier companies and a multi-product sale, purchase history, barcode scanning, fractional purchases, billing, POS pay later and partial payments to customer khata, returns, normalized held bills, cashier permissions, restart persistence, workspace/idle/Windows locking, unauthorized-window IPC rejection, offline restrictions, 58/80 mm receipt PDFs, CSV round trips, statements, and backup restoration. Security tests cover legacy credential upgrades, persistent/shared password throttles, migration recovery, integrity guards, tampered backup rejection and preservation of records when rejecting a newer database. The earlier dependency audit reported zero known vulnerabilities. Print tests stub the Windows spooler; physical printing is not represented as tested.

Automated tests cover the business rules and a real Electron workflow. Physical 58/80 mm printer margins, A4 printing, the store's scanner suffix, USB-drive identification, and installer behavior on a clean Windows machine must be confirmed on the actual target hardware before commercial rollout. Windows code signing requires the store's signing certificate; an unsigned installer may show a Windows trust prompt.

No cloud service, browser-local mock database, or telemetry is used. Do not expose the SQLite file through a network share or attempt multi-computer simultaneous operation; this application is designed for one computer.
