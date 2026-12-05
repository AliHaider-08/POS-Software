# Saleem Super Store user guide

## Accounts and access

Creating an administrator, changing administrator access, or resetting an administrator's password requires confirmation of the current administrator password. This prevents an open session from bypassing financial privacy through user management.

The first person to open the software creates the administrator account. Store its password securely. Administrators manage products, udhar, inventory, customers, suppliers, the cash register, expenses, settings, backups, and reports. Cashiers sign in directly to a **POS-only workspace**, where they scan products, complete sales, hold their own bills, and print/save their own sale receipts. Cashier accounts cannot open management pages or call their protected operations. Administrators can grant cashier discounts, price changes, and credit sales in Settings. Disabling an account preserves its recorded history.

For this single-computer installation, create each cashier in **Settings → User accounts → Add user**, give them a unique username and password, select **Cashier**, and leave **Account enabled** checked. The admin stays signed in while creating accounts. Sign out and use the new cashier's credentials to start selling. Every account automatically uses the same store products, prices, inventory, customer list and POS rules; no separate database setup is required.

Admins and cashiers can open the shared cash register directly in POS using **Open register**, entering the actual starting cash (zero if the drawer is empty). If a cash payment needs an open register, **Open register to continue** opens this dialog without clearing the current bill or payment amount. After opening, select **Complete sale** to save the bill and print/save its receipt. The administrator closes/reconciles the register at the end of the day and manages withdrawals. POS shows whether the register is open. Each saved sale records the signed-in cashier's account, deducts the same inventory managed by the admin, and updates the shared register for cash payments. The admin dashboard's **Cashier activity today** section shows each cashier's bill count and net sales; returns reduce the total of the cashier who made the original sale. **Sales History → Filter cashier** identifies accounts by username and ID, so two staff members with the same name remain separate. Admins handle returns, supplier purchases, stock adjustments, customer collections and reports.

Use a password or passphrase with at least 12 characters for new accounts and password changes. Existing passwords continue to work and their stored hashes upgrade automatically on successful sign-in. Repeated incorrect passwords cause a temporary delay that survives restarting the app; switching between sign-in and password-confirmation forms does not bypass it.

Use **Lock workspace** in the top toolbar when leaving the till. The workspace also locks after 15 minutes without clicks, key presses or scrolling, after eight hours signed in, and when Windows locks. Sign in again to continue. Changing an account password or disabling it also stops other sessions from using that account. The separate financial privacy panel continues to have its shorter five-minute lock.

Database upgrades automatically create a local recovery snapshot in `database/upgrade-backups/` before changing existing records. Keep external backups configured as well. Database files, exports and backups are not encrypted by the application; use a protected Windows account and appropriate device/backup-drive encryption for physical data protection.

## Set up the store before selling

1. Open **Products → Add product** and choose the product's selling unit. Enter the existing **Quantity** and **Expiry date**, plus its per-unit purchase cost and selling price. Enter quantity zero to save only catalog details. **Import CSV** remains available for catalog details without adding stock.
2. Open **Suppliers** and add each company you purchase from. A product can be purchased from different supplier companies on different invoices.
3. For supplier purchases, open **Inventory & Expiry → Receive stock**. Save one purchase invoice per supplier, with all products received from that company, actual quantities, unit costs, expiry dates where applicable, and the amount paid. Batch references are generated automatically. The remaining amount is recorded in that supplier's account.
4. Use **Sell available stock** to open POS. Each completed sale reduces the batches used for its products. Products without eligible stock cannot be sold.

The Inventory page shows progress through these steps. Its **Supplier purchases** tab keeps purchase invoices, product quantities, batch costs, and amounts paid or unpaid at purchase. Open an invoice to review or print it. Later supplier payments are available in **Suppliers → Statement**. **Stock batches** identifies the company that supplied each batch, and **Movement history** records quantities received and sold.

## Supplier company dues and customer khata

In **Receive stock → How are you buying this stock?**, choose **Pay in full now · cash purchase** for an immediately paid purchase. The full paid amount follows the invoice total automatically, stock increases, and this invoice adds no supplier debt. Choose **Weekly credit / pay later** to receive stock before paying the supplier: enter zero or an advance payment. Only the unpaid amount appears as company dues. Record each actual weekly payment with **Money loans → Pay company**; choosing weekly credit does not automatically make payments or schedule deductions.

