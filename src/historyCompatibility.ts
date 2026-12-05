import type { API, Row } from "../shared/types";

const legacyActions = new Map([
  ["sales.page", "sales"],
  ["purchases.page", "purchases"],
]);

// A renderer can hot-reload while Electron's main process and preload still
// expose an older API. Only these read operations have a safe legacy equivalent.
export async function callWithHistoryCompatibility<T>(
  call: API["call"],
  action: string,
  payload?: unknown,
): Promise<T> {
  try {
    return await call<T>(action, payload);
  } catch (error) {
    const legacy = legacyActions.get(action);
    if (
      !legacy ||
      !(error instanceof Error) ||
      !["Unknown operation.", "Operation is not permitted."].includes(
        error.message,
      )
    )
      throw error;

    // Let authentication, permissions, database and other errors propagate.
    // Never substitute an empty history for an unsuccessful legacy read.
    const history = await call<Row[]>(legacy);
    if (!Array.isArray(history))
      throw new Error(
        "Unable to read invoice history. Restart the application and retry.",
      );
    // Before pending bills were introduced, every saved purchase was received.
    const rows: Row[] =
      action === "purchases.page"
        ? history.map((row) => ({
            ...row,
            inventory_status: row.inventory_status ?? "received",
          }))
        : history;
    const query = (payload ?? {}) as Record<string, unknown>;
    const pageSize = Number(query.page_size ?? 50);
    const requestedPage = Number(query.page ?? 1);
    if (
      !Number.isSafeInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100 ||
      !Number.isSafeInteger(requestedPage) ||
      requestedPage < 1
    )
      throw new Error("Invalid history page request.");
    const sales = action === "sales.page";
    const search = String(query.search ?? "").toLowerCase();
    const filtered = rows.filter((row) => {
      const label = sales
        ? `${row.invoice} ${row.customer || "Walk-in"}`
        : `${row.invoice} ${row.supplier} ${row.reference || ""}`;
      return (
        label.toLowerCase().includes(search) &&
        (!query.date ||
          String(sales ? row.created_at : row.date).startsWith(
            String(query.date),
          )) &&
        (!query.payment_method ||
          row.payment_method === query.payment_method) &&
        (!sales || !query.cashier_id || row.user_id === query.cashier_id) &&
        (sales ||
          !query.status ||
          query.status === "all" ||
          row.inventory_status === query.status)
      );
    });
    const page = Math.min(
      requestedPage,
      Math.max(1, Math.ceil(filtered.length / pageSize)),
    );
    return {
      rows: filtered.slice((page - 1) * pageSize, page * pageSize),
      total: filtered.length,
      page,
      page_size: pageSize,
      ...(sales
        ? {
            cashiers: [
              ...new Map(
                rows.map((row) => [
                  row.user_id,
                  {
                    id: row.user_id,
                    name: row.cashier,
                    username: row.cashier_username,
                  },
                ]),
              ).values(),
            ].sort(
              (a, b) =>
                String(a.name).localeCompare(String(b.name)) || a.id - b.id,
            ),
          }
        : {}),
    } as T;
  }
}
