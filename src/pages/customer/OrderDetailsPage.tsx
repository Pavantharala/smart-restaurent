import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  CreditCard,
  Gamepad2,
  MapPin,
  Plus,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";

import { useOrder } from "../../context/OrderContext";
import { useTable } from "../../context/TableContext";
import OrderStatusTracker from "../../components/orders/OrderStatusTracker";
import { formatCurrency } from "../../utils/formatCurrency";
import { buildOrderMoreUrl } from "../../utils/addToOrderUrl";
import {
  isItemPendingCustomerDecision,
  isItemUnavailableOrCancelled,
} from "../../utils/orderCancellation";
import { useSettings } from "../../context/SettingsContext";
import { useGaming } from "../../context/GamingContext";
import { allGames } from "../../games/gameRegistry";
import OrderReviewSection from "../../components/reviews/OrderReviewSection";

import "./OrderDetailsPage.css";

export default function OrderDetailsPage() {
  const { settings } = useSettings();
  const [copiedId, setCopiedId] = useState(false);
  const [upiRefInputs, setUpiRefInputs] = useState<Record<string, string>>({});
  const [submittingRefKey, setSubmittingRefKey] = useState<string | null>(null);
  const [refFeedback, setRefFeedback] = useState<Record<string, string>>({});

  // Get the order ID from the URL.
  const { orderId } = useParams<{ orderId: string }>();

  // Read order and table information from their contexts.
  const {
    getOrderById,
    acknowledgeItemCancellation,
    submitPaymentReference,
  } = useOrder();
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

  async function handleSubmitUpiRef(
    targetKey: string,
    targetType: "original" | "batch",
    batchId?: string,
  ) {
    if (!order) return;
    const rawValue = (upiRefInputs[targetKey] ?? "").trim();
    if (rawValue.length < 4) {
      setRefFeedback((prev) => ({
        ...prev,
        [targetKey]: "Please enter at least 4 characters from your UPI UTR / transaction ID.",
      }));
      return;
    }

    setSubmittingRefKey(targetKey);
    setRefFeedback((prev) => ({ ...prev, [targetKey]: "" }));
    try {
      await submitPaymentReference({
        orderId: order.id,
        reference: rawValue,
        targetType,
        batchId,
      });
      setRefFeedback((prev) => ({
        ...prev,
        [targetKey]:
          "Transaction reference submitted! Payment remains pending until staff verifies receipt in our UPI app.",
      }));
    } catch (error) {
      setRefFeedback((prev) => ({
        ...prev,
        [targetKey]:
          error instanceof Error
            ? error.message
            : "Unable to save reference. Please try again.",
      }));
    } finally {
      setSubmittingRefKey(null);
    }
  }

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
      : order.type === "room-service"
        ? `Room Service${order.roomServiceName ? ` · ${order.roomServiceName}` : ""}`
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

  // Dine-in, room-service, and waiting-lounge orders can receive additional items anytime;
  // takeaway orders can also add replacement items when an item became unavailable.
  const hasUnavailableItems = (order.pendingItemActionCount ?? 0) > 0;
  const canOrderMore =
    order.status !== "completed" &&
    order.status !== "cancelled" &&
    (order.type === "dine-in" ||
      order.type === "room-service" ||
      order.type === "waiting-lounge" ||
      hasUnavailableItems);

  const canAccessGames =
    order.status !== "completed" &&
    order.status !== "cancelled" &&
    (order.type === "dine-in" ||
      order.type === "room-service" ||
      order.type === "waiting-lounge");

  const canSelectReplacementForItem =
    order.status !== "completed" && order.status !== "cancelled";

  const showWaitingLoungeShortcut =
    order.type === "waiting-lounge" &&
    order.status !== "completed" &&
    order.status !== "cancelled";

  // Preserve the original order ID when opening the menu.
  const orderMoreUrl = buildOrderMoreUrl("/menu", { addToOrderId: order.id });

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

              {order.type === "room-service" && (
                <div className="order-info-cell">
                  <span>Room Delivery</span>
                  <strong>
                    {order.roomDeliveryStatus === "delivered"
                      ? `Delivered (${order.roomRunnerName || "Runner"})`
                      : order.roomDeliveryStatus === "dispatched"
                        ? `Out for Delivery (${order.roomRunnerName || "Runner"})`
                        : order.roomCallVerified
                          ? "Call Verified · Preparing"
                          : "Awaiting Staff Call Verification"}
                  </strong>
                </div>
              )}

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

          {/* UNAVAILABLE ITEM CUSTOMER DECISION NOTIFICATION */}
          {(order.items.some(isItemPendingCustomerDecision) ||
            additionalBatches.some(
              (batch) =>
                batch.status !== "cancelled" &&
                batch.items.some(isItemPendingCustomerDecision),
            )) && (
            <section
              className="order-details-card"
              role="alert"
              style={{
                border: "1px solid #f59e0b",
                background: "#fffbeb",
              }}
            >
              <div className="section-heading">
                <h2 style={{ color: "#92400e" }}>
                  Item Unavailable — Your Decision Needed
                </h2>
                <span
                  style={{
                    padding: "4px 10px",
                    borderRadius: "999px",
                    background: "rgba(180, 83, 9, 0.14)",
                    color: "#92400e",
                    fontSize: "12px",
                    fontWeight: 700,
                  }}
                >
                  Same Order #{order.id}
                </span>
              </div>

              <p
                style={{
                  margin: "0 0 14px",
                  fontSize: "13px",
                  color: "#78350f",
                  lineHeight: 1.5,
                }}
              >
                One or more items became unavailable in the kitchen. Your
                order total and GST have been recalculated automatically. No
                item is ever replaced without your approval.
              </p>

              <div style={{ display: "grid", gap: "10px" }}>
                {order.items.map((item, idx) =>
                  isItemPendingCustomerDecision(item) ? (
                    <div
                      key={`pending-orig-${item.lineId ?? item.menuItemId}-${idx}`}
                      style={{
                        padding: "12px",
                        borderRadius: "10px",
                        background: "#ffffff",
                        border: "1px solid #fde68a",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: "12px",
                      }}
                    >
                      <div>
                        <strong>
                          {item.quantity} × {item.name}
                        </strong>
                        <p
                          style={{
                            margin: "4px 0 0",
                            fontSize: "12px",
                            color: "#92400e",
                          }}
                        >
                          Reason: {item.cancellationReason || "Unavailable"}
                        </p>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          gap: "8px",
                          flexWrap: "wrap",
                        }}
                      >
                        <button
                          type="button"
                          className="primary-button"
                          onClick={() =>
                            void acknowledgeItemCancellation({
                              orderId: order.id,
                              targetType: "original",
                              itemIndex: idx,
                            })
                          }
                        >
                          Accept Cancellation &amp; Continue
                        </button>

                        {canSelectReplacementForItem && (
                          <Link
                            to={buildOrderMoreUrl("/menu", {
                              addToOrderId: order.id,
                              replaceName: item.name,
                              replaceIndex: idx,
                              replaceTarget: "original",
                            })}
                            className="secondary-button"
                          >
                            Choose Replacement Item
                          </Link>
                        )}
                      </div>
                    </div>
                  ) : null,
                )}

                {additionalBatches.map((batch) =>
                  batch.status !== "cancelled"
                    ? batch.items.map((item, idx) =>
                        isItemPendingCustomerDecision(item) ? (
                          <div
                            key={`pending-batch-${batch.id}-${idx}`}
                            style={{
                              padding: "12px",
                              borderRadius: "10px",
                              background: "#ffffff",
                              border: "1px solid #fde68a",
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              flexWrap: "wrap",
                              gap: "12px",
                            }}
                          >
                            <div>
                              <strong>
                                {item.quantity} × {item.name} (Additional Batch)
                              </strong>
                              <p
                                style={{
                                  margin: "4px 0 0",
                                  fontSize: "12px",
                                  color: "#92400e",
                                }}
                              >
                                Reason: {item.cancellationReason || "Unavailable"}
                              </p>
                            </div>

                            <div
                              style={{
                                display: "flex",
                                gap: "8px",
                                flexWrap: "wrap",
                              }}
                            >
                              <button
                                type="button"
                                className="primary-button"
                                onClick={() =>
                                  void acknowledgeItemCancellation({
                                    orderId: order.id,
                                    targetType: "batch",
                                    batchId: batch.id,
                                    itemIndex: idx,
                                  })
                                }
                              >
                                Accept Cancellation &amp; Continue
                              </button>

                              {canSelectReplacementForItem && (
                                <Link
                                  to={buildOrderMoreUrl("/menu", {
                                    addToOrderId: order.id,
                                    replaceName: item.name,
                                    replaceIndex: idx,
                                    replaceTarget: "batch",
                                    replaceBatchId: batch.id,
                                  })}
                                  className="secondary-button"
                                >
                                  Choose Replacement Item
                                </Link>
                              )}
                            </div>
                          </div>
                        ) : null,
                      )
                    : null,
                )}
              </div>
            </section>
          )}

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
              {order.items.map((item, index) => {
                const removed = isItemUnavailableOrCancelled(item);
                const awaitingDecision = isItemPendingCustomerDecision(item);
                return (
                  <div
                    key={`${order.id}-${item.lineId ?? item.menuItemId}-${index}`}
                    className="order-item-row"
                    style={
                      removed
                        ? {
                            opacity: 0.72,
                            background: "rgba(180, 35, 24, 0.04)",
                            padding: "10px",
                            borderRadius: "10px",
                          }
                        : undefined
                    }
                  >
                    <div className="order-item-main">
                      <strong
                        style={
                          removed
                            ? { textDecoration: "line-through" }
                            : undefined
                        }
                      >
                        {item.name}
                      </strong>

                      {removed && (
                        <span
                          style={{
                            display: "inline-block",
                            marginTop: "4px",
                            fontSize: "12px",
                            fontWeight: 700,
                            color: awaitingDecision ? "#b45309" : "#991b1b",
                          }}
                        >
                          {awaitingDecision
                            ? "Unavailable — Awaiting Your Approval"
                            : "Cancelled"}
                          {item.cancellationReason
                            ? ` (${item.cancellationReason})`
                            : ""}
                        </span>
                      )}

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

                    <strong
                      className="order-item-price"
                      style={
                        removed
                          ? { textDecoration: "line-through" }
                          : undefined
                      }
                    >
                      {formatCurrency(item.unitPrice * item.quantity)}
                    </strong>
                  </div>
                );
              })}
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
                            <strong>
                              {batch.isReplacement
                                ? `Replacement Batch ${batchIndex + 1}`
                                : `Additional Batch ${batchIndex + 1}`}
                            </strong>
                            {batch.isReplacement &&
                              batch.replacesItemNames &&
                              batch.replacesItemNames.length > 0 && (
                                <span
                                  style={{
                                    display: "block",
                                    fontSize: "12px",
                                    color: "#92400e",
                                    fontWeight: 600,
                                  }}
                                >
                                  Replaces: {batch.replacesItemNames.join(", ")}
                                </span>
                              )}
                            <span className="order-batch-date">
                              {formatGamingDate(batch.createdAt)} •{" "}
                              {batch.paymentMethod.toUpperCase()}
                            </span>
                          </div>

                          <div className="order-details-badges">
                            {batch.serviceType === "takeaway" && (
                              <span
                                className="order-detail-pill"
                                style={{
                                  background: "#fef3c7",
                                  color: "#92400e",
                                }}
                              >
                                Takeaway Parcel
                              </span>
                            )}
                            {batch.serviceType === "dine-in" && (
                              <span
                                className="order-detail-pill"
                                style={{
                                  background: "#e0f2fe",
                                  color: "#075985",
                                }}
                              >
                                Serve at Table
                              </span>
                            )}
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
                            {(batch.cancelledCreditApplied ?? 0) > 0 && (
                              <span
                                style={{
                                  display: "block",
                                  fontSize: "12px",
                                  color: "#15803d",
                                }}
                              >
                                Cancelled-item credit applied: -
                                {formatCurrency(
                                  batch.cancelledCreditApplied ?? 0,
                                )}
                              </span>
                            )}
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

                        {batch.paymentMethod === "upi" &&
                          batch.paymentStatus === "pending" &&
                          batch.status !== "cancelled" && (
                            <div
                              style={{
                                marginTop: "12px",
                                padding: "12px",
                                borderRadius: "10px",
                                background: "#f8fafc",
                                border: "1px solid #e2e8f0",
                                display: "grid",
                                gap: "8px",
                              }}
                            >
                              <div style={{ fontSize: "12px", color: "#334155" }}>
                                {order.batchPaymentReferences?.[batch.id]
                                  ?.reference ? (
                                  <span>
                                    Submitted UPI Ref:{" "}
                                    <strong>
                                      {
                                        order.batchPaymentReferences[batch.id]
                                          .reference
                                      }
                                    </strong>{" "}
                                    — <em>Awaiting Staff Verification</em>
                                  </span>
                                ) : (
                                  <span>
                                    After paying via UPI, enter your transaction
                                    reference / UTR below:
                                  </span>
                                )}
                              </div>
                              <div
                                style={{
                                  display: "flex",
                                  gap: "8px",
                                  flexWrap: "wrap",
                                }}
                              >
                                <input
                                  type="text"
                                  value={
                                    upiRefInputs[batch.id] ??
                                    order.batchPaymentReferences?.[batch.id]
                                      ?.reference ??
                                    ""
                                  }
                                  onChange={(event) =>
                                    setUpiRefInputs((prev) => ({
                                      ...prev,
                                      [batch.id]: event.target.value,
                                    }))
                                  }
                                  placeholder="Enter UPI UTR / Ref"
                                  maxLength={80}
                                  style={{
                                    flex: "1 1 200px",
                                    padding: "8px 10px",
                                    borderRadius: "8px",
                                    border: "1px solid #cbd5e1",
                                    font: "inherit",
                                    fontSize: "13px",
                                  }}
                                />
                                <button
                                  type="button"
                                  className="secondary-button"
                                  disabled={submittingRefKey === batch.id}
                                  onClick={() =>
                                    void handleSubmitUpiRef(
                                      batch.id,
                                      "batch",
                                      batch.id,
                                    )
                                  }
                                >
                                  {submittingRefKey === batch.id
                                    ? "Saving..."
                                    : "Submit UTR"}
                                </button>
                              </div>
                              {refFeedback[batch.id] && (
                                <p
                                  style={{
                                    margin: 0,
                                    fontSize: "12px",
                                    color: "#92400e",
                                  }}
                                >
                                  {refFeedback[batch.id]}
                                </p>
                              )}
                            </div>
                          )}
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

            {order.originalTotalAmount !== undefined &&
              order.originalTotalAmount !== order.totalAmount && (
                <div className="order-summary-row">
                  <span>Original Preserved Total</span>
                  <strong
                    style={{ textDecoration: "line-through", color: "#6b7280" }}
                  >
                    {formatCurrency(order.originalTotalAmount)}
                  </strong>
                </div>
              )}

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
                  : "Updated Total"}
              </span>
              <strong>{formatCurrency(combinedGrandTotal)}</strong>
            </div>

            {(order.eligibleRefundAmount ?? 0) > 0 && (
              <p
                style={{
                  marginTop: "12px",
                  padding: "10px 12px",
                  borderRadius: "10px",
                  background: "rgba(180, 35, 24, 0.08)",
                  color: "#991b1b",
                  fontSize: "13px",
                  fontWeight: 600,
                }}
              >
                Refund Eligible (from collected payment):{" "}
                {formatCurrency(order.eligibleRefundAmount ?? 0)} — please
                collect or confirm manual refund with cafe staff.
              </p>
            )}

            {order.paymentStatus === "pending" &&
              order.status !== "cancelled" && (
                <div
                  style={{
                    marginTop: "14px",
                    padding: "14px",
                    borderRadius: "12px",
                    background: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    display: "grid",
                    gap: "12px",
                  }}
                >
                  <p className="order-payment-note" style={{ margin: 0 }}>
                    {order.paymentMethod === "upi"
                      ? "Scan the cafe UPI QR below or tap Pay Now, then enter your transaction reference (UTR). Staff will verify receipt before marking your order paid."
                      : "Cash payment is pending. Please pay at the cafe counter — staff will confirm receipt once collected."}
                  </p>

                  {order.paymentMethod === "upi" &&
                    settings.upiPaymentsEnabled &&
                    order.totalAmount > 0 && (
                      <>
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "16px",
                            alignItems: "center",
                          }}
                        >
                          {settings.upiQrImage ? (
                            <img
                              src={settings.upiQrImage}
                              alt="Cafe UPI QR"
                              style={{
                                width: "130px",
                                height: "130px",
                                borderRadius: "10px",
                                border: "1px solid #cbd5e1",
                                objectFit: "contain",
                                background: "#fff",
                              }}
                            />
                          ) : upiPaymentUri ? (
                            <div
                              style={{
                                padding: "8px",
                                borderRadius: "10px",
                                background: "#ffffff",
                                border: "1px solid #cbd5e1",
                              }}
                            >
                              <QRCodeSVG
                                value={upiPaymentUri}
                                size={120}
                                level="M"
                              />
                            </div>
                          ) : null}

                          <div style={{ fontSize: "13px", color: "#334155" }}>
                            <div>
                              Pay to:{" "}
                              <strong>
                                {settings.upiPayeeName || settings.restaurantName}
                              </strong>
                            </div>
                            {settings.upiId && (
                              <div>
                                UPI ID: <code>{settings.upiId}</code>
                              </div>
                            )}
                            <div>
                              Amount:{" "}
                              <strong>
                                {formatCurrency(order.totalAmount)}
                              </strong>
                            </div>
                            {order.paymentReference && (
                              <div
                                style={{
                                  marginTop: "6px",
                                  color: "#92400e",
                                  fontWeight: 600,
                                }}
                              >
                                Submitted UTR:{" "}
                                <code>{order.paymentReference}</code> (Awaiting
                                Staff Verification)
                              </div>
                            )}
                          </div>
                        </div>

                        <div
                          style={{
                            display: "flex",
                            gap: "8px",
                            flexWrap: "wrap",
                          }}
                        >
                          <input
                            type="text"
                            value={
                              upiRefInputs.original ??
                              order.paymentReference ??
                              ""
                            }
                            onChange={(event) =>
                              setUpiRefInputs((prev) => ({
                                ...prev,
                                original: event.target.value,
                              }))
                            }
                            placeholder="Enter UPI Transaction Reference / UTR"
                            maxLength={80}
                            style={{
                              flex: "1 1 220px",
                              padding: "9px 11px",
                              borderRadius: "9px",
                              border: "1px solid #cbd5e1",
                              font: "inherit",
                              fontSize: "13px",
                              background: "#ffffff",
                            }}
                          />
                          <button
                            type="button"
                            className="secondary-button"
                            disabled={submittingRefKey === "original"}
                            onClick={() =>
                              void handleSubmitUpiRef("original", "original")
                            }
                          >
                            {submittingRefKey === "original"
                              ? "Submitting..."
                              : order.paymentReference
                                ? "Update UPI Ref"
                                : "Submit UPI Ref"}
                          </button>
                        </div>

                        {refFeedback.original && (
                          <p
                            style={{
                              margin: 0,
                              fontSize: "12px",
                              color: "#92400e",
                              fontWeight: 600,
                            }}
                          >
                            {refFeedback.original}
                          </p>
                        )}
                      </>
                    )}
                </div>
              )}

            {order.paymentStatus === "paid" && order.verifiedAt && (
              <p
                style={{
                  marginTop: "12px",
                  fontSize: "12px",
                  color: "#166534",
                  fontWeight: 600,
                }}
              >
                Payment verified on {formatGamingDate(order.verifiedAt)}
                {order.paymentReference
                  ? ` • Ref: ${order.paymentReference}`
                  : ""}
              </p>
            )}
          </section>

          {/* VERIFIED REVIEWS (COMPLETED ORDERS ONLY) */}
          <OrderReviewSection
            order={order}
            restaurantName={settings.restaurantName}
          />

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
              {(gamingSession || canAccessGames) && (
                <Link
                  to={
                    gamingSession
                      ? `/games?session=${encodeURIComponent(gamingSession.id)}&order=${encodeURIComponent(order.id)}`
                      : `/games?order=${encodeURIComponent(order.id)}`
                  }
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
