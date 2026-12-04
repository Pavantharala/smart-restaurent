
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

import {
  Link,
  useNavigate,
  useParams,
} from "react-router-dom";

import { useAuth } from "../../context/AuthContext";
import { useOrder } from "../../context/OrderContext";
import { useMenu } from "../../context/MenuContext";

import type {
  OrderStatus,
  OrderAdditionBatch,
} from "../../types/Order";

import {
  getNextOrderStatuses,
} from "../../utils/orderStatus";
import {
  isStaffCounterItem,
  orderRequiresKitchen,
  partitionOrderItems,
} from "../../utils/kitchenItems";
import OrderItemThumbnail from "../../components/orders/OrderItemThumbnail";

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

  function renderOrderItemRow(
    item: NonNullable<ReturnType<typeof getOrderById>>["items"][number],
    index: number,
    compact = false,
  ) {
    const isStaffItem = isStaffCounterItem(item, getItemById);

    return (
      <div
        key={`${item.menuItemId}-${item.name}-${index}`}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: compact ? "12px" : "16px",
          padding: compact ? "8px 0" : "10px 0",
          borderBottom: compact ? "1px solid #e5e5e5" : "1px solid #eee",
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
              <strong>{item.name}</strong>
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
          </div>
        </div>

        <strong>
          {formatCurrency(item.unitPrice * item.quantity)}
        </strong>
      </div>
    );
  }

  // Admin returns to Admin Orders.
  // Staff returns to the Staff Dashboard.
  const ordersBackPath =
  role === "admin" ? "/admin/orders" : "/staff/orders";
  const {
    getOrderById,
    updateOrderStatus,
    cancelOrder,
    confirmAdditionalPayment,
    updateAdditionalBatchStatus,
  } = useOrder();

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

  async function handleStatusChange(nextStatus: OrderStatus) {
    if (nextStatus === "cancelled") {
      const confirmed = window.confirm(
        `Are you sure you want to cancel order ${currentOrder.id}?`,
      );

      if (!confirmed) return;
    }

    try {
      const success =
        nextStatus === "cancelled"
          ? await cancelOrder(currentOrder.id)
          : await updateOrderStatus(
              currentOrder.id,
              nextStatus,
            );

      if (!success) {
        window.alert(
          "Order status could not be updated. Please refresh and check the order.",
        );
      }
    } catch (error) {
      console.error(
        "Smart Cafe: Order status update failed:",
        error,
      );

      window.alert(
        error instanceof Error
          ? error.message
          : "Failed to save the order status.",
      );
    }
  }

  // ========================================================
  // CONFIRM ADDITIONAL BATCH PAYMENT
  // ========================================================

  async function handleAdditionalPaymentConfirmation(
    batch: OrderAdditionBatch,
  ) {
    if (batch.paymentMethod === "card") {
      window.alert(
        "Card payment cannot be manually confirmed. A live card payment verification integration is required.",
      );

      return;
    }

    if (
      batch.status !== "payment-pending" ||
      batch.paymentStatus !== "pending"
    ) {
      window.alert(
        "This additional batch is not awaiting payment confirmation.",
      );

      return;
    }

    const confirmed = window.confirm(
      [
        `Verify payment for additional items in order ${currentOrder.id}?`,
        "",
        `Batch: ${batch.id}`,
        `Method: ${formatPaymentMethod(batch.paymentMethod)}`,
        `Amount: ${formatCurrency(batch.totalAmount)}`,
        "",
        "Only confirm after independently verifying that the payment was received.",
      ].join("\n"),
    );

    if (!confirmed) return;

    try {
      const success = await confirmAdditionalPayment(
        currentOrder.id,
        batch.id,
      );

      if (!success) {
        window.alert(
          "Additional payment could not be confirmed. Check the payment status and your staff permissions.",
        );
      }
    } catch (error) {
      console.error(
        "Smart Cafe: Additional payment confirmation failed:",
        error,
      );

      window.alert(
        error instanceof Error
          ? error.message
          : "Failed to confirm additional payment.",
      );
    }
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
          </p>
        </div>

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

        <p
          style={{
            color: "#666",
            fontSize: "13px",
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
            const { kitchenItems, staffCounterItems } = partitionOrderItems(
              currentOrder.items,
              getItemById,
            );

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
                      {staffCounterItems.map((item, index) =>
                        renderOrderItemRow(item, index),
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
                    {kitchenItems.map((item, index) =>
                      renderOrderItemRow(item, index),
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
                      <h3 style={{ margin: "0 0 6px" }}>
                        Additional Batch {index + 1}
                      </h3>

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
                      renderOrderItemRow(item, itemIndex, true),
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

                    {/* Confirm payment */}

                    {canConfirmPayment && (
                      <button
                        type="button"
                        onClick={() =>
                          handleAdditionalPaymentConfirmation(
                            batch,
                          )
                        }
                        style={{
                          ...buttonStyle,
                          background: "#166534",
                          color: "#fff",
                          border: "1px solid #166534",
                          marginTop: "8px",
                        }}
                      >
                        Confirm Additional Payment
                      </button>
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
      {/* ORIGINAL BILL SUMMARY */}
      {/* ================================================== */}

      <div
        style={{
          padding: "20px",
          border: "1px solid #ddd",
          borderRadius: "14px",
          marginBottom: "20px",
        }}
      >
        <h2>Original Order Bill Summary</h2>

        <p>
          <strong>Subtotal:</strong>{" "}
          {formatCurrency(currentOrder.subtotal)}
        </p>

        <p>
          <strong>Tax:</strong>{" "}
          {formatCurrency(currentOrder.taxAmount)}
        </p>

        <h2>
          Original Total:{" "}
          {formatCurrency(currentOrder.totalAmount)}
        </h2>

        <p
          style={{
            color: "#666",
            fontSize: "13px",
          }}
        >
          Additional batch totals are displayed
          separately above and are not added to or
          substituted for the original order total.
        </p>
      </div>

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
