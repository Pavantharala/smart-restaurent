// ============================================================
// SMART CAFE - STAFF SHELL LAYOUT
// Responsive Admin-parity collapsible left sidebar, mobile
// drawer, live notification badges, and synced theme tokens.
// ============================================================

import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  Banknote,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  ReceiptText,
  RotateCcw,
  UtensilsCrossed,
  Users,
  X,
} from "lucide-react";

import { useSettings } from "../context/SettingsContext";
import { useAuth } from "../context/AuthContext";
import { useOrder } from "../context/OrderContext";
import { useQueue } from "../context/QueueContext";
import OperationsNotificationCenter from "../components/operations/OperationsNotificationCenter";

import "./AdminLayout.css";

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
  badge?: number;
}

const SIDEBAR_STORAGE_KEY = "smart_cafe_staff_sidebar_collapsed";

const ROUTE_TITLES: Record<string, string> = {
  "/staff": "Staff Home",
  "/staff/billing": "Billing Terminal",
  "/staff/orders": "Live Orders",
  "/staff/tables": "Tables & Floor",
  "/staff/items": "Items & Barcodes",
  "/staff/queue": "Waiting Queue",
  "/staff/reservations": "Reservations",
  "/staff/history": "Activity History",
  "/staff/reversals": "Returns & Reversals",
};

