export type ProductIdentity = {
  id?: number;
  name?: string;
  family_name?: string;
  category_id?: number;
  unit_id?: number;
  variant?: string;
  brand?: string;
  service_type?: string;
  barcode?: string;
  active?: number | boolean;
};
export const normalizeProductText = (value = "") =>
  value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
export function productIdentityKey(product: ProductIdentity) {
  return JSON.stringify([
    Number(product.category_id),
    Number(product.unit_id),
    normalizeProductText(product.family_name || product.name),
    normalizeProductText(product.variant),
    normalizeProductText(product.brand),
    normalizeProductText(product.service_type),
  ]);
}
export function matchingProducts<T extends ProductIdentity>(
  products: T[],
  draft: ProductIdentity,
) {
  const key = productIdentityKey(draft);
  return products
    .filter((product) => product.active && productIdentityKey(product) === key)
    .sort((a, b) => (a.id || 0) - (b.id || 0));
}
export function findMatchingProduct<T extends ProductIdentity>(
  products: T[],
  draft: ProductIdentity,
) {
  const matches = matchingProducts(products, draft);
  if (draft.barcode) {
    return (
      matches.find((product) => product.barcode === draft.barcode) ||
      (matches.length === 1 && !matches[0].barcode ? matches[0] : undefined)
    );
  }
  return (
    matches.find((product) => !product.barcode) ||
    (matches.length === 1 ? matches[0] : undefined)
  );
}
