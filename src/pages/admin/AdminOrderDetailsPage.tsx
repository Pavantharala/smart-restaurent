
// ============================================================
// SMART CAFE - STAFF / ADMIN ORDER DETAILS
// PHASE 36 - ADDITIONAL ORDER BATCH MANAGEMENT
//
// Displays one original order and safely manages:
// 1. Original order status.
// 2. Original order payment.
// 3. Additional item batches.
// 4. Separate payment verification for each batch.
// 5. Separate kitchen status for each batch.
//
// IMPORTANT:
// Additional batches always remain attached to the original
// order ID and original table. They never create another order.
// ============================================================

import { useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
} from "react-router-dom";
import { MessageCircle, Printer } from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import { useOrder } from "../../context/OrderContext";
import { useMenu } from "../../context/MenuContext";
import { useSettings } from "../../context/SettingsContext";
import { useTable } from "../../context/TableContext";
import OrderSlipModal from "../../components/orders/OrderSlipModal";
import RoomCallVerifyBanner from "../../components/orders/RoomCallVerifyBanner";
import { db } from "../../firebase";
import { syncOrderTrackInFirestore } from "../../services/orderTrackFirestore";
import {
  buildWhatsAppOrderPickerUrl,
  buildWhatsAppOrderUrl,
} from "../../utils/whatsappOrderShare";

import type {
  KitchenPrepStatus,
  OrderStatus,
  OrderAdditionBatch,
} from "../../types/Order";

import {
  getNextOrderStatuses,
} from "../../utils/orderStatus";
import {
  isStaffCounterItem,
  orderRequiresKitchen,
  partitionOrderItemsWithIndex,
} from "../../utils/kitchenItems";
import { isItemUnavailableOrCancelled } from "../../utils/orderCancellation";
import OrderItemThumbnail from "../../components/orders/OrderItemThumbnail";
import MarkItemUnavailableButton from "../../components/orders/MarkItemUnavailableButton";
import ManualPaymentVerifyPanel from "../../components/orders/ManualPaymentVerifyPanel";

// ==========================================================
// FORMAT HELPERS
// ==========================================================

function formatStatus(status: OrderStatus) {
  switch (status) {
    case "created":
      return "Created";
    case "payment-pending":
      return "Payment Pending";
    case "confirmed":
      return "Confirmed";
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
      return status;
  }
}

function formatBatchStatus(
  status: OrderAdditionBatch["status"],
) {
  switch (status) {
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
    case "cancelled":
      return "Cancelled";
    default:
      return status;
  }
}

function formatOrderType(type: string) {
  switch (type) {
    case "dine-in":
      return "Dine-in";
    case "waiting-lounge":
      return "Waiting Lounge";
    case "takeaway":
      return "Takeaway";
    case "room-service":
      return "Room Service";
    default:
      return type;
  }
}

function formatPaymentMethod(method: string) {
  switch (method) {
    case "upi":
      return "UPI";
    case "card":
      return "Card";
    case "counter":
      return "Pay at Counter";
    default:
      return method;
  }
}

function formatPaymentStatus(status: string) {
  switch (status) {
    case "paid":
      return "Paid";
    case "pending":
      return "Pending";
    case "failed":
      return "Failed";
    case "refunded":
      return "Refunded";
    default:
      return status;
  }
}

function formatCurrency(value: number) {
  return `₹${value.toFixed(2)}`;
}

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Unavailable";
  }

  return date.toLocaleString();
}

// ==========================================================
// ADDITIONAL BATCH STATUS TRANSITIONS
// ==========================================================

function getNextBatchStatuses(
  status: OrderAdditionBatch["status"],
): OrderAdditionBatch["status"][] {
  const allowedTransitions: Record<
    OrderAdditionBatch["status"],
    OrderAdditionBatch["status"][]
  > = {
    "payment-pending": ["cancelled"],
    confirmed: ["accepted", "cancelled"],
    accepted: ["preparing", "cancelled"],
    preparing: ["ready", "cancelled"],
    ready: ["served", "cancelled"],
    served: [],
    cancelled: [],
  };

  return allowedTransitions[status] ?? [];
}

// ==========================================================
// SHARED BUTTON STYLE
// ==========================================================

const buttonStyle = {
  padding: "10px 14px",
  borderRadius: "8px",
  border: "1px solid #ccc",
  cursor: "pointer",
  background: "#fff",
  fontWeight: 500,
} as const;

const dangerButtonStyle = {
  ...buttonStyle,
  border: "1px solid #dc2626",
  color: "#dc2626",
} as const;

// ==========================================================
// STAFF / ADMIN ORDER DETAILS PAGE
// ==========================================================

