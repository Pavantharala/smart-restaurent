// =========================================================
// SMART CAFE - CART CONTEXT
// =========================================================
// Handles:
// - Adding menu items to cart
// - Quantity changes
// - Customizations with their prices
// - Special instructions
// - Correct subtotal calculation
// - Cart persistence using localStorage
// - Validation of incoming and saved cart data
//
// IMPORTANT:
// Cart stores a snapshot of customization prices.
// This prevents an existing cart from changing unexpectedly
// if the admin later changes a menu price.
// =========================================================

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { MenuCustomization, MenuItem } from "../types/Menu";
import { CUSTOMER_BROWSER_DATA_TTL_MS } from "../utils/browserSessionTtl";

// =========================================================
// CART ITEM
// =========================================================

export interface CartItem {
  cartItemId: string;
  menuItemId: string;
  name: string;
  basePrice: number;
  customizations: MenuCustomization[];
  specialInstructions?: string;
  unitPrice: number;
  quantity: number;
  image?: string;
}

// =========================================================
// CONTEXT TYPE
// =========================================================

interface CartContextType {
  items: CartItem[];
  itemCount: number;
  subtotal: number;

  addItem: (
    menuItem: MenuItem,
    quantity?: number,
    customizations?: MenuCustomization[],
    specialInstructions?: string,
  ) => void;

  updateQuantity: (cartItemId: string, quantity: number) => void;
  removeItem: (cartItemId: string) => void;
  clearCart: () => void;
}

// =========================================================
// STORAGE KEY
// =========================================================

const CART_STORAGE_KEY = "smart-cafe-cart";

// =========================================================
// HELPER
// =========================================================

// Calculate the total price of selected customizations.
function calculateCustomizationTotal(
  customizations: MenuCustomization[],
): number {
  return customizations.reduce(
    (total, customization) =>
      total + (customization.price ?? 0),
    0,
  );
}

// =========================================================
// CART DATA VALIDATION
// =========================================================

// Validate saved customization data.
function isValidCustomization(
  value: unknown,
): value is MenuCustomization {
  if (!value || typeof value !== "object") {
    return false;
  }

  const option = value as Record<string, unknown>;

  return (
    typeof option.id === "string" &&
    typeof option.name === "string" &&
    (
      option.price === undefined ||
      (
        typeof option.price === "number" &&
        Number.isFinite(option.price) &&
        option.price >= 0
      )
    )
  );
}

// Validate saved cart items before using them.
function isValidCartItem(value: unknown): value is CartItem {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Record<string, unknown>;

  if (
    typeof item.cartItemId !== "string" ||
    typeof item.menuItemId !== "string" ||
    typeof item.name !== "string" ||

    typeof item.basePrice !== "number" ||
    !Number.isFinite(item.basePrice) ||
    item.basePrice < 0 ||

    typeof item.unitPrice !== "number" ||
    !Number.isFinite(item.unitPrice) ||
    item.unitPrice < 0 ||

    typeof item.quantity !== "number" ||
    !Number.isInteger(item.quantity) ||
    item.quantity <= 0 ||

    !Array.isArray(item.customizations)
  ) {
    return false;
  }

  // Validate every saved customization.
  const validCustomizations = item.customizations.every(
    isValidCustomization,
  );

  if (!validCustomizations) {
    return false;
  }

  // Validate special instructions.
  if (
    item.specialInstructions !== undefined &&
    typeof item.specialInstructions !== "string"
  ) {
    return false;
  }

  // Validate product image.
  if (
    item.image !== undefined &&
    typeof item.image !== "string"
  ) {
    return false;
  }

  // Verify that the saved unit price matches its price snapshot.
  const expectedUnitPrice =
    item.basePrice +
    calculateCustomizationTotal(item.customizations);

  if (
    !Number.isFinite(expectedUnitPrice) ||
    Math.abs(item.unitPrice - expectedUnitPrice) > 0.000001
  ) {
    return false;
  }

  return true;
}

// =========================================================
// PROVIDER
// =========================================================

