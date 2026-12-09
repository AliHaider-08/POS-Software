# Devzone POS 1.5.8 — clean client setup

The client installer starts a new installation with no owner account or saved business records. First launch shows **Create your owner account**. The client enters their store name, owner's name, username, password and password confirmation, then selects **Create administrator account**. Registration returns to Sign in. After signing in, the client can add their own products, receive stock and record sales.

Standard categories, selling units and payment options remain available as setup choices. There are no prefilled products, stock batches, customers, suppliers, purchases, sales, expenses or loans. There are no default login credentials.

The installer explicitly excludes database files, backups, environment files and signing keys from the application package. Project test files and testing dependencies remain removed.

The application identity and `%APPDATA%/SaleemSuperStore` storage path remain unchanged. An update on a computer that already has a store preserves its existing accounts and records and shows Sign in. It does not erase that store or show new-registration setup again. Use this installer on a fresh client computer for the clean first-run experience. The current computer's saved records and recovery backups are retained.

Build with `npm run dist`. The Windows installer is `release/Devzone POS Setup 1.5.8.exe`.
