
//
// SMART CAFE - ORDER SUCCESS PAGE
//
// Displays order confirmation and payment options.
//
// Payment safety:
// - Customers can open their UPI app or scan the QR code.
// - Customers cannot mark their own payment as successful.
// - Staff/Admin must verify payment before payment status changes.
//

import {
  useMemo,
  useState,
} from "react";

import {
  Link,
  useParams,
} from "react-router-dom";

import { QRCodeSVG } from "qrcode.react";

import { useOrder } from "../../context/OrderContext";
import { useTable } from "../../context/TableContext";
import { useSettings } from "../../context/SettingsContext";

import { formatCurrency } from "../../utils/formatCurrency";

import OrderStatusTracker from "../../components/orders/OrderStatusTracker";

export default function OrderSuccessPage() {
  // ORDER ID FROM URL
  const { orderId } = useParams<{
    orderId: string;
  }>();

  // PAGE STATE
  const [showPayment, setShowPayment] = useState(false);

  // CONTEXTS
  const { getOrderById } = useOrder();
  const { getTableById } = useTable();
  const { settings } = useSettings();

  // GET ORDER
  const order = orderId
    ? getOrderById(orderId)
    : undefined;

  // CREATE ORDER-SPECIFIC UPI PAYMENT LINK
  const upiPaymentUri = useMemo(() => {
    if (!order) {
      return "";
    }

    const validUpiId =
      /^[A-Za-z0-9._-]{2,100}@[A-Za-z0-9.-]{2,64}$/.test(
        settings.upiId.trim(),
      );

    if (
      !settings.upiPaymentsEnabled ||
      !validUpiId ||
      !Number.isFinite(order.totalAmount) ||
      order.totalAmount <= 0
    ) {
      return "";
    }

    const parameters = new URLSearchParams({
      pa: settings.upiId.trim(),
      pn: settings.upiPayeeName.trim(),
      am: order.totalAmount.toFixed(2),
      cu: "INR",
      tn: `Smart Cafe ${order.id}`,
    });

    return `upi://pay?${parameters.toString()}`;
  }, [
    order,
    settings.upiPaymentsEnabled,
    settings.upiId,
    settings.upiPayeeName,
  ]);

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

  // FIND TABLE
  const table = order.tableId
    ? getTableById(order.tableId)
    : undefined;

  // CHECK WHETHER CUSTOMER CAN PAY THROUGH UPI
  const canPayWithUpi =
    order.paymentStatus !== "paid" &&
    order.paymentMethod === "upi" &&
    settings.upiPaymentsEnabled;

  // CHECK WHETHER CUSTOMER MUST PAY AT COUNTER
  const needsCounterPayment =
    order.paymentStatus !== "paid" &&
    order.paymentMethod === "counter";

  // GAMING ELIGIBILITY
  const canAccessGames =
    (order.type === "dine-in" ||
      order.type === "waiting-lounge") &&
    order.status === "confirmed";

  // GAMING PAGE URL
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
          Your order has been successfully created.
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

        {/* UPI PAYMENT */}
        {canPayWithUpi && (
          <div className="order-success-payment checkout-page-v2">

            <button
              type="button"
              className="primary-button"
              onClick={() => setShowPayment((current) => !current)}
            >
              {showPayment ? "Hide Payment Details" : "Pay Now"}
            </button>

            {showPayment && (
              <div className="checkout-upi-panel">

                <h3>{settings.paymentDisplayName}</h3>

                <p>
                  {settings.paymentInstructions}
                </p>

                {/* AMOUNT */}
                <div className="checkout-upi-amount">
                  <span>Amount to pay</span>

                  <strong>
                    {formatCurrency(order.totalAmount)}
                  </strong>
                </div>

                {/* QR CODE */}
                <div className="checkout-upi-qr">

                  {settings.upiQrImage ? (
                    <img
                      src={settings.upiQrImage}
                      alt="Restaurant UPI payment QR"
                    />
                  ) : upiPaymentUri ? (
                    <QRCodeSVG
                      value={upiPaymentUri}
                      size={130}
                      level="M"
                      includeMargin
                    />
                  ) : (
                    <p>
                      UPI payment details are not configured correctly.
                      Please contact cafe staff.
                    </p>
                  )}

                </div>

                {/* UPLOADED QR INSTRUCTIONS */}
                {settings.upiQrImage && (
                  <p className="checkout-upi-warning">
                    Enter the exact order amount displayed above
                    if the uploaded QR does not automatically
                    fill the payment amount.
                  </p>
                )}

                {/* RECIPIENT */}
                <p className="checkout-upi-recipient">
                  Pay to:{" "}
                  <strong>{settings.upiPayeeName}</strong>
                </p>

                {/* UPI ID */}
                {settings.upiId && (
                  <p className="checkout-upi-id">
                    UPI ID: {settings.upiId}
                  </p>
                )}

                {/* OPEN UPI APP */}
                {upiPaymentUri && (
                  <a
                    className="checkout-upi-open"
                    href={upiPaymentUri}
                  >
                    Open UPI App
                  </a>
                )}

                <p className="checkout-upi-warning">
                  After paying, show your payment receipt to cafe staff.
                  Your payment will remain pending until staff verifies it.
                </p>

              </div>
            )}

          </div>
        )}

        {/* COUNTER PAYMENT MESSAGE */}
        {needsCounterPayment && (
          <div className="order-success-payment-message">
            <h3>Payment at Counter</h3>

            <p>
              Please pay at the cafe counter.
              Staff will verify and confirm your payment.
            </p>
          </div>
        )}

        {/* UPI DISABLED MESSAGE */}
        {order.paymentStatus !== "paid" &&
          order.paymentMethod === "upi" &&
          !settings.upiPaymentsEnabled && (
            <div className="order-success-payment-message">
              <h3>UPI Payment Unavailable</h3>

              <p>
                Please contact cafe staff for payment assistance.
              </p>
            </div>
          )}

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
