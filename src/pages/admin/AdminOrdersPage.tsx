
//
// SMART CAFE - ADMIN ORDER MANAGEMENT
//
// Phase 17.10
// Advanced Order Search & Filtering
// Phase 32.4.2
// Staff/Admin Payment Verification
// Phase 32.5
// Persistence Error Handling
//
// =========================================================

import { Link, useLocation } from "react-router-dom";
import { useMemo, useState } from "react";
import { ChefHat, CreditCard, ExternalLink, MessageCircle, Printer, ReceiptText, RotateCcw } from "lucide-react";

import { useOrder } from "../../context/OrderContext";
import { useMenu } from "../../context/MenuContext";
import { useSettings } from "../../context/SettingsContext";
import { useTable } from "../../context/TableContext";

import type {
  Order,
  OrderStatus,
  OrderType,
} from "../../types/Order";

import {
  getNextOrderStatuses,
} from "../../utils/orderStatus";
import { partitionAllOrderItems } from "../../utils/kitchenItems";
import OrderItemThumbnail from "../../components/orders/OrderItemThumbnail";
import OrderSlipModal from "../../components/orders/OrderSlipModal";
import RoomCallVerifyBanner from "../../components/orders/RoomCallVerifyBanner";

import "./AdminOrdersPage.css";

// =========================================================
// FILTER TYPES
// =========================================================

type PaymentStatusFilter =
  | "all"
  | "pending"
  | "paid"
  | "failed"
  | "refunded"
  | "cancelled";

type PaymentMethodFilter =
  | "all"
  | "upi"
  | "card"
  | "counter";

type GamingFilter =
  | "all"
  | "gaming"
  | "non-gaming";

type RoutingFilter =
  | "all"
  | "non-kitchen"
  | "non-kitchen-only"
  | "kitchen";

type SortOrder =
  | "newest"
  | "oldest";

// =========================================================
// STATUS LABEL
// =========================================================

function formatStatus(status: OrderStatus) {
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
      return status;
  }
}

// =========================================================
// ORDER TYPE LABEL
// =========================================================

function formatOrderType(type: OrderType) {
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

// =========================================================
// PAYMENT STATUS LABEL
// =========================================================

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
    case "cancelled":
      return "Cancelled";
    default:
      return status;
  }
}

// =========================================================
// PAYMENT METHOD LABEL
// =========================================================

function formatPaymentMethod(method: string) {
  switch (method) {
    case "upi":
      return "UPI";
    case "card":
      return "Card";
    case "counter":
      return "Counter";
    default:
      return method;
  }
}

// =========================================================
// CURRENCY
// =========================================================

function formatCurrency(value: number) {
  return `₹${Number(value).toFixed(2)}`;
}

// =========================================================
// DATE / TIME
// =========================================================

function formatDateTime(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString();
}

function buildWhatsAppOrderUrl(
  order: Order,
  restaurantName: string,
  tableLabel?: number | string,
): string | null {
  const digits = (order.customer?.phone || "").replace(/\D/g, "");
  if (digits.length < 7) return null;
  const intlDigits = digits.length === 10 ? `91${digits}` : digits;
  const serviceLine =
    order.type === "dine-in"
      ? `Dine-In${tableLabel ? ` (Table ${tableLabel})` : ""}`
      : order.type === "room-service"
        ? `Room Service${order.roomServiceName ? ` (${order.roomServiceName})` : ""}`
        : order.type === "waiting-lounge"
          ? "Waiting Lounge"
          : "Takeaway";
  const text = [
    `*${restaurantName || "Aroma Bakery"}*`,
    `Order: *#${order.id}*`,
    `Service: ${serviceLine}`,
    `Status: ${order.status.toUpperCase()}`,
    `Total: ₹${Number(order.totalAmount || 0).toFixed(2)} (${order.paymentStatus.toUpperCase()})`,
    `Thank you for ordering with us!`,
  ].join("\n");
  return `https://wa.me/${intlDigits}?text=${encodeURIComponent(text)}`;
}

// =========================================================
// ADMIN ORDERS PAGE
// =========================================================

