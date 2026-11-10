
import {
  createContext,
  useContext,
  useState,
  type ReactNode,
} from "react";

import { useTable } from "./TableContext";
import { useGaming } from "./GamingContext";
import { useSettings } from "./SettingsContext";
import { useReservation } from "./ReservationContext";
import { useAuth } from "./AuthContext";
import { useMenu } from "./MenuContext";

import type {
  Order,
  OrderItem,
  OrderStatus,
  OrderType,
  PaymentMethod,
} from "../types/Order";

import type { MenuItem } from "../types/Menu";

import { canChangeOrderStatus } from "../utils/orderStatus";
import { recordStaffHistoryEvent } from "../utils/staffHistory";

const ORDERS_STORAGE_KEY = "smart-cafe-orders";
const NEXT_ORDER_NUMBER_STORAGE_KEY = "smart-cafe-next-order-number";

export const ORDER_LIFECYCLE_EVENT = "smart-cafe-order-lifecycle";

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

interface OrderContextType {
  orders: Order[];
  createOrder: (input: CreateOrderInput) => Order | null;
  getOrderById: (orderId: string) => Order | undefined;
  getCustomerOrders: (customerId?: string) => Order[];
  updateOrderStatus: (orderId: string, status: OrderStatus) => boolean;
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
      console.warn("Smart Cafe: Stored orders data is not an array.");
      return [];
    }

    return parsed.map((rawOrder) => {
      if (
        !rawOrder ||
        typeof rawOrder !== "object" ||
        Array.isArray(rawOrder)
      ) {
        return rawOrder;
      }

      const order = rawOrder as Record<string, unknown>;
      const savedGstRate = Number(order.gstRate);

      return {
        ...order,
        gstRate:
          Number.isFinite(savedGstRate) &&
          savedGstRate >= 0 &&
          savedGstRate <= 100
            ? savedGstRate
            : 5,
      };
    }) as Order[];
  } catch (error) {
    console.error("Smart Cafe: Failed to load orders:", error);
    return [];
  }
}

function saveOrders(orders: Order[]): void {
  try {
    localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(orders));
  } catch (error) {
    console.error("Smart Cafe: Failed to save orders:", error);
    throw new Error("The order could not be saved. Please try again.");
  }
}

// Generate and persist the next customer-facing order ID number.
// Stop order creation if the counter cannot be saved.

