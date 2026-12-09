# Devzone POS 1.6.0 — Mobile Services in POS

The **Mobile Services** category supports **Easyload / mobile balance** and **Direct package** products. The owner records the provider's existing balance using **Products → Mobile balances**, then adds services to the regular product catalog. A PKR 100 easyload is a normal POS bill item with a customer phone number and optional provider reference. Packages have a configured provider debit and customer price.

Physical products and multiple services can share one bill. Completing the sale deducts the provider balance atomically with the invoice, payment and stock updates. Insufficient balances or failed cash payments roll back the entire bill. Holding a bill reserves no funds, and retries cannot duplicate a completed debit. Balance acquisition costs support weighted service costs/profit without assuming commission rates. Provider balance top-ups are records of funds already received; they do not initiate transfers or create automatic cash expenses.

Mobile services do not use physical stock, supplier purchases, expiry dates or low-stock alerts. Receipts and invoice details retain the mobile number and service reference. A customer-only refund leaves provider funds consumed; a separately confirmed provider refund restores the original balance and cost without creating physical inventory.

Database version 19 preserves existing owner accounts, products, diaper packet configuration, invoices, stock and held bills. An upgrade snapshot is created, and older verified backups remain importable. Clean installs require owner registration and contain no sample products or balances. Do not reset the client data folder for this update.

Actual recharge/package activation is performed through the merchant's provider app or phone. POS records the service sale; this release does not connect to a telecom API.

Verification covers PKR 100 cash easyload, packages, mixed bills, multiple services, balance limits, cash rollback, idempotent retries, receipts, held bills, provider and customer-only refunds, permissions, legacy backup validation and migrations. Diaper piece/packet behavior is checked separately. No active store records are changed by verification.

Build: `npm run dist`. Installer: `release/Devzone POS Setup 1.6.0.exe`.
