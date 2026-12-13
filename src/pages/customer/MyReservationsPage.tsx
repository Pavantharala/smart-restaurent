import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { doc, getDoc } from "firebase/firestore";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Printer,
  Search,
  ShieldCheck,
  UtensilsCrossed,
} from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import { useReservation } from "../../context/ReservationContext";
import { useTable } from "../../context/TableContext";
import { useSettings } from "../../context/SettingsContext";
import { customerDb } from "../../firebase";
import type { TableReservation, TableReservationStatus } from "../../types/Table";
import { buildOrderMoreUrl } from "../../utils/addToOrderUrl";
import ReservationSlipModal from "../../components/reservations/ReservationSlipModal";

import "./MyReservationsPage.css";

interface LookupResult {
  reservationId: string;
  status: TableReservationStatus | "not-found";
  tableId?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  localReservation?: TableReservation;
  errorMessage?: string;
}

function getStatusLabel(status: string): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "confirmed":
      return "Confirmed";
    case "waiting":
      return "Waiting Lounge";
    case "checked-in":
      return "Arrived (Checked In)";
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

export default function MyReservationsPage() {
  const { continueAsGuest } = useAuth();
  const { reservations, cancelReservation } = useReservation();
  const { getTableById } = useTable();
  const { settings } = useSettings();

  const [lookupInput, setLookupInput] = useState("");
  const [isCheckingId, setIsCheckingId] = useState(false);
  const [lookupResult, setLookupResult] = useState<LookupResult | null>(null);
  const [slipReservation, setSlipReservation] =
    useState<TableReservation | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Sort newest reservations first.
  const sortedReservations = [...reservations].sort((a, b) => {
    const first = `${a.slot.date} ${a.slot.startTime}`;
    const second = `${b.slot.date} ${b.slot.startTime}`;

    return second.localeCompare(first);
  });

  const handleCopyId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setCopiedId(null);
    }
  };

  // Ask for confirmation before cancelling.
  const handleCancel = async (reservationId: string) => {
    const confirmed = window.confirm(
      "Are you sure you want to cancel this reservation?",
    );

    if (confirmed) {
      await cancelReservation(reservationId);
    }
  };

  const handleContinueWithId = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanedId = lookupInput.trim();
    if (!cleanedId) {
      setLookupResult({
        reservationId: "",
        status: "not-found",
        errorMessage: "Please enter your Reservation ID (e.g. ARDR26-1).",
      });
      return;
    }

    const localExact = reservations.find(
      (item) => item.id.toLowerCase() === cleanedId.toLowerCase(),
    );

    const canonicalInput = /^(ar|res|sc)/i.test(cleanedId)
      ? cleanedId.toUpperCase()
      : cleanedId;
    const targetId = localExact?.id ?? canonicalInput;

    setIsCheckingId(true);
    try {
      await continueAsGuest();

      const snap = await getDoc(
        doc(customerDb, "reservationAvailability", targetId),
      );

      if (!snap.exists()) {
        if (localExact) {
          setLookupResult({
            reservationId: localExact.id,
            status: localExact.status,
            tableId: localExact.tableId,
            date: localExact.slot.date,
            startTime: localExact.slot.startTime,
            endTime: localExact.slot.endTime,
            localReservation: localExact,
          });
          return;
        }

        setLookupResult({
          reservationId: cleanedId,
          status: "not-found",
          errorMessage: `No reservation found for ID "${cleanedId}". Please check your Reservation Slip and try again.`,
        });
        return;
      }

      const data = snap.data() as {
        id?: string;
        tableId?: string;
        date?: string;
        startTime?: string;
        endTime?: string;
        status?: TableReservationStatus;
      };

      const resolvedStatus =
        data.status ?? localExact?.status ?? "pending";

      setLookupResult({
        reservationId: data.id || targetId,
        status: resolvedStatus,
        tableId: data.tableId ?? localExact?.tableId,
        date: data.date ?? localExact?.slot.date,
        startTime: data.startTime ?? localExact?.slot.startTime,
        endTime: data.endTime ?? localExact?.slot.endTime,
        localReservation: localExact,
      });
    } catch (error) {
      if (localExact) {
        setLookupResult({
          reservationId: localExact.id,
          status: localExact.status,
          tableId: localExact.tableId,
          date: localExact.slot.date,
          startTime: localExact.slot.startTime,
          endTime: localExact.slot.endTime,
          localReservation: localExact,
        });
        return;
      }

      setLookupResult({
        reservationId: cleanedId,
        status: "not-found",
        errorMessage:
          error instanceof Error
            ? error.message
            : "Unable to verify Reservation ID right now. Please try again.",
      });
    } finally {
      setIsCheckingId(false);
    }
  };

  const renderContinueByIdSection = () => {
    const lookupTable = lookupResult?.tableId
      ? getTableById(lookupResult.tableId)
      : undefined;

    return (
      <section className="card reservation-continue-card">
        <div className="reservation-continue-header">
          <div>
            <span className="reservation-continue-eyebrow">
              ARRIVED AT CAFE?
            </span>
            <h2>Continue with My Reservation ID</h2>
            <p>
              Enter the Reservation ID from your Reservation Slip. Once our
              reception staff marks you <strong>Arrived (Checked In)</strong>,
              you can continue placing or adding to your order.
            </p>
          </div>
        </div>

        <form
          className="reservation-continue-form"
          onSubmit={(event) => void handleContinueWithId(event)}
        >
          <div className="reservation-continue-input-wrap">
            <Search size={17} />
            <input
              type="text"
              value={lookupInput}
              onChange={(event) => setLookupInput(event.target.value)}
              placeholder="Enter Reservation ID (e.g. ARDR26-1)"
              aria-label="Reservation ID"
            />
          </div>

          <button
            type="submit"
            className="button"
            disabled={isCheckingId}
          >
            {isCheckingId ? "Verifying..." : "Verify & Continue"}
            <ArrowRight size={16} />
          </button>
        </form>

        {lookupResult && (
          <div
            className={`reservation-lookup-result status-${lookupResult.status}`}
            role="status"
          >
            {lookupResult.status === "not-found" ? (
              <div>
                <strong>Reservation Not Found</strong>
                <p>{lookupResult.errorMessage}</p>
              </div>
            ) : lookupResult.status === "checked-in" ? (
              <div className="reservation-lookup-verified">
                <div className="reservation-lookup-copy">
                  <div className="reservation-lookup-title-row">
                    <CheckCircle2 size={18} />
                    <strong>
                      Arrived &amp; Checked In • {lookupResult.reservationId}
                    </strong>
                  </div>
                  <p>
                    {lookupTable
                      ? `Table ${lookupTable.number}`
                      : lookupResult.tableId || "Assigned Table"}{" "}
                    {lookupResult.date
                      ? `• ${lookupResult.date} (${lookupResult.startTime} - ${lookupResult.endTime})`
                      : ""}
                  </p>
                  {!lookupResult.localReservation && (
                    <p>
                      Our staff has verified your arrival. Open My Orders if
                      staff already created your table order, or use the browser
                      where you booked to redeem your advance online.
                    </p>
                  )}
                </div>

                <div className="reservation-lookup-actions">
                  {lookupResult.localReservation ? (
                    lookupResult.localReservation.orderId ? (
                      <>
                        <Link
                          to={`/orders/${encodeURIComponent(
                            lookupResult.localReservation.orderId,
                          )}`}
                          className="button"
                        >
                          View Order #{lookupResult.localReservation.orderId}
                        </Link>
                        <Link
                          to={buildOrderMoreUrl("/menu", {
                            addToOrderId:
                              lookupResult.localReservation.orderId,
                          })}
                          className="button secondary-button"
                        >
                          + Order More Items
                        </Link>
                      </>
                    ) : (
                      <Link
                        to={buildOrderMoreUrl("/menu", {
                          reservationId: lookupResult.localReservation.id,
                        })}
                        className="button"
                      >
                        <UtensilsCrossed size={16} />
                        Order Food &amp; Continue
                      </Link>
                    )
                  ) : (
                    <Link to="/orders" className="button">
                      Open My Orders
                      <ArrowRight size={16} />
                    </Link>
                  )}
                </div>
              </div>
            ) : ["pending", "confirmed", "waiting"].includes(
                lookupResult.status,
              ) ? (
              <div className="reservation-lookup-waiting">
                <div className="reservation-lookup-title-row">
                  <Clock size={18} />
                  <strong>
                    Waiting for Arrival Check-In ({getStatusLabel(lookupResult.status)})
                  </strong>
                </div>
                <p>
                  Reservation <strong>{lookupResult.reservationId}</strong> (
                  {lookupTable
                    ? `Table ${lookupTable.number}`
                    : lookupResult.tableId || "Table"}
                  {lookupResult.date
                    ? ` • ${lookupResult.date} ${lookupResult.startTime}`
                    : ""}
                  ) is valid, but staff has not marked you{" "}
                  <strong>Arrived (Checked In)</strong> yet. Please show your
                  Reservation Slip or ID at the reception desk when you arrive.
                </p>
              </div>
            ) : (
              <div>
                <strong>
                  Status: {getStatusLabel(lookupResult.status)}
                </strong>
                <p>
                  Reservation {lookupResult.reservationId} is marked as{" "}
                  {getStatusLabel(lookupResult.status)} and cannot be continued
                  for a new order.
                </p>
              </div>
            )}
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="page-container my-reservations-page">
      <div className="page-header">
        <div>
          <h1>My Reservations</h1>
          <p>
            Track your bookings, copy or print your Reservation Slip, and
            continue ordering once checked in.
          </p>
        </div>

        <Link to="/reserve-table" className="button">
          Reserve a Table
        </Link>
      </div>

      {renderContinueByIdSection()}

      {sortedReservations.length === 0 ? (
        <div className="card empty-state">
          <h2>No Bookings Found in This Browser</h2>
          <p>
            If you booked on this device, your reservations appear here
            automatically. If you booked earlier, enter your Reservation ID
            above or make a new table reservation.
          </p>

          <Link to="/reserve-table" className="button">
            Reserve a Table
          </Link>
        </div>
      ) : (
        <div className="reservation-list">
          {sortedReservations.map((reservation) => {
            const table = getTableById(reservation.tableId);

            const amountDue = reservation.payment?.amountDue ?? 0;
            const amountPaid = reservation.payment?.amountPaid ?? 0;

            const remainingAmount = Math.max(0, amountDue - amountPaid);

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

            const isCheckedIn = reservation.status === "checked-in";
            const isActiveBeforeArrival = [
              "pending",
              "confirmed",
              "waiting",
            ].includes(reservation.status);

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

                    <div className="reservation-id-line">
                      <span>Reservation ID: {reservation.id}</span>
                      <button
                        type="button"
                        className="reservation-inline-copy"
                        onClick={() => void handleCopyId(reservation.id)}
                      >
                        {copiedId === reservation.id ? (
                          <>
                            <Check size={12} />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy size={12} />
                            Copy ID
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <span
                    className={`reservation-status status-${reservation.status}`}
                  >
                    {getStatusLabel(reservation.status)}
                  </span>
                </div>

                {isActiveBeforeArrival && (
                  <div className="reservation-card-notice">
                    <ShieldCheck size={16} />
                    <span>
                      Please copy or print your Reservation Slip and show it at
                      reception upon arrival so our staff can verify your booking
                      and prevent unauthorized claims.
                    </span>
                  </div>
                )}

                {isCheckedIn && (
                  <div className="reservation-card-checkedin-note">
                    <CheckCircle2 size={16} />
                    <span>
                      Staff marked your booking as <strong>Arrived (Checked In)</strong>.
                      {reservation.orderId
                        ? ` Linked food order: ${reservation.orderId}.`
                        : " You can now order food with your reservation and advance credit."}
                    </span>
                  </div>
                )}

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
                  {isCheckedIn && reservation.orderId && (
                    <>
                      <Link
                        to={`/orders/${encodeURIComponent(reservation.orderId)}`}
                        className="button"
                      >
                        View Order #{reservation.orderId}
                      </Link>
                      <Link
                        to={buildOrderMoreUrl("/menu", {
                          addToOrderId: reservation.orderId,
                        })}
                        className="button secondary-button"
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
                      className="button"
                    >
                      <UtensilsCrossed size={16} />
                      Continue Order Food
                    </Link>
                  )}

                  <button
                    type="button"
                    className="button secondary-button"
                    onClick={() => setSlipReservation(reservation)}
                  >
                    <Printer size={15} />
                    Copy / Print Slip
                  </button>

                  <Link
                    to={`/reservation-success/${reservation.id}`}
                    className="button secondary-button"
                  >
                    <FileText size={15} />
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

                  {isActiveBeforeArrival && (
                    <button
                      type="button"
                      className="button danger-button"
                      onClick={() => void handleCancel(reservation.id)}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {slipReservation && (
        <ReservationSlipModal
          reservation={slipReservation}
          settings={settings}
          table={getTableById(slipReservation.tableId)}
          onClose={() => setSlipReservation(null)}
        />
      )}
    </div>
  );
}
