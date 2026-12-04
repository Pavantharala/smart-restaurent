// ============================================================
// AROMA BAKERY - MENU CATEGORIES & SUBCATEGORIES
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
    name: "Food",
    icon: "🍔",
    description: "Burgers, pizzas, sizzlers, rice bowls, noodles, pasta & meals",
  },
  {
    id: "drinks",
    name: "Drinks",
    icon: "🥤",
    description: "Milk shakes, thick shakes, cold coffee & soft drinks",
  },
  {
    id: "desserts",
    name: "Desserts",
    icon: "🍨",
    description: "Lava cake, brownies & ice creams",
  },
  {
    id: "snacks",
    name: "Snacks",
    icon: "🍟",
    description: "Start up appetizers, momos, fries & bites",
  },
];

export const SUBCATEGORIES_BY_CATEGORY: Record<string, SubCategoryInfo[]> = {
  food: [
    { id: "pizza", name: "Pizza" },
    { id: "burgers", name: "Burgers" },
    { id: "sizzlers", name: "Sizzlers" },
    { id: "sandwiches", name: "Sandwiches" },
    { id: "rice-bowls", name: "Rice Bowls" },
    { id: "noodles", name: "Noodles" },
    { id: "pasta", name: "Pasta" },
    { id: "soups", name: "Soups" },
    { id: "omelette", name: "Omlet" },
    { id: "seafood", name: "Sea Food" },
    { id: "mains", name: "Biryanis & Mains" },
  ],
  snacks: [
    { id: "veg-appetizers", name: "Veg Appetizers" },
    { id: "chicken-appetizers", name: "Chicken Appetizers" },
    { id: "fries", name: "French Fries" },
    { id: "momos", name: "Momo's" },
  ],
  drinks: [
    { id: "milkshakes", name: "Milk & Thick Shakes" },
    { id: "cold-drinks", name: "Cold Drinks & Coffee" },
  ],
  desserts: [
    { id: "brownies-lava", name: "Brownies & Lava" },
    { id: "ice-creams", name: "Ice Creams" },
  ],
};

const LEGACY_CATEGORY_MAP: Record<string, MenuCategory> = {
  appetizers: "snacks",
  momos: "snacks",
  soups: "food",
  omelette: "food",
  burgers: "food",
  pizza: "food",
  sizzlers: "food",
  seafood: "food",
  sandwiches: "food",
  "rice-bowls": "food",
  noodles: "food",
  pasta: "food",
  specials: "food",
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

  if (cat === "drinks") {
    if (
      name.includes("coke") ||
      name.includes("cola") ||
      name.includes("soda") ||
      name.includes("sprite") ||
      name.includes("pepsi") ||
      name.includes("cold coffee")
    ) {
      return "cold-drinks";
    }
    return "milkshakes";
  }

  if (cat === "desserts") {
    if (name.includes("brownie") || name.includes("lava")) {
      return "brownies-lava";
    }
    return "ice-creams";
  }

  if (cat === "snacks") {
    if (name.includes("momo") || id.includes("momo")) return "momos";
    if (name.includes("fries") || name.includes("french") || id.includes("fries")) {
      return "fries";
    }
    if (
      item.foodType === "non-veg" ||
      name.includes("chicken") ||
      name.includes("wings") ||
      name.includes("lollipop") ||
      name.includes("cajun")
    ) {
      return "chicken-appetizers";
    }
    return "veg-appetizers";
  }

  // Food subcategories
  if (name.includes("pizza") || name.includes("pizze")) return "pizza";
  if (
    name.includes("burger") ||
    name.includes("barger") ||
    name.includes("bruger")
  ) {
    return "burgers";
  }
  if (name.includes("sizzler")) return "sizzlers";
  if (name.includes("sandwich")) return "sandwiches";
  if (name.includes("fried rice")) return "rice-bowls";
  if (name.includes("noodle") || name.includes("maggie")) return "noodles";
  if (name.includes("pasta") || name.includes("mac and cheese")) return "pasta";
  if (name.includes("soup")) return "soups";
  if (name.includes("omlet") || name.includes("omelette")) return "omelette";
  if (name.includes("fish") || name.includes("prawns")) return "seafood";
  return "mains";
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

export function supportsFoodTypeCategory(category: MenuCategory): boolean {
  const normalized = normalizeMenuCategory(category);
  return normalized !== "drinks" && normalized !== "desserts";
}
