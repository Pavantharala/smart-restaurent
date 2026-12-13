
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Printer, Search } from "lucide-react";

import { useReservation } from "../../context/ReservationContext";
import { useTable } from "../../context/TableContext";
import { useQueue } from "../../context/QueueContext";
import { useSettings } from "../../context/SettingsContext";
import type { TableReservation } from "../../types/Table";
import ReservationSlipModal from "../../components/reservations/ReservationSlipModal";

import "./StaffReservationsPage.css";

type ReservationFilter =
  | "today"
  | "upcoming"
  | "active"
  | "waiting"
  | "checked-in"
  | "history";

function getLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

const ACTIVE_STATUSES = [
  "pending",
  "confirmed",
  "waiting",
  "checked-in",
];

const HISTORY_STATUSES = [
  "cancelled",
  "completed",
  "no-show",
];

export default function StaffReservationsPage() {
  const {
    reservations,
    confirmReservation,
    checkInReservation,
    sendReservationToWaiting,
    completeReservation,
    markReservationNoShow,
    cancelReservation,
    recordReservationPayment,
  } = useReservation();

  const { tables } = useTable();
  const { settings } = useSettings();

  const {
    queue,
    addToQueue,
    cancelQueueEntry,
  } = useQueue();

  const [filter, setFilter] =
    useState<ReservationFilter>("today");
  const [searchTerm, setSearchTerm] = useState("");
  const [slipReservation, setSlipReservation] =
    useState<TableReservation | null>(null);

  const today = getLocalDateKey(new Date());

  // Sort reservations by date and start time.
  const sortedReservations = useMemo(() => {
    return [...reservations].sort((a, b) => {
      const dateA = `${a.slot.date} ${a.slot.startTime}`;
      const dateB = `${b.slot.date} ${b.slot.startTime}`;

      return dateA.localeCompare(dateB);
    });
  }, [reservations]);

  // Keep operational reservations separate from history, plus search by ID/Name/Phone.
  const filteredReservations = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();

    const byTab = (() => {
      switch (filter) {
        case "today":
          return sortedReservations.filter(
            (reservation) =>
              reservation.slot.date === today &&
              ACTIVE_STATUSES.includes(reservation.status),
          );

        case "upcoming":
          return sortedReservations.filter(
            (reservation) =>
              reservation.slot.date > today &&
              ["pending", "confirmed"].includes(
                reservation.status,
              ),
          );

        case "active":
          return sortedReservations.filter(
            (reservation) =>
              ACTIVE_STATUSES.includes(reservation.status),
          );

        case "waiting":
          return sortedReservations.filter(
            (reservation) =>
              reservation.status === "waiting",
          );

        case "checked-in":
          return sortedReservations.filter(
            (reservation) =>
              reservation.status === "checked-in",
          );

        case "history":
          return sortedReservations
            .filter(
              (reservation) =>
                HISTORY_STATUSES.includes(reservation.status) ||
                reservation.slot.date < today,
            )
            .reverse();

        default:
          return sortedReservations;
      }
    })();

    if (!q) return byTab;

    return byTab.filter((reservation) => {
      const matchId = reservation.id.toLowerCase().includes(q);
      const matchName = reservation.customerName.toLowerCase().includes(q);
      const matchPhone = (reservation.customerPhone || "").toLowerCase().includes(q);
      return matchId || matchName || matchPhone;
    });
  }, [sortedReservations, filter, today, searchTerm]);

  // Summary cards provide a quick operational overview.
  const summary = useMemo(() => {
    const todaysReservations = reservations.filter(
      (reservation) =>
        reservation.slot.date === today &&
        ACTIVE_STATUSES.includes(reservation.status),
    );

    return {
      today: todaysReservations.length,

      active: reservations.filter(
        (reservation) =>
          ["pending", "confirmed"].includes(
            reservation.status,
          ),
      ).length,

      waiting: reservations.filter(
        (reservation) =>
          reservation.status === "waiting",
      ).length,

      checkedIn: reservations.filter(
        (reservation) =>
          reservation.status === "checked-in",
      ).length,

      history: reservations.filter(
        (reservation) =>
          HISTORY_STATUSES.includes(reservation.status) ||
          reservation.slot.date < today,
      ).length,
    };
  }, [reservations, today]);

  const getReservationTable = (tableId: string) =>
    tables.find((table) => table.id === tableId);

  // Find a queue entry linked to a reservation that is still active.
  const getActiveQueueEntry = (reservationId: string) =>
    queue.find(
      (entry) =>
        entry.reservationId === reservationId &&
        ["waiting", "table-ready"].includes(entry.status),
    );

  // Cancel a linked active queue entry.
  const cancelLinkedQueueEntry = (
    reservationId: string,
  ): boolean => {
    const entry = getActiveQueueEntry(reservationId);

    if (!entry) {
      return true;
    }

    return cancelQueueEntry(entry.id);
  };

  // ----------------------------------------------------------
  // CHECK IN
  // ----------------------------------------------------------

  const handleCheckIn = (reservationId: string) => {
    const reservation = reservations.find(
      (item) => item.id === reservationId,
    );

    if (!reservation) {
      window.alert("Reservation could not be found.");
      return;
    }

    // Queue Management owns seating for waiting customers.
    if (reservation.status === "waiting") {
      window.alert(
        "This customer is in the Waiting Lounge. Confirm seating from Queue Management.",
      );
      return;
    }

    if (reservation.status !== "confirmed") {
    window.alert(
      "Only confirmed reservations can be checked in here. Waiting Lounge customers must be seated through Queue Management.",
    );
    return;
  }

    const table = getReservationTable(reservation.tableId);

    if (!table) {
      window.alert("Reserved table could not be found.");
      return;
    }

    if (
      table.status !== "available" &&
      table.status !== "reserved"
    ) {
      window.alert(
        `Table ${table.number} is not ready. Send the customer to the Waiting Lounge.`,
      );
      return;
    }

    // Reservation status changes only after physical table validation.
    const success = checkInReservation(reservation.id);

    if (!success) {
      window.alert(
        "Check-in failed. The reservation may have changed. Refresh and try again.",
      );
      return;
    }

    window.alert(
      `Reservation ${reservation.id} was checked in successfully.`,
    );
  };

  // ----------------------------------------------------------
  // SEND TO WAITING LOUNGE
  // ----------------------------------------------------------

  const handleSendToWaiting = (reservationId: string) => {
    const reservation = reservations.find(
      (item) => item.id === reservationId,
    );

    if (!reservation) {
      window.alert("Reservation could not be found.");
      return;
    }

    if (
      !["pending", "confirmed"].includes(reservation.status)
    ) {
      window.alert(
        "Only pending or confirmed reservations can be sent to the Waiting Lounge.",
      );
      return;
    }

    // Prevent duplicate active queue entries.
    if (getActiveQueueEntry(reservation.id)) {
      window.alert(
        "This reservation already has an active Waiting Lounge entry.",
      );
      return;
    }

    let createdQueueEntry:
      | ReturnType<typeof addToQueue>
      | undefined;

    try {
      // Create the queue entry first.
      createdQueueEntry = addToQueue({
        customerId: reservation.id,
        orderId: reservation.orderId,
        reservationId: reservation.id,
        partySize: reservation.partySize,
        notifyWhenReady: true,
      });

      // Change reservation status after queue creation.
      const reservationUpdated = sendReservationToWaiting(
        reservation.id,
      );

      if (!reservationUpdated) {
        const rollbackSucceeded = cancelQueueEntry(
          createdQueueEntry.id,
        );

        if (!rollbackSucceeded) {
          console.error(
            "Reservation transition failed and queue rollback was unsuccessful.",
            {
              reservationId: reservation.id,
              queueEntryId: createdQueueEntry.id,
            },
          );

          window.alert(
            "The reservation could not be updated, and its queue entry could not be cancelled. Open Queue Management and verify this entry before retrying.",
          );
          return;
        }

        window.alert(
          "The reservation status changed before it could be moved to the Waiting Lounge. The new queue entry was cancelled. Refresh and try again.",
        );
        return;
      }

      window.alert(
        `Reservation ${reservation.id} has been moved to the Waiting Lounge.`,
      );
    } catch (error) {
      console.error(
        "Failed to move reservation to Waiting Lounge:",
        error,
      );

      // Roll back the queue entry if it was already created.
      if (createdQueueEntry) {
        const rollbackSucceeded = cancelQueueEntry(
          createdQueueEntry.id,
        );

        if (!rollbackSucceeded) {
          window.alert(
            "The operation failed and the queue entry could not be cancelled. Open Queue Management and verify the entry before retrying.",
          );
          return;
        }
      }

      window.alert(
        "Could not move the reservation to the Waiting Lounge. Check the reservation and queue before retrying.",
      );
    }
  };

  // ----------------------------------------------------------
  // MARK NO-SHOW
  // ----------------------------------------------------------

  const handleNoShow = (reservationId: string) => {
    const reservation = reservations.find(
      (item) => item.id === reservationId,
    );

    if (!reservation) {
      window.alert("Reservation could not be found.");
      return;
    }

    if (
      !["pending", "confirmed"].includes(reservation.status)
    ) {
      window.alert(
        "Only pending or confirmed reservations can be marked as no-show here.",
      );
      return;
    }

    const table = getReservationTable(reservation.tableId);

    const confirmed = window.confirm(
      `Mark reservation ${reservation.id} as NO-SHOW?\n\n` +
        `Customer: ${reservation.customerName}\n` +
        `Table: ${table?.number ?? "-"}\n\n` +
        "Only do this when the customer has not arrived.",
    );

    if (!confirmed) {
      return;
    }

    // Update the reservation first.
    const success = markReservationNoShow(reservation.id);

    if (!success) {
      window.alert(
        "The reservation could not be marked as no-show. The queue was not changed.",
      );
      return;
    }

    // Cancel the linked queue entry only after reservation succeeds.
    const queueSuccess = cancelLinkedQueueEntry(reservation.id);

    if (!queueSuccess) {
      window.alert(
        "The reservation was marked as no-show, but its queue entry could not be cancelled. Refresh the page and verify the queue.",
      );
      return;
    }

    window.alert(
      `Reservation ${reservation.id} was marked as no-show.`,
    );
  };

  // ----------------------------------------------------------
  // CANCEL RESERVATION
  // ----------------------------------------------------------

  const handleCancel = async (reservationId: string) => {
  const reservation = reservations.find(
    (item) => item.id === reservationId,
  );

  if (!reservation) {
    window.alert("Reservation could not be found.");
    return;
  }

  if (
  !["pending", "confirmed", "waiting", "checked-in"].includes(
    reservation.status,
  ) ||
  reservation.orderId
) {
    window.alert(
      "This reservation can no longer be cancelled from this page.",
    );
    return;
  }

  const confirmed = window.confirm(
    "Are you sure you want to cancel this reservation?",
  );

  if (!confirmed) {
    return;
  }

  // QueueContext already synchronizes the linked queue entry
  // through the reservation cancellation coordinator.
  const success = await cancelReservation(reservation.id);

  if (!success) {
    window.alert(
      "The reservation could not be cancelled. Please verify the reservation and queue.",
    );
    return;
  }

  window.alert(
    `Reservation ${reservation.id} was cancelled successfully.`,
  );
};
  // ----------------------------------------------------------
  // PAYMENT LABEL
  // ----------------------------------------------------------

  const getPaymentLabel = (status: string) => {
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
  };

  // ----------------------------------------------------------
  // PAGE UI
  // ----------------------------------------------------------

  return (
    <section className="staff-reservations-page">
      <header className="reservations-header">
        <p className="reservations-eyebrow">
          STAFF OPERATIONS
        </p>

        <h1>Reservation Management</h1>

        <p className="reservations-subtitle">
          Today's arrivals, upcoming bookings and customer waiting status.
        </p>
      </header>

      <div className="reservations-summary">
        <SummaryCard label="Today's Active" value={summary.today} />
        <SummaryCard label="Pending / Confirmed" value={summary.active} />
        <SummaryCard label="Waiting" value={summary.waiting} />
        <SummaryCard label="Checked In" value={summary.checkedIn} />
        <SummaryCard label="History" value={summary.history} />
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          padding: "9px 14px",
          borderRadius: "10px",
          border: "1px solid #d6d3d1",
          background: "#ffffff",
          marginBottom: "16px",
          maxWidth: "460px",
        }}
      >
        <Search size={16} color="#78716c" />
        <input
          type="search"
          placeholder="Search Reservation ID, Guest Name, or Phone..."
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          style={{
            flex: 1,
            border: "none",
            outline: "none",
            background: "transparent",
            font: "inherit",
            fontSize: "14px",
          }}
        />
      </div>

      <div className="reservations-filters">
        <FilterButton
          active={filter === "today"}
          onClick={() => setFilter("today")}
          label="Today"
        />

        <FilterButton
          active={filter === "upcoming"}
          onClick={() => setFilter("upcoming")}
          label="Upcoming"
        />

        <FilterButton
          active={filter === "active"}
          onClick={() => setFilter("active")}
          label="All Active"
        />

        <FilterButton
          active={filter === "waiting"}
          onClick={() => setFilter("waiting")}
          label="Waiting"
        />

        <FilterButton
          active={filter === "checked-in"}
          onClick={() => setFilter("checked-in")}
          label="Checked In"
        />

        <FilterButton
          active={filter === "history"}
          onClick={() => setFilter("history")}
          label="History"
        />
      </div>

      {filteredReservations.length === 0 ? (
        <div className="reservations-empty">
          <h3>No reservations found</h3>
          <p>There are no reservations in this view.</p>
        </div>
      ) : (
        <div className="reservations-list">
          {filteredReservations.map((reservation) => {
            const table = getReservationTable(
              reservation.tableId,
            );

            const tableReady =
              Boolean(table) &&
              (table?.status === "available" ||
                table?.status === "reserved");

            const isOperational = ACTIVE_STATUSES.includes(
              reservation.status,
            );

            const canCheckIn = reservation.status === "confirmed";

            const canSendToWaiting =
              ["pending", "confirmed"].includes(
                reservation.status,
              );

            const canMarkNoShow =
              ["pending", "confirmed"].includes(
                reservation.status,
              );

            const canCancel =
            ["pending", "confirmed", "waiting", "checked-in"].includes(
              reservation.status,
            ) && !reservation.orderId;

            const remainingAmount = Math.max(
              reservation.payment.amountDue -
                reservation.payment.amountPaid,
              0,
            );

            return (
              <article
                className="reservation-card"
                key={reservation.id}
              >
                <div className="reservation-card-header">
                  <div className="reservation-customer">
                    <h2>{reservation.customerName}</h2>
                    <p>
                      Reservation ID: {reservation.id}
                    </p>
                  </div>

                  <StatusBadge status={reservation.status} />
                </div>

                <div className="reservation-details">
                  <InfoItem
                    label="Table"
                    value={
                      table
                        ? `Table ${table.number}`
                        : reservation.tableId
                    }
                  />

                  <InfoItem
                    label="Date"
                    value={reservation.slot.date}
                  />

                  <InfoItem
                    label="Time"
                    value={`${reservation.slot.startTime} - ${reservation.slot.endTime}`}
                  />

                  <InfoItem
                    label="Party Size"
                    value={String(reservation.partySize)}
                  />

                  <InfoItem
                    label="Physical Table"
                    value={table?.status ?? "Unknown"}
                  />

                  <InfoItem
                    label="Payment"
                    value={getPaymentLabel(
                      reservation.payment.status,
                    )}
                  />

                  <InfoItem
                    label="Amount Due"
                    value={`₹${reservation.payment.amountDue}`}
                  />

                  <InfoItem
                    label="Amount Paid"
                    value={`₹${reservation.payment.amountPaid}`}
                  />

                  <InfoItem
                    label="Remaining"
                    value={`₹${remainingAmount}`}
                  />

                  <InfoItem
                    label="Payment Method"
                    value={reservation.payment.method}
                  />

                  {reservation.payment.transactionId && (
                    <InfoItem
                      label="Transaction"
                      value={reservation.payment.transactionId}
                    />
                  )}
                </div>

                {isOperational && !tableReady && table && (
                  <div className="reservation-notice reservation-notice-warning">
                    <strong>Table not ready</strong>
                    <p>
                      Table {table.number} is currently{" "}
                      {table.status}. The customer can wait in
                      the Waiting Lounge.
                    </p>
                  </div>
                )}

                {reservation.status === "waiting" && (
                  <div className="reservation-notice reservation-notice-info">
                    <strong>Waiting Lounge</strong>
                    <p>
                      Manage table assignment and seating from
                      the Queue Management page.
                    </p>
                  </div>
                )}

                  <div className="reservation-actions">
                    {isOperational && reservation.status === "pending" && (
                      <button
                        type="button"
                        className="reservation-button reservation-button-primary"
                        onClick={() => {
                          const ok = confirmReservation(reservation.id);
                          if (!ok) {
                            window.alert(
                              "Could not confirm this reservation right now.",
                            );
                          }
                        }}
                      >
                        Confirm Booking
                      </button>
                    )}

                    {isOperational && canCheckIn && tableReady && (
                      <button
                        type="button"
                        className="reservation-button reservation-button-primary"
                        onClick={() =>
                          handleCheckIn(reservation.id)
                        }
                      >
                        Mark Arrived (Check In)
                      </button>
                    )}

                    {reservation.status === "checked-in" &&
                      !reservation.orderId && (
                        <Link
                          to={`/staff/billing?reservationId=${encodeURIComponent(
                            reservation.id,
                          )}`}
                          className="reservation-button reservation-button-primary"
                          style={{ textDecoration: "none" }}
                        >
                          Seat &amp; Create Order →
                        </Link>
                      )}

                    {reservation.orderId && (
                      <Link
                        to={`/staff/orders/${encodeURIComponent(
                          reservation.orderId,
                        )}`}
                        className="reservation-button reservation-button-primary"
                        style={{ textDecoration: "none" }}
                      >
                        Open Order #{reservation.orderId} →
                      </Link>
                    )}

                    {isOperational && canSendToWaiting && !tableReady && (
                      <button
                        type="button"
                        className="reservation-button reservation-button-waiting"
                        onClick={() =>
                          handleSendToWaiting(reservation.id)
                        }
                      >
                        Send to Waiting
                      </button>
                    )}

                    {isOperational && remainingAmount > 0 && (
                      <>
                        <button
                          type="button"
                          className="reservation-button reservation-button-outline"
                          onClick={async () => {
                            const ok = await recordReservationPayment(
                              reservation.id,
                              reservation.payment.amountDue,
                              "upi",
                            );
                            window.alert(
                              ok
                                ? `Verified UPI advance payment (₹${reservation.payment.amountDue}) for ${reservation.id}.`
                                : "Could not record reservation payment.",
                            );
                          }}
                        >
                          Verify UPI (₹{remainingAmount})
                        </button>
                        <button
                          type="button"
                          className="reservation-button reservation-button-outline"
                          onClick={async () => {
                            const ok = await recordReservationPayment(
                              reservation.id,
                              reservation.payment.amountDue,
                              "cash",
                            );
                            window.alert(
                              ok
                                ? `Recorded cash advance payment (₹${reservation.payment.amountDue}) for ${reservation.id}.`
                                : "Could not record reservation payment.",
                            );
                          }}
                        >
                          Cash Paid (₹{remainingAmount})
                        </button>
                      </>
                    )}

                    {reservation.status === "checked-in" &&
                      !reservation.orderId && (
                        <button
                          type="button"
                          className="reservation-button reservation-button-outline"
                          onClick={() => {
                            completeReservation(reservation.id);
                          }}
                        >
                          Mark Completed
                        </button>
                      )}

                    <button
                      type="button"
                      className="reservation-button reservation-button-outline"
                      onClick={() => setSlipReservation(reservation)}
                    >
                      <Printer size={14} style={{ marginRight: "5px" }} />
                      Copy / Print Slip
                    </button>

                    {isOperational && canMarkNoShow && (
                      <button
                        type="button"
                        className="reservation-button reservation-button-danger"
                        onClick={() =>
                          handleNoShow(reservation.id)
                        }
                      >
                        Mark No-show
                      </button>
                    )}

                    {isOperational && canCancel && (
                      <button
                        type="button"
                        className="reservation-button reservation-button-outline"
                        onClick={() =>
                          handleCancel(reservation.id)
                        }
                      >
                        Cancel Reservation
                      </button>
                    )}
                  </div>
              </article>
            );
          })}
        </div>
      )}

      {slipReservation && (
        <ReservationSlipModal
          reservation={slipReservation}
          settings={settings}
          table={getReservationTable(slipReservation.tableId)}
          onClose={() => setSlipReservation(null)}
        />
      )}
    </section>
  );
}

function SummaryCard({
  label,
  value,
}: {
  label: string;
  value: number;
}) {
  return (
    <div className="reservation-summary-card">
      <div className="reservation-summary-label">
        {label}
      </div>
      <strong className="reservation-summary-value">
        {value}
      </strong>
    </div>
  );
}

function FilterButton({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`reservation-filter-button ${
        active ? "is-active" : ""
      }`}
      aria-pressed={active}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function InfoItem({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="reservation-info-item">
      <div className="reservation-info-label">
        {label}
      </div>
      <strong className="reservation-info-value">
        {value}
      </strong>
    </div>
  );
}

function StatusBadge({
  status,
}: {
  status: string;
}) {
  const statusClass = status
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");

  const labels: Record<string, string> = {
    "no-show": "No-show",
    "checked-in": "Arrived (Checked In)",
    pending: "Pending",
    confirmed: "Confirmed",
    waiting: "Waiting",
    cancelled: "Cancelled",
    completed: "Completed",
  };

  return (
    <span
      className={`reservation-status-badge reservation-status-${statusClass}`}
    >
      {labels[status] ?? status}
    </span>
  );
}
