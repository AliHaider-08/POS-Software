# Devzone POS 1.5.9 — diapers, sizes, and packet sales

Products now include the standard **Baby Care / Diapers** category with suggestions for **Size 1** through **Size 6**. Enter the actual company in **Company / brand**. Different companies can have the same product name and size while retaining separate prices, barcodes, and stock. Custom size descriptions remain available.

Use **Piece** as the stock unit. Enter the individual diaper purchase cost and selling price. Set **Diapers per packet** to the count printed on the package and enter its separate **Packet selling price**. The size number does not determine the packet count. To receive five packets containing 40 diapers each, enter 200 pieces as stock; the purchase cost is per diaper.

Selecting a configured product in POS opens **Sell individual pieces or packets**. Enter pieces, packets, or both. For example, two individual diapers and one packet of 40 consume 42 pieces from the same stock. Packet prices are calculated directly, so they do not need to divide evenly into a price per diaper. Held bills preserve both line types. An outdated held packet count must be reconfirmed before checkout.

Receipts and sales history show the sold unit. Returns restore the original number of pieces per packet even if the product's packet count has since changed. Stock reports count individual pieces. Packet returns use whole packets; individual items sold as pieces can be returned separately.

Database version 18 upgrades existing stores with an upgrade snapshot. Existing accounts and records are preserved, and older verified backups remain importable. Fresh installations still require owner registration and contain no sample products or transactions. Do not reset the client's data folder to apply this update.

Verification covered mixed piece/packet sales, separate brands, exact prices, stock limits, held bills, receipts, returns, cashier price permissions, old backup validation, and migration of existing records. Verification used isolated temporary or in-memory databases; the active store database was not modified.

Build with `npm run dist`. Installer: `release/Devzone POS Setup 1.5.9.exe`.
