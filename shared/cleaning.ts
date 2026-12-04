type CleaningProfile = {
  products: string[];
  pattern: RegExp;
  measure: "weight" | "liquid" | "count";
  types: string[];
  sizes: string[];
};
const bottles = ["250 mL", "500 mL", "750 mL", "1 L", "2 L", "3 L", "5 L"];
const powders = [
  "50 g",
  "100 g",
  "250 g",
  "500 g",
  "1 kg",
  "2 kg",
  "3 kg",
  "5 kg",
  "10 kg",
  "Sachet",
];
const packs = ["Single", "Pack of 2", "Pack of 3", "Pack of 6"];
// Order specific forms before general cleaners so tools, bars and tablets are
// counted rather than mistaken for a liquid or loose detergent.
const profiles: CleaningProfile[] = [
  {
    products: ["Washing powder"],
    pattern: /\b(washing powder|laundry powder|detergent powder|surf)\b/,
    measure: "weight",
    types: ["Hand wash", "Top load", "Front load"],
    sizes: powders,
  },
  {
    products: ["Laundry liquid"],
    pattern: /\b(laundry liquid|liquid detergent|washing liquid)\b/,
    measure: "liquid",
    types: ["Hand wash", "Top load", "Front load"],
    sizes: bottles,
  },
  {
    products: ["Laundry soap"],
    pattern: /\b(laundry soap|washing soap|detergent bar)\b/,
    measure: "count",
    types: ["Regular", "Stain removal"],
    sizes: ["100 g", "150 g", "200 g", "250 g", "Pack of 3"],
  },
  {
    products: ["Laundry pods"],
    pattern: /\b(laundry|detergent|washing) (pods?|capsules?)\b/,
    measure: "count",
    types: ["Regular", "Colour care", "Sensitive"],
    sizes: ["10 pods", "20 pods", "30 pods", "60 pods"],
  },
  {
    products: ["Fabric softener", "Fabric conditioner"],
    pattern: /\bfabric (softener|conditioner)\b/,
    measure: "liquid",
    types: ["Floral", "Fresh", "Unscented"],
    sizes: bottles,
  },
  {
    products: ["Stain remover powder", "Laundry whitener"],
    pattern: /\b(stain remover powder|laundry whitener)\b/,
    measure: "weight",
    types: ["Whites", "Colour care"],
    sizes: powders,
  },
  {
    products: ["Stain remover spray"],
    pattern: /\bstain remover\b/,
    measure: "liquid",
    types: ["Spray", "Refill"],
    sizes: bottles,
  },
  {
    products: ["Dishwashing bar"],
    pattern: /\b(dishwashing|dishwash|dish) (bar|soap)\b/,
    measure: "count",
    types: ["Original", "Lemon"],
    sizes: ["75 g", "150 g", "250 g", "Pack of 3"],
  },
  {
    products: ["Dishwashing paste"],
    pattern: /\b(dishwashing|dishwash|dish) paste\b/,
    measure: "weight",
    types: ["Original", "Lemon"],
    sizes: ["100 g", "250 g", "500 g", "1 kg"],
  },
  {
    products: ["Dishwasher tablets"],
    pattern: /\bdishwasher (tablets?|pods?)\b/,
    measure: "count",
    types: ["Classic", "All in one"],
    sizes: ["12 tablets", "24 tablets", "48 tablets", "72 tablets"],
  },
  {
    products: ["Dishwasher salt"],
    pattern: /\bdishwasher salt\b/,
    measure: "weight",
    types: ["Regular", "Fine", "Coarse"],
    sizes: ["1 kg", "2 kg", "5 kg"],
  },
  {
    products: ["Dishwasher rinse aid"],
    pattern: /\b(dishwasher rinse aid|rinse aid)\b/,
    measure: "liquid",
    types: ["Regular", "Concentrated"],
    sizes: ["250 mL", "500 mL", "1 L"],
  },
  {
    products: ["Dishwashing liquid"],
    pattern: /\b(dishwashing|dishwash|dish) (liquid|gel)\b/,
    measure: "liquid",
    types: ["Original", "Lemon", "Antibacterial"],
    sizes: bottles,
  },
  {
    products: ["Toilet blocks"],
    pattern: /\btoilet (blocks?|tablets?)\b/,
    measure: "count",
    types: ["Rim block", "Cistern block"],
    sizes: ["Single", "Pack of 2", "Pack of 4"],
  },
  {
    products: ["Toilet cleaner"],
    pattern: /\btoilet (cleaner|gel)\b/,
    measure: "liquid",
    types: ["Regular", "Thick gel", "Limescale remover"],
    sizes: bottles,
  },
  {
    products: ["Bathroom cleaner", "Tile cleaner", "Limescale remover"],
    pattern: /\b(bathroom cleaner|tile cleaner|limescale remover)\b/,
    measure: "liquid",
    types: ["Regular", "Spray", "Refill"],
    sizes: bottles,
  },
  {
    products: ["Drain cleaner powder"],
    pattern: /\bdrain (cleaner|unblocker) (powder|granules)\b/,
    measure: "weight",
    types: ["Powder", "Granules"],
    sizes: ["100 g", "250 g", "500 g", "1 kg"],
  },
  {
    products: ["Drain cleaner liquid"],
    pattern: /\bdrain (cleaner|unblocker)\b/,
    measure: "liquid",
    types: ["Liquid", "Gel"],
    sizes: bottles,
  },
  {
    products: ["Floor cleaner", "Phenyl"],
    pattern: /\b(floor cleaner|phenyl)\b/,
    measure: "liquid",
    types: ["Original", "Lemon", "Pine", "Lavender", "Rose"],
    sizes: bottles,
  },
  {
    products: ["Disinfectant liquid", "Surface sanitiser"],
    pattern: /\b(disinfectant liquid|surface saniti[sz]er)\b/,
    measure: "liquid",
    types: ["Original", "Pine", "Lemon", "Unscented"],
    sizes: bottles,
  },
  {
    products: ["Bleach"],
    pattern: /\bbleach\b/,
    measure: "liquid",
    types: ["Regular", "Thick"],
    sizes: bottles,
  },
  {
    products: [
      "Glass cleaner",
      "Multi-purpose cleaner",
      "Kitchen cleaner",
      "Degreaser",
      "Oven cleaner",
      "Carpet shampoo",
      "Furniture polish",
    ],
    pattern:
      /\b(glass cleaner|multi[ -]purpose cleaner|kitchen cleaner|degreaser|oven cleaner|carpet shampoo|furniture polish)\b/,
    measure: "liquid",
    types: ["Spray", "Refill", "Regular"],
    sizes: bottles,
  },
  {
    products: ["Scouring powder"],
    pattern: /\b(scouring|cleaning) powder\b/,
    measure: "weight",
    types: ["Original", "Lemon"],
    sizes: ["250 g", "500 g", "1 kg"],
  },
  {
    products: ["Air freshener gel"],
    pattern: /\bair freshener gel\b/,
    measure: "count",
    types: ["Lavender", "Rose", "Jasmine", "Fresh linen"],
    sizes: ["50 g", "100 g", "200 g"],
  },
  {
    products: ["Air freshener spray"],
    pattern: /\bair freshener\b/,
    measure: "liquid",
    types: ["Lavender", "Rose", "Jasmine", "Fresh linen"],
    sizes: ["150 mL", "250 mL", "300 mL", "500 mL"],
  },
  {
    products: ["Disinfectant wipes"],
    pattern: /\b(disinfectant|cleaning|surface) wipes?\b/,
    measure: "count",
    types: ["Surface", "Kitchen", "Bathroom"],
    sizes: ["10 wipes", "40 wipes", "80 wipes", "100 wipes"],
  },
  {
    products: ["Paper towels", "Kitchen roll"],
    pattern: /\b(paper towels?|kitchen rolls?)\b/,
    measure: "count",
    types: ["1 ply", "2 ply", "3 ply"],
    sizes: ["1 roll", "2 rolls", "4 rolls", "6 rolls"],
  },
  {
    products: ["Garbage bags"],
    pattern: /\b(garbage|rubbish|trash|bin) (bags?|liners?)\b/,
    measure: "count",
    types: ["Kitchen", "Bathroom", "Heavy duty"],
    sizes: [
      "Small",
      "Medium",
      "Large",
      "Extra large",
      "10 bags",
      "30 bags",
      "50 bags",
    ],
  },
  {
    products: ["Cleaning gloves"],
    pattern: /\b(cleaning|rubber|latex|nitrile) gloves?\b/,
    measure: "count",
    types: ["Rubber", "Latex", "Nitrile"],
    sizes: ["Small pair", "Medium pair", "Large pair", "Extra large pair"],
  },
  {
    products: ["Bucket"],
    pattern: /\bbuckets?\b/,
    measure: "count",
    types: ["Plastic", "With lid", "Mop bucket"],
    sizes: ["5 L capacity", "10 L capacity", "15 L capacity", "20 L capacity"],
  },
  {
    products: ["Mop", "Mop refill"],
    pattern: /\bmops?\b/,
    measure: "count",
    types: ["Cotton", "Microfibre", "Sponge", "Spin"],
    sizes: ["Single", "Replacement head", "Small", "Large"],
  },
  {
    products: ["Broom"],
    pattern: /\bbrooms?\b/,
    measure: "count",
    types: ["Grass", "Soft bristle", "Hard bristle"],
    sizes: ["Single", "Small", "Medium", "Large"],
  },
  {
    products: ["Toilet brush"],
    pattern: /\btoilet brush\b/,
    measure: "count",
    types: ["With holder", "Without holder", "Silicone"],
    sizes: ["Single", "Small", "Large"],
  },
  {
    products: ["Scrubbing brush", "Dish brush", "Bottle brush"],
    pattern: /\b(scrubbing|dish|bottle|floor) brush\b/,
    measure: "count",
    types: ["Soft bristle", "Hard bristle", "Long handle"],
    sizes: ["Single", "Small", "Medium", "Large"],
  },
  {
    products: ["Dustpan"],
    pattern: /\bdustpans?\b/,
    measure: "count",
    types: ["With brush", "Long handle", "Regular"],
    sizes: ["Single", "Small", "Large"],
  },
  {
    products: ["Squeegee"],
    pattern: /\bsqueegees?\b/,
    measure: "count",
    types: ["Window", "Floor"],
    sizes: ["Single", "Small", "Medium", "Large"],
  },
  {
    products: ["Cleaning cloth", "Duster"],
    pattern: /\b(cleaning cloth|microfibre cloth|microfiber cloth|dusters?)\b/,
    measure: "count",
    types: ["Microfibre", "Cotton", "Lint free"],
    sizes: packs,
  },
  {
    products: ["Cleaning sponge"],
    pattern: /\b(cleaning|dishwashing|scrub) sponges?\b/,
    measure: "count",
    types: ["Soft", "Heavy duty", "Non scratch"],
    sizes: packs,
  },
  {
    products: ["Scourer"],
    pattern: /\b(scourers?|steel wool)\b/,
    measure: "count",
    types: ["Stainless steel", "Nylon", "Copper"],
    sizes: packs,
  },
];

