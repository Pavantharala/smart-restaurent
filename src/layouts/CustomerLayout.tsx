//
// SMART CAFE - CUSTOMER LAYOUT
// Shared header, navigation, page content and footer.
//

import { useState } from "react";
import {
  Link,
  Outlet,
  useNavigate,
} from "react-router-dom";

import { useSettings } from "../context/SettingsContext";
import { useAuth } from "../context/AuthContext";

export default function CustomerLayout() {
  const { settings } = useSettings();
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [logoutError, setLogoutError] = useState("");

  // Sign out the current user and return to the login page.
  async function handleLogout() {
    setLogoutError("");

    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (error) {
      console.error("Logout failed:", error);
      setLogoutError("Logout failed. Please try again.");
    }
  }

  return (
    <div className="customer-layout">
      <header className="customer-header">
        <Link to="/" className="customer-brand">
          <span className="customer-brand-icon">SC</span>

          <div>
            <strong>Smart Cafe</strong>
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

          {user ? (
            <button
              type="button"
              className="customer-logout"
              onClick={handleLogout}
            >
              Logout
            </button>
          ) : (
            <Link to="/login">Login</Link>
          )}
        </nav>
      </header>

      {logoutError && (
        <p className="login-error" role="alert">
          {logoutError}
        </p>
      )}

      <main className="customer-content">
        <Outlet />
      </main>

      <footer className="customer-footer">
        <p>Copyright 2026 Smart Cafe</p>
        <p>Eat | Play | Enjoy</p>
      </footer>
    </div>
  );
}