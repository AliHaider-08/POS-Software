import { describe, expect, it } from "vitest";
import {
  categorySubtypeDefaults,
  getCategoryProductSuggestions,
  getProductLooseUnit,
  getProductSizeSuggestions,
} from "../shared/subtypes";

describe("category and product suggestions", () => {
  it("offers pantry staples in household and grocery categories", () => {
    for (const category of [
      "Household Items",
      "Grocery Items",
      "Other Products",
    ])
      expect(getCategoryProductSuggestions(category)).toEqual(
        expect.arrayContaining(["Sugar", "Rice", "Ghee", "Cooking oil"]),
      );
  });
  it("distinguishes liquid oil from rice and solid ghee within the same category", () => {
    const rice = getProductSizeSuggestions("Household Items", "Basmati Rice");
    expect(rice).toEqual(
      expect.arrayContaining(["250 g", "500 g", "1 kg", "3 kg", "5 kg"]),
    );
    expect(rice).not.toContain("5 L");
    expect(getProductLooseUnit("Household Items", "Basmati Rice")).toBe(
      "Kilogram",
    );
    const oil = getProductSizeSuggestions("Household Items", "Cooking oil");
    expect(oil).toEqual(
      expect.arrayContaining(["500 mL", "1 L", "3 L", "5 L"]),
    );
    expect(oil).not.toContain("1 kg");
    expect(getProductLooseUnit("Household Items", "Cooking oil")).toBe("Litre");
    expect(getProductLooseUnit("Household Items", "Ghee")).toBe("Kilogram");
    expect(getProductSizeSuggestions("Household Items", "Ghee")).toContain(
      "3 kg",
    );
  });
  it("keeps drink sizes and separates cleaning powders from liquids", () => {
    expect(getProductSizeSuggestions("Beverage Products", "7UP")).toEqual(
      expect.arrayContaining(["500 mL", "1.5 L", "2 L", "Can"]),
    );
    expect(
      getProductSizeSuggestions("Cleaning Products", "Washing powder"),
    ).toContain("3 kg");
    expect(
      getProductSizeSuggestions("Cleaning Products", "Washing powder"),
    ).not.toContain("3 L");
    expect(
      getProductSizeSuggestions("Cleaning Products", "Floor cleaner"),
    ).toContain("5 L");
    expect(getProductLooseUnit("Cleaning Products", "Laundry liquid")).toBe(
      "Litre",
    );
    expect(getProductLooseUnit("Cleaning Products", "Cleaning sponge")).toBe(
      "Piece",
    );
  });
  it("supports chicken cuts and count-based bakery goods", () => {
    expect(getCategoryProductSuggestions("Chicken")).toContain(
      "Boneless chicken",
    );
    expect(getProductSizeSuggestions("Chicken", "Whole chicken")).toEqual(
      expect.arrayContaining(["500 g", "1 kg", "Boneless"]),
    );
    expect(getProductLooseUnit("Chicken", "Chicken breast")).toBe("Kilogram");
    expect(getCategoryProductSuggestions("Bakery Products")).toContain("Bread");
    expect(getProductSizeSuggestions("Bakery Products", "Bread")).toContain(
      "Loaf",
    );
    expect(getProductLooseUnit("Bakery Products", "Bread")).toBe("Piece");
  });
  it("leaves custom categories and products open for manual entry", () => {
    expect(getCategoryProductSuggestions("Seasonal gifts")).toEqual([]);
    expect(
      getProductSizeSuggestions("Seasonal gifts", "Special hamper"),
    ).toEqual([]);
    expect(
      getProductLooseUnit("Seasonal gifts", "Special hamper"),
    ).toBeUndefined();
    expect(categorySubtypeDefaults("Drinks")).toContain("1.5 L");
    const sizes = getProductSizeSuggestions("Household Items", "Rice");
    sizes.push("Custom");
    expect(getProductSizeSuggestions("Household Items", "Rice")).not.toContain(
      "Custom",
    );
  });
});
