// =========================================================
// SMART CAFE - STAFF FLOOR & TABLE MANAGEMENT
// =========================================================
//
// Displays all cafe tables with live bill/order status,
// reservation preview, automatic 5-minute cleaning cycle
// after bill completion, and one-click Billing handoff.
// =========================================================

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  QrCode,
  ReceiptText,
  Sparkles,
  Users,
} from "lucide-react";

import type {
  CafeTable,
  TableReservation,
  TableStatus,
} from "../../types/Table";
import type { Order } from "../../types/Order";
import { useTable } from "../../context/TableContext";
import { useOrder } from "../../context/OrderContext";
import { useSettings } from "../../context/SettingsContext";
import { useReservation } from "../../context/ReservationContext";
import { formatCurrency } from "../../utils/formatCurrency";
import TakeawayQrCard from "../../components/orders/TakeawayQrCard";

import "./TablesPage.css";

type StatusFilter = "all" | TableStatus;

function getReservationDateTime(reservation: TableReservation): number {
  return new Date(
    `${reservation.slot.date}T${reservation.slot.startTime}`,
  ).getTime();
}

function formatReservationDate(date: string): string {
  const parsedDate = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsedDate.getTime())) {
    return date;
  }
  return parsedDate.toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
  });
}

function formatCountdown(remainingMs: number): string {
  const clamped = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

function getOrderCombinedTotal(order: Order): number {
  const batchTotal = (order.additionalBatches ?? [])
    .filter((b) => b.status !== "cancelled")
    .reduce((sum, b) => sum + (Number(b.totalAmount) || 0), 0);
  return Math.round(((Number(order.totalAmount) || 0) + batchTotal) * 100) / 100;
}

function getStatusLabel(status: TableStatus): string {
  switch (status) {
    case "available":
      return "Available";
    case "occupied":
      return "Occupied";
    case "reserved":
      return "Reserved";
    case "cleaning":
      return "Cleaning";
    default:
      return status;
  }
}

export default function TablesPage() {
  const { tables, updateTableStatus, releaseTable, makeTableAvailable } =
    useTable();
  const { orders, completeOrderForTableRelease } = useOrder();
  const { settings } = useSettings();
  const { reservations } = useReservation();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [releasingTableId, setReleasingTableId] = useState<string | null>(null);
  const [showTakeawayQr, setShowTakeawayQr] = useState(false);

  const cleaningMinutes = Math.max(
    1,
    Number(settings.cleaningDurationMinutes) || 5,
  );
  const cleaningDurationMs = cleaningMinutes * 60 * 1000;

  const hasCleaningTable = tables.some((t) => t.status === "cleaning");

  useEffect(() => {
    if (!hasCleaningTable) return;

    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => window.clearInterval(timer);
  }, [hasCleaningTable]);

  const findActiveOrderForTable = (table: CafeTable) => {
    if (table.orderId) {
      const linked = orders.find((order) => order.id === table.orderId);
      if (
        linked &&
        linked.status !== "completed" &&
        linked.status !== "cancelled"
      ) {
        return linked;
      }
    }

    return orders.find(
      (order) =>
        order.type === "dine-in" &&
        order.tableId === table.id &&
        order.status !== "completed" &&
        order.status !== "cancelled",
    );
  };

  const getNextReservation = (
    tableId: string,
  ): TableReservation | undefined => {
    return reservations
      .filter((reservation) => {
        if (reservation.tableId !== tableId) return false;
        if (
          reservation.status === "cancelled" ||
          reservation.status === "completed" ||
          reservation.status === "no-show"
        ) {
          return false;
        }
        const reservationTime = getReservationDateTime(reservation);
        return (
          Number.isFinite(reservationTime) && reservationTime >= nowMs
        );
      })
      .sort(
        (a, b) => getReservationDateTime(a) - getReservationDateTime(b),
      )[0];
  };

  /**
   * Completes the active bill on a table and moves it automatically to Cleaning
   * (the 5-minute cleaning timer releases it to Available automatically).
   */
  const handleCompleteBillToCleaning = async (tableId: string) => {
    const table = tables.find((item) => item.id === tableId);
    if (!table) return;

    const activeOrder = findActiveOrderForTable(table);
    if (!activeOrder) {
      updateTableStatus(table.id, "cleaning");
      return;
    }

    const confirmed = window.confirm(
      `Complete Table ${table.number} bill (#${activeOrder.id}) and start the ${cleaningMinutes}-minute cleaning timer?`,
    );
    if (!confirmed) return;

    setReleasingTableId(table.id);
    try {
      const completed = await completeOrderForTableRelease(activeOrder.id);
      if (!completed) {
        window.alert(
          `Could not complete order ${activeOrder.id}. Please check your internet connection, order details, or permissions.`,
        );
        return;
      }
      setNowMs(Date.now());
    } finally {
      setReleasingTableId(null);
    }
  };

  /**
   * Immediately marks a Cleaning or Reserved table as Available.
   */
  const handleMarkAvailableNow = async (tableId: string) => {
    const table = tables.find((item) => item.id === tableId);
    if (!table) return;

    const activeOrder = findActiveOrderForTable(table);
    if (activeOrder) {
      await handleCompleteBillToCleaning(tableId);
      return;
    }

    if (table.status === "cleaning") {
      const confirmed = window.confirm(
        `Has Table ${table.number} finished cleaning early? Mark it Available now?`,
      );
      if (!confirmed) return;

      if (!releaseTable(table.id)) {
        makeTableAvailable(table.id);
      }
      return;
    }

    const confirmed = window.confirm(
      `Mark Table ${table.number} directly as Available?`,
    );
    if (!confirmed) return;

    if (!makeTableAvailable(table.id)) {
      window.alert(
        `Unable to change Table ${table.number} to Available. Please refresh and try again.`,
      );
    }
  };

  const handleStatusChange = (
    tableId: string,
    requestedStatus: TableStatus,
  ) => {
    const table = tables.find((item) => item.id === tableId);
    if (!table || table.status === requestedStatus) return;

    const activeOrder = findActiveOrderForTable(table);

    if (requestedStatus === "cleaning" && activeOrder) {
      void handleCompleteBillToCleaning(table.id);
      return;
    }

    if (requestedStatus === "available") {
      if (activeOrder) {
        window.alert(
          `Table ${table.number} has active order #${activeOrder.id}. Complete the bill first — the table will move to Cleaning for ${cleaningMinutes} minutes automatically.`,
        );
        return;
      }
      void handleMarkAvailableNow(table.id);
      return;
    }

    if (activeOrder && requestedStatus !== "occupied") {
      window.alert(
        `Table ${table.number} has active order #${activeOrder.id}. Complete the bill first.`,
      );
      return;
    }

    updateTableStatus(table.id, requestedStatus);
  };

  const availableCount = tables.filter((t) => t.status === "available").length;
  const occupiedCount = tables.filter((t) => t.status === "occupied").length;
  const reservedCount = tables.filter((t) => t.status === "reserved").length;
  const cleaningCount = tables.filter((t) => t.status === "cleaning").length;

  const filteredTables =
    statusFilter === "all"
      ? tables
      : tables.filter((t) => t.status === statusFilter);

  return (
    <main className="staff-tables-shell">
      {/* HEADER BAR */}
      <header className="stbl-topbar">
        <div className="stbl-title-wrap">
          <h1>Floor &amp; Table Management</h1>
          <p>
            Completed table bills move to <strong>Cleaning</strong> automatically and
            become <strong>Available</strong> after {cleaningMinutes} minutes.
          </p>
        </div>

        <div className="stbl-top-actions">
          <button
            type="button"
            className="stbl-btn-outline"
            onClick={() => setShowTakeawayQr((prev) => !prev)}
          >
            <QrCode size={15} />
            {showTakeawayQr ? "Hide Takeaway QR" : "Takeaway QR"}
          </button>

          <Link to="/staff/billing" className="stbl-btn-primary">
            <ReceiptText size={15} />
            Open Billing Terminal
          </Link>
        </div>
      </header>

      {/* FILTERABLE KPI SUMMARY STRIP */}
      <section className="stbl-summary-grid" aria-label="Table summary filters">
        <button
          type="button"
          className={`stbl-kpi ${statusFilter === "all" ? "is-active" : ""}`}
          onClick={() => setStatusFilter("all")}
        >
          <span className="stbl-kpi-label">All Tables</span>
          <strong>{tables.length}</strong>
        </button>

        <button
          type="button"
          className={`stbl-kpi tone-green ${
            statusFilter === "available" ? "is-active" : ""
          }`}
          onClick={() => setStatusFilter("available")}
        >
          <span className="stbl-kpi-label">Available</span>
          <strong>{availableCount}</strong>
        </button>

        <button
          type="button"
          className={`stbl-kpi tone-amber ${
            statusFilter === "occupied" ? "is-active" : ""
          }`}
          onClick={() => setStatusFilter("occupied")}
        >
          <span className="stbl-kpi-label">Occupied</span>
          <strong>{occupiedCount}</strong>
        </button>

        <button
          type="button"
          className={`stbl-kpi tone-blue ${
            statusFilter === "reserved" ? "is-active" : ""
          }`}
          onClick={() => setStatusFilter("reserved")}
        >
          <span className="stbl-kpi-label">Reserved</span>
          <strong>{reservedCount}</strong>
        </button>

        <button
          type="button"
          className={`stbl-kpi tone-slate ${
            statusFilter === "cleaning" ? "is-active" : ""
          }`}
          onClick={() => setStatusFilter("cleaning")}
        >
          <span className="stbl-kpi-label">Cleaning (5m)</span>
          <strong>{cleaningCount}</strong>
        </button>
      </section>

      {showTakeawayQr && (
        <section>
          <TakeawayQrCard
            restaurantName={settings.restaurantName}
            onPrint={() => window.print()}
          />
        </section>
      )}

      {/* FLOOR TABLE GRID */}
      <section className="stbl-grid" aria-label="Cafe tables grid">
        {filteredTables.map((table) => {
          const activeOrder = findActiveOrderForTable(table);
          const nextReservation = getNextReservation(table.id);

          const cleaningStartedMs = table.cleaningStartedAt
            ? Date.parse(table.cleaningStartedAt)
            : NaN;
          const remainingCleaningMs =
            table.status === "cleaning" && Number.isFinite(cleaningStartedMs)
              ? Math.max(0, cleaningDurationMs - (nowMs - cleaningStartedMs))
              : 0;

          return (
            <article
              key={table.id}
              className={`stbl-card status-${table.status}`}
            >
              {/* TOP HEAD */}
              <div className="stbl-card-head">
                <div className="stbl-card-title">
                  <h2>Table {table.number}</h2>
                  <span className="stbl-card-meta">
                    <Users
                      size={12}
                      style={{ verticalAlign: "middle", marginRight: "4px" }}
                    />
                    {table.capacity} seats · {table.id}
                  </span>
                </div>

                <span className={`stbl-status-pill status-${table.status}`}>
                  {getStatusLabel(table.status)}
                </span>
              </div>

              {/* ACTIVE ORDER DETAILS */}
              {activeOrder && (
                <div className="stbl-order-box">
                  <div className="stbl-order-row">
                    <strong>Bill #{activeOrder.id.slice(-8)}</strong>
                    <span
                      className={`stbl-pay-tag ${
                        activeOrder.paymentStatus === "paid"
                          ? "is-paid"
                          : "is-pending"
                      }`}
                    >
                      {activeOrder.paymentStatus === "paid"
                        ? "Paid"
                        : "Payment Pending"}
                    </span>
                  </div>
                  <div className="stbl-order-row">
                    <span>{activeOrder.customer.name}</span>
                    <strong style={{ fontSize: "0.95rem", color: "#92400e" }}>
                      {formatCurrency(getOrderCombinedTotal(activeOrder))}
                    </strong>
                  </div>
                </div>
              )}

              {/* LIVE CLEANING TIMER */}
              {table.status === "cleaning" && (
                <div className="stbl-cleaning-box">
                  <div className="stbl-cleaning-head">
                    <span>
                      <Sparkles
                        size={14}
                        style={{ verticalAlign: "middle", marginRight: "5px" }}
                      />
                      Cleaning in Progress
                    </span>
                    <span>
                      <Clock
                        size={13}
                        style={{ verticalAlign: "middle", marginRight: "3px" }}
                      />
                      {formatCountdown(remainingCleaningMs)}
                    </span>
                  </div>
                  <span className="stbl-cleaning-sub">
                    Automatically becomes Available after {cleaningMinutes}{" "}
                    minute{cleaningMinutes === 1 ? "" : "s"}.
                  </span>
                </div>
              )}

              {/* COMPACT NEXT RESERVATION */}
              {nextReservation && (
                <div className="stbl-res-box">
                  <div className="stbl-res-head">
                    <span>Next Booking · {nextReservation.customerName}</span>
                    <span>Party {nextReservation.partySize}</span>
                  </div>
                  <div className="stbl-res-detail">
                    <span>
                      {formatReservationDate(nextReservation.slot.date)} ·{" "}
                      {nextReservation.slot.startTime}–
                      {nextReservation.slot.endTime}
                    </span>
                    <strong>#{nextReservation.id.slice(-6)}</strong>
                  </div>
                </div>
              )}

              {/* ACTIONS & FOOTER */}
              <div className="stbl-actions">
                {activeOrder ? (
                  <button
                    type="button"
                    className="stbl-btn-action is-amber"
                    disabled={releasingTableId === table.id}
                    onClick={() => void handleCompleteBillToCleaning(table.id)}
                  >
                    <Sparkles size={15} />
                    {releasingTableId === table.id
                      ? "Completing Bill..."
                      : "Complete Bill & Clean (5m)"}
                  </button>
                ) : table.status === "cleaning" ? (
                  <button
                    type="button"
                    className="stbl-btn-action is-emerald"
                    disabled={releasingTableId === table.id}
                    onClick={() => void handleMarkAvailableNow(table.id)}
                  >
                    <CheckCircle2 size={15} />
                    Mark Clean &amp; Available Now
                  </button>
                ) : table.status === "reserved" ||
                  table.status === "occupied" ? (
                  <button
                    type="button"
                    className="stbl-btn-action is-emerald"
                    disabled={releasingTableId === table.id}
                    onClick={() => void handleMarkAvailableNow(table.id)}
                  >
                    <CheckCircle2 size={15} />
                    Set Available
                  </button>
                ) : null}

                <div className="stbl-footer-row">
                  <select
                    aria-label={`Physical status for Table ${table.number}`}
                    className="stbl-select"
                    value={table.status}
                    disabled={releasingTableId === table.id}
                    onChange={(event) =>
                      handleStatusChange(
                        table.id,
                        event.target.value as TableStatus,
                      )
                    }
                  >
                    <option value="available">Available</option>
                    <option value="occupied">Occupied</option>
                    <option value="reserved">Reserved</option>
                    <option value="cleaning">Cleaning</option>
                  </select>

                  <Link
                    to={`/staff/billing?table=${encodeURIComponent(table.id)}`}
                    className="stbl-pos-link"
                  >
                    <ExternalLink size={13} />
                    Open Billing
                  </Link>
                </div>
              </div>
            </article>
          );
        })}
      </section>
    </main>
  );
}
