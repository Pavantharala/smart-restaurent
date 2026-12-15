// ============================================================
// SMART CAFE - ADMIN LAYOUT (REDESIGNED CONTROL PANEL)
// PHASE 2 - RESPONSIVE SIDEBAR (MAIN + BUSINESS)
// ============================================================

import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  Activity,
  BarChart3,
  Boxes,
  CalendarClock,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  CreditCard,
  Images,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareHeart,
  QrCode,
  ReceiptText,
  Settings,
  Sparkles,
  UserCog,
  Users,
  UtensilsCrossed,
  X,
} from "lucide-react";

import { useSettings } from "../context/SettingsContext";
import { useAuth } from "../context/AuthContext";
import { useOrder } from "../context/OrderContext";
import OperationsNotificationCenter from "../components/operations/OperationsNotificationCenter";

import "./AdminLayout.css";

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
  badge?: number;
  matchPrefixes?: string[];
}

function getPageSectionTitle(pathname: string): string {
  if (pathname === "/admin" || pathname === "/admin/") return "Dashboard";
  if (pathname.startsWith("/admin/orders")) return "Orders";
  if (pathname.startsWith("/admin/kitchen")) return "Kitchen Management";
  if (pathname.startsWith("/admin/menu")) return "Menu & Products";
  if (pathname.startsWith("/admin/inventory")) return "Inventory & Stock";
  if (pathname.startsWith("/admin/billing") || pathname.startsWith("/admin/pos"))
    return "Counter Billing";
  if (pathname.startsWith("/admin/payments")) return "Payments & Refunds";
  if (pathname.startsWith("/admin/reviews")) return "Reviews & Feedback";
  if (pathname.startsWith("/admin/customers")) return "Customers";
  if (
    pathname.startsWith("/admin/reservations") ||
    pathname.startsWith("/admin/queue") ||
    pathname.startsWith("/admin/tables") ||
    pathname.startsWith("/admin/gaming")
  ) {
    return "Reservations, Queue & Tables";
  }
  if (pathname.startsWith("/admin/lucky-draw")) return "Lucky Draw";
  if (pathname.startsWith("/admin/gallery")) return "Gallery & Showcase";
  if (pathname.startsWith("/admin/reports")) return "Reports & Analytics";
  if (pathname.startsWith("/admin/staff")) return "Staff Management";
  if (pathname.startsWith("/admin/settings")) return "Settings & Configuration";
  if (pathname.startsWith("/admin/logs")) return "Activity Logs";
  return "Admin Control Panel";
}

