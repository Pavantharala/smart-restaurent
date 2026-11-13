
//
// SMART CAFE - ORDER SUCCESS PAGE
//
// Displays order confirmation after checkout.
//
// Shows:
// - Order ID and customer details
// - Table number for dine-in
// - Order type, payment, total and status
// - Gaming access for eligible orders
//
// Gaming sessions are managed by GamingContext / OrderContext.
// This page only provides navigation to the existing gaming system.
//

import {
  Link,
  useParams,
} from "react-router-dom";

import { useOrder } from "../../context/OrderContext";
import { useTable } from "../../context/TableContext";

import { formatCurrency } from "../../utils/formatCurrency";

import OrderStatusTracker from "../../components/orders/OrderStatusTracker";

export default function OrderSuccessPage() {
  // ORDER ID FROM URL
  const { orderId } = useParams<{
    orderId: string;
  }>();

  // ORDER CONTEXT
  const { getOrderById } = useOrder();

  // LIVE TABLE CONTEXT
  const { getTableById } = useTable();

  // GET ORDER
  const order = orderId
    ? getOrderById(orderId)
    : undefined;

  // ORDER NOT FOUND
  if (!order) {
    return (
      <main className="page-container">
        <div className="empty-state">
          <h1>Order Not Found</h1>

          <p>
            We could not find this order
            in the current browser.
          </p>

          <Link
            to="/orders"
            className="primary-button"
          >
            View Orders
          </Link>
        </div>
      </main>
    );
  }

  // PAYMENT TEXT
  const paymentText =
    order.paymentStatus === "paid"
      ? "Payment Successful"
      : "Payment Pending";

  // ORDER TYPE
  const orderTypeText =
    order.type === "dine-in"
      ? "Dine In"
      : order.type === "waiting-lounge"
        ? "Waiting Lounge"
        : "Takeaway";

  // FIND TABLE USING LIVE TABLE CONTEXT
  const table = order.tableId
    ? getTableById(order.tableId)
    : undefined;

  // GAMING ELIGIBILITY
  // Takeaway orders are not eligible for cafe gaming.
  const canAccessGames =
    (order.type === "dine-in" ||
      order.type === "waiting-lounge") &&
    order.status === "confirmed" &&
    order.paymentStatus === "paid";

  // GAMING PAGE URL
  // Pass the order ID and existing session ID when available.
  const gamingUrl =
    `/games?order=${encodeURIComponent(order.id)}` +
    (order.gamingSessionId
      ? `&session=${encodeURIComponent(order.gamingSessionId)}`
      : "");

  return (
    <main className="page-container order-success-page">
      <section className="order-success-card">

        {/* LIVE ORDER TRACKER */}
        <OrderStatusTracker order={order} />

        {/* SUCCESS ICON */}
        <div className="order-success-icon">
          ✓
        </div>

        {/* TITLE */}
        <h1>Order Confirmed!</h1>

        <p className="order-success-message">
          Your order has been successfully
          created.
        </p>

        {/* ORDER ID */}
        <div className="order-success-id">
          <span>Order ID</span>
          <strong>{order.id}</strong>
        </div>

        {/* ORDER DETAILS */}
        <div className="order-success-details">

          {/* CUSTOMER */}
          <div>
            <span>Customer</span>
            <strong>{order.customer.name}</strong>
          </div>

          {/* ORDER TYPE */}
          <div>
            <span>Order Type</span>
            <strong>{orderTypeText}</strong>
          </div>

          {/* TABLE */}
          {order.type === "dine-in" && (
            <div>
              <span>Table</span>

              <strong>
                {table
                  ? `Table ${table.number}`
                  : order.tableId || "Table not assigned"}
              </strong>
            </div>
          )}

          {/* PAYMENT */}
          <div>
            <span>Payment</span>
            <strong>{paymentText}</strong>
          </div>

          {/* TOTAL */}
          <div>
            <span>Total</span>

            <strong>
              {formatCurrency(order.totalAmount)}
            </strong>
          </div>

          {/* STATUS */}
          <div>
            <span>Status</span>
            <strong>{order.status}</strong>
          </div>
        </div>

        {/* GAMING ACCESS */}
        {canAccessGames && (
          <div className="order-success-gaming">

            <div className="order-success-gaming-icon">
              🎮
            </div>

            <div className="order-success-gaming-content">
              <h2>Ready for some fun?</h2>

              <p>
                Explore our cafe games and enjoy
                the gaming experience while you visit us.
              </p>
            </div>

            <Link
              to={gamingUrl}
              className="primary-button order-success-gaming-button"
            >
              Explore Games →
            </Link>

          </div>
        )}

        {/* ACTIONS */}
        <div className="order-success-actions">
          <Link
            to="/orders"
            className="primary-button"
          >
            View My Orders
          </Link>
          <Link
              to={`/menu?addToOrder=${encodeURIComponent(order.id)}`}
              className="secondary-button"
            >
            Order More
          </Link>
        </div>

      </section>
    </main>
  );
}
