
// SMART CAFE - CUSTOMER PRODUCT DETAILS
// Shared premium product page for every menu category.
//
// Features:
// - Product information and images
// - Product customizations
// - Quantity and special instructions
// - Add to cart
// - Related products on the Classic Chicken Burger page
// - Live cart summary
//
// Existing order and cart behavior is preserved.

import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock3,
  Minus,
  Plus,
  ShoppingCart,
  UtensilsCrossed,
  X,
} from "lucide-react";

import { useRef, useState } from "react";

import {
  Link,
  useParams,
  useSearchParams,
} from "react-router-dom";

import { useMenu } from "../../context/MenuContext";
import { useCart } from "../../context/CartContext";
import { useInventory } from "../../context/InventoryContext";
import { formatCategoryName, supportsFoodTypeCategory } from "../../data/categories";
import { formatCurrency } from "../../utils/formatCurrency";
import { resolveMenuItemImage } from "../../utils/menuImages";
import {
  buildOrderMoreUrl,
  readReplacementParams,
} from "../../utils/addToOrderUrl";
import ProductReviewsSection from "../../components/reviews/ProductReviewsSection";
import StoreClosedBanner from "../../components/customer/StoreClosedBanner";
import { useSettings } from "../../context/SettingsContext";
import { getStoreAvailabilityStatus } from "../../utils/storeHours";
import { useRoomQrSession } from "../../utils/roomQrSession";

import type {
  MenuCustomization,
  MenuItem,
} from "../../types/Menu";

import "./ProductDetailsPage.css";

