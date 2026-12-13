
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Check,
  Copy,
  FileText,
  Printer,
  ShieldCheck,
} from "lucide-react";

import { useReservation } from "../../context/ReservationContext";
import { useTable } from "../../context/TableContext";
import { useSettings } from "../../context/SettingsContext";
import ReservationSlipModal from "../../components/reservations/ReservationSlipModal";
import { buildOrderMoreUrl } from "../../utils/addToOrderUrl";

import "./ReservationSuccessPage.css";

export default function ReservationSuccessPage() {
  // Read the restaurant name configured by admin.
  const { settings } = useSettings();

  const { reservationId } = useParams<{
    reservationId: string;
  }>();

  const navigate = useNavigate();

  const { getReservationById, cancelReservation } =
    useReservation();

  const { getTableById } = useTable();

  const [showSlipModal, setShowSlipModal] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  const reservation = reservationId
    ? getReservationById(reservationId)
    : undefined;

  // -------------------------------------------------------
  // RESERVATION NOT FOUND
  // -------------------------------------------------------

  if (!reservation) {
    return (
      <main className="reservation-success-page">
        <section className="reservation-not-found">
          <div className="reservation-not-found-icon">?</div>

          <span className="reservation-eyebrow">
            {settings.restaurantName.toUpperCase()}
          </span>

          <h1>Reservation Not Found</h1>

          <p>
            We couldn't find this reservation. It may have been removed
            or the reservation link may be incorrect.
          </p>

          <Link
            to="/reserve-table"
            className="reservation-primary-button"
          >
            Make a New Reservation
          </Link>
        </section>
      </main>
    );
  }

  // -------------------------------------------------------
  // RESERVATION DATA
  // -------------------------------------------------------

  const table = getTableById(reservation.tableId);

  const amountDue = reservation.payment?.amountDue ?? 0;
  const amountPaid = reservation.payment?.amountPaid ?? 0;

  const remainingAmount = Math.max(
    0,
    amountDue - amountPaid,
  );

  const isPending = reservation.status === "pending";
  const isConfirmed = reservation.status === "confirmed";
  const isCheckedIn = reservation.status === "checked-in";
  const isCancelled = reservation.status === "cancelled";

  const handleCopyReservationId = async () => {
    try {
      await navigator.clipboard.writeText(reservation.id);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      setCopiedId(false);
    }
  };

  // -------------------------------------------------------
  // CANCEL RESERVATION
  // -------------------------------------------------------

  const handleCancel = async () => {
    const confirmed = window.confirm(
      "Are you sure you want to cancel this reservation?",
    );

    if (!confirmed) return;

    const cancelled = await cancelReservation(reservation.id);

    if (!cancelled) {
      alert("This reservation could not be cancelled right now.");
      return;
    }

    alert("Reservation cancelled successfully.");

    navigate("/reservations");
  };

  // -------------------------------------------------------
  // STATUS LABEL
  // -------------------------------------------------------

  const getStatusLabel = () => {
    switch (reservation.status) {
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
        return reservation.status;
    }
  };

  // -------------------------------------------------------
  // PAYMENT LABELS
  // -------------------------------------------------------

  const getPaymentStatusLabel = () => {
    switch (reservation.payment?.status) {
      case "not-paid":
        return "Not Paid";
      case "partially-paid":
        return "Partially Paid";
      case "fully-paid":
        return "Fully Paid";
      case "refunded":
        return "Refunded";
      default:
        return "Not Paid";
    }
  };

  const getPaymentMethodLabel = () => {
    switch (reservation.payment?.method) {
      case "upi":
        return "UPI";
      case "card":
        return "Card";
      case "cash":
        return "Cash";
      case "no-payment":
        return "Pay Later";
      default:
        return "Pay Later";
    }
  };

  // -------------------------------------------------------
  // FORMATTING
  // -------------------------------------------------------

  const formatDate = (date: string) => {
    const parsedDate = new Date(`${date}T00:00:00`);

    if (Number.isNaN(parsedDate.getTime())) {
      return date;
    }

    return parsedDate.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  };

  const formatAmount = (amount: number) =>
    `₹${amount.toFixed(2)}`;

  // -------------------------------------------------------
  // PAGE
  // -------------------------------------------------------

  return (
    <main className="reservation-success-page">
      <div className="reservation-success-container">

        {/* RESERVATION STATUS HEADER */}

        <section
          className={`reservation-hero ${
            isPending ? "is-pending" : ""
          } ${isCancelled ? "is-cancelled" : ""}`}
        >
          <div className="reservation-hero-icon">
            {isCancelled ? "×" : isPending ? "…" : "✓"}
          </div>

          <span className="reservation-eyebrow">
            {settings.restaurantName.toUpperCase()}
          </span>

          <h1>
            {isCancelled
              ? "Reservation Cancelled"
              : isCheckedIn
                ? "Arrived & Checked In!"
                : isPending
                  ? "Reservation Request Received"
                  : isConfirmed
                    ? "Your Table Is Confirmed!"
                    : "Reservation Details"}
          </h1>

          <p>
            {isCancelled
              ? "This reservation has been cancelled."
              : isCheckedIn
                ? "Our staff has verified your arrival. You can now continue placing or adding to your food order below."
                : isPending
                  ? "Your reservation request has been recorded. Please wait for our restaurant staff to confirm your booking."
                  : isConfirmed
                    ? "Your table reservation is confirmed. We look forward to welcoming you!"
                    : "Your reservation details are available below."}
          </p>

          <div className="reservation-id-card">
            <span>YOUR RESERVATION ID</span>
            <strong>{reservation.id}</strong>
          </div>

          <div className="reservation-slip-quick-actions">
            <button
              type="button"
              className="reservation-slip-btn"
              onClick={() => void handleCopyReservationId()}
            >
              {copiedId ? <Check size={15} /> : <Copy size={15} />}
              {copiedId ? "Copied ID" : "Copy ID"}
            </button>

            <button
              type="button"
              className="reservation-slip-btn primary"
              onClick={() => setShowSlipModal(true)}
            >
              <FileText size={15} />
              Copy / Print Reservation Slip
            </button>
          </div>

          <div className="reservation-verification-notice" role="note">
            <ShieldCheck size={17} />
            <span>
              Please copy or print your Reservation Slip and keep your
              Reservation ID ready. Present it at the reception desk upon arrival
              so our staff can verify your booking and prevent unauthorized
              claims.
            </span>
          </div>

          <div
            className={`reservation-status-pill status-${reservation.status}`}
          >
            <span className="reservation-status-dot" />
            {getStatusLabel()}
          </div>
        </section>

        {showSlipModal && (
          <ReservationSlipModal
            reservation={reservation}
            settings={settings}
            table={table}
            onClose={() => setShowSlipModal(false)}
          />
        )}

        {/* BOOKING DETAILS */}

        <section className="reservation-info-card">
          <div className="reservation-section-heading">
            <div>
              <span className="reservation-eyebrow">
                YOUR BOOKING
              </span>

              <h2>Reservation Details</h2>
            </div>

            <span className="reservation-section-icon">▦</span>
          </div>

          <div className="reservation-details-grid">
            <div className="reservation-detail-item">
              <span>Customer Name</span>
              <strong>{reservation.customerName}</strong>
            </div>

            <div className="reservation-detail-item">
              <span>Table Number</span>
              <strong>
                {table
                  ? `Table ${table.number}`
                  : "Table unavailable"}
              </strong>
            </div>

            <div className="reservation-detail-item">
              <span>Reservation Date</span>
              <strong>{formatDate(reservation.slot.date)}</strong>
            </div>

            <div className="reservation-detail-item">
              <span>Time Slot</span>
              <strong>
                {reservation.slot.startTime} –{" "}
                {reservation.slot.endTime}
              </strong>
            </div>

            <div className="reservation-detail-item">
              <span>Number of Guests</span>
              <strong>
                {reservation.partySize}{" "}
                {reservation.partySize === 1
                  ? "Person"
                  : "People"}
              </strong>
            </div>

            <div className="reservation-detail-item">
              <span>Booking Status</span>
              <strong>{getStatusLabel()}</strong>
            </div>
          </div>
        </section>

        {/* PAYMENT DETAILS */}

        <section className="reservation-info-card">
          <div className="reservation-section-heading">
            <div>
              <span className="reservation-eyebrow">
                PAYMENT SUMMARY
              </span>

              <h2>Payment Details</h2>
            </div>

            <span className="reservation-section-icon">₹</span>
          </div>

          <div className="reservation-details-grid">
            <div className="reservation-detail-item">
              <span>Payment Status</span>
              <strong>{getPaymentStatusLabel()}</strong>
            </div>

            <div className="reservation-detail-item">
              <span>Payment Method</span>
              <strong>{getPaymentMethodLabel()}</strong>
            </div>

            <div className="reservation-detail-item">
              <span>Amount Due</span>
              <strong>{formatAmount(amountDue)}</strong>
            </div>

            <div className="reservation-detail-item">
              <span>Amount Paid</span>
              <strong>{formatAmount(amountPaid)}</strong>
            </div>

            <div className="reservation-detail-item reservation-remaining">
              <span>Remaining Amount</span>
              <strong>{formatAmount(remainingAmount)}</strong>
            </div>

            {reservation.payment?.transactionId && (
              <div className="reservation-detail-item">
                <span>Transaction Reference</span>

                <strong className="reservation-transaction-id">
                  {reservation.payment.transactionId}
                </strong>
              </div>
            )}

            {amountPaid > 0 && (
              <div className="reservation-detail-item">
                <span>Food Order Credit</span>
                <strong>
                  {reservation.orderId
                    ? `Claimed on ${reservation.orderId}`
                    : `${formatAmount(amountPaid)} claimable at checkout`}
                </strong>
              </div>
            )}
          </div>
        </section>

        {/* VISIT INFORMATION */}

        <section className="reservation-visit-card">
          <div className="reservation-visit-icon">i</div>

          <div>
            <h2>Before You Visit</h2>

            <ul>
              <li>
                Please arrive around your reservation start time.
              </li>

              <li>
                Please copy or print your Reservation Slip and present your
                Reservation ID at reception upon arrival so staff can mark you
                Checked In and prevent unauthorized claims.
              </li>

              <li>
                Once our staff marks you Checked In (Arrived), you can continue
                ordering food directly from My Reservations with your table and
                advance payment automatically linked.
              </li>

              <li>
                If your table is not ready yet, staff will assist you through the
                Waiting Lounge.
              </li>
            </ul>
          </div>
        </section>

        {/* ACTION BUTTONS */}

        <div className="reservation-success-actions">
          {isCheckedIn && reservation.orderId && (
            <>
              <Link
                to={`/orders/${encodeURIComponent(reservation.orderId)}`}
                className="reservation-primary-button"
              >
                View Order #{reservation.orderId}
              </Link>

              <Link
                to={buildOrderMoreUrl("/menu", {
                  addToOrderId: reservation.orderId,
                })}
                className="reservation-secondary-button"
              >
                + Order More Items
              </Link>
            </>
          )}

          {isCheckedIn && !reservation.orderId && (
            <Link
              to={buildOrderMoreUrl("/menu", {
                reservationId: reservation.id,
              })}
              className="reservation-primary-button"
            >
              Order Food &amp; Continue
              {amountPaid > 0 ? ` (Claim ${formatAmount(amountPaid)})` : ""}
            </Link>
          )}

          <button
            type="button"
            className="reservation-secondary-button"
            onClick={() => setShowSlipModal(true)}
          >
            <Printer size={16} />
            Copy / Print Slip
          </button>

          <Link
            to="/reservations"
            className={
              isCheckedIn
                ? "reservation-secondary-button"
                : "reservation-primary-button"
            }
          >
            Continue in My Reservations
          </Link>

          <Link
            to="/menu"
            className="reservation-secondary-button"
          >
            Browse Menu
          </Link>

          {(reservation.status === "pending" ||
            reservation.status === "confirmed") && (
            <button
              type="button"
              className="reservation-cancel-button"
              onClick={handleCancel}
            >
              Cancel Reservation
            </button>
          )}
        </div>

        <p className="reservation-footer-note">
          Thank you for choosing {settings.restaurantName}.
        </p>
      </div>
    </main>
  );
}
