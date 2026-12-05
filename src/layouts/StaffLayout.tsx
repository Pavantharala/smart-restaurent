// ============================================================
// SMART CAFE - STAFF LAYOUT
// ============================================================

import { Suspense } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useSettings } from "../context/SettingsContext";
import { useAuth } from "../context/AuthContext";

export default function StaffLayout() {
  const { settings } = useSettings();
  const { logout } = useAuth();

  const getNavClass = ({ isActive }: { isActive: boolean }) =>
    `staff-nav-link${isActive ? " active" : ""}`;

  return (
    <div className="staff-layout">
      {/* STAFF HEADER */}
      <header className="staff-header">
        <div className="staff-brand">
          <span>☕</span>

          <div>
            <strong>{settings.restaurantName}</strong>
            <small>Staff Panel</small>
          </div>
        </div>

        {/* STAFF NAVIGATION */}
        <nav className="staff-nav">
          <NavLink to="/staff" end className={getNavClass}>
            Dashboard
          </NavLink>
          <NavLink to="/staff/orders" className={getNavClass}>Orders</NavLink>

          <NavLink
          to="/staff/pos"
          className={getNavClass}
          >
            POS Billing
          </NavLink>

          <NavLink
          to="/staff/orders/create"
          className={getNavClass}
          >
            Create Order
          </NavLink>



          <NavLink to="/staff/tables" className={getNavClass}>
            Tables
          </NavLink>

          <NavLink to="/staff/queue" className={getNavClass}>
            Queue
          </NavLink>

          <NavLink to="/staff/reservations" className={getNavClass}>
            Reservations
          </NavLink>

          <NavLink to="/staff/history" className={getNavClass}>
            History
          </NavLink>

          {/* Sign out of the staff account */}
          <button
            type="button"
            className="staff-logout-button"
            onClick={() => void logout()}
          >
            Log Out
          </button>
        </nav>
      </header>

      {/* STAFF PAGE CONTENT */}
      <main className="staff-content">
        <Suspense fallback={<div style={{ padding: "24px" }}>Loading...</div>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
