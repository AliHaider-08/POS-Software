// Starting suggestions only. Names, sizes and selling units remain editable.
import { getCleaningProductSuggestions, getCleaningProfile } from "./cleaning";
import { diaperSizes, isDiaperProduct } from "./diapers";
import { isMobileServiceCategory } from "./mobile-services";
import {
  getHouseholdProductSuggestions,
  getHouseholdProfile,
} from "./household";
type CategoryProfile =
  | "drinks"
  | "dairy"
  | "sweets"
  | "snacks"
  | "frozen"
  | "bakery"
  | "chicken"
  | "personal"
  | "cleaning"
  | "household"
  | "stationery"
  | "grocery";
const weightSizes = ["250 g", "500 g", "1 kg", "3 kg", "5 kg"];
const liquidSizes = ["250 mL", "500 mL", "1 L", "3 L", "5 L"];
const drinkSizes = [
  "250 mL",
  "300 mL",
  "330 mL Can",
  "500 mL",
  "1 L",
  "1.5 L",
  "2 L",
  "2.25 L",
  "5 L",
  "Can",
];

function categoryProfile(name: string): CategoryProfile | undefined {
  const category = name.trim().toLowerCase();
  if (/\bstationery\b/.test(category)) return "stationery";
  if (/drink|beverage/.test(category)) return "drinks";
  if (/dairy/.test(category)) return "dairy";
  if (/sweet|mithai/.test(category)) return "sweets";
  if (/snack/.test(category)) return "snacks";
  if (/frozen/.test(category)) return "frozen";
  if (/bakery/.test(category)) return "bakery";
  if (/chicken|poultry|meat/.test(category)) return "chicken";
  if (/personal care/.test(category)) return "personal";
  if (/cleaning/.test(category)) return "cleaning";
  if (/household/.test(category)) return "household";
  if (/grocery|groceries|other products|staples/.test(category))
    return "grocery";
  return undefined;
}

export function getCategoryProductSuggestions(categoryName: string): string[] {
  if (isMobileServiceCategory(categoryName))
    return ["Easy Load", "Direct Payment"];
  if (isDiaperProduct(categoryName)) return ["Diapers", "Diaper pants"];
  switch (categoryProfile(categoryName)) {
    case "stationery":
      return [
        "Ballpoint pen",
        "Pencil",
        "Notebook",
        "Eraser",
        "Sharpener",
        "Ruler",
        "Gel pen",
        "Fountain pen",
        "Ink refill",
        "Marker",
        "Highlighter",
        "Whiteboard marker",
        "Register",
        "Diary",
        "Drawing book",
        "Copy paper",
        "Coloured paper",
        "Chart paper",
        "Sticky notes",
        "Envelope",
        "File folder",
        "Clipboard",
        "Stapler",
        "Staples",
        "Paper clips",
        "Binder clips",
        "Paper punch",
        "Glue stick",
        "Liquid glue",
        "Adhesive tape",
        "Scissors",
        "Correction pen",
        "Correction tape",
        "Colour pencils",
        "Crayons",
        "Watercolours",
        "Oil pastels",
        "Paint brush",
        "Geometry box",
        "Pencil case",
        "Calculator",
      ];
    case "drinks":
      return ["7UP", "Pepsi", "Coca-Cola", "Sprite", "Juice", "Mineral water"];
    case "dairy":
      return ["Milk", "Yogurt", "Butter", "Cheese", "Cream", "Lassi"];
    case "sweets":
      return ["Mithai", "Barfi", "Gulab jamun", "Jalebi", "Laddu", "Halwa"];
    case "snacks":
      return ["Chips", "Biscuits", "Nimko", "Popcorn", "Chocolate", "Wafers"];
    case "frozen":
      return [
        "Chicken nuggets",
        "Samosa",
        "Frozen paratha",
        "Seekh kebab",
        "Frozen vegetables",
        "Ice cream",
      ];
    case "bakery":
      return ["Bread", "Buns", "Rusk", "Cake", "Bakery biscuits", "Patties"];
    case "chicken":
      return [
        "Whole chicken",
        "Boneless chicken",
        "Chicken breast",
        "Chicken leg",
        "Chicken wings",
        "Chicken mince",
      ];
    case "personal":
      return [
        "Soap",
        "Shampoo",
        "Toothpaste",
        "Hair oil",
        "Body lotion",
        "Face wash",
      ];
    case "cleaning":
      return getCleaningProductSuggestions();
    // Some stores group pantry staples under Household Items.
    case "household":
      return getHouseholdProductSuggestions();
    case "grocery":
      return [
        "Sugar",
        "Rice",
        "Ghee",
        "Cooking oil",
        "Wheat flour",
        "Pulses",
        "Salt",
        "Tea",
        "Spices",
      ];
    default:
      return [];
  }
}