export function isCleaningCategory(category: string): boolean {
  return /cleaning/i.test(category);
}
export function getCleaningProfile(
  category: string,
  product: string,
): CleaningProfile | undefined {
  if (!isCleaningCategory(category)) return undefined;
  const name = product.trim().toLowerCase();
  return profiles.find((profile) => profile.pattern.test(name));
}
export function getCleaningProductSuggestions(): string[] {
  const common = [
    "Washing powder",
    "Laundry liquid",
    "Dishwashing liquid",
    "Floor cleaner",
    "Bleach",
    "Cleaning sponge",
  ];
  return [
    ...common,
    ...profiles
      .flatMap((profile) => profile.products)
      .filter((product) => !common.includes(product)),
  ];
}
export function getCleaningTypeSuggestions(
  category: string,
  product: string,
): string[] {
  return [...(getCleaningProfile(category, product)?.types || [])];
}
export function cleaningVariantSelection(variant: string, types: string[]) {
  const type = types.find(
    (type) => variant === type || variant.startsWith(`${type} · `),
  );
  return {
    type: type || "",
    size: type ? variant.slice(type.length).replace(/^ · /, "") : variant,
  };
}
export function cleaningVariant(type: string, size: string): string {
  return [type.trim(), size.trim()].filter(Boolean).join(" · ");
}
