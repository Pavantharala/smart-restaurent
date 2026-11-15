// SMART CAFE - CUSTOMER PRODUCT DETAILS
// Shared premium product page for every menu category.
// Existing cart, customization, pricing and order logic preserved.

import {
  ArrowLeft,
  Check,
  Clock3,
  Minus,
  Plus,
  ShoppingCart,
  UtensilsCrossed,
  X,
} from "lucide-react";

import { useEffect, useState } from "react";

import {
  Link,
  useParams,
  useSearchParams,
} from "react-router-dom";

import { useMenu } from "../../context/MenuContext";
import { useCart } from "../../context/CartContext";
import { formatCurrency } from "../../utils/formatCurrency";
import { useSettings } from "../../context/SettingsContext";

import type { MenuCustomization } from "../../types/Menu";

import "./ProductDetailsPage.css";

export default function ProductDetailsPage() {
  const { settings } = useSettings();
  const { itemId } = useParams<{ itemId: string }>();

  const [searchParams] = useSearchParams();
  const addToOrderId = searchParams.get("addToOrder");

  const menuUrl = addToOrderId
    ? `/menu?addToOrder=${encodeURIComponent(addToOrderId)}`
    : "/menu";

  const cartUrl = addToOrderId
    ? `/cart?addToOrder=${encodeURIComponent(addToOrderId)}`
    : "/cart";

  const { menuItems } = useMenu();
  const { addItem } = useCart();

  const [quantity, setQuantity] = useState(1);

  const [
    selectedCustomizations,
    setSelectedCustomizations,
  ] = useState<MenuCustomization[]>([]);

  const [
    specialInstructions,
    setSpecialInstructions,
  ] = useState("");

  const [imageFailed, setImageFailed] = useState(false);

  const product = menuItems.find(
    (menuItem) => menuItem.id === itemId,
  );

  const image = product?.image || "";

  // Reset image fallback when navigating to another product.
  useEffect(() => {
    setImageFailed(false);
  }, [image]);

  if (!product) {
    return (
      <main className="product-details-page">
        <div className="product-details-not-found">
          <div className="product-details-not-found-icon">
            <UtensilsCrossed size={36} />
          </div>

          <h1>Menu Item Not Found</h1>

          <p>
            The menu item you are looking for does not
            exist or is no longer available.
          </p>

          <Link to={menuUrl} className="product-details-back-button">
            <ArrowLeft size={18} />
            Back to Menu
          </Link>
        </div>
      </main>
    );
  }

  const price = Number(product.price) || 0;

  const originalPrice =
    product.originalPrice &&
    product.originalPrice > price
      ? Number(product.originalPrice)
      : null;

  const supportsFoodType =
    product.category === "food" ||
    product.category === "snacks";

  const customizationTotal =
    selectedCustomizations.reduce(
      (total, customization) =>
        total + (customization.price ?? 0),
      0,
    );

  const unitPrice = price + customizationTotal;
  const total = unitPrice * quantity;

  function isCustomizationSelected(
    customizationId: string,
  ) {
    return selectedCustomizations.some(
      (customization) =>
        customization.id === customizationId,
    );
  }

  function toggleCustomization(
    customization: MenuCustomization,
  ) {
    setSelectedCustomizations((current) => {
      const alreadySelected = current.some(
        (selected) =>
          selected.id === customization.id,
      );

      if (alreadySelected) {
        return current.filter(
          (selected) =>
            selected.id !== customization.id,
        );
      }

      return [...current, customization];
    });
  }

  function increaseQuantity() {
    setQuantity((current) => current + 1);
  }

  function decreaseQuantity() {
    setQuantity((current) =>
      Math.max(1, current - 1),
    );
  }

  function handleAddToCart() {
    if (!product || !product.isAvailable) {
      return;
    }

    addItem(
      product,
      quantity,
      selectedCustomizations,
      specialInstructions,
    );

    window.alert(`${product.name} added to cart.`);
  }

  return (
    <main className="page-container product-details-page">
      {/* Top navigation */}
      <div className="product-details-topbar">
        <Link to={menuUrl} className="product-details-back-button">
          <ArrowLeft size={18} />
          <span>Back to Menu</span>
        </Link>

        <span className="product-details-topbar-label">
          SMART CAFE
        </span>
      </div>

      {/* Existing order information */}
      {addToOrderId && (
        <div className="product-details-order-notice">
          <ShoppingCart size={17} />
          <span>
            Adding to existing order:{" "}
            <strong>{addToOrderId}</strong>
          </span>
        </div>
      )}

      <section className="product-details-container">
        {/* Product image */}
        <div className="product-details-image-section">
          <div className="product-details-image-frame">
            {image && !imageFailed ? (
              <img
                src={image}
                alt={product.name}
                className="product-details-image"
                onError={() => setImageFailed(true)}
              />
            ) : (
              <div className="product-details-image-placeholder">
                <div className="product-details-placeholder-icon">
                  <UtensilsCrossed size={54} strokeWidth={1.3} />
                </div>

                <span className="product-details-placeholder-name">
                  {product.name}
                </span>

                <span className="product-details-placeholder-caption">
                  Freshly prepared at {settings.restaurantName}
                </span>
              </div>
            )}

            <div className="product-details-image-caption">
              <span>SMART CAFE</span>
              <span>MADE WITH CARE</span>
            </div>
          </div>
        </div>

        {/* Product information */}
        <div className="product-details-info">
          <div className="product-details-labels">
            <span className="product-details-category">
              {product.category}
            </span>

            {supportsFoodType && product.foodType && (
              <span
                className={`product-details-food-type ${
                  product.foodType === "veg"
                    ? "veg"
                    : "non-veg"
                }`}
              >
                <span className="product-details-food-dot" />
                {product.foodType === "veg"
                  ? "Vegetarian"
                  : "Non-Vegetarian"}
              </span>
            )}
          </div>

          <h1 className="product-details-title">
            {product.name}
          </h1>

          <p className="product-details-description">
            {product.description ||
              `A delicious item prepared fresh for you at ${settings.restaurantName}.`}
          </p>

          {product.details && (
            <p className="product-details-full-description">
              {product.details}
            </p>
          )}

          {/* Availability */}
          {product.isAvailable ? (
            <div className="product-details-availability available">
              <Check size={16} />
              <span>Currently Available</span>
            </div>
          ) : (
            <div className="product-details-availability unavailable">
              <X size={16} />
              <span>Currently Unavailable</span>
            </div>
          )}

          {/* Price */}
          <div className="product-details-price-row">
            <div className="product-details-price">
              {formatCurrency(price)}
            </div>

            {originalPrice !== null && (
              <span className="product-details-original-price">
                {formatCurrency(originalPrice)}
              </span>
            )}
          </div>

          {/* Preparation time */}
          {product.preparationTime !== undefined && (
            <div className="product-details-preparation">
              <Clock3 size={18} />

              <span>
                Preparation time:{" "}
                <strong>
                  {product.preparationTime} minutes
                </strong>
              </span>
            </div>
          )}

          {/* Product tags */}
          {product.tags && product.tags.length > 0 && (
            <div className="product-details-tags">
              {product.tags.map((tag) => (
                <span key={tag} className="product-details-tag">
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* Customizations */}
          {product.customizations &&
            product.customizations.length > 0 && (
              <div className="product-details-customizations">
                <div className="product-details-section-heading">
                  <div>
                    <span className="product-details-section-eyebrow">
                      MAKE IT YOURS
                    </span>

                    <h2>Customize Your Order</h2>

                    <p>
                      Select any extras you would like to add.
                    </p>
                  </div>
                </div>

                <div className="product-details-customization-list">
                  {product.customizations.map(
                    (customization) => {
                      const selected =
                        isCustomizationSelected(
                          customization.id,
                        );

                      return (
                        <button
                          key={customization.id}
                          type="button"
                          className={
                            selected
                              ? "product-customization selected"
                              : "product-customization"
                          }
                          onClick={() =>
                            toggleCustomization(customization)
                          }
                          aria-pressed={selected}
                        >
                          <span className="product-customization-check">
                            {selected && <Check size={15} />}
                          </span>

                          <span className="product-customization-name">
                            {customization.name}
                          </span>

                          <span className="product-customization-price">
                            {(customization.price ?? 0) > 0
                              ? `+${formatCurrency(
                                  customization.price ?? 0,
                                )}`
                              : "Included"}
                          </span>
                        </button>
                      );
                    },
                  )}
                </div>

                {customizationTotal > 0 && (
                  <div className="product-details-customization-total">
                    <span>Extra customization cost</span>

                    <strong>
                      +{formatCurrency(customizationTotal)}
                    </strong>
                  </div>
                )}
              </div>
            )}

          {/* Special instructions */}
          <div className="product-details-instructions">
            <div className="product-details-instructions-heading">
              <label htmlFor="special-instructions">
                Special Instructions
              </label>

              <span>OPTIONAL</span>
            </div>

            <textarea
              id="special-instructions"
              value={specialInstructions}
              onChange={(event) =>
                setSpecialInstructions(event.target.value)
              }
              placeholder="Example: No onions, less spicy..."
              rows={3}
              maxLength={300}
            />

            <small>
              {specialInstructions.length}/300 characters
            </small>
          </div>

          {/* Quantity */}
          <div className="product-details-quantity-section">
            <div>
              <strong>Quantity</strong>
              <span>Choose how many you need</span>
            </div>

            <div className="product-details-quantity-control">
              <button
                type="button"
                onClick={decreaseQuantity}
                aria-label="Decrease quantity"
                disabled={quantity <= 1}
              >
                <Minus size={17} />
              </button>

              <strong>{quantity}</strong>

              <button
                type="button"
                onClick={increaseQuantity}
                aria-label="Increase quantity"
              >
                <Plus size={17} />
              </button>
            </div>
          </div>

          {/* Price summary */}
          <div className="product-details-price-summary">
            <div>
              <span>Base Price</span>
              <span>{formatCurrency(price)}</span>
            </div>

            {customizationTotal > 0 && (
              <div>
                <span>Customizations</span>
                <span>
                  +{formatCurrency(customizationTotal)}
                </span>
              </div>
            )}

            {quantity > 1 && (
              <div>
                <span>Quantity</span>
                <span>{quantity}</span>
              </div>
            )}

            <div className="product-details-total">
              <span>Total Amount</span>
              <strong>{formatCurrency(total)}</strong>
            </div>
          </div>

          {/* Add to cart */}
          <button
            type="button"
            className="product-details-add-button"
            onClick={handleAddToCart}
            disabled={!product.isAvailable}
          >
            <ShoppingCart size={20} />

            {product.isAvailable
              ? "Add to Cart"
              : "Currently Unavailable"}
          </button>

          <Link
            to={cartUrl}
            className="product-details-cart-link"
          >
            View Cart
          </Link>

          <p className="product-details-footer-note">
            Freshly prepared. Served with care.
          </p>
        </div>
      </section>
    </main>
  );
}