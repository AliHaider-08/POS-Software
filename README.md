# Saleem Super Store

An offline Windows desktop application built with Electron, React, TypeScript, Tailwind CSS, Zustand, Zod, and SQLite (`better-sqlite3`). Business records are stored on the computer; the installed application does not need internet access.

## Run the application

Use Node.js 22.12 or later and npm on Windows:

```powershell
npm ci
npm run dev
```

Create an administrator account on first launch. There are **no default credentials**, sample products, invented contact details, or demo sales in the business database. Add the store address, phone, logo, and printers in Settings.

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
4. Open the cash register in **Expenses & Cash**, entering the actual cash float in the drawer.
5. Record stock through **Inventory & Expiry → Receive stock**. Each received line creates a batch and movement record. Enter batch numbers and expiry dates for perishable products. Use a purchase with the actual opening-stock costs to enter opening inventory.
6. Open **POS / New Sale**. A USB keyboard-wedge scanner should enter the barcode followed by Enter. Repeated scans increase quantity. Products can also be found by name and clicked. Decimal quantity entry supports weighed products.
7. Enter the amount received, select the payment method and customer, and complete the sale. Print or save the receipt. Credit requires a registered customer and appropriate permission.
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

The current build passed 56 Vitest unit/integration tests, six Playwright Electron scenarios, the TypeScript/production build, and packaged-runtime checks. End-to-end coverage includes first setup, barcode scanning, fractional purchases, billing, returns, held bills, cashier permissions, restart persistence, offline restrictions, 58/80 mm receipt PDFs, CSV round trips, statements, and backup restoration. The dependency audit reported zero known vulnerabilities at build time. Print tests stub the Windows spooler; physical printing is not represented as tested.

Automated tests cover the business rules and a real Electron workflow. Physical 58/80 mm printer margins, A4 printing, the store's scanner suffix, USB-drive identification, and installer behavior on a clean Windows machine must be confirmed on the actual target hardware before commercial rollout. Windows code signing requires the store's signing certificate; an unsigned installer may show a Windows trust prompt.

No cloud service, browser-local mock database, or telemetry is used. Do not expose the SQLite file through a network share or attempt multi-computer simultaneous operation; this application is designed for one computer.
