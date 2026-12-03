import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  CreditCard,
  Gamepad2,
  MapPin,
  Plus,
  Printer,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";

import { useOrder } from "../../context/OrderContext";
import { useTable } from "../../context/TableContext";
import OrderStatusTracker from "../../components/orders/OrderStatusTracker";
import { formatCurrency } from "../../utils/formatCurrency";
import { useSettings } from "../../context/SettingsContext";
import { useGaming } from "../../context/GamingContext";
import { allGames } from "../../games/gameRegistry";

import "./OrderDetailsPage.css";

export default function OrderDetailsPage() {
  const { settings } = useSettings();
  const [copiedId, setCopiedId] = useState(false);

  // Get the order ID from the URL.
  const { orderId } = useParams<{ orderId: string }>();

  // Read order and table information from their contexts.
  const { getOrderById } = useOrder();
  const { getTableById } = useTable();

  // Read the gaming sessions directly from GamingContext.
  const { sessions } = useGaming();

  // Find the requested order.
  const order = orderId ? getOrderById(orderId) : undefined;

  // Find all gaming sessions connected to this order.
  const orderGamingSessions = order
    ? sessions
        .filter((session) => session.orderId === order.id)
        .sort(
          (a, b) =>
            new Date(b.startedAt).getTime() -
            new Date(a.startedAt).getTime(),
        )
    : [];

  // Prefer active, then closing, then the latest historical session.
  const gamingSession =
    orderGamingSessions.find((session) => session.status === "active") ??
    orderGamingSessions.find((session) => session.status === "closing") ??
    orderGamingSessions[0];

  // Convert the internal game ID into its readable game name.
  const gamingGame = gamingSession?.gameId
    ? allGames.find((game) => game.id === gamingSession.gameId)
    : undefined;

  // Format session timestamps for display.
  const formatGamingDate = (value?: string) => {
    if (!value) return "Not available";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "Not available";

    return date.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  // Handle copying the order ID to clipboard.
  const handleCopyOrderId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      setCopiedId(false);
    }
  };

  // Handle missing orders.
  if (!order) {
    return (
      <div className="order-details-empty-wrap">
        <section className="order-details-empty-card">
          <h1>Order Not Found</h1>

          <p>
            We could not find this order in your current session. Check your
            orders history or place a fresh order from the menu.
          </p>

          <div className="order-details-empty-actions">
            <Link to="/orders" className="primary-button">
              <ArrowLeft size={16} />
              Back to My Orders
            </Link>

            <Link to="/menu" className="secondary-button">
              <UtensilsCrossed size={16} />
              Browse Menu
            </Link>
          </div>
        </section>
      </div>
    );
  }

  // Find the original table using the existing table ID.
  const table = order.tableId ? getTableById(order.tableId) : undefined;

  // Format the order type.
  const orderTypeText =
    order.type === "dine-in"
      ? "Dine In"
      : order.type === "waiting-lounge"
        ? "Waiting Lounge"
        : "Takeaway";

  // Format the payment status.
  const paymentText =
    order.paymentStatus === "paid"
      ? "Paid"
      : order.paymentStatus === "pending"
        ? "Pending"
        : order.paymentStatus;

  // Format the current order status.
  const statusText = order.status
    .replace(/-/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

  // Format order date and time.
  const orderDate = new Date(order.createdAt);

  const formattedDate = orderDate.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const formattedTime = orderDate.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });

  // Only active dine-in and waiting-lounge orders can receive more items.
  const canOrderMore =
    (order.type === "dine-in" || order.type === "waiting-lounge") &&
    order.status !== "completed" &&
    order.status !== "cancelled";

  // Show Waiting Lounge shortcut for active waiting-lounge orders.
  const showWaitingLoungeShortcut =
    order.type === "waiting-lounge" &&
    order.status !== "completed" &&
    order.status !== "cancelled";

  // Preserve the original order ID when opening the menu.
  const orderMoreUrl = `/menu?addToOrder=${encodeURIComponent(order.id)}`;

  // Check whether the configured UPI ID is valid.
  const isValidUpiId =
    /^[A-Za-z0-9._-]{2,100}@[A-Za-z0-9.-]{2,64}$/.test(
      settings.upiId?.trim() || "",
    );

  // Pay Now is available only for eligible pending orders.
  const canPayByUpi =
    settings.upiPaymentsEnabled &&
    isValidUpiId &&
    order.paymentStatus === "pending" &&
    order.status !== "cancelled" &&
    Number.isFinite(order.totalAmount) &&
    order.totalAmount > 0;

  // Create the UPI payment link using the actual order amount.
  const upiPaymentUri = canPayByUpi
    ? `upi://pay?${new URLSearchParams({
        pa: settings.upiId.trim(),
        pn: settings.upiPayeeName?.trim() || settings.restaurantName,
        am: order.totalAmount.toFixed(2),
        cu: "INR",
        tn: `Order ${order.id}`,
      }).toString()}`
    : "";

  const totalItemCount = order.items.reduce(
    (sum, item) => sum + item.quantity,
    0,
  );

  const additionalBatches = order.additionalBatches ?? [];

  const activeAdditionalBatches = additionalBatches.filter(
    (batch) => batch.status !== "cancelled",
  );

  const additionalSubtotal = activeAdditionalBatches.reduce(
    (sum, batch) => sum + (Number(batch.subtotal) || 0),
    0,
  );

  const additionalTaxAmount = activeAdditionalBatches.reduce(
    (sum, batch) => sum + (Number(batch.taxAmount) || 0),
    0,
  );

  const additionalTotalAmount = activeAdditionalBatches.reduce(
    (sum, batch) => sum + (Number(batch.totalAmount) || 0),
    0,
  );

  const combinedGrandTotal =
    (Number(order.totalAmount) || 0) + additionalTotalAmount;

  const getBatchUpiUri = (batchId: string, amount: number) =>
    settings.upiPaymentsEnabled && isValidUpiId && amount > 0
      ? `upi://pay?${new URLSearchParams({
          pa: settings.upiId.trim(),
          pn: settings.upiPayeeName?.trim() || settings.restaurantName,
          am: amount.toFixed(2),
          cu: "INR",
          tn: `Additional items ${order.id} (${batchId})`,
        }).toString()}`
      : "";

  return (
    <div className="page-container">
      <section className="order-details-page">
        {/* PAGE HEADER + QUICK ACTIONS */}
        <div className="order-details-top">
          <div className="page-header">
            <p className="page-eyebrow">
              {settings.restaurantName.toUpperCase()}
            </p>

            <h1>Order Details</h1>

            <p>Track your order and view all order information.</p>
          </div>

          <div className="order-details-top-actions">
            <Link to="/orders" className="secondary-button">
              <ArrowLeft size={16} />
              My Orders
            </Link>

            <button
              type="button"
              className={`secondary-button${copiedId ? " is-copied" : ""}`}
              onClick={() => void handleCopyOrderId(order.id)}
            >
              {copiedId ? <Check size={16} /> : <Copy size={16} />}
              {copiedId ? "Copied ID" : "Copy Order ID"}
            </button>

            <button
              type="button"
              className="secondary-button"
              onClick={() => window.print()}
            >
              <Printer size={16} />
              Print Receipt
            </button>
          </div>
        </div>

        <div className="order-details-stack">
          {/* ORDER INFORMATION */}
          <section className="order-details-card">
            <div className="order-details-header">
              <div className="order-details-meta-row">
                <div className="order-details-meta-item">
                  <span>Order ID</span>
                  <strong className="order-details-id-code">{order.id}</strong>
                </div>

                <div className="order-details-meta-item">
                  <span>Date</span>
                  <strong>{formattedDate}</strong>
                </div>

                <div className="order-details-meta-item">
                  <span>Time</span>
                  <strong>{formattedTime}</strong>
                </div>
              </div>

              <div className="order-details-badges">
                <span className={`order-detail-pill status-${order.status}`}>
                  {statusText}
                </span>

                <span
                  className={`order-detail-pill payment-${order.paymentStatus}`}
                >
                  Payment: {paymentText}
                </span>
              </div>
            </div>

            <div className="order-info-grid">
              <div className="order-info-cell">
                <span>Customer</span>
                <strong>{order.customer.name}</strong>
              </div>

              <div className="order-info-cell">
                <span>Order Type</span>
                <strong>{orderTypeText}</strong>
              </div>

              {order.type === "dine-in" && (
                <div className="order-info-cell">
                  <span>Table</span>
                  <strong>
                    <span className="order-details-table-pill">
                      <MapPin size={13} />
                      {table
                        ? `Table ${table.number}`
                        : order.tableId || "Not assigned"}
                    </span>
                  </strong>
                </div>
              )}

              <div className="order-info-cell">
                <span>Payment</span>
                <strong>{paymentText}</strong>
              </div>

              <div className="order-info-cell">
                <span>Payment Method</span>
                <strong>{order.paymentMethod.toUpperCase()}</strong>
              </div>

              <div className="order-info-cell">
                <span>Current Status</span>
                <strong>{statusText}</strong>
              </div>
            </div>
          </section>

          {/* CENTRALIZED ORDER STATUS TRACKER */}
          <OrderStatusTracker order={order} />

          {/* GAMING LOUNGE SESSION DETAILS */}
          {gamingSession && (
            <section className="order-details-card">
              <div className="section-heading">
                <h2>Gaming Lounge Session</h2>

                <div className="order-details-badges">
                  <span
                    className={`order-detail-pill session-${gamingSession.status}`}
                  >
                    {gamingSession.status
                      .replace(/-/g, " ")
                      .replace(/\b\w/g, (letter) => letter.toUpperCase())}
                  </span>

                  <Link
                    to={`/games?session=${encodeURIComponent(gamingSession.id)}`}
                    className="primary-button"
                  >
                    <Gamepad2 size={16} />
                    Open Gaming Lounge
                  </Link>
                </div>
              </div>

              <div className="order-info-grid">
                <div className="order-info-cell">
                  <span>Session ID</span>
                  <strong className="order-details-id-code">
                    {gamingSession.id}
                  </strong>
                </div>

                <div className="order-info-cell">
                  <span>Game</span>
                  <strong>
                    {gamingGame?.name ||
                      gamingSession.gameId ||
                      "Not selected"}
                  </strong>
                </div>

                <div className="order-info-cell">
                  <span>Gaming Mode</span>
                  <strong>
                    {gamingSession.mode === "single-player"
                      ? "Single Player"
                      : "Multiplayer"}
                  </strong>
                </div>

                <div className="order-info-cell">
                  <span>Session Status</span>
                  <strong>
                    {gamingSession.status
                      .replace(/-/g, " ")
                      .replace(/\b\w/g, (letter) => letter.toUpperCase())}
                  </strong>
                </div>

                {gamingSession.playerCount !== undefined && (
                  <div className="order-info-cell">
                    <span>Players</span>
                    <strong>{gamingSession.playerCount}</strong>
                  </div>
                )}

                <div className="order-info-cell">
                  <span>Started At</span>
                  <strong>{formatGamingDate(gamingSession.startedAt)}</strong>
                </div>

                <div className="order-info-cell">
                  <span>Expires At</span>
                  <strong>{formatGamingDate(gamingSession.expiresAt)}</strong>
                </div>

                {gamingSession.endedAt && (
                  <div className="order-info-cell">
                    <span>Ended At</span>
                    <strong>{formatGamingDate(gamingSession.endedAt)}</strong>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* ORDERED ITEMS */}
          <section className="order-details-card">
            <div className="section-heading">
              <h2>Ordered Items</h2>
              <span className="order-items-count">
                {totalItemCount} {totalItemCount === 1 ? "item" : "items"}
              </span>
            </div>

            <div className="order-items">
              {order.items.map((item, index) => (
                <div
                  key={`${order.id}-${item.menuItemId}-${index}`}
                  className="order-item-row"
                >
                  <div className="order-item-main">
                    <strong>{item.name}</strong>

                    <div className="order-item-meta">
                      <span>Qty: {item.quantity}</span>
                      <span>
                        Unit Price: {formatCurrency(item.unitPrice)}
                      </span>
                      {item.customizations.length > 0 && (
                        <span>
                          Customizations:{" "}
                          {item.customizations
                            .map((customization) => customization.name)
                            .join(", ")}
                        </span>
                      )}
                    </div>
                  </div>

                  <strong className="order-item-price">
                    {formatCurrency(item.unitPrice * item.quantity)}
                  </strong>
                </div>
              ))}
            </div>
          </section>

          {/* ADDITIONAL ITEMS & BATCHES */}
          {(additionalBatches.length > 0 ||
            order.additionalItems.length > 0) && (
            <section className="order-details-card">
              <div className="section-heading">
                <h2>Additional Items Added</h2>
                <span className="order-items-count">
                  {additionalBatches.length > 0
                    ? `${additionalBatches.length} ${
                        additionalBatches.length === 1 ? "batch" : "batches"
                      }`
                    : `${order.additionalItems.length} ${
                        order.additionalItems.length === 1 ? "item" : "items"
                      }`}
                </span>
              </div>

              {additionalBatches.length > 0 ? (
                <div className="order-batches-list">
                  {additionalBatches.map((batch, batchIndex) => {
                    const batchStatusText = batch.status
                      .replace(/-/g, " ")
                      .replace(/\b\w/g, (letter) => letter.toUpperCase());

                    const batchPaymentText =
                      batch.paymentStatus === "paid" ? "Paid" : "Pending";

                    const batchUpiUri =
                      batch.paymentStatus === "pending" &&
                      batch.status !== "cancelled"
                        ? getBatchUpiUri(batch.id, batch.totalAmount)
                        : "";

                    return (
                      <div key={batch.id} className="order-batch-card">
                        <div className="order-batch-header">
                          <div>
                            <strong>Additional Batch {batchIndex + 1}</strong>
                            <span className="order-batch-date">
                              {formatGamingDate(batch.createdAt)} •{" "}
                              {batch.paymentMethod.toUpperCase()}
                            </span>
                          </div>

                          <div className="order-details-badges">
                            <span
                              className={`order-detail-pill status-${batch.status}`}
                            >
                              {batchStatusText}
                            </span>

                            <span
                              className={`order-detail-pill payment-${batch.paymentStatus}`}
                            >
                              Payment: {batchPaymentText}
                            </span>
                          </div>
                        </div>

                        <div className="order-items">
                          {batch.items.map((item, itemIndex) => (
                            <div
                              key={`${batch.id}-${item.menuItemId}-${itemIndex}`}
                              className="order-item-row"
                            >
                              <div className="order-item-main">
                                <strong>{item.name}</strong>

                                <div className="order-item-meta">
                                  <span>Qty: {item.quantity}</span>
                                  <span>
                                    Unit Price: {formatCurrency(item.unitPrice)}
                                  </span>
                                  {item.customizations.length > 0 && (
                                    <span>
                                      Customizations:{" "}
                                      {item.customizations
                                        .map((c) => c.name)
                                        .join(", ")}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <strong className="order-item-price">
                                {formatCurrency(item.unitPrice * item.quantity)}
                              </strong>
                            </div>
                          ))}
                        </div>

                        <div className="order-batch-footer">
                          <span>
                            Batch Total (incl. tax):{" "}
                            <strong>{formatCurrency(batch.totalAmount)}</strong>
                          </span>

                          {batchUpiUri && (
                            <a href={batchUpiUri} className="primary-button">
                              <CreditCard size={15} />
                              Pay Batch via UPI
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="order-items">
                  {order.additionalItems.map((item, index) => (
                    <div
                      key={`legacy-add-${item.menuItemId}-${index}`}
                      className="order-item-row"
                    >
                      <div className="order-item-main">
                        <strong>{item.name}</strong>
                        <div className="order-item-meta">
                          <span>Qty: {item.quantity}</span>
                          <span>
                            Unit Price: {formatCurrency(item.unitPrice)}
                          </span>
                        </div>
                      </div>

                      <strong className="order-item-price">
                        {formatCurrency(item.unitPrice * item.quantity)}
                      </strong>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* BILL SUMMARY */}
          <section className="order-summary-card">
            <h2>Bill Summary</h2>

            <div className="order-summary-row">
              <span>Original Subtotal</span>
              <strong>{formatCurrency(order.subtotal)}</strong>
            </div>

            <div className="order-summary-row">
              <span>Original Tax</span>
              <strong>{formatCurrency(order.taxAmount)}</strong>
            </div>

            {activeAdditionalBatches.length > 0 && (
              <>
                <div className="order-summary-row">
                  <span>Additional Items Subtotal</span>
                  <strong>{formatCurrency(additionalSubtotal)}</strong>
                </div>

                <div className="order-summary-row">
                  <span>Additional Items Tax</span>
                  <strong>{formatCurrency(additionalTaxAmount)}</strong>
                </div>
              </>
            )}

            {(order.reservationCreditApplied ?? 0) > 0 && (
              <div className="order-summary-row">
                <span>Reservation Advance Claimed</span>
                <strong style={{ color: "#15803d" }}>
                  -{formatCurrency(order.reservationCreditApplied ?? 0)}
                </strong>
              </div>
            )}

            <div className="order-total">
              <span>
                {activeAdditionalBatches.length > 0
                  ? "Combined Grand Total"
                  : "Total"}
              </span>
              <strong>{formatCurrency(combinedGrandTotal)}</strong>
            </div>

            {order.paymentStatus === "pending" &&
              order.status !== "cancelled" && (
                <p className="order-payment-note">
                  {canPayByUpi
                    ? "Payment is pending. You can pay directly via UPI below or at the counter."
                    : "Payment is pending. Please settle your bill at the cafe counter."}
                </p>
              )}
          </section>

          {/* PAGE ACTIONS */}
          <div className="order-details-actions">
            <div className="order-details-actions-group">
              <Link to="/orders" className="secondary-button">
                <ArrowLeft size={16} />
                Back to My Orders
              </Link>

              {showWaitingLoungeShortcut && (
                <Link to="/waiting-lounge" className="secondary-button">
                  <Clock size={16} />
                  Waiting Lounge
                </Link>
              )}

              {!canOrderMore && (
                <Link to="/menu" className="secondary-button">
                  <UtensilsCrossed size={16} />
                  Browse Menu
                </Link>
              )}

              {settings.luckyDrawEnabled &&
                order.paymentStatus === "paid" && (
                  <Link to="/lucky-draw" className="secondary-button">
                    <Sparkles size={16} />
                    Lucky Draw
                  </Link>
                )}
            </div>

            <div className="order-details-actions-group">
              {gamingSession && (
                <Link
                  to={`/games?session=${encodeURIComponent(gamingSession.id)}`}
                  className="primary-button"
                >
                  <Gamepad2 size={16} />
                  Gaming Lounge
                </Link>
              )}

              {canPayByUpi && (
                <a href={upiPaymentUri} className="primary-button">
                  <CreditCard size={16} />
                  Pay Now
                </a>
              )}

              {canOrderMore && (
                <Link to={orderMoreUrl} className="primary-button">
                  <Plus size={16} />
                  Order More
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
