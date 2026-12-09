import type { Row } from "../shared/types";

/** A repeated request must describe the transaction that was actually saved. */
export function assertUnchangedRetry(
  saved: Row,
  request: Row,
  fields: string[],
) {
  if (fields.some((field) => saved[field] !== request[field]))
    throw new Error(
      "This request was already saved with different details. Open the original record before starting a new transaction.",
    );
}
