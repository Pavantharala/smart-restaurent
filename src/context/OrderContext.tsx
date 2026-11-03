
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { useTable } from "./TableContext";
import { useGaming } from "./GamingContext";
import { useSettings } from "./SettingsContext";
import { useReservation } from "./ReservationContext";

import type {
  Order,
  OrderItem,
  OrderStatus,
  OrderType,
  PaymentMethod,
} from "../types/Order";

import { canChangeOrderStatus } from "../utils/orderStatus";
import { recordStaffHistoryEvent } from "../utils/staffHistory";

// ============================================================
// STORAGE AND LIFECYCLE
// ============================================================

const ORDERS_STORAGE_KEY = "smart-cafe-orders";

const NEXT_ORDER_NUMBER_STORAGE_KEY =
  "smart-cafe-next-order-number";

export const ORDER_LIFECYCLE_EVENT =
  "smart-cafe-order-lifecycle";

const TAX_RATE = 0.05;

// ============================================================
// CREATE ORDER INPUT
// ============================================================

export interface CreateOrderInput {
  customerId?: string;
  customer: {
    name: string;
    phone?: string;
    email?: string;
  };
  items: {
    cartItemId?: string;
    menuItemId: string;
    name: string;
    basePrice: number;
    customizations?: {
      id: string;
      name: string;
      price?: number;
    }[];
    unitPrice: number;
    quantity: number;
    specialInstructions?: string;
    image?: string;
  }[];
  type: OrderType;
  paymentMethod: PaymentMethod;
  orderNotes?: string;
  tableId?: string;
  reservationId?: string;
  queueEntryId?: string;
}

// ============================================================
// CONTEXT TYPE
// ============================================================

interface OrderContextType {
  orders: Order[];

  createOrder: (
    input: CreateOrderInput,
  ) => Order | null;

  getOrderById: (
    orderId: string,
  ) => Order | undefined;

  getCustomerOrders: (
    customerId?: string,
  ) => Order[];

  updateOrderStatus: (
    orderId: string,
    status: OrderStatus,
  ) => boolean;

  cancelOrder: (orderId: string) => boolean;

  confirmPayment: (orderId: string) => boolean;
}

const OrderContext =
  createContext<OrderContextType | undefined>(undefined);

// ============================================================
// LOAD AND SAVE ORDERS
// ============================================================

function loadOrders(): Order[] {
  try {
    const stored = localStorage.getItem(ORDERS_STORAGE_KEY);

    if (!stored) return [];

    const parsed: unknown = JSON.parse(stored);

    if (!Array.isArray(parsed)) {
      console.warn(
        "Smart Cafe: Stored orders data is not an array.",
      );

      return [];
    }

    return parsed as Order[];
  } catch (error) {
    console.error("Smart Cafe: Failed to load orders:", error);
    return [];
  }
}

function saveOrders(orders: Order[]): void {
  try {
    localStorage.setItem(
      ORDERS_STORAGE_KEY,
      JSON.stringify(orders),
    );
  } catch (error) {
    console.error(
      "Smart Cafe: Failed to save orders:",
      error,
    );

    throw new Error(
      "The order could not be saved. Please try again.",
    );
  }
}

function getNextOrderNumber(): number {
  try {
    const stored = localStorage.getItem(
      NEXT_ORDER_NUMBER_STORAGE_KEY,
    );

    const currentNumber = stored ? Number(stored) : 1000;

    const nextNumber = Number.isFinite(currentNumber)
      ? currentNumber + 1
      : 1001;

    localStorage.setItem(
      NEXT_ORDER_NUMBER_STORAGE_KEY,
      String(nextNumber),
    );

    return nextNumber;
  } catch (error) {
    console.error(
      "Smart Cafe: Failed to generate order number:",
      error,
    );

    return Date.now();
  }
}

// ============================================================
// CONVERT CART ITEM TO ORDER ITEM
// ============================================================

