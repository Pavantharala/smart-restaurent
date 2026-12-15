//
// SMART CAFE - ORDER SUCCESS PAGE
//
// Displays order confirmation, compact order ID reference,
// payment instructions, and live status tracking.
//

import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  FileText,
  Gamepad2,
  ListOrdered,
  Plus,
  UtensilsCrossed,
} from "lucide-react";

import { useOrder } from "../../context/OrderContext";
import { useTable } from "../../context/TableContext";
import { useSettings } from "../../context/SettingsContext";
import { formatCurrency } from "../../utils/formatCurrency";
import { buildOrderMoreUrl } from "../../utils/addToOrderUrl";
import {
  buildUpiPaymentUri,
  canOfferUpiPayment,
} from "../../utils/upiPayment";
import OrderStatusTracker from "../../components/orders/OrderStatusTracker";
import ItemPrepBadge from "../../components/orders/ItemPrepBadge";

import "./OrderSuccessPage.css";

export default function OrderSuccessPage() {
  const { orderId } = useParams<{ orderId: string }>();

  const [showPayment, setShowPayment] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [upiRefInput, setUpiRefInput] = useState("");
  const [submittingUpiRef, setSubmittingUpiRef] = useState(false);
  const [upiRefMessage, setUpiRefMessage] = useState("");

  const { getOrderById, submitPaymentReference } = useOrder();
  const { getTableById } = useTable();
  const { settings } = useSettings();

  const order = orderId ? getOrderById(orderId) : undefined;

  const activeBatches = (order?.additionalBatches ?? []).filter(
    (b) => b.status !== "cancelled",
  );
  const originalPendingDue =
    order && order.paymentStatus === "pending"
      ? Math.max(0, Number(order.totalAmount) || 0)
      : 0;
  const batchesPendingDue = activeBatches
    .filter((b) => b.paymentStatus !== "paid")
    .reduce((sum, b) => sum + Math.max(0, Number(b.totalAmount) || 0), 0);
  const combinedPendingDue =
    Math.round((originalPendingDue + batchesPendingDue) * 100) / 100;
  const combinedGrandTotal = order
    ? Math.round(
        ((Number(order.totalAmount) || 0) +
          activeBatches.reduce(
            (sum, b) => sum + (Number(b.totalAmount) || 0),
            0,
          )) *
          100,
      ) / 100
    : 0;

  const upiOrderId = order?.id ?? "";

  const canPayWithUpi =
    Boolean(order) &&
    canOfferUpiPayment({
      pendingAmount: combinedPendingDue,
      orderStatus: order?.status ?? "",
      settings,
    });

  const upiPaymentUri = useMemo(() => {
    if (!upiOrderId || !canPayWithUpi) {
      return "";
    }

    return buildUpiPaymentUri({
      upiId: settings.upiId,
      payeeName: settings.upiPayeeName.trim() || settings.restaurantName,
      amount: combinedPendingDue,
      note: `Smart Cafe ${upiOrderId}`,
    });
  }, [
    upiOrderId,
    canPayWithUpi,
    combinedPendingDue,
    settings.upiId,
    settings.upiPayeeName,
    settings.restaurantName,
  ]);

  async function handleSubmitSuccessUpiRef() {
    if (!order) return;
    const trimmed = upiRefInput.trim();
    if (trimmed.length < 4) {
      setUpiRefMessage("Please enter a valid 4+ character UPI UTR / reference.");
      return;
    }
    setSubmittingUpiRef(true);
    setUpiRefMessage("");
    try {
      await submitPaymentReference({
        orderId: order.id,
        reference: trimmed,
        targetType: activeBatches.length > 0 ? "combined" : "original",
      });
      setUpiRefMessage("UTR submitted for staff verification.");
    } catch (err) {
      setUpiRefMessage(
        err instanceof Error ? err.message : "Could not submit UTR right now.",
      );
    } finally {
      setSubmittingUpiRef(false);
    }
  }

  const handleCopyOrderId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      setCopiedId(false);
    }
  };

  if (!order) {
    return (
      <div className="order-success-empty-wrap">
        <section className="order-success-empty-card">
          <h1>Order Not Found</h1>

          <p>
            We could not find this order in your current browser session.
            Check your recent orders or browse the menu to place a new order.
          </p>

          <div className="order-success-empty-actions">
            <Link to="/orders" className="success-btn-primary">
              <ListOrdered size={16} />
              View My Orders
            </Link>

            <Link to="/menu" className="success-btn-secondary">
              <UtensilsCrossed size={16} />
              Browse Menu
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const paymentText =
    order.paymentStatus === "paid"
      ? "Payment Successful"
      : "Payment Pending";

  const orderTypeText =
    order.type === "dine-in"
      ? "Dine In"
      : order.type === "room-service"
        ? `Room Service${order.roomServiceName ? ` (${order.roomServiceName})` : ""}`
        : order.type === "waiting-lounge"
          ? "Waiting Lounge"
          : "Takeaway";

  const formattedStatus = order.status
    .replace(/-/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

  const table = order.tableId ? getTableById(order.tableId) : undefined;

  const needsCounterPayment =
    combinedPendingDue > 0 && order.paymentMethod === "counter";

  const canOrderMore =
    order.status !== "completed" &&
    order.status !== "cancelled";

  const canAccessGames =
    (order.type === "dine-in" ||
      order.type === "room-service" ||
      order.type === "waiting-lounge") &&
    order.status !== "completed" &&
    order.status !== "cancelled";

  const gamingUrl =
    `/games?order=${encodeURIComponent(order.id)}` +
    (order.gamingSessionId
      ? `&session=${encodeURIComponent(order.gamingSessionId)}`
      : "");

  return (
    <div className="order-success-page">
      <div className="order-success-shell">
        {/* HERO CONFIRMATION BANNER */}
        <header className="order-success-hero">
          <div className="order-success-hero-main">
            <div className="order-success-badge-icon">
              <CheckCircle2 size={28} />
            </div>

            <div className="order-success-hero-text">
              <p className="order-success-hero-eyebrow">
                {settings.restaurantName.toUpperCase()} • CONFIRMATION
              </p>
              <h1>Order Confirmed!</h1>
              <p className="order-success-subtitle">
                Your order has been received and sent to our team.
              </p>
            </div>
          </div>

          <div className="order-success-ref-box">
            <span className="order-success-ref-label">Order Reference</span>
            <div className="order-success-ref-row">
              <strong className="order-success-ref-code">{order.id}</strong>
              <button
                type="button"
                className={`order-success-copy-btn${copiedId ? " is-copied" : ""}`}
                onClick={() => void handleCopyOrderId(order.id)}
              >
                {copiedId ? <Check size={14} /> : <Copy size={14} />}
                {copiedId ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        </header>

        {/* TWO-COLUMN WORKSPACE */}
        <div className="order-success-grid">
          {/* LEFT COLUMN: SUMMARY, PAYMENT, GAMING */}
          <div className="order-success-col">
            <section className="order-success-panel">
              <div className="order-success-panel-head">
                <h2>Order Summary</h2>
                <span
                  className={`order-success-status-pill ${
                    order.paymentStatus === "paid" ? "is-paid" : "is-pending"
                  }`}
                >
                  {paymentText}
                </span>
              </div>

              <div className="order-success-meta-grid">
                <div className="order-success-meta-tile">
                  <span>Customer</span>
                  <strong>{order.customer.name}</strong>
                </div>

                <div className="order-success-meta-tile">
                  <span>Order Type</span>
                  <strong>{orderTypeText}</strong>
                </div>

                {order.type === "dine-in" && (
                  <div className="order-success-meta-tile">
                    <span>Table</span>
                    <strong>
                      {table
                        ? `Table ${table.number}`
                        : order.tableId || "Table not assigned"}
                    </strong>
                  </div>
                )}

                <div className="order-success-meta-tile">
                  <span>Payment Method</span>
                  <strong>{order.paymentMethod.toUpperCase()}</strong>
                </div>

                <div className="order-success-meta-tile">
                  <span>Current Status</span>
                  <strong>
                    {order.type === "room-service" && order.roomDeliveryStatus === "delivered"
                      ? `Delivered (${order.roomRunnerName || "Runner"})`
                      : order.type === "room-service" && order.roomDeliveryStatus === "dispatched"
                        ? `Out for Delivery (${order.roomRunnerName || "Runner"})`
                        : formattedStatus}
                  </strong>
                </div>
              </div>

              <div className="order-success-items">
                <h3>Items Ordered ({order.items.length})</h3>

                {order.items.map((item, idx) => (
                  <div
                    key={`${item.menuItemId}-${idx}`}
                    className="order-success-item-row"
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "8px",
                        flexWrap: "wrap",
                      }}
                    >
                      <span>
                        {item.name} × {item.quantity}
                      </span>
                      <ItemPrepBadge item={item} orderStatus={order.status} />
                    </span>
                    <strong>
                      {formatCurrency(item.unitPrice * item.quantity)}
                    </strong>
                  </div>
                ))}

                {activeBatches.flatMap((batch) =>
                  batch.items.map((item, idx) => (
                    <div
                      key={`${batch.id}-${item.menuItemId}-${idx}`}
                      className="order-success-item-row"
                    >
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "8px",
                          flexWrap: "wrap",
                        }}
                      >
                        <span>
                          {item.name} × {item.quantity} (Added)
                        </span>
                        <ItemPrepBadge
                          item={item}
                          orderStatus={order.status}
                          batchStatus={batch.status}
                        />
                      </span>
                      <strong>
                        {formatCurrency(item.unitPrice * item.quantity)}
                      </strong>
                    </div>
                  )),
                )}
              </div>

              {(order.reservationCreditApplied ?? 0) > 0 && (
                <div className="order-success-item-row">
                  <span>Reservation Advance Claimed</span>
                  <strong style={{ color: "#15803d" }}>
                    -{formatCurrency(order.reservationCreditApplied ?? 0)}
                  </strong>
                </div>
              )}

              <div className="order-success-total-bar">
                <span>
                  {activeBatches.length > 0
                    ? "Combined Total Amount"
                    : "Total Amount"}
                </span>
                <strong>{formatCurrency(combinedGrandTotal)}</strong>
              </div>
            </section>

            {/* UPI PAYMENT */}
            {canPayWithUpi && (
              <section className="order-success-payment-box">
                <h3>Pay via UPI</h3>
                <p>
                  Pay {formatCurrency(combinedPendingDue)} directly via any UPI
                  app and submit your transaction reference (UTR) for staff
                  verification.
                </p>

                <div>
                  <button
                    type="button"
                    className="success-btn-primary"
                    onClick={() => setShowPayment((current) => !current)}
                  >
                    <CreditCard size={16} />
                    {showPayment ? "Hide UPI QR Code" : "Pay Now via UPI"}
                  </button>
                </div>

                {showPayment && (
                  <div className="order-success-upi-card">
                    <strong>{settings.paymentDisplayName}</strong>
                    <p>{settings.paymentInstructions}</p>

                    <div className="order-success-upi-qr">
                      {settings.upiQrImage ? (
                        <img
                          src={settings.upiQrImage}
                          alt="Restaurant UPI payment QR"
                        />
                      ) : upiPaymentUri ? (
                        <QRCodeSVG
                          value={upiPaymentUri}
                          size={148}
                          level="M"
                          includeMargin
                        />
                      ) : (
                        <p>
                          UPI details are unavailable. Please pay at counter.
                        </p>
                      )}
                    </div>

                    <p>
                      Pay to: <strong>{settings.upiPayeeName}</strong>
                      {settings.upiId ? ` (${settings.upiId})` : ""}
                    </p>

                    {upiPaymentUri && (
                      <div>
                        <a href={upiPaymentUri} className="success-btn-primary">
                          Open UPI App
                          <ArrowRight size={15} />
                        </a>
                      </div>
                    )}

                    <div
                      style={{
                        display: "flex",
                        gap: "8px",
                        flexWrap: "wrap",
                        width: "100%",
                        marginTop: "6px",
                      }}
                    >
                      <input
                        type="text"
                        value={upiRefInput || order.paymentReference || ""}
                        onChange={(event) => {
                          setUpiRefInput(event.target.value);
                          setUpiRefMessage("");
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
                        className="success-btn-secondary"
                        disabled={submittingUpiRef}
                        onClick={() => void handleSubmitSuccessUpiRef()}
                      >
                        {submittingUpiRef ? "Submitting..." : "Submit UTR"}
                      </button>
                    </div>
                    {upiRefMessage && (
                      <p style={{ margin: "4px 0 0", fontSize: "12px", fontWeight: 600 }}>
                        {upiRefMessage}
                      </p>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* COUNTER PAYMENT MESSAGE */}
            {needsCounterPayment && (
              <section className="order-success-payment-box">
                <h3>Payment at Counter</h3>
                <p>
                  Please settle {formatCurrency(combinedPendingDue)} at the cafe
                  counter. Staff will verify and confirm your payment.
                </p>
              </section>
            )}

            {/* UPI DISABLED MESSAGE */}
            {order.paymentStatus !== "paid" &&
              order.paymentMethod === "upi" &&
              !settings.upiPaymentsEnabled && (
                <section className="order-success-payment-box">
                  <h3>UPI Payment Unavailable</h3>
                  <p>Please contact cafe staff for payment assistance.</p>
                </section>
              )}

            {/* GAMING ACCESS */}
            {canAccessGames && (
              <section className="order-success-gaming-card">
                <div className="order-success-gaming-info">
                  <div className="order-success-gaming-icon">
                    <Gamepad2 size={24} />
                  </div>
                  <div>
                    <h3>Ready for some fun?</h3>
                    <p>
                      Enjoy Smart Cafe games while your order is being prepared.
                    </p>
                  </div>
                </div>

                <Link to={gamingUrl} className="order-success-gaming-cta">
                  Explore Games
                  <ArrowRight size={15} />
                </Link>
              </section>
            )}
          </div>

          {/* RIGHT COLUMN: LIVE TRACKER & ACTIONS */}
          <div className="order-success-col">
            <OrderStatusTracker order={order} />

            <section className="order-success-panel">
              <div className="order-success-panel-head">
                <h2>Next Steps</h2>
              </div>

              <div className="order-success-actions-panel">
                {canOrderMore && (
                  <Link
                    to={buildOrderMoreUrl("/menu", { addToOrderId: order.id })}
                    className="success-btn-primary"
                  >
                    <Plus size={16} />
                    + Order More Items
                  </Link>
                )}

                <Link
                  to={`/orders/${encodeURIComponent(order.id)}`}
                  className={
                    canOrderMore ? "success-btn-secondary" : "success-btn-primary"
                  }
                >
                  <FileText size={16} />
                  View Full Order Details
                </Link>

                <Link to="/orders" className="success-btn-secondary">
                  <ListOrdered size={16} />
                  View All My Orders
                </Link>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
