// ============================================================
// AROMA SWEETS & BAKERY - COMPLETE FOOD & DRINKS MENU DATA
// Categories: food, drinks, desserts, snacks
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
    description?: string;
    preparationTime?: number;
    tags?: string[];
    customizationGroups?: MenuCustomizationGroup[];
    isTodaysSpecial?: boolean;
    image?: string;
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
    description:
      options.description ?? `Freshly prepared ${name} at Aroma Bakery.`,
    details:
      options.description ??
      `Prepared fresh to order at Aroma Sweets & Bakery.`,
    price,
    image: resolveMenuItemImage({
      id,
      name,
      category,
      foodType: options.foodType,
      image: options.image,
    }),
    isAvailable: true,
    ...(options.isTodaysSpecial ? { isTodaysSpecial: true } : {}),
    preparationTime: options.preparationTime ?? 12,
    tags: options.tags ?? [category, name.toLowerCase()],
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

function pizzaGroups(
  idPrefix: string,
  jumboDiff: number,
  extraCheeseRegular: number,
  extraCheeseJumbo: number,
): MenuCustomizationGroup[] {
  return [
    singleChoiceGroup(idPrefix, "Size", [
      { label: "Regular", addPrice: 0 },
      { label: "Jumbo", addPrice: jumboDiff },
    ]),
    {
      id: `${idPrefix}-addon`,
      name: "Add-ons",
      selectionType: "multiple",
      required: false,
      minSelections: 0,
      maxSelections: 2,
      options: [
        {
          id: `${idPrefix}-cheese-reg`,
          name: "Extra Cheese (Regular)",
          price: extraCheeseRegular,
          isAvailable: true,
        },
        {
          id: `${idPrefix}-cheese-jumbo`,
          name: "Extra Cheese (Jumbo)",
          price: extraCheeseJumbo,
          isAvailable: true,
        },
      ],
    },
  ];
}

function shakeItem(
  id: string,
  name: string,
  milkPrice: number,
  thickPrice: number,
  description?: string,
): MenuItem {
  return buildItem(id, name, "drinks", milkPrice, {
    description:
      description ?? `Chilled ${name} prepared fresh at Aroma Bakery.`,
    preparationTime: 5,
    tags: ["drinks", "milkshake", "thick shake", name.toLowerCase()],
    customizationGroups: [
      singleChoiceGroup(id, "Shake Style", [
        { label: "Milk Shake", addPrice: 0 },
        { label: "Thick Shake", addPrice: Math.max(0, thickPrice - milkPrice) },
      ]),
    ],
  });
}

function bowlOrNoodleItem(
  id: string,
  name: string,
  vegPrice: number,
  eggPrice: number | null,
  chickenPrice: number,
  tags: string[],
  description?: string,
  isTodaysSpecial = false,
): MenuItem {
  const choices: { label: string; addPrice: number }[] = [
    { label: "Veg", addPrice: 0 },
  ];
  if (eggPrice !== null) {
    choices.push({ label: "Egg", addPrice: Math.max(0, eggPrice - vegPrice) });
  }
  choices.push({
    label: "Chicken",
    addPrice: Math.max(0, chickenPrice - vegPrice),
  });

  return buildItem(id, name, "food", vegPrice, {
    foodType: "veg",
    description,
    tags,
    isTodaysSpecial,
    preparationTime: 14,
    customizationGroups: [singleChoiceGroup(id, "Choice", choices)],
  });
}

