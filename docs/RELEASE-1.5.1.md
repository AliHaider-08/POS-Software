# Devzone POS 1.5.1

## Changes

1. Pending purchase bills share a stable product identity for the same barcode or category/product/subtype. Receiving another saved bill reuses that product, preserves its current selling price, and records separate batches without charging the supplier twice. Conflicting draft descriptions are rejected before recording another liability.
2. Owners can resolve blocked pending lines to an active existing product with the same selling unit. The original bill description, quantity, cost, payment, supplier dues and retry identity remain intact. Each link is audited. Received bills cannot be relinked.
3. Customer-payment, supplier-payment and payment-method reports use the recorded transaction date. Purchase-time payments use the bill date. Empty legacy payment dates fall back to the entry date.
4. Purchase descriptions are frozen independently of later product renames. New one-step receipts save line descriptions. Legacy receipts without original snapshots are frozen using the best description available at upgrade; names lost before upgrade cannot be reconstructed.
5. POS and its backend reject fractional whole-count sales, retain measured-unit decimals and allow half-dozen steps. Invalid checkout leaves stock and financial records unchanged.
6. Sales and purchase history use database pagination and global server-side filtering. Pages contain 50 invoices by default, with a hard API limit of 100. Existing list APIs remain compatible with other modules.
7. Backup status warns about a missing/empty last-success file, invalid timestamps and a last successful backup over two hours old. Existing backup versions are retained. A recent status does not replace restore drills or off-device copies.

## Verification

- TypeScript/production build passed.
- Full desktop suite: 48/48 passed.
- Packaged app: registration/restart, purchase recovery and POS/history regressions passed, 3/3.
- Package identity/content, SQLite, PDF fonts and barcode checks passed.
- Full backend run outside the execution sandbox: 252/255 passed initially. Two multi-account fixture hooks exceeded the default 10 seconds; a new pagination test also incorrectly expected administrator costs to be stripped, contrary to the existing list API.
- Fixture setup now has an explicit 30-second allowance for real password hashing; the pagination assertion checks parity with the existing API. Both affected files then passed, 7/7. All 255 backend scenarios have passing results across that full run and the targeted rerun; a second full run was not performed after these test-only corrections.
- An earlier sandboxed backend attempt was stopped after a worker-shutdown stall. Desktop checks run outside that sandbox because Windows blocks Electron sandbox-token access there.

## Upgrade and deployment

The installer is `release/Devzone POS Setup 1.5.1.exe`. Database version 15 preserves store records and creates an upgrade recovery snapshot before migrating an older on-disk database. Back up the client store before installing; retain its application-data folder. Older application versions cannot open a version-15 database.

The installer remains unsigned because no code-signing certificate is configured. Paid activation, encryption at rest, and an automatic sole-owner password-recovery flow are not provided by this release. Registration and records remain local to one computer. Follow the user guide's backup and credential-continuity procedures. Physical printer/scanner output and installation on a clean client PC still require verification on that hardware.
