import { test, expect, _electron as electron } from "@playwright/test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

function daysAgo(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

test("each supplier retains its own partial purchase balance and dated later repayments", async () => {
  test.setTimeout(120000);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    SALEEM_TEST_DATA: mkdtempSync(
      join(tmpdir(), "saleem-supplier-repayments-"),
    ),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  let app = await electron.launch({
    args: [resolve("dist-electron/main.cjs")],
    env,
  });
  try {
    let page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    const call = (action: string, payload?: unknown): Promise<any> =>
      page.evaluate(
        ({ action, payload }) => window.store.call(action, payload),
        { action, payload },
      );
    await call("setup", {
      username: "owner",
      name: "Owner",
      password: "owner-password",
    });
    await call("cash.open", { opening: 10000000 });
    const catalog = await call("catalog");
    const product = await call("product.save", {
      name: "Supplier delivery product",
      category_id: catalog.categories.find(
        (c: any) => c.name === "Household Items",
      ).id,
      unit_id: catalog.units.find((u: any) => u.name === "Piece").id,
      purchase_price: 100000,
      selling_price: 120000,
      min_stock: 0,
      expiry_tracking: false,
    });
    const firstName = "First independent supplier";
    const secondName = "Second independent supplier";
    const first = await call("supplier.save", {
      name: firstName,
      opening_balance: 0,
    });
    const second = await call("supplier.save", {
      name: secondName,
      opening_balance: 0,
    });
    const purchaseDate = daysAgo(60);
    const weekPaymentDate = daysAgo(53);
    const monthPaymentDate = daysAgo(30);
    for (const supplier_id of [first, second])
      await call("purchase.complete", {
        supplier_id,
        date: purchaseDate,
        paid: 1000000,
        payment_method: "Cash",
        reference: "Part-paid delivery",
        items: [
          {
            product_id: product,
            quantity: 20000,
            unit_cost: 100000,
            expiry_date: null,
          },
        ],
        request_id: crypto.randomUUID(),
      });

    const openUdhar = async () => {
      await page
        .getByRole("button", { name: "Udhar / Loans", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Supplier udhar", exact: true })
        .click();
    };
    const row = (name: string) =>
      page.getByRole("row").filter({ hasText: name });
    const expectSupplier = async (
      name: string,
      paid: string,
      remaining: string,
    ) => {
      const headers = (
        await page.getByRole("columnheader").allTextContents()
      ).map((header) => header.trim());
      for (const [label, amount] of [
        ["Purchase total", "20,000.00"],
        ["Paid so far", paid],
        ["Remaining udhar", remaining],
      ]) {
        expect(headers).toContain(label);
        await expect(
          row(name).getByRole("cell").nth(headers.indexOf(label)),
        ).toContainText(amount);
      }
    };
    await page.reload();
    await openUdhar();
    await expectSupplier(firstName, "10,000.00", "10,000.00");
    await expectSupplier(secondName, "10,000.00", "10,000.00");
    await expect(
      page.getByRole("columnheader", { name: "Last payment", exact: true }),
    ).toBeVisible();

    const payFirst = async (
      amount: string,
      date: string,
      reference: string,
      fullBalance = false,
    ) => {
      await row(firstName)
        .getByRole("button", { name: "Pay company", exact: true })
        .click();
      const payment = page.getByRole("dialog", {
        name: "Pay supplier company",
        exact: true,
      });
      if (fullBalance)
        await payment
          .getByRole("button", { name: "Pay full balance", exact: true })
          .click();
      else
        await payment
          .getByLabel("Payment amount (PKR)", { exact: true })
          .fill(amount);
      await expect(
        payment.getByLabel("Payment amount (PKR)", { exact: true }),
      ).toHaveValue(amount);
      await payment.getByLabel("Payment date", { exact: true }).fill(date);
      await payment
        .getByLabel("Payment method", { exact: true })
        .selectOption("Cash");
      await payment
        .getByLabel("Note / reference", { exact: true })
        .fill(reference);
      await payment
        .getByRole("button", { name: "Record company payment", exact: true })
        .click();
      await expect(payment).not.toBeVisible();
    };
    await payFirst("3000", weekPaymentDate, "Week one instalment");
    await expectSupplier(firstName, "13,000.00", "7,000.00");
    await expectSupplier(secondName, "10,000.00", "10,000.00");
    let suppliers = await call("suppliers");
    expect(suppliers.find((s: any) => s.id === first)).toMatchObject({
      purchase_total: 2000000,
      paid_at_purchase: 1000000,
      later_payments: 300000,
      total_paid: 1300000,
      balance: 700000,
    });
    expect(suppliers.find((s: any) => s.id === second)).toMatchObject({
      purchase_total: 2000000,
      paid_at_purchase: 1000000,
      later_payments: 0,
      total_paid: 1000000,
      balance: 1000000,
    });
    mkdirSync("output", { recursive: true });
    for (const width of [1366, 1024]) {
      await app.evaluate(({ BrowserWindow }, width) => {
        BrowserWindow.getAllWindows()[0].setBounds({ width, height: 768 });
      }, width);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await row(firstName).scrollIntoViewIfNeeded();
      await page.screenshot({
        path: `output/supplier-partial-payments-${width}.png`,
        fullPage: true,
      });
    }
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setBounds({ width: 1366, height: 768 });
    });

    await payFirst(
      "7000.00",
      monthPaymentDate,
      "Month one final payment",
      true,
    );
    await expect(row(firstName)).toHaveCount(0);
    await expectSupplier(secondName, "10,000.00", "10,000.00");
    await page
      .getByLabel("Company payment status", { exact: true })
      .selectOption("all");
    await expectSupplier(firstName, "20,000.00", "0.00");
    await expect(row(firstName)).toContainText("Settled");
    await expect(
      row(firstName).getByRole("button", { name: "Pay company", exact: true }),
    ).toHaveCount(0);
    await expectSupplier(secondName, "10,000.00", "10,000.00");

    await row(firstName)
      .getByRole("button", { name: "Statement", exact: true })
      .click();
    const statement = page.getByRole("dialog", {
      name: "Company statement",
      exact: true,
    });
    const weekRow = statement
      .getByRole("row")
      .filter({ hasText: "Week one instalment" });
    const monthRow = statement
      .getByRole("row")
      .filter({ hasText: "Month one final payment" });
    await expect(weekRow).toContainText("3,000.00");
    await expect(weekRow).toContainText(
      weekPaymentDate.split("-").reverse().join("/"),
    );
    await expect(monthRow).toContainText("7,000.00");
    await expect(monthRow).toContainText(
      monthPaymentDate.split("-").reverse().join("/"),
    );
    const firstLedger = await call("party.ledger", {
      kind: "supplier",
      id: first,
    });
    const laterPayments = firstLedger.payments.filter(
      (p: any) => p.kind === "supplier",
    );
    expect(
      laterPayments.map((p: any) => ({
        amount: p.amount,
        date: p.date,
        note: p.note,
      })),
    ).toEqual(
      expect.arrayContaining([
        { amount: 300000, date: weekPaymentDate, note: "Week one instalment" },
        {
          amount: 700000,
          date: monthPaymentDate,
          note: "Month one final payment",
        },
      ]),
    );
    expect(firstLedger.party.balance).toBe(0);
    expect(
      (
        await call("party.ledger", { kind: "supplier", id: second })
      ).payments.filter((p: any) => p.kind === "supplier"),
    ).toEqual([]);
    expect((await call("cash")).available).toBe(7000000);
    await statement
      .getByRole("button", { name: "Close dialog", exact: true })
      .click();

    await app.close();
    app = await electron.launch({
      args: [resolve("dist-electron/main.cjs")],
      env,
    });
    page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await call("login", { username: "owner", password: "owner-password" });
    await page.reload();
    await openUdhar();
    await page
      .getByLabel("Company payment status", { exact: true })
      .selectOption("all");
    await expectSupplier(firstName, "20,000.00", "0.00");
    await expectSupplier(secondName, "10,000.00", "10,000.00");
    suppliers = await call("suppliers");
    expect(suppliers.find((s: any) => s.id === first).balance).toBe(0);
    expect(suppliers.find((s: any) => s.id === second).balance).toBe(1000000);
  } finally {
    await app.close();
  }
});