export default function ProductDetailsPage() {
  const { settings } = useSettings();
  const roomSession = useRoomQrSession();
  const storeAvailability = getStoreAvailabilityStatus(settings);
  const { itemId } = useParams<{ itemId: string }>();

  const [searchParams] = useSearchParams();
  const replacementParams = readReplacementParams(searchParams);
  const addToOrderId = replacementParams.addToOrderId;

  const menuUrl = buildOrderMoreUrl("/menu", replacementParams);

  const cartUrl = buildOrderMoreUrl("/cart", replacementParams);

  const { menuItems } = useMenu();

  const {
    addItem,
    items: cartItems,
    itemCount,
    subtotal,
  } = useCart();
  const { getInventoryForItem } = useInventory();

  const [quantity, setQuantity] = useState(1);

  const [
    selectedCustomizations,
    setSelectedCustomizations,
  ] = useState<MenuCustomization[]>([]);

  const [
    specialInstructions,
    setSpecialInstructions,
  ] = useState("");

  const [failedImageSrc, setFailedImageSrc] = useState<string | null>(null);
  const [addedToCart, setAddedToCart] = useState(false);
  const addedTimerRef = useRef<number | null>(null);

  // Find the currently selected product.
  const product = menuItems.find(
    (menuItem) => menuItem.id === itemId,
  );

  const image = product?.image || "";
  const imageFailed = Boolean(image) && failedImageSrc === image;

  // Related product IDs for the burger page.
  // Product details are taken from the current menu data.
  const relatedProductIds = [
    "food-fries-001",
    "drink-coke-001",
    "drink-milkshake-001",
    "dessert-icecream-001",
  ];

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

          <Link
            to={menuUrl}
            className="product-details-back-button"
          >
            <ArrowLeft size={18} />
            Back to Menu
          </Link>
        </div>
      </main>
    );
  }

  // Display related products only on the burger page.
  const relatedProducts: MenuItem[] =
    product.id === "food-burger-001"
      ? relatedProductIds
          .map((id) =>
            menuItems.find(
              (menuItem) => menuItem.id === id,
            ),
          )
          .filter(
            (menuItem): menuItem is MenuItem =>
              menuItem !== undefined,
          )
      : [];

  const price = Number(product.price) || 0;

  const originalPrice =
    product.originalPrice &&
    product.originalPrice > price
      ? Number(product.originalPrice)
      : null;

  const supportsFoodType = supportsFoodTypeCategory(product.category);
  const resolvedProductImage = resolveMenuItemImage(product);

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

  const productInventory = product ? getInventoryForItem(product.id) : undefined;
  const productTrackedStock =
    productInventory?.trackInventory
      ? Math.max(0, productInventory.stockQuantity)
      : null;
  const qtyAlreadyInCart = product
    ? cartItems.reduce(
        (sum, entry) =>
          entry.menuItemId === product.id ? sum + entry.quantity : sum,
        0,
      )
    : 0;
  const remainingAddableStock =
    productTrackedStock !== null
      ? Math.max(0, productTrackedStock - qtyAlreadyInCart)
      : null;
  const isOutOfStock = productTrackedStock !== null && productTrackedStock <= 0;
  const canOrderProduct =
    Boolean(product?.isAvailable) && !isOutOfStock && storeAvailability.isOpen;

  function increaseQuantity() {
    setQuantity((current) => {
      if (remainingAddableStock !== null && current >= remainingAddableStock) {
        return current;
      }
      return current + 1;
    });
  }

  function decreaseQuantity() {
    setQuantity((current) =>
      Math.max(1, current - 1),
    );
  }

  function handleAddToCart() {
    if (!product || !canOrderProduct) {
      return;
    }

    if (remainingAddableStock !== null && quantity > remainingAddableStock) {
      return;
    }

    addItem(
      product,
      quantity,
      selectedCustomizations,
      specialInstructions,
    );

    setAddedToCart(true);

    if (addedTimerRef.current !== null) {
      window.clearTimeout(addedTimerRef.current);
    }

    addedTimerRef.current = window.setTimeout(() => {
      setAddedToCart(false);
    }, 2000);
  }

  // Add one related product without removing the burger.
  function handleAddRelatedProduct(
    relatedItem: MenuItem,
  ) {
    if (!relatedItem.isAvailable) {
      return;
    }

    addItem(relatedItem, 1, [], "");
  }

  return (
    <main className="page-container product-details-page">

      {/* Top navigation */}
      <div className="product-details-topbar">
        <Link
          to={menuUrl}
          className="product-details-back-button"
        >
          <ArrowLeft size={18} />
          <span>Back to Menu</span>
        </Link>

        <span className="product-details-topbar-label">
          {(settings.restaurantName || "Smart Cafe").toUpperCase()}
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

      {!storeAvailability.isOpen && (
        <StoreClosedBanner
          restaurantName={settings.restaurantName}
          status={storeAvailability}
          roomServiceName={roomSession?.roomServiceName}
        />
      )}

      <section className="product-details-container">

        {/* Product image */}
        <div className="product-details-image-section">
          <div className="product-details-image-frame">
            {resolvedProductImage && !imageFailed ? (
              <img
                src={resolvedProductImage}
                alt={product.name}
                className="product-details-image"
                onError={() => setFailedImageSrc(resolvedProductImage)}
              />
            ) : (
              <div className="product-details-image-placeholder">
                <div className="product-details-placeholder-icon">
                  <UtensilsCrossed
                    size={54}
                    strokeWidth={1.3}
                  />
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
              <span>{settings.restaurantName.toUpperCase()}</span>
              <span>
                {formatCategoryName(product.category, settings.customCategories)}
              </span>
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
                <span
                  key={tag}
                  className="product-details-tag"
                >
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
                disabled={
                  !canOrderProduct ||
                  (remainingAddableStock !== null &&
                    quantity >= remainingAddableStock)
                }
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
            disabled={!canOrderProduct || remainingAddableStock === 0}
          >
            {addedToCart ? <Check size={20} /> : <ShoppingCart size={20} />}

            {!storeAvailability.isOpen
              ? "Restaurant Closed"
              : !product.isAvailable
                ? "Currently Unavailable"
                : isOutOfStock
                  ? "Out of Stock"
                  : remainingAddableStock === 0
                    ? "Max Available in Cart"
                    : addedToCart
                      ? "Added to Cart"
                      : "Add to Cart"}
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

      {/* Related products - Burger page only */}
      {relatedProducts.length > 0 && (
        <section className="product-related-section">

          <div className="product-related-heading">
            <span>COMPLETE YOUR MEAL</span>

            <h2>You May Also Like</h2>

            <p>
              Add something extra to enjoy with your burger.
            </p>
          </div>

          <div className="product-related-grid">
            {relatedProducts.map((relatedItem) => (
              <article
                className="product-related-card"
                key={relatedItem.id}
              >
                {relatedItem.image ? (
                  <img
                    src={relatedItem.image}
                    alt={relatedItem.name}
                    className="product-related-image"
                  />
                ) : (
                  <div className="product-related-image-placeholder">
                    <UtensilsCrossed size={32} />
                  </div>
                )}

                <div className="product-related-info">
                  <h3>{relatedItem.name}</h3>

                  <p>
                    {relatedItem.description ||
                      "Freshly prepared at Smart Cafe."}
                  </p>

                  <div className="product-related-price">
                    {formatCurrency(relatedItem.price)}
                  </div>

                  <div
                    className={
                      relatedItem.isAvailable
                        ? "product-related-availability available"
                        : "product-related-availability unavailable"
                    }
                  >
                    {relatedItem.isAvailable
                      ? "Available"
                      : "Currently Unavailable"}
                  </div>

                  <button
                    type="button"
                    className="product-related-add-button"
                    disabled={!relatedItem.isAvailable}
                    onClick={() =>
                      handleAddRelatedProduct(relatedItem)
                    }
                  >
                    <Plus size={17} />
                    Add
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Verified Customer Product Reviews */}
      <ProductReviewsSection
        scope="product"
        menuItemId={product.id}
        title={`Reviews for ${product.name}`}
        subtitle="Ratings submitted exclusively from completed verified orders."
      />

      {/* Live cart summary */}
      {itemCount > 0 && (
        <div className="product-details-cart-bar">

          <div className="product-details-cart-bar-info">
            <strong>
              {itemCount}{" "}
              {itemCount === 1 ? "item" : "items"} in your cart
            </strong>

            <span>
              View your cart and checkout
            </span>
          </div>

          <div className="product-details-cart-bar-action">
            <strong>
              {formatCurrency(subtotal)}
            </strong>

            <Link to={cartUrl}>
              View Cart
              <ArrowRight size={17} />
            </Link>
          </div>
        </div>
      )}
    </main>
  );
}
