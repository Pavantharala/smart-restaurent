// ============================================================
// AROMA SWEETS & BAKERY - COMPLETE CATALOG DATA
// Categories: bakery, pastries, sweets, cakes, food
// Matches exact Aroma Sweets & Bakery menu & kitchen rate sheets
// ============================================================

import type {
  FoodType,
  MenuCategory,
  MenuCustomizationGroup,
  MenuItem,
} from "../types/Menu";
import { inferSubCategory } from "./categories";
import { resolveMenuItemImage } from "../utils/menuImages";

function buildItem(
  id: string,
  name: string,
  category: MenuCategory,
  price: number,
  options: {
    subCategory?: string;
    foodType?: FoodType;
    shortCode?: string;
    description?: string;
    preparationTime?: number;
    tags?: string[];
    customizationGroups?: MenuCustomizationGroup[];
    isTodaysSpecial?: boolean;
  } = {},
): MenuItem {
  const subCategory = inferSubCategory({
    id,
    name,
    category,
    subCategory: options.subCategory,
    foodType: options.foodType,
  });

  return {
    id,
    name,
    category,
    ...(subCategory ? { subCategory } : {}),
    ...(options.foodType ? { foodType: options.foodType } : {}),
    ...(options.shortCode ? { shortCode: options.shortCode } : {}),
    description:
      options.description ?? `Freshly prepared ${name} at Aroma Sweets & Bakery.`,
    details:
      options.description ??
      `Prepared fresh at Aroma Sweets & Bakery.`,
    price,
    image: resolveMenuItemImage({
      id,
      name,
      category,
      foodType: options.foodType,
    }),
    isAvailable: true,
    ...(options.isTodaysSpecial ? { isTodaysSpecial: true } : {}),
    preparationTime: options.preparationTime ?? 10,
    tags: [
      category,
      ...(subCategory ? [subCategory] : []),
      ...(options.shortCode ? [options.shortCode.toLowerCase()] : []),
      ...(options.tags ?? []),
      name.toLowerCase(),
    ],
    ...(options.customizationGroups
      ? { customizationGroups: options.customizationGroups }
      : {}),
  };
}

function singleChoiceGroup(
  idPrefix: string,
  groupName: string,
  choices: { label: string; addPrice: number }[],
): MenuCustomizationGroup {
  return {
    id: `${idPrefix}-variant`,
    name: groupName,
    selectionType: "single",
    required: true,
    minSelections: 1,
    maxSelections: 1,
    options: choices.map((choice, idx) => ({
      id: `${idPrefix}-opt-${idx}`,
      name: choice.label,
      price: choice.addPrice,
      isAvailable: true,
    })),
  };
}

function cakeItem(
  id: string,
  name: string,
  subCategory: string,
  variants: {
    regHalf?: number;
    regFull?: number;
    egglessHalf?: number;
    egglessFull?: number;
  },
  isTodaysSpecial = false,
): MenuItem {
  const choices: { label: string; price: number }[] = [];
  if (variants.regHalf !== undefined) {
    choices.push({ label: "1/2 Kg · Regular", price: variants.regHalf });
  }
  if (variants.regFull !== undefined) {
    choices.push({ label: "1 Kg · Regular", price: variants.regFull });
  }
  if (variants.egglessHalf !== undefined) {
    choices.push({ label: "1/2 Kg · Eggless", price: variants.egglessHalf });
  }
  if (variants.egglessFull !== undefined) {
    choices.push({ label: "1 Kg · Eggless", price: variants.egglessFull });
  }

  const basePrice = Math.min(...choices.map((c) => c.price));
  return buildItem(id, name, "cakes", basePrice, {
    subCategory,
    isTodaysSpecial,
    preparationTime: 10,
    description: `${name} crafted fresh. Customised cakes additional charges ₹150 per Kg.`,
    customizationGroups: [
      singleChoiceGroup(
        id,
        "Weight & Type",
        choices.map((c) => ({
          label: c.label,
          addPrice: Math.max(0, c.price - basePrice),
        })),
      ),
    ],
  });
}

function pizzaItem(
  id: string,
  name: string,
  foodType: FoodType,
  regularPrice: number,
  jumboPrice: number,
  options: {
    shortCode?: string;
    extraCheeseRegular?: number;
    extraCheeseJumbo?: number;
    isTodaysSpecial?: boolean;
  } = {},
): MenuItem {
  const extraReg = options.extraCheeseRegular ?? 40;
  const extraJumbo = options.extraCheeseJumbo ?? 60;
  return buildItem(id, name, "food", regularPrice, {
    subCategory: "pizza",
    foodType,
    shortCode: options.shortCode,
    isTodaysSpecial: options.isTodaysSpecial,
    preparationTime: 15,
    description: `Hand-tossed ${name} baked with melted mozzarella cheese.`,
    customizationGroups: [
      singleChoiceGroup(id, "Size", [
        { label: "Regular", addPrice: 0 },
        { label: "Jumbo", addPrice: Math.max(0, jumboPrice - regularPrice) },
      ]),
      {
        id: `${id}-addon`,
        name: "Add-ons",
        selectionType: "multiple",
        required: false,
        minSelections: 0,
        maxSelections: 2,
        options: [
          {
            id: `${id}-cheese-reg`,
            name: "Extra Cheese (Regular)",
            price: extraReg,
            isAvailable: true,
          },
          {
            id: `${id}-cheese-jumbo`,
            name: "Extra Cheese (Jumbo)",
            price: extraJumbo,
            isAvailable: true,
          },
        ],
      },
    ],
  });
}