function getNextOrderNumber(): number {
  try {
    const stored = localStorage.getItem(
      NEXT_ORDER_NUMBER_STORAGE_KEY,
    );

    const currentNumber = stored
      ? Number(stored)
      : 1000;

    const nextNumber =
      Number.isSafeInteger(currentNumber) &&
      currentNumber >= 1000
        ? currentNumber + 1
        : 1001;

    if (!Number.isSafeInteger(nextNumber)) {
      throw new Error("Order number limit reached.");
    }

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

    throw new Error(
      "Unable to generate an order number. Please try again.",
    );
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

  if (input.type === "takeaway" && customerName.length === 0) {
    return "Customer name is required for takeaway orders.";
  }

  if (!Array.isArray(input.items) || input.items.length === 0) {
    return "Your cart is empty.";
  }

  for (const item of input.items) {
    if (!item.menuItemId || typeof item.menuItemId !== "string") {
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
// VALIDATE CART ITEMS AGAINST THE CURRENT MENU
//
// The cart contains snapshots of menu items.
// The current menu is the source of truth.
//
// This prevents orders with:
// - Deleted menu items
// - Unavailable menu items
// - Outdated product prices
// - Removed customizations
// - Outdated customization prices
// ============================================================

function validateCurrentMenuItems(
  input: CreateOrderInput,
  getItemById: (id: string) => MenuItem | undefined,
): string | null {
  const PRICE_TOLERANCE = 0.000001;

  for (const cartItem of input.items) {
    // Find the latest version of this menu item.
    const menuItem = getItemById(cartItem.menuItemId);

    // Check whether the menu item still exists.
    if (!menuItem) {
      return `"${cartItem.name}" is no longer available in the menu. Please remove it from your cart.`;
    }

    // Check whether the menu item is available.
    if (menuItem.isAvailable !== true) {
      return `"${menuItem.name}" is currently unavailable. Please remove it from your cart.`;
    }

    const currentPrice = Number(menuItem.price);

    if (
      !Number.isFinite(currentPrice) ||
      currentPrice < 0
    ) {
      return `The current price for "${menuItem.name}" is invalid. Please contact staff.`;
    }

    // Check whether the product name has changed.
    if (cartItem.name !== menuItem.name) {
      return `"${menuItem.name}" has been updated. Please remove the old cart item and add it again.`;
    }

    // Check whether the base price has changed.
    if (
      Math.abs(cartItem.basePrice - currentPrice) >
      PRICE_TOLERANCE
    ) {
      return `The price of "${menuItem.name}" has changed. Please remove it from your cart and add it again.`;
    }

    // Get current and selected customizations.
    const currentCustomizations =
      menuItem.customizations ?? [];

    const selectedCustomizations =
      cartItem.customizations ?? [];

    const selectedIds = new Set<string>();

    let customizationTotal = 0;

    for (const selected of selectedCustomizations) {
      // Prevent duplicate customization selections.
      if (selectedIds.has(selected.id)) {
        return `Duplicate customization detected for "${menuItem.name}". Please update your cart.`;
      }

      selectedIds.add(selected.id);

      // Find the current customization by ID.
      const currentCustomization =
        currentCustomizations.find(
          (option) => option.id === selected.id,
        );

      // Reject customizations that were removed.
      if (!currentCustomization) {
        return `A customization for "${menuItem.name}" is no longer available. Please remove the item and add it again.`;
      }

      const currentCustomizationPrice = Number(
        currentCustomization.price ?? 0,
      );

      const selectedCustomizationPrice = Number(
        selected.price ?? 0,
      );

      if (
        !Number.isFinite(currentCustomizationPrice) ||
        currentCustomizationPrice < 0
      ) {
        return `A customization price for "${menuItem.name}" is invalid. Please contact staff.`;
      }

      // Check customization name and price.
      if (
        selected.name !== currentCustomization.name ||
        Math.abs(
          selectedCustomizationPrice -
            currentCustomizationPrice,
        ) > PRICE_TOLERANCE
      ) {
        return `A customization for "${menuItem.name}" has changed. Please remove the item and add it again.`;
      }

      customizationTotal += currentCustomizationPrice;
    }

    // Calculate the expected unit price from current menu data.
    const expectedUnitPrice =
      currentPrice + customizationTotal;

    // Reject outdated or manipulated cart totals.
    if (
      Math.abs(
        cartItem.unitPrice - expectedUnitPrice,
      ) > PRICE_TOLERANCE
    ) {
      return `The total price for "${menuItem.name}" has changed. Please update your cart before checkout.`;
    }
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
  // Access the current menu so checkout can validate cart snapshots.
  const { getItemById } = useMenu();

  const {
    tables,
    getTableById,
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
  const { role } = useAuth();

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

  function createOrder(input: CreateOrderInput): Order | null {
    if (!settings.restaurantOpen) {
      throw new Error(
        "Smart Cafe is currently closed and cannot accept new orders.",
      );
    }

    // Validate the basic order input.
    const validationError = validateOrderInput(input);

    if (validationError) {
      throw new Error(validationError);
    }

    // Validate every cart item against the current menu.
    const menuValidationError =
      validateCurrentMenuItems(
        input,
        getItemById,
      );

    if (menuValidationError) {
      throw new Error(menuValidationError);
    }

    // ========================================================
    // PAYMENT METHOD AVAILABILITY
    // ========================================================

    const paymentMethodEnabled =
      input.paymentMethod === "upi"
        ? settings.upiPaymentsEnabled
        : input.paymentMethod === "card"
          ? settings.cardPaymentsEnabled
          : settings.counterPaymentsEnabled;

    if (!paymentMethodEnabled) {
      throw new Error(
        "This payment method is currently disabled. Please select another payment method.",
      );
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

      const reservation = getReservationById(input.reservationId);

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
        (order) => order.reservationId === input.reservationId,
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

        const cleared = clearTableOrder(selectedTable.id, staleId);

        if (!cleared) {
          throw new Error(
            "The previous table assignment could not be repaired. Please refresh and try again.",
          );
        }

        if (selectedTable.status !== "reserved") {
          updateTableStatus(selectedTable.id, "cleaning");
        }

        throw new Error(
          `Table ${selectedTable.number} had an expired order assignment. Please complete the table cleaning workflow before creating another order.`,
        );
      }

      if (
        selectedTable.status !== "available" &&
        !(checkedInReservation && selectedTable.status === "reserved")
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
      (total, item) => total + item.unitPrice * item.quantity,
      0,
    );

    const gstRate = Math.max(
      0,
      Math.min(100, Number(settings.gstRate) || 0),
    );

    const taxAmount = subtotal * (gstRate / 100);
    const totalAmount = subtotal + taxAmount;

    // All payment methods remain pending until verified.
    const paymentStatus = "pending" as const;

    const orderStatus: OrderStatus =
      input.type === "takeaway" && paymentStatus === "pending"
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
      gstRate,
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

    // Preserve the original state so rollback can restore it.
    let originalTableStatus:
      | "available"
      | "reserved"
      | undefined;

    if (input.type === "dine-in" && input.tableId) {
      const tableBeforeAssignment = getTableById(input.tableId);

      if (
        tableBeforeAssignment &&
        (tableBeforeAssignment.status === "available" ||
          (checkedInReservation &&
            tableBeforeAssignment.status === "reserved"))
      ) {
        originalTableStatus = tableBeforeAssignment.status;
      }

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
      if (reservationLinked && input.reservationId) {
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

      // Restore the table's original state after failed order saving.
      if (tableAssigned && input.tableId) {
        try {
          const cleared = clearTableOrder(
            input.tableId,
            newOrder.id,
          );

          if (!cleared) {
            console.error(
              "Smart Cafe: Table ownership rollback failed.",
              {
                tableId: input.tableId,
                orderId: newOrder.id,
              },
            );
          } else if (originalTableStatus) {
            updateTableStatus(
              input.tableId,
              originalTableStatus,
            );

            const restoredTable = getTableById(input.tableId);

            if (
              restoredTable?.status !== originalTableStatus ||
              restoredTable.orderId
            ) {
              console.error(
                "Smart Cafe: Original table status could not be restored.",
                {
                  tableId: input.tableId,
                  expectedStatus: originalTableStatus,
                  actualStatus: restoredTable?.status,
                  orderId: restoredTable?.orderId,
                },
              );
            }
          }
        } catch (rollbackError) {
          console.error(
            "Smart Cafe: Table rollback failed:",
            rollbackError,
          );
        }
      }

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

    console.log("SMART CAFE - ORDER CREATED:", newOrder);

    return newOrder;
  }

  // ==========================================================
  // ORDER LOOKUPS
  // ==========================================================

  function getOrderById(orderId: string): Order | undefined {
    return orders.find((order) => order.id === orderId);
  }

  function getCustomerOrders(customerId?: string): Order[] {
    if (!customerId) return orders;

    return orders.filter(
      (order) => order.customerId === customerId,
    );
  }

  // ==========================================================
  // CLEAN UP GAMING FOR TERMINAL ORDERS
  // ==========================================================

  function cleanupGamingForOrder(order: Order): void {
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

    console.log("SMART CAFE - GAMING SESSION CLEANED UP:", {
      orderId: order.id,
      gamingSessionId: gamingSession.id,
      orderStatus: order.status,
    });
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
      console.error("Smart Cafe: Order not found:", orderId);
      return false;
    }

    if (!canChangeOrderStatus(currentOrder.status, nextStatus)) {
      console.error(
        `Smart Cafe: Invalid order status transition: ${currentOrder.status} → ${nextStatus}`,
      );
      return false;
    }

    const kitchenProgressStatuses: OrderStatus[] = [
      "accepted",
      "preparing",
      "ready",
      "served",
      "completed",
    ];

    if (
      kitchenProgressStatuses.includes(nextStatus) &&
      currentOrder.paymentStatus !== "paid"
    ) {
      console.warn(
        "Smart Cafe: Unpaid orders cannot progress through the kitchen.",
        {
          orderId,
          paymentStatus: currentOrder.paymentStatus,
          nextStatus,
        },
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
      order.id === orderId ? updatedOrder : order,
    );

    saveOrders(updatedOrders);
    setOrders(updatedOrders);

    recordStaffHistoryEvent({
      dedupeKey: `order-status-${orderId}-${previousStatus}-${nextStatus}`,
      category: "order",
      title: "Order Status Updated",
      description: `Order ${orderId} changed from ${previousStatus} to ${nextStatus}.`,
      entityId: orderId,
    });

    if (nextStatus === "completed" || nextStatus === "cancelled") {
      try {
        cleanupGamingForOrder(updatedOrder);
      } catch (error) {
        console.error("Smart Cafe: Gaming cleanup failed:", error);
      }

      try {
        notifyOrderLifecycle(updatedOrder, nextStatus);
      } catch (error) {
        console.error(
          "Smart Cafe: Queue lifecycle notification failed:",
          error,
        );
      }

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
                reservationId: updatedOrder.reservationId,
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

  function cancelOrder(orderId: string): boolean {
    const order = orders.find((item) => item.id === orderId);

    if (!order) return false;

    if (
      order.status === "completed" ||
      order.status === "cancelled"
    ) {
      return false;
    }

    return updateOrderStatus(orderId, "cancelled");
  }

  // ==========================================================
  // CONFIRM PAYMENT
  // ==========================================================

  function confirmPayment(orderId: string): boolean {
    const currentOrder = orders.find(
      (order) => order.id === orderId,
    );

    if (!currentOrder) {
      console.error("Smart Cafe: Order not found:", orderId);
      return false;
    }

    if (role !== "staff" && role !== "admin") {
      console.warn(
        "Smart Cafe: Unauthorized payment confirmation.",
        { orderId, role },
      );

      return false;
    }

    if (
      currentOrder.paymentStatus !== "pending" ||
      (currentOrder.paymentMethod !== "upi" &&
        currentOrder.paymentMethod !== "counter")
    ) {
      console.warn(
        "Smart Cafe: Payment confirmation rejected.",
        {
          orderId,
          paymentMethod: currentOrder.paymentMethod,
          paymentStatus: currentOrder.paymentStatus,
        },
      );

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
      order.id === orderId ? updatedOrder : order,
    );

    saveOrders(updatedOrders);
    setOrders(updatedOrders);

    const paymentLabel =
      currentOrder.paymentMethod === "upi"
        ? "UPI"
        : "Counter";

    recordStaffHistoryEvent({
      dedupeKey: `order-payment-confirmed-${orderId}`,
      category: "order",
      title: "Payment Confirmed",
      description:
        `${paymentLabel} payment was manually verified and confirmed for order ${orderId}.`,
      entityId: orderId,
    });

    return true;
  }

  // ==========================================================
  // CONTEXT VALUE
  // ==========================================================

  // The context value exposes only the order state and public actions.
  // A plain object avoids stale references from an incomplete useMemo
  // dependency list. The provider recreates it whenever it renders.
  const value: OrderContextType = {
    orders,
    createOrder,
    getOrderById,
    getCustomerOrders,
    updateOrderStatus,
    cancelOrder,
    confirmPayment,
  };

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
    throw new Error("useOrder must be used inside OrderProvider");
  }

  return context;
}
