import { getProductLooseUnit } from "./subtypes";
import { isChickenCategory } from "./chicken";
import { getHouseholdProfile } from "./household";
import { isDiaperProduct } from "./diapers";

export const isMeasuredUnit = (unit: string) =>
  ["Kilogram", "Gram", "Litre", "Millilitre"].includes(unit);
export const quantityStep = (unit: string) =>
  isMeasuredUnit(unit) ? "0.001" : unit === "Dozen" ? "0.5" : "1";
// Quantities use thousandths in storage. Keep the rule identical in IPC and POS.
export const validSellingQuantity = (quantity: number, unit: string) =>
  Number.isSafeInteger(quantity) &&
  quantity > 0 &&
  quantity % Math.round(Number(quantityStep(unit)) * 1000) === 0;
export const sellingQuantityError = (unit: string) =>
  unit === "Dozen"
    ? "Enter quantities in half-dozen steps."
    : `Enter a whole number of ${unit || "items"}.`;
const unitLabels: Record<string, string> = {
  Kilogram: "kg",
  Gram: "g",
  Litre: "litre",
  Millilitre: "mL",
  Piece: "item / pack",
  Packet: "packet",
  Box: "box",
  Dozen: "dozen",
  Carton: "carton",
};
export const unitBasis = (unit: string) =>
  unitLabels[unit] || unit || "selling unit";

export function sellingRecommendation(
  category: string,
  name: string,
  variant = "",
  preferredMode?: string,
) {
  if (isDiaperProduct(category, name))
    return {
      unit: "Piece",
      mode: "packaged",
      looseUnit: "Piece",
      guidance:
        "Stock and purchase prices are per individual diaper. Set pieces per packet and a separate packet selling price to sell either way.",
    };
  if (isChickenCategory(category))
    return {
      unit: "Kilogram",
      mode: "loose",
      looseUnit: "Kilogram",
      guidance:
        "Chicken uses kilograms only. Enter total purchase cost and weight to calculate cost per kg; set the selling price per kg separately.",
    };
  const product = name.trim().toLowerCase();
  const group = category.trim().toLowerCase();
  const size = variant.trim().toLowerCase();
  const looseUnit = getProductLooseUnit(category, name);
  let unit = "Piece";
  let mode = "packaged";
  const chicken = /chicken|poultry|meat/.test(group);
  const sweets = /sweet|mithai/.test(group);
  const staples =
    getHouseholdProfile(category, name)?.mode === "loose" ||
    (/household|grocery|groceries|other products|staples/.test(group) &&
      /\b(rice|sugar|flour|atta|ghee|pulses|daal|dal|lentils|salt|cheeni|chawal|cooking oil)\b/.test(
        product,
      ));
  const freshDairy =
    /dairy/.test(group) &&
    /\b(milk|yogurt|yoghurt|lassi)\b/.test(product) &&
    !/\b(powder|condensed|evaporated)\b/.test(product);
  const looseBakery = /bakery/.test(group) && /\bbiscuits\b/.test(product);
  const explicitlyLoose = /\b(loose|bulk|weighed|freshly squeezed)\b/.test(
    product,
  );
  const explicitlyPacked =
    /\b(packaged|packed|sealed|bottle|bottled|packet|carton|tin|canned|tub)\b/.test(
      product,
    );
  const packSize =
    /\d\s*(kg|g|gram|kilogram|ml|l|litre|liter)\b|\b(pack|packet|bottle|can|loaf|box|carton|single|piece|slice|dozen)\b/.test(
      size,
    );
  const measurable = looseUnit === "Kilogram" || looseUnit === "Litre";
  if (
    (chicken ||
      sweets ||
      staples ||
      freshDairy ||
      looseBakery ||
      explicitlyLoose) &&
    measurable &&
    !explicitlyPacked
  ) {
    unit = looseUnit;
    mode = "loose";
  }
  // A labelled pack size counts complete packages. Chicken/mithai weights still
  // describe weighed portions unless the user explicitly chooses a package.
  if (
    packSize &&
    ((!chicken && !sweets && !explicitlyLoose) ||
      /\b(pack|packet|box|single|piece)\b/.test(size))
  ) {
    unit = "Piece";
    mode = "packaged";
  }
  if (/^(box|carton|dozen)$/.test(size)) {
    unit = size === "box" ? "Box" : size === "carton" ? "Carton" : "Dozen";
    mode = "packaged";
  }
  if (preferredMode === "loose") {
    unit = measurable ? looseUnit : "Kilogram";
    mode = "loose";
  } else if (preferredMode === "packaged") {
    if (isMeasuredUnit(unit)) unit = "Piece";
    mode = "packaged";
  }
  const guidance =
    mode === "loose"
      ? `Enter the actual ${unit === "Litre" ? "volume in litres" : "weight in kilograms"}. Purchase and selling prices are per ${unitBasis(unit)}.`
      : `Count complete items or packages. A labelled weight or volume describes one package; prices are per ${unitBasis(unit)}.`;
  return { unit, mode, guidance, looseUnit };
}
