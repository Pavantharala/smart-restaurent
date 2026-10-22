
//
// SMART CAFE - APPLICATION ROUTER
// Phase 24 - Authentication & Role-Based Access Control
//
// CUSTOMER ROUTES: Public
// STAFF ROUTES: Active staff or admin only
// ADMIN ROUTES: Active admin only
//

import type { ReactNode } from "react";

import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
} from "react-router-dom";

import { useAuth, type UserRole } from "./context/AuthContext";


// =========================================================
// LAYOUTS
// =========================================================

import CustomerLayout from "./layouts/CustomerLayout";
import StaffLayout from "./layouts/StaffLayout";
import AdminLayout from "./layouts/AdminLayout";

// =========================================================
// CUSTOMER PAGES
// =========================================================

import HomePage from "./pages/customer/HomePage";
import MenuPage from "./pages/customer/MenuPage";
import CartPage from "./pages/customer/CartPage";
import OrdersPage from "./pages/customer/OrdersPage";
import ProductDetailsPage from "./pages/customer/ProductDetailsPage";
import CheckoutPage from "./pages/customer/CheckoutPage";
import OrderSuccessPage from "./pages/customer/OrderSuccessPage";
import OrderDetailsPage from "./pages/customer/OrderDetailsPage";
import WaitingLoungePage from "./pages/customer/WaitingLoungePage";
import GamingPage from "./pages/customer/GamingPage";
import LuckyDrawPage from "./pages/customer/LuckyDrawPage";
import LoginPage from "./pages/customer/LoginPage";
import RegisterPage from "./pages/customer/RegisterPage";

import SinglePlayerGamePage from "./pages/customer/SinglePlayerGamePage";
import MultiplayerGamePage from "./pages/customer/MultiplayerGamePage";

import TableReservationPage from "./pages/customer/TableReservationPage";
import ReservationSuccessPage from "./pages/customer/ReservationSuccessPage";
import MyReservationsPage from "./pages/customer/MyReservationsPage";

// =========================================================
// STAFF PAGES
// =========================================================

import StaffDashboardPage from "./pages/staff/StaffDashboardPage";
import KitchenPage from "./pages/staff/KitchenPage";
import TablesPage from "./pages/staff/TablesPage";
import QueueManagementPage from "./pages/staff/QueueManagementPage";
import StaffReservationsPage from "./pages/staff/StaffReservationsPage";
import StaffHistoryPage from "./pages/staff/StaffHistoryPage";

// =========================================================
// ADMIN PAGES
// =========================================================

import AdminDashboardPage from "./pages/admin/AdminDashboardPage";
import AdminMenuPage from "./pages/admin/AdminMenuPage";
import AddMenuItemPage from "./pages/admin/AddMenuItemPage";
import EditMenuItemPage from "./pages/admin/EditMenuItemPage";
import AdminOrdersPage from "./pages/admin/AdminOrdersPage";
import AdminOrderDetailsPage from "./pages/admin/AdminOrderDetailsPage";
import AdminTablesPage from "./pages/admin/AdminTablesPage";
import AdminReservationsPage from "./pages/admin/AdminReservationsPage";
import AdminGamingPage from "./pages/admin/AdminGamingPage";
import AdminQueuePage from "./pages/admin/AdminQueuePage";
import AdminCustomersPage from "./pages/admin/AdminCustomersPage";
import AdminSettingsPage from "./pages/admin/AdminSettingsPage";
import AdminLuckyDrawPage from "./pages/admin/AdminLuckyDrawPage";

// =========================================================
// GLOBAL STYLES
// =========================================================

import "./App.css";

// =========================================================
// PROTECTED ROUTE
// =========================================================

interface ProtectedRouteProps {
  allowedRoles: UserRole[];
  children: ReactNode;
}

