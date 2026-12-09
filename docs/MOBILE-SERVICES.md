# Mobile Services

## Add money stock and services

Open **Products → Add product** and select **Mobile Services**. Select **Easy Load** or **Direct Payment** in the second field. Enter the **Total Balance / Money Stock (PKR)** currently available on the mobile account in the third field and save.

No separate provider setup is required. When you add the second service, the form shows the shared current balance. Leave it unchanged to use the same money stock; it is not added twice. Existing provider accounts remain linked to their products. If the store already has several balance accounts, select the appropriate one under More options.

Changing the entered total records a balance correction, rather than adding the total on top of existing funds. The form checks the balance it originally loaded so an intervening sale cannot be silently overwritten. For example, if a form opened at PKR 5,000 and a sale has since reduced it to PKR 4,900, reopen the form before changing the balance.

More options also contains an optional custom service name, duration, notes and fixed-package pricing. Existing fixed packages are preserved. The Mobile balances screen is still available for separate account management and acquisition costs that differ from credited funds. New funds entered through the simple product form are valued at face value; balance reductions preserve the remaining cost basis proportionally. Corrections are recorded in the balance history and do not initiate real money transfers.

## Sell normally through POS

Search for **Easy Load** (Easyload also works) or **Direct Payment**. Select the service, enter the amount and select **Add to bill**. Phone number and reference are optional in More options. Complete the bill using the normal payment or authorised khata flow.

A PKR 100 service from PKR 5,000 money stock leaves PKR 4,900 when the sale completes. Physical products and multiple services can share the same bill. Held/cancelled bills do not deduct balance, and aggregate checks prevent several lines from overspending the shared stock. A saved transaction retry does not repeat its deduction.

The merchant performs the actual load, payment or package through the usual provider phone/app process. POS records the sale and money stock; it does not contact a telecom company.

## Refunds and updates

Service refunds do not create physical inventory. Refund the customer using the existing sales return flow. Restore mobile balance only when the provider has actually returned those funds; the checkbox is labelled **Provider refunded balance**. A customer-only refund leaves provider money consumed.

Database version 20 preserves accounts, balances, costs, product/packet settings, movement history, invoices and held bills, and creates an upgrade snapshot. Full backups include mobile money stock and service sales. Older verified backups remain importable. Do not reset store data when installing the update.