When receiving supplier stock, enter the **Amount paid (PKR)** on the purchase invoice. For example, a PKR 100,000 purchase with PKR 30,000 paid increases that supplier's outstanding balance by PKR 70,000. Open **Udhar / Loans → Money loans** to see company dues Saleem must pay. Existing unpaid supplier purchases and opening balances appear automatically.

Use **Pay company** to record a partial payment or **Pay full balance** to settle the company account. The same payment reduces the supplier balance in both Money loans and Suppliers. Cash payments also update the cash register and require sufficient cash. **Statement** shows the original purchases and all company payments; unpaid-at-purchase figures remain historical, while the current company balance includes later payments. **Customer khata** remains for amounts customers owe Saleem. Existing separate cash lending and borrowing records are under **Other money loans**.

## Products and barcode scanners

In **Categories → Edit**, manage **Suggested subtypes / sizes** for that category (one per line or separated by commas). Drinks starts with bottle sizes and cans; other categories have relevant starting suggestions. In **Products → Add product**, select the category, enter a name such as 7UP, and click a suggested subtype such as **1.5 L** or **Can**. You can also type a custom subtype. Save each size separately with its own barcode, selling price and quantity. Editing category suggestions never changes existing products or stock.

Every category includes **Other** in its product choices, including categories with no suggested products. Select **Other** to show the required **Custom product name** field. Enter the actual name, then add its size, barcode, prices and stock as usual. The actual name is saved and appears among the category's products next time. Select a suggested product to return to the standard name field, or click **Other** again to close the extra field. When adding a product, switching categories closes the extra field and clears an unsaved custom name.

**Stationery** includes product suggestions for writing supplies, notebooks, paper, files, office tools, adhesives, art supplies and school accessories. Choose **Show all** to see more suggested products. Sizes depend on the product: pen colours, pencil grades, notebook pages, paper sizes and colour sets. Use **Pack / bottle / piece** and set the selling unit to Piece, Packet or Box as appropriate. Enter your own barcode, price and actual stock when saving each item. The category is added automatically on upgrade if missing; an existing Stationery category keeps its settings.

**Cleaning Products** suggests laundry supplies, dishwashing products, floor and surface cleaners, bathroom cleaners, disinfectants, air fresheners, paper products, waste bags and cleaning tools. Choose **Show all products** to browse the full list. Select a product, choose a **Suggested cleaning type**, then click a size. For example, Washing powder → Front load → 1 kg saves **Front load · 1 kg** as its subtype; Dishwashing liquid → Lemon → 500 mL saves **Lemon · 500 mL**. Selecting another type keeps the chosen size. **Size only** removes the type, and you can always type a custom subtype. Each saved combination has its own barcode, selling price and stock. Sealed bottles, bars, pods, tablets and tools are normally sold by Piece, Packet or Box; loose powders can use Kilogram and loose liquids can use Litre. Existing products and category settings keep their saved values.

The Add product form follows four steps: **Category & product → Size & how you sell it → Barcode → Prices & stock**. Category examples include bakery goods, chicken cuts, cleaning supplies, drinks, frozen foods and household staples. Under Household Items or Other Products, choose Sugar, Rice, Ghee or Cooking oil; the size suggestions follow the product (grams/kilograms for rice, millilitres/litres for oil). These examples are optional; you can always type a different product or size.

Selling recommendations use the category, product name and subtype together. Chicken, loose mithai, pantry staples and loose bakery biscuits normally use Kilogram; fresh milk/lassi use Litre and loose yogurt uses Kilogram. Bread, cakes, packaged frozen food, drinks, personal care, cleaning supplies, snacks and stationery normally count complete items or packages. Selecting a labelled pack such as 5 kg rice or 500 mL milk switches the suggestion to Piece; one package is one unit. Chicken and mithai gram sizes can describe weighed portions and keep Kilogram. Box, Carton and Dozen are suggested for those explicit subtypes. Powder, liquid, count, paper, page and pack sizes follow the selected product; custom products remain editable.

