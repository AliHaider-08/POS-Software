export const diaperSizes = Array.from(
  { length: 6 },
  (_, index) => `Size ${index + 1}`,
);

export const isDiaperProduct = (category: string, name = "") =>
  /\b(diapers?|nappies|pampers?)\b/i.test(`${category} ${name}`);

export const packetEnabled = (product: {
  unit?: string;
  packet_size?: number;
}) => product.unit === "Piece" && Number(product.packet_size) >= 2;

export const saleMultiplier = (
  product: { packet_size?: number },
  saleUnit?: string,
) => (saleUnit === "packet" ? Number(product.packet_size) : 1);