function convertCartItemToOrderItem(
  item: CreateOrderInput["items"][number],
): OrderItem {
  const basePrice = Number(item.basePrice);
  const unitPrice = Number(item.unitPrice);

  const customizations =
    item.customizations?.map((customization) => ({
      id: customization.id,
      name: customization.name,
      price: Number(customization.price ?? 0),
    })) ?? [];

  return {
    menuItemId: item.menuItemId,
    name: item.name,
    basePrice: Number.isFinite(basePrice) ? basePrice : 0,
    customizations,
    unitPrice,
    quantity: Number(item.quantity),
    specialInstructions: item.specialInstructions,
    image: item.image,
  };
}

// ============================================================
// VALIDATE ORDER INPUT
// ============================================================

function validateOrderInput(
  input: CreateOrderInput,
): string | null {
  if (!input.customer) {
    return "Customer information is missing.";
  }

  if (typeof input.customer.name !== "string") {
    return "Customer name is invalid.";
  }

  const customerName = input.customer.name.trim();

  if (
    input.type === "takeaway" &&
    customerName.length === 0
  ) {
    return "Customer name is required for takeaway orders.";
  }

  if (
    !Array.isArray(input.items) ||
    input.items.length === 0
  ) {
    return "Your cart is empty.";
  }

  for (const item of input.items) {
    if (
      !item.menuItemId ||
      typeof item.menuItemId !== "string"
    ) {
      return "A cart item is missing its menu item ID.";
    }

    if (!item.name || typeof item.name !== "string") {
      return "A cart item is missing its name.";
    }

    const basePrice = Number(item.basePrice);

    if (!Number.isFinite(basePrice) || basePrice < 0) {
      return `Invalid base price for "${item.name}".`;
    }

    const unitPrice = Number(item.unitPrice);

    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      return `Invalid price for "${item.name}".`;
    }

    const quantity = Number(item.quantity);

    if (!Number.isInteger(quantity) || quantity <= 0) {
      return `Invalid quantity for "${item.name}".`;
    }

    if (item.customizations !== undefined) {
      if (!Array.isArray(item.customizations)) {
        return `Invalid customizations for "${item.name}".`;
      }

      for (const customization of item.customizations) {
        if (!customization.id || !customization.name) {
          return `Invalid customization for "${item.name}".`;
        }

        const customizationPrice = Number(
          customization.price ?? 0,
        );

        if (
          !Number.isFinite(customizationPrice) ||
          customizationPrice < 0
        ) {
          return `Invalid customization price for "${item.name}".`;
        }
      }
    }
  }

  const validOrderTypes: OrderType[] = [
    "dine-in",
    "waiting-lounge",
    "takeaway",
  ];

  if (!validOrderTypes.includes(input.type)) {
    return "Invalid order type.";
  }

  const validPaymentMethods: PaymentMethod[] = [
    "upi",
    "card",
    "counter",
  ];

  if (!validPaymentMethods.includes(input.paymentMethod)) {
    return "Invalid payment method.";
  }

  if (input.type === "dine-in" && !input.tableId) {
    return "Please select a table for dine-in.";
  }

  return null;
}

// ============================================================
// ORDER PROVIDER
// ============================================================

