// ============================================================
// SMART CAFE - CUSTOMER LUCKY DRAW
// Phase 20.3: Customer entry and eligibility feedback.
//
// IMPORTANT:
// LuckyDrawProvider is provided globally in main.tsx.
// Do not create another provider inside this page.
// ============================================================

import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";

import { useSettings } from "../../context/SettingsContext";
import { useLuckyDraw } from "../../context/LuckyDrawContext";
import { useLuckyDrawWinnerVisibility } from "../../utils/luckyDrawVisibility";

import "./LuckyDrawPage.css";

// ============================================================
// PAGE CONTENT
// ============================================================

export default function LuckyDrawPage() {
  const { settings } = useSettings();

const {
  enterLuckyDraw,
  hasEntered,
  config,
  prizes,
  winner,
} = useLuckyDraw();

  const [orderId, setOrderId] = useState("");
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<
    "success" | "error" | ""
  >("");

  // ----------------------------------------------------------
  // HANDLE CUSTOMER ENTRY
  // ----------------------------------------------------------

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedId = orderId.trim();
    const canonicalId = /^(ar|sc)/i.test(trimmedId)
      ? trimmedId.toUpperCase()
      : trimmedId;

    const result = await enterLuckyDraw(canonicalId);

    setMessage(result.message);
    setMessageType(result.success ? "success" : "error");

    if (result.success) {
      setOrderId(canonicalId);
    }
  }

  // ----------------------------------------------------------
  // CAMPAIGN DATE DISPLAY
  // ----------------------------------------------------------

  const formatDate = (date: string) => {
    if (!date) {
      return "";
    }

    // Use a local date to avoid shifting the date due to UTC.
    const [year, month, day] = date.split("-").map(Number);

    if (!year || !month || !day) {
      return date;
    }

    return new Date(year, month - 1, day).toLocaleDateString(
      "en-IN",
      {
        day: "numeric",
        month: "short",
        year: "numeric",
      },
    );
  };

  const alreadyEntered =
    orderId.trim().length > 0 && hasEntered(orderId);

  const { isVisible: showWinnerBanner } = useLuckyDrawWinnerVisibility(
    winner,
    settings,
  );

  const winningOrderIds = winner
    ? winner.orderIds && winner.orderIds.length > 0
      ? winner.orderIds
      : [winner.orderId]
    : [];

  const winnerAnnouncement =
    showWinnerBanner && winner ? (
      <div className="lucky-draw-rules">
        <h2>
          {settings.luckyDrawAnnouncementTitle ||
            (winningOrderIds.length > 1
              ? "Official Lucky Draw Winners"
              : "Official Lucky Draw Winner")}
        </h2>

        {settings.luckyDrawAnnouncementMessage && (
          <p>{settings.luckyDrawAnnouncementMessage}</p>
        )}

        {winningOrderIds.length > 1 ? (
          <ul>
            {winningOrderIds.map((id, idx) => (
              <li key={id}>
                Prize Winner #{idx + 1}: <strong>{id}</strong>
              </li>
            ))}
          </ul>
        ) : (
          <p>
            Winning Order ID: <strong>{winner.orderId}</strong>
          </p>
        )}

        <p>
          Announced:{" "}
          {winner.drawnAt
            ? new Date(winner.drawnAt).toLocaleString("en-IN")
            : "Date unavailable"}
        </p>
      </div>
    ) : null;

  const ORDER_TYPE_DISPLAY: Record<string, string> = {
    "dine-in": "Dine-in",
    "waiting-lounge": "Waiting Lounge",
    takeaway: "Takeaway",
    "room-service": "Room Service",
  };
  const activeEligibleTypeLabels = (
    Array.isArray(config.eligibleOrderTypes) && config.eligibleOrderTypes.length > 0
      ? config.eligibleOrderTypes
      : ["dine-in", "waiting-lounge", "takeaway", "room-service"]
  )
    .map((t) => ORDER_TYPE_DISPLAY[t] ?? t)
    .join(", ");
  // ----------------------------------------------------------
  // DISABLED PAGE
  // ----------------------------------------------------------

  if (!settings.luckyDrawEnabled) {
    return (
      <section className="lucky-draw-page">
        <div className="lucky-draw-card">
          <div className="lucky-draw-icon">🎁</div>

          <h1>Lucky Draw</h1>

          <p className="lucky-draw-description">
            The Lucky Draw is currently unavailable.
            Please check again later.
          </p>
          {winnerAnnouncement}

          <Link className="lucky-draw-link" to="/">
            Back to Home
          </Link>
        </div>
      </section>
    );
  }

  // ----------------------------------------------------------
  // ENABLED PAGE
  // ----------------------------------------------------------

  return (
    <section className="lucky-draw-page">
      <div className="lucky-draw-card">
        <div className="lucky-draw-icon">🎉</div>

        <p className="lucky-draw-eyebrow">
          {settings.restaurantName.toUpperCase()} SPECIAL
        </p>

        <h1>Lucky Draw</h1>

        <p className="lucky-draw-description">
          Complete an eligible {settings.restaurantName} order and enter
          for a chance to participate in our Lucky Draw.
        </p>

        <div className="lucky-draw-status">
          <span className="lucky-draw-status-dot" />
          Lucky Draw is enabled
        </div>
        {winnerAnnouncement}

        {/* --------------------------------------------------
            CAMPAIGN DETAILS
        -------------------------------------------------- */}

        {(config.startDate || config.endDate) && (
          <div className="lucky-draw-rules">
            <h2>Campaign dates</h2>

            <p>
              {config.startDate
                ? `Starts: ${formatDate(config.startDate)}`
                : "Start date: No restriction"}
            </p>

            <p>
              {config.endDate
                ? `Ends: ${formatDate(config.endDate)}`
                : "End date: No restriction"}
            </p>
          </div>
        )}

        {/* --------------------------------------------------
            ENTRY RULES
        -------------------------------------------------- */}

        <div className="lucky-draw-rules">
          <h2>Entry rules</h2>

          <ul>
            <li>
              Eligible orders: <strong>{activeEligibleTypeLabels}</strong>.
            </li>

            <li>
              Minimum subtotal:{" "}
              <strong>
                ₹{config.minimumSubtotal.toLocaleString("en-IN")}
                {" "}before tax
              </strong>.
            </li>

            <li>
              Maximum subtotal:{" "}
              <strong>
                ₹{config.maximumSubtotal.toLocaleString("en-IN")}
              </strong>.
            </li>

            <li>
              At least one ordered item must be priced between{" "}
              <strong>
                ₹{config.minimumItemPrice.toLocaleString("en-IN")}
                {" "}and ₹
                {config.maximumItemPrice.toLocaleString("en-IN")}
              </strong>.
            </li>

            <li>
              Your order must have status{" "}
              <strong>Completed</strong>.
            </li>

            <li>
              <strong>One entry per order.</strong>
            </li>

            <li>
              Each qualifying order receives{" "}
              <strong>
                {config.ticketsPerEntry} ticket(s)
              </strong>.
            </li>
          </ul>
        </div>

        {/* --------------------------------------------------
            ACTIVE PRIZES
        -------------------------------------------------- */}

        {prizes.some((prize) => prize.active) && (
          <div className="lucky-draw-rules">
            <h2>Available prizes</h2>

            <ul>
              {prizes
                .filter((prize) => prize.active)
                .map((prize) => (
                  <li key={prize.id}>
                    <strong>{prize.name}</strong>
                    {prize.description
                      ? ` — ${prize.description}`
                      : ""}
                    {` (Quantity: ${prize.quantity})`}
                  </li>
                ))}
            </ul>
          </div>
        )}

        {/* --------------------------------------------------
            ENTRY FORM
        -------------------------------------------------- */}

        <form
          className="lucky-draw-form"
          onSubmit={handleSubmit}
        >
          <label htmlFor="lucky-draw-order-id">
            Enter your order ID
          </label>

          <input
            id="lucky-draw-order-id"
            name="orderId"
            type="text"
            value={orderId}
            onChange={(event) => {
              setOrderId(event.target.value);
              setMessage("");
              setMessageType("");
            }}
            placeholder="Example: ARDT1426-1 or ARDD1426-1"
            autoComplete="off"
            required
            disabled={alreadyEntered}
          />

          <button
            className="lucky-draw-enter-button"
            type="submit"
            disabled={alreadyEntered}
          >
            {alreadyEntered
              ? "Order Already Entered"
              : "Enter Lucky Draw"}
          </button>
        </form>

        {/* --------------------------------------------------
            ENTRY RESULT
        -------------------------------------------------- */}

        {message && (
          <p
            className={`lucky-draw-message ${
              messageType === "success"
                ? "is-success"
                : "is-error"
            }`}
            role="status"
            aria-live="polite"
          >
            {message}
          </p>
        )}

        {alreadyEntered && !message && (
          <p
            className="lucky-draw-message is-success"
            role="status"
          >
            This order has already been entered.
          </p>
        )}

        <p className="lucky-draw-footnote">
          Eligibility is checked against the order stored in
          {settings.restaurantName}. Keep your order ID for reference.
        </p>

        <Link className="lucky-draw-link" to="/orders">
          View My Orders
        </Link>
      </div>
    </section>
  );
}