export default function StaffLayout() {
  const { settings } = useSettings();
  const { user, role, logout } = useAuth();
  const { orders } = useOrder();
  const { queue } = useQueue();
  const location = useLocation();

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  function toggleCollapsed() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  const liveCounts = useMemo(() => {
    const activeOrdersCount = orders.filter(
      (order) =>
        order.status !== "completed" && order.status !== "cancelled",
    ).length;

    const waitingQueueCount = queue.filter(
      (entry) => entry.status === "waiting" || entry.status === "table-ready",
    ).length;

    return { activeOrdersCount, waitingQueueCount };
  }, [orders, queue]);

  const floorNavItems: NavItem[] = [
    {
      to: "/staff",
      label: "Staff Home",
      icon: <LayoutDashboard size={18} />,
      end: true,
    },
    {
      to: "/staff/billing",
      label: "Billing Terminal",
      icon: <ReceiptText size={18} />,
    },
    {
      to: "/staff/orders",
      label: "Live Orders",
      icon: <ClipboardList size={18} />,
      badge: liveCounts.activeOrdersCount,
    },
    {
      to: "/staff/tables",
      label: "Tables & Floor",
      icon: <UtensilsCrossed size={18} />,
    },
  ];

  const operationsNavItems: NavItem[] = [
    {
      to: "/staff/items",
      label: "Items & Barcodes",
      icon: <Package size={18} />,
    },
    {
      to: "/staff/queue",
      label: "Waiting Queue",
      icon: <Users size={18} />,
      badge: liveCounts.waitingQueueCount,
    },
    {
      to: "/staff/reservations",
      label: "Reservations",
      icon: <CalendarCheck size={18} />,
    },
    {
      to: "/staff/history",
      label: "Activity History",
      icon: <Clock3 size={18} />,
    },
    {
      to: "/staff/reversals",
      label: "Returns & Reversals",
      icon: <RotateCcw size={18} />,
    },
    {
      to: "/staff#cash-closing",
      label: "Cash Counter Closing",
      icon: <Banknote size={18} />,
    },
  ];

  const currentPageTitle = useMemo(() => {
    if (location.pathname.startsWith("/staff/orders/")) {
      return "Order Details";
    }
    return ROUTE_TITLES[location.pathname] ?? "Staff Operations";
  }, [location.pathname]);

  const userDisplay = user?.email || (role === "admin" ? "Admin" : "Staff");
  const avatarInitial = userDisplay.charAt(0).toUpperCase() || "S";

  function renderNavLink(item: NavItem) {
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end}
        title={sidebarCollapsed ? item.label : undefined}
        className={({ isActive }) =>
          `admin-shell-nav-link${isActive ? " is-active" : ""}`
        }
      >
        <span className="admin-shell-nav-icon">{item.icon}</span>
        <span className="admin-shell-nav-title">{item.label}</span>
        {item.badge !== undefined && item.badge > 0 && (
          <span className="admin-shell-nav-badge">{item.badge}</span>
        )}
      </NavLink>
    );
  }

  return (
    <div className="admin-shell">
      <div
        className={`admin-shell-backdrop${mobileMenuOpen ? " open" : ""}`}
        onClick={() => setMobileMenuOpen(false)}
        aria-hidden={!mobileMenuOpen}
      />

      <aside
        className={`admin-shell-sidebar${sidebarCollapsed ? " collapsed" : ""}${
          mobileMenuOpen ? " mobile-open" : ""
        }`}
        aria-label="Staff navigation"
      >
        <div className="admin-shell-brand-row">
          <Link to="/staff" className="admin-shell-brand">
            <span className="admin-shell-brand-badge">☕</span>
            <div className="admin-shell-brand-text">
              <strong>{settings.restaurantName}</strong>
              <small>Staff Desk</small>
            </div>
          </Link>

          <button
            type="button"
            className="admin-shell-collapse-btn"
            onClick={toggleCollapsed}
            aria-label={
              sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
            }
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {sidebarCollapsed ? (
              <ChevronRight size={16} />
            ) : (
              <ChevronLeft size={16} />
            )}
          </button>

          <button
            type="button"
            className="admin-mobile-close-btn"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close staff menu"
          >
            <X size={18} />
          </button>
        </div>

        <div className="admin-shell-nav-scroll">
          <div className="admin-shell-group">
            <div className="admin-shell-group-label">Floor &amp; Billing</div>
            <nav className="admin-shell-nav-list">
              {floorNavItems.map(renderNavLink)}
            </nav>
          </div>

          <div className="admin-shell-group">
            <div className="admin-shell-group-label">Operations &amp; Audit</div>
            <nav className="admin-shell-nav-list">
              {operationsNavItems.map(renderNavLink)}
            </nav>
          </div>
        </div>

        <div className="admin-shell-footer">
          <div className="admin-shell-user-card">
            <span className="admin-shell-user-avatar">{avatarInitial}</span>
            <div className="admin-shell-user-meta">
              <strong title={userDisplay}>{userDisplay}</strong>
              <small>{role === "admin" ? "Admin Access" : "Staff Cashier"}</small>
            </div>
          </div>

          <button
            type="button"
            className="admin-shell-logout"
            onClick={() => void logout()}
          >
            <LogOut size={15} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <div className="admin-shell-main">
        <header className="admin-shell-topbar">
          <div className="admin-shell-topbar-left">
            <button
              type="button"
              className="admin-shell-menu-btn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open staff menu"
            >
              <Menu size={20} />
            </button>

            <div className="admin-shell-topbar-title">
              <span className="admin-shell-topbar-eyebrow">
                {settings.restaurantName}
              </span>
              <strong>{currentPageTitle}</strong>
            </div>
          </div>

          <div className="admin-shell-topbar-actions">
            <OperationsNotificationCenter surface="staff" />

            <Link
              to="/staff/orders"
              className="admin-shell-quick-link"
            >
              <ClipboardList size={15} />
              <span>Orders ({liveCounts.activeOrdersCount})</span>
            </Link>

            <Link
              to="/staff/tables"
              className="admin-shell-quick-link hide-sm"
            >
              <UtensilsCrossed size={15} />
              <span>Tables</span>
            </Link>

            <Link
              to="/staff/items"
              className="admin-shell-quick-link hide-sm"
            >
              <Package size={15} />
              <span>Items &amp; Stock</span>
            </Link>

            <Link
              to="/staff/reversals"
              className="admin-shell-quick-link hide-sm"
            >
              <RotateCcw size={15} />
              <span>Returns</span>
            </Link>

            <Link
              to="/staff/billing"
              className="admin-shell-quick-link primary"
            >
              <ReceiptText size={15} />
              <span>Open POS Billing</span>
            </Link>
          </div>
        </header>

        <main className="admin-shell-content">
          <Suspense
            fallback={
              <div style={{ padding: "28px", textAlign: "center", color: "#64748b" }}>
                Loading workspace...
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
