export const isMobileServiceCategory = (name = "") =>
  /\bmob(?:ile|il)\s+services?\b/i.test(name);

export const isMobileService = (product?: { service_type?: string } | null) =>
  product?.service_type === "easyload" || product?.service_type === "package";

export const isVariableMobileService = (product: {
  service_type?: string;
  service_variable_price?: number | boolean;
}) => product.service_type === "easyload" || !!product.service_variable_price;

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
