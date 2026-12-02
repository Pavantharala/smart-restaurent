
import { Link } from "react-router-dom";


import { useReservation } from "../../context/ReservationContext";
import { useTable } from "../../context/TableContext";
import { useSettings } from "../../context/SettingsContext";

import "./MyReservationsPage.css";

export default function MyReservationsPage() {
  const { reservations, cancelReservation } = useReservation();
  const { getTableById } = useTable();
  const { settings } = useSettings();

  // Sort newest reservations first.
  const sortedReservations = [...reservations].sort((a, b) => {
    const first = `${a.slot.date} ${a.slot.startTime}`;
    const second = `${b.slot.date} ${b.slot.startTime}`;

    return second.localeCompare(first);
  });

  // Ask for confirmation before cancelling.
  const handleCancel = async (reservationId: string) => {
    const confirmed = window.confirm(
      "Are you sure you want to cancel this reservation?",
    );

    if (confirmed) {
      await cancelReservation(reservationId);
    }
  };

  // Convert reservation status into readable text.
  const getStatusLabel = (status: string) => {
    switch (status) {
      case "pending":
        return "Pending";
      case "confirmed":
        return "Confirmed";
      case "waiting":
        return "Waiting";
      case "checked-in":
        return "Checked In";
      case "cancelled":
        return "Cancelled";
      case "completed":
        return "Completed";
      case "no-show":
        return "No Show";
      default:
        return status;
    }
  };

  if (sortedReservations.length === 0) {
    return (
      <div className="page-container my-reservations-page">
        <div className="card empty-state">
          <h1>My Reservations</h1>
          <p>You do not have any table reservations yet.</p>

          <Link to="/reserve-table" className="button">
            Reserve a Table
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container my-reservations-page">
      <div className="page-header">
        <div>
          <h1>My Reservations</h1>
          <p>View and manage your table reservations.</p>
        </div>

        <Link to="/reserve-table" className="button">
          Reserve Another Table
        </Link>
      </div>

      <div className="reservation-list">
        {sortedReservations.map((reservation) => {
          const table = getTableById(reservation.tableId);

          const amountDue = reservation.payment?.amountDue ?? 0;
          const amountPaid = reservation.payment?.amountPaid ?? 0;

          const remainingAmount = Math.max(
            0,
            amountDue - amountPaid,
          );

          const paymentStatus = reservation.payment?.status;

          // Only offer UPI when it is enabled and configured.
          const validUpiId =
            /^[A-Za-z0-9._-]{2,100}@[A-Za-z0-9.-]{2,64}$/.test(
              settings.upiId.trim(),
            );

          const canPayByUpi =
            settings.upiPaymentsEnabled &&
            validUpiId &&
            remainingAmount > 0 &&
            paymentStatus !== "fully-paid" &&
            paymentStatus !== "refunded" &&
            reservation.status !== "cancelled" &&
            reservation.status !== "completed" &&
            reservation.status !== "no-show";

          const upiPaymentUri = canPayByUpi
  ? `upi://pay?${new URLSearchParams({
      pa: settings.upiId.trim(),
      pn: settings.upiPayeeName.trim(),
      am: remainingAmount.toFixed(2),
      cu: "INR",
      tn: `Reservation ${reservation.id}`,
    }).toString()}`
  : "";

          return (
            <div
              key={reservation.id}
              className="card reservation-card"
            >
              <div className="reservation-card-header">
                <div>
                  <h2>
                    {table
                      ? `Table ${table.number}`
                      : "Reserved Table"}
                  </h2>

                  <span>
                    Reservation ID: {reservation.id}
                  </span>
                </div>

                <span
                  className={`reservation-status status-${reservation.status}`}
                >
                  {getStatusLabel(reservation.status)}
                </span>
              </div>

              <div className="details-grid">
                <div className="detail-item">
                  <span>Date</span>
                  <strong>{reservation.slot.date}</strong>
                </div>

                <div className="detail-item">
                  <span>Time</span>
                  <strong>
                    {reservation.slot.startTime}
                    {" - "}
                    {reservation.slot.endTime}
                  </strong>
                </div>

                <div className="detail-item">
                  <span>Party Size</span>
                  <strong>{reservation.partySize}</strong>
                </div>

                <div className="detail-item">
                  <span>Payment</span>
                  <strong>
                    {paymentStatus === "fully-paid"
                      ? "Fully Paid"
                      : paymentStatus === "partially-paid"
                        ? "Partially Paid"
                        : "Not Paid"}
                  </strong>
                </div>

                <div className="detail-item">
                  <span>Amount Paid</span>
                  <strong>₹{amountPaid.toFixed(2)}</strong>
                </div>

                <div className="detail-item">
                  <span>Remaining</span>
                  <strong>₹{remainingAmount.toFixed(2)}</strong>
                </div>
              </div>

              <div className="reservation-card-actions">
                <Link
                  to={`/reservation-success/${reservation.id}`}
                  className="button secondary-button"
                >
                  View Details
                </Link>

                {canPayByUpi && upiPaymentUri && (
                  <a
                    className="button"
                    href={upiPaymentUri}
                  >
                    Pay Now / Open UPI App
                  </a>
                )}

                {(reservation.status === "pending" ||
                  reservation.status === "confirmed" ||
                  reservation.status === "waiting") && (
                  <button
                    type="button"
                    className="button danger-button"
                    onClick={() => handleCancel(reservation.id)}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
