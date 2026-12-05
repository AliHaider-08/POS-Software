// Suggestions only; choosing a name never creates stock or a supplier account.
export function categoryBrandDefaults(category: string): string[] | null {
  return category.trim().toLowerCase() === "drinks"
    ? ["Pepsi", "Coca-Cola", "Fanta", "Sprite", "7 Up", "Next Cola"]
    : null;
}