export function categorySubtypeDefaults(name: string): string[] {
  if (isMobileServiceCategory(name)) return ["Easy Load", "Direct Payment"];
  if (isDiaperProduct(name)) return [...diaperSizes];
  switch (categoryProfile(name)) {
    case "stationery":
      return [
        "Single",
        "Pack of 6",
        "Pack of 12",
        "Box",
        "Small",
        "Medium",
        "Large",
      ];
    case "drinks":
      return [...drinkSizes];
    case "dairy":
      return ["250 mL", "500 mL", "1 L", "200 g", "500 g", "1 kg"];
    case "sweets":
      return ["250 g", "500 g", "1 kg", "Box", "Piece"];
    case "snacks":
      return [
        "Small packet",
        "Large packet",
        "Family pack",
        "50 g",
        "100 g",
        "200 g",
      ];
    case "frozen":
      return ["250 g", "500 g", "1 kg", "Pack of 6", "Pack of 12"];
    case "bakery":
      return ["Small", "Large", "Half dozen", "Dozen", "Piece", "Loaf"];
    case "chicken":
      return [
        "250 g",
        "500 g",
        "1 kg",
        "2 kg",
        "Whole",
        "Cut pieces",
        "Boneless",
      ];
    case "personal":
      return ["50 mL", "100 mL", "200 mL", "400 mL", "75 g", "100 g", "150 g"];
    case "cleaning":
      return [
        "250 mL",
        "500 mL",
        "1 L",
        "3 L",
        "5 L",
        "500 g",
        "1 kg",
        "3 kg",
        "Sachet",
      ];
    case "household":
      return [
        ...weightSizes,
        "1 L",
        "3 L",
        "5 L",
        "Small",
        "Medium",
        "Large",
        "Pack of 3",
        "Pack of 6",
      ];
    case "grocery":
      return [...weightSizes, "1 L", "3 L", "5 L", "Packet", "Box"];
    default:
      return [];
  }
}

