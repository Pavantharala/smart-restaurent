import type { MenuCategory } from "../types/Menu";

const STALE_PLACEHOLDER_IMAGES = new Set([
  "/images/food/chicken-burger.jpg",
  "/images/snacks/fries.jpg",
  "/images/drinks/coke.jpg",
  "/images/drinks/milkshake.jpg",
  "/images/desserts/ice-cream.jpg",
]);

const LEGACY_DEDICATED_ITEM_IDS = new Set([
  "drink-coke-001",
  "drink-milkshake-001",
  "dessert-icecream-001",
  "food-fries-001",
  "food-burger-001",
]);

function hasDedicatedItemImage(id?: string): boolean {
  if (!id) return false;
  const trimmed = id.trim();
  return trimmed.startsWith("aroma-") || LEGACY_DEDICATED_ITEM_IDS.has(trimmed);
}

function isStaleOrSharedCategoryImage(path: string): boolean {
  if (!path) return true;
  if (STALE_PLACEHOLDER_IMAGES.has(path)) return true;
  if (!path.startsWith("/images/menu/")) return false;
  return !path.startsWith("/images/menu/items/");
}

/**
 * Resolves a device-universal unique real food photograph (.jpg or custom upload)
 * for each menu item, upgrading legacy, SVG, or shared fallback paths automatically.
 */
export function resolveMenuItemImage(item: {
  id?: string;
  name?: string;
  category?: MenuCategory;
  foodType?: string;
  image?: string;
}): string {
  const existing = item.image?.trim() ?? "";
  if (existing && !isStaleOrSharedCategoryImage(existing)) {
    return existing;
  }

  if (item.id && hasDedicatedItemImage(item.id)) {
    return `/images/menu/items/${item.id.trim()}.jpg`;
  }

  return getFallbackMenuImage(item.name ?? "", item.category ?? "food");
}

/**
 * Chooses a local photorealistic food JPG matched by item name and category
 * for newly created custom items without an uploaded photo.
 */
export function getFallbackMenuImage(
  rawName: string,
  rawCategory: string,
): string {
  const name = rawName.toLowerCase();
  const category = rawCategory.toLowerCase();

  if (
    category === "drinks" ||
    name.includes("shake") ||
    name.includes("coffee") ||
    name.includes("coke")
  ) {
    if (
      name.includes("coke") ||
      name.includes("cola") ||
      name.includes("soda") ||
      name.includes("sprite") ||
      name.includes("pepsi")
    ) {
      return "/images/menu/cold-drink.jpg";
    }
    if (
      name.includes("choco") ||
      name.includes("brownie") ||
      name.includes("oreo") ||
      name.includes("kit kat") ||
      name.includes("nutella") ||
      name.includes("ferro") ||
      name.includes("ferrero") ||
      name.includes("coffee") ||
      name.includes("caramel")
    ) {
      return "/images/menu/chocolate-shake.jpg";
    }
    return "/images/menu/fruit-shake.jpg";
  }

  if (
    category === "desserts" ||
    name.includes("ice cream") ||
    name.includes("brownie") ||
    name.includes("lava")
  ) {
    if (name.includes("lava") || name.includes("brownie")) {
      return "/images/menu/dessert-brownie.jpg";
    }
    return "/images/menu/dessert-icecream.jpg";
  }

  if (name.includes("fries") || name.includes("french")) {
    return "/images/menu/fries.jpg";
  }
  if (name.includes("garlic bread")) {
    return "/images/menu/garlic-bread.jpg";
  }
  if (name.includes("momo")) {
    return "/images/menu/momos.jpg";
  }
  if (name.includes("soup")) {
    return "/images/menu/soup.jpg";
  }
  if (name.includes("omlet") || name.includes("omelette")) {
    return "/images/menu/omelette.jpg";
  }
  if (
    name.includes("burger") ||
    name.includes("barger") ||
    name.includes("bruger")
  ) {
    return "/images/menu/burger.jpg";
  }
  if (name.includes("pizza") || name.includes("pizze")) {
    return "/images/menu/pizza.jpg";
  }
  if (name.includes("sizzler")) {
    return "/images/menu/sizzler.jpg";
  }
  if (name.includes("fish") || name.includes("prawns")) {
    return "/images/menu/seafood.jpg";
  }
  if (name.includes("sandwich")) {
    return "/images/menu/sandwich.jpg";
  }
  if (name.includes("fried rice") || name.includes("biryani")) {
    return "/images/menu/rice-bowl.jpg";
  }
  if (name.includes("noodle") || name.includes("maggie")) {
    return "/images/menu/noodles.jpg";
  }
  if (name.includes("pasta") || name.includes("mac and cheese")) {
    return "/images/menu/pasta.jpg";
  }
  if (
    name.includes("chicken") ||
    name.includes("wings") ||
    name.includes("lollipop") ||
    name.includes("cajun")
  ) {
    return "/images/menu/chicken-starter.jpg";
  }
  if (category === "snacks") {
    return "/images/menu/veg-starter.jpg";
  }

  return "/images/menu/rice-bowl.jpg";
}
