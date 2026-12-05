import { describe, expect, it } from "vitest";
import { sellingRecommendation, quantityStep } from "../shared/selling";
import {
  getCategoryProductSuggestions,
  getProductLooseUnit,
  getProductSizeSuggestions,
} from "../shared/subtypes";

describe("product selling rules", () => {
  it.each([
    ["Bakery Products", "Bread", "Piece"],
    ["Bakery Products", "Bakery biscuits", "Kilogram"],
    ["Bakery Products", "Cake", "Piece"],
    ["Bakery Products", "Rusk", "Piece"],
    ["Chicken", "Boneless chicken", "Kilogram"],
    ["Cleaning Products", "Washing powder", "Piece"],
    ["Cleaning Products", "Laundry liquid", "Piece"],
    ["Dairy Products", "Milk", "Litre"],
    ["Dairy Products", "Yogurt", "Kilogram"],
    ["Dairy Products", "Milk powder", "Piece"],
    ["Dairy Products", "Butter", "Piece"],
    ["Dairy Products", "Cheese", "Piece"],
    ["Dairy Products", "Cream", "Piece"],
    ["Drinks", "7UP", "Piece"],
    ["Drinks", "Juice", "Piece"],
    ["Drinks", "Freshly squeezed juice", "Litre"],
    ["Frozen Foods", "Frozen vegetables", "Piece"],
    ["Frozen Foods", "Frozen paratha", "Piece"],
    ["Frozen Foods", "Ice cream", "Piece"],
    ["Household Items", "Rice", "Kilogram"],
    ["Household Items", "Ghee", "Kilogram"],
    ["Household Items", "Cooking oil", "Litre"],
    ["Household Items", "Broom", "Piece"],
    ["Other Products", "Pulses", "Kilogram"],
    ["Other Products", "Gift hamper", "Piece"],
    ["Personal Care", "Lux soap", "Piece"],
    ["Personal Care", "Shampoo", "Piece"],
    ["Snacks", "Chips", "Piece"],
    ["Snacks", "Loose nimko", "Kilogram"],
    ["Stationery", "Notebook", "Piece"],
    ["Sweets and Mithai", "Barfi", "Kilogram"],
  ])("recommends the selling unit for %s / %s", (category, product, unit) => {
    expect(sellingRecommendation(category, product).unit).toBe(unit);
  });
  it.each([
    ["Household Items", "Rice", "5 kg", "Piece"],
    ["Household Items", "Loose rice", "500 g", "Kilogram"],
    ["Dairy Products", "Milk", "500 mL", "Piece"],
    ["Chicken", "Boneless chicken", "500 g", "Kilogram"],
    ["Sweets and Mithai", "Barfi", "500 g", "Kilogram"],
    ["Sweets and Mithai", "Barfi", "Box", "Box"],
    ["Sweets and Mithai", "Laddu", "Piece", "Piece"],
    ["Bakery Products", "Buns", "Dozen", "Dozen"],
  ])(
    "distinguishes a package from a weighed portion: %s / %s / %s",
    (category, product, variant, unit) => {
      expect(sellingRecommendation(category, product, variant).unit).toBe(unit);
    },
  );
  it("honours the user's selected selling mode", () => {
    expect(
      sellingRecommendation("Household Items", "Rice", "5 kg", "loose"),
    ).toMatchObject({ unit: "Kilogram", mode: "loose" });
    expect(
      sellingRecommendation("Dairy Products", "Milk", "500 mL", "loose"),
    ).toMatchObject({ unit: "Litre", mode: "loose" });
    expect(
      sellingRecommendation("Chicken", "Boneless chicken", "500 g", "packaged"),
    ).toMatchObject({ unit: "Kilogram", mode: "loose" });
  });
  it.each([
    ["Chicken", "Packaged chicken", "Box"],
    ["Chicken", "Chicken pieces", "Pack of 6"],
    ["Poultry", "Canned chicken", "Can"],
    ["Chicken", "Chicken breast", "500 g"],
  ])(
    "keeps %s / %s / %s priced and stocked by kg",
    (category, product, variant) => {
      expect(
        sellingRecommendation(category, product, variant, "packaged"),
      ).toMatchObject({
        unit: "Kilogram",
        mode: "loose",
        looseUnit: "Kilogram",
      });
    },
  );
  it("offers appropriate sizes for dairy, frozen products and bakery goods", () => {
    expect(getProductSizeSuggestions("Sweets and Mithai", "Barfi")).toEqual(
      expect.arrayContaining(["500 g", "Box", "Piece"]),
    );
    expect(getProductSizeSuggestions("Other Products", "Tea")).not.toContain(
      "1 L",
    );
    expect(getProductLooseUnit("Dairy Products", "Milk powder")).toBe(
      "Kilogram",
    );
    expect(
      getProductSizeSuggestions("Dairy Products", "Milk powder"),
    ).toContain("400 g");
    expect(
      getProductSizeSuggestions("Dairy Products", "Milk powder"),
    ).not.toContain("1 L");
    expect(getProductSizeSuggestions("Dairy Products", "Butter")).toContain(
      "200 g",
    );
    expect(getProductSizeSuggestions("Dairy Products", "Cream")).toContain(
      "200 mL",
    );
    expect(getProductSizeSuggestions("Frozen Foods", "Ice cream")).toContain(
      "2 L",
    );
    expect(
      getProductSizeSuggestions("Frozen Foods", "Ice cream"),
    ).not.toContain("1 kg");
    expect(
      getProductSizeSuggestions("Frozen Foods", "Ice cream cone"),
    ).toContain("Single");
    expect(getProductSizeSuggestions("Bakery Products", "Bread")).toContain(
      "Loaf",
    );
    expect(getProductSizeSuggestions("Bakery Products", "Buns")).toContain(
      "Dozen",
    );
  });
  it("supports all category suggestions and appropriate quantity increments", () => {
    for (const category of [
      "Bakery Products",
      "Chicken",
      "Cleaning Products",
      "Dairy Products",
      "Drinks",
      "Frozen Foods",
      "Household Items",
      "Other Products",
      "Personal Care",
      "Snacks",
      "Stationery",
      "Sweets and Mithai",
    ])
      for (const product of getCategoryProductSuggestions(category)) {
        expect(sellingRecommendation(category, product).unit).toBeTruthy();
        expect(
          getProductSizeSuggestions(category, product).length,
        ).toBeGreaterThan(0);
      }
    expect(quantityStep("Kilogram")).toBe("0.001");
    expect(quantityStep("Litre")).toBe("0.001");
    expect(quantityStep("Piece")).toBe("1");
    expect(quantityStep("Box")).toBe("1");
    expect(quantityStep("Dozen")).toBe("0.5");
  });
});