export default function AdminOrderDetailsPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();

  const { role } = useAuth();
  const { getItemById } = useMenu();
  const { settings } = useSettings();
  const { getTableById } = useTable();
  const [showOrderSlip, setShowOrderSlip] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [confirmCancelBusy, setConfirmCancelBusy] = useState(false);

  const {
    getOrderById,
    updateOrderStatus,
    cancelOrder,
    confirmPayment,
    confirmSplitPayment,
    confirmAdditionalPayment,
    updateAdditionalBatchStatus,
    markOrderItemUnavailable,
    updateKitchenItemPrepStatus,
    acknowledgeItemCancellation,
  } = useOrder();

  const PREP_STEPS: { id: KitchenPrepStatus; label: string }[] = [
    { id: "accepted", label: "Accept" },
    { id: "preparing", label: "Preparing" },
    { id: "ready", label: "Ready" },
    { id: "served", label: "Served" },
    { id: "completed", label: "Completed" },
  ];

  function renderOrderItemRow(
    item: NonNullable<ReturnType<typeof getOrderById>>["items"][number],
    index: number,
    options?: {
      compact?: boolean;
      targetType?: "original" | "batch";
      batchId?: string;
      canModify?: boolean;
    },
  ) {
    const compact = options?.compact ?? false;
    const isStaffItem = isStaffCounterItem(item, getItemById);
    const isCancelledOrUnavailable = isItemUnavailableOrCancelled(item);
    const isAwaitingCustomer =
      item.itemStatus === "unavailable" && !item.customerAcknowledgedAt;

    return (
      <div
        key={`${item.lineId ?? item.menuItemId}-${item.name}-${index}`}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "8px",
          padding: compact ? "10px 8px" : "12px 10px",
          borderBottom: compact ? "1px solid #e5e5e5" : "1px solid #eee",
          ...(isCancelledOrUnavailable
            ? {
                background: "rgba(180, 35, 24, 0.04)",
                borderRadius: "8px",
              }
            : {}),
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: compact ? "12px" : "16px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
              minWidth: 0,
            }}
          >
            <OrderItemThumbnail item={item} size={compact ? "sm" : "md"} />

            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "8px",
                }}
              >
                <strong
                  style={
                    isCancelledOrUnavailable
                      ? { textDecoration: "line-through", opacity: 0.72 }
                      : undefined
                  }
                >
                  {item.name}
                </strong>
                {isStaffItem && (
                  <span
                    style={{
                      padding: "2px 8px",
                      borderRadius: "999px",
                      background: "rgba(217, 119, 6, 0.14)",
                      color: "#92400e",
                      fontSize: "11px",
                      fontWeight: 700,
                    }}
                  >
                    Staff Counter • Drinks / Desserts
                  </span>
                )}
                {isCancelledOrUnavailable && (
                  <span
                    style={{
                      padding: "2px 8px",
                      borderRadius: "999px",
                      background: isAwaitingCustomer
                        ? "rgba(217, 119, 6, 0.16)"
                        : "rgba(180, 35, 24, 0.12)",
                      color: isAwaitingCustomer ? "#92400e" : "#991b1b",
                      fontSize: "11px",
                      fontWeight: 700,
                    }}
                  >
                    {isAwaitingCustomer
                      ? "Unavailable · Awaiting Customer"
                      : "Item Cancelled"}
                  </span>
                )}
              </div>

              <p
                style={{
                  margin: "4px 0 0",
                  color: "#666",
                  ...(compact ? { fontSize: "13px" } : {}),
                }}
              >
                Quantity: {item.quantity}
              </p>

              {isCancelledOrUnavailable && item.cancellationReason && (
                <p
                  style={{
                    margin: "4px 0 0",
                    fontSize: "12px",
                    color: "#991b1b",
                  }}
                >
                  Reason: {item.cancellationReason}
                  {item.cancelledByRole ? ` (${item.cancelledByRole})` : ""}
                </p>
              )}
            </div>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-end",
              gap: "6px",
            }}
          >
            <strong
              style={
                isCancelledOrUnavailable
                  ? { textDecoration: "line-through", opacity: 0.7 }
                  : undefined
              }
            >
              {formatCurrency(item.unitPrice * item.quantity)}
            </strong>

            {options?.canModify && !isCancelledOrUnavailable && order && (
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", justifyContent: "flex-end" }}>
                {(item.prepStatus ?? "queued") === "queued" && (
                  <button
                    type="button"
                    onClick={() =>
                      void updateKitchenItemPrepStatus({
                        orderId: order.id,
                        targetType: options.targetType ?? "original",
                        batchId: options.batchId,
                        itemIndex: index,
                        prepStatus: "accepted",
                      })
                    }
                    style={{
                      padding: "5px 10px",
                      borderRadius: "8px",
                      border: "1px solid #0284c7",
                      background: "#e0f2fe",
                      color: "#0369a1",
                      font: "inherit",
                      fontSize: "12px",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    ✓ Accept
                  </button>
                )}

                <MarkItemUnavailableButton
                  itemName={item.name}
                  compact
                  buttonLabel="Cancel"
                  onConfirm={async (reason) => {
                    await markOrderItemUnavailable({
                      orderId: order.id,
                      targetType: options.targetType ?? "original",
                      batchId: options.batchId,
                      itemIndex: index,
                      reason,
                    });
                  }}
                />
              </div>
            )}

            {options?.canModify && isAwaitingCustomer && order && (
              <button
                type="button"
                onClick={() =>
                  void acknowledgeItemCancellation({
                    orderId: order.id,
                    targetType: options.targetType ?? "original",
                    batchId: options.batchId,
                    itemIndex: index,
                  })
                }
                style={{
                  padding: "5px 10px",
                  borderRadius: "8px",
                  border: "1px solid #d1d5db",
                  background: "#ffffff",
                  color: "#1f2937",
                  font: "inherit",
                  fontSize: "11px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Accept for Walk-in Guest
              </button>
            )}
          </div>
        </div>

        {options?.canModify && !isCancelledOrUnavailable && order && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "5px", marginTop: "4px" }}>
            {(() => {
              const flowOrder: KitchenPrepStatus[] = [
                "queued",
                "accepted",
                "preparing",
                "ready",
                "served",
                "completed",
              ];
              const current = item.prepStatus ?? "queued";
              const currentIdx = flowOrder.indexOf(current);
              const nextAllowed =
                currentIdx >= 0 && currentIdx < flowOrder.length - 1
                  ? flowOrder[currentIdx + 1]
                  : null;

              return PREP_STEPS.map((step) => {
                const stepIdx = flowOrder.indexOf(step.id);
                const isPassedOrCurrent = stepIdx <= currentIdx;
                const isNextAllowed = step.id === nextAllowed;

                return (
                  <button
                    key={step.id}
                    type="button"
                    disabled={!isNextAllowed}
                    onClick={() =>
                      isNextAllowed &&
                      void updateKitchenItemPrepStatus({
                        orderId: order.id,
                        targetType: options.targetType ?? "original",
                        batchId: options.batchId,
                        itemIndex: index,
                        prepStatus: step.id,
                      })
                    }
                    style={{
                      padding: "4px 10px",
                      borderRadius: "999px",
                      border: isNextAllowed
                        ? "1px solid #7c2d12"
                        : isPassedOrCurrent
                          ? "1px solid #86efac"
                          : "1px solid #d1d5db",
                      background: isNextAllowed
                        ? "#7c2d12"
                        : isPassedOrCurrent
                          ? "#f0fdf4"
                          : "#ffffff",
                      color: isNextAllowed
                        ? "#ffffff"
                        : isPassedOrCurrent
                          ? "#15803d"
                          : "#6b7280",
                      opacity: !isNextAllowed && !isPassedOrCurrent ? 0.45 : 1,
                      fontSize: "11px",
                      fontWeight: 700,
                      cursor: isNextAllowed ? "pointer" : "not-allowed",
                    }}
                  >
                    {isPassedOrCurrent ? `✓ ${step.label}` : step.label}
                  </button>
                );
              });
            })()}
          </div>
        )}
      </div>
    );
  }

  // Admin returns to Admin Orders.
  // Staff returns to the Staff Dashboard.
  const ordersBackPath =
  role === "admin" ? "/admin/orders" : "/staff/orders";

  const order = orderId
    ? getOrderById(orderId)
    : undefined;

  // ========================================================
  // ORDER NOT FOUND
  // ========================================================

  if (!order) {
    return (
      <section
        style={{
          padding: "24px",
          maxWidth: "900px",
          margin: "0 auto",
        }}
      >
        <div
          style={{
            padding: "40px",
            border: "1px solid #ddd",
            borderRadius: "14px",
            textAlign: "center",
          }}
        >
          <h1>Order Not Found</h1>

          <p>
            The requested order does not exist or may
            have been removed.
          </p>

          <button
            type="button"
            onClick={() => navigate(ordersBackPath)}
            style={{
              ...buttonStyle,
              marginTop: "16px",
            }}
          >
            Back to Panel
          </button>
        </div>
      </section>
    );
  }

  const currentOrder = order;

  const nextStatuses = getNextOrderStatuses(
    currentOrder.status,
  );

  const additionalBatches =
    currentOrder.additionalBatches ?? [];

  const isOrderTerminal =
    currentOrder.status === "completed" ||
    currentOrder.status === "cancelled";

  // ========================================================
  // ORIGINAL ORDER STATUS
  // ========================================================

  async function executeStatusChange(nextStatus: OrderStatus) {
    setStatusFeedback(null);
    try {
      const success =
        nextStatus === "cancelled"
          ? await cancelOrder(currentOrder.id)
          : await updateOrderStatus(
              currentOrder.id,
              nextStatus,
            );

      if (!success) {
        setStatusFeedback({
          type: "error",
          text: `Order ${currentOrder.id} could not change to ${nextStatus}. Please refresh and check the order.`,
        });
      } else {
        setStatusFeedback({
          type: "success",
          text: `Order ${currentOrder.id} updated to ${formatStatus(nextStatus)}.`,
        });
      }
    } catch (error) {
      console.error(
        "Smart Cafe: Order status update failed:",
        error,
      );

      setStatusFeedback({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Failed to save the order status.",
      });
    }
  }

  function handleStatusChange(nextStatus: OrderStatus) {
    if (nextStatus === "cancelled") {
      setConfirmCancelOpen(true);
      return;
    }

    void executeStatusChange(nextStatus);
  }

  // ========================================================
  // UPDATE ADDITIONAL BATCH KITCHEN STATUS
  // ========================================================

  async function handleAdditionalBatchStatusChange(
    batch: OrderAdditionBatch,
    nextStatus: OrderAdditionBatch["status"],
  ) {
    if (
      nextStatus === "cancelled" &&
      !window.confirm(
        `Cancel additional batch ${batch.id} from order ${currentOrder.id}?`,
      )
    ) {
      return;
    }

    try {
      const success = await updateAdditionalBatchStatus(
        currentOrder.id,
        batch.id,
        nextStatus,
      );

      if (!success) {
        window.alert(
          "Additional batch status could not be updated. Check its payment and current status.",
        );
      }
    } catch (error) {
      console.error(
        "Smart Cafe: Additional batch status update failed:",
        error,
      );

      window.alert(
        error instanceof Error
          ? error.message
          : "Failed to update additional batch status.",
      );
    }
  }

  // ========================================================
  // PAGE
  // ========================================================

  return (
    <section
      style={{
        padding: "24px",
        maxWidth: "1100px",
        margin: "0 auto",
      }}
    >
      <div style={{ marginBottom: "20px" }}>
        <Link to={ordersBackPath}>
          ← Back to Panel
        </Link>
      </div>

      {/* ================================================== */}
      {/* HEADER */}
      {/* ================================================== */}

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: "20px",
          flexWrap: "wrap",
          marginBottom: "24px",
        }}
      >
        <div>
          <p
            style={{
              margin: 0,
              fontSize: "13px",
              fontWeight: 700,
              color: "#666",
              letterSpacing: "1px",
            }}
          >
            STAFF / ADMIN ORDER DETAILS
          </p>

          <h1 style={{ margin: "6px 0" }}>
            Order #{currentOrder.id}
          </h1>

          <p style={{ margin: 0, color: "#666" }}>
            {formatOrderType(currentOrder.type)}
            {currentOrder.type === "room-service" && currentOrder.roomServiceName
              ? ` · ${currentOrder.roomServiceName}`
              : ""}
          </p>
          {currentOrder.type === "room-service" && (
            <RoomCallVerifyBanner order={currentOrder} />
          )}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "10px",
            flexWrap: "wrap",
          }}
        >
          <a
            href={
              buildWhatsAppOrderUrl(
                currentOrder,
                settings.restaurantName,
                currentOrder.tableId
                  ? getTableById(currentOrder.tableId)?.number ??
                      currentOrder.tableId
                  : undefined,
              ) ||
              buildWhatsAppOrderPickerUrl(
                currentOrder,
                settings.restaurantName,
                currentOrder.tableId
                  ? getTableById(currentOrder.tableId)?.number ??
                      currentOrder.tableId
                  : undefined,
              )
            }
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              const tLabel = currentOrder.tableId
                ? getTableById(currentOrder.tableId)?.number ??
                  currentOrder.tableId
                : undefined;
              void syncOrderTrackInFirestore(
                currentOrder,
                db,
                tLabel !== undefined ? String(tLabel) : undefined,
              ).catch(() => {});
            }}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "10px 16px",
              borderRadius: "10px",
              border: "none",
              background: "#15803d",
              color: "#ffffff",
              fontWeight: 700,
              textDecoration: "none",
              cursor: "pointer",
            }}
          >
            <MessageCircle size={16} />
            WhatsApp Status &amp; Link
          </a>

          <button
            type="button"
            onClick={() => setShowOrderSlip(true)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "10px 16px",
              borderRadius: "10px",
              border: "none",
              background: "#7c2d12",
              color: "#ffffff",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            <Printer size={16} />
            Print Order Slip
          </button>

          <div
            style={{
              padding: "12px 18px",
              borderRadius: "10px",
              background: "#f5f5f5",
            }}
          >
            <strong>
              {formatStatus(currentOrder.status)}
            </strong>
          </div>
        </div>
      </div>

      {showOrderSlip && (
        <OrderSlipModal
          order={currentOrder}
          settings={settings}
          tableNumber={
            currentOrder.tableId
              ? getTableById(currentOrder.tableId)?.number ??
                currentOrder.tableId
              : undefined
          }
          onClose={() => setShowOrderSlip(false)}
        />
      )}

      {/* ================================================== */}
      {/* ORIGINAL ORDER STATUS */}
      {/* ================================================== */}

      <div
        style={{
          padding: "20px",
          border: "1px solid #ddd",
          borderRadius: "14px",
          marginBottom: "20px",
        }}
      >
        <h2>Order Status</h2>

        <p>
          Current status:{" "}
          <strong>
            {formatStatus(currentOrder.status)}
          </strong>
        </p>

        {statusFeedback && (
          <div
            role={statusFeedback.type === "error" ? "alert" : "status"}
            style={{
              marginBottom: "12px",
              padding: "10px 14px",
              borderRadius: "8px",
              background: statusFeedback.type === "error" ? "#fef2f2" : "#dcfce7",
              border:
                statusFeedback.type === "error"
                  ? "1px solid #fecaca"
                  : "1px solid #86efac",
              color: statusFeedback.type === "error" ? "#b91c1c" : "#166534",
              fontWeight: 600,
              fontSize: "13px",
            }}
          >
            {statusFeedback.text}
          </div>
        )}

        {confirmCancelOpen && (
          <div
            role="dialog"
            aria-modal="true"
            style={{
              marginBottom: "14px",
              padding: "14px",
              borderRadius: "10px",
              background: "#fef2f2",
              border: "1px solid #fca5a5",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
            }}
          >
            <span style={{ fontSize: "13px", color: "#991b1b", fontWeight: 600 }}>
              Confirm cancellation of Order #{currentOrder.id}?
            </span>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                disabled={confirmCancelBusy}
                onClick={() => setConfirmCancelOpen(false)}
                style={{
                  padding: "8px 14px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#334155",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Keep Order
              </button>
              <button
                type="button"
                disabled={confirmCancelBusy}
                onClick={async () => {
                  setConfirmCancelBusy(true);
                  try {
                    await executeStatusChange("cancelled");
                  } finally {
                    setConfirmCancelBusy(false);
                    setConfirmCancelOpen(false);
                  }
                }}
                style={dangerButtonStyle}
              >
                {confirmCancelBusy ? "Cancelling..." : "Yes, Cancel Order"}
              </button>
            </div>
          </div>
        )}

        {nextStatuses.length === 0 ? (
          <p style={{ color: "#666" }}>
            No further status changes are available.
          </p>
        ) : (
          <div
            style={{
              display: "flex",
              gap: "10px",
              flexWrap: "wrap",
            }}
          >
            {nextStatuses.map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => handleStatusChange(status)}
                style={
                  status === "cancelled"
                    ? dangerButtonStyle
                    : buttonStyle
                }
              >
                {formatStatus(status)}
              </button>
            ))}
          </div>
        )}

        {currentOrder.paymentStatus !== "paid" &&
          currentOrder.status !== "cancelled" &&
          currentOrder.status !== "completed" && (
            <p
              style={{
                marginTop: "14px",
                color: "#b45309",
                fontSize: "14px",
              }}
            >
              Original order payment must be verified
              before its kitchen workflow can progress.
            </p>
          )}
      </div>

      {/* ================================================== */}
      {/* CUSTOMER INFORMATION */}
      {/* ================================================== */}

      <div
        style={{
          padding: "20px",
          border: "1px solid #ddd",
          borderRadius: "14px",
          marginBottom: "20px",
        }}
      >
        <h2>Customer Information</h2>

        <p>
          <strong>Name:</strong>{" "}
          {currentOrder.customer.name}
        </p>

        {currentOrder.customer.phone && (
          <p>
            <strong>Phone:</strong>{" "}
            {currentOrder.customer.phone}
          </p>
        )}

        {currentOrder.customer.email && (
          <p>
            <strong>Email:</strong>{" "}
            {currentOrder.customer.email}
          </p>
        )}
      </div>

      {/* ================================================== */}
      {/* ORDER INFORMATION */}
      {/* ================================================== */}

      <div
        style={{
          padding: "20px",
          border: "1px solid #ddd",
          borderRadius: "14px",
          marginBottom: "20px",
        }}
      >
        <h2>Order Information</h2>

        <p>
          <strong>Order Type:</strong>{" "}
          {formatOrderType(currentOrder.type)}
        </p>

        <p>
          <strong>Created:</strong>{" "}
          {formatDate(currentOrder.createdAt)}
        </p>

        <p>
          <strong>Last Updated:</strong>{" "}
          {formatDate(currentOrder.updatedAt)}
        </p>

        {currentOrder.tableId && (
          <p>
            <strong>Table:</strong>{" "}
            {currentOrder.tableId}
          </p>
        )}

        {currentOrder.queueEntryId && (
          <p>
            <strong>Queue Entry:</strong>{" "}
            {currentOrder.queueEntryId}
          </p>
        )}

        <p
          style={{
            color: "#666",
            fontSize: "13px",
            marginBottom: 0,
          }}
        >
          Additional items remain attached to this
          original order and its existing table.
        </p>
      </div>

      {/* ================================================== */}
      {/* ORIGINAL ORDER PAYMENT */}
      {/* ================================================== */}

      <div
        style={{
          padding: "20px",
          border: "1px solid #ddd",
          borderRadius: "14px",
          marginBottom: "20px",
        }}
      >
        <h2>Original Order Payment</h2>

        <p>
          <strong>Method:</strong>{" "}
          {formatPaymentMethod(
            currentOrder.paymentMethod,
          )}
        </p>

        <p>
          <strong>Status:</strong>{" "}
          {formatPaymentStatus(
            currentOrder.paymentStatus,
          )}
        </p>

        <p>
          <strong>Original Order Total:</strong>{" "}
          {formatCurrency(currentOrder.totalAmount)}
        </p>

        {currentOrder.paymentReference && (
          <p>
            <strong>Transaction Reference / UTR:</strong>{" "}
            <code>{currentOrder.paymentReference}</code>
          </p>
        )}

        {currentOrder.paymentVerificationStatus && (
          <p>
            <strong>Verification Status:</strong>{" "}
            {currentOrder.paymentVerificationStatus.replace(/-/g, " ")}
          </p>
        )}

        {currentOrder.paymentStatus === "paid" &&
          currentOrder.verifiedByEmail && (
            <p style={{ fontSize: "13px", color: "#166534" }}>
              <strong>Verified by:</strong> {currentOrder.verifiedByEmail}
              {currentOrder.verifiedAt
                ? ` on ${formatDate(currentOrder.verifiedAt)}`
                : ""}
              {currentOrder.collectedAmount !== undefined
                ? ` • Collected: ${formatCurrency(currentOrder.collectedAmount)}`
                : ""}
            </p>
          )}

        {!isOrderTerminal &&
          currentOrder.paymentStatus === "pending" &&
          (role === "staff" || role === "admin") && (
            <ManualPaymentVerifyPanel
              orderId={currentOrder.id}
              method={currentOrder.paymentMethod}
              expectedAmount={currentOrder.totalAmount}
              customerReference={currentOrder.paymentReference}
              verificationStatus={currentOrder.paymentVerificationStatus}
              buttonLabel={`Confirm ${formatPaymentMethod(currentOrder.paymentMethod)} Payment`}
              onConfirm={(details) => confirmPayment(currentOrder.id, details)}
              onConfirmSplit={(split) =>
                confirmSplitPayment(currentOrder.id, split)
              }
            />
          )}

        <p
          style={{
            color: "#666",
            fontSize: "13px",
            marginTop: "12px",
            marginBottom: 0,
          }}
        >
          Additional batch payments are managed
          separately below. They do not modify this
          original payment record.
        </p>
      </div>

      {/* ================================================== */}
      {/* ORIGINAL ORDER ITEMS */}
      {/* ================================================== */}

      <div
        style={{
          padding: "20px",
          border: "1px solid #ddd",
          borderRadius: "14px",
          marginBottom: "20px",
        }}
      >
        <h2>Original Order Items</h2>

        {!orderRequiresKitchen(currentOrder, getItemById) && (
          <p
            style={{
              margin: "0 0 12px",
              padding: "9px 12px",
              borderRadius: "8px",
              background: "rgba(217, 119, 6, 0.1)",
              color: "#92400e",
              fontSize: "13px",
              fontWeight: 600,
            }}
          >
            Cooldrinks &amp; Desserts Only — routed to Staff (Counter), not sent to Kitchen.
          </p>
        )}

        {currentOrder.items.length === 0 ? (
          <p>No original order items found.</p>
        ) : (
          (() => {
            const { kitchenItems, staffCounterItems } =
              partitionOrderItemsWithIndex(currentOrder.items, getItemById);

            return (
              <div style={{ display: "grid", gap: "14px" }}>
                {staffCounterItems.length > 0 && (
                  <div
                    style={{
                      padding: "12px 14px",
                      borderRadius: "10px",
                      border: "1px solid rgba(217, 119, 6, 0.35)",
                      background: "rgba(217, 119, 6, 0.08)",
                    }}
                  >
                    <h3
                      style={{
                        margin: "0 0 8px",
                        fontSize: "14px",
                        color: "#92400e",
                      }}
                    >
                      Non-Kitchen Items (Staff: Cooldrinks &amp; Desserts)
                    </h3>
                    <div style={{ display: "grid", gap: "6px" }}>
                      {staffCounterItems.map(({ item, originalIndex }) =>
                        renderOrderItemRow(item, originalIndex, {
                          targetType: "original",
                          canModify: !isOrderTerminal,
                        }),
                      )}
                    </div>
                  </div>
                )}

                {kitchenItems.length > 0 && (
                  <div style={{ display: "grid", gap: "6px" }}>
                    {staffCounterItems.length > 0 && (
                      <h3
                        style={{
                          margin: "0 0 4px",
                          fontSize: "14px",
                          color: "#374151",
                        }}
                      >
                        Kitchen Items (Food)
                      </h3>
                    )}
                    {kitchenItems.map(({ item, originalIndex }) =>
                      renderOrderItemRow(item, originalIndex, {
                        targetType: "original",
                        canModify: !isOrderTerminal,
                      }),
                    )}
                  </div>
                )}
              </div>
            );
          })()
        )}
      </div>

      {/* ================================================== */}
      {/* ADDITIONAL ITEM BATCHES */}
      {/* ================================================== */}

      <div
        style={{
          padding: "20px",
          border: "1px solid #ddd",
          borderRadius: "14px",
          marginBottom: "20px",
        }}
      >
        <h2>Additional Items & Payments</h2>

        <p style={{ color: "#666" }}>
          Every Order More checkout creates a separate
          payment batch under the same original order.
        </p>

        {additionalBatches.length === 0 ? (
          <>
            {currentOrder.additionalItems.length === 0 ? (
              <p>No additional items have been ordered.</p>
            ) : (
              <>
                <p>
                  Legacy additional items are available,
                  but no separate payment batch records
                  exist for them.
                </p>

                {currentOrder.additionalItems.map(
                  (item, index) => (
                    <div
                      key={`${item.name}-${index}`}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: "16px",
                        padding: "8px 0",
                        borderBottom: "1px solid #eee",
                      }}
                    >
                      <span>
                        {item.name} × {item.quantity}
                      </span>

                      <strong>
                        {formatCurrency(
                          item.unitPrice * item.quantity,
                        )}
                      </strong>
                    </div>
                  ),
                )}
              </>
            )}
          </>
        ) : (
          <div
            style={{
              display: "grid",
              gap: "18px",
              marginTop: "18px",
            }}
          >
            {additionalBatches.map((batch, index) => {
              const nextBatchStatuses =
                getNextBatchStatuses(batch.status);

              const canConfirmPayment =
                !isOrderTerminal &&
                batch.status === "payment-pending" &&
                batch.paymentStatus === "pending" &&
                (
                  batch.paymentMethod === "upi" ||
                  batch.paymentMethod === "counter"
                );

              return (
                <div
                  key={batch.id}
                  style={{
                    padding: "18px",
                    border: "1px solid #ddd",
                    borderRadius: "12px",
                    background: "#fafafa",
                  }}
                >
                  {/* Batch heading */}

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: "12px",
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <h3 style={{ margin: "0 0 6px", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <span>
                          {batch.isReplacement
                            ? `Replacement Batch ${index + 1}`
                            : `Additional Batch ${index + 1}`}
                        </span>
                        {batch.serviceType === "takeaway" ? (
                          <span
                            style={{
                              fontSize: "11px",
                              fontWeight: 700,
                              padding: "3px 9px",
                              borderRadius: "999px",
                              background: "#fef3c7",
                              color: "#92400e",
                              border: "1px solid #f59e0b",
                            }}
                          >
                            TAKEAWAY PARCEL (AFTER DINING)
                          </span>
                        ) : currentOrder.type === "dine-in" ? (
                          <span
                            style={{
                              fontSize: "11px",
                              fontWeight: 700,
                              padding: "3px 9px",
                              borderRadius: "999px",
                              background: "#e0f2fe",
                              color: "#075985",
                            }}
                          >
                            SERVE AT TABLE
                          </span>
                        ) : null}
                      </h3>

                      {batch.isReplacement && (
                        <p
                          style={{
                            margin: "0 0 4px",
                            fontSize: "12px",
                            fontWeight: 700,
                            color: "#92400e",
                          }}
                        >
                          Customer-Approved Replacement
                          {batch.replacesItemNames?.length
                            ? ` for: ${batch.replacesItemNames.join(", ")}`
                            : ""}
                          {(batch.cancelledCreditApplied ?? 0) > 0
                            ? ` • Credit Applied: ${formatCurrency(batch.cancelledCreditApplied ?? 0)}`
                            : ""}
                        </p>
                      )}

                      <p
                        style={{
                          margin: 0,
                          color: "#666",
                          fontSize: "12px",
                          wordBreak: "break-all",
                        }}
                      >
                        Batch ID: {batch.id}
                      </p>
                    </div>

                    <strong>
                      {formatBatchStatus(batch.status)}
                    </strong>
                  </div>

                  {/* Batch items */}

                  <h4>Items</h4>

                  <div style={{ display: "grid", gap: "8px" }}>
                    {batch.items.map((item, itemIndex) =>
                      renderOrderItemRow(item, itemIndex, {
                        compact: true,
                        targetType: "batch",
                        batchId: batch.id,
                        canModify:
                          !isOrderTerminal && batch.status !== "cancelled",
                      }),
                    )}
                  </div>

                  {/* Batch payment */}

                  <div
                    style={{
                      marginTop: "16px",
                      padding: "14px",
                      background: "#fff",
                      borderRadius: "8px",
                    }}
                  >
                    <h4 style={{ marginTop: 0 }}>
                      Batch Payment
                    </h4>

                    <p>
                      <strong>Method:</strong>{" "}
                      {formatPaymentMethod(
                        batch.paymentMethod,
                      )}
                    </p>

                    <p>
                      <strong>Payment Status:</strong>{" "}
                      {formatPaymentStatus(
                        batch.paymentStatus,
                      )}
                    </p>

                    <p>
                      <strong>Subtotal:</strong>{" "}
                      {formatCurrency(batch.subtotal)}
                    </p>

                    <p>
                      <strong>GST:</strong>{" "}
                      {formatCurrency(batch.taxAmount)}
                    </p>

                    <p>
                      <strong>Batch Total:</strong>{" "}
                      {formatCurrency(batch.totalAmount)}
                    </p>

                    <p>
                      <strong>Created:</strong>{" "}
                      {formatDate(batch.createdAt)}
                    </p>

                    <p>
                      <strong>Last Updated:</strong>{" "}
                      {formatDate(batch.updatedAt)}
                    </p>

                    {(currentOrder.batchPaymentReferences?.[batch.id]?.reference ||
                      batch.paymentReference) && (
                      <p>
                        <strong>Batch UPI Ref / UTR:</strong>{" "}
                        <code>
                          {currentOrder.batchPaymentReferences?.[batch.id]
                            ?.reference || batch.paymentReference}
                        </code>
                      </p>
                    )}

                    {batch.paymentStatus === "paid" &&
                      batch.verifiedByEmail && (
                        <p style={{ fontSize: "13px", color: "#166534" }}>
                          <strong>Verified by:</strong> {batch.verifiedByEmail}
                          {batch.verifiedAt
                            ? ` on ${formatDate(batch.verifiedAt)}`
                            : ""}
                          {batch.collectedAmount !== undefined
                            ? ` • Collected: ${formatCurrency(batch.collectedAmount)}`
                            : ""}
                        </p>
                      )}

                    {/* Confirm payment */}

                    {canConfirmPayment && (
                      <ManualPaymentVerifyPanel
                        orderId={currentOrder.id}
                        method={batch.paymentMethod}
                        expectedAmount={batch.totalAmount}
                        customerReference={
                          currentOrder.batchPaymentReferences?.[batch.id]
                            ?.reference || batch.paymentReference
                        }
                        verificationStatus={
                          currentOrder.batchPaymentReferences?.[batch.id]
                            ?.verificationStatus ||
                          batch.paymentVerificationStatus
                        }
                        buttonLabel="Confirm Additional Payment"
                        onConfirm={(details) =>
                          confirmAdditionalPayment(
                            currentOrder.id,
                            batch.id,
                            details,
                          )
                        }
                      />
                    )}

                    {/* Card payment warning */}

                    {batch.status === "payment-pending" &&
                      batch.paymentStatus === "pending" &&
                      batch.paymentMethod === "card" && (
                        <p
                          style={{
                            color: "#b45309",
                            fontSize: "13px",
                          }}
                        >
                          Card payment is awaiting real
                          gateway verification. Manual
                          confirmation is disabled.
                        </p>
                      )}
                  </div>

                  {/* Batch kitchen workflow */}

                  <div style={{ marginTop: "16px" }}>
                    <h4>Additional Items Kitchen Status</h4>

                    <p>
                      Current status:{" "}
                      <strong>
                        {formatBatchStatus(batch.status)}
                      </strong>
                    </p>

                    {batch.paymentStatus !== "paid" &&
                      batch.status !== "cancelled" && (
                        <p
                          style={{
                            color: "#b45309",
                            fontSize: "13px",
                          }}
                        >
                          Payment must be verified before
                          these additional items can enter
                          kitchen processing.
                        </p>
                      )}

                    {nextBatchStatuses.length === 0 ? (
                      <p style={{ color: "#666" }}>
                        No further batch status changes
                        are available.
                      </p>
                    ) : (
                      <div
                        style={{
                          display: "flex",
                          gap: "10px",
                          flexWrap: "wrap",
                        }}
                      >
                        {nextBatchStatuses.map(
                          (nextStatus) => {
                            const isKitchenProgress =
                              [
                                "accepted",
                                "preparing",
                                "ready",
                                "served",
                              ].includes(nextStatus);

                            const disabled =
                              isOrderTerminal ||
                              (
                                isKitchenProgress &&
                                batch.paymentStatus !== "paid"
                              );

                            return (
                              <button
                                key={nextStatus}
                                type="button"
                                disabled={disabled}
                                onClick={() =>
                                  handleAdditionalBatchStatusChange(
                                    batch,
                                    nextStatus,
                                  )
                                }
                                style={{
                                  ...(nextStatus === "cancelled"
                                    ? dangerButtonStyle
                                    : buttonStyle),
                                  opacity: disabled ? 0.5 : 1,
                                  cursor: disabled
                                    ? "not-allowed"
                                    : "pointer",
                                }}
                              >
                                {nextStatus === "cancelled"
                                  ? "Cancel Batch"
                                  : formatBatchStatus(
                                      nextStatus,
                                    )}
                              </button>
                            );
                          },
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ================================================== */}
      {/* COMBINED & ORIGINAL BILL SUMMARY */}
      {/* ================================================== */}

      {(() => {
        const activeBatches = additionalBatches.filter(
          (batch) => batch.status !== "cancelled",
        );
        const batchesSubtotal = activeBatches.reduce(
          (sum, b) => sum + b.subtotal,
          0,
        );
        const batchesTax = activeBatches.reduce(
          (sum, b) => sum + b.taxAmount,
          0,
        );
        const batchesTotal = activeBatches.reduce(
          (sum, b) => sum + b.totalAmount,
          0,
        );
        const combinedSubtotal = currentOrder.subtotal + batchesSubtotal;
        const combinedTax = currentOrder.taxAmount + batchesTax;
        const combinedTotal = currentOrder.totalAmount + batchesTotal;
        const paidSoFar =
          (currentOrder.paymentStatus === "paid"
            ? currentOrder.collectedAmount ?? currentOrder.totalAmount
            : 0) +
          activeBatches
            .filter((b) => b.paymentStatus === "paid")
            .reduce((sum, b) => sum + (b.collectedAmount ?? b.totalAmount), 0);
        const balanceDue = Math.max(
          0,
          Math.round((combinedTotal - paidSoFar) * 100) / 100,
        );

        return (
          <div
            style={{
              padding: "20px",
              border: "1px solid #ddd",
              borderRadius: "14px",
              marginBottom: "20px",
            }}
          >
            <h2>
              {activeBatches.length > 0
                ? "Combined Order Bill Summary"
                : "Original Order Bill Summary"}
            </h2>

            {currentOrder.originalTotalAmount !== undefined &&
              currentOrder.originalTotalAmount !== currentOrder.totalAmount && (
                <p style={{ color: "#6b7280", fontSize: "13px" }}>
                  <strong>Original Preserved Bill:</strong>{" "}
                  <span style={{ textDecoration: "line-through" }}>
                    {formatCurrency(currentOrder.originalTotalAmount)}
                  </span>
                </p>
              )}

            <p>
              <strong>Original Order Subtotal + Tax:</strong>{" "}
              {formatCurrency(currentOrder.subtotal)} +{" "}
              {formatCurrency(currentOrder.taxAmount)} ={" "}
              <strong>{formatCurrency(currentOrder.totalAmount)}</strong>
            </p>

            {activeBatches.length > 0 && (
              <>
                <p>
                  <strong>
                    Added Items ({activeBatches.length}{" "}
                    {activeBatches.length === 1 ? "batch" : "batches"}):
                  </strong>{" "}
                  {formatCurrency(batchesSubtotal)} +{" "}
                  {formatCurrency(batchesTax)} tax ={" "}
                  <strong>{formatCurrency(batchesTotal)}</strong>
                </p>

                <p>
                  <strong>Combined Subtotal:</strong>{" "}
                  {formatCurrency(combinedSubtotal)}
                </p>

                <p>
                  <strong>Combined Tax (GST):</strong>{" "}
                  {formatCurrency(combinedTax)}
                </p>
              </>
            )}

            <h2>
              {activeBatches.length > 0
                ? "Combined Grand Total: "
                : "Updated Order Total: "}
              {formatCurrency(combinedTotal)}
            </h2>

            <p style={{ fontSize: "14px", color: "#374151" }}>
              <strong>Paid So Far:</strong> {formatCurrency(paidSoFar)} ·{" "}
              <strong>Balance Due:</strong>{" "}
              <span
                style={{
                  color: balanceDue > 0 ? "#b45309" : "#15803d",
                  fontWeight: 700,
                }}
              >
                {formatCurrency(balanceDue)}
              </span>
            </p>

            {(currentOrder.eligibleRefundAmount ?? 0) > 0 && (
              <p
                style={{
                  padding: "10px 12px",
                  borderRadius: "8px",
                  background: "rgba(180, 35, 24, 0.08)",
                  color: "#991b1b",
                  fontSize: "13px",
                  fontWeight: 600,
                }}
              >
                Eligible Manual Refund (from collected payment):{" "}
                {formatCurrency(currentOrder.eligibleRefundAmount ?? 0)}
              </p>
            )}

            {balanceDue > 0 &&
              !isOrderTerminal &&
              (role === "staff" || role === "admin") && (
                <div style={{ marginTop: "14px" }}>
                  <ManualPaymentVerifyPanel
                    orderId={currentOrder.id}
                    method={
                      currentOrder.paymentMethod === "upi" ||
                      activeBatches.some(
                        (b) =>
                          b.paymentStatus === "pending" &&
                          b.paymentMethod === "upi",
                      )
                        ? "upi"
                        : "counter"
                    }
                    expectedAmount={balanceDue}
                    customerReference={
                      currentOrder.paymentReference ||
                      activeBatches
                        .filter((b) => b.paymentStatus === "pending")
                        .map(
                          (b) =>
                            currentOrder.batchPaymentReferences?.[b.id]
                              ?.reference || b.paymentReference,
                        )
                        .find(Boolean)
                    }
                    verificationStatus={currentOrder.paymentVerificationStatus}
                    buttonLabel={`Confirm Combined Balance (${formatCurrency(balanceDue)})`}
                    onConfirm={(details) =>
                      confirmPayment(currentOrder.id, {
                        ...details,
                        amountReceived: details?.amountReceived ?? balanceDue,
                        settleAllUnpaidBatches: true,
                      })
                    }
                    onConfirmSplit={(split) =>
                      confirmSplitPayment(currentOrder.id, split)
                    }
                  />
                </div>
              )}
          </div>
        );
      })()}

      {/* ================================================== */}
      {/* GAMING */}
      {/* ================================================== */}

      {currentOrder.gamingSessionId && (
        <div
          style={{
            padding: "20px",
            border: "1px solid #ddd",
            borderRadius: "14px",
            marginBottom: "20px",
          }}
        >
          <h2>Gaming</h2>

          <p>
            <strong>Gaming Session:</strong>{" "}
            {currentOrder.gamingSessionId}
          </p>

          <Link
            to={`/games?order=${currentOrder.id}&session=${currentOrder.gamingSessionId}`}
          >
            Open Gaming Session
          </Link>
        </div>
      )}

      {/* ================================================== */}
      {/* ORDER NOTES */}
      {/* ================================================== */}

      {currentOrder.orderNotes && (
        <div
          style={{
            padding: "20px",
            border: "1px solid #ddd",
            borderRadius: "14px",
            marginBottom: "20px",
          }}
        >
          <h2>Order Notes</h2>
          <p>{currentOrder.orderNotes}</p>
        </div>
      )}
    </section>
  );
}
