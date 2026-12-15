
//
// SMART CAFE - CUSTOMER LAYOUT
// Shared header, navigation, page content and footer.
//

import { Suspense, useEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import {
  ArrowRight,
  BedDouble,
  ChevronDown,
  ShoppingBag,
  UtensilsCrossed,
} from "lucide-react";

import { useSettings } from "../context/SettingsContext";
import { useCart } from "../context/CartContext";
import { useOrder } from "../context/OrderContext";
import { useTable } from "../context/TableContext";
import { useRoomQrSession } from "../utils/roomQrSession";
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
  const { selectedTable, getTableById } = useTable();
  const { pathname } = useLocation();
  const roomSession = useRoomQrSession();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  const isMoreRouteActive =
    pathname === "/gallery" ||
    pathname === "/track" ||
    pathname === "/reserve-table" ||
    pathname === "/reservations" ||
    pathname === "/lucky-draw" ||
    pathname === "/waiting-lounge" ||
    pathname === "/games";

  const latestActiveOrder = orders.find(
    (order) =>
      order.status !== "completed" && order.status !== "cancelled",
  );

  const activeTableObj = latestActiveOrder?.tableId
    ? getTableById(latestActiveOrder.tableId)
    : selectedTable;
  const activeTableLabel = activeTableObj
    ? `Table ${activeTableObj.number} · Dine-In`
    : null;

  const orderNeedingItemAction = orders.find(
    (order) =>
      order.status !== "completed" &&
      order.status !== "cancelled" &&
      (order.pendingItemActionCount ?? 0) > 0,
  );

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  useEffect(() => {
    if (!moreOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        moreMenuRef.current &&
        !moreMenuRef.current.contains(event.target as Node)
      ) {
        setMoreOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMoreOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [moreOpen]);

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

      {/* TOP UTILITY BAR (Table / Room QR + Active Order Link) */}
      {(activeTableLabel || roomSession?.roomServiceName || latestActiveOrder) && (
        <div className="customer-utility-bar">
          <div className="customer-utility-left">
            {roomSession?.roomServiceName ? (
              <>
                <BedDouble size={15} />
                <span>{roomSession.roomServiceName} · Room Service</span>
              </>
            ) : activeTableLabel ? (
              <>
                <UtensilsCrossed size={15} />
                <span>{activeTableLabel}</span>
              </>
            ) : (
              <>
                <UtensilsCrossed size={15} />
                <span>{restaurantName} · Live Order</span>
              </>
            )}
          </div>

          {latestActiveOrder && (
            <Link
              to={`/orders/${encodeURIComponent(latestActiveOrder.id)}`}
              className="customer-utility-order-link"
            >
              <span>#{latestActiveOrder.id}</span>
              <ArrowRight size={14} />
            </Link>
          )}
        </div>
      )}

      <header className="customer-header">
        <div className="customer-header-top">
          <Link to="/" className="customer-brand">
            <span className="customer-brand-icon">AB</span>

            <div>
              <strong>{restaurantName}</strong>
              <small>Sweets &amp; Bakery · Fresh Kitchen</small>
            </div>
          </Link>

          <Link
            to="/cart"
            className="customer-header-bag"
            aria-label={`View Cart (${itemCount} items)`}
          >
            <ShoppingBag size={17} />
            <span className="customer-header-bag-count">{itemCount}</span>
          </Link>
        </div>

        <nav className="customer-nav" aria-label="Customer navigation">
          <Link
            to="/"
            className={pathname === "/" ? "is-active" : undefined}
            onClick={() => setMoreOpen(false)}
          >
            Home
          </Link>
          <Link
            to="/menu"
            className={pathname.startsWith("/menu") ? "is-active" : undefined}
            onClick={() => setMoreOpen(false)}
          >
            Menu
          </Link>
          <Link
            to="/cart"
            className={`customer-nav-cart${pathname === "/cart" || pathname === "/checkout" ? " is-active" : ""}`}
            onClick={() => setMoreOpen(false)}
          >
            <span>Cart</span>
            {itemCount > 0 && (
              <span className="customer-nav-badge">{itemCount}</span>
            )}
          </Link>
          <Link
            to="/orders"
            className={
              pathname.startsWith("/orders") || pathname.startsWith("/order-success")
                ? "is-active"
                : undefined
            }
            onClick={() => setMoreOpen(false)}
          >
            Orders
          </Link>

          <div className="customer-nav-more" ref={moreMenuRef}>
            <button
              type="button"
              className={`customer-nav-more-btn${isMoreRouteActive || moreOpen ? " is-active" : ""}`}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((prev) => !prev)}
            >
              <span>More</span>
              <ChevronDown
                size={14}
                className={moreOpen ? "is-rotated" : undefined}
              />
            </button>

            {moreOpen && (
              <div className="customer-nav-dropdown" role="menu">
                <Link
                  to="/track"
                  role="menuitem"
                  onClick={() => setMoreOpen(false)}
                >
                  Track Order
                </Link>
                <Link
                  to="/gallery"
                  role="menuitem"
                  onClick={() => setMoreOpen(false)}
                >
                  Gallery
                </Link>
                <Link
                  to="/reserve-table"
                  role="menuitem"
                  onClick={() => setMoreOpen(false)}
                >
                  Reserve
                </Link>
                <Link
                  to="/reservations"
                  role="menuitem"
                  onClick={() => setMoreOpen(false)}
                >
                  My Reservations
                </Link>
                <Link
                  to="/waiting-lounge"
                  role="menuitem"
                  onClick={() => setMoreOpen(false)}
                >
                  Waiting Lounge
                </Link>
                {settings.luckyDrawEnabled && (
                  <Link
                    to="/lucky-draw"
                    role="menuitem"
                    onClick={() => setMoreOpen(false)}
                  >
                    Lucky Draw
                  </Link>
                )}
              </div>
            )}
          </div>
        </nav>
      </header>

      <div className="customer-content">
        {roomSession?.disabledReason && (
          <div
            role="alert"
            style={{
              background: "#fef2f2",
              borderBottom: "1px solid #fecaca",
              padding: "8px 18px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "8px",
              fontSize: "13px",
              color: "#991b1b",
            }}
          >
            <span>
              <strong>Room QR Unavailable:</strong>{" "}
              {roomSession.disabledReason}
            </span>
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
              <Link to="/gallery">Gallery &amp; Guide</Link>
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
