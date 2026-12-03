
//
// SMART CAFE - CUSTOMER LAYOUT
// Shared header, navigation, page content and footer.
//

import { Suspense, useEffect } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";

import { useSettings } from "../context/SettingsContext";
import { useCart } from "../context/CartContext";
import { useTable } from "../context/TableContext";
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
  const {
    selectedTable,
    isQrTableLocked,
    isResolvingQrTable,
    scannedQrToken,
    qrMatchedTable,
    qrTableIssue,
  } = useTable();
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const restaurantName = settings.restaurantName?.trim() || "Smart Cafe";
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
          <span className="customer-brand-icon">SC</span>

          <div>
            <strong>{restaurantName}</strong>
            <small>Food | Games | Experience</small>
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

      {isQrTableLocked && selectedTable ? (
        <div className="customer-qr-bar" role="status">
          <strong>Table {selectedTable.number} Assigned</strong>
          <span>Scanned via Table QR &bull; Seats {selectedTable.capacity}</span>
        </div>
      ) : isResolvingQrTable ? (
        <div className="customer-qr-bar" role="status">
          <strong>Verifying Table QR...</strong>
          <span>Assigning your table automatically</span>
        </div>
      ) : scannedQrToken && qrTableIssue ? (
        <div className="customer-qr-bar is-warning" role="status">
          <strong>
            {qrMatchedTable
              ? `Table ${qrMatchedTable.number} (${qrTableIssue})`
              : "QR Table Unavailable"}
          </strong>
          <span>
            {qrMatchedTable
              ? `Table ${qrMatchedTable.number} is currently ${qrTableIssue}. Please contact cafe staff.`
              : "Could not verify the scanned table QR code. Please contact cafe staff."}
          </span>
        </div>
      ) : null}

      <div className="customer-content">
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
              Address: {settings.restaurantAddress?.trim() || "Smart Cafe Dine-In & Takeaway"}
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
