
//
// SMART CAFE - CUSTOMER ORDERS
//
// Phase 34.1 - Dynamic Restaurant Branding
// Payment Enhancement - Customer UPI Pay Now
//
// IMPORTANT:
// OrderContext remains the single source of truth.
// This page only displays existing order information.
// It does not create orders or update payment status.
//
// UPI payments remain pending until Staff/Admin verifies them.
//

import { useState } from "react";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { BedDouble, CheckCircle2, CreditCard, MapPin, Plus } from "lucide-react";

import { useOrder } from "../../context/OrderContext";
import { useTable } from "../../context/TableContext";
import { useSettings } from "../../context/SettingsContext";
import { formatCurrency } from "../../utils/formatCurrency";
import { buildOrderMoreUrl } from "../../utils/addToOrderUrl";
import {
  buildUpiPaymentUri,
  canOfferUpiPayment,
} from "../../utils/upiPayment";
import { isItemUnavailableOrCancelled } from "../../utils/orderCancellation";
import { useRoomQrSession } from "../../utils/roomQrSession";
import ItemPrepBadge from "../../components/orders/ItemPrepBadge";

import "./OrdersPage.css";

// CUSTOMER-FRIENDLY STATUS LABEL
function getStatusLabel(status: string) {
  switch (status) {
    case "created":
      return "Created";

    case "payment-pending":
      return "Payment Pending";

    case "confirmed":
      return "Confirmed";

    case "accepted":
      return "Accepted";

    case "preparing":
      return "Preparing";

    case "ready":
      return "Ready";

    case "served":
      return "Served";

    case "completed":
      return "Completed";

    case "cancelled":
      return "Cancelled";

    default:
      return status.replace(/-/g, " ");
  }
}

// CUSTOMER STATUS MESSAGE
function getStatusMessage(
  status: string,
  restaurantName: string,
) {
  switch (status) {
    case "created":
      return "Your order has been created.";

    case "payment-pending":
      return "Awaiting order confirmation / payment verification.";

    case "confirmed":
      return "Your order has been confirmed and is waiting for the kitchen.";

    case "accepted":
      return "The kitchen has accepted your order.";

    case "preparing":
      return "Your food is currently being prepared.";

    case "ready":
      return "Your order is ready.";

    case "served":
      return "Your order has been served.";

    case "completed":
      return `Your order is complete. Thank you for visiting ${restaurantName}.`;

    case "cancelled":
      return "This order has been cancelled.";

    default:
      return "Your order status has been updated.";
  }
}

// CSS-SAFE STATUS CLASS
function getStatusClass(status: string) {
  return status.toLowerCase().replace(/[^a-z0-9-]/g, "");
}

// PAYMENT LABEL
function getPaymentLabel(paymentStatus: string) {
  switch (paymentStatus) {
    case "paid":
      return "Paid";

    case "pending":
      return "Pending";

    case "failed":
      return "Failed";

    case "refunded":
      return "Refunded";

    case "partially-paid":
      return "Partially Paid";

    default:
      return paymentStatus.replace(/-/g, " ");
  }
}

// ORDER TYPE LABEL
function getOrderTypeLabel(type: string) {
  switch (type) {
    case "dine-in":
      return "Dine In";

    case "waiting-lounge":
      return "Waiting Lounge";

    case "room-service":
      return "Room Service";

    default:
      return "Takeaway";
  }
}

// DATE FORMAT
function formatOrderDate(dateValue: string | number | Date) {
  const date = new Date(dateValue);

  if (Number.isNaN(date.getTime())) {
    return {
      date: "Date unavailable",
      time: "",
    };
  }

  return {
    date: date.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),

    time: date.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
    }),
  };
}