export const initialMenu: MenuItem[] = [
  // ==========================================================
  // 1. BAKERY & BREADS
  // ==========================================================
  // Puffs, Buns & Rolls
  buildItem("aroma-bakery-muska-bun", "Muska Bun", "bakery", 50, { subCategory: "puffs-rolls", foodType: "veg", preparationTime: 5 }),
  buildItem("aroma-bakery-veg-puff", "Veg Puff", "bakery", 25, { subCategory: "puffs-rolls", foodType: "veg", preparationTime: 5 }),
  buildItem("aroma-bakery-egg-puff", "Egg Puff", "bakery", 25, { subCategory: "puffs-rolls", foodType: "non-veg", preparationTime: 5 }),
  buildItem("aroma-bakery-panner-puff", "Panner Puff", "bakery", 30, { subCategory: "puffs-rolls", foodType: "veg", preparationTime: 5, tags: ["paneer puff"] }),
  buildItem("aroma-bakery-chicken-puff", "Chicken Puff", "bakery", 30, { subCategory: "puffs-rolls", foodType: "non-veg", preparationTime: 5 }),
  buildItem("aroma-bakery-veg-roll", "Veg Roll", "bakery", 35, { subCategory: "puffs-rolls", foodType: "veg", preparationTime: 5 }),
  buildItem("aroma-bakery-panner-roll", "Panner Roll", "bakery", 35, { subCategory: "puffs-rolls", foodType: "veg", preparationTime: 5, tags: ["paneer roll"] }),
  buildItem("aroma-bakery-chicken-roll", "Chicken Roll", "bakery", 40, { subCategory: "puffs-rolls", foodType: "non-veg", preparationTime: 5 }),

  // Breads & Loaves
  buildItem("aroma-bakery-milk-bread", "Milk Bread", "bakery", 50, { subCategory: "breads", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-fruit-bread", "Fruit Bread", "bakery", 60, { subCategory: "breads", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-brown-bread", "Brown Bread", "bakery", 60, { subCategory: "breads", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-sheermall", "Sheermall", "bakery", 25, { subCategory: "breads", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-pavban", "Pavban", "bakery", 40, { subCategory: "breads", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-dilpasand", "Dilpasand", "bakery", 25, { subCategory: "breads", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-dilkush", "Dilkush", "bakery", 25, { subCategory: "breads", foodType: "veg", preparationTime: 3 }),

  // Khari, Rusk & Bakery Bites
  buildItem("aroma-bakery-khari", "Khari", "bakery", 60, { subCategory: "khari-rusk", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-thai-khari", "Thai Khari", "bakery", 60, { subCategory: "khari-rusk", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-tost-rusk", "Tost (Rusk)", "bakery", 50, { subCategory: "khari-rusk", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-butter-khari", "Butter Khari", "bakery", 100, { subCategory: "khari-rusk", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-baby-tost", "Baby Tost", "bakery", 100, { subCategory: "khari-rusk", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-chaco-lava", "Chaco Lava", "bakery", 60, { subCategory: "khari-rusk", foodType: "veg", preparationTime: 6, isTodaysSpecial: true }),
  buildItem("aroma-bakery-honey-finger", "Honey Finger", "bakery", 25, { subCategory: "khari-rusk", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-brownie", "Brownie", "bakery", 60, { subCategory: "khari-rusk", foodType: "veg", preparationTime: 5 }),
  buildItem("aroma-bakery-douhnut", "Douhnut", "bakery", 60, { subCategory: "khari-rusk", foodType: "veg", preparationTime: 5, tags: ["doughnut"] }),
  buildItem("aroma-bakery-4pc-muffin", "4PC Muffin", "bakery", 100, { subCategory: "khari-rusk", foodType: "veg", preparationTime: 4 }),
  buildItem("aroma-bakery-6pc-muffin", "6PC Muffin", "bakery", 150, { subCategory: "khari-rusk", foodType: "veg", preparationTime: 4 }),

  // Cookies & Biscuits
  buildItem("aroma-bakery-osmaniya-buiscuit", "Osmaniya Buiscuit", "bakery", 80, { subCategory: "cookies", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-chand-buiscuit", "Chand Buiscuit", "bakery", 100, { subCategory: "cookies", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-fruit-buiscit", "Fruit Buiscit", "bakery", 100, { subCategory: "cookies", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-choco-butter-cookies", "Choco Butter Cookies", "bakery", 120, { subCategory: "cookies", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-peanut-cookies", "Peanut Cookies", "bakery", 120, { subCategory: "cookies", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-cobra-cookies", "Cobra Cookies", "bakery", 120, { subCategory: "cookies", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-honey-oats-cokies", "Honey Oats Cokies", "bakery", 120, { subCategory: "cookies", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-dry-fruit-buiscuit", "Dry Fruit Buiscuit", "bakery", 150, { subCategory: "cookies", foodType: "veg", preparationTime: 3 }),
  buildItem("aroma-bakery-almond-stick", "Almond Stick", "bakery", 150, { subCategory: "cookies", foodType: "veg", preparationTime: 3 }),

  // Cake Bars & Plum Cakes
  buildItem("aroma-bakery-plum-cake-6pc", "Plum Cake 6 PC", "bakery", 100, { subCategory: "cake-bars", foodType: "veg", preparationTime: 4 }),
  buildItem("aroma-bakery-honey-cake-bar", "Honey Cake Bar", "bakery", 100, { subCategory: "cake-bars", foodType: "veg", preparationTime: 4 }),
  buildItem("aroma-bakery-butter-sponze-cake", "Butter Sponze Cake", "bakery", 100, { subCategory: "cake-bars", foodType: "veg", preparationTime: 4 }),
  buildItem("aroma-bakery-straberry-cake-bar", "Straberry Cake Bar", "bakery", 100, { subCategory: "cake-bars", foodType: "veg", preparationTime: 4 }),
  buildItem("aroma-bakery-mava-cake-bar", "Mava Cake Bar", "bakery", 100, { subCategory: "cake-bars", foodType: "veg", preparationTime: 4 }),
  buildItem("aroma-bakery-banana-cake-bar", "Banana Cake Bar", "bakery", 100, { subCategory: "cake-bars", foodType: "veg", preparationTime: 4 }),
  buildItem("aroma-bakery-carrat-cake", "Carrat Cake", "bakery", 100, { subCategory: "cake-bars", foodType: "veg", preparationTime: 4 }),
  buildItem("aroma-bakery-spl-plum-cake-chocolate", "Spl Plum Cake Chocolate", "bakery", 150, { subCategory: "cake-bars", foodType: "veg", preparationTime: 4 }),
  buildItem("aroma-bakery-spl-plum-cake", "Spl Plum Cake", "bakery", 150, { subCategory: "cake-bars", foodType: "veg", preparationTime: 4 }),

  // ==========================================================
  // 2. PASTRIES
  // ==========================================================
  buildItem("aroma-pastry-pinapple", "Pinapple Pestry", "pastries", 50, { subCategory: "pastries", preparationTime: 4 }),
  buildItem("aroma-pastry-butterscotch", "Butterscotch Pestry", "pastries", 60, { subCategory: "pastries", preparationTime: 4 }),
  buildItem("aroma-pastry-black-forest", "Black Forest Pestry", "pastries", 60, { subCategory: "pastries", preparationTime: 4 }),
  buildItem("aroma-pastry-white-forest", "White Forest Pestry", "pastries", 60, { subCategory: "pastries", preparationTime: 4 }),
  buildItem("aroma-pastry-rasmali", "Rasmali Pestry", "pastries", 80, { subCategory: "pastries", preparationTime: 4, isTodaysSpecial: true }),
  buildItem("aroma-pastry-red-velvete", "Red Velvete Pestry", "pastries", 80, { subCategory: "pastries", preparationTime: 4 }),
  buildItem("aroma-pastry-chocko-chips", "Chocko Chips Pestry", "pastries", 80, { subCategory: "pastries", preparationTime: 4 }),
  buildItem("aroma-pastry-almond", "Almond Pestry", "pastries", 80, { subCategory: "pastries", preparationTime: 4 }),
  buildItem("aroma-pastry-swis-chocolate", "Swis Chocolate Pestry", "pastries", 80, { subCategory: "pastries", preparationTime: 4 }),
  buildItem("aroma-pastry-nutrella", "Nutrella Pestry", "pastries", 110, { subCategory: "pastries", preparationTime: 4 }),
  buildItem("aroma-pastry-belgium-chocolate", "Belgium Chocolate Pestry", "pastries", 110, { subCategory: "pastries", preparationTime: 4 }),
  buildItem("aroma-pastry-kitkat-chocolate", "Kitkat Chocolate Pestry", "pastries", 120, { subCategory: "pastries", preparationTime: 4 }),
  buildItem("aroma-pastry-chocolate-cheese", "Chocolate Cheese Pestry", "pastries", 120, { subCategory: "pastries", preparationTime: 4 }),
  buildItem("aroma-pastry-red-velvete-cheese", "Red Velvete Cheese", "pastries", 120, { subCategory: "pastries", preparationTime: 4 }),
  buildItem("aroma-pastry-lotous-cheese", "Lotous Cheese Cakes", "pastries", 120, { subCategory: "pastries", preparationTime: 4, isTodaysSpecial: true }),

  // ==========================================================
  // 3. SWEETS & NAMKEEN
  // ==========================================================
  buildItem("aroma-sweet-bundi-laddu", "Bundi Laddu", "sweets", 500, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-mothichur-laddu", "Mothichur Laddu", "sweets", 600, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-badusha", "Badusha", "sweets", 560, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-dood-peda", "Dood Peda", "sweets", 560, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-spl-peda", "Spl Peda", "sweets", 560, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-sone-papad", "Sone Papad", "sweets", 560, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-kova-puri", "Kova Puri", "sweets", 560, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-white-kalakand", "White Kalakand", "sweets", 600, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-kalajamun", "Kalajamun", "sweets", 600, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-gulabjamun", "Gulabjamun", "sweets", 600, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-bornevita-kalakand", "Bornevita Kalakand", "sweets", 600, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-kashmiri-kalakand", "Kashmiri Kalakand", "sweets", 650, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-anjeer-klakand", "Anjeer Klakand", "sweets", 650, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-milk-mysore-pak", "Milk Mysore Pak", "sweets", 600, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-ghee-mysore-pak", "Ghee Mysore Pak", "sweets", 600, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-basain-laddu", "Basain Laddu", "sweets", 600, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-rasmalai-small", "Rasmalai Small", "sweets", 600, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-rasmalai-big", "Rasmalai Big", "sweets", 600, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-modher-peda", "Modher Peda", "sweets", 800, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-sandwich-cham-cham", "Sandwich Cham Cham", "sweets", 600, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-dilbar-cham-cham", "Dilbar Cham Cham", "sweets", 600, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-green-cham-cham", "Green Cham Cham", "sweets", 600, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-pista-cham-cham", "Pista Cham Cham", "sweets", 600, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-pink-cham-cham", "Pink Cham Cham", "sweets", 600, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-badam-burfi", "Badam Burfi", "sweets", 620, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-cream-burfi", "Cream Burfi", "sweets", 620, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-malai-burfi", "Malai Burfi", "sweets", 620, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-butterscotch-burfi", "Butterscotch Burfi", "sweets", 620, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-pista-cream-roll", "Pista Cream Roll", "sweets", 700, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-dry-fruit-roll", "Dry Fruit Roll", "sweets", 700, { subCategory: "traditional-sweets", preparationTime: 3 }),
  buildItem("aroma-sweet-badam-roll", "Badam Roll", "sweets", 700, { subCategory: "traditional-sweets", preparationTime: 3 }),

  // Sugar-Free & Kaju Specials
  buildItem("aroma-sweet-chocolate-katori-sf", "Chocolate Katori Sugar Free", "sweets", 800, { subCategory: "kaju-sugar-free", preparationTime: 3 }),
  buildItem("aroma-sweet-sugar-free-laddu", "Sugar Free Laddu", "sweets", 1200, { subCategory: "kaju-sugar-free", preparationTime: 3 }),
  buildItem("aroma-sweet-sugar-free-dry-fruit-brfi", "Sugar Free Dry Furit Brfi", "sweets", 1300, { subCategory: "kaju-sugar-free", preparationTime: 3 }),
  buildItem("aroma-sweet-kaju-katli", "Kaju Katli", "sweets", 1200, { subCategory: "kaju-sugar-free", preparationTime: 3, isTodaysSpecial: true }),
  buildItem("aroma-sweet-kaju-pista-roll", "Kaju Pista Roll", "sweets", 1250, { subCategory: "kaju-sugar-free", preparationTime: 3 }),
  buildItem("aroma-sweet-kaju-pink-roll", "Kaju Pink Roll", "sweets", 1250, { subCategory: "kaju-sugar-free", preparationTime: 3 }),
  buildItem("aroma-sweet-dry-fruit-laddu", "Dry Fruit Laddu", "sweets", 1300, { subCategory: "kaju-sugar-free", preparationTime: 3 }),
  buildItem("aroma-sweet-kaju-katori", "Kaju Katori", "sweets", 1300, { subCategory: "kaju-sugar-free", preparationTime: 3 }),
  buildItem("aroma-sweet-kaju-chocolate", "Kaju Chocolate", "sweets", 1300, { subCategory: "kaju-sugar-free", preparationTime: 3 }),
  buildItem("aroma-sweet-anjeer-katli", "Anjeer Katli", "sweets", 1300, { subCategory: "kaju-sugar-free", preparationTime: 3 }),

  // Namkeen / Khara
  buildItem("aroma-namkeen-bondhi", "Bondhi", "sweets", 350, { subCategory: "namkeen", preparationTime: 3 }),
  buildItem("aroma-namkeen-rings", "Rings ( Chegodis)", "sweets", 360, { subCategory: "namkeen", preparationTime: 3 }),
  buildItem("aroma-namkeen-navaratan-khara", "Navaratan Khara", "sweets", 400, { subCategory: "namkeen", preparationTime: 3 }),
  buildItem("aroma-namkeen-batani-khara", "Batani Khara", "sweets", 400, { subCategory: "namkeen", preparationTime: 3 }),
  buildItem("aroma-namkeen-makkachura", "Makkachura", "sweets", 400, { subCategory: "namkeen", preparationTime: 3 }),
  buildItem("aroma-namkeen-kissmiss-khara", "Kissmiss Khara", "sweets", 400, { subCategory: "namkeen", preparationTime: 3 }),
  buildItem("aroma-namkeen-namak-para", "Namak Para", "sweets", 400, { subCategory: "namkeen", preparationTime: 3 }),
  buildItem("aroma-namkeen-dalmut", "Dalmut", "sweets", 440, { subCategory: "namkeen", preparationTime: 3 }),
  buildItem("aroma-namkeen-spl-mixer", "Spl Mixer", "sweets", 450, { subCategory: "namkeen", preparationTime: 3 }),
  buildItem("aroma-namkeen-khaju-masala", "Khaju Masala", "sweets", 1300, { subCategory: "namkeen", preparationTime: 3 }),

  // ==========================================================
  // 4. CAKES (CLASSIC, CHOCOLATE, AROMA SPECIAL, DRY CREAM)
  // ==========================================================
  // Classic
  cakeItem("aroma-cake-venila", "Venila", "classic-cakes", { regHalf: 350, regFull: 500, egglessHalf: 400, egglessFull: 600 }),
  cakeItem("aroma-cake-pinapple", "Pinapple", "classic-cakes", { regHalf: 350, regFull: 600, egglessHalf: 400, egglessFull: 700 }),
  cakeItem("aroma-cake-straberry", "Straberry", "classic-cakes", { regHalf: 350, regFull: 600, egglessHalf: 400, egglessFull: 700 }),
  cakeItem("aroma-cake-butterscotch", "Butterscotch", "classic-cakes", { regHalf: 375, regFull: 650, egglessHalf: 400, egglessFull: 750 }),
  cakeItem("aroma-cake-milk-badam", "Milk Badam", "classic-cakes", { regHalf: 375, regFull: 700, egglessHalf: 425, egglessFull: 800 }),
  cakeItem("aroma-cake-honey-almond", "Honey Almond", "classic-cakes", { regHalf: 375, regFull: 700, egglessHalf: 425, egglessFull: 800 }),
  cakeItem("aroma-cake-bluberry", "Bluberry", "classic-cakes", { regHalf: 425, regFull: 800, egglessHalf: 450, egglessFull: 900 }),

  // Chocolate Cakes
  cakeItem("aroma-cake-black-forest", "Black Forest", "chocolate-cakes", { regHalf: 350, regFull: 650, egglessHalf: 425, egglessFull: 750 }),
  cakeItem("aroma-cake-white-forest", "White Forest", "chocolate-cakes", { regHalf: 375, regFull: 700, egglessHalf: 450, egglessFull: 800 }),
  cakeItem("aroma-cake-chocolate", "Chocolate", "chocolate-cakes", { regHalf: 400, regFull: 750, egglessHalf: 450, egglessFull: 850 }),
  cakeItem("aroma-cake-dark-chocolate", "Dark Chocolate", "chocolate-cakes", { regHalf: 425, regFull: 800, egglessHalf: 475, egglessFull: 900 }),
  cakeItem("aroma-cake-chacochips", "Chacochips", "chocolate-cakes", { regHalf: 425, regFull: 800, egglessHalf: 475, egglessFull: 900 }),
  cakeItem("aroma-cake-swiss-chocolate", "Swiss Chocolate", "chocolate-cakes", { regHalf: 425, regFull: 800, egglessHalf: 500, egglessFull: 900 }),
  cakeItem("aroma-cake-belgium-chocolate", "Belgium Chocolate", "chocolate-cakes", { regHalf: 450, regFull: 850, egglessHalf: 500, egglessFull: 950 }),
  cakeItem("aroma-cake-kit-kat-chcolate", "Kit Kat Chcolate", "chocolate-cakes", { regHalf: 450, regFull: 850, egglessHalf: 500, egglessFull: 950 }),
  cakeItem("aroma-cake-hazalnut-chocolate", "Hazalnut Chocolate", "chocolate-cakes", { regHalf: 625, regFull: 1199, egglessHalf: 675, egglessFull: 1299 }, true),

  // Aroma Special Cakes
  cakeItem("aroma-cake-red-velvet", "Red Velvet", "special-cakes", { egglessHalf: 500, egglessFull: 900 }),
  cakeItem("aroma-cake-rasamalai", "Rasamalai", "special-cakes", { regHalf: 549, regFull: 999, egglessHalf: 599, egglessFull: 1099 }, true),
  cakeItem("aroma-cake-kalajamun", "Kalajamun", "special-cakes", { regHalf: 549, regFull: 999, egglessHalf: 599, egglessFull: 1099 }),
  cakeItem("aroma-cake-pista", "Pista Cake", "special-cakes", { regHalf: 549, regFull: 999, egglessHalf: 599, egglessFull: 1099 }),
  cakeItem("aroma-cake-red-velvet-cheese", "Red Velvet Cheese Cake", "special-cakes", { egglessHalf: 599, egglessFull: 1199 }),
  cakeItem("aroma-cake-dry-fruits", "Dry Fruits", "special-cakes", { egglessHalf: 599, egglessFull: 1199 }),
  cakeItem("aroma-cake-mixed-fresh-fruit", "Mixed Fresh Fruit", "special-cakes", { regHalf: 550, regFull: 1000, egglessHalf: 599, egglessFull: 1199 }),
  cakeItem("aroma-cake-kaju-kathli", "Kaju Kathli Cake", "special-cakes", { regHalf: 599, regFull: 1199, egglessHalf: 649, egglessFull: 1299 }),
  cakeItem("aroma-cake-rainbow", "Rainbow", "special-cakes", { regFull: 1199, egglessHalf: 649, egglessFull: 1299 }),
  cakeItem("aroma-cake-ferra-rocher", "Ferra Rocher", "special-cakes", { regFull: 1199, egglessHalf: 649, egglessFull: 1299 }, true),

  // Dry Cream Cakes
  cakeItem("aroma-cake-dry-venila", "Venila (Dry Cream)", "dry-cream-cakes", { regHalf: 200, regFull: 350 }),
  cakeItem("aroma-cake-dry-chocolate", "Chocolate (Dry Cream)", "dry-cream-cakes", { regHalf: 200, regFull: 450 }),
  cakeItem("aroma-cake-dry-butter-scotch", "Butter Scotch (Dry Cream)", "dry-cream-cakes", { regHalf: 200, regFull: 450 }),

  // ==========================================================
  // 5. KITCHEN & FOOD (A101 - A419)
  // ==========================================================
  // SOUPs
  buildItem("aroma-soup-sweetcorn-veg", "Sweetcorn Soup Veg", "food", 80, { subCategory: "soups", foodType: "veg", shortCode: "A132", preparationTime: 10 }),
  buildItem("aroma-soup-sweetcorn-chicken", "Sweetcorn Soup Chicken", "food", 120, { subCategory: "soups", foodType: "non-veg", shortCode: "A133", preparationTime: 10 }),
  buildItem("aroma-soup-hot-sour-veg", "Hot & Sour Soup Veg", "food", 110, { subCategory: "soups", foodType: "veg", shortCode: "A134", preparationTime: 10 }),
  buildItem("aroma-soup-hot-sour-chicken", "Hot & Sour Soup Chicken", "food", 130, { subCategory: "soups", foodType: "non-veg", shortCode: "A135", preparationTime: 10 }),
  buildItem("aroma-soup-manchow-veg", "Manchow Soup Veg", "food", 110, { subCategory: "soups", foodType: "veg", shortCode: "A136", preparationTime: 10 }),
  buildItem("aroma-soup-manchow-chicken", "Manchow Soup Chicken", "food", 130, { subCategory: "soups", foodType: "non-veg", shortCode: "A137", preparationTime: 10 }),

  // Start Up Appetizers (Momos + Veg & Chicken Starters)
  buildItem("aroma-momo-veg-steamed", "Veg Momo's 7 PC Steamed", "food", 119, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A138", preparationTime: 12 }),
  buildItem("aroma-momo-veg-fried", "Veg Momo's 7 PC Fried", "food", 139, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A139", preparationTime: 12 }),
  buildItem("aroma-momo-chicken-steamed", "Chicken Momo's 7 PC Steamed", "food", 159, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A140", preparationTime: 12 }),
  buildItem("aroma-momo-chicken-fried", "Chicken Momo's 7 PC Fried", "food", 179, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A141", preparationTime: 12 }),
  buildItem("aroma-momo-paneer-steamed", "Paneer Momo's Steamed", "food", 159, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A142", preparationTime: 12 }),
  buildItem("aroma-momo-paneer-fried", "Paneer Momo's Fried", "food", 179, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A143", preparationTime: 12 }),

  // Omlet
  buildItem("aroma-omlet-masala", "Masala Omlet", "food", 100, { subCategory: "omlet", foodType: "non-veg", shortCode: "A144", preparationTime: 8 }),
  buildItem("aroma-omlet-bread", "Bread Omlet", "food", 120, { subCategory: "omlet", foodType: "non-veg", shortCode: "A145", preparationTime: 8 }),

  // Start Up Appetizers (A101 - A131)
  buildItem("aroma-app-veg-99", "Veg 99", "food", 199, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A101", preparationTime: 12 }),
  buildItem("aroma-app-chilli-paneer", "Chilli Panner", "food", 249, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A102", preparationTime: 12, tags: ["chilli paneer"] }),
  buildItem("aroma-app-paneer-manchuria", "Panner Manchuria", "food", 249, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A103", preparationTime: 12, tags: ["paneer manchuria"] }),
  buildItem("aroma-app-chilli-mushroom", "Chilli Mushroom", "food", 259, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A104", preparationTime: 12 }),
  buildItem("aroma-app-cheese-garlic-bread", "Cheese Garlic Bread 2pcs", "food", 130, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A105", preparationTime: 8 }),
  buildItem("aroma-app-garlic-bread", "Garlic Bread", "food", 100, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A106", preparationTime: 8 }),
  buildItem("aroma-app-semolina-paneer-fingers", "Semolina Paneer Fingers", "food", 199, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A107", preparationTime: 12 }),
  buildItem("aroma-app-veg-manchurian", "Veg Manchurian", "food", 160, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A108", preparationTime: 12 }),
  buildItem("aroma-app-veg-odyssey", "Veg Odyssey", "food", 225, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A109", preparationTime: 12 }),
  buildItem("aroma-app-bbq-paneer", "B.B.Q. Panner", "food", 280, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A110", preparationTime: 12, tags: ["bbq paneer"] }),
  buildItem("aroma-app-veg-nuggets", "Veg Nuggets", "food", 159, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A111", preparationTime: 10 }),
  buildItem("aroma-app-masala-fries", "Masala French Fries", "food", 140, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A112", preparationTime: 8 }),
  buildItem("aroma-app-mushroom-pepper-fries", "Mushroom Paper Fries", "food", 140, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A113", preparationTime: 10 }),
  buildItem("aroma-app-french-fries", "French Fries", "food", 100, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A114", preparationTime: 8 }),
  buildItem("aroma-app-bbq-fries", "BBQ French Fries", "food", 160, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A115", preparationTime: 8 }),
  buildItem("aroma-app-cheese-fries", "Cheese French Fries", "food", 180, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A116", preparationTime: 8 }),
  buildItem("aroma-app-peri-peri-fries", "Peri Peri Fries", "food", 140, { subCategory: "start-up-appetizers", foodType: "veg", shortCode: "A117", preparationTime: 8 }),
  buildItem("aroma-app-chicken-manchuria", "Chicken Manchuria", "food", 259, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A118", preparationTime: 14 }),
  buildItem("aroma-app-chicken-majestic", "Chicken Majestic", "food", 279, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A119", preparationTime: 14 }),
  buildItem("aroma-app-chicken-lollipop", "Chicken Lollipop (4PC)", "food", 179, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A120", preparationTime: 14 }),
  buildItem("aroma-app-chicken-nuggets", "Chicken Nuggets", "food", 179, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A121", preparationTime: 12 }),
  buildItem("aroma-app-pepper-chicken", "Pepper Chicken", "food", 279, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A122", preparationTime: 14 }),
  buildItem("aroma-app-chicken-popcorn", "Chicken Pop Corn 15PC", "food", 279, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A123", preparationTime: 12 }),
  buildItem("aroma-app-peri-peri-chicken", "Peri Peri Chicken", "food", 279, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A124", preparationTime: 14 }),
  buildItem("aroma-app-schezwan-wings", "Schezwan Wings (4PC)", "food", 259, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A125", preparationTime: 14 }),
  buildItem("aroma-app-crispy-wings", "Crispy Wings (4PC)", "food", 179, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A126", preparationTime: 14 }),
  buildItem("aroma-app-bbq-wings", "B.B.Q. Chicken Wings (4PC)", "food", 179, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A127", preparationTime: 14 }),
  buildItem("aroma-app-chilli-chicken", "Chilli Chicken", "food", 259, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A128", preparationTime: 14 }),
  buildItem("aroma-app-chicken-65", "Chicken 65", "food", 259, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A129", preparationTime: 14 }),
  buildItem("aroma-app-cajun-chicken-fry", "Cajun Chicken Fry", "food", 299, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A130", preparationTime: 15 }),
  buildItem("aroma-app-cheese-chicken", "Cheese Chicken", "food", 299, { subCategory: "start-up-appetizers", foodType: "non-veg", shortCode: "A131", preparationTime: 15 }),

  // Big Bang Burgers
  buildItem("aroma-burger-veg", "Veg Burger", "food", 100, { subCategory: "big-bang-burgers", foodType: "veg", shortCode: "A180", preparationTime: 10 }),
  buildItem("aroma-burger-peri-veg", "Peri Peri Mixed Veg Burger", "food", 140, { subCategory: "big-bang-burgers", foodType: "veg", shortCode: "A181", preparationTime: 12 }),
  buildItem("aroma-burger-herb-cottage", "Herb Crusted Cottage Cheese Burger", "food", 150, { subCategory: "big-bang-burgers", foodType: "veg", shortCode: "A182", preparationTime: 12 }),
  buildItem("aroma-burger-peri-paneer", "Peri Peri Paneer Burger", "food", 150, { subCategory: "big-bang-burgers", foodType: "veg", shortCode: "A183", preparationTime: 12 }),
  buildItem("aroma-burger-cottage-cheese", "Cottage Cheese Burger", "food", 160, { subCategory: "big-bang-burgers", foodType: "veg", shortCode: "A184", preparationTime: 12 }),

  // Non Veg Burgers & Hot Dogs
  buildItem("aroma-burger-chicken", "Chicken Burger", "food", 140, { subCategory: "non-veg-burgers", foodType: "non-veg", shortCode: "A185", preparationTime: 12 }),
  buildItem("aroma-burger-classic-chicken", "Classic Chicken Burger", "food", 160, { subCategory: "non-veg-burgers", foodType: "non-veg", shortCode: "A186", preparationTime: 12 }),
  buildItem("aroma-burger-peri-chicken", "Peri Peri Chicken Burger", "food", 160, { subCategory: "non-veg-burgers", foodType: "non-veg", shortCode: "A187", preparationTime: 12 }),
  buildItem("aroma-burger-crispy-chicken", "Crispy Chicken Burger", "food", 160, { subCategory: "non-veg-burgers", foodType: "non-veg", shortCode: "A188", preparationTime: 12 }),
  buildItem("aroma-burger-bbq-chicken", "B.B.Q. Chicken Burger", "food", 180, { subCategory: "non-veg-burgers", foodType: "non-veg", shortCode: "A189", preparationTime: 12 }),
  buildItem("aroma-burger-bbq-pineapple", "B.B.Q. Pineapple Chicken Burger", "food", 200, { subCategory: "non-veg-burgers", foodType: "non-veg", shortCode: "A190", preparationTime: 14 }),
  buildItem("aroma-hotdog-classic", "Hot Dog", "food", 60, { subCategory: "non-veg-burgers", foodType: "non-veg", shortCode: "A415", preparationTime: 8 }),
  buildItem("aroma-hotdog-panner-chilli", "Panner Chilli Hot Dog", "food", 70, { subCategory: "non-veg-burgers", foodType: "veg", shortCode: "A416", preparationTime: 8 }),
  buildItem("aroma-hotdog-spice-chicken", "Spice Chicken Hot Dog", "food", 80, { subCategory: "non-veg-burgers", foodType: "non-veg", shortCode: "A417", preparationTime: 8 }),
  buildItem("aroma-hotdog-veg-manchurian", "Veg. Manchurian Hot Dog", "food", 70, { subCategory: "non-veg-burgers", foodType: "veg", shortCode: "A418", preparationTime: 8 }),
  buildItem("aroma-hotdog-chicken-manchurian", "Chicken Manchurian Hot Dog", "food", 80, { subCategory: "non-veg-burgers", foodType: "non-veg", shortCode: "A419", preparationTime: 8 }),

  // NOODLES
  buildItem("aroma-noodles-hakka-veg", "Hakka Noodles Veg", "food", 139, { subCategory: "noodles", foodType: "veg", shortCode: "A256", preparationTime: 14 }),
  buildItem("aroma-noodles-hakka-egg", "Hakka Noodles Egg", "food", 159, { subCategory: "noodles", foodType: "non-veg", shortCode: "A257", preparationTime: 14 }),
  buildItem("aroma-noodles-hakka-chicken", "Hakka Noodles Chicken", "food", 209, { subCategory: "noodles", foodType: "non-veg", shortCode: "A258", preparationTime: 14 }),
  buildItem("aroma-noodles-soft-veg", "Soft Noodles Veg", "food", 139, { subCategory: "noodles", foodType: "veg", shortCode: "A259", preparationTime: 14 }),
  buildItem("aroma-noodles-soft-egg", "Soft Noodles Egg", "food", 159, { subCategory: "noodles", foodType: "non-veg", shortCode: "A260", preparationTime: 14 }),
  buildItem("aroma-noodles-soft-chicken", "Soft Noodles Chicken", "food", 209, { subCategory: "noodles", foodType: "non-veg", shortCode: "A261", preparationTime: 14 }),
  buildItem("aroma-noodles-schezwan-veg", "Schezwan Noodles Veg", "food", 169, { subCategory: "noodles", foodType: "veg", shortCode: "A262", preparationTime: 14 }),
  buildItem("aroma-noodles-schezwan-egg", "Schezwan Noodles Egg", "food", 199, { subCategory: "noodles", foodType: "non-veg", shortCode: "A263", preparationTime: 14 }),
  buildItem("aroma-noodles-schezwan-chicken", "Schezwan Noodles Chicken", "food", 249, { subCategory: "noodles", foodType: "non-veg", shortCode: "A264", preparationTime: 14 }),
  buildItem("aroma-noodles-kungfu-veg", "Kung Fu Noodles Veg", "food", 169, { subCategory: "noodles", foodType: "veg", shortCode: "A265", preparationTime: 14 }),
  buildItem("aroma-noodles-kungfu-egg", "Kung Fu Noodles Egg", "food", 199, { subCategory: "noodles", foodType: "non-veg", shortCode: "A266", preparationTime: 14 }),
  buildItem("aroma-noodles-kungfu-chicken", "Kung Fu Noodles Chicken", "food", 269, { subCategory: "noodles", foodType: "non-veg", shortCode: "A267", preparationTime: 14 }),

  // Pizza (Regular & Jumbo sizes + Extra Cheese add-on, matching CSV shortCodes & exact rates)
  pizzaItem("aroma-pizza-margherita", "Margherita Pizza", "veg", 199, 279, { shortCode: "A194" }),
  pizzaItem("aroma-pizza-golden-veg", "Golden Veg Pizza", "veg", 199, 279, { shortCode: "A195" }),
  pizzaItem("aroma-pizza-indi-tandoori-paneer", "Indi Tandoori Paneer Pizza", "veg", 220, 300, { shortCode: "A196" }),
  pizzaItem("aroma-pizza-cheese", "Cheese Pizza", "veg", 229, 299, { shortCode: "A197" }),
  pizzaItem("aroma-pizza-gold-corn", "Gold Corn Pizza", "veg", 229, 309, { shortCode: "A198" }),
  pizzaItem("aroma-pizza-faide-paneer", "Faide Paneer Pizza", "veg", 239, 329, { shortCode: "A199" }),
  pizzaItem("aroma-pizza-spicy-fries", "Spicy French Fries Pizza", "veg", 259, 359, { shortCode: "A200" }),
  pizzaItem("aroma-pizza-aroma-special", "Aroma Special Pizza", "veg", 299, 360, { shortCode: "A201", isTodaysSpecial: true }),
  buildItem("aroma-pizza-extra-cheese", "Extra Cheese", "food", 40, { subCategory: "pizza", foodType: "veg", shortCode: "A202", preparationTime: 5 }),
  pizzaItem("aroma-pizza-bbq-chicken", "BBQ Chicken Pizza", "non-veg", 239, 299, { extraCheeseRegular: 50, extraCheeseJumbo: 70 }),
  pizzaItem("aroma-pizza-chilly-chicken", "Chilly Chicken Pizza", "non-veg", 239, 299, { shortCode: "A204", extraCheeseRegular: 50, extraCheeseJumbo: 70 }),
  pizzaItem("aroma-pizza-delight-chicken", "Delight Chicken Pizza", "non-veg", 239, 299, { shortCode: "A205", extraCheeseRegular: 50, extraCheeseJumbo: 70 }),
  pizzaItem("aroma-pizza-indi-tikka", "Indi Chicken Tikka Pizza", "non-veg", 259, 319, { shortCode: "A206", extraCheeseRegular: 50, extraCheeseJumbo: 70 }),
  pizzaItem("aroma-pizza-chicken-overload", "Chicken Overload Pizza", "non-veg", 279, 319, { shortCode: "A207", extraCheeseRegular: 50, extraCheeseJumbo: 70 }),
  pizzaItem("aroma-pizza-aroma-spl-chicken", "Aroma Spl. Pizza", "non-veg", 299, 359, { shortCode: "A208", extraCheeseRegular: 50, extraCheeseJumbo: 70, isTodaysSpecial: true }),

  // Rice Bowls
  buildItem("aroma-rice-fried-veg", "Fried Rice Veg", "food", 159, { subCategory: "rice-bowls", foodType: "veg", shortCode: "A245", preparationTime: 14 }),
  buildItem("aroma-rice-fried-egg", "Fried Rice Egg", "food", 169, { subCategory: "rice-bowls", foodType: "non-veg", shortCode: "A246", preparationTime: 14 }),
  buildItem("aroma-rice-fried-chicken", "Fried Rice Chicken", "food", 219, { subCategory: "rice-bowls", foodType: "non-veg", shortCode: "A247", preparationTime: 14 }),
  buildItem("aroma-rice-schezwan-veg", "Schezwan Fried Rice Veg", "food", 199, { subCategory: "rice-bowls", foodType: "veg", shortCode: "A248", preparationTime: 14 }),
  buildItem("aroma-rice-schezwan-egg", "Schezwan Fried Rice Egg", "food", 219, { subCategory: "rice-bowls", foodType: "non-veg", shortCode: "A249", preparationTime: 14 }),
  buildItem("aroma-rice-schezwan-chicken", "Schezwan Fried Rice Chicken", "food", 239, { subCategory: "rice-bowls", foodType: "non-veg", shortCode: "A250", preparationTime: 14 }),
  buildItem("aroma-rice-mexican-veg", "Mexican Fried Rice Veg", "food", 199, { subCategory: "rice-bowls", foodType: "veg", shortCode: "A251", preparationTime: 14 }),
  buildItem("aroma-rice-mexican-chicken", "Mexican Fried Rice Chicken", "food", 259, { subCategory: "rice-bowls", foodType: "non-veg", shortCode: "A252", preparationTime: 14 }),
  buildItem("aroma-rice-aroma-spl-veg", "Aroma Spl Fries Rice Veg", "food", 219, { subCategory: "rice-bowls", foodType: "veg", shortCode: "A253", preparationTime: 15 }),
  buildItem("aroma-rice-aroma-spl-egg", "Aroma Spl Fries Rice Egg", "food", 249, { subCategory: "rice-bowls", foodType: "non-veg", shortCode: "A254", preparationTime: 15 }),
  buildItem("aroma-rice-aroma-spl-chicken", "Aroma Spl Fries Rice Chicken", "food", 299, { subCategory: "rice-bowls", foodType: "non-veg", shortCode: "A255", preparationTime: 15, isTodaysSpecial: true }),

  // Sandwiches
  buildItem("aroma-sandwich-veg-grill", "Veg Grill Sandwich", "food", 100, { subCategory: "sandwiches", foodType: "veg", shortCode: "A235", preparationTime: 10 }),
  buildItem("aroma-sandwich-veg-club", "Veg Club Sandwich", "food", 129, { subCategory: "sandwiches", foodType: "veg", shortCode: "A236", preparationTime: 10 }),
  buildItem("aroma-sandwich-loaded-veg", "Loaded Veg Sandwich", "food", 149, { subCategory: "sandwiches", foodType: "veg", shortCode: "A237", preparationTime: 10 }),
  buildItem("aroma-sandwich-egg", "Egg Sandwich", "food", 149, { subCategory: "sandwiches", foodType: "non-veg", shortCode: "A238", preparationTime: 10 }),
  buildItem("aroma-sandwich-peri-veg", "Peri Peri Veg Sandwich", "food", 149, { subCategory: "sandwiches", foodType: "veg", shortCode: "A239", preparationTime: 10 }),
  buildItem("aroma-sandwich-paneer", "Paneer Sandwich", "food", 169, { subCategory: "sandwiches", foodType: "veg", shortCode: "A240", preparationTime: 10 }),
  buildItem("aroma-sandwich-grill-chicken-club", "Garill Chicken Club Sandwich", "food", 169, { subCategory: "sandwiches", foodType: "non-veg", shortCode: "A241", preparationTime: 12 }),
  buildItem("aroma-sandwich-chicken", "Chicken Sandwich", "food", 169, { subCategory: "sandwiches", foodType: "non-veg", shortCode: "A242", preparationTime: 12 }),
  buildItem("aroma-sandwich-peri-chicken", "Peri Peri Chicken Sandwich", "food", 169, { subCategory: "sandwiches", foodType: "non-veg", shortCode: "A243", preparationTime: 12 }),
  buildItem("aroma-sandwich-crispy-chicken", "Crispy Chicken Sandwich", "food", 169, { subCategory: "sandwiches", foodType: "non-veg", shortCode: "A244", preparationTime: 12 }),

  // Sea Food Starters
  buildItem("aroma-seafood-apollo-fish", "Apollo Fish", "food", 359, { subCategory: "sea-food-starters", foodType: "non-veg", shortCode: "A233", preparationTime: 16 }),
  buildItem("aroma-seafood-butter-garlic-prawns", "Butter Garlic Prawns", "food", 359, { subCategory: "sea-food-starters", foodType: "non-veg", shortCode: "A234", preparationTime: 16 }),

  // Sizzlers & Non Veg Sizzlers
  buildItem("aroma-sizzler-veg-delight", "Veg Delight Sizzler", "food", 279, { subCategory: "sizzlers", foodType: "veg", shortCode: "A226", preparationTime: 18 }),
  buildItem("aroma-sizzler-veg-shashlik", "Veg Shashlik Sizzler", "food", 279, { subCategory: "sizzlers", foodType: "veg", shortCode: "A227", preparationTime: 18 }),
  buildItem("aroma-sizzler-cottage-cheese", "Cottage Cheese Sizzler", "food", 279, { subCategory: "sizzlers", foodType: "veg", shortCode: "A228", preparationTime: 18 }),
  buildItem("aroma-sizzler-spicy-chicken", "Spicy Chicken Sizzler", "food", 299, { subCategory: "non-veg-sizzlers", foodType: "non-veg", shortCode: "A229", preparationTime: 18 }),
  buildItem("aroma-sizzler-cajun-chicken", "Cajun Chicken Sizzler", "food", 299, { subCategory: "non-veg-sizzlers", foodType: "non-veg", shortCode: "A230", preparationTime: 18 }),
  buildItem("aroma-sizzler-pink-pepper", "Pink Pepper Sizzler", "food", 299, { subCategory: "non-veg-sizzlers", foodType: "non-veg", shortCode: "A231", preparationTime: 18 }),

  // Tempting Pasta
  buildItem("aroma-pasta-alfredo-veg", "Classic Alfredo Pasta Veg", "food", 219, { subCategory: "tempting-pasta", foodType: "veg", shortCode: "A268", preparationTime: 14 }),
  buildItem("aroma-pasta-alfredo-chicken", "Classic Alfredo Pasta Chicken", "food", 249, { subCategory: "tempting-pasta", foodType: "non-veg", shortCode: "A269", preparationTime: 15 }),
  buildItem("aroma-pasta-mac-cheese-veg", "Mac and Cheese Pasta Veg", "food", 249, { subCategory: "tempting-pasta", foodType: "veg", shortCode: "A270", preparationTime: 14 }),
  buildItem("aroma-pasta-mac-cheese-chicken", "Mac and Cheese Pasta Chicken", "food", 279, { subCategory: "tempting-pasta", foodType: "non-veg", shortCode: "A271", preparationTime: 15 }),
  buildItem("aroma-pasta-arabbiatta-veg", "Pasta All Arrabbiatta Veg", "food", 249, { subCategory: "tempting-pasta", foodType: "veg", shortCode: "A272", preparationTime: 14 }),
  buildItem("aroma-pasta-arabbiatta-chicken", "Pasta All Arrabbiatta Chicken", "food", 279, { subCategory: "tempting-pasta", foodType: "non-veg", shortCode: "A273", preparationTime: 15 }),
  buildItem("aroma-pasta-pink-sauce-veg", "Pink Sauce Pasta Veg", "food", 249, { subCategory: "tempting-pasta", foodType: "veg", shortCode: "A274", preparationTime: 14 }),
  buildItem("aroma-pasta-pink-sauce-chicken", "Pink Sauce Pasta Chicken", "food", 299, { subCategory: "tempting-pasta", foodType: "non-veg", shortCode: "A275", preparationTime: 15 }),
];
