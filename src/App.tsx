
//
// SMART CAFE - APPLICATION ROUTER
// Phase 31.11.3 - Route-Level Code Splitting
//
// CUSTOMER ROUTES: Public
// STAFF ROUTES: Active staff or admin only
// ADMIN ROUTES: Active admin only
//

import {
  lazy,
  Suspense,
  type ReactNode,
} from "react";

import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
} from "react-router-dom";

import { useAuth, type UserRole } from "./context/AuthContext";

// =========================================================
// LAYOUTS
// Keep layouts loaded immediately.
// =========================================================

import CustomerLayout from "./layouts/CustomerLayout";
import StaffLayout from "./layouts/StaffLayout";
import AdminLayout from "./layouts/AdminLayout";

// =========================================================
// CUSTOMER PAGES
// Load each page only when its route is visited.
// =========================================================

const HomePage = lazy(() => import("./pages/customer/HomePage"));
const MenuPage = lazy(() => import("./pages/customer/MenuPage"));
const CartPage = lazy(() => import("./pages/customer/CartPage"));
const OrdersPage = lazy(() => import("./pages/customer/OrdersPage"));
const ProductDetailsPage = lazy(() => import("./pages/customer/ProductDetailsPage"));
const CheckoutPage = lazy(() => import("./pages/customer/CheckoutPage"));
const OrderSuccessPage = lazy(() => import("./pages/customer/OrderSuccessPage"));
const OrderDetailsPage = lazy(() => import("./pages/customer/OrderDetailsPage"));
const WaitingLoungePage = lazy(() => import("./pages/customer/WaitingLoungePage"));
const GamingPage = lazy(() => import("./pages/customer/GamingPage"));
const LuckyDrawPage = lazy(() => import("./pages/customer/LuckyDrawPage"));
const LoginPage = lazy(() => import("./pages/customer/LoginPage"));
const RegisterPage = lazy(() => import("./pages/customer/RegisterPage"));
const SinglePlayerGamePage = lazy(() => import("./pages/customer/SinglePlayerGamePage"));
const MultiplayerGamePage = lazy(() => import("./pages/customer/MultiplayerGamePage"));
const TableReservationPage = lazy(() => import("./pages/customer/TableReservationPage"));
const ReservationSuccessPage = lazy(() => import("./pages/customer/ReservationSuccessPage"));
const MyReservationsPage = lazy(() => import("./pages/customer/MyReservationsPage"));

// =========================================================
// STAFF PAGES
// =========================================================

const StaffDashboardPage = lazy(() => import("./pages/staff/StaffDashboardPage"));
const KitchenPage = lazy(() => import("./pages/staff/KitchenPage"));
const TablesPage = lazy(() => import("./pages/staff/TablesPage"));
const QueueManagementPage = lazy(() => import("./pages/staff/QueueManagementPage"));
const StaffReservationsPage = lazy(() => import("./pages/staff/StaffReservationsPage"));
const StaffHistoryPage = lazy(() => import("./pages/staff/StaffHistoryPage"));

// =========================================================
// ADMIN PAGES
// =========================================================

const AdminDashboardPage = lazy(() => import("./pages/admin/AdminDashboardPage"));
const AdminMenuPage = lazy(() => import("./pages/admin/AdminMenuPage"));
const AddMenuItemPage = lazy(() => import("./pages/admin/AddMenuItemPage"));
const EditMenuItemPage = lazy(() => import("./pages/admin/EditMenuItemPage"));
const AdminOrdersPage = lazy(() => import("./pages/admin/AdminOrdersPage"));
const AdminOrderDetailsPage = lazy(() => import("./pages/admin/AdminOrderDetailsPage"));
const AdminTablesPage = lazy(() => import("./pages/admin/AdminTablesPage"));
const AdminReservationsPage = lazy(() => import("./pages/admin/AdminReservationsPage"));
const AdminGamingPage = lazy(() => import("./pages/admin/AdminGamingPage"));
const AdminQueuePage = lazy(() => import("./pages/admin/AdminQueuePage"));
const AdminCustomersPage = lazy(() => import("./pages/admin/AdminCustomersPage"));
const AdminSettingsPage = lazy(() => import("./pages/admin/AdminSettingsPage"));
const AdminLuckyDrawPage = lazy(() => import("./pages/admin/AdminLuckyDrawPage"));

// =========================================================
// GLOBAL STYLES
// =========================================================

import "./App.css";
import "./layouts/CustomerLayout.css";

// =========================================================
// PAGE LOADING FALLBACK
// Displayed while a route's page is being downloaded.
// =========================================================

function PageLoader() {
  return (
    <main
      role="status"
      aria-live="polite"
      style={{
        minHeight: "50vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        textAlign: "center",
        color: "#776b5d",
        fontSize: "14px",
      }}
    >
      Loading Smart Cafe...
    </main>
  );
}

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
      {/* Load route pages only when needed. */}
      <Suspense fallback={<PageLoader />}>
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
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