The form automatically selects a suggested unit for new products. Choosing a selling mode or unit yourself takes priority over further suggestions. Existing products keep their saved units. Purchase cost and selling price are entered **per selling unit**, and the preview identifies the price basis. The software does not invent prices or convert entered prices/quantities when you change the unit: review both before saving. Opening stock, received stock and POS use the same saved unit; measured stock supports decimal quantities, counted items normally step by one, and Dozen can step by half a dozen. Receipts show the quantity and selling unit. A sealed 5 kg bag priced at PKR 1,500 and quantity 3 means three bags; loose rice priced at PKR 300 per kg and quantity 2.5 means 2.5 kg for PKR 750.

**Company / brand name** appears beside the category and product name for categories other than **Chicken**. Selecting Chicken hides this field and its preview row; the Products table also hides the company/brand column when filtered to Chicken. New chicken products are saved without a brand. For other categories, enter the company, manufacturer or brand, such as **Lux** for a soap product, or select a name already used in the store. Leave it blank for unbranded products. The name appears in the live product preview and the Products table's **Company / brand** column; the product search also matches it. Edit a product to update or clear its company/brand. New subtypes inherit the existing product's brand, which you can change before saving.

Use the section shortcuts at the top to jump directly to Product, Size & unit, Barcode or Prices & stock. The product preview shows your selected category, company/brand, size, selling price, barcode and opening stock as you work. The opening stock value uses your reference purchase price. Save and Cancel stay visible while scrolling. **More options** contains Minimum stock level, Description and Active product; values entered there are saved even if you close that section. Existing products open these options automatically. Keyboard focus starts at Category (or Product name when a category is already selected).

Choose **Pack / bottle / piece** for sealed goods: four 5 kg rice bags are **Quantity 4, unit Piece**, with prices per bag. Choose **Loose / by weight or volume** for measured goods: **Quantity 2.5, unit Kilogram** means 2.5 kg of chicken or rice, with prices per kilogram; oil can use Litre. The form suggests a suitable unit when you choose a selling mode. Check prices and quantity if you change the unit; changing the unit does not convert entered numbers. Chicken is added to existing stores if that category is missing, without replacing custom categories or suggestions.

In **Products → Add product**, click **Barcode / internal code** and scan the barcode printed on the product (or type it exactly). Scanner Enter/Tab endings finish the barcode field without saving the form. Save the product with its quantity and selling price. Codes keep leading zeros, and the same code cannot be assigned to two products, including archived products. If a product has no printed code, choose **Generate internal barcode**, save, and print its barcode labels to attach to the product. Inventory stock batches display the saved barcode and can be searched by it.

To replace a saved code, open **Edit product**, click the barcode field and scan the replacement. The existing code is selected for replacement, and the new code is linked only after **Save product**. Shift+Tab remains available to move back through fields.

At **POS / New Sale**, click **Scan barcode or search products** (or press **F2**) and scan. Configure the scanner's Enter or Tab ending in **Settings → Printer & scanner**. A matching active product is added at its selling price; scanning again increases its bill quantity. Unknown codes and products without sellable stock show an error and do not add an item. Complete the sale to save the bill and deduct stock.

Barcode lookup covers all product categories, even when a different category is selected for browsing. Each size or subtype uses its own saved barcode and selling price. Barcodes remain saved across app restarts; product updates that omit the barcode keep the existing code. Use **Edit product → Barcode / internal code** to replace or explicitly clear it.

Choose the correct selling unit when adding each product. Quantity, minimum stock and per-unit prices follow that measurement, with up to three decimal places for quantities. For example, 0.750 Kilogram means 750 grams, while 2.5 Litre means two and a half litres. Unit conversions between cartons and pieces are not automatic; receive and sell in the product's configured unit. A product's unit cannot change once it has stock history.

**Quantity** on Add product records stock already on hand at the reference purchase price. Entering an expiry date enables expiry tracking; tracked opening stock requires a valid date on or after today. **Next expiry** in the catalog shows the earliest dated available stock still on hand. Editing product details does not add stock again; receive additional quantities and expiry dates through Receive stock.

### Product sizes and subtypes

Use **Category → Product name → Subtype / size**. For example, choose Drinks, enter Pepsi as Product name, then enter 1 L, 1.5 L, 2 L or Can as the subtype. Each subtype is saved as its own catalog item with its own barcode, purchase/selling price, quantity and expiry stock. The **+** action beside an item adds another subtype with the product name, category and selling unit already selected. Enter the new subtype's barcode, prices and stock separately. The same approach supports other products, such as rice packs, snack sizes and different product types; subtype text is editable.

