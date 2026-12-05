export function productVariantSelection(variant: string, types: string[]) {
  const type = types.find(
    (type) => variant === type || variant.startsWith(`${type} · `),
  );
  return {
    type: type || "",
    size: type ? variant.slice(type.length).replace(/^ · /, "") : variant,
  };
}
export function productVariant(type: string, size: string): string {
  return [type.trim(), size.trim()].filter(Boolean).join(" · ");
}