function productMeasure(
  categoryName: string,
  productName: string,
): "weight" | "liquid" | "count" | undefined {
  const product = productName.trim().toLowerCase();
  const category = categoryProfile(categoryName);
  const household = getHouseholdProfile(categoryName, productName);
  if (household) return household.measure;
  if (category === "stationery") return "count";
  if (
    (category === "grocery" || category === "household") &&
    /\b(tea|coffee|nuts|dry fruits)\b/.test(product)
  )
    return "weight";
  const cleaning = getCleaningProfile(categoryName, productName);
  if (cleaning) return cleaning.measure;
  if (category === "personal" && /\b(soap|toothpaste)\b/.test(product))
    return "count";
  if (
    category === "dairy" &&
    /\b(powder|yogurt|yoghurt|butter|cheese)\b/.test(product)
  )
    return "weight";
  if (category === "dairy" && /\bcream\b/.test(product)) return "liquid";
  if (category === "frozen" && /\bice cream\b/.test(product))
    return /\b(cone|bar|stick|cup)\b/.test(product) ? "count" : "liquid";
  if (category === "bakery" && /\b(cake|biscuits|rusk)\b/.test(product))
    return "weight";
  if (category === "snacks" && /\b(loose|bulk|weighed)\b/.test(product))
    return "weight";
  if (
    /\b(rice|sugar|flour|atta|ghee|pulses|daal|dal|lentils|salt|spices|cheeni|chawal)\b/.test(
      product,
    )
  )
    return "weight";
  if (/\b(powder)\b/.test(product)) return "weight";
  if (
    /\b(oil|milk|lassi|juice|water|bleach|liquid|shampoo|lotion|face wash)\b/.test(
      product,
    )
  )
    return "liquid";
  if (/\b(powder|detergent|surf)\b/.test(product)) return "weight";
  if (category === "drinks") return "liquid";
  if (category === "chicken" || category === "sweets") return "weight";
  if (
    category === "dairy" &&
    /\b(yogurt|yoghurt|butter|cheese)\b/.test(product)
  )
    return "weight";
  if (category === "cleaning" && /\b(cleaner|dishwash)\b/.test(product))
    return "liquid";
  if (
    category === "frozen" &&
    /\b(chicken|vegetables|meat|kebab|mince|ice cream)\b/.test(product)
  )
    return "weight";
  if (category === "personal" && /\b(soap|toothpaste)\b/.test(product))
    return "count";
  if (category === "bakery" || category === "snacks") return "count";
  if (
    (category === "household" || category === "cleaning") &&
    /\b(tissue|broom|foil|sponge|mop|brush|bag)\b/.test(product)
  )
    return "count";
  return undefined;
}

