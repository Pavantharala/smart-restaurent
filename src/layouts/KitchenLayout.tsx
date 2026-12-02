import { Suspense } from "react";
import { Outlet } from "react-router-dom";
import { useSettings } from "../context/SettingsContext";
import { useAuth } from "../context/AuthContext";

export default function KitchenLayout() {
  const { settings } = useSettings();
  const { logout } = useAuth();

  return (
    <div className="staff-layout">
      <header className="staff-header">
        <div className="staff-brand">
          <span>🍳</span>
          <div>
            <strong>{settings.restaurantName}</strong>
            <small>Kitchen Panel</small>
          </div>
        </div>

        <nav className="staff-nav">
          <button
            type="button"
            className="staff-logout-button"
            onClick={() => void logout()}
          >
            Log Out
          </button>
        </nav>
      </header>

      <main className="staff-content">
        <Suspense fallback={<div style={{ padding: "24px" }}>Loading...</div>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}