function ProtectedRoute({
  allowedRoles,
  children,
}: ProtectedRouteProps) {
  const { user, role, active, loading } = useAuth();

  // Wait until Firebase finishes checking the user's role.
  if (loading) {
    return (
      <main
        role="status"
        aria-live="polite"
        style={{
          padding: "24px",
          textAlign: "center",
        }}
      >
        Verifying account permissions...
      </main>
    );
  }

  // A signed-out user must log in.
  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // TEMPORARY DIAGNOSTIC:
  // Explain why a signed-in user cannot open this route.
  if (!active || !role || !allowedRoles.includes(role)) {
    return (
      <main
        style={{
          maxWidth: "600px",
          margin: "40px auto",
          padding: "24px",
          fontFamily: "Arial, sans-serif",
          lineHeight: 1.8,
        }}
      >
        <h2>Account Permission Check</h2>

        <p>
          <strong>Signed-in email:</strong>{" "}
          {user.email ?? "No email available"}
        </p>

        <p>
          <strong>Verified role:</strong>{" "}
          {role ?? "No role detected"}
        </p>

        <p>
          <strong>Account active:</strong>{" "}
          {active ? "Yes" : "No"}
        </p>

        <p>
          <strong>Required role:</strong>{" "}
          {allowedRoles.join(" or ")}
        </p>

        <p>
          Your account has not passed the permission check.
        </p>

        <button
          type="button"
          onClick={() => window.location.assign("/")}
        >
          Return to Home
        </button>
      </main>
    );
  }

  // Render the protected page only after authorization succeeds.
  return <>{children}</>;
}

// =========================================================
// APPLICATION
// =========================================================

function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* CUSTOMER ROUTES - PUBLIC */}

        <Route element={<CustomerLayout />}>
          <Route path="/" element={<HomePage />} />

          <Route path="/menu" element={<MenuPage />} />
          <Route
            path="/menu/:itemId"
            element={<ProductDetailsPage />}
          />

          <Route path="/cart" element={<CartPage />} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route
            path="/orders/:orderId"
            element={<OrderDetailsPage />}
          />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route
            path="/order-success/:orderId"
            element={<OrderSuccessPage />}
          />

          <Route
            path="/waiting-lounge"
            element={<WaitingLoungePage />}
          />

          <Route
            path="/lucky-draw"
            element={<LuckyDrawPage />}
          />

          <Route path="/games" element={<GamingPage />} />
          <Route
            path="/games/single"
            element={<SinglePlayerGamePage />}
          />
          <Route
            path="/games/multiplayer"
            element={<MultiplayerGamePage />}
          />

          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />

          <Route
            path="/reserve-table"
            element={<TableReservationPage />}
          />
          <Route
            path="/reservation-success/:reservationId"
            element={<ReservationSuccessPage />}
          />
          <Route
            path="/reservations"
            element={<MyReservationsPage />}
          />
        </Route>

        {/* STAFF ROUTES - STAFF OR ADMIN */}

        <Route
          path="/staff"
          element={
            <ProtectedRoute allowedRoles={["staff", "admin"]}>
              <StaffLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<StaffDashboardPage />} />
          <Route path="kitchen" element={<KitchenPage />} />
          <Route path="tables" element={<TablesPage />} />
          <Route path="queue" element={<QueueManagementPage />} />
          <Route
            path="reservations"
            element={<StaffReservationsPage />}
          />
          <Route path="history" element={<StaffHistoryPage />} />
        </Route>

        {/* ADMIN ROUTES - ADMIN ONLY */}

        <Route
          path="/admin"
          element={
            <ProtectedRoute allowedRoles={["admin"]}>
              <AdminLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<AdminDashboardPage />} />

          <Route path="menu" element={<AdminMenuPage />} />
          <Route path="menu/add" element={<AddMenuItemPage />} />
          <Route
            path="menu/edit/:itemId"
            element={<EditMenuItemPage />}
          />

          <Route path="orders" element={<AdminOrdersPage />} />
          <Route
            path="orders/:orderId"
            element={<AdminOrderDetailsPage />}
          />

          <Route path="tables" element={<AdminTablesPage />} />

          <Route
            path="lucky-draw"
            element={<AdminLuckyDrawPage />}
          />

          <Route
            path="reservations"
            element={<AdminReservationsPage />}
          />

          <Route path="gaming" element={<AdminGamingPage />} />
          <Route path="queue" element={<AdminQueuePage />} />

          <Route
            path="customers"
            element={<AdminCustomersPage />}
          />

          <Route
            path="settings"
            element={<AdminSettingsPage />}
          />
        </Route>

        {/* UNKNOWN URL */}

        <Route
          path="*"
          element={<Navigate to="/" replace />}
        />
      </Routes>
    </BrowserRouter>
  );
}

export default App;