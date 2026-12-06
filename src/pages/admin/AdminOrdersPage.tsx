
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
import { Printer } from "lucide-react";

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

// =========================================================
// ADMIN ORDERS PAGE
// =========================================================

export default function AdminOrdersPage() {

    const { pathname } = useLocation();

  const ordersBasePath = pathname.startsWith("/staff")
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

  async function handleStatusChange(
  orderId: string,
  nextStatus: OrderStatus,
) {
  if (nextStatus === "cancelled") {
    const confirmed = window.confirm(
      `Are you sure you want to cancel order ${orderId}?`,
    );

    if (!confirmed) {
      return;
    }
  }

  try {
    const success =
      nextStatus === "cancelled"
        ? await cancelOrder(orderId)
        : await updateOrderStatus(orderId, nextStatus);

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
        : "Failed to save the order status. Please try again.",
    );
  }
}
  // =======================================================
  // MANUAL PAYMENT VERIFICATION
  // =======================================================

  async function handlePaymentConfirmation(orderId: string) {
  const confirmed = window.confirm(
    `Have you independently verified the actual UPI/Counter transaction for order ${orderId}?\n\nOnly continue after checking the merchant payment record.`,
  );

  if (!confirmed) {
    return;
  }

  try {
    const success = await confirmPayment(orderId);

    if (success) {
      window.alert(
        `Payment successfully confirmed for order ${orderId}.`,
      );
    } else {
      window.alert(
        "Payment confirmation failed. Please refresh and check the order status.",
      );
    }
  } catch (error) {
    console.error(
      "Smart Cafe: Payment confirmation failed:",
      error,
    );

    window.alert(
      error instanceof Error
        ? error.message
        : "Payment confirmation failed. Please try again.",
    );
  }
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
            AROMA BAKERY ADMIN
          </p>

          <h1>Order Management</h1>

          <p className="admin-orders-description">
            Monitor customer orders and manage
            their order status.
          </p>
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

      <div className="admin-order-results-info">
        Showing{" "}
        <strong>{filteredOrders.length}</strong>{" "}
        of{" "}
        <strong>{orders.length}</strong>{" "}
        orders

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
        {filteredOrders.map((order) => {
          const nextStatuses = getNextOrderStatuses(
            order.status,
          );
          const { kitchenItems, staffCounterItems } = partitionAllOrderItems(
            order,
            getItemById,
          );

          return (
            <article
              key={order.id}
              className="admin-order-card"
            >

              {/* ORDER HEADER */}

              <div className="admin-order-card-header">
                <div>
                  <h2>Order #{order.id}</h2>

                  <p className="admin-order-type">
                    {formatOrderType(order.type)}
                    {staffCounterItems.length > 0 && kitchenItems.length === 0
                      ? " • Non-Kitchen Only (Staff: Drinks & Desserts)"
                      : staffCounterItems.length > 0
                        ? " • Includes Non-Kitchen (Drinks & Desserts)"
                        : ""}
                  </p>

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
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      cursor: "pointer",
                      background: "#ffffff",
                      color: "#7c2d12",
                      border: "1px solid #7c2d12",
                    }}
                    onClick={() => setSlipOrder(order)}
                  >
                    <Printer size={14} />
                    Print Slip
                  </button>

                  <Link
                    to={`${ordersBasePath}/${order.id}`}
                    className="admin-order-details-button"
                  >
                    View Details
                  </Link>
                </div>
              </div>

              {/* CUSTOMER */}

              <div className="admin-order-section">
                <h3>Customer</h3>

                <p>
                  <strong>Name:</strong>{" "}
                  {order.customer.name}
                </p>

                {order.customer.phone && (
                  <p>
                    <strong>Phone:</strong>{" "}
                    {order.customer.phone}
                  </p>
                )}

                {order.customer.email && (
                  <p>
                    <strong>Email:</strong>{" "}
                    {order.customer.email}
                  </p>
                )}
              </div>

              {/* TABLE */}

              {order.tableId && (
                <div className="admin-order-section">
                  <h3>Table</h3>

                  <p>
                    <strong>Table ID:</strong>{" "}
                    {order.tableId}
                  </p>
                </div>
              )}

              {/* PAYMENT */}

              <div className="admin-order-section">
                <h3>Payment</h3>

                <p>
                  <strong>Method:</strong>{" "}
                  {formatPaymentMethod(order.paymentMethod)}
                </p>

                <p>
                  <strong>Status:</strong>{" "}
                  {formatPaymentStatus(order.paymentStatus)}
                </p>

                {/* UPI / COUNTER VERIFICATION */}

                {order.paymentStatus === "pending" &&
                  (order.paymentMethod === "upi" ||
                    order.paymentMethod === "counter") && (
                    <div className="admin-payment-verification">
                      <p>
                        Verify the actual transaction in the
                        merchant payment record before
                        confirming this payment.
                      </p>

                      <button
                        type="button"
                        className="admin-payment-verify-button"
                        onClick={() =>
                          handlePaymentConfirmation(order.id)
                        }
                      >
                        Verify & Confirm Payment
                      </button>
                    </div>
                  )}

                {/* CARD NOTICE */}

                {order.paymentStatus === "pending" &&
                  order.paymentMethod === "card" && (
                    <p className="admin-payment-gateway-notice">
                      Card payment requires gateway verification.
                      Manual confirmation is unavailable.
                    </p>
                  )}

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

      {slipOrder && (
        <OrderSlipModal
          order={slipOrder}
          settings={settings}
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
