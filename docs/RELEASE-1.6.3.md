# Devzone POS 1.6.3

Mobile balance actions now work through the desktop bridge. The missing permissions for listing accounts, creating an account and adding balance were preventing the Mobile balances screen from reaching the existing backend.

Startup now checks full SQLite integrity and record references before allowing the store to open. Backup status also uses a full integrity check. New products cannot inherit orphaned stock, barcode or alias records left behind by a removed product.

Repeated loan, repayment, customer-credit and khata-collection requests must match the saved transaction. Changed details are rejected instead of silently returning the earlier record. Exact retries still return the original record without repeating money movements.

Database version remains 20. Updating the application preserves saved accounts, products and transactions. The installer contains no store database, backup or sample records; clearing an existing store requires a separate, explicitly authorized cleanup.

Validation completed on 9 December 2026:

- 108 isolated workflow checks covering first-time setup, authentication, catalog/category identity, pending purchases and stock receipt, inventory damage, cash/bank/credit sales, returns, payment retries, customers, suppliers, khata, loans, expenses, register reconciliation, all 20 report types, financial privacy, CSV/PDF exports, device preferences, cashier permissions, owner recovery, backups, encryption, restore, expiry, quarantine and invalid inputs.
- Separate diaper piece/packet and mobile-service suites, including shared balances, historical returns, insufficient funds, held bills and version 17/18/19 database upgrades to version 20.
- All 74 literal frontend operations pass the preload permission check; unknown operations and backend failures remain rejected.
- TypeScript, production build and installer packaging pass. All 13 compiled files match the packaged archive. Packaged SQLite, barcode generation and PDF module loading pass. The archive contains no database, backup or environment files.

The isolated desktop host loaded its dashboard and catalog without backend errors. Full visual navigation was not completed because automatic approval review blocked screen capture. Physical printer/scanner operation and Google Drive cloud upload were not exercised. Backup tests verified local files and matching Drive-folder copies; cloud transfer remains the responsibility of Google Drive for desktop.

Temporary QA fixtures and databases were removed after verification. Recovery backups from the separately authorized local demo-data cleanup are preserved.

Installer: `release/Devzone POS Setup 1.6.3.exe`.
