import { describe, expect, it } from "vitest";
import {
  getHouseholdProductGroups,
  getHouseholdProductSuggestions,
  getHouseholdProfile,
} from "../shared/household";
import {
  getCategoryProductSuggestions,
  getProductLooseUnit,
  getProductSizeSuggestions,
} from "../shared/subtypes";
import { sellingRecommendation } from "../shared/selling";
import { productVariant, productVariantSelection } from "../shared/variants";

describe("Pakistani household product choices", () => {
  it("offers the requested pantry items and keeps every choice usable", () => {
    const names = getCategoryProductSuggestions("Household Items");
    expect(names).toEqual(
      expect.arrayContaining([
        "Sugar",
        "Gur",
        "Shakkar",
        "Ghee",
        "Cooking oil",
        "Rice",
        "Black tea",
        "Dal mash",
        "Dal moong",
        "Dal masoor",
        "Dal chana",
        "White chickpeas",
        "Black chickpeas",
        "Rajma",
        "Lobia",
        "Wheat flour",
        "Maida",
        "Besan",
        "Sooji",
        "Salt",
        "Tissue",
        "Broom",
        "Aluminium foil",
      ]),
    );
    expect(new Set(names).size).toBe(names.length);
    expect(
      getHouseholdProductGroups()
        .flatMap((group) => group.products.map((product) => product.name))
        .sort(),
    ).toEqual([...names].sort());
    for (const name of names) {
      const profile = getHouseholdProfile("Household Items", name);
      expect(profile?.name, name).toBe(name);
      expect(profile?.types.length, name).toBeGreaterThan(0);
      expect(
        getProductSizeSuggestions("Household Items", name).length,
        name,
      ).toBeGreaterThan(1);
    }
  });

  it.each([
    ["Cheeni", "Sugar", "Kilogram"],
    ["Gur", "Gur", "Kilogram"],
    ["Dalmash", "Dal mash", "Kilogram"],
    ["Daal mash", "Dal mash", "Kilogram"],
    ["Urad", "Dal mash", "Kilogram"],
    ["Dal moong", "Dal moong", "Kilogram"],
    ["Dal masoor", "Dal masoor", "Kilogram"],
    ["Dal chana", "Dal chana", "Kilogram"],
    ["Kabuli chana", "White chickpeas", "Kilogram"],
    ["Kala chana", "Black chickpeas", "Kilogram"],
    ["Chai patti", "Black tea", "Kilogram"],
    ["Sarson ka tail", "Mustard oil", "Litre"],
    ["Cooking oil", "Cooking oil", "Litre"],
    ["Tea bags", "Tea bags", "Piece"],
    ["Aluminium foil", "Aluminium foil", "Piece"],
  ])(
    "recognizes %s and offers the right measurement",
    (name, canonical, unit) => {
      expect(getHouseholdProfile("Household Items", name)?.name).toBe(
        canonical,
      );
      expect(getProductLooseUnit("Household Items", name)).toBe(unit);
    },
  );

  it("keeps dry food weights, oil volumes and household counts separate", () => {
    for (const name of ["Rice", "Dal mash", "Gur", "Black tea", "Ghee"])
      expect(getProductSizeSuggestions("Household Items", name)).not.toContain(
        "1 L",
      );
    expect(getProductSizeSuggestions("Household Items", "Black tea")).toContain(
      "190 g",
    );
    expect(getProductSizeSuggestions("Household Items", "Rice")).toContain(
      "25 kg",
    );
    expect(
      getProductSizeSuggestions("Household Items", "Cooking oil"),
    ).toContain("5 L");
    expect(
      getProductSizeSuggestions("Household Items", "Cooking oil"),
    ).not.toContain("1 kg");
    expect(getProductSizeSuggestions("Household Items", "Broom")).not.toContain(
      "1 kg",
    );
  });

  it("preserves the food subtype while changing size and restores it for editing", () => {
    const types = getHouseholdProfile("Household Items", "Dal mash")!.types;
    expect(productVariant("Washed", "500 g")).toBe("Washed · 500 g");
    expect(productVariantSelection("Washed · 500 g", types)).toEqual({
      type: "Washed",
      size: "500 g",
    });
    expect(productVariantSelection("Washed", types)).toEqual({
      type: "Washed",
      size: "",
    });
    expect(productVariantSelection("Shop bag 2 kg", types)).toEqual({
      type: "",
      size: "Shop bag 2 kg",
    });
    expect(productVariant("", "1 kg")).toBe("1 kg");
  });

  it("supports loose sales and counted packs without applying household choices to other categories", () => {
    for (const name of ["Dal mash", "Gur", "Black tea", "Rice"])
      expect(sellingRecommendation("Household Items", name)).toMatchObject({
        unit: "Kilogram",
        mode: "loose",
      });
    expect(
      sellingRecommendation("Household Items", "Cooking oil"),
    ).toMatchObject({ unit: "Litre", mode: "loose" });
    expect(
      sellingRecommendation("Household Items", "Dal mash", "Washed · 500 g"),
    ).toMatchObject({ unit: "Piece", mode: "packaged" });
    expect(
      sellingRecommendation(
        "Household Items",
        "Rice",
        "Basmati · 5 kg",
        "loose",
      ),
    ).toMatchObject({ unit: "Kilogram", mode: "loose" });
    expect(sellingRecommendation("Household Items", "Honey").unit).toBe(
      "Piece",
    );
    expect(getHouseholdProfile("Cleaning Products", "Rice")).toBeUndefined();
    expect(getHouseholdProfile("Drinks", "Black tea")).toBeUndefined();
    expect(
      getHouseholdProfile("Household Items", "Store special"),
    ).toBeUndefined();
    const suggestions = getHouseholdProductSuggestions();
    suggestions.push("Store special");
    expect(getHouseholdProductSuggestions()).not.toContain("Store special");
    const sizes = getProductSizeSuggestions("Household Items", "Dal mash");
    sizes.push("Shop bag");
    expect(
      getProductSizeSuggestions("Household Items", "Dal mash"),
    ).not.toContain("Shop bag");
  });
});
