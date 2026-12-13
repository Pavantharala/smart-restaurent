import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Printer, Search } from "lucide-react";

import { useReservation } from "../../context/ReservationContext";
import { useTable } from "../../context/TableContext";
import { useQueue } from "../../context/QueueContext";
import { useSettings } from "../../context/SettingsContext";
import type { TableReservation } from "../../types/Table";
import { formatCurrency } from "../../utils/formatCurrency";
import ReservationSlipModal from "../../components/reservations/ReservationSlipModal";

import "../staff/StaffReservationsPage.css";

function formatDate(date: string): string {
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;

  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatTime(time: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return time;

  const period = hours >= 12 ? "PM" : "AM";
  const displayHour = hours % 12 || 12;

  return `${displayHour}:${String(minutes).padStart(2, "0")} ${period}`;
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

function getPaymentMethodLabel(method: string): string {
  switch (method) {
    case "upi":
      return "UPI";
    case "card":
      return "Card";
    case "cash":
      return "Cash";
    case "no-payment":
      return "Pay Later";
    default:
      return method;
  }
}

function getStatusLabel(status: string): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "confirmed":
      return "Confirmed";
    case "waiting":
      return "Waiting";
    case "checked-in":
      return "Arrived (Checked In)";
    case "cancelled":
      return "Cancelled";
    case "completed":
      return "Completed";
    case "no-show":
      return "No-show";
    default:
      return status;
  }
}

