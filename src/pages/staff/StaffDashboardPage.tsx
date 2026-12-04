import { useMemo } from "react";
import { Link } from "react-router-dom";
import {
  CalendarCheck,
  ChefHat,
  CreditCard,
  Gamepad2,
  Plus,
  Users,
  Utensils,
} from "lucide-react";

import { useMenu } from "../../context/MenuContext";
import { useOrder } from "../../context/OrderContext";
import { useTable } from "../../context/TableContext";
import { useQueue } from "../../context/QueueContext";
import { useReservation } from "../../context/ReservationContext";
import { useGaming } from "../../context/GamingContext";
import { useSettings } from "../../context/SettingsContext";
import { formatCurrency } from "../../utils/formatCurrency";
import OrderItemThumbnail from "../../components/orders/OrderItemThumbnail";
import {
  getOrderStaffCounterItems,
  orderRequiresKitchen,
} from "../../utils/kitchenItems";

import "./StaffDashboardPage.css";

function formatOrderLabel(status: string): string {
  return status
    .replace(/-/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function StaffDashboardPage() {
  const { settings } = useSettings();
  const { getItemById } = useMenu();
  const { orders } = useOrder();
  const { tables, getTableById } = useTable();
  const { queue } = useQueue();
  const { reservations } = useReservation();
  const { sessions } = useGaming();

  const summary = useMemo(() => {
    const activeOrders = orders
      .filter(
        (order) =>
          order.status !== "completed" && order.status !== "cancelled",
      )
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );

    const preparingOrReady = activeOrders.filter(
      (order) =>
        order.status === "accepted" ||
        order.status === "preparing" ||
        order.status === "ready",
    ).length;

    const pendingPaymentOrders = orders.filter(
      (order) =>
        order.status !== "cancelled" &&
        (order.paymentStatus === "pending" ||
          (order.additionalBatches ?? []).some(
            (batch) =>
              batch.status !== "cancelled" &&
              batch.paymentStatus === "pending",
          )),
    );

    const pendingAmount = pendingPaymentOrders.reduce((sum, order) => {
      const mainPending =
        order.paymentStatus === "pending" ? order.totalAmount : 0;
      const batchPending = (order.additionalBatches ?? [])
        .filter(
          (batch) =>
            batch.status !== "cancelled" && batch.paymentStatus === "pending",
        )
        .reduce((bSum, batch) => bSum + (Number(batch.totalAmount) || 0), 0);
      return sum + mainPending + batchPending;
    }, 0);

    const enabledTables = tables.filter((table) => table.isEnabled !== false);
    const availableTables = enabledTables.filter(
      (table) => table.status === "available",
    ).length;
    const occupiedTables = enabledTables.filter(
      (table) => table.status === "occupied",
    ).length;
    const cleaningTables = enabledTables.filter(
      (table) => table.status === "cleaning",
    ).length;

    const waitingQueue = queue.filter(
      (entry) => entry.status === "waiting",
    ).length;
    const readyQueue = queue.filter(
      (entry) => entry.status === "table-ready",
    ).length;

    const activeReservations = reservations.filter(
      (reservation) =>
        reservation.status === "pending" ||
        reservation.status === "confirmed" ||
        reservation.status === "waiting" ||
        reservation.status === "checked-in",
    ).length;

    const activeGaming = sessions.filter(
      (session) =>
        session.status === "active" || session.status === "closing",
    ).length;

    const staffCounterOrders = activeOrders
      .map((order) => {
        const staffCounterItems = getOrderStaffCounterItems(
          order,
          getItemById,
        );
        return {
          order,
          staffCounterItems,
          needsKitchen: orderRequiresKitchen(order, getItemById),
        };
      })
      .filter((entry) => entry.staffCounterItems.length > 0);

    return {
      activeOrders,
      staffCounterOrders,
      preparingOrReady,
      pendingPaymentCount: pendingPaymentOrders.length,
      pendingAmount,
      enabledTables,
      availableTables,
      occupiedTables,
      cleaningTables,
      waitingQueue,
      readyQueue,
      activeReservations,
      activeGaming,
    };
  }, [orders, tables, queue, reservations, sessions, getItemById]);

  return (
    <section className="staff-dashboard">
      {/* HEADER */}
      <header className="staff-dashboard-header">
        <div>
          <p className="staff-dashboard-eyebrow">
            {settings.restaurantName.toUpperCase()} • STAFF OPERATIONS
          </p>
          <h1>Staff Dashboard</h1>
          <p className="staff-dashboard-subtitle">
            Monitor active orders, table floor status, payments, queue, and
            reservations in real time.
          </p>
        </div>

        <div className="staff-dashboard-actions">
          <Link to="/staff/orders/create" className="staff-btn-primary">
            <Plus size={16} />
            Create Order
          </Link>
          <Link to="/staff/orders" className="staff-btn-secondary">
            Manage Orders
          </Link>
          <Link to="/staff/tables" className="staff-btn-secondary">
            Floor Tables
          </Link>
        </div>
      </header>

      {/* LIVE METRICS */}
      <div className="staff-stats-grid">
        <article className="staff-stat-card">
          <div className="staff-stat-top">
            <p className="staff-stat-label">Active Orders</p>
            <span className="staff-stat-icon">
              <ChefHat size={17} />
            </span>
          </div>
          <h2 className="staff-stat-value">{summary.activeOrders.length}</h2>
          <p className="staff-stat-detail">
            {summary.preparingOrReady} currently in kitchen or ready to serve
          </p>
        </article>

        <article className="staff-stat-card">
          <div className="staff-stat-top">
            <p className="staff-stat-label">Pending Payments</p>
            <span className="staff-stat-icon">
              <CreditCard size={17} />
            </span>
          </div>
          <h2 className="staff-stat-value">{summary.pendingPaymentCount}</h2>
          <p className="staff-stat-detail">
            {formatCurrency(summary.pendingAmount)} awaiting verification
          </p>
        </article>

        <article className="staff-stat-card">
          <div className="staff-stat-top">
            <p className="staff-stat-label">Tables Overview</p>
            <span className="staff-stat-icon">
              <Utensils size={17} />
            </span>
          </div>
          <h2 className="staff-stat-value">
            {summary.availableTables} / {summary.enabledTables.length}
          </h2>
          <p className="staff-stat-detail">
            Available • {summary.occupiedTables} occupied •{" "}
            {summary.cleaningTables} cleaning
          </p>
        </article>

        <article className="staff-stat-card">
          <div className="staff-stat-top">
            <p className="staff-stat-label">Waiting Lounge Queue</p>
            <span className="staff-stat-icon">
              <Users size={17} />
            </span>
          </div>
          <h2 className="staff-stat-value">
            {summary.waitingQueue + summary.readyQueue}
          </h2>
          <p className="staff-stat-detail">
            {summary.waitingQueue} waiting • {summary.readyQueue} table ready
          </p>
        </article>

        <article className="staff-stat-card">
          <div className="staff-stat-top">
            <p className="staff-stat-label">Active Reservations</p>
            <span className="staff-stat-icon">
              <CalendarCheck size={17} />
            </span>
          </div>
          <h2 className="staff-stat-value">{summary.activeReservations}</h2>
          <p className="staff-stat-detail">
            Pending, confirmed, waiting, or checked-in bookings
          </p>
        </article>

        <article className="staff-stat-card">
          <div className="staff-stat-top">
            <p className="staff-stat-label">Gaming Sessions</p>
            <span className="staff-stat-icon">
              <Gamepad2 size={17} />
            </span>
          </div>
          <h2 className="staff-stat-value">{summary.activeGaming}</h2>
          <p className="staff-stat-detail">
            Live single-player & multiplayer sessions active
          </p>
        </article>
      </div>

      {/* STAFF COUNTER QUEUE: COOLDRINKS & DESSERTS */}
      <section className="staff-panel staff-counter-panel">
        <div className="staff-panel-header">
          <div>
            <h2>Cooldrinks &amp; Desserts • Staff Service</h2>
            <p className="staff-counter-note">
              Only food items go to Kitchen — cooldrinks and desserts are routed
              here for Staff to serve.
            </p>
          </div>
          <Link to="/staff/orders" className="staff-panel-link">
            Open Orders →
          </Link>
        </div>

        {summary.staffCounterOrders.length === 0 ? (
          <p className="staff-empty-text">
            No pending cooldrinks or desserts orders for staff service right now.
          </p>
        ) : (
          <div className="staff-orders-list">
            {summary.staffCounterOrders.map(
              ({ order, staffCounterItems, needsKitchen }) => {
                const table = order.tableId
                  ? getTableById(order.tableId)
                  : undefined;

                return (
                  <div key={`${order.id}-counter`} className="staff-order-row">
                    <div className="staff-order-main">
                      <span className="staff-order-id">{order.id}</span>
                      <span className="staff-order-sub">
                        {order.customer.name} •{" "}
                        {order.type === "dine-in"
                          ? table
                            ? `Table ${table.number}`
                            : "Dine In"
                          : formatOrderLabel(order.type)}
                      </span>
                      <div className="staff-counter-item-chips">
                        {staffCounterItems.map((item, idx) => (
                          <div
                            key={`${order.id}-chip-${item.menuItemId}-${idx}`}
                            className="staff-counter-item-chip"
                          >
                            <OrderItemThumbnail item={item} size="sm" />
                            <span>
                              {item.quantity} × {item.name}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="staff-order-right">
                      <span className="staff-pill staff-counter-pill">
                        {needsKitchen
                          ? "Staff Counter + Kitchen Food"
                          : "Staff Only (No Kitchen)"}
                      </span>
                      <span className={`staff-pill status-${order.status}`}>
                        {formatOrderLabel(order.status)}
                      </span>
                      <Link
                        to={`/staff/orders/${encodeURIComponent(order.id)}`}
                        className="staff-btn-secondary"
                      >
                        Serve / Open
                      </Link>
                    </div>
                  </div>
                );
              },
            )}
          </div>
        )}
      </section>

      {/* LIVE WORKSPACE PANELS */}
      <div className="staff-panels-grid">
        {/* LIVE ACTIVE ORDERS */}
        <section className="staff-panel">
          <div className="staff-panel-header">
            <h2>Live Orders Queue</h2>
            <Link to="/staff/orders" className="staff-panel-link">
              View All Orders →
            </Link>
          </div>

          {summary.activeOrders.length === 0 ? (
            <p className="staff-empty-text">
              No active orders right now. New dine-in, waiting-lounge, and
              takeaway orders will appear here automatically.
            </p>
          ) : (
            <div className="staff-orders-list">
              {summary.activeOrders.slice(0, 8).map((order) => {
                const table = order.tableId
                  ? getTableById(order.tableId)
                  : undefined;

                const batchCount = (order.additionalBatches ?? []).length;

                const combinedTotal =
                  order.totalAmount +
                  (order.additionalBatches ?? [])
                    .filter((batch) => batch.status !== "cancelled")
                    .reduce(
                      (sum, batch) => sum + (Number(batch.totalAmount) || 0),
                      0,
                    );

                const nonKitchenItems = getOrderStaffCounterItems(
                  order,
                  getItemById,
                );

                return (
                  <div key={order.id} className="staff-order-row">
                    <div className="staff-order-main">
                      <span className="staff-order-id">{order.id}</span>
                      <span className="staff-order-sub">
                        {order.customer.name} •{" "}
                        {order.type === "dine-in"
                          ? table
                            ? `Table ${table.number}`
                            : "Dine In"
                          : formatOrderLabel(order.type)}
                        {batchCount > 0
                          ? ` • +${batchCount} added ${batchCount === 1 ? "batch" : "batches"}`
                          : ""}
                      </span>
                      {nonKitchenItems.length > 0 && (
                        <div className="staff-counter-item-chips">
                          {nonKitchenItems.map((item, idx) => (
                            <div
                              key={`${order.id}-live-chip-${item.menuItemId}-${idx}`}
                              className="staff-counter-item-chip"
                            >
                              <OrderItemThumbnail item={item} size="sm" />
                              <span>
                                {item.quantity} × {item.name}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="staff-order-right">
                      <span className={`staff-pill status-${order.status}`}>
                        {formatOrderLabel(order.status)}
                      </span>
                      <span
                        className={`staff-pill payment-${order.paymentStatus}`}
                      >
                        {formatOrderLabel(order.paymentStatus)}
                      </span>
                      <strong className="staff-order-amount">
                        {formatCurrency(combinedTotal)}
                      </strong>
                      <Link
                        to={`/staff/orders/${encodeURIComponent(order.id)}`}
                        className="staff-btn-secondary"
                      >
                        Open
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* TABLES & QUICK NAVIGATION */}
        <div className="staff-side-stack">
          <section className="staff-panel">
            <div className="staff-panel-header">
              <h2>Floor Tables</h2>
              <Link to="/staff/tables" className="staff-panel-link">
                Manage Tables →
              </Link>
            </div>

            {summary.enabledTables.length === 0 ? (
              <p className="staff-empty-text">No active tables configured.</p>
            ) : (
              <div className="staff-tables-grid">
                {summary.enabledTables.map((table) => (
                  <div key={table.id} className="staff-table-tile">
                    <div className="staff-table-tile-top">
                      <strong>Table {table.number}</strong>
                      <span className={`staff-pill table-${table.status}`}>
                        {formatOrderLabel(table.status)}
                      </span>
                    </div>
                    <span className="staff-table-meta">
                      {table.capacity} seats
                      {table.orderId ? ` • Order linked` : ""}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="staff-panel">
            <div className="staff-panel-header">
              <h2>Quick Operations</h2>
            </div>

            <div className="staff-quick-links">
              <Link to="/staff/queue" className="staff-quick-link-card">
                <strong>Waiting Queue</strong>
                <span>{summary.waitingQueue} waiting guests</span>
              </Link>
              <Link to="/staff/reservations" className="staff-quick-link-card">
                <strong>Reservations</strong>
                <span>{summary.activeReservations} active bookings</span>
              </Link>
              <Link to="/staff/orders/create" className="staff-quick-link-card">
                <strong>Create Walk-In Order</strong>
                <span>Add POS / counter order</span>
              </Link>
              <Link to="/staff/history" className="staff-quick-link-card">
                <strong>Activity History</strong>
                <span>View shift logs & actions</span>
              </Link>
            </div>
          </section>
        </div>
      </div>
    </section>
  );
}