export function CartProvider({
  children,
}: {
  children: ReactNode;
}) {
  // Load and validate saved cart data (expires after 1 hour).
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const savedCart = localStorage.getItem(CART_STORAGE_KEY);

      if (!savedCart) {
        return [];
      }

      const parsed: unknown = JSON.parse(savedCart);

      if (
        !parsed ||
        Array.isArray(parsed) ||
        typeof parsed !== "object" ||
        !("expiresAt" in parsed) ||
        !("items" in parsed)
      ) {
        localStorage.removeItem(CART_STORAGE_KEY);
        return [];
      }

      const { expiresAt, items: storedItems } = parsed as {
        expiresAt?: unknown;
        items?: unknown;
      };

      if (
        typeof expiresAt !== "number" ||
        Date.now() > expiresAt ||
        !Array.isArray(storedItems)
      ) {
        localStorage.removeItem(CART_STORAGE_KEY);
        return [];
      }

      return storedItems.filter(isValidCartItem);
    } catch (error) {
      console.error(
        "Smart Cafe: Could not load saved cart.",
        error,
      );

      return [];
    }
  });

  // =======================================================
  // SAVE CART
  // =======================================================

  useEffect(() => {
    try {
      if (items.length === 0) {
        localStorage.removeItem(CART_STORAGE_KEY);
        return;
      }

      localStorage.setItem(
        CART_STORAGE_KEY,
        JSON.stringify({
          expiresAt: Date.now() + CUSTOMER_BROWSER_DATA_TTL_MS,
          items,
        }),
      );
    } catch (error) {
      console.error(
        "Smart Cafe: Could not save cart.",
        error,
      );
    }
  }, [items]);

  // =======================================================
  // ADD ITEM
  // =======================================================

  function addItem(
    menuItem: MenuItem,
    quantity = 1,
    customizations: MenuCustomization[] = [],
    specialInstructions = "",
  ) {
    // Validate the incoming menu item and quantity.
    if (
      !menuItem ||
      typeof menuItem.id !== "string" ||
      !menuItem.id.trim() ||
      typeof menuItem.name !== "string" ||
      !menuItem.name.trim() ||

      typeof menuItem.price !== "number" ||
      !Number.isFinite(menuItem.price) ||
      menuItem.price < 0 ||

      !Number.isInteger(quantity) ||
      quantity < 1 ||

      !Array.isArray(customizations) ||
      !customizations.every(isValidCustomization) ||

      typeof specialInstructions !== "string"
    ) {
      console.warn("Smart Cafe: Invalid cart item.");
      return;
    }

    // Calculate customization prices.
    const customizationTotal =
      calculateCustomizationTotal(customizations);

    // Calculate final price per item.
    const unitPrice = menuItem.price + customizationTotal;

    // Prevent invalid calculated prices.
    if (!Number.isFinite(unitPrice)) {
      console.warn("Smart Cafe: Invalid calculated item price.");
      return;
    }

    // Create a stable ID for this exact configuration.
    const customizationKey = customizations
      .map((item) => item.id)
      .sort()
      .join("-");

    const cartItemId = [
      menuItem.id,
      customizationKey,
      specialInstructions.trim().toLowerCase(),
    ].join("__");

    setItems((currentItems) => {
      const existingItem = currentItems.find(
        (item) => item.cartItemId === cartItemId,
      );

      if (existingItem) {
        const updatedQuantity =
          existingItem.quantity + quantity;

        // Prevent invalid quantity totals.
        if (
          !Number.isSafeInteger(updatedQuantity) ||
          updatedQuantity < 1
        ) {
          console.warn("Smart Cafe: Invalid cart quantity.");
          return currentItems;
        }

        return currentItems.map((item) =>
          item.cartItemId === cartItemId
            ? {
                ...item,
                quantity: updatedQuantity,
              }
            : item,
        );
      }

      // Create a new cart item.
      const newItem: CartItem = {
        cartItemId,
        menuItemId: menuItem.id,
        name: menuItem.name,
        basePrice: menuItem.price,

        // Save a snapshot of customization prices.
        customizations: customizations.map((customization) => ({
          ...customization,
        })),

        specialInstructions:
          specialInstructions.trim() || undefined,

        unitPrice,
        quantity,
        image: menuItem.image,
      };

      return [...currentItems, newItem];
    });
  }

  // =======================================================
  // UPDATE QUANTITY
  // =======================================================

  function updateQuantity(
    cartItemId: string,
    quantity: number,
  ) {
    if (!Number.isInteger(quantity)) {
      return;
    }

    // Quantity zero or less removes the item.
    if (quantity <= 0) {
      removeItem(cartItemId);
      return;
    }

    if (!Number.isSafeInteger(quantity)) {
      return;
    }

    setItems((currentItems) =>
      currentItems.map((item) =>
        item.cartItemId === cartItemId
          ? {
              ...item,
              quantity,
            }
          : item,
      ),
    );
  }

  // =======================================================
  // REMOVE ITEM
  // =======================================================

  function removeItem(cartItemId: string) {
    setItems((currentItems) =>
      currentItems.filter(
        (item) => item.cartItemId !== cartItemId,
      ),
    );
  }

  // =======================================================
  // CLEAR CART
  // =======================================================

  function clearCart() {
    setItems([]);
  }

  // =======================================================
  // TOTAL ITEM COUNT
  // =======================================================

  const itemCount = useMemo(() => {
    return items.reduce(
      (total, item) => total + item.quantity,
      0,
    );
  }, [items]);

  // =======================================================
  // SUBTOTAL
  // =======================================================

  const subtotal = useMemo(() => {
    return items.reduce(
      (total, item) =>
        total + item.unitPrice * item.quantity,
      0,
    );
  }, [items]);

  // =======================================================
  // CONTEXT VALUE
  // =======================================================

  const value = useMemo(
    () => ({
      items,
      itemCount,
      subtotal,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
    }),
    [items, itemCount, subtotal],
  );

  return (
    <CartContext.Provider value={value}>
      {children}
    </CartContext.Provider>
  );
}

// =========================================================
// CONTEXT
// =========================================================

const CartContext = createContext<CartContextType | undefined>(
  undefined,
);

// =========================================================
// HOOK
// =========================================================

export function useCart() {
  const context = useContext(CartContext);

  if (!context) {
    throw new Error(
      "useCart must be used inside CartProvider",
    );
  }

  return context;
}