Pack size and stock measurement are separate. For ten sealed 1.5 L bottles, choose **Piece** and enter quantity **10**. The subtype is **1.5 L**. Use Litre or Kilogram when the product is actually sold by measured volume or weight. Packaging is not automatically converted to a different stock unit.

In Products, select a category and then **Filter product** to see that product's subtypes. In POS, choose the category and use the Product selector. Scanning a subtype's barcode selects that specific size and its price. To group an existing item, edit its Product name to the base name and enter its Subtype / size; its barcode, stock history and previous invoice snapshots are retained.

Enter the barcode exactly as printed. A barcode must belong to only one product. Code 128 supports custom internal text codes. EAN-13, EAN-8, and UPC-A labels require the appropriate numeric length and check digit. Use the label action on Products to choose the barcode format and number of copies, then print through the system dialog.

Scanners should use keyboard mode with an Enter suffix, or a Tab suffix selected in **Settings → Printer & scanner**. In POS, the barcode/search field accepts scans; the selected ending key searches for an exact barcode. Scan the same code again to increase the quantity. For manual name searches, click the matching product. An unknown code shows an error and does not create a product or bill line.

The left side of POS contains the scan field, recent-scan feedback, and searchable product shortcuts. The right side shows the live bill, quantities, prices, discounts, total, payment, and change. Repeated scans update the same bill line. Scans and quantity increases that exceed available stock are rejected. Use **Price / discount** to reveal permitted line adjustments. Long bills scroll inside the item list while payment controls remain visible.

Press **F2** to focus the barcode field, **F4** to enter the amount received, and **F8** to complete the sale. Shortcuts are disabled while a dialog is open or a sale is processing. **Exact amount** fills the total due; cash amount shortcuts fill a selected note amount. Review the change or remaining customer credit before completing payment. After saving, the confirmation offers **Print receipt**, **Save PDF** and **Done**, in that order. Choose **Done** to close the confirmation and return to scanning without printing or creating a PDF. The sale, payment and stock updates remain saved. Printing or saving a receipt is optional; existing receipts can be accessed later from Sales History.

CSV imports need columns `name,barcode,category,unit,purchase_price,selling_price`. Optional columns include `variant,brand,min_stock,expiry_tracking,description,active`. For a grouped item, `name` is the base product (Pepsi) and `variant` is its subtype (1.5 L). Exports include this column. An older CSV without `variant` preserves an existing grouped item's identity when its barcode matches; an explicitly blank `variant` clears that item's grouping. Prices are PKR decimal values and quantities are ordinary selling-unit quantities. Categories and units must already exist. Use `true`/`false` for boolean fields. A matching barcode updates its existing product; an empty/new barcode creates a product. Import validates the entire file and saves all rows atomically. Receive stock through Inventory & Expiry → Receive stock. CSV imports update product details.

## Stock receipts and opening stock

Add the supplier, then open Inventory & Expiry → Receive stock. Select each product and enter quantity in its selling unit, per-unit cost, and expiry. Batch references are generated automatically. Use separate lines for stock with different expiry dates. Dates are required for products with expiry tracking enabled. The paid amount can be less than the invoice total; the difference becomes supplier credit. Cash payments require an open cash register.

For existing stock on first setup, use Quantity and Expiry date in Add product with the accurate reference purchase cost. This creates inventory and its movement history without a supplier purchase, debt, expense or cash payment. Record supplier invoices through Receive stock instead. Supplier opening balances represent older debt; do not duplicate that debt in both an opening balance and an unpaid purchase.

## Daily chicken purchases and sales

Create the chicken product once under **Chicken**. Chicken uses **Kilogram** only for stock, purchases and sales. In **Add product**, enter the total chicken purchase cost and opening weight; **PKR 15,000 for 20 kg** calculates **PKR 750 per kg** automatically as a result, without a separate purchase-rate input. The exact total values the opening stock, including any rounding remainder. Enter zero weight and zero cost to add stock later. The Chicken form hides barcode entry; select the product by name in POS. Existing saved Chicken barcodes are retained when editing. Set the selling price per kg separately. Historical stock stored in another unit is never silently converted; create a separate kilogram product instead.

