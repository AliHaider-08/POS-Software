# Saleem Super Store

An offline Windows desktop application built with Electron, React, TypeScript, Tailwind CSS, Zustand, Zod, and SQLite (`better-sqlite3`). Business records are stored on the computer; the installed application does not need internet access.

## Run the application

Use Node.js 22.12 or later and npm on Windows:

```powershell
npm ci
npm run dev
```

Create an administrator account on first launch. There are **no default credentials**, sample products, invented contact details, or demo sales in the business database. Add the store address, phone, logo, and printers in Settings.

Receipts use the bundled Saleem Super Store logo in the header and as a light watermark. A logo uploaded in Settings replaces it. Printing and PDF export support 58 mm and 80 mm paper, and short receipt PDFs fit the bill instead of leaving a full-length blank tail.

Connect devices on the client laptop through **Settings → Printer & scanner**. The app refreshes installed Windows printers, shows missing/offline/paper warnings when reported by Windows, saves the selected printer and roll width, and provides a test receipt without recording a sale. Direct receipt printing is optional and requires an explicit printer selection; reports retain their print dialog. The scanner test supports USB/Bluetooth keyboard-mode scanners ending in Enter or Tab. Match the scanner's configured ending key and save; POS uses that key for exact barcode lookup and repeated scans. Install the manufacturer's Windows printer driver first. Physical output must be confirmed on the actual hardware.

New passwords require at least 12 characters and use versioned scrypt hashes. Failed password checks are rate limited across restarts. Use **Lock workspace** in the toolbar; sessions also lock after 15 minutes idle, eight hours signed in, or Windows screen locking. Schema upgrades retain a local recovery snapshot before migrating records. Database and backup files are not encrypted at rest; protect the Windows account and storage devices. See the security and normalization notes in [the architecture guide](docs/ARCHITECTURE.md).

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

## Start using the store

1. Configure an external backup drive in **Backup & Restore**. The application verifies it is a different physical drive from the database.
2. Add or review categories, then add products with their selling units, prices, barcodes, minimum stock, and expiry-tracking preference.
3. Add suppliers and enter opening supplier balances, if any. Add customers with opening credit balances as needed.
4. Use **Open register** in **POS / New Sale** (available to admins and cashiers), entering the actual cash float in the drawer, or zero for an empty drawer. Admins can also open it in **Expenses & Cash**. If cash checkout is blocked by a closed register, **Open register to continue** opens the same dialog and keeps the bill and payment amount; then select **Complete sale**.
5. Record stock through **Inventory & Expiry → Receive stock**. Each received line creates a batch and movement record. Enter batch numbers and expiry dates for perishable products. Use a purchase with the actual opening-stock costs to enter opening inventory.
6. Open **POS / New Sale**. A USB keyboard-wedge scanner should enter the barcode followed by Enter. Repeated scans increase quantity. Products can also be found by name and clicked. Decimal quantity entry supports weighed products.
7. Enter the amount received, select the payment method and customer, and complete the sale. For an unpaid bill, select the customer and **Pay later / Khata**; the full bill is added to that customer's khata. For a partial payment, enter the amount received now and only the unpaid remainder is added. The completion screen confirms the amount added. Print or save the receipt. Credit requires a registered customer and appropriate permission.
8. Open **Udhar / Loans → Customer khata** for daily customer purchases, income/budget, monthly statements, repayments, and total outstanding. Select the customer in POS to record credit bills automatically. Add each customer once, then use **Add daily purchase** on every visit. Each bill keeps its products, date, payment, and unpaid balance. Use **Money loans** for company lending and repayments, separately from customer purchases.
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

External backups use the SQLite backup API and are checked for integrity before being reported as successful. Daily backups run at startup and hourly checks **while the application is open**. All versions are retained. If the configured USB drive is absent, reconnect it and select **Back up now**. The app must be open and the computer running to perform scheduled backups.

Restore validates the selected file, makes a recovery snapshot, checkpoints and closes the active database, replaces it, applies supported migrations, and requires sign-in again. Recovery copies remain in `database/`; these are supplemental copies, not the external backup.

## Delivery checks

Version 1.3.3 adds a **Developed by Devzone System** credit beneath the sign-in form, with a separated footer and matching maroon branding. The TypeScript/production build passed; 1366×768 and 1024×700 desktop previews confirmed that the credit remains visible without overlapping the form or introducing horizontal overflow.

Version 1.3.2 removes dotted separators between receipt product rows in the shared print/PDF receipt template. The TypeScript/production build passed; rendered 58 mm and 80 mm previews confirmed borderless product cells with the existing heading/totals borders retained.

Version 1.3.1 adds **Done** to the right of **Print receipt** and **Save PDF** in the saved-sale confirmation. Done closes the confirmation without requesting either receipt output; the already-committed sale, payment and stock movements remain saved. The TypeScript/production build and two desktop scenarios passed, including a check that Done requests neither printing nor PDF saving and retains the saved sale and stock balance.

Version 1.3.0 passed 81 Vitest unit/integration tests, the TypeScript/production build, six existing desktop scenarios and the new device setup scenario. The device scenario simulates printer installation/removal, offline status, reconnection, direct 58 mm test printing, scanner suffix validation, repeated Tab-terminated scans by a cashier, and failed/successful receipt retries without duplicating sales. Printer enumeration and spooler submissions are mocked in that scenario; receipt rendering and application IPC are real. The 1.3.0 NSIS installer passed bundle matching and packaged SQLite, PDF-font and barcode checks. Physical printer/scanner acceptance remains a check on the client's hardware.

The 1.2.0 startup fix passed 76 Vitest unit/integration tests and the TypeScript/production build. The rebuilt installer passed packaged SQLite, PDF-font and barcode checks. The installed update reached the sign-in screen with the existing version-8 database; all 27 checked business tables retained identical records and database integrity checks passed. Packaging now verifies that the shipped Electron bundles match the current build. Earlier validation passed ten Playwright Electron scenarios covering first setup, admin-created POS-only cashiers sharing stock and register data, separate cashier attribution/filtering/receipts, product CSV import followed by purchases from multiple supplier companies and a multi-product sale, purchase history, barcode scanning, fractional purchases, billing, POS pay later and partial payments to customer khata, returns, normalized held bills, cashier permissions, restart persistence, workspace/idle/Windows locking, unauthorized-window IPC rejection, offline restrictions, 58/80 mm receipt PDFs, CSV round trips, statements, and backup restoration. Security tests cover legacy credential upgrades, persistent/shared password throttles, migration recovery, integrity guards, tampered backup rejection and preservation of records when rejecting a newer database. The earlier dependency audit reported zero known vulnerabilities. Print tests stub the Windows spooler; physical printing is not represented as tested.

Automated tests cover the business rules and a real Electron workflow. Physical 58/80 mm printer margins, A4 printing, the store's scanner suffix, USB-drive identification, and installer behavior on a clean Windows machine must be confirmed on the actual target hardware before commercial rollout. Windows code signing requires the store's signing certificate; an unsigned installer may show a Windows trust prompt.

No cloud service, browser-local mock database, or telemetry is used. Do not expose the SQLite file through a network share or attempt multi-computer simultaneous operation; this application is designed for one computer.
