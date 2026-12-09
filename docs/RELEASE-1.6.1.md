# Devzone POS 1.6.1 — mobile money stock directly in Add Product

Selecting **Mobile Services** in Add Product now shows three primary fields:

1. **Category:** Mobile Services.
2. **Service:** Easy Load or Direct Payment.
3. **Total Balance / Money Stock (PKR):** money currently available in the mobile account.

The balance account is created automatically when needed. Both service products share the money stock; adding the second service does not credit the same balance a second time. Existing linked accounts are retained. Owners with multiple existing accounts can select one under More options. New balance additions use face-value acquisition cost; the existing Mobile balances screen remains available for discounted acquisition costs or separate account management.

At POS, search Easy Load/Easyload or Direct Payment, select it, enter the amount and add it to the bill. Customer mobile number and transaction reference are optional under More options. Both new service types accept variable amounts. Existing fixed-price packages retain their previous amounts and prices, with fixed package configuration available under More options.

Example: enter PKR 5,000 as total balance. A PKR 100 service sale records PKR 100 revenue and leaves PKR 4,900 balance. Adding a bill item or holding/cancelling a bill does not consume money stock. The balance is deducted only when the complete sale commits; retries cannot repeat the debit.

Entering a corrected total in Add/Edit product records the difference as an audited balance adjustment. Stale forms cannot overwrite intervening sales or top-ups. Repeated product saves with the same balance request do not re-credit funds or reset a balance already consumed by subsequent sales. A failed product save rolls back its balance changes. Negative balances and amounts beyond available funds are rejected.

Database version 20 preserves existing accounts, provider balances, cost basis, movement history, products, fixed packages, invoices and held bills. Older backups remain importable. Clean installs require owner registration and contain no sample products or balances. Apply this update without resetting the client data folder.

POS records services performed through the merchant's normal phone/provider process; it does not send telecom requests itself.

Verification covers inline setup, shared stock, PKR 100 sales for both types without phone details, searches, retries, insufficient funds, balance corrections, stale form protection, failed-save rollback, old fixed packages, previous service billing/refunds/held bills, diaper piece/packet sales, backup compatibility and schema upgrades. Verification uses isolated databases, leaving the active store unchanged.

Installer: `release/Devzone POS Setup 1.6.1.exe`.
