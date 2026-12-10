/** Business actions needed by the POS, plus the signed-in user's session controls. */
export const CASHIER_ACTIONS = new Set([
  "logout",
  "session.touch",
  "session.lock",
  "password.change",
  "catalog",
  "sale.complete",
  "sale.detail",
  "receipt.print",
  "receipt.pdf",
  "held.list",
  "held.save",
  "held.delete",
]);
