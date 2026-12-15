import { Suspense } from "react";
import { ChefHat, LogOut } from "lucide-react";
import { Outlet } from "react-router-dom";
import { useSettings } from "../context/SettingsContext";
import { useAuth } from "../context/AuthContext";
import OperationsNotificationCenter from "../components/operations/OperationsNotificationCenter";

export default function KitchenLayout() {
  const { settings } = useSettings();
  const { logout } = useAuth();

  return (
    <div className="staff-layout">
      <header className="kitchen-shell-header">
        <div className="kitchen-shell-brand">
          <span className="kitchen-shell-emblem" aria-hidden="true">
            <ChefHat size={20} />
          </span>
          <div>
            <strong>{settings.restaurantName}</strong>
            <small>Kitchen Display Panel</small>
          </div>
        </div>

        <nav className="kitchen-shell-actions">
          <OperationsNotificationCenter surface="kitchen" />

          <button
            type="button"
            className="kitchen-shell-logout"
            onClick={() => void logout()}
          >
            <LogOut
              size={14}
              style={{
                display: "inline",
                marginRight: "5px",
                verticalAlign: "-2px",
              }}
            />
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
