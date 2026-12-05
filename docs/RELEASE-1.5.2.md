# Devzone POS 1.5.2

Purchases and Sales History no longer fail with **Unknown operation** when an updated renderer is connected to an older running Electron main process or preload. The reported development session had been running since before the paginated history operations were added; Vite updated its screens without restarting that process.

Both screens first use the paginated backend. If that operation is unavailable, they read the existing purchase/sales history and apply their search, filters and page navigation to those real records. Legacy purchase rows without an inventory status are treated as received, matching the database upgrade rule. No supplier balance, invoice, stock or payment is rewritten by this compatibility handling.

The fallback is restricted to these two read operations. Authentication, permission, database and legacy-read failures propagate normally, and write operations are not retried. Updated runtimes continue to use database pagination. Restart a development session after changing Electron main/preload code to load new backend capabilities.

Database version remains 15. Installer: `release/Devzone POS Setup 1.5.2.exe`. Existing store identity and data locations are retained. The installer remains unsigned because no signing certificate is configured.

Verification passed: 10 focused compatibility/pagination tests; 5 Electron scenarios including deliberately outdated backend/preload fixtures, purchase receiving and current history navigation; 2 scenarios loaded from the packaged application; TypeScript/production build; package identity/content and packaged SQLite/PDF/barcode checks. Synthetic runtime fixtures were removed after testing. The running client process and its database were not stopped or modified by the checks.
