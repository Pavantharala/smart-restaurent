
import { Link, useParams } from "react-router-dom";

import { useOrder } from "../../context/OrderContext";
import { useTable } from "../../context/TableContext";
import OrderStatusTracker from "../../components/orders/OrderStatusTracker";
import { formatCurrency } from "../../utils/formatCurrency";
import { useSettings } from "../../context/SettingsContext";

export default function OrderDetailsPage() {
  const { settings } = useSettings();

  // Get the order ID from the URL.
  const { orderId } = useParams<{ orderId: string }>();

  // Read order and table information from their contexts.
  const { getOrderById } = useOrder();
  const { getTableById } = useTable();

  // Find the requested order.
  const order = orderId ? getOrderById(orderId) : undefined;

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
          <Link to="/orders" className="secondary-button">
            Back to My Orders
          </Link>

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