// ORDER CARD
function OrderCard({
  order,
  getTableById,
  restaurantName,
  settings,
  onSubmitPaymentReference,
}: {
  order: ReturnType<typeof useOrder>["orders"][number];
  getTableById: ReturnType<typeof useTable>["getTableById"];
  restaurantName: string;
  settings: ReturnType<typeof useSettings>["settings"];
  onSubmitPaymentReference: ReturnType<typeof useOrder>["submitPaymentReference"];
}) {
  const [showUpiBox, setShowUpiBox] = useState(false);
  const [upiRefInput, setUpiRefInput] = useState("");
  const [submittingRef, setSubmittingRef] = useState(false);
  const [refFeedback, setRefFeedback] = useState("");

  // Find the table associated with this order.
  const table = order.tableId
    ? getTableById(order.tableId)
    : undefined;

  const orderStatus = getStatusLabel(order.status);

  const statusMessage = getStatusMessage(
    order.status,
    restaurantName,
  );

  const paymentText = getPaymentLabel(order.paymentStatus);

  const activeBatches = (order.additionalBatches ?? []).filter(
    (b) => b.status !== "cancelled",
  );
  const originalPendingDue =
    order.paymentStatus === "pending"
      ? Math.max(0, Number(order.totalAmount) || 0)
      : 0;
  const batchesPendingDue = activeBatches
    .filter((b) => b.paymentStatus !== "paid")
    .reduce((sum, b) => sum + Math.max(0, Number(b.totalAmount) || 0), 0);
  const combinedPendingDue =
    Math.round((originalPendingDue + batchesPendingDue) * 100) / 100;

  // Allow Pay via UPI on any pending, non-cancelled order whenever UPI is enabled.
  const canPayByUpi = canOfferUpiPayment({
    pendingAmount: combinedPendingDue,
    orderStatus: order.status,
    settings,
  });

  // Generate ONE combined UPI payment link covering original + unpaid batches.
  const upiPaymentUri = canPayByUpi
    ? buildUpiPaymentUri({
        upiId: settings.upiId,
        payeeName: settings.upiPayeeName.trim() || restaurantName,
        amount: combinedPendingDue,
        note: `Order ${order.id}`,
      })
    : "";

  async function handleCardUpiRefSubmit() {
    const trimmed = upiRefInput.trim();
    if (trimmed.length < 4) {
      setRefFeedback("Enter a valid 4+ character UPI UTR / reference.");
      return;
    }
    setSubmittingRef(true);
    setRefFeedback("");
    try {
      await onSubmitPaymentReference({
        orderId: order.id,
        reference: trimmed,
        targetType: activeBatches.length > 0 ? "combined" : "original",
      });
      setRefFeedback("UTR submitted for staff verification.");
    } catch (err) {
      setRefFeedback(
        err instanceof Error ? err.message : "Could not submit UTR right now.",
      );
    } finally {
      setSubmittingRef(false);
    }
  }

  const { date, time } = formatOrderDate(order.createdAt);

  // Dine-in, room-service, and waiting-lounge orders can access games while active.
  // Cancelled and completed orders cannot start new games.
  const canPlayGames =
    (order.type === "dine-in" ||
      order.type === "room-service" ||
      order.type === "waiting-lounge") &&
    order.status !== "cancelled" &&
    order.status !== "completed";

  // Pass the existing order ID and session ID to the gaming system.
  const gamingUrl =
    `/games?order=${encodeURIComponent(order.id)}` +
    (order.gamingSessionId
      ? `&session=${encodeURIComponent(order.gamingSessionId)}`
      : "");

  const canOrderMore =
    order.status !== "completed" &&
    order.status !== "cancelled";

  return (
    <article className="customer-order-card">

      {/* ORDER HEADER */}
      <div className="customer-order-card-header">
        <div>
          <p className="customer-order-date">
            ORDER PLACED · {date} {time && `· ${time}`}
          </p>

          <h3 className="customer-order-number">
            Order #{order.id}
          </h3>
        </div>

        <div className="customer-order-badges">
          <span
            className={`customer-order-badge status-${getStatusClass(order.status)}`}
          >
            {orderStatus}
          </span>
        </div>
      </div>

      {/* CURRENT STATUS */}
      <div className="customer-order-status">
        <span className="customer-order-info-label">
          Current Order Status
        </span>

        <h3>{orderStatus}</h3>

        <p className="order-status-message">
          {statusMessage}
        </p>

        {(order.pendingItemActionCount ?? 0) > 0 && (
          <div
            style={{
              marginTop: "10px",
              padding: "10px 12px",
              borderRadius: "10px",
              background: "#fffbeb",
              border: "1px solid #f59e0b",
              color: "#92400e",
              fontSize: "12px",
              fontWeight: 700,
            }}
          >
            {order.pendingItemActionCount} item(s) marked unavailable — open
            Order Details to accept cancellation or choose a replacement item.
          </div>
        )}
      </div>

      {/* ORDER INFORMATION */}
      <div className="customer-order-info">

        <div className="customer-order-info-item">
          <span className="customer-order-info-label">
            Order Type
          </span>

          <strong className="customer-order-info-value">
            {getOrderTypeLabel(order.type)}
          </strong>
        </div>

        {order.type === "dine-in" && (
          <div className="customer-order-info-item">
            <span className="customer-order-info-label">
              Table
            </span>

            <strong className="customer-order-info-value">
              <span className="customer-order-table-pill">
                <MapPin size={13} />
                {table
                  ? `Table ${table.number}`
                  : order.tableId || "Not assigned"}
              </span>
            </strong>
          </div>
        )}

        <div className="customer-order-info-item">
          <span className="customer-order-info-label">
            Payment
          </span>

          <strong className="customer-order-info-value">
            {paymentText}
          </strong>
        </div>
      </div>

      {/* ORDER ITEMS */}
      <div className="customer-order-items">
        <h3>Ordered Items</h3>

        {order.items.map((item, index) => {
          const itemRemoved = isItemUnavailableOrCancelled(item);
          return (
            <div
              key={`${order.id}-${item.menuItemId}-${index}`}
              className="customer-order-item"
              style={itemRemoved ? { opacity: 0.65 } : undefined}
            >
              <span
                className="customer-order-item-name"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  flexWrap: "wrap",
                  ...(itemRemoved
                    ? { textDecoration: "line-through" }
                    : undefined),
                }}
              >
                <span>
                  {item.name} × {item.quantity}{" "}
                  {itemRemoved ? "(Unavailable/Cancelled)" : ""}
                </span>
                <ItemPrepBadge item={item} orderStatus={order.status} />
              </span>

              <strong
                className="customer-order-item-price"
                style={
                  itemRemoved ? { textDecoration: "line-through" } : undefined
                }
              >
                {formatCurrency(item.unitPrice * item.quantity)}
              </strong>
            </div>
          );
        })}

        {(order.additionalBatches ?? [])
          .filter((batch) => batch.status !== "cancelled")
          .flatMap((batch) => {
            const batchTag =
              batch.serviceType === "takeaway"
                ? "Added • Takeaway Parcel"
                : order.type === "dine-in"
                  ? "Added • Serve at Table"
                  : "Added";

            return batch.items.map((item, idx) => (
              <div
                key={`${batch.id}-${item.menuItemId}-${idx}`}
                className="customer-order-item"
              >
                <span
                  className="customer-order-item-name"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                    flexWrap: "wrap",
                  }}
                >
                  <span>
                    {item.name} × {item.quantity}{" "}
                    <small style={{ color: batch.serviceType === "takeaway" ? "#92400e" : "#0369a1", fontWeight: 700 }}>
                      ({batchTag})
                    </small>
                  </span>
                  <ItemPrepBadge
                    item={item}
                    orderStatus={order.status}
                    batchStatus={batch.status}
                  />
                </span>

                <strong className="customer-order-item-price">
                  {formatCurrency(item.unitPrice * item.quantity)}
                </strong>
              </div>
            ));
          })}
      </div>

      {/* ORDER TOTAL */}
      <div className="customer-order-total">
        <span>Total Amount</span>

        <strong>
          {formatCurrency(
            order.totalAmount +
              (order.additionalBatches ?? [])
                .filter((batch) => batch.status !== "cancelled")
                .reduce(
                  (sum, batch) => sum + (Number(batch.totalAmount) || 0),
                  0,
                ),
          )}
        </strong>
      </div>

      {/* ACTIONS */}
      <div className="order-action-buttons">

        {/* ORDER MORE */}
        {canOrderMore && (
          <Link
            to={buildOrderMoreUrl("/menu", { addToOrderId: order.id })}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
            }}
          >
            <Plus size={15} />
            Order More
          </Link>
        )}

        {/* PLAY GAMES */}
        {canPlayGames && (
          <Link to={gamingUrl}>
            🎮 Play Games
          </Link>
        )}

        {/* UPI PAYMENT */}
        {canPayByUpi && (
          <button
            type="button"
            onClick={() => setShowUpiBox((current) => !current)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "10px 16px",
              borderRadius: "999px",
              border: "1px solid #d1c4be",
              background: showUpiBox ? "#231a15" : "#fdf1eb",
              color: showUpiBox ? "#ffffff" : "#231a15",
              font: "inherit",
              fontSize: "13px",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            <CreditCard size={15} />
            {showUpiBox ? "Hide UPI QR" : `Pay via UPI (${formatCurrency(combinedPendingDue)})`}
          </button>
        )}

        {/* ORDER DETAILS */}
        <Link
          to={`/orders/${encodeURIComponent(order.id)}`}
          className="primary"
        >
          View Order Details →
        </Link>

      </div>

      {canPayByUpi && showUpiBox && (
        <div
          style={{
            marginTop: "14px",
            padding: "14px",
            borderRadius: "14px",
            border: "1px solid #e2d5ce",
            background: "#fff8f5",
            display: "grid",
            gap: "10px",
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: "14px", alignItems: "center" }}>
            {settings.upiQrImage ? (
              <img
                src={settings.upiQrImage}
                alt="Restaurant UPI QR"
                style={{
                  width: "110px",
                  height: "110px",
                  borderRadius: "10px",
                  border: "1px solid #cbd5e1",
                  objectFit: "contain",
                  background: "#ffffff",
                }}
              />
            ) : upiPaymentUri ? (
              <div
                style={{
                  padding: "6px",
                  borderRadius: "10px",
                  background: "#ffffff",
                  border: "1px solid #cbd5e1",
                }}
              >
                <QRCodeSVG value={upiPaymentUri} size={104} level="M" />
              </div>
            ) : null}

            <div style={{ fontSize: "13px", color: "#201b17", display: "grid", gap: "4px" }}>
              <strong>{settings.upiPayeeName || restaurantName}</strong>
              {settings.upiId && (
                <span>
                  UPI ID: <code>{settings.upiId}</code>
                </span>
              )}
              <span>
                Payable Due: <strong>{formatCurrency(combinedPendingDue)}</strong>
              </span>
              {upiPaymentUri && (
                <a
                  href={upiPaymentUri}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    width: "fit-content",
                    marginTop: "4px",
                    padding: "7px 14px",
                    borderRadius: "999px",
                    background: "#231a15",
                    color: "#ffffff",
                    fontSize: "12px",
                    fontWeight: 700,
                    textDecoration: "none",
                  }}
                >
                  <CreditCard size={14} />
                  Open UPI App
                </a>
              )}
            </div>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <input
              type="text"
              value={upiRefInput || order.paymentReference || ""}
              onChange={(event) => {
                setUpiRefInput(event.target.value);
                setRefFeedback("");
              }}
              placeholder="Enter UPI UTR / Reference"
              maxLength={80}
              style={{
                flex: "1 1 180px",
                padding: "8px 10px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                font: "inherit",
                fontSize: "13px",
                background: "#ffffff",
              }}
            />
            <button
              type="button"
              disabled={submittingRef}
              onClick={() => void handleCardUpiRefSubmit()}
              style={{
                padding: "8px 14px",
                borderRadius: "8px",
                border: "1px solid #231a15",
                background: "#231a15",
                color: "#ffffff",
                font: "inherit",
                fontSize: "12px",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {submittingRef ? "Submitting..." : "Submit UTR"}
            </button>
          </div>
          {refFeedback && (
            <p style={{ margin: 0, fontSize: "12px", fontWeight: 600, color: "#92400e" }}>
              {refFeedback}
            </p>
          )}
        </div>
      )}

    </article>
  );
}

