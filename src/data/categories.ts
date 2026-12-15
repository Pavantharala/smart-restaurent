// ============================================================
// AROMA SWEETS & BAKERY - MENU CATEGORIES & SUBCATEGORIES
// Matches exact sections & groups from Aroma Sweets & Bakery catalog
// ============================================================

import type { MenuCategory, MenuItem } from "../types/Menu";

export interface MenuCategoryInfo {
  id: MenuCategory;
  name: string;
  icon: string;
  description: string;
}

export interface SubCategoryInfo {
  id: string;
  name: string;
}

export const menuCategories: MenuCategoryInfo[] = [
  {
    id: "food",
    name: "Kitchen & Food",
    icon: "🍔",
    description: "Soups, appetizers, momos, burgers, noodles, pizzas, rice bowls, sandwiches, sizzlers & pasta",
  },
  {
    id: "sweets",
    name: "Sweets & Namkeen",
    icon: "🍬",
    description: "Traditional laddus, pedas, burfis, kaju & sugar-free sweets, and savories",
  },
  {
    id: "cakes",
    name: "Cakes",
    icon: "🎂",
    description: "Classic, Chocolate, Aroma Special & Dry Cream cakes (Regular & Eggless)",
  },
  {
    id: "pastries",
    name: "Pastries",
    icon: "🍰",
    description: "Pineapple, Black Forest, Rasmalai, Red Velvet, Lotus & Belgian pastries",
  },
  {
    id: "bakery",
    name: "Bakery & Bread",
    icon: "🥐",
    description: "Fresh puffs, buns, rolls, breads, khari, rusk, cookies & cake bars",
  },
];

export const SUBCATEGORIES_BY_CATEGORY: Record<string, SubCategoryInfo[]> = {
  bakery: [
    { id: "puffs-rolls", name: "Puffs, Buns & Rolls" },
    { id: "breads", name: "Breads & Loaves" },
    { id: "khari-rusk", name: "Khari, Rusk & Bites" },
    { id: "cookies", name: "Cookies & Biscuits" },
    { id: "cake-bars", name: "Cake Bars & Plum Cakes" },
  ],
  pastries: [
    { id: "pastries", name: "Fresh Pastries" },
  ],
  sweets: [
    { id: "traditional-sweets", name: "Traditional Sweets" },
    { id: "kaju-sugar-free", name: "Kaju & Sugar-Free" },
    { id: "namkeen", name: "Namkeen & Khara" },
  ],
  cakes: [
    { id: "classic-cakes", name: "Classic Cakes" },
    { id: "chocolate-cakes", name: "Chocolate Cakes" },
    { id: "special-cakes", name: "Aroma Special Cakes" },
    { id: "dry-cream-cakes", name: "Dry Cream Cakes" },
  ],
  food: [
    { id: "soups", name: "SOUPs" },
    { id: "start-up-appetizers", name: "Start Up Appetizers" },
    { id: "omlet", name: "Omlet" },
    { id: "big-bang-burgers", name: "Big Bang Burgers" },
    { id: "non-veg-burgers", name: "Non Veg Burgers" },
    { id: "noodles", name: "NOODLES" },
    { id: "pizza", name: "Pizza" },
    { id: "rice-bowls", name: "Rice Bowls" },
    { id: "sandwiches", name: "Sandwiches" },
    { id: "sea-food-starters", name: "Sea Food Starters" },
    { id: "sizzlers", name: "Sizzlers" },
    { id: "non-veg-sizzlers", name: "Non Veg Sizzlers" },
    { id: "tempting-pasta", name: "Tempting Pasta" },
  ],
};

const LEGACY_CATEGORY_MAP: Record<string, MenuCategory> = {
  appetizers: "food",
  momos: "food",
  soups: "food",
  omelette: "food",
  omlet: "food",
  burgers: "food",
  pizza: "food",
  sizzlers: "food",
  seafood: "food",
  sandwiches: "food",
  "rice-bowls": "food",
  noodles: "food",
  pasta: "food",
  specials: "food",
  snacks: "food",
};

export function normalizeMenuCategory(category: string): MenuCategory {
  const normalized = category.trim().toLowerCase();
  return LEGACY_CATEGORY_MAP[normalized] ?? (normalized || "food");
}