For each daily delivery, open **Inventory & Expiry → Receive stock**, select the supplier and chicken product, and enter its weight in kg and total purchase cost. For example, **20 kg for PKR 15,000** calculates **PKR 750 per kg**. Choose the purchase date and payment terms, then save. Each delivery retains its own cost and stock history; the exact invoice cost is preserved even when the calculated cost per kg needs rounding. Receiving stock does not change your selling price.

In POS, selecting or scanning chicken sold by Kilogram opens **Chicken weight / amount**. Enter the actual weight, such as **0.750 kg**, or choose **Customer amount in PKR**. At a selling rate of PKR 1,500 per kg, 0.750 kg costs PKR 1,125. A PKR 1,000 budget gives 0.666 kg for PKR 999: calculated weight rounds down to the nearest gram so the price stays within the budget. Weigh that quantity before adding it to the bill. Amount calculations are before discounts; any discounts still appear on the bill. **Weight / amount** on a bill line lets you replace its weight. Stock decreases by the saved weight when the sale completes, and the receipt records that weight and rate. Cashiers use the set selling rate unless they have permission to change prices.

## Udhar / Loans

**Customer khata** is the main Udhar register. Add each customer once, including their phone, optional address, monthly income/budget (for example PKR 12,000), and any older opening debt with its date. The income/budget is a current reference amount; it does not count as a payment or change what the customer owes.

After adding a khata customer, their account opens automatically. Add the customer only once. On every visit, choose **Add daily purchase**, select the products and quantities, enter **Paid now** (zero for a fully unpaid purchase), and save. The system creates a separate dated bill, updates stock, and adds only the unpaid amount to this same customer's khata. Two visits on the same day remain two separate bills; the daily view totals them together. Visits on different days appear under their own dates. You can also use **Add daily purchase** beside a customer in the register.

For scanner checkout, choose **New credit sale** to open POS with the customer already selected. Selecting the same customer in POS directly has the same effect. Fully paid purchases remain visible without increasing debt. The daily Paid column and monthly payment total include payments at purchase and later repayments; the running debt subtracts each payment once. Changing the statement month only filters the account view and never resets the customer or limits their visits. After saving a new daily purchase, the current month opens so the saved bill is visible.

Choose the statement month to see **Day by day** totals or **All transactions**, including invoice links with the purchased products and quantities. The statement shows purchases, unpaid amounts, linked cash loans, repayments, return credits, opening debt, and month closing debt. **Total outstanding now** includes all dates; it can differ from a past month's closing balance. Debt carries forward between months. Export the selected month as a PDF statement.

Use **Add past udhar** for an earlier purchase recorded outside this system, with its actual date, unpaid amount, and description. This adds customer debt only; it does not receive stock, create sales revenue, or replace a new POS bill. Do not enter the same debt again as an opening balance or a second purchase.

Use **Collect payment** for partial or full repayment with its actual date and payment method. A collection clears outstanding store credit first, then linked money loans from oldest to newest. The khata shows the collection once even when it is split between balances. Overpayment and backdated payments that would make a later day's account negative are rejected. Product returns reduce store credit through the normal return workflow.

The **Money loans** tab is for Saleem Super Store's money lent to companies and other business parties, with due dates, repayment history, and overdue/settled filters. Enter the company/party name when creating a loan. New company loans are separate from customer product accounts. Older loans and any previously linked customer balances are retained; they are not silently reassigned or deleted. Contacts are never merged by name. Borrowed-money history remains in this register.

Cash lending reduces the open register; borrowing increases it. Repayments reverse that direction. Cash entries require an open register and are posted to the current session even when their recorded business date is earlier. Noncash methods do not change drawer cash. Loan principal and repayments do not count as sales, expenses, or profit. Udhar records require administrator access and are saved locally, across restarts and in backups. Supplier credit remains in Suppliers.

Existing data is preserved on upgrade. Older payments retain their recorded dates. Where an old opening balance had no date, it is dated to the earliest saved customer activity, or the upgrade date if there was none; its amount is preserved.

If the screen reports that the running system needs a restart, close Saleem Super Store and launch the updated application again. Refreshing the screen alone cannot load an updated desktop backend. Saved records are retained.

## Billing

Select a registered customer for credit or leave Walk-in selected. Review quantities and, if permitted, prices and discounts. Item discounts are monetary amounts for the whole line; the invoice discount applies to the bill after item discounts. Enter the actual money received. Cash overpayment produces change; a noncash payment must not exceed the invoice total.

