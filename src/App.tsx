
//
// SMART CAFE - APPLICATION ROUTER
// Phase 31.11.3 - Route-Level Code Splitting
//
// CUSTOMER ROUTES: Public
// STAFF ROUTES: Active staff or admin only
// KITCHEN ROUTES: Active kitchen only
// ADMIN ROUTES: Active admin only
//

import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  type ReactNode,
} from "react";

import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";

import { useAuth, type UserRole } from "./context/AuthContext";
import { useTable } from "./context/TableContext";
import {
  activateTakeawayQrSession,
  clearTakeawayQrSession,
  hasTakeawayQrQueryParam,
} from "./utils/takeawayQrSession";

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
// KITCHEN LAYOUT
// =========================================================

const KitchenLayout = lazy(() => import("./layouts/KitchenLayout"));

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
const AdminCreateOrderPage = lazy(() => import("./pages/admin/AdminCreateOrderPage"));
const AdminOrderDetailsPage = lazy(() => import("./pages/admin/AdminOrderDetailsPage"));
const AdminTablesPage = lazy(() => import("./pages/admin/AdminTablesPage"));
const AdminReservationsPage = lazy(() => import("./pages/admin/AdminReservationsPage"));
const AdminGamingPage = lazy(() => import("./pages/admin/AdminGamingPage"));
const AdminQueuePage = lazy(() => import("./pages/admin/AdminQueuePage"));
const AdminCustomersPage = lazy(() => import("./pages/admin/AdminCustomersPage"));
const AdminSettingsPage = lazy(() => import("./pages/admin/AdminSettingsPage"));
const AdminLuckyDrawPage = lazy(() => import("./pages/admin/AdminLuckyDrawPage"));
const AdminKitchenPage = lazy(() => import("./pages/admin/AdminKitchenPage"));
const AdminInventoryPage = lazy(() => import("./pages/admin/AdminInventoryPage"));
const AdminPosPage = lazy(() => import("./pages/admin/AdminPosPage"));
const AdminPaymentsPage = lazy(() => import("./pages/admin/AdminPaymentsPage"));
const AdminReviewsPage = lazy(() => import("./pages/admin/AdminReviewsPage"));
const AdminReservationsQueuePage = lazy(() => import("./pages/admin/AdminReservationsQueuePage"));
const AdminReportsPage = lazy(() => import("./pages/admin/AdminReportsPage"));
const AdminStaffPage = lazy(() => import("./pages/admin/AdminStaffPage"));
const AdminLogsPage = lazy(() => import("./pages/admin/AdminLogsPage"));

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
      Loading Aroma Bakery...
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
  const { user, role, active, loading, logout } = useAuth();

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

  // Signed-out users must authenticate first.
  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // Signed-in users without the required role are denied access.
  if (!active || !role || !allowedRoles.includes(role)) {
    return (
      <main
        style={{
          maxWidth: "600px",
          margin: "60px auto",
          padding: "32px 24px",
          textAlign: "center",
          fontFamily: "Arial, sans-serif",
          lineHeight: 1.7,
        }}
      >
        <h1>Access Denied</h1>

        <p>
          Your account does not have permission to access
          this section of Aroma Bakery.
        </p>

        <p>
          Please contact the project administrator if you
          believe this is a mistake.
        </p>

        <button
          type="button"
          onClick={() => void logout()}
        >
          Sign Out
        </button>
      </main>
    );
  }

  // Render protected content only after role verification.
  return <>{children}</>;
}

// =========================================================
// QR URL SYNCHRONIZER
// =========================================================

function QrTableSync() {
  const { pathname, search } = useLocation();
  const { setTableFromQrToken, clearTable } = useTable();
  const lastLocationRef = useRef<string | null>(null);

  useEffect(() => {
    const locationKey = `${pathname}${search}`;
    if (lastLocationRef.current === locationKey) {
      return;
    }

    lastLocationRef.current = locationKey;

    const qrToken = new URLSearchParams(search).get("table")?.trim();

    if (qrToken) {
      clearTakeawayQrSession();
      setTableFromQrToken(qrToken);
      return;
    }

    if (hasTakeawayQrQueryParam(search) || pathname === "/takeaway") {
      clearTable();
      activateTakeawayQrSession();
    }
  }, [pathname, search, setTableFromQrToken, clearTable]);

  return null;
}

