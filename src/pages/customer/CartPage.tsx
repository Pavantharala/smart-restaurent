
// ============================================================
// SMART CAFE - PREMIUM CUSTOMER CART
// ============================================================

import {
  ArrowLeft,
  ArrowRight,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  UtensilsCrossed,
} from "lucide-react";

import {
  Link,
  useSearchParams,
} from "react-router-dom";

import { useCart } from "../../context/CartContext";
import { formatCurrency } from "../../utils/formatCurrency";
import { useSettings } from "../../context/SettingsContext";

import "./CartPage.css";

export default function CartPage() {
  const { settings } = useSettings();

  const {
    items,
    itemCount,
    subtotal,
    updateQuantity,
    removeItem,
    clearCart,
  } = useCart();

  const [searchParams] = useSearchParams();

  // If present, this means the customer is adding items
  // to an existing order instead of creating a new order.
  const addToOrderId = searchParams.get("addToOrder");

  // Preserve the existing order ID while navigating.
  const menuUrl = addToOrderId
    ? `/menu?addToOrder=${encodeURIComponent(addToOrderId)}`
    : "/menu";

  const checkoutUrl = addToOrderId
    ? `/checkout?addToOrder=${encodeURIComponent(addToOrderId)}`
    : "/checkout";

  // ----------------------------------------------------------
  // EMPTY CART
  // ----------------------------------------------------------

  if (items.length === 0) {
    return (
      <main className="cart-page">
        <section className="cart-empty-state">
          <div className="cart-empty-icon">
            <ShoppingBag size={38} />
          </div>

          <span className="cart-eyebrow">
            YOUR CART
          </span>

          <h1>Your table is waiting.</h1>

          <p>
            Your cart is currently empty.
            Explore our menu and discover something delicious.
          </p>

          <Link
            to={menuUrl}
            className="cart-primary-button"
          >
            Explore Menu
            <ArrowRight size={17} />
          </Link>
        </section>
      </main>
    );
  }

  // ----------------------------------------------------------
  // CART PAGE
  // ----------------------------------------------------------

  return (
    <main className="cart-page">

      {/* PAGE HEADER */}

      <header className="cart-header">
        <div className="cart-header-content">
          <span className="cart-eyebrow">
            {settings.restaurantName.toUpperCase()} / YOUR ORDER
          </span>

          <h1>Your Shopping Cart</h1>

          <p>
            Review your selections before proceeding to checkout.
          </p>

          {addToOrderId && (
            <p>
              Adding items to existing order:{" "}
              <strong>{addToOrderId}</strong>
            </p>
          )}
        </div>

        <div className="cart-header-count">
          <ShoppingBag size={19} />

          <span>
            {itemCount} {itemCount === 1 ? "item" : "items"}
          </span>
        </div>
      </header>

      {/* BACK TO MENU */}

      <Link
        to={menuUrl}
        className="cart-back-link"
      >
        <ArrowLeft size={16} />
        Continue browsing menu
      </Link>

      {/* MAIN CART CONTENT */}

      <div className="cart-layout">

        {/* CART ITEMS */}

        <section className="cart-items-section">

          <div className="cart-section-heading">
            <div>
              <h2>Your selections</h2>
              <p>
                Your food, prepared just the way you like it.
              </p>
            </div>

            <button
              type="button"
              className="cart-clear-button"
              onClick={clearCart}
            >
              <Trash2 size={15} />
              Clear cart
            </button>
          </div>

          <div className="cart-items">

            {items.map((item) => (
              <article
                key={item.cartItemId}
                className="cart-item"
              >

                {/* PRODUCT IMAGE */}

                <div className="cart-item-image">
                  {item.image ? (
                    <img
                      src={item.image}
                      alt={item.name}
                    />
                  ) : (
                    <UtensilsCrossed size={30} />
                  )}
                </div>

                {/* PRODUCT DETAILS */}

                <div className="cart-item-info">

                  <div className="cart-item-title-row">
                    <h3>{item.name}</h3>

                    <button
                      type="button"
                      className="cart-mobile-remove"
                      onClick={() =>
                        removeItem(item.cartItemId)
                      }
                      aria-label={`Remove ${item.name}`}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>

                  <p className="cart-base-price">
                    Base price: {formatCurrency(item.basePrice)}
                  </p>

                  {/* CUSTOMIZATIONS */}

                  {item.customizations.length > 0 && (
                    <div className="cart-item-customizations">
                      <strong>Selected add-ons</strong>

                      {item.customizations.map((customization) => (
                        <div
                          key={customization.id}
                          className="cart-customization"
                        >
                          <span>{customization.name}</span>

                          <span>
                            +{formatCurrency(customization.price ?? 0)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="cart-item-price">
                    {formatCurrency(item.unitPrice)}
                    <span> / item</span>
                  </div>

                  {/* SPECIAL INSTRUCTIONS */}

                  {item.specialInstructions && (
                    <div className="cart-special-instructions">
                      <strong>Kitchen note:</strong>{" "}
                      {item.specialInstructions}
                    </div>
                  )}

                  {/* QUANTITY */}

                  <div className="cart-item-bottom">

                    <div className="cart-quantity-control">
                      <button
                        type="button"
                        onClick={() =>
                          updateQuantity(
                            item.cartItemId,
                            item.quantity - 1,
                          )
                        }
                        aria-label={`Decrease ${item.name}`}
                      >
                        <Minus size={15} />
                      </button>

                      <span>{item.quantity}</span>

                      <button
                        type="button"
                        onClick={() =>
                          updateQuantity(
                            item.cartItemId,
                            item.quantity + 1,
                          )
                        }
                        aria-label={`Increase ${item.name}`}
                      >
                        <Plus size={15} />
                      </button>
                    </div>

                    <strong className="cart-item-total-mobile">
                      {formatCurrency(
                        item.unitPrice * item.quantity,
                      )}
                    </strong>

                  </div>
                </div>

                {/* ITEM TOTAL */}

                <div className="cart-item-right">

                  <strong>
                    {formatCurrency(
                      item.unitPrice * item.quantity,
                    )}
                  </strong>

                  <button
                    type="button"
                    className="remove-item-button"
                    onClick={() =>
                      removeItem(item.cartItemId)
                    }
                    aria-label={`Remove ${item.name}`}
                  >
                    <Trash2 size={17} />
                    Remove
                  </button>

                </div>

              </article>
            ))}

          </div>

          {/* CONTINUE SHOPPING */}

          <Link
            to={menuUrl}
            className="cart-continue-button"
          >
            <ArrowLeft size={16} />
            Add more delicious items
          </Link>

        </section>

        {/* ORDER SUMMARY */}

        <aside className="cart-summary">

          <div className="cart-summary-heading">
            <span>YOUR BILL</span>
            <h2>Order Summary</h2>
          </div>

          <div className="cart-summary-item-count">
            <span>Items in your cart</span>
            <strong>{itemCount}</strong>
          </div>

          <div className="cart-summary-divider" />

          <div className="cart-summary-row">
            <span>Subtotal</span>

            <strong>
              {formatCurrency(subtotal)}
            </strong>
          </div>

          <div className="cart-summary-row">
            <span>Tax</span>

            <span className="cart-tax-note">
              Calculated at checkout
            </span>
          </div>

          <div className="cart-summary-divider" />

          <div className="cart-summary-total">
            <span>Cart total</span>

            <strong>
              {formatCurrency(subtotal)}
            </strong>
          </div>

          <p className="cart-summary-note">
            Final amount including applicable tax will be shown
            during checkout.
          </p>

          <Link
            to={checkoutUrl}
            className="cart-checkout-button"
          >
            Proceed to Checkout
            <ArrowRight size={18} />
          </Link>

          <div className="cart-secure-note">
            <span>✓</span>
            Review your order before placing it
          </div>

        </aside>

      </div>

    </main>
  );
}