Complete sale saves the invoice, item allocations, payment, credit, stock deductions, movements, and audit record together. If eligible stock is insufficient, nothing is saved. Expired and quarantined stock cannot be sold. The system uses the earliest valid expiry first.

Hold a bill by entering a label. It persists across restarts and does not reserve stock. Hold or cancel the current cart before resuming another bill. Stock and prices are validated again when completing the resumed bill. Unsaved carts are not business transactions; use Hold before leaving a bill unfinished.

## Receipts and printers

Configure the business name, address, contact number, logo and footer in **Settings → Business & POS**. Select the printer and 58 mm or 80 mm receipt width in **Settings → Printer & scanner**. After saving a bill, click **Print receipt** once to send one copy directly to the selected printer without a Windows print dialog. If no specific printer is selected, the Windows default printer is used. The button is disabled while the print job is being sent. Configure the driver roll width to match. Save PDF is available for electronic copies. Completed receipts can be reprinted from Sales History.

Print a sample before store use and confirm margins, paper cutting, and text legibility. A4 reports use the report print option or PDF export. The application does not install printer drivers or send vendor-specific cash-drawer/cutter commands.

Printed and PDF receipts list products without separator lines between product rows. The receipt heading and totals borders remain in place.

## Inventory, expiry and returns

Inventory & Expiry shows each batch and movement. Filter expiry to today, 3, 7, or 30 days, or view expired/quarantined batches. Physical stock can include expired goods; POS available stock excludes expired and quarantined batches.

To dispose of stock, choose Adjust and enter a negative quantity with Damage, Wastage, or Expired and a clear explanation. Stock-count corrections may be positive or negative. Every change records a movement and administrator audit event. Count each batch separately to reconcile actual shelf quantities.

An administrator can process partial or full returns from Sales History. Enter the returned quantities and reason. Returned goods enter quarantine unless explicitly marked inspected and sellable. Do not approve food, dairy, or frozen goods without checking packaging, storage conditions, and expiry. Expired goods remain blocked. Quarantined batches can later be approved through Inventory after inspection. Returns reduce outstanding customer credit first, then refund the rest through the selected method.

## Customers and suppliers

Statements show original invoices, payments, and customer-return credit adjustments. Record partial or full payments against the current outstanding balance. A payment cannot exceed that balance. Opening balances can be set when creating the contact and are not silently editable afterward. Edit contact details without changing historical invoices.

## Expenses and cash reconciliation

Open the register with the actual drawer float. Cash sales and customer collections increase cash. Cash purchases, supplier payments, expenses, refunds, and withdrawals reduce it. Bank Transfer and other noncash methods are tracked separately.

Expense editing reverses the old cash effect and records the new effect in the current open register. Voiding keeps the original record and reverses its financial effect. At closing, enter counted cash. The system retains any difference instead of changing transactions to hide it.

## Reports

Profit and cash balance figures are hidden on the dashboard. Click **Profit & balances** (or the protected cash balance) to open the private panel. On first use, confirm your administrator login password and set a **separate privacy password** with at least 12 characters. Later openings require this privacy password, even when you are already signed in.

Choose **Date range** and set **From date** and **To date** to see total sales and profit for that inclusive period. Choose **All time** for the combined totals across all saved financial records. Daily, Monthly, and Yearly shortcuts remain available. **Total sales** is after discounts and returns and includes cash, noncash and unpaid khata sales. **Gross profit** subtracts original batch costs; **Total profit** is net profit after expenses and recorded stock losses. The balances section shows **current** register cash, customer credit due, and supplier payables; these balances are independent of the historical period selected above. PDF, CSV and print exports follow the selected period.

Close the panel or select **Lock & close** to hide the figures. The panel also locks when you leave the application window and after five minutes. Financial values and access tokens are not saved in browser storage. Profit & loss in Reports uses the same private panel and password, including PDF, CSV, and print exports. Native save/print dialogs may lock the private view while the authorized export finishes.

Use **Settings → Financial privacy** to change a forgotten privacy password by confirming your administrator login password. Cashiers cannot set or unlock the privacy password. Ordinary permitted cashier operations and cash-register reconciliation remain available through their normal modules.