// =========================================================
// APPLICATION
// =========================================================

function App() {
  return (
    <BrowserRouter>
      <QrTableSync />
      {/* Load route pages only when needed. */}
      <Suspense fallback={<PageLoader />}>
        <Routes>

          {/* =============================================
              CUSTOMER ROUTES - PUBLIC
          ============================================= */}

          <Route element={<CustomerLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route
              path="/takeaway"
              element={<Navigate to="/menu?takeaway=qr" replace />}
            />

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

            {/* Public multiplayer room invitation route. */}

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

          {/* =============================================
              STAFF ROUTES - STAFF OR ADMIN
          ============================================= */}

          <Route
            path="/staff"
            element={
              <ProtectedRoute allowedRoles={["staff", "admin"]}>
                <StaffLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<StaffDashboardPage />} />

            <Route path="orders" element={<AdminOrdersPage />} />
            <Route
              path="orders/create"
              element={<AdminCreateOrderPage />}
            />
            <Route
              path="orders/:orderId"
              element={<AdminOrderDetailsPage />}
            />
            <Route path="pos" element={<AdminPosPage />} />

            <Route path="tables" element={<TablesPage />} />
            <Route path="queue" element={<QueueManagementPage />} />

            <Route
              path="reservations"
              element={<StaffReservationsPage />}
            />

            <Route path="history" element={<StaffHistoryPage />} />
          </Route>

          {/* =============================================
              KITCHEN ROUTES - KITCHEN ONLY
          ============================================= */}

          <Route
            path="/kitchen"
            element={
              <ProtectedRoute allowedRoles={["kitchen"]}>
                <KitchenLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<KitchenPage />} />
          </Route>

          {/* =============================================
              ADMIN ROUTES - ADMIN ONLY
          ============================================= */}

          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={["admin"]}>
                <AdminLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<AdminDashboardPage />} />

            {/* Menu management */}
            <Route path="menu" element={<AdminMenuPage />} />
            <Route path="menu/add" element={<AddMenuItemPage />} />
            <Route
              path="menu/edit/:itemId"
              element={<EditMenuItemPage />}
            />

            {/* Order management */}
            <Route path="orders" element={<AdminOrdersPage />} />
            <Route
              path="orders/create"
              element={<AdminCreateOrderPage />}
            />
            <Route
              path="orders/:orderId"
              element={<AdminOrderDetailsPage />}
            />

            {/* Kitchen & operations */}
            <Route path="kitchen" element={<AdminKitchenPage />} />
            <Route path="inventory" element={<AdminInventoryPage />} />
            <Route path="pos" element={<AdminPosPage />} />
            <Route path="payments" element={<AdminPaymentsPage />} />
            <Route path="reviews" element={<AdminReviewsPage />} />

            {/* Table management */}
            <Route path="tables" element={<AdminTablesPage />} />

            {/* Lucky draw */}
            <Route
              path="lucky-draw"
              element={<AdminLuckyDrawPage />}
            />

            {/* Reservation, Queue & Gaming management */}
            <Route
              path="reservations-queue"
              element={<AdminReservationsQueuePage />}
            />
            <Route
              path="reservations"
              element={<AdminReservationsPage />}
            />

            {/* Gaming and queue management */}
            <Route path="gaming" element={<AdminGamingPage />} />
            <Route path="queue" element={<AdminQueuePage />} />

            {/* Customer management */}
            <Route
              path="customers"
              element={<AdminCustomersPage />}
            />

            {/* Business reports, staff & logs */}
            <Route path="reports" element={<AdminReportsPage />} />
            <Route path="staff" element={<AdminStaffPage />} />
            <Route path="logs" element={<AdminLogsPage />} />

            {/* Application settings */}
            <Route
              path="settings"
              element={<AdminSettingsPage />}
            />
          </Route>

          {/* =============================================
              UNKNOWN URL
          ============================================= */}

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