export default function AdminReservationsPage() {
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
  const { queue, addToQueue, cancelQueueEntry } = useQueue();
  const { settings } = useSettings();

  const [statusFilter, setStatusFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [slipReservation, setSlipReservation] =
    useState<TableReservation | null>(null);

  const filteredReservations = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();

    return reservations
      .filter((reservation) => {
        const matchesStatus =
          statusFilter === "all" || reservation.status === statusFilter;

        const matchesDate = !dateFilter || reservation.slot.date === dateFilter;

        const matchesSearch =
          !q ||
          reservation.id.toLowerCase().includes(q) ||
          reservation.customerName.toLowerCase().includes(q) ||
          (reservation.customerPhone || "").toLowerCase().includes(q);

        return matchesStatus && matchesDate && matchesSearch;
      })
      .sort((a, b) =>
        `${b.slot.date} ${b.slot.startTime}`.localeCompare(
          `${a.slot.date} ${a.slot.startTime}`,
        ),
      );
  }, [reservations, statusFilter, dateFilter, searchTerm]);

  const summary = useMemo(() => {
    return {
      total: reservations.length,
      pending: reservations.filter((item) => item.status === "pending").length,
      confirmed: reservations.filter((item) => item.status === "confirmed")
        .length,
      checkedIn: reservations.filter((item) => item.status === "checked-in")
        .length,
      cancelled: reservations.filter((item) => item.status === "cancelled")
        .length,
      noShow: reservations.filter((item) => item.status === "no-show").length,
    };
  }, [reservations]);

  function getTable(tableId: string) {
    return tables.find((table) => table.id === tableId);
  }

  function getActiveQueueEntry(reservationId: string) {
    return queue.find(
      (entry) =>
        entry.reservationId === reservationId &&
        ["waiting", "table-ready"].includes(entry.status),
    );
  }

  function handleConfirm(reservationId: string) {
    const reservation = reservations.find((item) => item.id === reservationId);
    if (!reservation || reservation.status !== "pending") {
      window.alert("Only pending reservations can be confirmed.");
      return;
    }

    const confirmed = confirmReservation(reservationId);
    if (!confirmed) {
      window.alert(
        "This reservation cannot be confirmed because the table has a conflicting reservation or the slot is no longer valid.",
      );
      return;
    }
    window.alert("Reservation confirmed successfully.");
  }

  function handleCheckIn(reservationId: string) {
    const reservation = reservations.find((item) => item.id === reservationId);
    if (!reservation) {
      window.alert("Reservation could not be found.");
      return;
    }

    if (reservation.status === "waiting") {
      window.alert(
        "This customer is in the Waiting Lounge. Confirm seating from Waiting Queue.",
      );
      return;
    }

    if (reservation.status !== "confirmed") {
      window.alert("Only confirmed reservations can be marked Arrived / Checked In.");
      return;
    }

    const table = getTable(reservation.tableId);
    if (!table || (table.status !== "available" && table.status !== "reserved")) {
      window.alert(
        `Table ${table?.number ?? reservation.tableId} is not ready yet. You can send the customer to the Waiting Lounge.`,
      );
      return;
    }

    const ok = checkInReservation(reservation.id);
    if (!ok) {
      window.alert("Check-in failed. Please refresh and check table status.");
      return;
    }

    window.alert(
      `Reservation ${reservation.id} marked Arrived (Checked In).`,
    );
  }

  function handleSendToWaiting(reservationId: string) {
    const reservation = reservations.find((item) => item.id === reservationId);
    if (!reservation || !["pending", "confirmed"].includes(reservation.status)) {
      window.alert(
        "Only pending or confirmed reservations can be sent to Waiting Lounge.",
      );
      return;
    }

    if (getActiveQueueEntry(reservation.id)) {
      window.alert("This reservation already has an active Waiting Lounge entry.");
      return;
    }

    let createdQueueId: string | null = null;
    try {
      const entry = addToQueue({
        customerId: reservation.id,
        orderId: reservation.orderId,
        reservationId: reservation.id,
        partySize: reservation.partySize,
        notifyWhenReady: true,
      });
      createdQueueId = entry.id;

      const updated = sendReservationToWaiting(reservation.id);
      if (!updated) {
        cancelQueueEntry(entry.id);
        window.alert("Could not move reservation to Waiting Lounge.");
        return;
      }

      window.alert(`Reservation ${reservation.id} moved to Waiting Lounge.`);
    } catch {
      if (createdQueueId) {
        cancelQueueEntry(createdQueueId);
      }
      window.alert("Failed to add customer to Waiting Lounge.");
    }
  }

  function handleNoShow(reservationId: string) {
    const reservation = reservations.find((item) => item.id === reservationId);
    if (!reservation || !["pending", "confirmed"].includes(reservation.status)) {
      window.alert("Only pending or confirmed reservations can be marked No-show.");
      return;
    }

    const table = getTable(reservation.tableId);
    const confirmed = window.confirm(
      `Mark reservation ${reservation.id} as NO-SHOW?\n\nCustomer: ${reservation.customerName}\nTable: ${table?.number ?? "-"}`,
    );
    if (!confirmed) return;

    const ok = markReservationNoShow(reservation.id);
    if (!ok) {
      window.alert("Could not mark reservation as no-show.");
      return;
    }

    const activeQueue = getActiveQueueEntry(reservation.id);
    if (activeQueue) {
      cancelQueueEntry(activeQueue.id);
    }
  }

  async function handleCancel(reservationId: string) {
    const reservation = reservations.find((item) => item.id === reservationId);
    if (!reservation) {
      window.alert("Reservation not found. Refresh and try again.");
      return;
    }

    const cancellableStatuses = [
      "pending",
      "confirmed",
      "waiting",
      "checked-in",
    ];

    if (
      !cancellableStatuses.includes(reservation.status) ||
      reservation.orderId
    ) {
      window.alert("This reservation cannot be cancelled from its current status.");
      return;
    }

    if (!window.confirm("Are you sure you want to cancel this reservation?")) {
      return;
    }

    try {
      const ok = await cancelReservation(reservationId);
      if (!ok) {
        window.alert(
          "Reservation cancellation was rejected. Please verify the reservation and queue.",
        );
        return;
      }
      window.alert("Reservation cancelled successfully.");
    } catch {
      window.alert("Reservation cancellation failed. Please refresh and try again.");
    }
  }

  return (
    <section className="staff-reservations-page">
      <header className="reservations-header">
        <p className="reservations-eyebrow">ADMIN CONTROL PANEL</p>
        <h1>Reservations &amp; Arrival Check-In</h1>
        <p className="reservations-subtitle">
          Verify reservation IDs on arrival, confirm bookings, manage advance
          payments, and link table orders.
        </p>
      </header>

      <div className="reservations-summary">
        <SummaryCard label="Total" value={summary.total} />
        <SummaryCard label="Pending" value={summary.pending} />
        <SummaryCard label="Confirmed" value={summary.confirmed} />
        <SummaryCard label="Arrived / Checked In" value={summary.checkedIn} />
        <SummaryCard label="Cancelled" value={summary.cancelled} />
        <SummaryCard label="No-show" value={summary.noShow} />
      </div>

      {/* SEARCH & FILTERS */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "10px",
          alignItems: "center",
          marginBottom: "20px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            padding: "9px 14px",
            borderRadius: "10px",
            border: "1px solid #d6d3d1",
            background: "#ffffff",
            flex: "1 1 260px",
            maxWidth: "420px",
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

        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          className="reservation-filter-button"
          aria-label="Filter reservations by status"
        >
          <option value="all">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="confirmed">Confirmed</option>
          <option value="waiting">Waiting Lounge</option>
          <option value="checked-in">Arrived (Checked In)</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
          <option value="no-show">No Show</option>
        </select>

        <input
          type="date"
          value={dateFilter}
          onChange={(event) => setDateFilter(event.target.value)}
          className="reservation-filter-button"
          aria-label="Filter reservations by date"
        />

        {(statusFilter !== "all" || dateFilter || searchTerm) && (
          <button
            type="button"
            className="reservation-filter-button"
            onClick={() => {
              setStatusFilter("all");
              setDateFilter("");
              setSearchTerm("");
            }}
          >
            Clear Filters
          </button>
        )}
      </div>

      {filteredReservations.length === 0 ? (
        <div className="reservations-empty">
          <h3>No reservations found</h3>
          <p>
            No bookings match the selected search or filters right now.
          </p>
        </div>
      ) : (
        <div className="reservations-list">
          {filteredReservations.map((reservation) => {
            const table = getTable(reservation.tableId);
            const tableReady =
              Boolean(table) &&
              (table?.status === "available" || table?.status === "reserved");

            const payment = reservation.payment;
            const amountDue = payment?.amountDue ?? 0;
            const amountPaid = payment?.amountPaid ?? 0;
            const remainingBalance = Math.max(0, amountDue - amountPaid);

            const isTerminal = ["cancelled", "completed", "no-show"].includes(
              reservation.status,
            );

            const canCancel =
              ["pending", "confirmed", "waiting", "checked-in"].includes(
                reservation.status,
              ) && !reservation.orderId;

            const statusClass = reservation.status
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-");

            return (
              <article key={reservation.id} className="reservation-card">
                <div className="reservation-card-header">
                  <div className="reservation-customer">
                    <h2>{reservation.customerName}</h2>
                    <p>
                      Reservation ID: <strong>{reservation.id}</strong>
                      {reservation.customerPhone
                        ? ` • ${reservation.customerPhone}`
                        : ""}
                    </p>
                  </div>

                  <span
                    className={`reservation-status-badge reservation-status-${statusClass}`}
                  >
                    {getStatusLabel(reservation.status)}
                  </span>
                </div>

                <div className="reservation-details">
                  <InfoItem
                    label="Table"
                    value={table ? `Table ${table.number}` : reservation.tableId}
                  />
                  <InfoItem
                    label="Date"
                    value={formatDate(reservation.slot.date)}
                  />
                  <InfoItem
                    label="Time Slot"
                    value={`${formatTime(reservation.slot.startTime)} - ${formatTime(reservation.slot.endTime)}`}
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
                    value={getPaymentStatusLabel(payment?.status ?? "not-paid")}
                  />
                  <InfoItem
                    label="Advance Due"
                    value={formatCurrency(amountDue)}
                  />
                  <InfoItem
                    label="Advance Paid"
                    value={formatCurrency(amountPaid)}
                  />
                  <InfoItem
                    label="Remaining"
                    value={formatCurrency(remainingBalance)}
                  />
                  <InfoItem
                    label="Method"
                    value={getPaymentMethodLabel(payment?.method ?? "no-payment")}
                  />
                  {payment?.transactionId && (
                    <InfoItem label="UPI Ref" value={payment.transactionId} />
                  )}
                  {reservation.orderId && (
                    <InfoItem label="Linked Order" value={reservation.orderId} />
                  )}
                </div>

                {!isTerminal && !tableReady && table && (
                  <div className="reservation-notice reservation-notice-warning">
                    <strong>Table not ready</strong>
                    <p>
                      Table {table.number} is currently {table.status}. Send the
                      guest to the Waiting Lounge or complete the active order
                      first.
                    </p>
                  </div>
                )}

                <div className="reservation-actions">
                  {reservation.status === "pending" && (
                    <button
                      type="button"
                      className="reservation-button reservation-button-primary"
                      onClick={() => handleConfirm(reservation.id)}
                    >
                      Confirm Booking
                    </button>
                  )}

                  {reservation.status === "confirmed" && tableReady && (
                    <button
                      type="button"
                      className="reservation-button reservation-button-primary"
                      onClick={() => handleCheckIn(reservation.id)}
                    >
                      Mark Arrived (Check In)
                    </button>
                  )}

                  {reservation.status === "checked-in" &&
                    !reservation.orderId && (
                      <Link
                        to={`/admin/orders/create?reservationId=${encodeURIComponent(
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
                      to={`/admin/orders/${encodeURIComponent(
                        reservation.orderId,
                      )}`}
                      className="reservation-button reservation-button-primary"
                      style={{ textDecoration: "none" }}
                    >
                      Open Order #{reservation.orderId} →
                    </Link>
                  )}

                  {["pending", "confirmed"].includes(reservation.status) &&
                    !tableReady && (
                      <button
                        type="button"
                        className="reservation-button reservation-button-waiting"
                        onClick={() => handleSendToWaiting(reservation.id)}
                      >
                        Send to Waiting
                      </button>
                    )}

                  {remainingBalance > 0 && !isTerminal && (
                    <>
                      <button
                        type="button"
                        className="reservation-button reservation-button-outline"
                        onClick={async () => {
                          const ok = await recordReservationPayment(
                            reservation.id,
                            amountDue,
                            "upi",
                          );
                          window.alert(
                            ok
                              ? `Verified UPI advance payment (${formatCurrency(amountDue)}) for ${reservation.id}.`
                              : "Could not record reservation payment.",
                          );
                        }}
                      >
                        Verify UPI ({formatCurrency(remainingBalance)})
                      </button>

                      <button
                        type="button"
                        className="reservation-button reservation-button-outline"
                        onClick={async () => {
                          const ok = await recordReservationPayment(
                            reservation.id,
                            amountDue,
                            "cash",
                          );
                          window.alert(
                            ok
                              ? `Recorded cash advance payment (${formatCurrency(amountDue)}) for ${reservation.id}.`
                              : "Could not record reservation payment.",
                          );
                        }}
                      >
                        Cash Paid ({formatCurrency(remainingBalance)})
                      </button>
                    </>
                  )}

                  {reservation.status === "checked-in" &&
                    !reservation.orderId && (
                      <button
                        type="button"
                        className="reservation-button reservation-button-outline"
                        onClick={() => completeReservation(reservation.id)}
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

                  {["pending", "confirmed"].includes(reservation.status) && (
                    <button
                      type="button"
                      className="reservation-button reservation-button-danger"
                      onClick={() => handleNoShow(reservation.id)}
                    >
                      Mark No-show
                    </button>
                  )}

                  {canCancel && (
                    <button
                      type="button"
                      className="reservation-button reservation-button-outline"
                      onClick={() => void handleCancel(reservation.id)}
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
          table={getTable(slipReservation.tableId)}
          onClose={() => setSlipReservation(null)}
        />
      )}
    </section>
  );
}

function SummaryCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="reservation-summary-card">
      <div className="reservation-summary-label">{label}</div>
      <strong className="reservation-summary-value">{value}</strong>
    </div>
  );
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="reservation-info-item">
      <div className="reservation-info-label">{label}</div>
      <strong className="reservation-info-value">{value}</strong>
    </div>
  );
}
