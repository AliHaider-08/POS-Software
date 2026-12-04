import { describe, expect, it } from "vitest";
import {
  cleaningVariant,
  cleaningVariantSelection,
  getCleaningProfile,
  getCleaningTypeSuggestions,
} from "../shared/cleaning";
import {
  getCategoryProductSuggestions,
  getProductLooseUnit,
  getProductSizeSuggestions,
} from "../shared/subtypes";

describe("cleaning catalogue suggestions", () => {
  it("covers laundry, dishes, surfaces, bathroom supplies and cleaning tools", () => {
    const products = getCategoryProductSuggestions("Cleaning Products");
    expect(products).toEqual(
      expect.arrayContaining([
        "Washing powder",
        "Laundry liquid",
        "Laundry soap",
        "Laundry pods",
        "Fabric softener",
        "Stain remover spray",
        "Dishwashing bar",
        "Dishwashing liquid",
        "Dishwasher tablets",
        "Floor cleaner",
        "Phenyl",
        "Toilet cleaner",
        "Toilet blocks",
        "Glass cleaner",
        "Drain cleaner powder",
        "Drain cleaner liquid",
        "Bleach",
        "Disinfectant wipes",
        "Air freshener spray",
        "Garbage bags",
        "Cleaning gloves",
        "Bucket",
        "Mop",
        "Broom",
        "Cleaning sponge",
      ]),
    );
    expect(new Set(products).size).toBe(products.length);
    for (const product of products) {
      expect(
        getCleaningProfile("Cleaning Products", product),
        product,
      ).toBeDefined();
      expect(
        getCleaningTypeSuggestions("Cleaning Products", product).length,
        product,
      ).toBeGreaterThan(0);
      expect(
        getProductSizeSuggestions("Cleaning Products", product).length,
        product,
      ).toBeGreaterThan(1);
    }
  });
  it.each([
    ["Washing powder", "Kilogram", "3 kg", "5 L"],
    ["Laundry liquid", "Litre", "2 L", "1 kg"],
    ["Stain remover powder", "Kilogram", "500 g", "500 mL"],
    ["Drain cleaner powder", "Kilogram", "500 g", "1 L"],
    ["Drain cleaner liquid", "Litre", "1 L", "500 g"],
    ["Dishwashing bar", "Piece", "150 g", "1 L"],
    ["Dishwasher tablets", "Piece", "24 tablets", "1 kg"],
    ["Laundry pods", "Piece", "20 pods", "1 kg"],
    ["Cleaning sponge", "Piece", "Pack of 3", "1 L"],
    ["Toilet brush", "Piece", "Single", "1 L"],
    ["Mop bucket", "Piece", "10 L capacity", "1 kg"],
    ["Air freshener gel", "Piece", "100 g", "1 L"],
    ["Air freshener spray", "Litre", "300 mL", "100 g"],
  ])(
    "suggests correct units and sizes for %s",
    (product, unit, included, excluded) => {
      expect(getProductLooseUnit("Cleaning Products", product)).toBe(unit);
      expect(getProductSizeSuggestions("Cleaning Products", product)).toContain(
        included,
      );
      expect(
        getProductSizeSuggestions("Cleaning Products", product),
      ).not.toContain(excluded);
    },
  );
  it("combines a type with a size, supports changing either, and keeps custom text", () => {
    const types = getCleaningTypeSuggestions(
      "Cleaning Products",
      "Brand washing powder",
    );
    expect(types).toContain("Front load");
    const variant = cleaningVariant("Front load", "1 kg");
    expect(variant).toBe("Front load · 1 kg");
    expect(cleaningVariantSelection(variant, types)).toEqual({
      type: "Front load",
      size: "1 kg",
    });
    expect(cleaningVariantSelection("Front load", types)).toEqual({
      type: "Front load",
      size: "",
    });
    expect(cleaningVariantSelection("750 g promotional pack", types)).toEqual({
      type: "",
      size: "750 g promotional pack",
    });
    expect(cleaningVariant("", "1 kg")).toBe("1 kg");
    expect(
      getCleaningTypeSuggestions("Grocery Items", "Washing powder"),
    ).toEqual([]);
    expect(
      getCleaningTypeSuggestions("Cleaning Products", "Store special"),
    ).toEqual([]);
  });
  it("returns independent suggestion arrays", () => {
    getProductSizeSuggestions("Cleaning Products", "Washing powder").push(
      "Store special",
    );
    getCleaningTypeSuggestions("Cleaning Products", "Mop").push(
      "Store special",
    );
    expect(
      getProductSizeSuggestions("Cleaning Products", "Washing powder"),
    ).not.toContain("Store special");
    expect(
      getCleaningTypeSuggestions("Cleaning Products", "Mop"),
    ).not.toContain("Store special");
  });
});
