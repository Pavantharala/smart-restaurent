
//
// SMART CAFE - CUSTOMER LAYOUT
// Shared header, navigation, page content and footer.
//

import { Link, Outlet } from "react-router-dom";

import { useSettings } from "../context/SettingsContext";

import "./CustomerLayout.css";

export default function CustomerLayout() {
  const { settings } = useSettings();

  return (
    <div className="customer-layout">
      <header className="customer-header">
        <Link to="/" className="customer-brand">
          <span className="customer-brand-icon">SC</span>

          <div>
            <strong>{settings.restaurantName}</strong>
            <small>Food | Games | Experience</small>
          </div>
        </Link>

        <nav className="customer-nav" aria-label="Customer navigation">
          <Link to="/">Home</Link>
          <Link to="/menu">Menu</Link>
          <Link to="/cart">Cart</Link>
          <Link to="/orders">Orders</Link>
          <Link to="/reserve-table">Reserve</Link>

          {settings.luckyDrawEnabled && (
            <Link to="/lucky-draw">Lucky Draw</Link>
          )}
        </nav>
      </header>

      <main className="customer-content">
        <Outlet />
      </main>

      <footer className="customer-footer">
        <p>Copyright 2026 {settings.restaurantName}</p>
        <p>Eat | Play | Enjoy</p>
      </footer>
    </div>
  );
}
