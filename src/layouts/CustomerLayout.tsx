
//
// SMART CAFE - CUSTOMER LAYOUT
// Shared header, navigation, page content and footer.
//

import { Suspense, useEffect } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";

import { useSettings } from "../context/SettingsContext";
import { useCart } from "../context/CartContext";
import { useOrder } from "../context/OrderContext";
import { useTakeawayQrSession } from "../utils/takeawayQrSession";
import WelcomeSplash from "../components/customer/WelcomeSplash";

import "./CustomerLayout.css";

function RouteLoader() {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        minHeight: "45vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        color: "#776b5d",
        fontSize: "14px",
      }}
    >
      Loading...
    </div>
  );
}

export default function CustomerLayout() {
  const { settings } = useSettings();
  const { itemCount } = useCart();
  const { orders } = useOrder();
  const { isTakeawayQrLocked, clearTakeawayQr } = useTakeawayQrSession();
  const { pathname } = useLocation();

  const orderNeedingItemAction = orders.find(
    (order) =>
      order.status !== "completed" &&
      order.status !== "cancelled" &&
      (order.pendingItemActionCount ?? 0) > 0,
  );

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const restaurantName = settings.restaurantName?.trim() || "Aroma Bakery";
  const openingHours =
    settings.restaurantOpeningTime && settings.restaurantClosingTime
      ? `${settings.restaurantOpeningTime} – ${settings.restaurantClosingTime}`
      : "09:00 – 22:00";

  return (
    <div className="customer-layout">
      <WelcomeSplash
        skip={pathname === "/login" || pathname === "/register"}
      />
      <header className="customer-header">
        <Link to="/" className="customer-brand">
          <span className="customer-brand-icon">AB</span>

          <div>
            <strong>{restaurantName}</strong>
            <small>Sweets &amp; Bakery | Fresh Kitchen</small>
          </div>
        </Link>

        <nav className="customer-nav" aria-label="Customer navigation">
          <Link to="/">Home</Link>
          <Link to="/menu">Menu</Link>
          <Link to="/cart" className="customer-nav-cart">
            <span>Cart</span>
            {itemCount > 0 && (
              <span className="customer-nav-badge">{itemCount}</span>
            )}
          </Link>
          <Link to="/orders">Orders</Link>
          <Link to="/reserve-table">Reserve</Link>
          <Link to="/reservations">My Reservations</Link>

          {settings.luckyDrawEnabled && (
            <Link to="/lucky-draw">Lucky Draw</Link>
          )}
        </nav>
      </header>

      <div className="customer-content">
        {isTakeawayQrLocked && pathname !== "/login" && pathname !== "/register" && (
          <div
            role="status"
            style={{
              background: "linear-gradient(90deg, #fffbeb 0%, #fef3c7 100%)",
              borderBottom: "1px solid #f59e0b",
              padding: "9px 18px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "10px",
              fontSize: "13px",
              color: "#78350f",
            }}
          >
            <span>
              <strong>Takeaway QR Mode Active:</strong> Your order is set for{" "}
              <strong>Counter Self-Pickup (Parcel)</strong>.
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              {itemCount > 0 && pathname !== "/checkout" && (
                <Link
                  to="/checkout"
                  style={{
                    padding: "5px 12px",
                    borderRadius: "8px",
                    background: "#7c2d12",
                    color: "#ffffff",
                    fontWeight: 700,
                    textDecoration: "none",
                    whiteSpace: "nowrap",
                  }}
                >
                  Takeaway Checkout ({itemCount}) →
                </Link>
              )}
              <button
                type="button"
                onClick={clearTakeawayQr}
                style={{
                  padding: "5px 10px",
                  borderRadius: "8px",
                  border: "1px solid #b45309",
                  background: "#ffffff",
                  color: "#78350f",
                  font: "inherit",
                  fontSize: "12px",
                  fontWeight: 700,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                Switch Order Type
              </button>
            </div>
          </div>
        )}
        {orderNeedingItemAction && (
          <div
            role="status"
            style={{
              background: "#fffbeb",
              borderBottom: "1px solid #f59e0b",
              padding: "10px 18px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "10px",
              fontSize: "13px",
              color: "#92400e",
            }}
          >
            <span>
              <strong>Item Unavailable Notice:</strong>{" "}
              {orderNeedingItemAction.pendingItemActionCount} item(s) on Order #
              {orderNeedingItemAction.id} became unavailable. Your bill has been
              adjusted — review and continue or add a replacement.
            </span>
            <Link
              to={`/orders/${encodeURIComponent(orderNeedingItemAction.id)}`}
              style={{
                padding: "6px 12px",
                borderRadius: "8px",
                background: "#b45309",
                color: "#ffffff",
                fontWeight: 700,
                textDecoration: "none",
                whiteSpace: "nowrap",
              }}
            >
              Review Order →
            </Link>
          </div>
        )}
        <Suspense fallback={<RouteLoader />}>
          <Outlet />
        </Suspense>
      </div>

      <footer className="customer-footer">
        <div className="customer-footer-grid">
          <div className="customer-footer-brand">
            <strong>{restaurantName}</strong>
            <p>
              Freshly prepared food, comfortable table reservations, waiting lounge
              tracking, and in-cafe games — all in one place.
            </p>
          </div>

          <div className="customer-footer-col">
            <h3>Visit &amp; Contact</h3>
            <p>
              Hours: {openingHours}
            </p>
            <p>
              Phone: {settings.restaurantPhone?.trim() || "Available at counter"}
            </p>
            <p>
              Address: {settings.restaurantAddress?.trim() || "# 3-1-778, Opp: Court, Vavilalapally, Karimnagar"}
            </p>
          </div>

          <div className="customer-footer-col">
            <h3>Explore</h3>
            <div className="customer-footer-links">
              <Link to="/menu">Menu</Link>
              <Link to="/reserve-table">Reserve a Table</Link>
              <Link to="/orders">My Orders</Link>
              <Link to="/reservations">My Reservations</Link>
              <Link to="/games">Gaming Zone</Link>
              <Link to="/waiting-lounge">Waiting Lounge</Link>
            </div>
          </div>
        </div>

        <div className="customer-footer-bottom">
          <p>{`Copyright © 2026 ${restaurantName}`}</p>
          <p>Eat | Play | Enjoy</p>
        </div>
      </footer>
    </div>
  );
}