export const initialMenu: MenuItem[] = [
  // ==========================================================
  // SNACKS - START UP APPETIZERS (VEG & FRIES) & MOMOS
  // ==========================================================
  buildItem("aroma-app-veg-99", "Veg 99", "snacks", 199, {
    foodType: "veg",
    description: "Crispy signature veg starter platter served hot.",
    tags: ["snacks", "appetizers", "veg 99"],
  }),
  buildItem("aroma-app-chilli-paneer", "Chilli Paneer", "snacks", 249, {
    foodType: "veg",
    description: "Golden fried paneer cubes tossed in spicy chilli sauce.",
    tags: ["snacks", "appetizers", "chilli panner", "chilli paneer", "paneer"],
  }),
  buildItem("aroma-app-paneer-manchuria", "Paneer Manchuria", "snacks", 249, {
    foodType: "veg",
    description: "Crispy paneer tossed in tangy Indo-Chinese Manchurian sauce.",
    tags: ["snacks", "appetizers", "panner manchuria", "paneer"],
  }),
  buildItem("aroma-app-chilli-mushroom", "Chilli Mushroom", "snacks", 259, {
    foodType: "veg",
    description:
      "Crisp batter fried mushrooms tossed in a sweet and spicy chilli sauce.",
    tags: ["snacks", "appetizers", "chilli mashroom", "mushroom"],
  }),
  buildItem("aroma-app-cheese-garlic-bread", "Cheese Garlic Bread", "snacks", 130, {
    foodType: "veg",
    description:
      "Toasty butter herby bread covered in parmesan cheese and topped with minced garlic, piping hot from the oven.",
    preparationTime: 8,
    tags: ["snacks", "appetizers", "garlic bread", "cheese"],
  }),
  buildItem("aroma-app-garlic-bread", "Garlic Bread", "snacks", 100, {
    foodType: "veg",
    description:
      "Toasty butter herby bread topped with minced garlic, piping hot from the oven.",
    preparationTime: 8,
    tags: ["snacks", "appetizers", "garlic bread"],
  }),
  buildItem("aroma-app-semolina-paneer-fingers", "Semolina Paneer Fingers", "snacks", 199, {
    foodType: "veg",
    description: "Strips of paneer coated with spicy sauces and crispy semolina.",
    tags: ["snacks", "appetizers", "paneer"],
  }),
  buildItem("aroma-app-veg-manchurian", "Veg Manchurian", "snacks", 160, {
    foodType: "veg",
    description:
      "Indo-Chinese appetizer where crisp fried vegetable dumplings are dunked in sweet, spicy, sour & tangy sauce.",
    tags: ["snacks", "appetizers", "manchurian"],
  }),
  buildItem("aroma-app-veg-odyssey", "Veg Odyssey", "snacks", 225, {
    foodType: "veg",
    description:
      "Veg stir fried vegetable dumplings wok-tossed in tangy Odyssey sauce with cashews and paneer.",
    tags: ["snacks", "appetizers", "odyssey"],
  }),
  buildItem("aroma-app-bbq-paneer", "B.B.Q. Paneer", "snacks", 280, {
    foodType: "veg",
    description:
      "Paneer tossed with barbeque sauce and a blend of Indian spices for a tangy twist.",
    tags: ["snacks", "appetizers", "bbq", "paneer"],
  }),
  buildItem("aroma-app-veg-nuggets", "Veg Nuggets", "snacks", 159, {
    foodType: "veg",
    description:
      "Combination of vegetables, potatoes and tandoori seasoning coated in crispy golden breadcrumbs.",
    tags: ["snacks", "appetizers", "nuggets"],
  }),
  buildItem("aroma-app-masala-fries", "Masala French Fries", "snacks", 140, {
    foodType: "veg",
    description: "Crispy golden fries tossed with aromatic masala spices.",
    preparationTime: 7,
    tags: ["snacks", "fries", "masala"],
  }),
  buildItem("aroma-app-mushroom-pepper-fries", "Mushroom Paper Fries", "snacks", 140, {
    foodType: "veg",
    description: "Crispy fries seasoned with pepper and mushroom spice blend.",
    preparationTime: 8,
    tags: ["snacks", "fries", "mushroom"],
  }),
  buildItem("aroma-app-french-fries", "French Fries", "snacks", 100, {
    foodType: "veg",
    description: "Classic crisp salted golden french fries.",
    preparationTime: 7,
    tags: ["snacks", "fries"],
  }),
  buildItem("aroma-app-bbq-fries", "BBQ French Fries", "snacks", 160, {
    foodType: "veg",
    description: "Golden french fries drizzled with smoky BBQ seasoning and sauce.",
    preparationTime: 8,
    tags: ["snacks", "fries", "bbq"],
  }),
  buildItem("aroma-app-cheese-fries", "Cheese French Fries", "snacks", 180, {
    foodType: "veg",
    description:
      "Deep fried thin slices of potato served hot with melted mozzarella cheese.",
    preparationTime: 9,
    tags: ["snacks", "fries", "cheese"],
  }),
  buildItem("aroma-app-peri-peri-fries", "Peri Peri Fries", "snacks", 140, {
    foodType: "veg",
    description: "Thin sliced deep fried potatoes sprinkled with spicy peri peri.",
    preparationTime: 7,
    tags: ["snacks", "fries", "peri peri"],
  }),

  // ==========================================================
  // SNACKS - NON-VEG APPETIZERS
  // ==========================================================
  buildItem("aroma-app-chicken-manchuria", "Chicken Manchuria", "snacks", 259, {
    foodType: "non-veg",
    description:
      "Crispy coated boneless chicken pieces served in a spicy, tangy brown or red sauce.",
    tags: ["snacks", "appetizers", "chicken", "manchuria"],
  }),
  buildItem("aroma-app-chicken-majestic", "Chicken Majestic", "snacks", 279, {
    foodType: "non-veg",
    description: "Strips of fried chicken coated in a spicy, tangy yogurt-based sauce.",
    tags: ["snacks", "appetizers", "chicken", "majestic"],
  }),
  buildItem("aroma-app-chicken-lollipop", "Chicken Lollipop (4pc)", "snacks", 179, {
    foodType: "non-veg",
    description:
      "Chicken drumsticks coated with all-purpose flour, black pepper, paprika and curry powder, deep fried.",
    tags: ["snacks", "appetizers", "chicken", "lollipop"],
  }),
  buildItem("aroma-app-chicken-nuggets", "Chicken Nuggets", "snacks", 179, {
    foodType: "non-veg",
    description:
      "Minced chicken battered and breaded with golden breadcrumbs, deep fried and served hot with ketchup.",
    tags: ["snacks", "appetizers", "chicken", "nuggets"],
  }),
  buildItem("aroma-app-pepper-chicken", "Pepper Chicken", "snacks", 279, {
    foodType: "non-veg",
    description: "Tender chicken tossed in crushed black pepper and aromatics.",
    tags: ["snacks", "appetizers", "chicken", "pepper"],
  }),
  buildItem("aroma-app-chicken-popcorn", "Chicken Pop-Corn (15pc)", "snacks", 279, {
    foodType: "non-veg",
    description: "Bite-sized crispy golden chicken popcorn served hot.",
    tags: ["snacks", "appetizers", "chicken", "popcorn"],
  }),
  buildItem("aroma-app-peri-peri-chicken", "Peri Peri Chicken", "snacks", 279, {
    foodType: "non-veg",
    description: "Chicken marinated in hot peri peri sauce, grilled and served.",
    tags: ["snacks", "appetizers", "chicken", "peri peri"],
  }),
  buildItem("aroma-app-schezwan-wings", "Schezwan Wings (4pc)", "snacks", 259, {
    foodType: "non-veg",
    description:
      "Flavourful chicken wings tossed in spicy, sour & tongue-tickling Schezwan sauce.",
    tags: ["snacks", "appetizers", "chicken", "wings"],
  }),
  buildItem("aroma-app-crispy-wings", "Crispy Wings (4pc)", "snacks", 179, {
    foodType: "non-veg",
    description: "Chicken wings battered and coated with golden breadcrumbs and crispy fried.",
    tags: ["snacks", "appetizers", "chicken", "wings"],
  }),
  buildItem("aroma-app-bbq-wings", "B.B.Q. Chicken Wings (4pc)", "snacks", 179, {
    foodType: "non-veg",
    description: "Chicken wings marinated with barbeque sauce, coated and deep fried.",
    tags: ["snacks", "appetizers", "chicken", "wings"],
  }),
  buildItem("aroma-app-chilli-chicken", "Chilli Chicken", "snacks", 259, {
    foodType: "non-veg",
    description:
      "Boneless chicken marinated in Chinese sauces, stir fried with ginger, garlic, onions and bell peppers.",
    tags: ["snacks", "appetizers", "chicken", "chilli"],
  }),
  buildItem("aroma-app-chicken-65", "Chicken 65", "snacks", 259, {
    foodType: "non-veg",
    description:
      "Chicken pieces marinated with flour, spices, yogurt & egg and fried until golden and crispy.",
    tags: ["snacks", "appetizers", "chicken", "chicken 65"],
  }),
  buildItem("aroma-app-cajun-chicken-fry", "Cajun Chicken Fry", "snacks", 299, {
    foodType: "non-veg",
    description: "Shredded chicken marinated in corn flour, fried and tossed in cashews.",
    tags: ["snacks", "appetizers", "chicken", "cajun"],
  }),
  buildItem("aroma-app-cheese-chicken", "Cheese Chicken", "snacks", 299, {
    foodType: "non-veg",
    description: "Juicy fried chicken finished with rich melted cheese sauce.",
    tags: ["snacks", "appetizers", "chicken", "cheese"],
  }),

  // ==========================================================
  // SNACKS - MOMO'S
  // ==========================================================
  buildItem("aroma-momo-veg", "Veg Momo's (7 Pc)", "snacks", 119, {
    foodType: "veg",
    description: "Handcrafted veg momos served hot with spicy red chutney.",
    preparationTime: 10,
    tags: ["snacks", "momos", "veg momos"],
    customizationGroups: [
      singleChoiceGroup("aroma-momo-veg", "Style", [
        { label: "Steamed", addPrice: 0 },
        { label: "Fried", addPrice: 20 },
      ]),
    ],
  }),
  buildItem("aroma-momo-chicken", "Chicken Momo's (7 Pc)", "snacks", 159, {
    foodType: "non-veg",
    description: "Juicy minced chicken momos served with spicy dip.",
    preparationTime: 10,
    tags: ["snacks", "momos", "chicken momos"],
    customizationGroups: [
      singleChoiceGroup("aroma-momo-chicken", "Style", [
        { label: "Steamed", addPrice: 0 },
        { label: "Fried", addPrice: 20 },
      ]),
    ],
  }),
  buildItem("aroma-momo-paneer", "Paneer Momo's", "snacks", 159, {
    foodType: "veg",
    description: "Spiced paneer stuffed momos served steamed or crispy fried.",
    preparationTime: 10,
    tags: ["snacks", "momos", "paneer momos"],
    customizationGroups: [
      singleChoiceGroup("aroma-momo-paneer", "Style", [
        { label: "Steamed", addPrice: 0 },
        { label: "Fried", addPrice: 20 },
      ]),
    ],
  }),

  // ==========================================================
  // FOOD - SOUPS & OMELETTES
  // ==========================================================
  buildItem("aroma-soup-sweetcorn", "Sweetcorn Soup", "food", 80, {
    foodType: "veg",
    description: "Healthy creamy soup made with sweet corn kernels and Indo-Chinese sauces.",
    preparationTime: 10,
    tags: ["food", "soup", "sweetcorn"],
    customizationGroups: [
      singleChoiceGroup("aroma-soup-sweetcorn", "Choice", [
        { label: "Veg", addPrice: 0 },
        { label: "Chicken", addPrice: 40 },
      ]),
    ],
  }),
  buildItem("aroma-soup-hot-sour", "Hot & Sour Soup", "food", 110, {
    foodType: "veg",
    description: "Zesty peppery hot & sour soup with fresh vegetables.",
    preparationTime: 10,
    tags: ["food", "soup", "hot and sour"],
    customizationGroups: [
      singleChoiceGroup("aroma-soup-hot-sour", "Choice", [
        { label: "Veg", addPrice: 0 },
        { label: "Chicken", addPrice: 20 },
      ]),
    ],
  }),
  buildItem("aroma-soup-manchow", "Manchow Soup", "food", 110, {
    foodType: "veg",
    description: "Rich garlic-soy Manchow soup served with crispy noodles.",
    preparationTime: 10,
    tags: ["food", "soup", "manchow"],
    customizationGroups: [
      singleChoiceGroup("aroma-soup-manchow", "Choice", [
        { label: "Veg", addPrice: 0 },
        { label: "Chicken", addPrice: 20 },
      ]),
    ],
  }),
  buildItem("aroma-omlet-masala", "Masala Omlet", "food", 100, {
    foodType: "non-veg",
    description: "Fluffy masala egg omelette with onions, green chillies & spices.",
    preparationTime: 8,
    tags: ["food", "omelette", "omlet", "egg"],
  }),
  buildItem("aroma-omlet-bread", "Bread Omlet", "food", 120, {
    foodType: "non-veg",
    description: "Toasted bread paired with fluffy spiced omelette.",
    preparationTime: 8,
    tags: ["food", "omelette", "omlet", "egg"],
  }),

  // ==========================================================
  // DRINKS - MILK SHAKES / THICK SHAKES
  // ==========================================================
  shakeItem("aroma-shake-vanilla-love", "Vanilla Love", 120, 170, "A combination of milk, vanilla ice cream and sugar."),
  shakeItem("aroma-shake-strawberry", "Strawberry Shake", 120, 170, "Combination of milk, strawberry sauce, strawberry fruit, sugar & ice cream."),
  shakeItem("aroma-shake-blueberry", "Blueberry Delight", 120, 170, "Combination of blueberry ice cream, milk, blueberry syrup and sugar."),
  shakeItem("aroma-shake-mango", "Mango Shake", 120, 170, "Combination of mango ice cream, milk, mango syrup and mango fruit."),
  shakeItem("aroma-shake-fruit-blast", "Fruit Blast", 140, 200, "Combination of milk, strawberry, vanilla, black grape ice cream, fruit sauce & sugar."),
  shakeItem("aroma-shake-banana-nuts", "Banana Nuts", 140, 200, "Combination of milk, vanilla ice cream, roasted nuts & sugar."),
  shakeItem("aroma-shake-o-my-oreo", "O My Oreo", 140, 200, "Combination of milk, vanilla ice cream, chocolate, Oreo & sugar."),
  shakeItem("aroma-shake-cold-coffee", "Cold Coffee", 140, 200, "Ice cream, Bru coffee, chocolate sauce, ice cubes and sugar."),
  shakeItem("aroma-shake-caramel-brownie", "Caramel Brownie and Almonds", 150, 200, "Rich brownie, ice cream, milk & toasted almonds."),
  shakeItem("aroma-shake-brownie-blast", "Brownie Blast", 150, 200, "Milk, ice cream, fudgy brownie, chocolate sauce & sugar."),
  shakeItem("aroma-shake-crazy-kitkat", "Crazy Kit Kat", 150, 200, "Combination of milk, ice cream, KitKat, chocolate sauce & sugar."),
  shakeItem("aroma-shake-choco-blast", "Choco Blast", 150, 200, "Rich choco blast with milk, ice cream, chocolate sauce & sugar."),
  shakeItem("aroma-shake-nutella-brownie", "Nutella Brownie", 180, 220, "Combination of milk, ice cream, Nutella brownie, chocolate almond & chocolate sauce."),
  shakeItem("aroma-shake-chocolate-almond", "Chocolate Almond", 200, 260, "Combination of milk, ice cream, chocolate sauce and almonds."),
  shakeItem("aroma-shake-yummy-ferro", "Yummy Ferro", 220, 270, "Rich chocolate hazelnut Ferrero shake blended with ice cream and almonds."),
  shakeItem("aroma-shake-dry-fruit", "Dry Fruit Milk Shakes", 240, 300, "Milk, caramel butterscotch, badam, ice cream, dry fruits, anjeer paste & dates."),
  shakeItem("aroma-shake-butter-scotch", "Butter Scotch Milk Shakes", 120, 160, "Creamy butterscotch milkshake blended to perfection."),

  // ==========================================================
  // FOOD - BIG BANG BURGERS (VEG & NON-VEG)
  // ==========================================================
  buildItem("aroma-burger-veg", "Veg Burger", "food", 100, {
    foodType: "veg",
    description:
      "Fine blend of fresh vegetables and mashed potatoes coated with crispy bread crumbs.",
    tags: ["food", "burger", "veg burger"],
  }),
  buildItem("aroma-burger-peri-veg", "Peri Peri Mixed Veg Burger", "food", 140, {
    foodType: "veg",
    description:
      "Peri peri sauteed veggies, lettuce, tomato, mayo and cheese slice served with chipotle mayo.",
    tags: ["food", "burger", "peri peri"],
  }),
  buildItem("aroma-burger-herb-cottage", "Herb Crusted Cottage Cheese Burger", "food", 150, {
    foodType: "veg",
    description:
      "Fresh herbs marinated with minced paneer and grilled with garlic and cheese sauce served hot.",
    tags: ["food", "burger", "paneer", "cottage cheese"],
  }),
  buildItem("aroma-burger-peri-paneer", "Peri Peri Paneer Burger", "food", 150, {
    foodType: "veg",
    description:
      "Fresh paneer rubbed with peri peri seasoning served with mayo, lettuce and onions.",
    tags: ["food", "burger", "paneer"],
  }),
  buildItem("aroma-burger-cottage-cheese", "Cottage Cheese Burger", "food", 160, {
    foodType: "veg",
    description:
      "Soft and smooth paneer patty stuffed between crispy iceberg lettuce, tomatoes & herbs in fluffy buns.",
    tags: ["food", "burger", "paneer", "cottage cheese"],
  }),
  buildItem("aroma-burger-chicken", "Chicken Burger", "food", 140, {
    foodType: "non-veg",
    description:
      "Prepared with minced chicken patty placed between soft burger buns with sauce and lettuce.",
    tags: ["food", "burger", "chicken burger"],
  }),
  buildItem("food-burger-001", "Classic Chicken Burger", "food", 160, {
    foodType: "non-veg",
    description:
      "Grilled minced chicken flavoured with spicy herbs and served on a bed of lettuce, tomato and cheese.",
    tags: ["food", "burger", "chicken burger"],
  }),
  buildItem("aroma-burger-peri-chicken", "Peri Peri Chicken Burger", "food", 160, {
    foodType: "non-veg",
    description: "Chicken marinated in zesty peri peri, served with cheese and lettuce.",
    tags: ["food", "burger", "chicken", "peri peri"],
  }),
  buildItem("aroma-burger-crispy-chicken", "Crispy Chicken Burger", "food", 160, {
    foodType: "non-veg",
    description:
      "Crispy fried chicken fillet slathered with special burger sauce, cheddar cheese & lettuce in a brioche bun.",
    tags: ["food", "burger", "crispy chicken"],
  }),
  buildItem("aroma-burger-bbq-chicken", "B.B.Q. Chicken Burger", "food", 180, {
    foodType: "non-veg",
    description:
      "Studded with cheese, basted in barbeque sauce and topped with creamy mayonnaise & cheddar slice.",
    tags: ["food", "burger", "bbq chicken"],
  }),
  buildItem("aroma-burger-bbq-pineapple", "B.B.Q. Pineapple Chicken Burger", "food", 200, {
    foodType: "non-veg",
    description:
      "Barbeque chicken marinated with pineapple & barbecue sauce and served with fresh grilled pineapple.",
    tags: ["food", "burger", "bbq chicken"],
  }),

  // ==========================================================
  // DESSERTS
  // ==========================================================
  buildItem("aroma-dessert-lava", "Lava with Ice Cream", "desserts", 100, {
    description: "Warm molten chocolate lava cake served with creamy vanilla ice cream.",
    preparationTime: 6,
    tags: ["desserts", "lava cake", "ice cream"],
  }),
  buildItem("aroma-dessert-brownie", "Brownie with Ice Cream", "desserts", 150, {
    description: "Rich chocolate walnut brownie topped with chilled ice cream.",
    preparationTime: 6,
    tags: ["desserts", "brownie", "ice cream"],
  }),
  buildItem("aroma-dessert-sizzling-brownie", "Sizzling Brownie with Ice Cream", "desserts", 180, {
    description: "Hot sizzler brownie drowned in warm chocolate sauce with vanilla scoop.",
    isTodaysSpecial: true,
    preparationTime: 8,
    tags: ["desserts", "sizzling brownie", "ice cream"],
  }),

  // ==========================================================
  // FOOD - PIZZA (VEG & NON-VEG)
  // ==========================================================
  buildItem("aroma-pizza-margherita", "Margherita Pizza", "food", 199, {
    foodType: "veg",
    description: "Fresh tomato sauce with mozzarella cheese and fresh basil.",
    preparationTime: 15,
    tags: ["food", "pizza", "margherita"],
    customizationGroups: pizzaGroups("aroma-pizza-margherita", 80, 40, 60),
  }),
  buildItem("aroma-pizza-golden-veg", "Golden Veg Pizza", "food", 199, {
    foodType: "veg",
    description: "Fresh tomato sauce with mozzarella and exotic vegetables & olives.",
    preparationTime: 15,
    tags: ["food", "pizza", "golden veg"],
    customizationGroups: pizzaGroups("aroma-pizza-golden-veg", 80, 40, 60),
  }),
  buildItem("aroma-pizza-indi-tandoori-paneer", "Indi Tandoori Paneer Pizza", "food", 229, {
    foodType: "veg",
    description: "Pizza topped with spiced paneer & smoky tandoori masala.",
    preparationTime: 16,
    tags: ["food", "pizza", "paneer", "tandoori"],
    customizationGroups: pizzaGroups("aroma-pizza-indi-tandoori-paneer", 70, 40, 60),
  }),
  buildItem("aroma-pizza-cheese", "Cheese Pizza", "food", 229, {
    foodType: "veg",
    description: "Generous blend of rich melted mozzarella & cheddar cheese.",
    preparationTime: 15,
    tags: ["food", "pizza", "cheese"],
    customizationGroups: pizzaGroups("aroma-pizza-cheese", 70, 40, 60),
  }),
  buildItem("aroma-pizza-gold-corn", "Gold Corn Pizza", "food", 229, {
    foodType: "veg",
    description: "Sweet golden corn kernels baked over creamy mozzarella pizza.",
    preparationTime: 15,
    tags: ["food", "pizza", "corn"],
    customizationGroups: pizzaGroups("aroma-pizza-gold-corn", 80, 40, 60),
  }),
  buildItem("aroma-pizza-faide-paneer", "Faide Paneer Pizza", "food", 239, {
    foodType: "veg",
    description: "Fajita spiced paneer cubes with peppers and mozzarella cheese.",
    preparationTime: 16,
    tags: ["food", "pizza", "paneer"],
    customizationGroups: pizzaGroups("aroma-pizza-faide-paneer", 90, 40, 60),
  }),
  buildItem("aroma-pizza-spicy-fries", "Spicy French Fries Pizza", "food", 259, {
    foodType: "veg",
    description: "Loaded pizza topped with crispy spicy french fries and cheese.",
    preparationTime: 16,
    tags: ["food", "pizza", "fries"],
    customizationGroups: pizzaGroups("aroma-pizza-spicy-fries", 100, 40, 60),
  }),
  buildItem("aroma-pizza-aroma-special", "Aroma Special Pizza", "food", 299, {
    foodType: "veg",
    description: "Signature Aroma Bakery overloaded veg gourmet pizza.",
    isTodaysSpecial: true,
    preparationTime: 18,
    tags: ["food", "pizza", "aroma special"],
    customizationGroups: pizzaGroups("aroma-pizza-aroma-special", 0, 40, 60),
  }),
  buildItem("aroma-pizza-bbq-chicken", "BBQ Chicken Pizza", "food", 239, {
    foodType: "non-veg",
    description:
      "Fresh tomato sauce and mozzarella cheese topped with BBQ chicken, roasted pepper & onion.",
    preparationTime: 16,
    tags: ["food", "pizza", "bbq chicken"],
    customizationGroups: pizzaGroups("aroma-pizza-bbq-chicken", 60, 50, 70),
  }),
  buildItem("aroma-pizza-chilly-chicken", "Chilly Chicken Pizza", "food", 239, {
    foodType: "non-veg",
    description: "Spicy chilli chicken chunks baked on crisp pizza base.",
    preparationTime: 16,
    tags: ["food", "pizza", "chilly chicken"],
    customizationGroups: pizzaGroups("aroma-pizza-chilly-chicken", 60, 50, 70),
  }),
  buildItem("aroma-pizza-delight-chicken", "Delight Chicken Pizza", "food", 239, {
    foodType: "non-veg",
    description: "Seasoned herb chicken delight with sweet bell peppers & mozzarella.",
    preparationTime: 16,
    tags: ["food", "pizza", "delight chicken"],
    customizationGroups: pizzaGroups("aroma-pizza-delight-chicken", 60, 50, 70),
  }),
  buildItem("aroma-pizza-indi-tikka", "Indi Chicken Tikka Pizza", "food", 259, {
    foodType: "non-veg",
    description: "Pizza with grilled chicken & aromatic Indian tandoori masala.",
    preparationTime: 17,
    tags: ["food", "pizza", "chicken tikka"],
    customizationGroups: pizzaGroups("aroma-pizza-indi-tikka", 60, 50, 70),
  }),
  buildItem("aroma-pizza-chicken-overload", "Chicken Overload Pizza", "food", 279, {
    foodType: "non-veg",
    description: "Double-layered roast, BBQ and spiced chicken overload.",
    preparationTime: 18,
    tags: ["food", "pizza", "chicken overload"],
    customizationGroups: pizzaGroups("aroma-pizza-chicken-overload", 40, 50, 70),
  }),
  buildItem("aroma-pizza-aroma-spl-chicken", "Aroma Spl. Chicken Pizza", "food", 299, {
    foodType: "non-veg",
    description: "Chef's flagship Aroma Special non-veg gourmet pizza.",
    isTodaysSpecial: true,
    preparationTime: 18,
    tags: ["food", "pizza", "aroma special", "chicken"],
    customizationGroups: pizzaGroups("aroma-pizza-aroma-spl-chicken", 60, 50, 70),
  }),

  // ==========================================================
  // FOOD - SIZZLERS & SEA FOOD STARTERS
  // ==========================================================
  buildItem("aroma-sizzler-veg-delight", "Veg Delight Sizzler", "food", 279, {
    foodType: "veg",
    description:
      "Fried delight vegetables served with rice topped with cheese sauce, french fries and exotic veggies.",
    preparationTime: 18,
    tags: ["food", "sizzlers", "veg sizzler"],
  }),
  buildItem("aroma-sizzler-veg-shashlik", "Veg Shashlik Sizzler", "food", 279, {
    foodType: "veg",
    description:
      "Grilled veggies served on flavoured rice with cottage cheese, bell pepper and signature shashlik sauce.",
    preparationTime: 18,
    tags: ["food", "sizzlers", "shashlik"],
  }),
  buildItem("aroma-sizzler-cottage-cheese", "Cottage Cheese Sizzler", "food", 279, {
    foodType: "veg",
    description:
      "Grilled cottage cheese with fresh veggies, french fries and pesto cheesy sauce.",
    preparationTime: 18,
    tags: ["food", "sizzlers", "cottage cheese"],
  }),
  buildItem("aroma-sizzler-spicy-chicken", "Spicy Chicken Sizzler", "food", 299, {
    foodType: "non-veg",
    description:
      "Spicy roasted chicken on flavoured rice served with grilled veggies, fries and exotic spicy sauces.",
    preparationTime: 18,
    tags: ["food", "sizzlers", "chicken sizzler"],
  }),
  buildItem("aroma-sizzler-cajun-chicken", "Cajun Chicken Sizzler", "food", 299, {
    foodType: "non-veg",
    description: "Cajun spiced sizzling chicken fillet with herb rice and grilled vegetables.",
    preparationTime: 18,
    tags: ["food", "sizzlers", "cajun chicken"],
  }),
  buildItem("aroma-sizzler-pink-pepper", "Pink Pepper Sizzler", "food", 299, {
    foodType: "non-veg",
    description:
      "Mashed potato mixed with pepper, parmesan cheese & Italian herbs on flavoured rice with french fries and brown sauce.",
    preparationTime: 18,
    tags: ["food", "sizzlers", "pink pepper"],
  }),
  buildItem("aroma-sizzler-trio", "Trio Sizzler", "food", 299, {
    foodType: "non-veg",
    description: "Triple-protein signature sizzler served piping hot with fries & veggies.",
    preparationTime: 20,
    tags: ["food", "sizzlers", "trio"],
  }),
  buildItem("aroma-seafood-apollo-fish", "Apollo Fish", "food", 279, {
    foodType: "non-veg",
    description: "Tender boneless fish tossed in signature spiced Apollo glaze.",
    preparationTime: 15,
    tags: ["food", "seafood", "apollo fish"],
  }),
  buildItem("aroma-seafood-butter-garlic-prawns", "Butter Garlic Prawns", "food", 299, {
    foodType: "non-veg",
    description: "Juicy prawns pan-seared in rich garlic butter & herbs.",
    preparationTime: 15,
    tags: ["food", "seafood", "prawns"],
  }),

  // ==========================================================
  // FOOD - SANDWICHES
  // ==========================================================
  buildItem("aroma-sandwich-veg-grill", "Veg Grill Sandwich", "food", 100, {
    foodType: "veg",
    description: "Classic toasted vegetable sandwich with green chutney.",
    preparationTime: 8,
    tags: ["food", "sandwich", "veg grill"],
  }),
  buildItem("aroma-sandwich-veg-club", "Veg Club Sandwich", "food", 129, {
    foodType: "veg",
    description: "Triple-decker fresh vegetable and cheese club sandwich.",
    preparationTime: 10,
    tags: ["food", "sandwich", "club"],
  }),
  buildItem("aroma-sandwich-loaded-veg", "Loaded Veg Sandwich", "food", 149, {
    foodType: "veg",
    description: "Overloaded grilled veggies, sweet corn and melted cheese.",
    preparationTime: 10,
    tags: ["food", "sandwich", "loaded veg"],
  }),
  buildItem("aroma-sandwich-egg", "Egg Sandwich", "food", 149, {
    foodType: "non-veg",
    description: "Savory spiced egg and mayo grilled sandwich.",
    preparationTime: 9,
    tags: ["food", "sandwich", "egg"],
  }),
  buildItem("aroma-sandwich-peri-veg", "Peri Peri Veg Sandwich", "food", 149, {
    foodType: "veg",
    description: "Zesty peri peri spiced vegetable sandwich toasted crisp.",
    preparationTime: 9,
    tags: ["food", "sandwich", "peri peri"],
  }),
  buildItem("aroma-sandwich-paneer", "Paneer Sandwich", "food", 169, {
    foodType: "veg",
    description: "Spiced grilled paneer cubes stuffed inside toasted bread.",
    preparationTime: 10,
    tags: ["food", "sandwich", "paneer"],
  }),
  buildItem("aroma-sandwich-grill-chicken-club", "Grill Chicken Club Sandwich", "food", 169, {
    foodType: "non-veg",
    description: "Double-layer grilled chicken, lettuce and cheese club sandwich.",
    preparationTime: 11,
    tags: ["food", "sandwich", "chicken club"],
  }),
  buildItem("aroma-sandwich-chicken", "Chicken Sandwich", "food", 169, {
    foodType: "non-veg",
    description: "Tender shredded chicken tossed in creamy herbs on toasted bread.",
    preparationTime: 10,
    tags: ["food", "sandwich", "chicken"],
  }),
  buildItem("aroma-sandwich-peri-chicken", "Peri Peri Chicken Sandwich", "food", 169, {
    foodType: "non-veg",
    description: "Spicy peri peri chicken grilled inside golden toasted slices.",
    preparationTime: 10,
    tags: ["food", "sandwich", "peri peri chicken"],
  }),
  buildItem("aroma-sandwich-crispy-chicken", "Crispy Chicken Sandwich", "food", 169, {
    foodType: "non-veg",
    description: "Crunchy fried chicken tenders with cheese & lettuce.",
    preparationTime: 10,
    tags: ["food", "sandwich", "crispy chicken"],
  }),

  // ==========================================================
  // FOOD - RICE BOWLS, NOODLES & TEMPTING PASTA
  // ==========================================================
  bowlOrNoodleItem(
    "aroma-rice-fried",
    "Fried Rice",
    159,
    169,
    219,
    ["food", "rice bowls", "fried rice"],
    "Popular flavoured rice made with cooked long grain rice, chopped veggies/chicken and seasonings.",
  ),
  bowlOrNoodleItem(
    "aroma-rice-schezwan",
    "Schezwan Fried Rice",
    199,
    219,
    239,
    ["food", "rice bowls", "schezwan fried rice"],
    "Stir fried veggies/chicken, Schezwan sauce and cooked rice in high flame wok.",
  ),
  bowlOrNoodleItem(
    "aroma-rice-mexican",
    "Mexican Fried Rice",
    199,
    null,
    259,
    ["food", "rice bowls", "mexican fried rice"],
    "Cooked rice fried with bell peppers, chilli flakes and pepper powder.",
  ),
  bowlOrNoodleItem(
    "aroma-rice-aroma-spl",
    "Aroma Spl Fried Rice",
    219,
    249,
    399,
    ["food", "rice bowls", "aroma special", "fried rice"],
    "Classical fusion recipe made by tossing long grain rice in buttery sauces served with fried balls dipped in tangy sauces.",
    true,
  ),
  bowlOrNoodleItem(
    "aroma-noodles-hakka",
    "Hakka Noodles",
    139,
    139,
    209,
    ["food", "noodles", "hakka"],
    "Wok-tossed classic street-style Hakka noodles.",
  ),
  bowlOrNoodleItem(
    "aroma-noodles-soft",
    "Soft Noodles",
    139,
    139,
    209,
    ["food", "noodles", "soft noodles"],
    "Mild & flavourful soft tossed noodles with fresh julienne veggies.",
  ),
  bowlOrNoodleItem(
    "aroma-noodles-schezwan",
    "Schezwan Noodles",
    169,
    199,
    249,
    ["food", "noodles", "schezwan"],
    "Fiery red Schezwan wok-tossed noodles with crisp veggies.",
  ),
  bowlOrNoodleItem(
    "aroma-noodles-kungfu",
    "Kung-Fu Noodles",
    169,
    199,
    269,
    ["food", "noodles", "kung-fu"],
    "Chef's Kung-Fu spiced wok noodles packed with bold aromatics.",
  ),
  buildItem("aroma-pasta-alfredo", "Classic Alfredo Pasta", "food", 219, {
    foodType: "veg",
    description:
      "Reduced cream and cheesy sauce with nice aroma of garlic and celery tossed with pasta.",
    preparationTime: 14,
    tags: ["food", "pasta", "alfredo"],
    customizationGroups: [
      singleChoiceGroup("aroma-pasta-alfredo", "Choice", [
        { label: "Veg", addPrice: 0 },
        { label: "Chicken", addPrice: 30 },
      ]),
    ],
  }),
  buildItem("aroma-pasta-mac-cheese", "Mac and Cheese Pasta", "food", 249, {
    foodType: "veg",
    description:
      "Elbow macaroni with chef's special cheesy sauce and cheddar cheese.",
    preparationTime: 14,
    tags: ["food", "pasta", "mac and cheese"],
    customizationGroups: [
      singleChoiceGroup("aroma-pasta-mac-cheese", "Choice", [
        { label: "Veg", addPrice: 0 },
        { label: "Chicken", addPrice: 30 },
      ]),
    ],
  }),
  buildItem("aroma-pasta-arabbiatta", "Pasta All Arabbiatta", "food", 249, {
    foodType: "veg",
    description:
      "Pasta cooked in spicy Italian tomato sauce flavoured with garlic and dried red chilli.",
    preparationTime: 14,
    tags: ["food", "pasta", "arabbiatta"],
    customizationGroups: [
      singleChoiceGroup("aroma-pasta-arabbiatta", "Choice", [
        { label: "Veg", addPrice: 0 },
        { label: "Chicken", addPrice: 30 },
      ]),
    ],
  }),
  buildItem("aroma-pasta-pink-sauce", "Pink Sauce Pasta", "food", 279, {
    foodType: "veg",
    description: "Velvety blend of creamy Alfredo and tangy Arabbiatta sauce.",
    preparationTime: 14,
    tags: ["food", "pasta", "pink sauce"],
    customizationGroups: [
      singleChoiceGroup("aroma-pasta-pink-sauce", "Choice", [
        { label: "Veg", addPrice: 0 },
        { label: "Chicken", addPrice: 20 },
      ]),
    ],
  }),

  // ==========================================================
  // EXISTING COMPATIBILITY ITEMS (PRESERVED FOR LIVE ORDERS)
  // ==========================================================
  buildItem("drink-coke-001", "Chilled Coke", "drinks", 60, {
    description: "Refreshing chilled soft drink.",
    preparationTime: 2,
    tags: ["drinks", "cold", "coke"],
  }),
  buildItem("drink-milkshake-001", "Chocolate Milkshake", "drinks", 129, {
    description: "Rich and creamy chocolate milkshake served chilled.",
    preparationTime: 5,
    tags: ["drinks", "milkshake", "chocolate"],
  }),
  buildItem("dessert-icecream-001", "Chocolate Ice Cream", "desserts", 89, {
    description: "Creamy chocolate ice cream served as a refreshing dessert.",
    preparationTime: 2,
    tags: ["desserts", "ice cream", "chocolate"],
  }),
  buildItem("food-fries-001", "Loaded French Fries", "snacks", 99, {
    foodType: "veg",
    description: "Crispy fries served with our special Aroma Bakery sauce.",
    preparationTime: 7,
    tags: ["snacks", "fries"],
  }),
];