export function getProductSizeSuggestions(
  categoryName: string,
  productName: string,
): string[] {
  const category = categoryProfile(categoryName);
  const product = productName.trim().toLowerCase();
  if (!product) return categorySubtypeDefaults(categoryName);
  if (isDiaperProduct(categoryName, productName)) return [...diaperSizes];
  const household = getHouseholdProfile(categoryName, productName);
  if (household) return [...household.sizes];
  const cleaning = getCleaningProfile(categoryName, productName);
  if (cleaning) return [...cleaning.sizes];
  if (category === "dairy") {
    if (/\bpowder\b/.test(product))
      return ["100 g", "250 g", "400 g", "500 g", "1 kg"];
    if (/\b(butter|cheese)\b/.test(product))
      return ["100 g", "200 g", "250 g", "500 g", "1 kg"];
    if (/\b(yogurt|yoghurt)\b/.test(product))
      return ["200 g", "500 g", "1 kg", "2 kg"];
    if (/\bcream\b/.test(product))
      return ["100 mL", "200 mL", "250 mL", "500 mL", "1 L"];
    if (/\b(milk|lassi)\b/.test(product))
      return ["250 mL", "500 mL", "1 L", "2 L"];
  }
  if (category === "frozen") {
    if (/\bice cream\b/.test(product))
      return /\b(cone|bar|stick|cup)\b/.test(product)
        ? ["Single", "Pack of 4", "Pack of 6", "Pack of 12"]
        : ["100 mL", "250 mL", "500 mL", "1 L", "2 L"];
    if (/\bparatha\b/.test(product))
      return ["Pack of 5", "Pack of 10", "400 g", "500 g", "1 kg"];
    if (/\b(samosa|kebab)\b/.test(product))
      return ["Pack of 6", "Pack of 12", "Pack of 24", "500 g", "1 kg"];
    return ["250 g", "500 g", "1 kg", "2 kg", "Pack of 6", "Pack of 12"];
  }
  if (category === "bakery") {
    if (/\bbread\b/.test(product))
      return ["Small", "Large", "400 g", "600 g", "800 g", "Loaf"];
    if (/\b(buns?|patties)\b/.test(product))
      return ["Single", "Pack of 4", "Pack of 6", "Half dozen", "Dozen"];
    if (/\bcake\b/.test(product))
      return ["Small", "Large", "Slice", "500 g", "1 kg", "2 kg", "Box"];
    if (/\b(rusk|biscuits)\b/.test(product))
      return ["200 g", "250 g", "400 g", "500 g", "1 kg", "Box"];
  }
  if (category === "snacks") {
    if (/\b(nimko|nuts|chickpeas)\b/.test(product))
      return [
        "100 g",
        "250 g",
        "500 g",
        "1 kg",
        "Small packet",
        "Large packet",
      ];
    if (/\bchocolate\b/.test(product))
      return ["Single", "Small", "Large", "50 g", "100 g", "200 g", "Box"];
  }
  if (category === "stationery") {
    if (
      /\b(colou?r pencils?|crayons?|watercolou?rs?|oil pastels?)\b/.test(
        product,
      )
    )
      return [
        "6 colours",
        "12 colours",
        "24 colours",
        "36 colours",
        "48 colours",
      ];
    if (/\b(notebook|register|diary|drawing book)\b/.test(product))
      return [
        "40 pages",
        "80 pages",
        "100 pages",
        "200 pages",
        "A4",
        "A5",
        "Small",
        "Large",
      ];
    if (/\b(copy paper|colou?red paper)\b/.test(product))
      return ["A4", "A3", "Legal", "100 sheets", "500 sheets"];
    if (/\b(ruler)\b/.test(product))
      return ["15 cm", "30 cm", "Pack of 6", "Pack of 12"];
    if (/\b(glue)\b/.test(product))
      return ["8 g", "15 g", "20 g", "40 g", "50 mL", "100 mL", "250 mL"];
    if (
      /\b(pen|marker|highlighter|ink refill)\b/.test(product) &&
      !/\bcorrection\b/.test(product)
    )
      return [
        "Blue",
        "Black",
        "Red",
        "Green",
        "Single",
        "Pack of 6",
        "Pack of 12",
        "Box",
      ];
    if (/\bpencil\b/.test(product) && !/\bcase\b/.test(product))
      return [
        "HB",
        "2B",
        "4B",
        "6B",
        "Single",
        "Pack of 6",
        "Pack of 12",
        "Box",
      ];
    return categorySubtypeDefaults(categoryName);
  }
  if (category === "drinks") return [...drinkSizes];
  if (category === "personal") {
    if (/\b(soap|toothpaste)\b/.test(product))
      return ["50 g", "75 g", "100 g", "150 g", "200 g", "Pack of 3"];
    if (productMeasure(categoryName, product) === "liquid")
      return ["50 mL", "100 mL", "200 mL", "400 mL", "500 mL", "1 L"];
  }
  if (category === "chicken") return categorySubtypeDefaults(categoryName);
  if (category === "sweets")
    return ["250 g", "500 g", "1 kg", "2 kg", "Box", "Piece"];
  if (
    category === "cleaning" &&
    productMeasure(categoryName, product) === "weight"
  )
    return [...weightSizes, "Sachet"];
  switch (productMeasure(categoryName, product)) {
    case "weight":
      return [...weightSizes];
    case "liquid":
      return [...liquidSizes];
    case "count":
      if (category === "bakery")
        return /\b(cake|biscuits|rusk)\b/.test(product)
          ? ["Small", "Large", "250 g", "500 g", "1 kg", "Box"]
          : ["Small", "Large", "Piece", "Loaf", "Half dozen", "Dozen"];
      if (category === "household" || category === "cleaning")
        return ["Small", "Medium", "Large", "Single", "Pack of 3", "Pack of 6"];
      return categorySubtypeDefaults(categoryName);
    default:
      return categorySubtypeDefaults(categoryName);
  }
}

// Use this only for loose stock. A 5 L sealed bottle is still one Piece.
export function getProductLooseUnit(
  categoryName: string,
  productName: string,
): string | undefined {
  switch (productMeasure(categoryName, productName)) {
    case "weight":
      return "Kilogram";
    case "liquid":
      return "Litre";
    case "count":
      return "Piece";
    default:
      return undefined;
  }
}