// CUSTOMER ORDERS PAGE
export default function OrdersPage() {
  // Read the existing orders.
  const { orders, submitPaymentReference } = useOrder();

  // Read the current restaurant branding and payment settings.
  const { settings } = useSettings();

  // Read live table & room QR session information.
  const { getTableById, selectedTable, isQrTableLocked } = useTable();
  const roomSession = useRoomQrSession();

  // Sort newest orders first without mutating context state.
  const sortedOrders = [...orders].sort((a, b) => {
    return (
      new Date(b.createdAt).getTime() -
      new Date(a.createdAt).getTime()
    );
  });

  // Separate active and past orders.
  const activeOrders = sortedOrders.filter(
    (order) =>
      order.status !== "completed" &&
      order.status !== "cancelled",
  );

  const pastOrders = sortedOrders.filter(
    (order) =>
      order.status === "completed" ||
      order.status === "cancelled",
  );

  const activeDineInOrder = activeOrders.find(
    (order) => order.type === "dine-in" && Boolean(order.tableId),
  );

  const occupiedDisplayTable = activeDineInOrder?.tableId
    ? getTableById(activeDineInOrder.tableId)
    : isQrTableLocked && selectedTable
      ? selectedTable
      : undefined;

  const tableBanner = occupiedDisplayTable ? (
    <section className="orders-occupied-table-card" aria-label="Occupied table information">
      <div className="orders-occupied-table-icon">
        <MapPin size={22} />
      </div>

      <div className="orders-occupied-table-body">
        <span className="orders-occupied-eyebrow">
          {activeDineInOrder ? "YOUR OCCUPIED TABLE" : "YOUR ASSIGNED TABLE"}
        </span>
        <h2>Table {occupiedDisplayTable.number}</h2>
        <p>
          Seats {occupiedDisplayTable.capacity} guests &bull;{" "}
          {activeDineInOrder
            ? `Active Order #${activeDineInOrder.id}`
            : "Assigned automatically via Table QR"}
        </p>
      </div>

      <span className="orders-occupied-badge">
        <CheckCircle2 size={15} />
        {activeDineInOrder || occupiedDisplayTable.status === "occupied"
          ? "Occupied"
          : "QR Allotted"}
      </span>
    </section>
  ) : null;

  const activeRoomOrder = activeOrders.find(
    (order) => order.type === "room-service" && Boolean(order.roomServiceName),
  );

  const roomBanner =
    activeRoomOrder || roomSession ? (
      <section className="orders-occupied-table-card" aria-label="Room service information">
        <div className="orders-occupied-table-icon">
          <BedDouble size={22} />
        </div>

        <div className="orders-occupied-table-body">
          <span className="orders-occupied-eyebrow">
            {activeRoomOrder ? "YOUR ROOM SERVICE ORDER" : "YOUR ASSIGNED PARTNER ROOM"}
          </span>
          <h2>
            {roomSession?.lodgeName
              ? `${roomSession.lodgeName} • Room ${roomSession.roomNumber || ""}`
              : activeRoomOrder?.roomServiceName || roomSession?.roomServiceName}
          </h2>
          <p>
            {activeRoomOrder
              ? `Active Order #${activeRoomOrder.id} · Delivering to ${activeRoomOrder.roomServiceName}`
              : "Assigned automatically via Partner Lodge Room QR (No table selection needed)"}
          </p>
        </div>

        <span className="orders-occupied-badge">
          <CheckCircle2 size={15} />
          {activeRoomOrder ? "Active Room Order" : "Room QR Locked"}
        </span>
      </section>
    ) : null;

  // EMPTY STATE
  if (orders.length === 0) {
    return (
      <main className="customer-orders-page">
        {tableBanner}
        {roomBanner}

        <section className="customer-orders-empty">
          <div style={{ fontSize: "42px" }}>🛍️</div>

          <h2>No Orders Yet</h2>

          <p>
            Your {settings.restaurantName} orders will appear here.
            Explore our menu and place your first order!
          </p>

          <Link to="/menu">
            Browse Menu
          </Link>
        </section>
      </main>
    );
  }

  return (
    <main className="customer-orders-page">

      {/* PAGE HEADER */}
      <header className="customer-orders-header">
        <h1>My Orders</h1>

        <p>
          Track your current orders and revisit your
          previous {settings.restaurantName} orders.
        </p>
      </header>

      {tableBanner}
      {roomBanner}

      {/* ACTIVE ORDERS */}
      <section className="customer-orders-section">
        <h2>
          Active Orders ({activeOrders.length})
        </h2>

        {activeOrders.length > 0 ? (
          <div className="customer-orders-list">
            {activeOrders.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                getTableById={getTableById}
                restaurantName={settings.restaurantName}
                settings={settings}
                onSubmitPaymentReference={submitPaymentReference}
              />
            ))}
          </div>
        ) : (
          <div className="customer-orders-empty">
            <h2>No Active Orders</h2>

            <p>
              You don't have any orders currently being processed.
            </p>

            <Link to="/menu">
              Explore Menu
            </Link>
          </div>
        )}
      </section>

      {/* PAST ORDERS */}
      <section className="customer-orders-section">
        <h2>
          Past Orders ({pastOrders.length})
        </h2>

        {pastOrders.length > 0 ? (
          <div className="customer-orders-list">
            {pastOrders.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                getTableById={getTableById}
                restaurantName={settings.restaurantName}
                settings={settings}
                onSubmitPaymentReference={submitPaymentReference}
              />
            ))}
          </div>
        ) : (
          <div className="customer-orders-empty">
            <p>
              Your completed and cancelled orders will appear here.
            </p>
          </div>
        )}
      </section>

    </main>
  );
}