export function OrderProvider({
  children,
}: {
  children: ReactNode;
}) {
  const {
    tables,
    setTableOrder,
    clearTableOrder,
    completeTableOrder,
    cancelTableOrder,
    updateTableStatus,
  } = useTable();

  const {
    getReservationById,
    linkReservationToOrder,
    completeReservationForOrder,
    unlinkReservationFromOrder,
  } = useReservation();

  const { settings } = useSettings();

  const {
    startGamingSession,
    getGamingSessionById,
    getGamingSessionByOrderId,
    endGamingSession,
    updateGamingSessionStatus,
  } = useGaming();

  const [orders, setOrders] = useState<Order[]>(loadOrders);

  // ==========================================================
  // CREATE ORDER
  // ==========================================================

  function createOrder(
    input: CreateOrderInput,
  ): Order | null {
    if (!settings.restaurantOpen) {
      throw new Error(
        "Smart Cafe is currently closed and cannot accept new orders.",
      );
    }

    const validationError = validateOrderInput(input);

    if (validationError) {
      throw new Error(validationError);
    }

    // ========================================================
    // RESERVATION VALIDATION
    // ========================================================

    let checkedInReservation = false;

    if (input.reservationId) {
      if (input.type !== "dine-in" || !input.tableId) {
        throw new Error(
          "Reservations can only be linked to dine-in orders.",
        );
      }

      const reservation = getReservationById(
        input.reservationId,
      );

      if (!reservation) {
        throw new Error(
          "The linked reservation could not be found.",
        );
      }

      if (reservation.status !== "checked-in") {
        throw new Error(
          "The customer must check in before creating a reservation-linked order.",
        );
      }

      if (reservation.tableId !== input.tableId) {
        throw new Error(
          "The selected table does not match the reservation table.",
        );
      }

      if (reservation.orderId) {
        throw new Error(
          "This reservation is already linked to an order.",
        );
      }

      const existingReservationOrder = orders.find(
        (order) =>
          order.reservationId === input.reservationId,
      );

      if (existingReservationOrder) {
        throw new Error(
          "An order has already been created for this reservation.",
        );
      }

      checkedInReservation = true;
    }

    // ========================================================
    // DINE-IN TABLE VALIDATION
    // ========================================================

    if (input.type === "dine-in") {
      const selectedTable = tables.find(
        (table) => table.id === input.tableId,
      );

      if (!selectedTable) {
        throw new Error(
          "The selected table no longer exists. Please select another table.",
        );
      }

      if (selectedTable.isEnabled === false) {
        throw new Error(
          `Table ${selectedTable.number} is disabled and cannot accept new orders.`,
        );
      }

      if (selectedTable.orderId) {
        const staleId = selectedTable.orderId;

        const existingOrder = orders.find(
          (order) => order.id === staleId,
        );

        const activeOrder =
          existingOrder !== undefined &&
          existingOrder.status !== "completed" &&
          existingOrder.status !== "cancelled";

        if (activeOrder) {
          throw new Error(
            `Table ${selectedTable.number} is already assigned to another active order. Please select another table.`,
          );
        }

        const cleared = clearTableOrder(
          selectedTable.id,
          staleId,
        );

        if (!cleared) {
          throw new Error(
            "The previous table assignment could not be repaired. Please refresh and try again.",
          );
        }

        if (selectedTable.status !== "reserved") {
          updateTableStatus(
            selectedTable.id,
            "cleaning",
          );
        }

        throw new Error(
          `Table ${selectedTable.number} had an expired order assignment. Please complete the table cleaning workflow before creating another order.`,
        );
      }

      if (
        selectedTable.status !== "available" &&
        !(
          checkedInReservation &&
          selectedTable.status === "reserved"
        )
      ) {
        throw new Error(
          `Table ${selectedTable.number} is no longer available. Please select another table.`,
        );
      }
    }

    // ========================================================
    // CREATE ORDER AND CALCULATE TOTALS
    // ========================================================

    const orderNumber = getNextOrderNumber();
    const orderId = `SC${orderNumber}`;
    const now = new Date().toISOString();

    const orderItems: OrderItem[] = input.items.map(
      convertCartItemToOrderItem,
    );

    const subtotal = orderItems.reduce(
      (total, item) =>
        total + item.unitPrice * item.quantity,
      0,
    );

    const taxAmount = subtotal * TAX_RATE;
    const totalAmount = subtotal + taxAmount;

    const paymentStatus =
      input.paymentMethod === "counter"
        ? "pending"
        : "paid";

    const orderStatus: OrderStatus =
      input.type === "takeaway" &&
      paymentStatus === "pending"
        ? "payment-pending"
        : "confirmed";

    const newOrder: Order = {
      id: orderId,
      customerId: input.customerId,
      customer: {
        name: input.customer.name.trim(),
        phone: input.customer.phone,
        email: input.customer.email,
      },
      items: orderItems,
      additionalItems: [],
      type: input.type,
      status: orderStatus,
      paymentStatus,
      paymentMethod: input.paymentMethod,
      subtotal,
      taxAmount,
      totalAmount,
      orderNotes: input.orderNotes,
      tableId: input.tableId,
      reservationId: input.reservationId,
      queueEntryId: input.queueEntryId,
      gamingSessionId: undefined,
      createdAt: now,
      updatedAt: now,
    };

    // ========================================================
    // ASSIGN TABLE TO ORDER
    // ========================================================

    let tableAssigned = false;

    if (input.type === "dine-in" && input.tableId) {
      tableAssigned = setTableOrder(
        input.tableId,
        newOrder.id,
        undefined,
        checkedInReservation,
      );

      if (!tableAssigned) {
        throw new Error(
          "The selected table could not be assigned to this order. It may be disabled or no longer available. Please select another table.",
        );
      }
    }

    // ========================================================
    // START GAMING SESSION
    // ========================================================

    const gamingEligible =
      input.type === "dine-in" ||
      input.type === "waiting-lounge";

    if (gamingEligible) {
      try {
        const gamingSession = startGamingSession({
          orderId: newOrder.id,
          mode: "single-player",
        });

        if (gamingSession) {
          newOrder.gamingSessionId = gamingSession.id;
        }
      } catch (error) {
        console.error(
          "Smart Cafe: Gaming session failed to start. Order creation will continue.",
          error,
        );
      }
    }

    // ========================================================
    // SAVE ORDER AND ROLL BACK ON FAILURE
    // ========================================================

    let reservationLinked = false;

    try {
      if (input.reservationId) {
        reservationLinked = linkReservationToOrder(
          input.reservationId,
          newOrder.id,
        );

        if (!reservationLinked) {
          throw new Error(
            "The reservation could not be linked to this order. Please refresh and try again.",
          );
        }
      }

      const updatedOrders = [...orders, newOrder];

      saveOrders(updatedOrders);
      setOrders(updatedOrders);
    } catch (error) {
      // ------------------------------------------------------
      // ROLLBACK RESERVATION LINK
      // ------------------------------------------------------

      if (
        reservationLinked &&
        input.reservationId
      ) {
        try {
          const unlinked = unlinkReservationFromOrder(
            input.reservationId,
            newOrder.id,
          );

          if (!unlinked) {
            console.warn(
              "Smart Cafe: Reservation rollback was not completed.",
              {
                reservationId: input.reservationId,
                orderId: newOrder.id,
              },
            );
          }
        } catch (rollbackError) {
          console.error(
            "Smart Cafe: Reservation rollback failed:",
            rollbackError,
          );
        }
      }

      // ------------------------------------------------------
      // ROLLBACK TABLE ASSIGNMENT
      // ------------------------------------------------------

      if (tableAssigned && input.tableId) {
        try {
          const cleared = clearTableOrder(
            input.tableId,
            newOrder.id,
          );

          if (!cleared) {
            console.warn(
              "Smart Cafe: Table rollback was not completed.",
              {
                tableId: input.tableId,
                orderId: newOrder.id,
              },
            );
          }
        } catch (rollbackError) {
          console.error(
            "Smart Cafe: Table rollback failed:",
            rollbackError,
          );
        }
      }

      // ------------------------------------------------------
      // ROLLBACK GAMING SESSION
      // ------------------------------------------------------

      if (newOrder.gamingSessionId) {
        try {
          const gamingSession = getGamingSessionById(
            newOrder.gamingSessionId,
          );

          if (
            gamingSession &&
            gamingSession.status !== "cancelled" &&
            gamingSession.status !== "expired"
          ) {
            updateGamingSessionStatus(
              gamingSession.id,
              "cancelled",
            );
          }
        } catch (rollbackError) {
          console.error(
            "Smart Cafe: Gaming session rollback failed:",
            rollbackError,
          );
        }
      }

      // Preserve the original order creation error.
      throw error;
    }

    // ========================================================
    // RECORD ORDER HISTORY
    // ========================================================

    recordStaffHistoryEvent({
      dedupeKey: `order-created-${newOrder.id}`,
      category: "order",
      title: "Order Created",
      description: `Order ${newOrder.id} was created (${newOrder.type}).`,
      entityId: newOrder.id,
    });

    console.log(
      "SMART CAFE - ORDER CREATED:",
      newOrder,
    );

    return newOrder;
  }

  // ==========================================================
  // ORDER LOOKUPS
  // ==========================================================

  function getOrderById(
    orderId: string,
  ): Order | undefined {
    return orders.find(
      (order) => order.id === orderId,
    );
  }

  function getCustomerOrders(
    customerId?: string,
  ): Order[] {
    if (!customerId) return orders;

    return orders.filter(
      (order) => order.customerId === customerId,
    );
  }

  // ==========================================================
  // CLEAN UP GAMING FOR TERMINAL ORDERS
  // ==========================================================

  function cleanupGamingForOrder(
    order: Order,
  ): void {
    if (
      order.type !== "dine-in" &&
      order.type !== "waiting-lounge"
    ) {
      return;
    }

    let gamingSession = order.gamingSessionId
      ? getGamingSessionById(order.gamingSessionId)
      : undefined;

    if (!gamingSession) {
      gamingSession = getGamingSessionByOrderId(order.id);
    }

    if (!gamingSession) return;

    if (
      gamingSession.status === "expired" ||
      gamingSession.status === "cancelled"
    ) {
      return;
    }

    endGamingSession(gamingSession.id);

    console.log(
      "SMART CAFE - GAMING SESSION CLEANED UP:",
      {
        orderId: order.id,
        gamingSessionId: gamingSession.id,
        orderStatus: order.status,
      },
    );
  }

  // ==========================================================
  // NOTIFY QUEUE OF ORDER LIFECYCLE CHANGES
  // ==========================================================

  function notifyOrderLifecycle(
    order: Order,
    status: OrderStatus,
  ): void {
    window.dispatchEvent(
      new CustomEvent(ORDER_LIFECYCLE_EVENT, {
        detail: {
          orderId: order.id,
          status,
          queueEntryId: order.queueEntryId,
        },
      }),
    );
  }

  // ==========================================================
  // UPDATE ORDER STATUS
  // ==========================================================

  function updateOrderStatus(
    orderId: string,
    nextStatus: OrderStatus,
  ): boolean {
    const currentOrder = orders.find(
      (order) => order.id === orderId,
    );

    if (!currentOrder) {
      console.error(
        "Smart Cafe: Order not found:",
        orderId,
      );

      return false;
    }

    if (
      !canChangeOrderStatus(
        currentOrder.status,
        nextStatus,
      )
    ) {
      console.error(
        `Smart Cafe: Invalid order status transition: ${currentOrder.status} → ${nextStatus}`,
      );

      return false;
    }

    const previousStatus = currentOrder.status;

    const updatedOrder: Order = {
      ...currentOrder,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    };

    const updatedOrders = orders.map((order) =>
      order.id === orderId
        ? updatedOrder
        : order,
    );

    // Save first; history must not report an unsaved status change.
    saveOrders(updatedOrders);
    setOrders(updatedOrders);

    recordStaffHistoryEvent({
      dedupeKey: `order-status-${orderId}-${previousStatus}-${nextStatus}`,
      category: "order",
      title: "Order Status Updated",
      description: `Order ${orderId} changed from ${previousStatus} to ${nextStatus}.`,
      entityId: orderId,
    });

    // ========================================================
    // TERMINAL ORDER CLEANUP
    // ========================================================

    if (
      nextStatus === "completed" ||
      nextStatus === "cancelled"
    ) {
      // ------------------------------------------------------
      // GAMING CLEANUP
      // ------------------------------------------------------

      try {
        cleanupGamingForOrder(updatedOrder);
      } catch (error) {
        console.error(
          "Smart Cafe: Gaming cleanup failed:",
          error,
        );
      }

      // ------------------------------------------------------
      // QUEUE LIFECYCLE NOTIFICATION
      // ------------------------------------------------------

      try {
        notifyOrderLifecycle(
          updatedOrder,
          nextStatus,
        );
      } catch (error) {
        console.error(
          "Smart Cafe: Queue lifecycle notification failed:",
          error,
        );
      }

      // ------------------------------------------------------
      // RESERVATION LIFECYCLE SYNCHRONIZATION
      // ------------------------------------------------------

      if (updatedOrder.reservationId) {
        try {
          const reservationUpdated =
            nextStatus === "completed"
              ? completeReservationForOrder(
                  updatedOrder.reservationId,
                  updatedOrder.id,
                )
              : unlinkReservationFromOrder(
                  updatedOrder.reservationId,
                  updatedOrder.id,
                );

          if (!reservationUpdated) {
            console.warn(
              "Smart Cafe: Reservation lifecycle synchronization was skipped because the reservation link or status did not match.",
              {
                reservationId:
                  updatedOrder.reservationId,
                orderId: updatedOrder.id,
                nextStatus,
              },
            );
          }
        } catch (error) {
          console.error(
            "Smart Cafe: Reservation lifecycle synchronization failed:",
            error,
          );
        }
      }

      // ------------------------------------------------------
      // TABLE LIFECYCLE CLEANUP
      // ------------------------------------------------------

      if (
        updatedOrder.type === "dine-in" &&
        updatedOrder.tableId
      ) {
        try {
          const transitioned =
            nextStatus === "completed"
              ? completeTableOrder(
                  updatedOrder.tableId,
                  updatedOrder.id,
                )
              : cancelTableOrder(
                  updatedOrder.tableId,
                  updatedOrder.id,
                );

          if (!transitioned) {
            console.warn(
              "Smart Cafe: Table was not moved to cleaning because this order no longer owns it.",
              {
                tableId: updatedOrder.tableId,
                orderId: updatedOrder.id,
                nextStatus,
              },
            );
          }
        } catch (error) {
          console.error(
            "Smart Cafe: Table lifecycle cleanup failed:",
            error,
          );
        }
      }
    }

    return true;
  }

  // ==========================================================
  // CANCEL ORDER
  // ==========================================================

  function cancelOrder(
    orderId: string,
  ): boolean {
    const order = orders.find(
      (item) => item.id === orderId,
    );

    if (!order) return false;

    if (
      order.status === "completed" ||
      order.status === "cancelled"
    ) {
      return false;
    }

    return updateOrderStatus(
      orderId,
      "cancelled",
    );
  }

  // ==========================================================
  // CONFIRM PAYMENT
  // ==========================================================

  function confirmPayment(
    orderId: string,
  ): boolean {
    const currentOrder = orders.find(
      (order) => order.id === orderId,
    );

    if (!currentOrder) {
      console.error(
        "Smart Cafe: Order not found:",
        orderId,
      );

      return false;
    }

    if (currentOrder.paymentStatus !== "pending") {
      return false;
    }

    if (
      currentOrder.type === "takeaway" &&
      currentOrder.status === "payment-pending" &&
      !canChangeOrderStatus(
        currentOrder.status,
        "confirmed",
      )
    ) {
      return false;
    }

    const updatedOrder: Order = {
      ...currentOrder,
      paymentStatus: "paid",
      ...(currentOrder.type === "takeaway" &&
      currentOrder.status === "payment-pending"
        ? { status: "confirmed" as OrderStatus }
        : {}),
      updatedAt: new Date().toISOString(),
    };

    const updatedOrders = orders.map((order) =>
      order.id === orderId
        ? updatedOrder
        : order,
    );

    saveOrders(updatedOrders);
    setOrders(updatedOrders);

    recordStaffHistoryEvent({
      dedupeKey: `order-payment-confirmed-${orderId}`,
      category: "order",
      title: "Payment Confirmed",
      description: `Payment was confirmed for order ${orderId}.`,
      entityId: orderId,
    });

    return true;
  }

  // ==========================================================
  // CONTEXT VALUE
  // ==========================================================

  const value = useMemo<OrderContextType>(
    () => ({
      orders,
      createOrder,
      getOrderById,
      getCustomerOrders,
      updateOrderStatus,
      cancelOrder,
      confirmPayment,
    }),
    [orders],
  );

  return (
    <OrderContext.Provider value={value}>
      {children}
    </OrderContext.Provider>
  );
}

// ============================================================
// USE ORDER HOOK
// ============================================================

export function useOrder(): OrderContextType {
  const context = useContext(OrderContext);

  if (!context) {
    throw new Error(
      "useOrder must be used inside OrderProvider",
    );
  }

  return context;
}
