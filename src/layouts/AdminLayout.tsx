// ============================================================
// SMART CAFE - ADMIN LAYOUT
// ============================================================

import { Suspense } from "react";
import { Link, Outlet } from "react-router-dom";
import { useSettings } from "../context/SettingsContext";
import { useAuth } from "../context/AuthContext";

export default function AdminLayout() {
  const { settings } = useSettings();
  const { logout } = useAuth();

  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <span className="admin-brand-icon">☕</span>

          <div>
            <strong>{settings.restaurantName}</strong>
            <small>Admin Panel</small>
          </div>
        </div>

        <nav className="admin-nav">
          <Link to="/admin">Dashboard</Link>
          <Link to="/admin/menu">Menu Management</Link>
          <Link to="/admin/orders">Orders</Link>
<Link to="/admin/orders/create">Create Manual Order</Link>
          <Link to="/admin/tables">Tables</Link>
          <Link to="/admin/reservations">Reservations</Link>
          <Link to="/admin/gaming">Gaming</Link>
          <Link to="/admin/queue">Waiting Queue</Link>
          <Link to="/admin/customers">Customers</Link>

          {/* Lucky Draw campaign and prize management */}
          <Link to="/admin/lucky-draw">Lucky Draw</Link>

          <Link to="/admin/settings">Settings</Link>

          {/* Sign out of the admin account */}
          <button
            type="button"
            className="admin-logout-button"
            onClick={() => void logout()}
          >
            Log Out
          </button>
        </nav>
      </aside>

      <main className="admin-content">
        <Suspense fallback={<div style={{ padding: "24px" }}>Loading...</div>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}