Choose a report and date range. Today, Week, Month, and Year shortcuts set the date range. Inventory and party-balance reports are current snapshots; transaction reports follow the chosen dates. Profit uses original batch costs and recorded refunds, expenses, and stock losses. Unrecorded costs cannot appear in net profit.

PDF reports show PKR and selling-unit quantities. General report CSVs store money in integer paisa and quantities in thousandths, with an explicit note on the reports screen. Product CSVs instead use decimal PKR prices and ordinary quantities for convenient re-import.

## Backups and recovery

In **Backup & Restore**, click **Choose backup folder** and choose or create a folder such as `E:\POS backup`. A local folder, another partition or a USB drive can be used. The app creates and verifies a first backup before saving the location. Daily operations are saved continuously in the local database shown on the right; **Local database integrity: Checked** confirms database health, rather than backup configuration.

The chosen folder receives dated, verified SQLite copies containing all saved records at the time of each backup. Automatic backups run when due at startup, every hour and at the start of each new local day while the app is open. The app checks each minute and retries if the folder was unavailable. Keep the folder's drive connected; use **Back up now** for an additional snapshot. The schedule does not run while the app or computer is off. All versions are kept; review disk space regularly. A separate physical drive is recommended for protection against failure of the database drive, but is not required for selecting a folder.

Run Validate a backup file or Run full integrity check as needed. To restore, select a backup and confirm the replacement. A recovery copy is created first. Sign in using the accounts contained in that backup. Restore replaces newer transactions with the selected snapshot, so verify the backup date carefully.

Do not manually copy an open database or delete its WAL/SHM files. Do not put the live database on a shared network folder. Keep a separate, secure copy of external backups for protection against theft, fire, or drive loss.

## Connect a receipt printer and barcode scanner

On the client laptop, connect the receipt printer, install its manufacturer's Windows driver and confirm it appears in Windows Printers & scanners. USB, Bluetooth and network printers can be used when their driver exposes a Windows print queue. Pair Bluetooth devices or configure the printer's network connection in Windows first.

1. Sign in as an administrator and open **Settings → Printer & scanner**. Select **Refresh printers**, then choose the receipt printer installed on this laptop. The list also refreshes every 15 seconds while this settings page is visible and when the application regains focus.
2. Choose **58 mm** or **80 mm** to match the paper roll and the driver setting. Select **Print test receipt** and check the physical output. The test does not create a sale or change stock/cash.
3. Receipts always print directly without a Windows print dialog. Reports retain their regular print dialog. Select **Save device settings** to keep the printer and paper width across restarts.
4. Put the scanner in **USB keyboard mode** using its manual. For Bluetooth keyboard scanners, pair in Windows first. Set its ending key to **Enter** (recommended) or **Tab**, and select the matching **Scanner ending key** in the application. Click **Test barcode scanner** and scan a product. Check the received code and ending key, then save.
5. In POS, press **F2** or click the barcode field before scanning. Repeated scans increase the product quantity. Product barcodes must already be registered in Products; unknown codes show a message. Scanner input is handled in the barcode field so entering payment amounts is not interrupted.

Printer choices are saved for this laptop; select the local printer again when moving to a different laptop. If the configured printer disappears, the application asks for reconnection instead of silently printing to another device. Windows-reported offline, out-of-paper, jam and paused conditions are shown when available. A successful Windows print submission does not prove that paper came out; confirm with the physical test. If a receipt fails, fix the printer and retry **Print receipt** on the existing bill. Do not create the sale again.

Keyboard scanners behave like keyboards; the test confirms received input rather than claiming a separate USB connection status. Serial-port scanners, raw USB printers without a Windows print driver, automatic cutter commands and cash-drawer control require model-specific integration and are not provided by this device setup.

## Support information

Application data is under `%APPDATA%/SaleemSuperStore`, independent of the installation location. Errors are recorded in its `logs` folder. Upgrades must preserve this folder. If startup fails, retain the complete data folder and backups before attempting recovery. Restoring the computer or reinstalling the program does not replace the need for backups.

If startup says **Database belongs to a newer application version**, the shortcut is opening an older application than the one that last used the database. Install the latest update over the existing application and use its desktop or Start menu shortcut. Release **1.3.1** supports database version **8**. Keep the database and its migration history intact; deleting the database or lowering its version number can lose records or make them incompatible.
