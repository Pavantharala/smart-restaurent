
 // =========================================================
 // SMART CAFE - STAFF TABLE MANAGEMENT
 // =========================================================
 //
 // Displays all cafe tables and allows staff to update
 // their physical status.
 //
 // Reservation status and physical table status are
 // separate systems. Reservations do not automatically
 // change the physical status of a table.
 // =========================================================

import type {
  CafeTable,
  TableReservation,
  TableStatus,
} from "../../types/Table";

import { useState } from "react";
import { useTable } from "../../context/TableContext";
import { useOrder } from "../../context/OrderContext";
import { useSettings } from "../../context/SettingsContext";
import TakeawayQrCard from "../../components/orders/TakeawayQrCard";

import { useReservation } from "../../context/ReservationContext";

// =========================================================
// HELPER FUNCTIONS
// =========================================================

// Convert a reservation date/time into a comparable timestamp.
function getReservationDateTime(
  reservation: TableReservation,
): number {
  return new Date(
    `${reservation.slot.date}T${reservation.slot.startTime}`,
  ).getTime();
}

// Format a reservation date for display.
function formatReservationDate(date: string): string {
  const parsedDate = new Date(`${date}T00:00:00`);

  if (Number.isNaN(parsedDate.getTime())) {
    return date;
  }

  return parsedDate.toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

// =========================================================
// COMPONENT
// =========================================================

export default function TablesPage() {

    // Capture the current time once when this page initializes.
  const [currentTime] = useState(() => Date.now());
  // =======================================================
  // TABLE CONTEXT
  // =======================================================

  const {
    tables,
    updateTableStatus,
    releaseTable,
    makeTableAvailable,
  } = useTable();

  const { orders, completeOrderForTableRelease } = useOrder();
  const { settings } = useSettings();

  const [releasingTableId, setReleasingTableId] = useState<string | null>(null);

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

  const handleSetTableAvailable = async (tableId: string) => {
    const table = tables.find((item) => item.id === tableId);
    if (!table) return;

    const activeOrder = findActiveOrderForTable(table);

    if (table.status === "cleaning" && !activeOrder && !table.orderId) {
      const confirmed = window.confirm(
        `Has Table ${table.number} been cleaned and is it ready for customers?`,
      );
      if (!confirmed) return;

      if (!releaseTable(table.id)) {
        makeTableAvailable(table.id);
      }
      return;
    }

    const promptMessage = activeOrder
      ? `Table ${table.number} has active order ${activeOrder.id}. Complete its order (and mark paid) and set Table ${table.number} to Available?`
      : `Set Table ${table.number} directly to Available?`;

    const confirmed = window.confirm(promptMessage);
    if (!confirmed) return;

    setReleasingTableId(table.id);

    try {
      if (activeOrder) {
        const completed = await completeOrderForTableRelease(activeOrder.id);
        if (!completed) {
          window.alert(
            `Could not complete order ${activeOrder.id}. Please check order details or permissions.`,
          );
          return;
        }
      }

      if (!makeTableAvailable(table.id)) {
        window.alert(
          `Unable to change Table ${table.number} to Available. Please refresh and try again.`,
        );
      }
    } finally {
      setReleasingTableId(null);
    }
  };

  const handleStatusChange = (
    tableId: string,
    requestedStatus: TableStatus,
  ) => {
    const table = tables.find((item) => item.id === tableId);
    if (!table || table.status === requestedStatus) return;

    if (requestedStatus === "available") {
      void handleSetTableAvailable(table.id);
      return;
    }

    const activeOrder = findActiveOrderForTable(table);
    if (activeOrder && requestedStatus !== "occupied") {
      window.alert(
        `Table ${table.number} has active order ${activeOrder.id}. Use "Complete Order & Set Available" or complete the order first.`,
      );
      return;
    }

    updateTableStatus(table.id, requestedStatus);
  };

  // =======================================================
  // RESERVATION CONTEXT
  // =======================================================

  const { reservations } = useReservation();

  // =======================================================
  // STATUS LABELS
  // =======================================================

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

  function getPaymentStatusLabel(status: string): string {
    switch (status) {
      case "not-paid":
        return "Not Paid";

      case "partially-paid":
        return "Partially Paid";

      case "fully-paid":
        return "Fully Paid";

      case "refunded":
        return "Refunded";

      default:
        return status;
    }
  }

  function getReservationStatusLabel(status: string): string {
    switch (status) {
      case "pending":
        return "Pending";

      case "confirmed":
        return "Confirmed";

      case "cancelled":
        return "Cancelled";

      case "completed":
        return "Completed";

      case "no-show":
        return "No Show";

      default:
        return status;
    }
  }

  // =======================================================
  // FIND NEXT ACTIVE RESERVATION
  // =======================================================

  function getNextReservation(
    tableId: string,
  ): TableReservation | undefined {

    return reservations
      .filter((reservation) => {
        // Only reservations assigned to this table.
        if (reservation.tableId !== tableId) {
          return false;
        }

        // Ignore inactive reservations.
        if (
          reservation.status === "cancelled" ||
          reservation.status === "completed" ||
          reservation.status === "no-show"
        ) {
          return false;
        }

        // Display upcoming reservations only.
        const reservationTime =
          getReservationDateTime(reservation);

        return (
          Number.isFinite(reservationTime) &&
          reservationTime >= currentTime
        );
      })
      .sort(
        (a, b) =>
          getReservationDateTime(a) -
          getReservationDateTime(b),
      )[0];
  }

  // =======================================================
  // RESERVATION COUNTS
  // =======================================================

  const activeReservationCount = reservations.filter(
    (reservation) =>
      reservation.status === "pending" ||
      reservation.status === "confirmed",
  ).length;

  // =======================================================
  // TABLE STATUS COUNTS
  // =======================================================

  const availableCount = tables.filter(
    (table) => table.status === "available",
  ).length;

  const occupiedCount = tables.filter(
    (table) => table.status === "occupied",
  ).length;

  const reservedCount = tables.filter(
    (table) => table.status === "reserved",
  ).length;

  const cleaningCount = tables.filter(
    (table) => table.status === "cleaning",
  ).length;

  // =======================================================
  // PAGE
  // =======================================================

  return (
    <main className="page-container">
      <section className="staff-tables-page">
        {/* PAGE HEADER */}

        <div className="page-header">
          <p className="page-eyebrow">STAFF</p>

          <h1>Table Management</h1>

          <p>
            Monitor cafe tables, reservations, and physical
            table status.
          </p>
        </div>

        {/* SUMMARY */}

        <div className="table-summary-grid">
          <div className="summary-card">
            <span>Total Tables</span>
            <strong>{tables.length}</strong>
          </div>

          <div className="summary-card">
            <span>Available</span>
            <strong>{availableCount}</strong>
          </div>

          <div className="summary-card">
            <span>Occupied</span>
            <strong>{occupiedCount}</strong>
          </div>

          <div className="summary-card">
            <span>Reserved</span>
            <strong>{reservedCount}</strong>
          </div>

          <div className="summary-card">
            <span>Cleaning</span>
            <strong>{cleaningCount}</strong>
          </div>

          <div className="summary-card">
            <span>Active Reservations</span>
            <strong>{activeReservationCount}</strong>
          </div>
        </div>

        {/* TABLE GRID */}

        <div className="staff-table-grid">
          {tables.map((table) => {
            const nextReservation =
              getNextReservation(table.id);

            const amountDue =
              nextReservation?.payment?.amountDue ?? 0;

            const amountPaid =
              nextReservation?.payment?.amountPaid ?? 0;

            const remainingAmount = Math.max(
              0,
              amountDue - amountPaid,
            );

            return (
              <article
                key={table.id}
                className={`staff-table-card table-status-${table.status}`}
              >
                {/* TABLE HEADER */}

                <div className="staff-table-card-header">
                  <div>
                    <span className="table-label">TABLE</span>
                    <h2>Table {table.number}</h2>
                  </div>

                  <span className="table-status-badge">
                    {getStatusLabel(table.status)}
                  </span>
                </div>

                {/* TABLE INFORMATION */}

                <div className="staff-table-info">
                  <div>
                    <span>Table ID</span>
                    <strong>{table.id}</strong>
                  </div>

                  <div>
                    <span>Capacity</span>
                    <strong>{table.capacity} people</strong>
                  </div>

                  <div>
                    <span>QR Token</span>
                    <strong>{table.qrToken}</strong>
                  </div>

                  {table.orderId && (
                    <div>
                      <span>Current Order</span>
                      <strong>{table.orderId}</strong>
                    </div>
                  )}

                  {table.gamingStationId && (
                    <div>
                      <span>Gaming Station</span>
                      <strong>{table.gamingStationId}</strong>
                    </div>
                  )}
                </div>

                {/* UPCOMING RESERVATION */}

                {nextReservation && (
                  <div className="staff-table-reservation">
                    <div className="reservation-section-header">
                      <span>UPCOMING RESERVATION</span>
                    </div>

                    <div className="staff-reservation-row">
                      <span>Customer</span>
                      <strong>
                        {nextReservation.customerName}
                      </strong>
                    </div>

                    <div className="staff-reservation-row">
                      <span>Date</span>
                      <strong>
                        {formatReservationDate(
                          nextReservation.slot.date,
                        )}
                      </strong>
                    </div>

                    <div className="staff-reservation-row">
                      <span>Time</span>
                      <strong>
                        {nextReservation.slot.startTime}
                        {" - "}
                        {nextReservation.slot.endTime}
                      </strong>
                    </div>

                    <div className="staff-reservation-row">
                      <span>Party</span>
                      <strong>
                        {nextReservation.partySize}{" "}
                        {nextReservation.partySize === 1
                          ? "Person"
                          : "People"}
                      </strong>
                    </div>

                    <div className="staff-reservation-row">
                      <span>Reservation</span>
                      <strong>
                        {getReservationStatusLabel(
                          nextReservation.status,
                        )}
                      </strong>
                    </div>

                    <div className="staff-reservation-row">
                      <span>Payment</span>
                      <strong>
                        {getPaymentStatusLabel(
                          nextReservation.payment?.status ??
                            "not-paid",
                        )}
                      </strong>
                    </div>

                    {amountDue > 0 && (
                      <div className="staff-reservation-row">
                        <span>Remaining</span>
                        <strong>
                          ₹{remainingAmount.toFixed(2)}
                        </strong>
                      </div>
                    )}

                    <div className="staff-reservation-row">
                      <span>Reservation ID</span>
                      <strong>{nextReservation.id}</strong>
                    </div>
                  </div>
                )}

                {/* NO UPCOMING RESERVATION */}

                {!nextReservation && (
                  <div className="staff-table-no-reservation">
                    <span>Upcoming Reservation</span>
                    <strong>No upcoming reservation</strong>
                  </div>
                )}

                {/* PHYSICAL STATUS INFORMATION */}

                <div className="staff-table-note">
                  <strong>Physical Status</strong>

                  <p>
                    Reservation information does not
                    automatically change the physical table
                    status.
                  </p>
                </div>

                {/* STATUS CONTROL */}

                <div className="staff-table-actions">
                  {table.status !== "available" && (
                    <button
                      type="button"
                      disabled={releasingTableId === table.id}
                      onClick={() => void handleSetTableAvailable(table.id)}
                      style={{
                        marginBottom: "10px",
                        width: "100%",
                        padding: "10px 14px",
                        border: "1px solid #2b6e44",
                        borderRadius: "10px",
                        background: "#2b6e44",
                        color: "#ffffff",
                        fontSize: "13px",
                        fontWeight: 700,
                        cursor:
                          releasingTableId === table.id
                            ? "not-allowed"
                            : "pointer",
                      }}
                    >
                      {releasingTableId === table.id
                        ? "Updating..."
                        : findActiveOrderForTable(table)
                          ? "Complete Order & Set Available"
                          : "Set Available"}
                    </button>
                  )}

                  <label htmlFor={`status-${table.id}`}>
                    Update Physical Status
                  </label>

                  <select
                    id={`status-${table.id}`}
                    value={table.status}
                    disabled={releasingTableId === table.id}
                    onChange={(event) =>
                      handleStatusChange(
                        table.id,
                        event.target.value as TableStatus,
                      )
                    }
                  >
                    <option value="available">
                      Available
                    </option>

                    <option value="occupied">
                      Occupied
                    </option>

                    <option value="reserved">
                      Reserved
                    </option>

                    <option value="cleaning">
                      Cleaning
                    </option>
                  </select>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section style={{ marginTop: "24px" }}>
        <TakeawayQrCard
          restaurantName={settings.restaurantName}
          onPrint={() => window.print()}
        />
      </section>
    </main>
  );
}