export function normalizeSubCategorySlug(subCategory?: string): string {
  if (!subCategory) return "";
  return subCategory
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function inferSubCategory(
  item: Pick<MenuItem, "id" | "name" | "category" | "subCategory" | "foodType">,
): string {
  const explicit = normalizeSubCategorySlug(item.subCategory);
  if (explicit) return explicit;

  const cat = normalizeMenuCategory(item.category);
  const name = item.name.toLowerCase();
  const id = (item.id ?? "").toLowerCase();

  if (cat === "pastries") return "pastries";

  if (cat === "sweets") {
    if (
      name.includes("bondhi") ||
      name.includes("rings") ||
      name.includes("khara") ||
      name.includes("namak") ||
      name.includes("dalmut") ||
      name.includes("mixer") ||
      name.includes("masala") ||
      name.includes("makkachura")
    ) {
      return "namkeen";
    }
    if (name.includes("sugar free") || name.includes("kaju")) {
      return "kaju-sugar-free";
    }
    return "traditional-sweets";
  }

  if (cat === "cakes") {
    if (name.includes("dry")) return "dry-cream-cakes";
    if (
      name.includes("choco") ||
      name.includes("forest") ||
      name.includes("kit kat") ||
      name.includes("hazalnut")
    ) {
      return "chocolate-cakes";
    }
    return "classic-cakes";
  }

  if (cat === "bakery") {
    if (name.includes("puff") || name.includes("roll") || name.includes("bun")) {
      return "puffs-rolls";
    }
    if (
      name.includes("bread") ||
      name.includes("sheermall") ||
      name.includes("pavban") ||
      name.includes("dilpasand") ||
      name.includes("dilkush")
    ) {
      return "breads";
    }
    if (
      name.includes("buiscuit") ||
      name.includes("buiscit") ||
      name.includes("cookie") ||
      name.includes("cokies") ||
      name.includes("almond stick")
    ) {
      return "cookies";
    }
    if (name.includes("cake") && !name.includes("lava")) {
      return "cake-bars";
    }
    return "khari-rusk";
  }

  // Kitchen & Food subcategories
  if (name.includes("pizza") || name.includes("extra cheese") || id.includes("pizza")) {
    return "pizza";
  }
  if (name.includes("burger") || name.includes("hot dog")) {
    return item.foodType === "non-veg" ? "non-veg-burgers" : "big-bang-burgers";
  }
  if (name.includes("sizzler")) {
    return item.foodType === "non-veg" ? "non-veg-sizzlers" : "sizzlers";
  }
  if (name.includes("sandwich")) return "sandwiches";
  if (name.includes("fried rice")) return "rice-bowls";
  if (name.includes("noodle")) return "noodles";
  if (name.includes("pasta") || name.includes("mac and cheese")) {
    return "tempting-pasta";
  }
  if (name.includes("soup")) return "soups";
  if (name.includes("omlet") || name.includes("omelette")) return "omlet";
  if (name.includes("fish") || name.includes("prawns")) {
    return "sea-food-starters";
  }
  return "start-up-appetizers";
}

export function formatCategoryName(
  category: string,
  customCategories: MenuCategoryInfo[] = [],
): string {
  const normalized = normalizeMenuCategory(category);
  const match =
    menuCategories.find((entry) => entry.id === normalized) ??
    customCategories.find((entry) => entry.id === normalized);

  if (match) {
    return match.name;
  }

  return normalized
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatSubCategoryName(subCategory: string): string {
  const slug = normalizeSubCategorySlug(subCategory);
  if (!slug) return "";

  for (const list of Object.values(SUBCATEGORIES_BY_CATEGORY)) {
    const match = list.find((entry) => entry.id === slug);
    if (match) return match.name;
  }

  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function getAllMenuCategories(
  customCategories: MenuCategoryInfo[] = [],
  menuItems: Pick<MenuItem, "category">[] = [],
): MenuCategoryInfo[] {
  const map = new Map<string, MenuCategoryInfo>();

  for (const cat of menuCategories) {
    map.set(cat.id, cat);
  }

  for (const cat of customCategories) {
    const id = cat.id.trim().toLowerCase();
    if (!id || id in LEGACY_CATEGORY_MAP) continue;
    map.set(id, { ...cat, id });
  }

  for (const item of menuItems) {
    const id = normalizeMenuCategory(item.category ?? "food");
    if (!id || map.has(id)) continue;
    map.set(id, {
      id,
      name: formatCategoryName(id, customCategories),
      icon: "🍽️",
      description: "",
    });
  }

  return Array.from(map.values());
}

export function getSubCategoriesForCategory(
  category: MenuCategory,
  items: Pick<MenuItem, "id" | "name" | "category" | "subCategory" | "foodType">[] = [],
  includeAllPresets = false,
): SubCategoryInfo[] {
  const normalizedCat = normalizeMenuCategory(category);
  const presets = SUBCATEGORIES_BY_CATEGORY[normalizedCat] ?? [];
  const presentIds = new Set(
    items
      .filter((item) => normalizeMenuCategory(item.category) === normalizedCat)
      .map((item) => inferSubCategory(item)),
  );

  const map = new Map<string, SubCategoryInfo>();

  for (const preset of presets) {
    if (includeAllPresets || presentIds.has(preset.id)) {
      map.set(preset.id, preset);
    }
  }

  for (const subId of presentIds) {
    if (subId && !map.has(subId)) {
      map.set(subId, {
        id: subId,
        name: formatSubCategoryName(subId),
      });
    }
  }

  return Array.from(map.values());
}

export const CUSTOM_CATEGORY_OPTION = "__custom__";

export function normalizeCategorySlug(rawName: string): string {
  return rawName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function buildCustomCategoryInfo(
  rawName: string,
  icon = "📦",
): MenuCategoryInfo | null {
  const trimmed = rawName.trim();
  const id = normalizeCategorySlug(trimmed);
  if (!id) return null;
  return {
    id,
    name: trimmed,
    icon,
    description: `Custom category for ${trimmed}`,
  };
}

export function supportsFoodTypeCategory(category: MenuCategory): boolean {
  const normalized = normalizeMenuCategory(category);
  return normalized === "food" || normalized === "bakery";
}
