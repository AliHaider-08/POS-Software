export const isChickenCategory = (category: string) =>
  /\b(chicken|poultry)\b/i.test(category);

export const isWeighedChicken = (category: string, unit: string) =>
  isChickenCategory(category) && unit === "Kilogram";

// Quantities are thousandths of a kg (grams); prices and amounts are paisa.
// Round weight down so a sale by amount never exceeds the requested budget.
export function chickenWeightForAmount(amount: number, rate: number): number {
  if (
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    !Number.isSafeInteger(rate) ||
    rate <= 0
  )
    return 0;
  const weight = Number((BigInt(amount) * 1000n) / BigInt(rate));
  return Number.isSafeInteger(weight) && weight <= 1_000_000_000 ? weight : 0;
}
