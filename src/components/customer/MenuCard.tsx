// SMART RESTAURANT - CUSTOMER MENU CARD
// ============================================================
// Displays a menu item, its customization options and quantity
// controls. The selected quantity is added to the customer cart.
// PHASE 36 - PRESERVE ORIGINAL ORDER ID WHEN ORDERING MORE
// ============================================================

import {
  Check,
  Minus,
  Plus,
  X,
} from "lucide-react";

import { useEffect, useRef, useState } from "react";
import {
  Link,
  useSearchParams,
} from "react-router-dom";

import type {
  MenuCustomization,
  MenuItem,
} from "../../types/Menu";
import {
  buildOrderMoreUrl,
  readReplacementParams,
} from "../../utils/addToOrderUrl";

import { useCart } from "../../context/CartContext";
import { useInventory } from "../../context/InventoryContext";
import { useSettings } from "../../context/SettingsContext";
import { getStoreAvailabilityStatus } from "../../utils/storeHours";
import { supportsFoodTypeCategory } from "../../data/categories";
import { formatCurrency } from "../../utils/formatCurrency";
import { resolveMenuItemImage } from "../../utils/menuImages";

interface MenuCardProps {
  item: MenuItem;
}

export default function MenuCard({ item }: MenuCardProps) {
  const { addItem, updateQuantity, items: cartItems } = useCart();
  const { getInventoryForItem } = useInventory();
  const { settings } = useSettings();
  const storeAvailability = getStoreAvailabilityStatus(settings);

  const inventoryEntry = getInventoryForItem(item.id);
  const isTracked = Boolean(inventoryEntry?.trackInventory);
  const totalStockLeft = isTracked
    ? Math.max(0, inventoryEntry?.stockQuantity ?? 0)
    : null;
  const qtyAlreadyInCart = cartItems.reduce(
    (sum, entry) =>
      entry.menuItemId === item.id ? sum + entry.quantity : sum,
    0,
  );
  const remainingAddableStock =
    totalStockLeft !== null
      ? Math.max(0, totalStockLeft - qtyAlreadyInCart)
      : null;
  const isOutOfStock = totalStockLeft !== null && totalStockLeft <= 0;
  const isLowStock =
    isTracked &&
    totalStockLeft !== null &&
    totalStockLeft > 0 &&
    totalStockLeft <= (inventoryEntry?.lowStockThreshold ?? 5);
  const canOrderItem = item.isAvailable && !isOutOfStock && storeAvailability.isOpen;

  // Read the existing order ID and replacement parameters from the menu URL.
  const [searchParams] = useSearchParams();
  const replacementParams = readReplacementParams(searchParams);

  // Preserve the order ID and replacement metadata when opening product details.
  const productDetailsUrl = buildOrderMoreUrl(
    `/menu/${item.id}`,
    replacementParams,
  );

  // Selected customization options for each group.
  const [selectedOptions, setSelectedOptions] =
    useState<Record<string, string[]>>({});

  const [validationError, setValidationError] = useState("");

  // Quantity selected before adding this item to the cart.
  const [quantity, setQuantity] = useState(1);
  const [justAdded, setJustAdded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const addedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (addedTimerRef.current !== null) {
        window.clearTimeout(addedTimerRef.current);
      }
    };
  }, []);

  const showAddedFeedback = () => {
    setJustAdded(true);

    if (addedTimerRef.current !== null) {
      window.clearTimeout(addedTimerRef.current);
    }

    addedTimerRef.current = window.setTimeout(() => {
      setJustAdded(false);
    }, 1800);
  };

  const customizationGroups = item.customizationGroups ?? [];

  // Swiggy-style live cart stepper: increment adds 1 more unit, decrement removes/reduces from cart.
  function handleDecreaseFromCart() {
    const matchingEntries = cartItems.filter(
      (entry) => entry.menuItemId === item.id,
    );
    const targetEntry = matchingEntries[matchingEntries.length - 1];
    if (!targetEntry) {
      return;
    }
    updateQuantity(targetEntry.cartItemId, targetEntry.quantity - 1);
    if (targetEntry.quantity <= 1) {
      setQuantity(1);
    }
  }

  function handleIncreaseInCart() {
    if (!canOrderItem || remainingAddableStock === 0) {
      return;
    }
    setQuantity(1);
    handleAddToCart();
  }

  // Handle customization option selection.
  function handleOptionChange(
    groupId: string,
    optionId: string,
    selectionType: "single" | "multiple",
    checked: boolean,
    maxSelections?: number,
  ) {
    setValidationError("");

    setSelectedOptions((current) => {
      const currentSelections = current[groupId] ?? [];

      if (selectionType === "single") {
        return {
          ...current,
          [groupId]: checked ? [optionId] : [],
        };
      }

      if (!checked) {
        return {
          ...current,
          [groupId]: currentSelections.filter(
            (id) => id !== optionId,
          ),
        };
      }

      if (currentSelections.includes(optionId)) {
        return current;
      }

      if (
        maxSelections !== undefined &&
        currentSelections.length >= maxSelections
      ) {
        return current;
      }

      return {
        ...current,
        [groupId]: [...currentSelections, optionId],
      };
    });
  }

  // Calculate the price of selected customization options.
  const selectedCustomizationTotal = customizationGroups.reduce(
    (groupTotal, group) => {
      const selectedIds = selectedOptions[group.id] ?? [];

      const optionsTotal = group.options.reduce(
        (total, option) => {
          if (
            selectedIds.includes(option.id) &&
            option.isAvailable !== false
          ) {
            return total + option.price;
          }

          return total;
        },
        0,
      );

      return groupTotal + optionsTotal;
    },
    0,
  );

  // Validate customizations and add the selected quantity.
  function handleAddToCart() {
    setValidationError("");

    if (!canOrderItem) {
      setValidationError("This item is currently out of stock.");
      return;
    }

    if (
      remainingAddableStock !== null &&
      quantity > remainingAddableStock
    ) {
      setValidationError(
        remainingAddableStock <= 0
          ? `Maximum available stock (${totalStockLeft}) is already in your cart.`
          : `Only ${remainingAddableStock} more ${inventoryEntry?.unit || "unit(s)"} available to add.`,
      );
      return;
    }

    // Ordinary items do not need customization validation.
    if (customizationGroups.length === 0) {
      addItem(item, quantity);
      showAddedFeedback();
      return;
    }

    // Check every customization group.
    for (const group of customizationGroups) {
      const selectedIds = selectedOptions[group.id] ?? [];

      const minSelections =
        group.minSelections ?? (group.required ? 1 : 0);

      const maxSelections = group.maxSelections;

      if (selectedIds.length < minSelections) {
        setValidationError(
          `Please select at least ${minSelections} option(s) for ${group.name}.`,
        );
        return;
      }

      if (
        maxSelections !== undefined &&
        selectedIds.length > maxSelections
      ) {
        setValidationError(
          `Select no more than ${maxSelections} option(s) for ${group.name}.`,
        );
        return;
      }

      const unavailableSelection = group.options.some(
        (option) =>
          selectedIds.includes(option.id) &&
          option.isAvailable === false,
      );

      if (unavailableSelection) {
        setValidationError(
          `One or more selected options in ${group.name} are unavailable.`,
        );
        return;
      }
    }

    // Convert grouped options into the existing cart format.
    const cartCustomizations: MenuCustomization[] =
      customizationGroups.flatMap((group) => {
        const selectedIds = selectedOptions[group.id] ?? [];

        return group.options
          .filter(
            (option) =>
              selectedIds.includes(option.id) &&
              option.isAvailable !== false,
          )
          .map((option) => ({
            id: `${group.id}::${option.id}`,
            name: `${group.name}: ${option.name}`,
            price: option.price,
          }));
      });

    // Add the selected quantity with its customization prices.
    addItem(item, quantity, cartCustomizations);

    // Reset validation and show confirmation while preserving chosen quantity.
    setSelectedOptions({});
    setValidationError("");
    showAddedFeedback();
  }

  const supportsFoodType = supportsFoodTypeCategory(item.category);
  const resolvedImage = resolveMenuItemImage(item);
  const isTodaysSpecial =
    item.isTodaysSpecial === true || item.category === "specials";

  return (
    <article className="menu-card">
      {/* PRODUCT IMAGE */}
      <Link
        to={productDetailsUrl}
        className="menu-card-image-link"
      >
        <div className="menu-card-image">
          {resolvedImage && !imageFailed ? (
            <img
              src={resolvedImage}
              alt={item.name}
              loading="lazy"
              onError={() => setImageFailed(true)}
            />
          ) : (
            <div className="menu-card-image-placeholder">
              🍽️
            </div>
          )}
        </div>
      </Link>

      {/* PRODUCT INFORMATION */}
      <div className="menu-card-content">
        <div className="menu-card-top">
          <Link
            to={productDetailsUrl}
            className="menu-card-title-link"
          >
            <h3>{item.name}</h3>
          </Link>

          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
            {isTodaysSpecial && (
              <span
                className="availability available"
                style={{ background: "#fef3c7", color: "#92400e" }}
              >
                ★ Today&apos;s Special
              </span>
            )}
            {!item.isAvailable ? (
              <span className="availability unavailable">
                <X size={14} />
                Unavailable
              </span>
            ) : isOutOfStock ? (
              <span className="availability unavailable">
                <X size={14} />
                Out of Stock
              </span>
            ) : (
              <span className="availability available">
                <Check size={14} />
                {isLowStock ? `Only ${totalStockLeft} left` : "Available"}
              </span>
            )}
          </div>
        </div>

        <p className="menu-card-description">
          {item.description?.trim() || "Freshly prepared at Aroma Bakery."}
        </p>

        {supportsFoodType && item.foodType && (
          <div className="menu-card-food-type">
            {item.foodType === "veg" ? (
              <span className="menu-food-type veg">
                🟢 Veg
              </span>
            ) : (
              <span className="menu-food-type non-veg">
                🔴 Non-Veg
              </span>
            )}
          </div>
        )}

        {/* GROUPED CUSTOMIZATIONS */}
        {item.isAvailable && customizationGroups.length > 0 && (
          <div className="menu-customization-section">
            <h4>Customize your item</h4>

            {customizationGroups.map((group) => {
              const selectedIds = selectedOptions[group.id] ?? [];

              const minSelections =
                group.minSelections ?? (group.required ? 1 : 0);

              const maxReached =
                group.selectionType === "multiple" &&
                group.maxSelections !== undefined &&
                selectedIds.length >= group.maxSelections;

              const inputType =
                group.selectionType === "single"
                  ? "radio"
                  : "checkbox";

              return (
                <fieldset
                  key={group.id}
                  className="menu-customization-group"
                >
                  <legend>
                    {group.name}

                    {group.required && <span> (Required)</span>}

                    {group.selectionType === "multiple" && (
                      <span>
                        {" "}
                        — Select{" "}
                        {minSelections > 0
                          ? `at least ${minSelections}`
                          : "any"}
                        {group.maxSelections !== undefined
                          ? `, up to ${group.maxSelections}`
                          : ""}
                      </span>
                    )}
                  </legend>

                  {group.options.map((option) => {
                    const isSelected =
                      selectedIds.includes(option.id);

                    const isUnavailable =
                      option.isAvailable === false;

                    const isBlockedByMaximum =
                      maxReached && !isSelected;

                    return (
                      <label
                        key={option.id}
                        className="menu-customization-option"
                      >
                        <input
                          type={inputType}
                          name={`customization-${item.id}-${group.id}`}
                          checked={isSelected}
                          disabled={
                            isUnavailable || isBlockedByMaximum
                          }
                          onChange={(event) =>
                            handleOptionChange(
                              group.id,
                              option.id,
                              group.selectionType,
                              event.target.checked,
                              group.maxSelections,
                            )
                          }
                        />

                        <span>{option.name}</span>

                        {option.price > 0 && (
                          <span>
                            {" "}
                            +{formatCurrency(option.price)}
                          </span>
                        )}

                        {isUnavailable && (
                          <span> (Unavailable)</span>
                        )}
                      </label>
                    );
                  })}
                </fieldset>
              );
            })}

            {selectedCustomizationTotal > 0 && (
              <p className="menu-customization-total">
                Add-ons:{" "}
                {formatCurrency(selectedCustomizationTotal)}
              </p>
            )}

            {validationError && (
              <p className="menu-customization-error" role="alert">
                {validationError}
              </p>
            )}
          </div>
        )}

        {/* PRICE AND QUANTITY CONTROLS */}
        <div className="menu-card-bottom">
            <div className="menu-card-price">
            <span>{formatCurrency(item.price)}</span>

            {item.originalPrice &&
              item.originalPrice > item.price && (
                <>
                  {" "}
                  <span className="menu-card-original-price">
                    {formatCurrency(item.originalPrice)}
                  </span>
                </>
              )}

            {selectedCustomizationTotal > 0 && (
              <span className="menu-customized-price">
                <br />
                Total:{" "}
                {formatCurrency(
                  item.price + selectedCustomizationTotal,
                )}
              </span>
            )}
          </div>

          <div className="menu-card-actions menu-card-actions--swiggy">
            {qtyAlreadyInCart > 0 && canOrderItem ? (
              <div
                className="menu-swiggy-stepper"
                aria-label={`Quantity in cart for ${item.name}`}
              >
                <button
                  type="button"
                  className="menu-swiggy-stepper-btn"
                  aria-label={`Decrease quantity for ${item.name}`}
                  onClick={handleDecreaseFromCart}
                >
                  <Minus size={16} />
                </button>

                <span className="menu-swiggy-stepper-count" aria-live="polite">
                  {justAdded ? `${qtyAlreadyInCart}` : qtyAlreadyInCart}
                </span>

                <button
                  type="button"
                  className="menu-swiggy-stepper-btn"
                  aria-label={`Increase quantity for ${item.name}`}
                  onClick={handleIncreaseInCart}
                  disabled={!canOrderItem || remainingAddableStock === 0}
                >
                  <Plus size={16} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                className={`menu-swiggy-add-btn${justAdded ? " is-added" : ""}`}
                onClick={handleAddToCart}
                disabled={!canOrderItem || remainingAddableStock === 0}
              >
                {justAdded ? (
                  <>
                    <Check size={16} />
                    ADDED
                  </>
                ) : !storeAvailability.isOpen ? (
                  "CLOSED"
                ) : !item.isAvailable ? (
                  "UNAVAILABLE"
                ) : isOutOfStock ? (
                  "OUT OF STOCK"
                ) : remainingAddableStock === 0 ? (
                  "MAX IN CART"
                ) : (
                  <>
                    ADD
                    <Plus size={15} />
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}