// Starting suggestions only. Names, sizes and selling units remain editable.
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
  switch (categoryProfile(categoryName)) {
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
      return [
        "Washing powder",
        "Laundry liquid",
        "Dishwashing liquid",
        "Floor cleaner",
        "Bleach",
        "Cleaning sponge",
      ];
    // Some stores group pantry staples under Household Items.
    case "household":
      return [
        "Sugar",
        "Rice",
        "Ghee",
        "Cooking oil",
        "Wheat flour",
        "Tissue",
        "Broom",
        "Aluminium foil",
      ];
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
  switch (categoryProfile(name)) {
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
  if (
    /\b(rice|sugar|flour|atta|ghee|pulses|daal|dal|lentils|salt|spices|cheeni|chawal)\b/.test(
      product,
    )
  )
    return "weight";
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
    /\b(yogurt|yoghurt|butter|cheese|cream)\b/.test(product)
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
  if (category === "drinks") return [...drinkSizes];
  if (category === "personal") {
    if (/\b(soap|toothpaste)\b/.test(product))
      return ["50 g", "75 g", "100 g", "150 g", "200 g", "Pack of 3"];
    if (productMeasure(categoryName, product) === "liquid")
      return ["50 mL", "100 mL", "200 mL", "400 mL", "500 mL", "1 L"];
  }
  if (category === "chicken") return categorySubtypeDefaults(categoryName);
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
