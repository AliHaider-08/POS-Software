import { describe, expect, it, vi } from "vitest";
import { callWithHistoryCompatibility } from "../src/historyCompatibility";
import type { API } from "../shared/types";

describe("history with an older running Electron API", () => {
  it("uses the paginated backend directly when supported", async () => {
    const result = { rows: [], total: 0, page: 1, page_size: 50 };
    const call = vi.fn().mockResolvedValue(result);
    expect(
      await callWithHistoryCompatibility(call, "sales.page", { page: 1 }),
    ).toBe(result);
    expect(call).toHaveBeenCalledExactlyOnceWith("sales.page", { page: 1 });
  });
  it.each(["Unknown operation.", "Operation is not permitted."])(
    "loads and filters sales from the legacy API after %s",
    async (message) => {
      const rows = Array.from({ length: 123 }, (_, i) => ({
        id: i + 1,
        invoice: `SAL-${i + 1}`,
        customer: i === 0 ? "Early customer" : null,
        created_at: i === 0 ? "2024-01-15 23:59:59" : "2024-01-16 00:00:00",
        payment_method: i === 0 ? "Bank Transfer" : "Cash",
        user_id: i === 0 ? 2 : 1,
        cashier: i === 0 ? "Counter" : "Owner",
        cashier_username: i === 0 ? "counter" : "owner",
      })).reverse();
      const call = vi.fn(async (action: string) => {
        if (action === "sales.page") throw new Error(message);
        if (action !== "sales") throw new Error("Unexpected operation");
        return rows;
      }) as unknown as API["call"];
      const second = await callWithHistoryCompatibility<any>(
        call,
        "sales.page",
        { page: 2 },
      );
      expect(second).toMatchObject({ page: 2, page_size: 50, total: 123 });
      expect(second.rows).toHaveLength(50);
      expect(second.rows[0].id).toBe(73);
      const found = await callWithHistoryCompatibility<any>(
        call,
        "sales.page",
        {
          page: 5,
          search: "EARLY CUSTOMER",
          date: "2024-01-15",
          cashier_id: 2,
          payment_method: "Bank Transfer",
        },
      );
      expect(found).toMatchObject({ page: 1, total: 1, rows: [{ id: 1 }] });
      expect(found.cashiers).toHaveLength(2);
    },
  );
  it("loads supplier purchases and filters the full history by status and reference", async () => {
    const call = vi
      .fn()
      .mockRejectedValueOnce(new Error("Unknown operation."))
      .mockResolvedValueOnce([
        {
          id: 2,
          invoice: "PUR-2",
          supplier: "Company",
          reference: "Current",
          inventory_status: "received",
        },
        {
          id: 1,
          invoice: "PUR-1",
          supplier: "Company",
          reference: "Old bill",
          inventory_status: "pending",
        },
      ]);
    expect(
      await callWithHistoryCompatibility(call, "purchases.page", {
        search: "OLD BILL",
        status: "pending",
      }),
    ).toMatchObject({ total: 1, rows: [{ id: 1 }] });
    expect(call).toHaveBeenLastCalledWith("purchases");
  });
  it("treats older purchase rows without a status as already received", async () => {
    const call = vi
      .fn()
      .mockRejectedValueOnce(new Error("Unknown operation."))
      .mockResolvedValueOnce([
        { id: 1, invoice: "PUR-1", supplier: "Company" },
      ]);
    expect(
      await callWithHistoryCompatibility(call, "purchases.page", {
        status: "received",
      }),
    ).toMatchObject({
      total: 1,
      rows: [{ id: 1, inventory_status: "received" }],
    });
  });
  it.each([
    "Please sign in.",
    "Permission denied.",
    "Database integrity check failed.",
  ])("does not fall back on %s", async (message) => {
    const call = vi.fn().mockRejectedValue(new Error(message));
    await expect(
      callWithHistoryCompatibility(call, "sales.page"),
    ).rejects.toThrow(message);
    expect(call).toHaveBeenCalledTimes(1);
  });
  it("propagates a legacy read failure and never retries a write", async () => {
    const call = vi
      .fn()
      .mockRejectedValueOnce(new Error("Unknown operation."))
      .mockRejectedValueOnce(new Error("Permission denied."));
    await expect(
      callWithHistoryCompatibility(call, "purchases.page"),
    ).rejects.toThrow("Permission denied.");
    const write = vi.fn().mockRejectedValue(new Error("Unknown operation."));
    await expect(
      callWithHistoryCompatibility(write, "purchase.stock", 1),
    ).rejects.toThrow("Unknown operation.");
    expect(write).toHaveBeenCalledTimes(1);
  });
});
