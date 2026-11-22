
import { Link, useParams } from "react-router-dom";

import { useOrder } from "../../context/OrderContext";
import { useTable } from "../../context/TableContext";
import OrderStatusTracker from "../../components/orders/OrderStatusTracker";
import { formatCurrency } from "../../utils/formatCurrency";
import { useSettings } from "../../context/SettingsContext";

import { useGaming } from "../../context/GamingContext";
import { allGames } from "../../games/gameRegistry";

export default function OrderDetailsPage() {
  const { settings } = useSettings();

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

  // Handle missing orders.
  if (!order) {
    return (
      <main className="page-container">
        <section className="empty-state">
          <h1>Order Not Found</h1>

          <p>
            We could not find this order in the current browser.
          </p>

          <Link to="/orders" className="primary-button">
            Back to My Orders
          </Link>
        </section>
      </main>
    );
  }

  // Find the original table using the existing table ID.
  const table = order.tableId
    ? getTableById(order.tableId)
    : undefined;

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
  const statusText = order.status.replace(/-/g, " ").replace(
    /\b\w/g,
    (letter) => letter.toUpperCase(),
  );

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
    (order.type === "dine-in" ||
      order.type === "waiting-lounge") &&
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

  return (
    <main className="page-container">
      <section className="order-details-page">
        {/* PAGE HEADER */}
        <div className="page-header">
          <p className="page-eyebrow">
            {settings.restaurantName.toUpperCase()}
          </p>

          <h1>Order Details</h1>

          <p>
            Track your order and view all order information.
          </p>
        </div>

        {/* ORDER INFORMATION */}
        <section className="order-details-card">
          <div className="order-details-header">
            <div>
              <span>Order ID</span>
              <strong>{order.id}</strong>
            </div>

            <div>
              <span>Date</span>
              <strong>{formattedDate}</strong>
            </div>

            <div>
              <span>Time</span>
              <strong>{formattedTime}</strong>
            </div>
          </div>

          <div className="order-info-grid">
            <div>
              <span>Customer</span>
              <strong>{order.customer.name}</strong>
            </div>

            <div>
              <span>Order Type</span>
              <strong>{orderTypeText}</strong>
            </div>

            {order.type === "dine-in" && (
              <div>
                <span>Table</span>
                <strong>
                  {table
                    ? `Table ${table.number}`
                    : order.tableId || "Not assigned"}
                </strong>
              </div>
            )}

            <div>
              <span>Payment</span>
              <strong>{paymentText}</strong>
            </div>

            <div>
              <span>Payment Method</span>
              <strong>{order.paymentMethod.toUpperCase()}</strong>
            </div>

            <div>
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
            </div>

            <div className="order-info-grid">
              <div>
                <span>Session ID</span>
                <strong>{gamingSession.id}</strong>
              </div>

              <div>
                <span>Game</span>
                <strong>
                  {gamingGame?.name ||
                    gamingSession.gameId ||
                    "Not selected"}
                </strong>
              </div>

              <div>
                <span>Gaming Mode</span>
                <strong>
                  {gamingSession.mode === "single-player"
                    ? "Single Player"
                    : "Multiplayer"}
                </strong>
              </div>

              <div>
                <span>Session Status</span>
                <strong>
                  {gamingSession.status
                    .replace(/-/g, " ")
                    .replace(/\b\w/g, (letter) => letter.toUpperCase())}
                </strong>
              </div>

              {gamingSession.playerCount !== undefined && (
                <div>
                  <span>Players</span>
                  <strong>{gamingSession.playerCount}</strong>
                </div>
              )}

              <div>
                <span>Started At</span>
                <strong>
                  {formatGamingDate(gamingSession.startedAt)}
                </strong>
              </div>

              <div>
                <span>Expires At</span>
                <strong>
                  {formatGamingDate(gamingSession.expiresAt)}
                </strong>
              </div>

              {gamingSession.endedAt && (
                <div>
                  <span>Ended At</span>
                  <strong>
                    {formatGamingDate(gamingSession.endedAt)}
                  </strong>
                </div>
              )}
            </div>
          </section>
        )}

        {/* ORDERED ITEMS */}
        <section className="order-details-card">
          <div className="section-heading">
            <h2>Ordered Items</h2>
          </div>

          <div className="order-items">
            {order.items.map((item, index) => (
              <div
                key={`${order.id}-${item.menuItemId}-${index}`}
                className="order-item-row"
              >
                <div>
                  <strong>{item.name}</strong>

                  <span>Qty: {item.quantity}</span>

                  {item.customizations.length > 0 && (
                    <span>
                      Customizations:{" "}
                      {item.customizations
                        .map((customization) => customization.name)
                        .join(", ")}
                    </span>
                  )}
                </div>

                <strong>
                  {formatCurrency(item.unitPrice * item.quantity)}
                </strong>
              </div>
            ))}
          </div>
        </section>

        {/* BILL SUMMARY */}
        <section className="order-summary-card">
          <div>
            <span>Subtotal</span>
            <strong>{formatCurrency(order.subtotal)}</strong>
          </div>

          <div>
            <span>Tax</span>
            <strong>{formatCurrency(order.taxAmount)}</strong>
          </div>

          <div className="order-total">
            <span>Total</span>
            <strong>{formatCurrency(order.totalAmount)}</strong>
          </div>
        </section>

        {/* PAGE ACTIONS */}
        <div className="order-details-actions">

          {/* Open the Gaming Lounge for this order's existing session. */}
            {gamingSession && (
              <Link
                to={`/games?session=${encodeURIComponent(gamingSession.id)}`}
                className="primary-button"
              >
                Gaming Lounge
              </Link>
            )}
          <Link to="/orders" className="secondary-button">
            Back to My Orders
          </Link>

          {canPayByUpi && (
            <a
              href={upiPaymentUri}
              className="primary-button"
            >
              Pay Now
            </a>
          )}

          {canOrderMore && (
            <Link to={orderMoreUrl} className="primary-button">
              Order More
            </Link>
          )}
        </div>
      </section>
    </main>
  );
}