export default function AdminLayout() {
  const { settings } = useSettings();
  const { user, role, logout } = useAuth();
  const { orders } = useOrder();
  const location = useLocation();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeOrdersCount = useMemo(
    () =>
      orders.filter(
        (order) =>
          order.status !== "completed" && order.status !== "cancelled",
      ).length,
    [orders],
  );

  // Allow Escape key to close the mobile navigation drawer
  useEffect(() => {
    if (!mobileMenuOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileMenuOpen]);

  const mainNavItems: NavItem[] = [
    {
      to: "/admin",
      label: "Dashboard",
      icon: <LayoutDashboard size={18} />,
      end: true,
    },
    {
      to: "/admin/orders",
      label: "Orders",
      icon: <ClipboardList size={18} />,
      badge: activeOrdersCount > 0 ? activeOrdersCount : undefined,
    },
    {
      to: "/admin/kitchen",
      label: "Kitchen Management",
      icon: <ChefHat size={18} />,
    },
    {
      to: "/admin/menu",
      label: "Menu & Products",
      icon: <UtensilsCrossed size={18} />,
    },
    {
      to: "/admin/inventory",
      label: "Inventory & Stock",
      icon: <Boxes size={18} />,
    },
    {
      to: "/admin/billing",
      label: "Counter Billing",
      icon: <ReceiptText size={18} />,
    },
    {
      to: "/admin/payments",
      label: "Payments & Refunds",
      icon: <CreditCard size={18} />,
    },
    {
      to: "/admin/reviews",
      label: "Reviews & Feedback",
      icon: <MessageSquareHeart size={18} />,
    },
    {
      to: "/admin/customers",
      label: "Customers",
      icon: <Users size={18} />,
    },
    {
      to: "/admin/tables",
      label: "Tables & Room QRs",
      icon: <QrCode size={18} />,
    },
    {
      to: "/admin/reservations-queue",
      label: "Reservations & Queue",
      icon: <CalendarClock size={18} />,
      matchPrefixes: [
        "/admin/reservations",
        "/admin/queue",
        "/admin/gaming",
      ],
    },
    {
      to: "/admin/lucky-draw",
      label: "Lucky Draw",
      icon: <Sparkles size={18} />,
    },
    {
      to: "/admin/gallery",
      label: "Gallery & Categories",
      icon: <Images size={18} />,
    },
  ];

  const businessNavItems: NavItem[] = [
    {
      to: "/admin/reports",
      label: "Reports & Analytics",
      icon: <BarChart3 size={18} />,
    },
    {
      to: "/admin/staff",
      label: "Staff Management",
      icon: <UserCog size={18} />,
    },
    {
      to: "/admin/settings",
      label: "Settings & Config",
      icon: <Settings size={18} />,
    },
    {
      to: "/admin/logs",
      label: "Activity Logs",
      icon: <Activity size={18} />,
    },
  ];

  const sectionTitle = getPageSectionTitle(location.pathname);
  const avatarInitial =
    user?.email?.trim().charAt(0).toUpperCase() || "A";

  function renderNavLink(item: NavItem) {
    const customPrefixMatch = item.matchPrefixes?.some((prefix) =>
      location.pathname.startsWith(prefix),
    );

    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end}
        title={sidebarCollapsed ? item.label : undefined}
        onClick={() => setMobileMenuOpen(false)}
        className={({ isActive }) =>
          `admin-shell-nav-link${isActive || customPrefixMatch ? " active" : ""}`
        }
      >
        <span className="admin-shell-nav-icon">{item.icon}</span>
        <span className="admin-shell-nav-title">{item.label}</span>
        {typeof item.badge === "number" && (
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
        aria-label="Admin sidebar navigation"
      >
        <div className="admin-shell-brand-row">
          <Link to="/admin" className="admin-shell-brand">
            <span className="admin-shell-brand-badge">☕</span>
            <div className="admin-shell-brand-text">
              <strong>{settings.restaurantName}</strong>
              <small>Smart Cafe Control Panel</small>
            </div>
          </Link>

          <button
            type="button"
            className="admin-shell-collapse-btn"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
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
            aria-label="Close navigation menu"
          >
            <X size={16} />
          </button>
        </div>

        <div className="admin-shell-nav-scroll">
          <div className="admin-shell-group">
            <div className="admin-shell-group-label">
              {sidebarCollapsed ? "MAIN" : "MAIN OPERATIONS"}
            </div>
            <nav className="admin-shell-nav-list">
              {mainNavItems.map(renderNavLink)}
            </nav>
          </div>

          <div className="admin-shell-group">
            <div className="admin-shell-group-label">
              {sidebarCollapsed ? "BIZ" : "BUSINESS"}
            </div>
            <nav className="admin-shell-nav-list">
              {businessNavItems.map(renderNavLink)}
            </nav>
          </div>
        </div>

        <div className="admin-shell-footer">
          <div className="admin-shell-user-card">
            <span className="admin-shell-user-avatar">{avatarInitial}</span>
            <div className="admin-shell-user-meta">
              <strong>{user?.email || "Admin"}</strong>
              <span>{role || "admin"} · Spark Plan</span>
            </div>
          </div>

          <button
            type="button"
            className="admin-shell-logout"
            onClick={() => void logout()}
          >
            <LogOut size={15} />
            <span>Log Out</span>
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
              aria-label="Open navigation menu"
            >
              <Menu size={18} />
            </button>

            <div className="admin-shell-topbar-title">
              <span className="admin-shell-topbar-eyebrow">
                {settings.restaurantName} · Admin
              </span>
              <strong>{sectionTitle}</strong>
            </div>
          </div>

          <div className="admin-shell-topbar-actions">
            <OperationsNotificationCenter surface="admin" />

            <Link
              to="/admin/orders"
              className="admin-shell-quick-link"
            >
              <ClipboardList size={14} />
              <span>Orders ({activeOrdersCount} active)</span>
            </Link>

            <Link
              to="/admin/orders/create"
              className="admin-shell-quick-link hide-sm"
            >
              <span>+ Manual Order</span>
            </Link>

            <Link
              to="/admin/billing"
              className="admin-shell-quick-link primary"
            >
              <ReceiptText size={14} />
              <span>Quick Billing</span>
            </Link>
          </div>
        </header>

        <main className="admin-shell-content">
          <Suspense
            fallback={<div style={{ padding: "24px" }}>Loading...</div>}
          >
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
