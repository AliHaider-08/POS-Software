export const isMobileServiceCategory = (name = "") =>
  /\bmob(?:ile|il)\s+services?\b/i.test(name);

export const isMobileService = (product?: { service_type?: string } | null) =>
  product?.service_type === "easyload" || product?.service_type === "package";

export const isVariableMobileService = (product: {
  service_type?: string;
  service_variable_price?: number | boolean;
}) => product.service_type === "easyload" || !!product.service_variable_price;

/** Easy Load is sold at the amount entered; retain older package pricing. */
export function mobileServicePrice(
  product: { service_type?: string; selling_price?: number },
  value: number,
) {
  if (!Number.isSafeInteger(value) || value < 0) return NaN;
  if (product.service_type === "easyload") return value;
  const rate = product.selling_price || 10_000;
  return Number((BigInt(value) * BigInt(rate) + 5_000n) / 10_000n);
}

export function defaultMobileWallet<T extends Record<string, unknown>>(
  wallets: T[],
) {
  return (
    wallets.find(
      (wallet) =>
        String(wallet.provider || "")
          .trim()
          .toLowerCase() === "mobile services",
    ) || (wallets.length === 1 ? wallets[0] : undefined)
  );
}

export const mobileServiceAliases = (product: { service_type?: string }) =>
  product.service_type === "easyload"
    ? "easyload easy load mobile balance"
    : product.service_type === "package"
      ? "direct payment directpayment direct package mobile package"
      : "";

export const mobileNumber = (value: string) =>
  value.trim().replace(/[\s()-]/g, "");
export const validMobileNumber = (value: string) =>
  /^\+?\d{7,15}$/.test(mobileNumber(value));