export default function AdminOrdersPage() {

  const { pathname } = useLocation();
  const isStaffView = pathname.startsWith("/staff");

  const ordersBasePath = isStaffView
    ? "/staff/orders"
    : "/admin/orders";
  // =======================================================
  // ORDER CONTEXT
  // =======================================================

  const {
    orders,
    updateOrderStatus,
    cancelOrder,
    confirmPayment,
  } = useOrder();
  const { getItemById } = useMenu();
  const { settings } = useSettings();
  const { getTableById } = useTable();

  const [slipOrder, setSlipOrder] = useState<Order | null>(null);
  const [slipMode, setSlipMode] = useState<"bill" | "kot">("bill");
  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    tone: "danger" | "primary";
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // =======================================================
  // SEARCH
  // =======================================================

  const [searchText, setSearchText] = useState("");

  // =======================================================
  // BASIC FILTERS
  // =======================================================

  const [statusFilter, setStatusFilter] =
    useState<"all" | "active" | OrderStatus>("all");

  const [typeFilter, setTypeFilter] =
    useState<"all" | OrderType>("all");

  // =======================================================
  // PAYMENT FILTERS
  // =======================================================

  const [paymentStatusFilter, setPaymentStatusFilter] =
    useState<PaymentStatusFilter>("all");

  const [paymentMethodFilter, setPaymentMethodFilter] =
    useState<PaymentMethodFilter>("all");

  // =======================================================
  // GAMING FILTER
  // =======================================================

  const [gamingFilter, setGamingFilter] =
    useState<GamingFilter>("all");

  const [routingFilter, setRoutingFilter] =
    useState<RoutingFilter>("all");

  // =======================================================
  // SORT
  // =======================================================

  const [sortOrder, setSortOrder] =
    useState<SortOrder>("newest");
  const [visibleLimit, setVisibleLimit] = useState(40);

  // =======================================================
  // FILTER + SEARCH + SORT
  // =======================================================

  const filteredOrders = useMemo(() => {
    const search = searchText.trim().toLowerCase();

    return [...orders]
      .filter((order) => {
        if (statusFilter === "active") {
          if (
            order.status === "completed" ||
            order.status === "cancelled"
          ) {
            return false;
          }
        } else if (
          statusFilter !== "all" &&
          order.status !== statusFilter
        ) {
          return false;
        }

        if (
          typeFilter !== "all" &&
          order.type !== typeFilter
        ) {
          return false;
        }

        if (
          paymentStatusFilter !== "all" &&
          order.paymentStatus !== paymentStatusFilter
        ) {
          return false;
        }

        if (
          paymentMethodFilter !== "all" &&
          order.paymentMethod !== paymentMethodFilter
        ) {
          return false;
        }

        if (
          gamingFilter === "gaming" &&
          !order.gamingSessionId
        ) {
          return false;
        }

        if (
          gamingFilter === "non-gaming" &&
          order.gamingSessionId
        ) {
          return false;
        }

        if (routingFilter !== "all") {
          const { kitchenItems, staffCounterItems } =
            partitionAllOrderItems(order, getItemById);

          if (
            routingFilter === "non-kitchen" &&
            staffCounterItems.length === 0
          ) {
            return false;
          }

          if (
            routingFilter === "non-kitchen-only" &&
            (staffCounterItems.length === 0 || kitchenItems.length > 0)
          ) {
            return false;
          }

          if (
            routingFilter === "kitchen" &&
            kitchenItems.length === 0
          ) {
            return false;
          }
        }

        if (search) {
          const searchableText = [
            order.id,
            order.customer?.name,
            order.customer?.phone,
            order.customer?.email,
            order.tableId,
            order.type,
            order.status,
            order.paymentStatus,
            order.paymentMethod,
            order.gamingSessionId,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();

          if (!searchableText.includes(search)) {
            return false;
          }
        }

        return true;
      })
      .sort((a, b) => {
        const timeA = new Date(a.createdAt).getTime();
        const timeB = new Date(b.createdAt).getTime();

        if (sortOrder === "newest") {
          return timeB - timeA;
        }

        return timeA - timeB;
      });
  }, [
    orders,
    searchText,
    statusFilter,
    typeFilter,
    paymentStatusFilter,
    paymentMethodFilter,
    gamingFilter,
    routingFilter,
    sortOrder,
    getItemById,
  ]);

  // =======================================================
  // SUMMARY COUNTS
  // =======================================================

  const totalOrders = orders.length;

  const activeOrders = orders.filter(
    (order) =>
      order.status !== "completed" &&
      order.status !== "cancelled",
  ).length;

  const completedOrders = orders.filter(
    (order) => order.status === "completed",
  ).length;

  const cancelledOrders = orders.filter(
    (order) => order.status === "cancelled",
  ).length;

  // =======================================================
  // STATUS CHANGE
  // =======================================================

  async function executeStatusChange(orderId: string, nextStatus: OrderStatus) {
    setActionFeedback(null);
    try {
      const success =
        nextStatus === "cancelled"
          ? await cancelOrder(orderId)
          : await updateOrderStatus(orderId, nextStatus);

      if (!success) {
        setActionFeedback({
          type: "error",
          text: `Order ${orderId} could not change to "${nextStatus}". Check payment/order state and refresh.`,
        });
      } else {
        setActionFeedback({
          type: "success",
          text: `Order ${orderId} updated to ${formatStatus(nextStatus)}.`,
        });
      }
    } catch (error) {
      console.error("Smart Cafe: Order status update failed:", error);
      setActionFeedback({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Failed to save the order status. Please try again.",
      });
    }
  }

  function handleStatusChange(orderId: string, nextStatus: OrderStatus) {
    if (nextStatus === "cancelled") {
      setConfirmDialog({
        title: `Cancel Order ${orderId}?`,
        message: `This will cancel order ${orderId} and release any linked table/room assignment.`,
        confirmLabel: "Yes, Cancel Order",
        tone: "danger",
        onConfirm: () => executeStatusChange(orderId, "cancelled"),
      });
      return;
    }

    void executeStatusChange(orderId, nextStatus);
  }

  // =======================================================
  // MANUAL PAYMENT VERIFICATION
  // =======================================================

  async function executePaymentConfirmation(orderId: string, combinedDue?: number) {
    setActionFeedback(null);
    try {
      const success = await confirmPayment(orderId, {
        settleAllUnpaidBatches: true,
        ...(combinedDue !== undefined ? { amountReceived: combinedDue } : {}),
      });

      if (success) {
        setActionFeedback({
          type: "success",
          text: `Payment successfully confirmed for order ${orderId}.`,
        });
      } else {
        setActionFeedback({
          type: "error",
          text: `Payment confirmation failed for ${orderId}. Please refresh and check permissions/status.`,
        });
      }
    } catch (error) {
      console.error("Smart Cafe: Payment confirmation failed:", error);
      setActionFeedback({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Payment confirmation failed. Please try again.",
      });
    }
  }

  function handlePaymentConfirmation(orderId: string, combinedDue?: number) {
    setConfirmDialog({
      title: `Confirm Payment for ${orderId}`,
      message: `Verify receipt of ${
        combinedDue !== undefined ? formatCurrency(combinedDue) : "order total"
      } in your UPI app or physical cash drawer before confirming.`,
      confirmLabel: "Yes, Confirm Payment",
      tone: "primary",
      onConfirm: () => executePaymentConfirmation(orderId, combinedDue),
    });
  }

  // =======================================================
  // CLEAR ALL FILTERS
  // =======================================================

  function clearFilters() {
    setSearchText("");
    setStatusFilter("all");
    setTypeFilter("all");
    setPaymentStatusFilter("all");
    setPaymentMethodFilter("all");
    setGamingFilter("all");
    setRoutingFilter("all");
    setSortOrder("newest");
  }

  // =======================================================
  // UI
  // =======================================================

  return (
    <section className="admin-orders-page">

      {/* HEADER */}

      <header className="admin-orders-header">
        <div>
          <p className="admin-orders-eyebrow">
            {(settings.restaurantName || "AROMA BAKERY").toUpperCase()} •{" "}
            {isStaffView ? "STAFF LIVE DESK" : "ADMIN CONTROL"}
          </p>

          <h1>Order Management</h1>

          <p className="admin-orders-description">
            Monitor live Dine-In, Takeaway, Waiting Lounge &amp; Partner Lodge Room Service orders, verify calls &amp; payments, and print KOTs or Bills.
          </p>
        </div>

        <div className="admin-orders-header-quick">
          <Link
            to={isStaffView ? "/staff/billing" : "/admin/billing"}
            className="admin-orders-quick-btn is-primary"
          >
            <ReceiptText size={15} />
            POS Billing
          </Link>
          <Link
            to="/staff/reversals"
            className="admin-orders-quick-btn"
          >
            <RotateCcw size={15} />
            Reversals &amp; Returns
          </Link>
          {isStaffView ? (
            <Link to="/staff/items" className="admin-orders-quick-btn">
              <ExternalLink size={15} />
              Items &amp; Stock
            </Link>
          ) : (
            <>
              <Link to="/admin/payments" className="admin-orders-quick-btn">
                <CreditCard size={15} />
                Payments &amp; UPI
              </Link>
              <Link to="/admin/kitchen" className="admin-orders-quick-btn">
                <ChefHat size={15} />
                Kitchen View
              </Link>
              <Link to="/admin/orders/create" className="admin-orders-quick-btn">
                + Manual Order
              </Link>
            </>
          )}
        </div>
      </header>

      {/* SUMMARY CARDS */}

      <div className="admin-order-summary-grid">
        {(
          [
            {
              key: "all",
              label: "Total Orders",
              count: totalOrders,
            },
            {
              key: "active",
              label: "Active Orders",
              count: activeOrders,
            },
            {
              key: "completed",
              label: "Completed",
              count: completedOrders,
            },
            {
              key: "cancelled",
              label: "Cancelled",
              count: cancelledOrders,
            },
          ] as const
        ).map((card) => {
          const isSelected = statusFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              aria-pressed={isSelected}
              className={`admin-order-summary-card${
                isSelected ? " is-active" : ""
              }`}
              onClick={() =>
                setStatusFilter((prev) =>
                  prev === card.key && card.key !== "all" ? "all" : card.key,
                )
              }
            >
              <span>{card.label}</span>
              <strong>{card.count}</strong>
              <small>
                {isSelected ? "Showing" : "Click to filter"}
              </small>
            </button>
          );
        })}
      </div>

      {/* SEARCH + FILTERS */}

      <div className="admin-order-filters">

        <div className="admin-order-search">
          <label htmlFor="admin-order-search">
            Search Orders
          </label>

          <input
            id="admin-order-search"
            type="text"
            value={searchText}
            onChange={(event) =>
              setSearchText(event.target.value)
            }
            placeholder="Order ID, customer, phone, table..."
          />
        </div>

        <div className="admin-order-filter-field">
          <label htmlFor="admin-order-status-filter">
            Status
          </label>

          <select
            id="admin-order-status-filter"
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(
                event.target.value as "all" | "active" | OrderStatus,
              )
            }
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Orders</option>
            <option value="created">Created</option>
            <option value="payment-pending">Payment Pending</option>
            <option value="confirmed">Confirmed</option>
            <option value="accepted">Accepted</option>
            <option value="preparing">Preparing</option>
            <option value="ready">Ready</option>
            <option value="served">Served</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>

        <div className="admin-order-filter-field">
          <label htmlFor="admin-order-type-filter">
            Order Type
          </label>

          <select
            id="admin-order-type-filter"
            value={typeFilter}
            onChange={(event) =>
              setTypeFilter(
                event.target.value as "all" | OrderType,
              )
            }
          >
            <option value="all">All Order Types</option>
            <option value="dine-in">Dine-in</option>
            <option value="waiting-lounge">Waiting Lounge</option>
            <option value="takeaway">Takeaway</option>
            <option value="room-service">Room Service</option>
          </select>
        </div>

        <div className="admin-order-filter-field">
          <label htmlFor="admin-order-payment-status">
            Payment Status
          </label>

          <select
            id="admin-order-payment-status"
            value={paymentStatusFilter}
            onChange={(event) =>
              setPaymentStatusFilter(
                event.target.value as PaymentStatusFilter,
              )
            }
          >
            <option value="all">All Payment Statuses</option>
            <option value="pending">Pending</option>
            <option value="paid">Paid</option>
            <option value="failed">Failed</option>
            <option value="refunded">Refunded</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>

        <div className="admin-order-filter-field">
          <label htmlFor="admin-order-payment-method">
            Payment Method
          </label>

          <select
            id="admin-order-payment-method"
            value={paymentMethodFilter}
            onChange={(event) =>
              setPaymentMethodFilter(
                event.target.value as PaymentMethodFilter,
              )
            }
          >
            <option value="all">All Payment Methods</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="counter">Counter</option>
          </select>
        </div>

        <div className="admin-order-filter-field">
          <label htmlFor="admin-order-gaming">
            Gaming
          </label>

          <select
            id="admin-order-gaming"
            value={gamingFilter}
            onChange={(event) =>
              setGamingFilter(
                event.target.value as GamingFilter,
              )
            }
          >
            <option value="all">All Orders</option>
            <option value="gaming">Gaming Orders</option>
            <option value="non-gaming">Non-Gaming Orders</option>
          </select>
        </div>

        <div className="admin-order-filter-field">
          <label htmlFor="admin-order-routing">
            Item Type
          </label>

          <select
            id="admin-order-routing"
            value={routingFilter}
            onChange={(event) =>
              setRoutingFilter(
                event.target.value as RoutingFilter,
              )
            }
          >
            <option value="all">All Items</option>
            <option value="non-kitchen">Non-Kitchen Items (Drinks &amp; Desserts)</option>
            <option value="non-kitchen-only">Non-Kitchen Only (Staff Only)</option>
            <option value="kitchen">Kitchen Items (Food)</option>
          </select>
        </div>

        <div className="admin-order-filter-field">
          <label htmlFor="admin-order-sort">
            Sort
          </label>

          <select
            id="admin-order-sort"
            value={sortOrder}
            onChange={(event) =>
              setSortOrder(
                event.target.value as SortOrder,
              )
            }
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
          </select>
        </div>

        <button
          type="button"
          className="admin-order-clear-button"
          onClick={clearFilters}
        >
          Clear All Filters
        </button>

      </div>

      {/* ACTIVE FILTER SUMMARY */}

      {actionFeedback && (
        <div
          role={actionFeedback.type === "error" ? "alert" : "status"}
          style={{
            marginBottom: "14px",
            padding: "12px 16px",
            borderRadius: "10px",
            background: actionFeedback.type === "error" ? "#fef2f2" : "#dcfce7",
            border:
              actionFeedback.type === "error"
                ? "1px solid #fecaca"
                : "1px solid #86efac",
            color: actionFeedback.type === "error" ? "#b91c1c" : "#166534",
            fontWeight: 600,
            fontSize: "0.9rem",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px",
          }}
        >
          <span>{actionFeedback.text}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            style={{
              border: "none",
              background: "transparent",
              color: "inherit",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            ✕
          </button>
        </div>
      )}

      <div className="admin-order-results-info">
        Showing{" "}
        <strong>{Math.min(visibleLimit, filteredOrders.length)}</strong>{" "}
        of{" "}
        <strong>{filteredOrders.length}</strong> matching (
        {orders.length} total) orders

        {searchText.trim() && (
          <>
            {" "}matching{" "}
            <strong>"{searchText.trim()}"</strong>
          </>
        )}
      </div>

      {/* EMPTY STATE */}

      {filteredOrders.length === 0 && (
        <div className="admin-orders-empty">
          <h2>No Orders Found</h2>

          <p>
            There are no orders matching
            the current search or filters.
          </p>

          <button
            type="button"
            onClick={clearFilters}
            className="admin-order-empty-button"
          >
            Clear All Filters
          </button>
        </div>
      )}

      {/* ORDER LIST */}

      <div className="admin-order-list">
        {filteredOrders.slice(0, visibleLimit).map((order) => {
          const nextStatuses = getNextOrderStatuses(
            order.status,
          );
          const { kitchenItems, staffCounterItems } = partitionAllOrderItems(
            order,
            getItemById,
          );

          const tableObj = order.tableId ? getTableById(order.tableId) : undefined;
          const whatsappUrl = buildWhatsAppOrderUrl(
            order,
            settings.restaurantName,
            tableObj?.number ?? order.tableId,
          );

          return (
            <article
              key={order.id}
              className={`admin-order-card card-type-${order.type} card-status-${order.status}`}
            >

              {/* ORDER HEADER */}

              <div className="admin-order-card-header">
                <div>
                  <h2>Order #{order.id}</h2>

                  <p className="admin-order-type">
                    {formatOrderType(order.type)}
                    {order.type === "room-service" && order.roomServiceName
                      ? ` • ${order.roomServiceName}`
                      : ""}
                    {staffCounterItems.length > 0 && kitchenItems.length === 0
                      ? " • Non-Kitchen Only (Staff: Drinks & Desserts)"
                      : staffCounterItems.length > 0
                        ? " • Includes Non-Kitchen (Drinks & Desserts)"
                        : ""}
                  </p>
                  {order.type === "room-service" && (
                    <RoomCallVerifyBanner order={order} compact />
                  )}

                  {(order.additionalBatches ?? []).some(
                    (b) => b.status !== "cancelled",
                  ) && (
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "6px",
                        marginTop: "6px",
                      }}
                    >
                      {(order.additionalBatches ?? [])
                        .filter((b) => b.status !== "cancelled")
                        .map((batch, idx) => (
                          <span
                            key={batch.id}
                            style={{
                              fontSize: "11px",
                              fontWeight: 700,
                              padding: "2px 8px",
                              borderRadius: "999px",
                              background:
                                batch.serviceType === "takeaway"
                                  ? "#fef3c7"
                                  : "#e0f2fe",
                              color:
                                batch.serviceType === "takeaway"
                                  ? "#92400e"
                                  : "#075985",
                              border:
                                batch.serviceType === "takeaway"
                                  ? "1px solid #f59e0b"
                                  : "1px solid #7dd3fc",
                            }}
                          >
                            +Batch {idx + 1}:{" "}
                            {batch.serviceType === "takeaway"
                              ? "TAKEAWAY PARCEL"
                              : order.type === "dine-in"
                                ? "DINE-IN (TABLE)"
                                : "ADDED"}
                          </span>
                        ))}
                    </div>
                  )}

                  <p className="admin-order-created">
                    Created:{" "}
                    {formatDateTime(order.createdAt)}
                  </p>
                </div>

                <div className="admin-order-header-actions">
                  <span
                    className={`admin-order-status admin-order-status-${order.status}`}
                  >
                    {formatStatus(order.status)}
                  </span>

                  <button
                    type="button"
                    className="admin-order-details-button"
                    style={{
                      background: "#f0fdfa",
                      color: "#0f766e",
                      borderColor: "#99f6e4",
                    }}
                    onClick={() => {
                      setSlipMode("kot");
                      setSlipOrder(order);
                    }}
                  >
                    <ChefHat size={14} />
                    Kitchen KOT
                  </button>

                  <button
                    type="button"
                    className="admin-order-details-button"
                    style={{
                      background: "#fff7ed",
                      color: "#9a3412",
                      borderColor: "#fed7aa",
                    }}
                    onClick={() => {
                      setSlipMode("bill");
                      setSlipOrder(order);
                    }}
                  >
                    <Printer size={14} />
                    Print Bill
                  </button>

                  {whatsappUrl && (
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="admin-order-whatsapp-btn"
                      title="Send order status / bill update on WhatsApp"
                    >
                      <MessageCircle size={14} />
                      WhatsApp
                    </a>
                  )}

                  <Link
                    to={`${ordersBasePath}/${order.id}`}
                    className="admin-order-details-button"
                  >
                    View Details
                  </Link>
                </div>
              </div>

              {/* CUSTOMER, TABLE/ROOM & PAYMENT META GRID */}

              <div className="admin-order-meta-grid">
                <div className="admin-order-meta-box">
                  <h3>Customer</h3>
                  <p>
                    <strong>Name:</strong> {order.customer.name}
                  </p>
                  {order.customer.phone && (
                    <p>
                      <strong>Phone:</strong> {order.customer.phone}
                    </p>
                  )}
                  {order.customer.email && (
                    <p>
                      <strong>Email:</strong> {order.customer.email}
                    </p>
                  )}
                </div>

                {(order.tableId || order.type === "room-service") && (
                  <div className="admin-order-meta-box">
                    <h3>
                      {order.type === "room-service"
                        ? "Partner Lodge Room"
                        : "Dining Table"}
                    </h3>
                    {order.tableId && (
                      <p>
                        <strong>Table:</strong>{" "}
                        {tableObj ? `Table ${tableObj.number}` : order.tableId}
                      </p>
                    )}
                    {order.type === "room-service" && (
                      <p>
                        <strong>Room Service:</strong>{" "}
                        {order.roomServiceName || order.roomId || "Partner Room"}
                      </p>
                    )}
                  </div>
                )}

                <div className="admin-order-meta-box">
                  <h3>Payment</h3>
                  <p>
                    <strong>Method:</strong>{" "}
                    {formatPaymentMethod(order.paymentMethod)}
                  </p>
                  <p>
                    <strong>Status:</strong>{" "}
                    {formatPaymentStatus(order.paymentStatus)}
                  </p>

                  {(() => {
                    const unpaidBatches = (order.additionalBatches ?? []).filter(
                      (b) => b.status !== "cancelled" && b.paymentStatus === "pending",
                    );
                    const pendingCombinedDue =
                      Math.round(
                        ((order.paymentStatus === "pending"
                          ? Number(order.totalAmount) || 0
                          : 0) +
                          unpaidBatches.reduce(
                            (sum, b) => sum + (Number(b.totalAmount) || 0),
                            0,
                          )) *
                          100,
                      ) / 100;
                    const canVerifyCombined =
                      pendingCombinedDue > 0 &&
                      order.status !== "cancelled" &&
                      order.status !== "completed" &&
                      (order.paymentMethod === "upi" ||
                        order.paymentMethod === "counter" ||
                        unpaidBatches.some(
                          (b) =>
                            b.paymentMethod === "upi" ||
                            b.paymentMethod === "counter",
                        ));

                    return canVerifyCombined ? (
                      <div className="admin-payment-verification">
                        <p>
                          Verify combined receipt ({formatCurrency(pendingCombinedDue)}) before confirming.
                        </p>
                        <button
                          type="button"
                          className="admin-payment-verify-button"
                          onClick={() =>
                            handlePaymentConfirmation(order.id, pendingCombinedDue)
                          }
                        >
                          {unpaidBatches.length > 0
                            ? `Verify & Confirm Combined (${formatCurrency(pendingCombinedDue)})`
                            : "Verify & Confirm Payment"}
                        </button>
                      </div>
                    ) : null;
                  })()}

                  {order.paymentStatus === "pending" &&
                    order.paymentMethod === "card" && (
                      <p className="admin-payment-gateway-notice">
                        Card payment requires gateway verification.
                      </p>
                    )}
                </div>
              </div>

              {/* ITEMS */}

              <div className="admin-order-section">
                <h3>Items</h3>

                {staffCounterItems.length > 0 && (
                  <div className="admin-order-nonkitchen-box">
                    <div className="admin-order-nonkitchen-title">
                      Non-Kitchen Items (Staff: Cooldrinks &amp; Desserts)
                    </div>

                    <div className="admin-order-items">
                      {staffCounterItems.map((item, index) => (
                        <div
                          key={`${order.id}-staff-${item.menuItemId}-${index}`}
                          className="admin-order-item"
                        >
                          <div className="admin-order-item-left">
                            <OrderItemThumbnail item={item} size="sm" />
                            <span>
                              {item.name} × {item.quantity}
                            </span>
                          </div>

                          <strong>
                            {formatCurrency(item.unitPrice * item.quantity)}
                          </strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {kitchenItems.length > 0 && (
                  <div className="admin-order-kitchen-group">
                    {staffCounterItems.length > 0 && (
                      <div className="admin-order-kitchen-title">
                        Kitchen Items (Food)
                      </div>
                    )}
                    <div className="admin-order-items">
                      {kitchenItems.map((item, index) => (
                        <div
                          key={`${order.id}-kitchen-${item.menuItemId}-${index}`}
                          className="admin-order-item"
                        >
                          <div className="admin-order-item-left">
                            <OrderItemThumbnail item={item} size="sm" />
                            <span>
                              {item.name} × {item.quantity}
                            </span>
                          </div>

                          <strong>
                            {formatCurrency(item.unitPrice * item.quantity)}
                          </strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* TOTAL */}

              {(() => {
                const activeBatches = (order.additionalBatches ?? []).filter(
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
                const combinedSubtotal = order.subtotal + batchesSubtotal;
                const combinedTax = order.taxAmount + batchesTax;
                const combinedTotal = order.totalAmount + batchesTotal;

                return (
                  <div className="admin-order-total">
                    {activeBatches.length > 0 && (
                      <>
                        <div>
                          <span>Original Order</span>
                          <strong>{formatCurrency(order.totalAmount)}</strong>
                        </div>

                        <div>
                          <span>
                            Added Items ({activeBatches.length}{" "}
                            {activeBatches.length === 1 ? "batch" : "batches"})
                          </span>
                          <strong>+{formatCurrency(batchesTotal)}</strong>
                        </div>
                      </>
                    )}

                    <div>
                      <span>Subtotal</span>
                      <strong>{formatCurrency(combinedSubtotal)}</strong>
                    </div>

                    <div>
                      <span>Tax</span>
                      <strong>{formatCurrency(combinedTax)}</strong>
                    </div>

                    <div className="admin-order-grand-total">
                      <span>
                        {activeBatches.length > 0 ? "Updated Total" : "Total"}
                      </span>
                      <strong>{formatCurrency(combinedTotal)}</strong>
                    </div>
                  </div>
                );
              })()}

              {/* GAMING */}

              {order.gamingSessionId && (
                <div className="admin-order-gaming">
                  <strong>Gaming Session</strong>

                  <p>{order.gamingSessionId}</p>
                </div>
              )}

              {/* ORDER NOTES */}

              {order.orderNotes && (
                <div className="admin-order-section">
                  <h3>Order Notes</h3>
                  <p>{order.orderNotes}</p>
                </div>
              )}

              {/* STATUS CONTROL */}

              <div className="admin-order-status-control">
                <div>
                  <h3>Update Status</h3>

                  <p>
                    Only valid status transitions are shown.
                  </p>
                </div>

                {nextStatuses.length === 0 ? (
                  <span className="admin-order-no-next-status">
                    No further status changes are available.
                  </span>
                ) : (
                  <select
                    value=""
                    onChange={(event) => {
                      const nextStatus =
                        event.target.value as OrderStatus;

                      if (!nextStatus) {
                        return;
                      }

                      handleStatusChange(
                        order.id,
                        nextStatus,
                      );
                    }}
                  >
                    <option value="">
                      Select next status
                    </option>

                    {nextStatuses.map((status) => (
                      <option
                        key={status}
                        value={status}
                      >
                        {formatStatus(status)}
                      </option>
                    ))}
                  </select>
                )}
              </div>

            </article>
          );
        })}
      </div>

      {filteredOrders.length > visibleLimit && (
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            gap: "10px",
            marginTop: "16px",
            flexWrap: "wrap",
          }}
        >
          <button
            type="button"
            className="admin-order-details-button"
            onClick={() => setVisibleLimit((prev) => prev + 40)}
          >
            Load 40 More ({filteredOrders.length - visibleLimit} remaining)
          </button>
          <button
            type="button"
            className="admin-order-details-button"
            onClick={() => setVisibleLimit(filteredOrders.length)}
          >
            Show All ({filteredOrders.length})
          </button>
        </div>
      )}

      {confirmDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="orders-confirm-title"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.52)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
            zIndex: 1200,
          }}
        >
          <div
            style={{
              background: "#ffffff",
              borderRadius: "14px",
              padding: "22px",
              maxWidth: "430px",
              width: "100%",
              boxShadow: "0 20px 50px rgba(0, 0, 0, 0.2)",
              display: "grid",
              gap: "14px",
            }}
          >
            <h3 id="orders-confirm-title" style={{ margin: 0, fontSize: "1.1rem" }}>
              {confirmDialog.title}
            </h3>
            <p style={{ margin: 0, color: "#475569", fontSize: "0.92rem", lineHeight: 1.5 }}>
              {confirmDialog.message}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmDialog(null)}
                style={{
                  padding: "9px 14px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#334155",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Back
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={async () => {
                  setConfirmBusy(true);
                  try {
                    await confirmDialog.onConfirm();
                  } finally {
                    setConfirmBusy(false);
                    setConfirmDialog(null);
                  }
                }}
                style={{
                  padding: "9px 16px",
                  borderRadius: "8px",
                  border: "none",
                  background: confirmDialog.tone === "danger" ? "#b91c1c" : "#15803d",
                  color: "#ffffff",
                  fontWeight: 700,
                  cursor: confirmBusy ? "not-allowed" : "pointer",
                }}
              >
                {confirmBusy ? "Working..." : confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {slipOrder && (
        <OrderSlipModal
          order={slipOrder}
          settings={settings}
          defaultMode={slipMode}
          tableNumber={
            slipOrder.tableId
              ? getTableById(slipOrder.tableId)?.number ?? slipOrder.tableId
              : undefined
          }
          onClose={() => setSlipOrder(null)}
        />
      )}

    </section>
  );
}
