import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  createFirestoreOrder,
  updateFirestoreOrderStatus,
  updateFirestoreOrderTransaction,
  subscribeToCustomerOrders,
  subscribeToStaffOrders,
  type FirestoreOrder,
} from "../services/orderFirestore";
import {
  completeManualRefundInFirestore,
  createManualRefundRequestInFirestore,
  recordVerifiedPayment,
} from "../services/paymentFirestore";
import type { RefundMethod } from "../types/Financial";
import { aggregateStockRequests } from "../services/inventoryFirestore";
import {
  assignOrderToLodgeRoom,
  releaseLodgeRoomOrder,
} from "../services/roomFirestore";

import { useTable } from "./TableContext";
import { useGaming } from "./GamingContext";
import { useSettings } from "./SettingsContext";
import { useReservation } from "./ReservationContext";
import { useAuth } from "./AuthContext";
import { useMenu } from "./MenuContext";
import { useInventory } from "./InventoryContext";

import type {
  KitchenPrepStatus,
  KitchenPriority,
  Order,
  OrderItem,
  OrderItemCancellationRecord,
  OrderStatus,
  OrderType,
  PaymentMethod,
  PaymentRecord,
  OrderAdditionBatch,
} from "../types/Order";
import type { ManualSplitPaymentInput } from "../types/Financial";

import type { MenuCategory, MenuItem } from "../types/Menu";

import { canChangeOrderStatus } from "../utils/orderStatus";
import { recalculateOrderFinancials } from "../utils/orderCancellation";
import {
  deriveNextOrderStatusFromItemPrep,
  orderStatusToPrepStatus,
  syncAdditionalBatchesPrepStatusToStage,
  syncItemsPrepStatusToStage,
} from "../utils/kitchenItems";
import { recordStaffHistoryEvent } from "../utils/staffHistory";
import { allocateSerialOrderId } from "../utils/orderId";
import { getStoreAvailabilityStatus } from "../utils/storeHours";

import { onAuthStateChanged } from "firebase/auth";

import {
  db,
  customerAuth,
  customerDb,
} from "../firebase";

import {
  CUSTOMER_BROWSER_DATA_TTL_MS,
  isWithinCustomerBrowserWindow,
} from "../utils/browserSessionTtl";

const ORDERS_STORAGE_KEY = "smart-cafe-orders";
const CUSTOMER_ORDER_SESSION_KEY = "smart-cafe-customer-order-session";
const CUSTOMER_ORDER_SESSION_TTL_MS = CUSTOMER_BROWSER_DATA_TTL_MS; // 1 hour

function generateAdditionBatchId(orderId: string): string {
  return (
    `${orderId}-A${Date.now()}-` + Math.random().toString(36).slice(2, 8)
  );
}

function getNextCustomerSessionExpiry(): number {
  return Date.now() + CUSTOMER_ORDER_SESSION_TTL_MS;
}

function createPaymentRecordId(): string {
  return `PAY-${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
}

interface StoredCustomerOrderSession {
  uid: string;
  expiresAt: number;
  orders: FirestoreOrder[];
}

function filterRecentCustomerOrders(
  ordersList: FirestoreOrder[],
  nowMs: number = Date.now(),
): FirestoreOrder[] {
  return ordersList.filter((order) =>
    isWithinCustomerBrowserWindow(order.updatedAt || order.createdAt, nowMs),
  );
}

function loadCustomerOrderSession(): StoredCustomerOrderSession | null {
  try {
    const raw = localStorage.getItem(CUSTOMER_ORDER_SESSION_KEY);
    if (!raw) return null;

    const nowMs = Date.now();
    const parsed = JSON.parse(raw) as Partial<StoredCustomerOrderSession>;
    if (
      !parsed ||
      typeof parsed.uid !== "string" ||
      typeof parsed.expiresAt !== "number" ||
      nowMs > parsed.expiresAt ||
      !Array.isArray(parsed.orders)
    ) {
      localStorage.removeItem(CUSTOMER_ORDER_SESSION_KEY);
      return null;
    }

    const recentOrders = filterRecentCustomerOrders(parsed.orders, nowMs);
    if (recentOrders.length === 0) {
      localStorage.removeItem(CUSTOMER_ORDER_SESSION_KEY);
      return null;
    }

    return {
      uid: parsed.uid,
      expiresAt: parsed.expiresAt,
      orders: recentOrders,
    };
  } catch {
    return null;
  }
}

function saveCustomerOrderSession(
  uid: string,
  orders: FirestoreOrder[],
  expiresAt: number,
): void {
  try {
    localStorage.setItem(
      CUSTOMER_ORDER_SESSION_KEY,
      JSON.stringify({ uid, expiresAt, orders }),
    );
  } catch (error) {
    console.warn("Smart Cafe: Unable to cache customer orders:", error);
  }
}

function clearCustomerOrderSession(): void {
  try {
    localStorage.removeItem(CUSTOMER_ORDER_SESSION_KEY);
  } catch {
    // Ignore storage cleanup errors.
  }
}

export const ORDER_LIFECYCLE_EVENT = "smart-cafe-order-lifecycle";

// ============================================================
// INPUT TYPES
// ============================================================

export interface CreateOrderInput {
  customerId?: string;

  // Firebase UID owning this new order.
  // This is separate from the cafe customer profile ID.
  ownerUid?: string;

  customer: {
    name: string;
    phone?: string;
    email?: string;
  };

  items: {
    cartItemId?: string;
    menuItemId: string;
    name: string;
    category?: MenuCategory;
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
  paymentReference?: string;
  orderNotes?: string;
  tableId?: string;
  reservationId?: string;
  queueEntryId?: string;
  roomId?: string;
  roomServiceName?: string;
  sendToKitchenImmediately?: boolean;
}

export interface AddOrderItemsInput {
  items: CreateOrderInput["items"];
  paymentMethod: PaymentMethod;
  paymentReference?: string;
  serviceType?: "dine-in" | "takeaway";
  sendToKitchenImmediately?: boolean;
  replacement?: {
    itemName?: string;
    itemIndex?: number;
    targetType?: "original" | "batch";
    batchId?: string;
    useCancelledCredit?: boolean;
  };
}

export interface ManualPaymentConfirmationInput {
  amountReceived?: number;
  transactionReference?: string;
  notes?: string;
  salesChannel?: string;
  externalOrderRef?: string;
  settleAllUnpaidBatches?: boolean;
}

export interface SubmitPaymentReferenceInput {
  orderId: string;
  reference: string;
  targetType?: "original" | "batch" | "combined";
  batchId?: string;
}

export interface MarkOrderItemUnavailableInput {
  orderId: string;
  targetType?: "original" | "batch";
  batchId?: string;
  itemIndex: number;
  reason: string;
}

export interface ModifyRunningOrderItemInput {
  orderId: string;
  targetType?: "original" | "batch";
  batchId?: string;
  itemIndex: number;
  quantity: number;
  unitPrice?: number;
  specialInstructions?: string;
  staffName?: string;
  adminVerification?: {
    verifiedByAdmin: boolean;
    adminVerifierLabel: string;
    reason: string;
    verifiedAt: string;
  };
}

export interface AcknowledgeItemCancellationInput {
  orderId: string;
  targetType?: "original" | "batch";
  batchId?: string;
  itemIndex: number;
}

export interface UpdateKitchenItemPrepInput {
  orderId: string;
  targetType?: "original" | "batch";
  batchId?: string;
  itemIndex: number;
  prepStatus: KitchenPrepStatus;
}

export interface ReturnReversalItemSelection {
  targetType: "original" | "batch";
  batchId?: string;
  itemIndex: number;
  returnQuantity?: number;
}

export interface ProcessOrderReturnInput {
  orderId: string;
  scope: "full-order" | "item";
  selectedItems?: ReturnReversalItemSelection[];
  reason: string;
  staffName?: string;
  refundMethod: RefundMethod;
  payoutReference?: string;
  notes?: string;
}

export interface ProcessOrderReturnResult {
  orderId: string;
  scope: "full-order" | "item";
  cancelledAmount: number;
  refundAmount: number;
  refundId?: string;
  cancelledOrderStatus: OrderStatus;
  returnedItems: Array<{
    menuItemId: string;
    name: string;
    quantity: number;
  }>;
}

// ============================================================
// CONTEXT TYPE
// ============================================================

interface OrderContextType {
  orders: Order[];
  ordersLoaded: boolean;

  createOrder: (
    input: CreateOrderInput,
  ) => Promise<Order | null>;

  addItemsToOrder: (
    orderId: string,
    input: AddOrderItemsInput,
  ) => Promise<OrderAdditionBatch | null>;

  getOrderById: (orderId: string) => Order | undefined;

  getCustomerOrders: (customerId?: string) => Order[];

  updateOrderStatus: (
    orderId: string,
    status: OrderStatus,
  ) => Promise<boolean>;

  updateAdditionalBatchStatus: (
    orderId: string,
    batchId: string,
    status: OrderAdditionBatch["status"],
  ) => Promise<boolean>;

  markOrderItemUnavailable: (
    input: MarkOrderItemUnavailableInput,
  ) => Promise<boolean>;

  updateKitchenItemPrepStatus: (
    input: UpdateKitchenItemPrepInput,
  ) => Promise<boolean>;

  updateOrderPriority: (
    orderId: string,
    priority: KitchenPriority,
  ) => Promise<boolean>;

  acknowledgeItemCancellation: (
    input: AcknowledgeItemCancellationInput,
  ) => Promise<boolean>;

  cancelOrder: (orderId: string) => Promise<boolean>;

  submitPaymentReference: (
    input: SubmitPaymentReferenceInput,
  ) => Promise<boolean>;

  confirmPayment: (
    orderId: string,
    details?: ManualPaymentConfirmationInput,
  ) => Promise<boolean>;

  confirmSplitPayment: (
    orderId: string,
    split: ManualSplitPaymentInput,
  ) => Promise<boolean>;

  markPaymentFailed: (
    orderId: string,
    reason?: string,
  ) => Promise<boolean>;

  confirmAdditionalPayment: (
    orderId: string,
    batchId: string,
    details?: ManualPaymentConfirmationInput,
  ) => Promise<boolean>;

  completeOrderForTableRelease: (
    orderId: string,
  ) => Promise<boolean>;

  modifyRunningOrderItem: (
    input: ModifyRunningOrderItemInput,
  ) => Promise<boolean>;

  processOrderReturnReversal: (
    input: ProcessOrderReturnInput,
  ) => Promise<ProcessOrderReturnResult>;

  verifyRoomServiceCall: (
    orderId: string,
    approved: boolean,
  ) => Promise<boolean>;

  dispatchRoomServiceOrder: (
    orderId: string,
    runnerName: string,
    markDelivered?: boolean,
  ) => Promise<boolean>;
}

const OrderContext =
  createContext<OrderContextType | undefined>(undefined);

// ============================================================
// LOAD HISTORICAL ORDERS
// ============================================================

// Existing localStorage orders are kept as legacy records.
// They are not modified or migrated by this provider.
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

        additionalItems: Array.isArray(order.additionalItems)
          ? order.additionalItems
          : [],

        additionalBatches: Array.isArray(order.additionalBatches)
          ? order.additionalBatches
          : [],
      };
    }) as Order[];
  } catch (error) {
    console.error(
      "Smart Cafe: Failed to load historical orders:",
      error,
    );
    return [];
  }
}

// ============================================================
// CONVERT CART ITEM TO ORDER ITEM
// ============================================================

function convertCartItemToOrderItem(
  item: CreateOrderInput["items"][number],
  getItemById?: (id: string) => MenuItem | undefined,
): OrderItem {
  const basePrice = Number(item.basePrice);
  const unitPrice = Number(item.unitPrice);
  const category =
    item.category ?? getItemById?.(item.menuItemId)?.category;

  const customizations =
    item.customizations?.map((customization) => ({
      id: customization.id,
      name: customization.name,
      price: Number(customization.price ?? 0),
    })) ?? [];

  return {
    lineId: crypto.randomUUID().slice(0, 12),
    menuItemId: item.menuItemId,
    name: item.name,
    ...(category ? { category } : {}),
    basePrice: Number.isFinite(basePrice) ? basePrice : 0,
    customizations,
    unitPrice,
    quantity: Number(item.quantity),
    specialInstructions: item.specialInstructions,
    image: item.image,
    itemStatus: "active",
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
    "room-service",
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
// VALIDATE CART ITEMS AGAINST CURRENT MENU
// ============================================================

function validateCurrentMenuItems(
  input: CreateOrderInput,
  getItemById: (id: string) => MenuItem | undefined,
  allowStaffPriceOverride = false,
): string | null {
  const PRICE_TOLERANCE = 0.000001;

  for (const cartItem of input.items) {
    const menuItem = getItemById(cartItem.menuItemId);

    if (!menuItem) {
      return `"${cartItem.name}" is no longer available in the menu. Please remove it from your cart.`;
    }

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

    if (cartItem.name !== menuItem.name) {
      return `"${menuItem.name}" has been updated. Please remove the old cart item and add it again.`;
    }

    if (
      !allowStaffPriceOverride &&
      Math.abs(cartItem.basePrice - currentPrice) > PRICE_TOLERANCE
    ) {
      return `The price of "${menuItem.name}" has changed. Please remove it from your cart and add it again.`;
    }

    const currentCustomizations =
      menuItem.customizations ?? [];
    const currentGroups =
      menuItem.customizationGroups ?? [];

    // Build lookup supporting both legacy flat customizations and grouped customizations (groupId::optionId).
    const flatById = new Map(
      currentCustomizations.map((opt) => [opt.id, opt]),
    );
    const groupedById = new Map<
      string,
      {
        id: string;
        groupId: string;
        groupName: string;
        name: string;
        price: number;
        isAvailable: boolean;
      }
    >();

    for (const group of currentGroups) {
      for (const option of group.options ?? []) {
        groupedById.set(`${group.id}::${option.id}`, {
          id: `${group.id}::${option.id}`,
          groupId: group.id,
          groupName: group.name,
          name: `${group.name}: ${option.name}`,
          price: Number(option.price ?? 0),
          isAvailable: option.isAvailable !== false,
        });
      }
    }

    const selectedCustomizations =
      cartItem.customizations ?? [];

    const selectedIds = new Set<string>();
    const groupCounts = new Map<string, number>();

    let customizationTotal = 0;

    for (const selected of selectedCustomizations) {
      if (selectedIds.has(selected.id)) {
        return `Duplicate customization detected for "${menuItem.name}". Please update your cart.`;
      }

      selectedIds.add(selected.id);

      const flatMatch = flatById.get(selected.id);
      const groupedMatch = groupedById.get(selected.id);

      if (!flatMatch && !groupedMatch) {
        return `A customization for "${menuItem.name}" is no longer available. Please remove the item and add it again.`;
      }

      if (groupedMatch) {
        if (!groupedMatch.isAvailable) {
          return `Selected option "${groupedMatch.name}" for "${menuItem.name}" is currently unavailable.`;
        }
        groupCounts.set(
          groupedMatch.groupId,
          (groupCounts.get(groupedMatch.groupId) ?? 0) + 1,
        );
      }

      const currentCustomizationPrice = groupedMatch
        ? groupedMatch.price
        : Number(flatMatch?.price ?? 0);
      const currentCustomizationName = groupedMatch
        ? groupedMatch.name
        : flatMatch!.name;

      const selectedCustomizationPrice = Number(
        selected.price ?? 0,
      );

      if (
        !Number.isFinite(currentCustomizationPrice) ||
        currentCustomizationPrice < 0
      ) {
        return `A customization price for "${menuItem.name}" is invalid. Please contact staff.`;
      }

      if (
        selected.name !== currentCustomizationName ||
        Math.abs(
          selectedCustomizationPrice -
            currentCustomizationPrice,
        ) > PRICE_TOLERANCE
      ) {
        return `A customization for "${menuItem.name}" has changed. Please remove the item and add it again.`;
      }

      customizationTotal += currentCustomizationPrice;
    }

    if (!allowStaffPriceOverride) {
      for (const group of currentGroups) {
        const count = groupCounts.get(group.id) ?? 0;
        const minSel = group.minSelections ?? (group.required ? 1 : 0);
        if (count < minSel) {
          return `Please select at least ${minSel} option(s) for ${group.name} on "${menuItem.name}".`;
        }
        if (group.maxSelections !== undefined && count > group.maxSelections) {
          return `Too many options selected for ${group.name} on "${menuItem.name}".`;
        }
      }
    }

    const expectedUnitPrice =
      currentPrice + customizationTotal;

    if (
      !allowStaffPriceOverride &&
      Math.abs(cartItem.unitPrice - expectedUnitPrice) > PRICE_TOLERANCE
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
  const { getItemById } = useMenu();
  const { getAvailableStock } = useInventory();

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

  const {
    user,
    role,
    loading: authLoading,
  } = useAuth();

  const {
    startGamingSession,
    getGamingSessionById,
    getGamingSessionByOrderId,
    endGamingSession,
    updateGamingSessionStatus,
  } = useGaming();

  // Historical localStorage orders are migrated on demand or updated locally.
  const [legacyOrders, setLegacyOrders] = useState<Order[]>(loadOrders);

  const updateLegacyOrders = (updater: (previous: Order[]) => Order[]) => {
    setLegacyOrders((previous) => {
      const next = updater(previous);
      try {
        localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(next));
      } catch (err) {
        console.error("Smart Cafe: Failed to persist legacy orders:", err);
      }
      return next;
    });
  };

  // Restore any active 1-hour customer guest order session across page reloads.
  const [restoredCustomerSession] = useState<StoredCustomerOrderSession | null>(
    loadCustomerOrderSession,
  );

  // New orders are stored in Firestore.
  // Primary database: Staff, Admin and Kitchen orders.
  const [firestoreOrders, setFirestoreOrders] =
    useState<FirestoreOrder[]>([]);
  const [ordersLoaded, setOrdersLoaded] = useState<boolean>(false);

  // Customer database: customer-owned orders only.
  const [customerFirestoreOrders, setCustomerFirestoreOrders] =
    useState<FirestoreOrder[]>(() => restoredCustomerSession?.orders ?? []);

  // Customer identity is monitored independently.
  const [customerUid, setCustomerUid] =
    useState<string | null>(
      () => customerAuth.currentUser?.uid ?? restoredCustomerSession?.uid ?? null,
    );

  // Customer history stays active across refreshes for 1 hour without login.
  const [customerOrdersEnabled, setCustomerOrdersEnabled] =
    useState<boolean>(() => Boolean(restoredCustomerSession));

  const [customerSessionExpiresAt, setCustomerSessionExpiresAt] =
    useState<number | null>(() => restoredCustomerSession?.expiresAt ?? null);

  // Never use local development identities as Firebase UIDs.
  const firebaseUid =
    user?.uid && !user.uid.startsWith("local-")
      ? user.uid
      : null;

  // ==========================================================
  // PERSIST FIRESTORE ORDER
  // ==========================================================


async function persistFirestoreOrder(
  order: Order,
): Promise<void> {
  const ownerUid = (
    order as Order & { ownerUid?: string }
  ).ownerUid;

  if (!ownerUid) {
    throw new Error(
      "Historical orders are read-only and cannot be modified.",
    );
  }

  if (role !== "kitchen" || !user?.uid) {
    throw new Error(
      "Only authenticated kitchen accounts can use this status update.",
    );
  }

  const allowedKitchenStatuses: OrderStatus[] = [
    "accepted",
    "preparing",
    "ready",
    "served",
  ];

  if (!allowedKitchenStatuses.includes(order.status)) {
    throw new Error(
      "Kitchen is not authorized to perform this status update.",
    );
  }

  await updateFirestoreOrderStatus(
    order.id,
    ownerUid,
    order.status,
    order.updatedAt,
    db,
    {
      items: order.items,
      additionalBatches: order.additionalBatches,
    },
  );

  // Update only the fields Kitchen is allowed to change (status + synced item/batch prep stages).
  setFirestoreOrders((previousOrders) =>
    previousOrders.map((existingOrder) =>
      existingOrder.id === order.id
        ? {
            ...existingOrder,
            status: order.status,
            items: order.items,
            additionalBatches: order.additionalBatches,
            updatedAt: order.updatedAt,
          }
        : existingOrder,
    ),
  );
}

 

  // ==========================================================
  // VISIBLE ORDERS
  // ==========================================================

  const orders = useMemo(() => {
  if (role === "admin" || role === "staff") {
    return [...legacyOrders, ...firestoreOrders];
  }

  if (role === "kitchen") {
    return firestoreOrders;
  }

  if (!customerOrdersEnabled || !customerUid) {
    return [];
  }

  return customerFirestoreOrders.filter(
    (order) =>
      order.ownerUid === customerUid &&
      isWithinCustomerBrowserWindow(order.updatedAt || order.createdAt),
  );
}, [
  legacyOrders,
  firestoreOrders,
  customerFirestoreOrders,
  role,
  customerUid,
  customerOrdersEnabled,
]);

  // ==========================================================
  // FIRESTORE SUBSCRIPTION
  // ==========================================================

  // ==========================================================
// CUSTOMER AUTHENTICATION LISTENER
// ==========================================================

useEffect(() => {
  let active = true;
  let unsubscribe: (() => void) | undefined;

  void customerAuth.authStateReady().then(() => {
    if (!active) return;

    unsubscribe = onAuthStateChanged(customerAuth, (customerUser) => {
      setCustomerUid(customerUser?.uid ?? null);
    });
  });

  return () => {
    active = false;
    if (unsubscribe) {
      unsubscribe();
    }
  };
}, []);

// ==========================================================
// STAFF / ADMIN / KITCHEN FIRESTORE SUBSCRIPTION
// ==========================================================

useEffect(() => {
  if (
    authLoading ||
    !firebaseUid ||
    !["admin", "staff", "kitchen"].includes(role ?? "")
  ) {
    setFirestoreOrders([]);
    setOrdersLoaded(false);
    return;
  }

  setOrdersLoaded(false);

  const handleOrders = (loadedOrders: FirestoreOrder[]) => {
    setFirestoreOrders(loadedOrders);
    setOrdersLoaded(true);
  };

  const handleError = (error: Error) => {
    setOrdersLoaded(true);
    console.error(
      "Smart Cafe: Staff Firestore order subscription failed:",
      error,
    );
  };

  return subscribeToStaffOrders(
    handleOrders,
    handleError,
    db,
  );
}, [authLoading, firebaseUid, role]);

// ==========================================================
// CUSTOMER FIRESTORE SUBSCRIPTION
// ==========================================================

// Enforce 1-hour expiry for guest customer orders.
useEffect(() => {
  if (!customerOrdersEnabled || !customerSessionExpiresAt) {
    return;
  }

  const remainingMs = customerSessionExpiresAt - Date.now();

  const expireSession = () => {
    clearCustomerOrderSession();
    setCustomerOrdersEnabled(false);
    setCustomerSessionExpiresAt(null);
    setCustomerFirestoreOrders([]);
  };

  if (remainingMs <= 0) {
    const timer = window.setTimeout(expireSession, 0);
    return () => window.clearTimeout(timer);
  }

  const timer = window.setTimeout(expireSession, remainingMs);
  return () => window.clearTimeout(timer);
}, [customerOrdersEnabled, customerSessionExpiresAt]);

useEffect(() => {
  if (
    !customerOrdersEnabled ||
    !customerUid ||
    role === "admin" ||
    role === "staff" ||
    role === "kitchen"
  ) {
    setCustomerFirestoreOrders([]);
    return;
  }

  let active = true;
  let unsubscribe: (() => void) | undefined;

  const handleOrders = (loadedOrders: FirestoreOrder[]) => {
    const recentOrders = filterRecentCustomerOrders(loadedOrders);
    setCustomerFirestoreOrders(recentOrders);

    if (recentOrders.length === 0) {
      clearCustomerOrderSession();
      return;
    }

    const activeExpiry =
      customerSessionExpiresAt && customerSessionExpiresAt > Date.now()
        ? customerSessionExpiresAt
        : Date.now() + CUSTOMER_ORDER_SESSION_TTL_MS;

    saveCustomerOrderSession(customerUid, recentOrders, activeExpiry);
  };

  const handleError = (error: Error) => {
    console.error(
      "Smart Cafe: Customer Firestore order subscription failed:",
      error,
    );
  };

  void customerAuth.authStateReady().then(() => {
    if (!active || customerAuth.currentUser?.uid !== customerUid) {
      return;
    }

    unsubscribe = subscribeToCustomerOrders(
      customerUid,
      handleOrders,
      handleError,
      customerDb,
    );
  });

  return () => {
    active = false;
    if (unsubscribe) {
      unsubscribe();
    }
  };
}, [customerOrdersEnabled, customerUid, role, customerSessionExpiresAt]);

  // ==========================================================
  // CREATE NEW ORDER
  // ==========================================================

  async function createOrder(
    input: CreateOrderInput,
  ): Promise<Order | null> {
   const isStaffOrder =
  role === "admin" || role === "staff";

if (!isStaffOrder) {
  const storeStatus = getStoreAvailabilityStatus(settings);
  if (!storeStatus.isOpen) {
    throw new Error(storeStatus.message);
  }
}

let orderOwnerUid: string;

const orderDatabase = isStaffOrder ? db : customerDb;

if (isStaffOrder) {
  if (!firebaseUid) {
    throw new Error(
      "A valid Firebase Staff/Admin account is required.",
    );
  }

  orderOwnerUid = firebaseUid;
} else {
  if (role === "kitchen") {
    throw new Error(
      "Kitchen accounts cannot create customer orders.",
    );
  }

  const customerUser = customerAuth.currentUser;

  if (!customerUser || !customerUser.isAnonymous) {
    throw new Error(
      "Please continue as a guest before placing a customer order.",
    );
  }

  orderOwnerUid = customerUser.uid;
}

if (input.ownerUid !== orderOwnerUid) {
  throw new Error(
    "The order owner does not match the active account.",
  );
}

    if (!settings.restaurantOpen) {
      throw new Error(
        "Smart Cafe is currently closed and cannot accept new orders.",
      );
    }

    if (input.type === "dine-in" && settings.dineInEnabled === false) {
      throw new Error("Dine-In ordering is currently disabled by the admin.");
    }

    if (input.type === "takeaway" && settings.takeawayEnabled === false) {
      throw new Error("Takeaway ordering is currently disabled by the admin.");
    }

    if (
      input.type === "waiting-lounge" &&
      settings.waitingLoungeEnabled === false
    ) {
      throw new Error(
        "Waiting Lounge ordering is currently disabled by the admin.",
      );
    }

    const validationError = validateOrderInput(input);

    if (validationError) {
      throw new Error(validationError);
    }

    const allowStaffOverride = role === "staff" || role === "admin";
    const menuValidationError = validateCurrentMenuItems(
      input,
      getItemById,
      allowStaffOverride,
    );

    if (menuValidationError) {
      throw new Error(menuValidationError);
    }

    const stockRequests = aggregateStockRequests(
      input.items.map((item) => ({
        menuItemId: item.menuItemId,
        name: item.name,
        quantity: item.quantity,
      })),
    );

    for (const req of stockRequests) {
      const stockLeft = getAvailableStock(req.menuItemId);
      if (stockLeft !== null && stockLeft < req.quantity) {
        throw new Error(
          stockLeft <= 0
            ? `"${req.name}" is currently out of stock. Please remove it from your cart.`
            : `Only ${stockLeft} of "${req.name}" left in stock.`,
        );
      }
    }

    // Card payments are blocked until a real payment gateway
// is integrated and verified.
if (input.paymentMethod === "card") {
  throw new Error(
    "Card payments are currently unavailable. Please select UPI or counter payment.",
  );
}

const paymentMethodEnabled =
  input.paymentMethod === "upi"
    ? settings.upiPaymentsEnabled
    : settings.counterPaymentsEnabled;

    if (!paymentMethodEnabled) {
      throw new Error(
        "This payment method is currently disabled. Please select another payment method.",
      );
    }

    // --------------------------------------------------------
    // RESERVATION VALIDATION
    // --------------------------------------------------------

    let checkedInReservation = false;
    let reservationCreditAvailable = 0;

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

      if (
        !["pending", "confirmed", "waiting", "checked-in"].includes(
          reservation.status,
        )
      ) {
        throw new Error(
          "Only active reservations can be claimed on a food order.",
        );
      }

      if (
        !isStaffOrder &&
        reservation.ownerUid &&
        reservation.ownerUid !== orderOwnerUid
      ) {
        throw new Error(
          "You can only claim your own table reservation.",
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
          order.reservationId === input.reservationId &&
          order.status !== "cancelled",
      );

      if (existingReservationOrder) {
        throw new Error(
          "An order has already been created for this reservation.",
        );
      }

      reservationCreditAvailable = Math.max(
        0,
        Number(reservation.payment?.amountPaid) || 0,
      );
      checkedInReservation = true;
    }

    // --------------------------------------------------------
    // DINE-IN TABLE VALIDATION
    // --------------------------------------------------------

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

    // --------------------------------------------------------
    // CREATE ORDER AND CALCULATE TOTALS
    // --------------------------------------------------------

    // Generate daily serial order ID: AR<Month><Type><DD><YY>-<Serial>
    // e.g. 14 Dec 2026: ARDD1426-1 (Dine-In), ARDT1426-1 (Takeaway), ARDW1426-1 (Wait Lounge), ARDR1426-1 (Reservation), ARDRM1426-1 (Room Service)
    const orderIdChannel = input.reservationId
      ? "reservation"
      : input.type === "room-service"
        ? "room-service"
        : input.type === "dine-in"
          ? "dine-in"
          : input.type === "takeaway"
            ? "takeaway"
            : "waiting-lounge";

    const orderId = await allocateSerialOrderId(orderIdChannel, orderDatabase);

    const now = new Date().toISOString();

    const orderItems: OrderItem[] = input.items.map((item) =>
      convertCartItemToOrderItem(item, getItemById),
    );

    const subtotal = orderItems.reduce(
      (total, item) =>
        total + item.unitPrice * item.quantity,
      0,
    );

    const gstRate = Math.max(
      0,
      Math.min(100, Number(settings.gstRate) || 0),
    );

    const taxAmount = subtotal * (gstRate / 100);
    const rawTotalAmount = subtotal + taxAmount;
    const reservationCreditApplied = Math.min(
      rawTotalAmount,
      reservationCreditAvailable,
    );
    const totalAmount = Math.max(0, rawTotalAmount - reservationCreditApplied);

    // Payment remains pending until manually verified.
    const paymentStatus = "pending" as const;

    const isCounterStaff = role === "staff" || role === "admin";
    const orderStatus: OrderStatus =
      input.type === "room-service"
        ? "payment-pending"
        : input.type === "takeaway" &&
            paymentStatus === "pending" &&
            !(isCounterStaff && input.sendToKitchenImmediately)
          ? "payment-pending"
          : "confirmed";

    const trimmedCheckoutRef =
      input.paymentMethod === "upi" ? input.paymentReference?.trim() : "";

    const newOrder: Order = {
      id: orderId,
      customerId: input.customerId,
      ownerUid: orderOwnerUid,
      customer: {
        name: input.customer.name.trim(),
        phone: input.customer.phone,
        email: input.customer.email,
      },
      items: orderItems,
      additionalItems: [],
      additionalBatches: [],
      type: input.type,
      status: orderStatus,
      paymentStatus,
      paymentMethod: input.paymentMethod,
      ...(trimmedCheckoutRef
        ? {
            paymentReference: trimmedCheckoutRef,
            paymentVerificationStatus: "submitted-pending-verification",
            paymentSubmittedAt: now,
          }
        : {
            paymentVerificationStatus: "not-submitted",
          }),
      subtotal,
      gstRate,
      taxAmount,
      totalAmount,
      reservationCreditApplied:
        reservationCreditApplied > 0
          ? reservationCreditApplied
          : undefined,
      orderNotes: input.orderNotes,
      tableId: input.tableId,
      reservationId: input.reservationId,
      queueEntryId: input.queueEntryId,
      ...(input.roomId ? { roomId: input.roomId } : {}),
      ...(input.roomServiceName ? { roomServiceName: input.roomServiceName.trim() } : {}),
      ...(input.type === "room-service" ? { roomCallVerified: false } : {}),
      gamingSessionId: undefined,
      createdAt: now,
      updatedAt: now,
    };

    // --------------------------------------------------------
    // ASSIGN TABLE TO ORDER
    // --------------------------------------------------------

    let tableAssigned = false;

    let originalTableStatus:
      | "available"
      | "reserved"
      | undefined;

    if (input.type === "dine-in" && input.tableId) {
      const tableBeforeAssignment = getTableById(
        input.tableId,
      );

      if (
        tableBeforeAssignment &&
        (
          tableBeforeAssignment.status === "available" ||
          (
            checkedInReservation &&
            tableBeforeAssignment.status === "reserved"
          )
        )
      ) {
        originalTableStatus =
          tableBeforeAssignment.status;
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

    let roomAssigned = false;

    if (input.type === "room-service" && input.roomId) {
      await assignOrderToLodgeRoom(
        input.roomId,
        newOrder.id,
        orderOwnerUid,
        orderDatabase,
      );
      roomAssigned = true;
    }

    // --------------------------------------------------------
    // START GAMING SESSION
    // --------------------------------------------------------

    const gamingEligible =
      input.type === "dine-in" ||
      input.type === "room-service" ||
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

    // --------------------------------------------------------
    // SAVE TO FIRESTORE AND ROLL BACK ON FAILURE
    // --------------------------------------------------------

    let reservationLinked = false;

    try {
      if (input.reservationId) {
        reservationLinked = await linkReservationToOrder(
          input.reservationId,
          newOrder.id,
        );

        if (!reservationLinked) {
          throw new Error(
            "The reservation could not be linked to this order. Please refresh and try again.",
          );
        }
      }

      const firestoreOrder: FirestoreOrder = {
  ...newOrder,
  ownerUid: orderOwnerUid,
  inventoryDeducted: true,
};

await createFirestoreOrder(
  { ...newOrder, ownerUid: orderOwnerUid },
  orderDatabase,
  {
    items: stockRequests,
    metadata: {
      movementType: "online-sale",
      orderId: newOrder.id,
      actorUid: orderOwnerUid,
      actorEmail: isStaffOrder ? user?.email ?? undefined : undefined,
      actorRole: isStaffOrder ? (role === "admin" ? "admin" : "staff") : "customer",
      notes: `Online ${input.type} order ${newOrder.id}`,
    },
  },
);

if (isStaffOrder) {
  setFirestoreOrders((previousOrders) => [
    ...previousOrders,
    firestoreOrder,
  ]);
} else {
  const nextExpiresAt = Date.now() + CUSTOMER_ORDER_SESSION_TTL_MS;

  setCustomerUid(orderOwnerUid);
  setCustomerOrdersEnabled(true);
  setCustomerSessionExpiresAt(nextExpiresAt);

  setCustomerFirestoreOrders((previousOrders) => {
    const nextOrders = filterRecentCustomerOrders([
      ...previousOrders,
      firestoreOrder,
    ]);
    saveCustomerOrderSession(orderOwnerUid, nextOrders, nextExpiresAt);
    return nextOrders;
  });
}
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

            const restoredTable = getTableById(
              input.tableId,
            );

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

      if (roomAssigned && input.roomId) {
        try {
          await releaseLodgeRoomOrder(
            input.roomId,
            newOrder.id,
            orderDatabase,
          );
        } catch (rollbackError) {
          console.error(
            "Smart Cafe: Room ownership rollback failed:",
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

    recordStaffHistoryEvent({
      dedupeKey: `order-created-${newOrder.id}`,
      category: "order",
      title: "Order Created",
      description:
        `Order ${newOrder.id} was created (${newOrder.type}).`,
      entityId: newOrder.id,
    });

    console.log(
      "SMART CAFE - ORDER CREATED:",
      newOrder,
    );

    return newOrder;
  }

    // ==========================================================
  // ADD ITEMS TO AN EXISTING ORDER
  // ==========================================================

  async function addItemsToOrder(
    orderId: string,
    input: AddOrderItemsInput,
  ): Promise<OrderAdditionBatch | null> {
    const isStaffOrAdmin = role === "staff" || role === "admin";
    const activeCustomerUid =
      customerAuth.currentUser?.uid ?? customerUid;

    if (!isStaffOrAdmin && !activeCustomerUid) {
      throw new Error(
        "Your customer session is still initializing. Please try again.",
      );
    }

    if (!settings.restaurantOpen) {
      throw new Error(
        "Smart Cafe is currently closed and cannot accept additional items.",
      );
    }

    const currentOrder = orders.find(
      (order) => order.id === orderId,
    );

    if (!currentOrder) {
      throw new Error(
        "The original order could not be found.",
      );
    }

    if (!isStaffOrAdmin && currentOrder.ownerUid !== activeCustomerUid) {
      throw new Error(
        "You can only add items to your own active order.",
      );
    }

    if (
      !isStaffOrAdmin &&
      currentOrder.type !== "dine-in" &&
      currentOrder.type !== "room-service" &&
      currentOrder.type !== "waiting-lounge" &&
      currentOrder.type !== "takeaway"
    ) {
      throw new Error(
        "Additional items cannot be added to this order type.",
      );
    }

    if (
      currentOrder.status === "completed" ||
      currentOrder.status === "cancelled"
    ) {
      throw new Error(
        "Additional items cannot be added to a completed or cancelled order.",
      );
    }

    if (input.paymentMethod === "card") {
      throw new Error(
        "Card payments are currently unavailable. Please select UPI or counter payment.",
      );
    }

    const paymentMethodEnabled =
      input.paymentMethod === "upi"
        ? settings.upiPaymentsEnabled
        : settings.counterPaymentsEnabled;

    if (!paymentMethodEnabled) {
      throw new Error(
        "This payment method is currently disabled. Please select another payment method.",
      );
    }

    const validationInput: CreateOrderInput = {
      customer: currentOrder.customer,
      customerId: currentOrder.customerId,
      ownerUid: (
        currentOrder as Order & { ownerUid?: string }
      ).ownerUid,
      items: input.items,
      type: currentOrder.type,
      paymentMethod: input.paymentMethod,
      tableId: currentOrder.tableId,
    };

    const validationError =
      validateOrderInput(validationInput);

    if (validationError) {
      throw new Error(validationError);
    }

    const menuValidationError = validateCurrentMenuItems(
      validationInput,
      getItemById,
      isStaffOrAdmin,
    );

    if (menuValidationError) {
      throw new Error(menuValidationError);
    }

    const stockRequests = aggregateStockRequests(
      input.items.map((item) => ({
        menuItemId: item.menuItemId,
        name: item.name,
        quantity: item.quantity,
      })),
    );

    for (const req of stockRequests) {
      const stockLeft = getAvailableStock(req.menuItemId);
      if (stockLeft !== null && stockLeft < req.quantity) {
        throw new Error(
          stockLeft <= 0
            ? `"${req.name}" is currently out of stock. Please remove it from your cart.`
            : `Only ${stockLeft} of "${req.name}" left in stock.`,
        );
      }
    }

    const batchItems: OrderItem[] = input.items.map((item) =>
      convertCartItemToOrderItem(item, getItemById),
    );

    const subtotal =
      Math.round(
        batchItems.reduce(
          (total, item) => total + item.unitPrice * item.quantity,
          0,
        ) * 100,
      ) / 100;

    const gstRate = Math.max(
      0,
      Math.min(100, Number(settings.gstRate) || 0),
    );

    const taxAmount = Math.round(subtotal * (gstRate / 100) * 100) / 100;
    const rawBatchTotal = Math.round((subtotal + taxAmount) * 100) / 100;

    const now = new Date().toISOString();

    const batchId = generateAdditionBatchId(orderId);

    let ownerUid = currentOrder.ownerUid;
    const preserveLegacyPaidStatus =
      !ownerUid && currentOrder.paymentStatus === "paid";

    if (!ownerUid) {
      const isLegacyLocalOrder = legacyOrders.some(
        (legacy) => legacy.id === orderId,
      );
      if (isStaffOrAdmin && firebaseUid && isLegacyLocalOrder) {
        const promotedBaseOrder: FirestoreOrder = {
          id: currentOrder.id,
          ...(currentOrder.customerId
            ? { customerId: currentOrder.customerId }
            : {}),
          ownerUid: firebaseUid,
          customer: {
            name: currentOrder.customer?.name?.trim() || "Walk-in Guest",
            ...(currentOrder.customer?.phone
              ? { phone: currentOrder.customer.phone }
              : {}),
            ...(currentOrder.customer?.email
              ? { email: currentOrder.customer.email }
              : {}),
          },
          items: currentOrder.items,
          additionalItems: [],
          additionalBatches: [],
          type: currentOrder.type,
          status:
            currentOrder.type === "takeaway" ? "payment-pending" : "confirmed",
          paymentStatus: "pending",
          paymentMethod:
            currentOrder.paymentMethod === "upi" ? "upi" : "counter",
          paymentVerificationStatus: "not-submitted",
          subtotal: Number(currentOrder.subtotal) || 0,
          gstRate: Number(currentOrder.gstRate) || 0,
          taxAmount: Number(currentOrder.taxAmount) || 0,
          totalAmount: Number(currentOrder.totalAmount) || 0,
          ...(currentOrder.orderNotes
            ? { orderNotes: currentOrder.orderNotes }
            : {}),
          ...(currentOrder.tableId ? { tableId: currentOrder.tableId } : {}),
          ...(currentOrder.reservationId
            ? { reservationId: currentOrder.reservationId }
            : {}),
          inventoryDeducted: true,
          createdAt: currentOrder.createdAt || now,
          updatedAt: now,
        };

        await createFirestoreOrder(promotedBaseOrder, db);
        updateLegacyOrders((previous) =>
          previous.filter((legacy) => legacy.id !== orderId),
        );
        setFirestoreOrders((previous) =>
          previous.some((existing) => existing.id === promotedBaseOrder.id)
            ? previous
            : [promotedBaseOrder, ...previous],
        );
        ownerUid = firebaseUid;
      } else {
        throw new Error(
          "This order has no Firebase owner and cannot be modified.",
        );
      }
    }

    // Read the latest order and append the new batch transactionally.
    const targetDb = isStaffOrAdmin ? db : customerDb;

    const savedOrder = await updateFirestoreOrderTransaction(
      orderId,
      ownerUid,
      (latestOrder) => {
        // Recheck eligibility against the latest Firestore data.
        if (
          !input.replacement &&
          latestOrder.type !== "dine-in" &&
          latestOrder.type !== "room-service" &&
          latestOrder.type !== "waiting-lounge" &&
          latestOrder.type !== "takeaway"
        ) {
          throw new Error(
            "Additional items cannot be added to this order type.",
          );
        }

        if (
          latestOrder.status === "completed" ||
          latestOrder.status === "cancelled"
        ) {
          throw new Error(
            "Additional items cannot be added to a completed or cancelled order.",
          );
        }

        const availableRefundCredit = Math.max(
          0,
          Number(latestOrder.eligibleRefundAmount ?? 0),
        );
        const shouldApplyCredit = Boolean(
          input.replacement?.useCancelledCredit && availableRefundCredit > 0,
        );
        const cancelledCreditApplied = shouldApplyCredit
          ? Math.round(Math.min(rawBatchTotal, availableRefundCredit) * 100) /
            100
          : 0;
        const netTotalAmount = Math.max(
          0,
          Math.round((rawBatchTotal - cancelledCreditApplied) * 100) / 100,
        );
        const remainingEligibleRefund = Math.max(
          0,
          Math.round((availableRefundCredit - cancelledCreditApplied) * 100) /
            100,
        );
        const coveredCompletelyByCredit =
          netTotalAmount === 0 && cancelledCreditApplied > 0;

        let updatedItems = latestOrder.items;
        let updatedBatches = latestOrder.additionalBatches ?? [];
        let updatedCancellations = latestOrder.itemCancellations ?? [];

        if (
          input.replacement &&
          typeof input.replacement.itemIndex === "number" &&
          input.replacement.itemIndex >= 0
        ) {
          const repTarget = input.replacement.targetType ?? "original";
          const repIndex = input.replacement.itemIndex;
          const repBatchId = input.replacement.batchId;

          if (repTarget === "batch" && repBatchId) {
            updatedBatches = updatedBatches.map((batch) => {
              if (batch.id !== repBatchId) return batch;
              const targetItem = batch.items[repIndex];
              if (!targetItem || targetItem.itemStatus !== "unavailable") {
                return batch;
              }
              return {
                ...batch,
                items: batch.items.map((entry, idx) =>
                  idx === repIndex
                    ? {
                        ...entry,
                        itemStatus: "cancelled" as const,
                        customerAcknowledgedAt: now,
                        cancelledAt: now,
                      }
                    : entry,
                ),
                updatedAt: now,
              };
            });
          } else {
            const targetItem = latestOrder.items[repIndex];
            if (targetItem && targetItem.itemStatus === "unavailable") {
              updatedItems = latestOrder.items.map((entry, idx) =>
                idx === repIndex
                  ? {
                      ...entry,
                      itemStatus: "cancelled" as const,
                      customerAcknowledgedAt: now,
                      cancelledAt: now,
                    }
                  : entry,
              );
            }
          }

          updatedCancellations = updatedCancellations.map((record) =>
            record.targetType === repTarget &&
            record.itemIndex === repIndex &&
            (repTarget !== "batch" || record.batchId === repBatchId) &&
            !record.customerAcknowledgedAt
              ? {
                  ...record,
                  customerAcknowledgedAt: now,
                  ...(cancelledCreditApplied > 0
                    ? { refundStatus: "none" as const }
                    : {}),
                }
              : record,
          );
        }

        let pendingCount = 0;
        for (const entry of updatedItems) {
          if (entry.itemStatus === "unavailable" && !entry.customerAcknowledgedAt) {
            pendingCount += 1;
          }
        }
        for (const b of updatedBatches) {
          if (b.status === "cancelled") continue;
          for (const entry of b.items) {
            if (
              entry.itemStatus === "unavailable" &&
              !entry.customerAcknowledgedAt
            ) {
              pendingCount += 1;
            }
          }
        }

        const trimmedBatchRef =
          input.paymentMethod === "upi" ? input.paymentReference?.trim() : "";

        const isCounterStaff = role === "staff" || role === "admin";
        const newBatch: OrderAdditionBatch = {
          id: batchId,
          items: batchItems,
          status:
            coveredCompletelyByCredit ||
            latestOrder.type !== "takeaway" ||
            (isCounterStaff && input.sendToKitchenImmediately)
              ? "confirmed"
              : "payment-pending",
          paymentStatus: coveredCompletelyByCredit ? "paid" : "pending",
          paymentMethod: input.paymentMethod,
          ...(input.serviceType ? { serviceType: input.serviceType } : {}),
          ...(trimmedBatchRef && !coveredCompletelyByCredit
            ? {
                paymentReference: trimmedBatchRef,
                paymentVerificationStatus: "submitted-pending-verification",
                paymentSubmittedAt: now,
              }
            : {}),
          subtotal,
          gstRate,
          taxAmount,
          totalAmount: netTotalAmount,
          ...(input.replacement
            ? {
                isReplacement: true,
                ...(input.replacement.itemName
                  ? { replacesItemNames: [input.replacement.itemName] }
                  : {}),
                ...(typeof input.replacement.itemIndex === "number"
                  ? { replacesItemIndex: input.replacement.itemIndex }
                  : {}),
                ...(input.replacement.targetType
                  ? { replacesTargetType: input.replacement.targetType }
                  : {}),
                ...(input.replacement.batchId
                  ? { replacesBatchId: input.replacement.batchId }
                  : {}),
                originalBatchTotalBeforeCredit: rawBatchTotal,
                cancelledCreditApplied,
              }
            : {}),
          inventoryDeducted: true,
          createdAt: now,
          updatedAt: now,
        };

        return {
          ...latestOrder,
          ...(preserveLegacyPaidStatus
            ? {
                paymentStatus: "paid" as const,
                collectedAmount: latestOrder.totalAmount,
              }
            : {}),
          items: updatedItems,
          additionalItems: [
            ...(latestOrder.additionalItems ?? []),
            ...batchItems,
          ],
          additionalBatches: [...updatedBatches, newBatch],
          itemCancellations: updatedCancellations,
          pendingItemActionCount: pendingCount,
          eligibleRefundAmount: remainingEligibleRefund,
          updatedAt: now,
        };
      },
      targetDb,
      {
        items: stockRequests,
        metadata: {
          movementType: "online-sale",
          orderId,
          batchId,
          actorUid: isStaffOrAdmin
            ? user?.uid ?? ownerUid
            : customerAuth.currentUser?.uid ?? ownerUid,
          actorEmail: isStaffOrAdmin ? user?.email ?? undefined : undefined,
          actorRole: isStaffOrAdmin
            ? role === "admin"
              ? "admin"
              : "staff"
            : "customer",
          notes: input.replacement
            ? `Replacement batch ${batchId} for order ${orderId}`
            : `Additional items batch ${batchId} for order ${orderId}`,
        },
      },
    );

    const savedBatch =
      savedOrder.additionalBatches?.find((b) => b.id === batchId) ?? null;

    // Update this tab's React state after Firestore succeeds.
    const updateOrderState = (previousOrders: FirestoreOrder[]) => {
      const exists = previousOrders.some(
        (existingOrder) => existingOrder.id === orderId,
      );
      return exists
        ? previousOrders.map((existingOrder) =>
            existingOrder.id === orderId ? savedOrder : existingOrder,
          )
        : [savedOrder, ...previousOrders];
    };

    if (isStaffOrAdmin) {
      setFirestoreOrders(updateOrderState);
    } else {
      const nextExpiresAt = getNextCustomerSessionExpiry();
      setCustomerOrdersEnabled(true);
      setCustomerSessionExpiresAt(nextExpiresAt);

      setCustomerFirestoreOrders((previousOrders) => {
        const nextOrders = updateOrderState(previousOrders);
        if (activeCustomerUid) {
          saveCustomerOrderSession(
            activeCustomerUid,
            nextOrders,
            nextExpiresAt,
          );
        }
        return nextOrders;
      });
    }

    recordStaffHistoryEvent({
      dedupeKey: `order-addition-created-${batchId}`,
      category: "order",
      title: input.replacement
        ? "Replacement Items Added"
        : "Additional Items Added",
      description: input.replacement
        ? `Customer approved replacement batch for order ${orderId} (${input.replacement.itemName || "item"}). Net payable: ${(savedBatch?.totalAmount ?? rawBatchTotal).toFixed(2)}.`
        : `An additional item batch was added to order ${orderId}. Additional amount: ${(savedBatch?.totalAmount ?? rawBatchTotal).toFixed(2)}.`,
      entityId: orderId,
    });

    console.log("SMART CAFE - ADDITIONAL ITEMS ADDED:", {
      orderId,
      batch: savedBatch,
    });

    return savedBatch;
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
      order.type !== "room-service" &&
      order.type !== "waiting-lounge"
    ) {
      return;
    }

    let gamingSession = order.gamingSessionId
      ? getGamingSessionById(order.gamingSessionId)
      : undefined;

    if (!gamingSession) {
      gamingSession = getGamingSessionByOrderId(
        order.id,
      );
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

  async function updateOrderStatus(
    orderId: string,
    nextStatus: OrderStatus,
  ): Promise<boolean> {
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
        `Smart Cafe: Invalid order status transition: ${currentOrder.status} -> ${nextStatus}`,
      );
      return false;
    }

    // Takeaway orders require payment before kitchen processing.
    const kitchenProcessingStatuses: OrderStatus[] = [
      "accepted",
      "preparing",
      "ready",
      "served",
    ];

    if (
      currentOrder.type === "takeaway" &&
      kitchenProcessingStatuses.includes(nextStatus) &&
      currentOrder.paymentStatus !== "paid"
    ) {
      console.warn(
        "Smart Cafe: Takeaway orders require confirmed payment before kitchen processing.",
        { orderId },
      );
      return false;
    }

    // Every order must be paid before completion.
    if (
      nextStatus === "completed" &&
      currentOrder.paymentStatus !== "paid"
    ) {
      console.warn(
        "Smart Cafe: Unpaid orders cannot be completed.",
        { orderId },
      );
      return false;
    }

    // Kitchen can only perform its own status workflow.
    if (
      role === "kitchen" &&
      !["accepted", "preparing", "ready", "served"].includes(
        nextStatus,
      )
    ) {
      console.warn(
        "Kitchen is not authorized to perform this status change.",
      );
      return false;
    }

    if (nextStatus === "completed") {
      const unfinishedBatches = (
        currentOrder.additionalBatches ?? []
      ).filter(
        (batch) =>
          batch.status !== "served" &&
          batch.status !== "cancelled",
      );

      if (unfinishedBatches.length > 0) {
        console.warn(
          "Smart Cafe: The order cannot be completed while additional batches are unfinished.",
          {
            orderId,
            unfinishedBatchIds: unfinishedBatches.map(
              (batch) => batch.id,
            ),
          },
        );

        return false;
      }
    }

   
let previousStatus = currentOrder.status;
let updatedOrder: Order;

const now = new Date().toISOString();

try {
  // Kitchen updates the main order status and automatically advances active item prep stages.
  // Keep its restricted Firestore write path.
  if (role === "kitchen") {
    const targetPrep = orderStatusToPrepStatus(nextStatus);
    const syncedItems = syncItemsPrepStatusToStage(
      currentOrder.items,
      targetPrep,
      now,
      { kitchenOnly: true, getItemById },
    );
    const syncedBatches = syncAdditionalBatchesPrepStatusToStage(
      currentOrder.additionalBatches,
      currentOrder.type,
      targetPrep,
      now,
      { kitchenOnly: true, advanceBatchStatus: true, getItemById },
    );

    updatedOrder = {
      ...currentOrder,
      status: nextStatus,
      items: syncedItems,
      additionalBatches: syncedBatches,
      updatedAt: now,
    };

    await persistFirestoreOrder(updatedOrder);
  } else {
    // Full order updates are restricted to Staff and Admin.
    if (role !== "staff" && role !== "admin") {
      console.warn(
        "Smart Cafe: Unauthorized order status update.",
        { orderId, role },
      );
      return false;
    }

    const ownerUid = (
      currentOrder as Order & { ownerUid?: string }
    ).ownerUid;

    if (!ownerUid) {
      console.error(
        "Smart Cafe: Order owner is missing.",
        { orderId },
      );
      return false;
    }

    // Apply the status change to the latest Firestore order,
    // not the possibly outdated copy loaded in this browser tab.
    const savedOrder = await updateFirestoreOrderTransaction(
      orderId,
      ownerUid,
      (latestOrder) => {
        if (!canChangeOrderStatus(latestOrder.status, nextStatus)) {
          throw new Error(
            `Invalid order status transition: ${latestOrder.status} -> ${nextStatus}`,
          );
        }

        if (
          latestOrder.type === "takeaway" &&
          kitchenProcessingStatuses.includes(nextStatus) &&
          latestOrder.paymentStatus !== "paid"
        ) {
          throw new Error(
            "Takeaway orders require confirmed payment before kitchen processing.",
          );
        }

        if (
          nextStatus === "completed" &&
          latestOrder.paymentStatus !== "paid"
        ) {
          throw new Error(
            "Unpaid orders cannot be completed.",
          );
        }

        if (nextStatus === "completed") {
          const unfinishedBatches = (
            latestOrder.additionalBatches ?? []
          ).filter(
            (batch) =>
              batch.status !== "served" &&
              batch.status !== "cancelled",
          );

          if (unfinishedBatches.length > 0) {
            throw new Error(
              "The order cannot be completed while additional batches are unfinished.",
            );
          }
        }

        previousStatus = latestOrder.status;

        const targetPrep = orderStatusToPrepStatus(nextStatus);
        const includeCounterItems =
          nextStatus === "served" || nextStatus === "completed";
        const syncedItems =
          nextStatus === "cancelled"
            ? latestOrder.items
            : syncItemsPrepStatusToStage(
                latestOrder.items,
                targetPrep,
                now,
                { kitchenOnly: !includeCounterItems, getItemById },
              );

        const nextBatches =
          nextStatus === "cancelled"
            ? (latestOrder.additionalBatches ?? []).map(
                (batch) =>
                  batch.status === "served" ||
                  batch.status === "cancelled"
                    ? batch
                    : {
                        ...batch,
                        status: "cancelled" as const,
                        updatedAt: now,
                      },
              )
            : syncAdditionalBatchesPrepStatusToStage(
                latestOrder.additionalBatches,
                latestOrder.type,
                targetPrep,
                now,
                {
                  kitchenOnly: !includeCounterItems,
                  advanceBatchStatus: true,
                  getItemById,
                },
              );

        return {
          ...latestOrder,
          status: nextStatus,
          items: syncedItems,
          additionalBatches: nextBatches,
          updatedAt: now,
        };
      },
    );

    updatedOrder = savedOrder;
  }
} catch (error) {
  console.error(
    "Smart Cafe: Order status update failed:",
    error,
  );
  throw error instanceof Error
    ? error
    : new Error("Order status update failed.");
}


    recordStaffHistoryEvent({
      dedupeKey:
        `order-status-${orderId}-${previousStatus}-${nextStatus}`,
      category: "order",
      title: "Order Status Updated",
      description:
        `Order ${orderId} changed from ${previousStatus} to ${nextStatus}.`,
      entityId: orderId,
    });

    if (
      nextStatus === "completed" ||
      nextStatus === "cancelled"
    ) {
      try {
        cleanupGamingForOrder(updatedOrder);
      } catch (error) {
        console.error(
          "Smart Cafe: Gaming cleanup failed:",
          error,
        );
      }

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
            console.error(
              "Smart Cafe: Reservation lifecycle synchronization requires staff attention.",
              {
                reservationId: updatedOrder.reservationId,
                orderId: updatedOrder.id,
                nextStatus,
              },
            );

            recordStaffHistoryEvent({
              dedupeKey: `reservation-cleanup-failed-${updatedOrder.id}-${nextStatus}`,
              category: "reservation",
              title: "Reservation Cleanup Requires Attention",
              description:
                `Reservation ${updatedOrder.reservationId} could not be synchronized after order ${updatedOrder.id} was ${nextStatus}. Staff review is required.`,
              entityId: updatedOrder.reservationId,
            });
          }
        } catch (error) {
          console.error(
            "Smart Cafe: Reservation lifecycle synchronization failed:",
            error,
          );

          recordStaffHistoryEvent({
            dedupeKey: `reservation-cleanup-error-${updatedOrder.id}-${nextStatus}`,
            category: "reservation",
            title: "Reservation Cleanup Failed",
            description:
              `Reservation ${updatedOrder.reservationId} encountered an error after order ${updatedOrder.id} was ${nextStatus}. Staff review is required.`,
            entityId: updatedOrder.reservationId,
          });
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
            console.error(
              "Smart Cafe: Table cleanup requires staff attention.",
              {
                tableId: updatedOrder.tableId,
                orderId: updatedOrder.id,
                nextStatus,
              },
            );

            recordStaffHistoryEvent({
              dedupeKey: `table-cleanup-failed-${updatedOrder.id}-${nextStatus}`,
              category: "table",
              title: "Table Cleanup Requires Attention",
              description:
                `Table ${updatedOrder.tableId} could not be moved to cleaning after order ${updatedOrder.id} was ${nextStatus}. Staff review is required.`,
              entityId: updatedOrder.tableId,
            });
          }
        } catch (error) {
          console.error(
            "Smart Cafe: Table lifecycle cleanup failed:",
            error,
          );

          recordStaffHistoryEvent({
            dedupeKey: `table-cleanup-error-${updatedOrder.id}-${nextStatus}`,
            category: "table",
            title: "Table Cleanup Failed",
            description:
              `Table ${updatedOrder.tableId} encountered an error after order ${updatedOrder.id} was ${nextStatus}. Staff review is required.`,
            entityId: updatedOrder.tableId,
          });
        }
      }

      if (updatedOrder.type === "room-service" && updatedOrder.roomId) {
        void releaseLodgeRoomOrder(updatedOrder.roomId, updatedOrder.id, db).catch(
          (roomReleaseErr) => {
            console.error("Smart Cafe: Room QR release failed:", roomReleaseErr);
          },
        );
      }
    }

    return true;
  }

    // ==========================================================
  // UPDATE ADDITIONAL BATCH KITCHEN STATUS
  // ==========================================================

  
  async function updateAdditionalBatchStatus(
    orderId: string,
    batchId: string,
    nextStatus: OrderAdditionBatch["status"],
  ): Promise<boolean> {
    if (role !== "staff" && role !== "admin") {
      console.warn(
        "Smart Cafe: Unauthorized additional batch status update.",
        { orderId, batchId, role },
      );
      return false;
    }

    const currentOrder = orders.find(
      (order) => order.id === orderId,
    );

    if (
      !currentOrder ||
      currentOrder.status === "cancelled" ||
      currentOrder.status === "completed"
    ) {
      return false;
    }

    const ownerUid = currentOrder.ownerUid;

    if (!ownerUid) {
      console.warn(
        "Smart Cafe: Order has no Firebase owner.",
        { orderId },
      );
      return false;
    }

    const allowedTransitions: Record<
      OrderAdditionBatch["status"],
      OrderAdditionBatch["status"][]
    > = {
      "payment-pending": ["accepted", "cancelled"],
      confirmed: ["accepted", "cancelled"],
      accepted: ["preparing", "cancelled"],
      preparing: ["ready", "cancelled"],
      ready: ["served", "cancelled"],
      served: [],
      cancelled: [],
    };

    const now = new Date().toISOString();

    try {
      const savedOrder =
        await updateFirestoreOrderTransaction(
          orderId,
          ownerUid,
          (latestOrder) => {
            if (
              latestOrder.status === "cancelled" ||
              latestOrder.status === "completed"
            ) {
              throw new Error(
                "This order can no longer be modified.",
              );
            }

            const latestBatches =
              latestOrder.additionalBatches ?? [];

            const latestBatch = latestBatches.find(
              (batch) => batch.id === batchId,
            );

            if (!latestBatch) {
              throw new Error(
                "The additional batch could not be found.",
              );
            }

            if (
              !allowedTransitions[latestBatch.status].includes(
                nextStatus,
              )
            ) {
              throw new Error(
                `Invalid additional batch transition: ${latestBatch.status} -> ${nextStatus}.`,
              );
            }

            if (
              nextStatus === "served" &&
              latestBatch.paymentStatus !== "paid"
            ) {
              throw new Error(
                "Additional items must be paid before they can be marked as served.",
              );
            }

            const targetBatchPrep: KitchenPrepStatus | null =
              nextStatus === "accepted" ||
              nextStatus === "preparing" ||
              nextStatus === "ready" ||
              nextStatus === "served"
                ? nextStatus
                : null;

            const updatedBatches = latestBatches.map(
              (batch) =>
                batch.id === batchId
                  ? {
                      ...batch,
                      status: nextStatus,
                      items:
                        nextStatus === "cancelled"
                          ? batch.items
                          : syncItemsPrepStatusToStage(
                              batch.items,
                              targetBatchPrep,
                              now,
                              {
                                kitchenOnly: nextStatus !== "served",
                                getItemById,
                              },
                            ),
                      updatedAt: now,
                    }
                  : batch,
            );

            const eligibleAdditionalSubtotal =
              updatedBatches
                .filter(
                  (batch) =>
                    batch.paymentStatus === "paid" &&
                    batch.status !== "cancelled",
                )
                .reduce(
                  (total, batch) =>
                    total + batch.subtotal,
                  0,
                );

            return {
              ...latestOrder,
              additionalBatches: updatedBatches,
              luckyDrawEligibleSubtotal:
                latestOrder.subtotal +
                eligibleAdditionalSubtotal,
              updatedAt: now,
            };
          },
        );

      setFirestoreOrders((previousOrders) =>
        previousOrders.map((existingOrder) =>
          existingOrder.id === orderId
            ? savedOrder
            : existingOrder,
        ),
      );

      recordStaffHistoryEvent({
        dedupeKey:
          `addition-status-${orderId}-${batchId}-${nextStatus}-${now}`,
        category: "order",
        title: "Additional Items Status Updated",
        description:
          `Additional items for order ${orderId} changed to ${nextStatus}.`,
        entityId: orderId,
      });

      return true;
    } catch (error) {
      console.error(
        "Smart Cafe: Additional batch status update failed:",
        error,
      );
      return false;
    }
  }



  // ==========================================================
  // CANCEL ORDER
  // ==========================================================

  async function cancelOrder(
    orderId: string,
  ): Promise<boolean> {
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
  // MANUAL UPI TRANSACTION REFERENCE SUBMISSION
  // Payment status remains pending until Staff/Admin verifies.
  // ==========================================================

  async function submitPaymentReference(
    input: SubmitPaymentReferenceInput,
  ): Promise<boolean> {
    const isStaffRole = role === "admin" || role === "staff";
    const activeCustomerUid =
      customerAuth.currentUser?.uid ?? customerUid;

    if (!isStaffRole && !activeCustomerUid) {
      throw new Error(
        "Customer session is still initializing. Please try again.",
      );
    }

    const trimmedRef = input.reference.trim();
    if (trimmedRef.length < 4 || trimmedRef.length > 80) {
      throw new Error(
        "Please enter a valid UPI transaction reference / UTR (4 to 80 characters).",
      );
    }

    const currentOrder = orders.find((order) => order.id === input.orderId);
    if (!currentOrder || !currentOrder.ownerUid) {
      throw new Error("Order could not be found.");
    }

    const targetDb = isStaffRole ? db : customerDb;
    const targetType = input.targetType ?? "original";
    const now = new Date().toISOString();

    const savedOrder = await updateFirestoreOrderTransaction(
      input.orderId,
      currentOrder.ownerUid,
      (latestOrder) => {
        if (
          latestOrder.status === "cancelled" ||
          latestOrder.status === "completed"
        ) {
          throw new Error(
            "Payment reference cannot be updated on completed or cancelled orders.",
          );
        }

        if (targetType === "combined") {
          const canSubmitOriginal =
            latestOrder.paymentStatus === "pending" &&
            latestOrder.paymentMethod === "upi";
          const pendingBatches = (latestOrder.additionalBatches ?? []).filter(
            (b) => b.status !== "cancelled" && b.paymentStatus === "pending",
          );
          if (!canSubmitOriginal && pendingBatches.length === 0) {
            throw new Error(
              "No pending UPI balance found for this order.",
            );
          }

          const nextBatchRefs = { ...(latestOrder.batchPaymentReferences ?? {}) };
          for (const b of pendingBatches) {
            nextBatchRefs[b.id] = {
              reference: trimmedRef,
              verificationStatus: "submitted-pending-verification",
              submittedAt: now,
            };
          }

          return {
            ...latestOrder,
            ...(canSubmitOriginal
              ? {
                  paymentReference: trimmedRef,
                  paymentVerificationStatus: "submitted-pending-verification",
                  paymentSubmittedAt: now,
                }
              : {}),
            ...(pendingBatches.length > 0
              ? { batchPaymentReferences: nextBatchRefs }
              : {}),
            updatedAt: now,
          };
        }

        if (targetType === "batch") {
          if (!input.batchId) {
            throw new Error("Additional batch ID is required.");
          }
          const targetBatch = (latestOrder.additionalBatches ?? []).find(
            (b) => b.id === input.batchId,
          );
          if (!targetBatch || targetBatch.paymentStatus !== "pending") {
            throw new Error(
              "This batch payment is no longer pending verification.",
            );
          }

          return {
            ...latestOrder,
            batchPaymentReferences: {
              ...(latestOrder.batchPaymentReferences ?? {}),
              [input.batchId]: {
                reference: trimmedRef,
                verificationStatus: "submitted-pending-verification",
                submittedAt: now,
              },
            },
            updatedAt: now,
          };
        }

        if (
          latestOrder.paymentMethod !== "upi" ||
          latestOrder.paymentStatus !== "pending"
        ) {
          throw new Error(
            "UPI reference submission is only available for pending UPI orders.",
          );
        }

        // Security rule invariant: NEVER mark paymentStatus as paid here.
        return {
          ...latestOrder,
          paymentReference: trimmedRef,
          paymentVerificationStatus: "submitted-pending-verification",
          paymentSubmittedAt: now,
          updatedAt: now,
        };
      },
      targetDb,
    );

    const updateState = (previousOrders: FirestoreOrder[]) =>
      previousOrders.map((existingOrder) =>
        existingOrder.id === input.orderId ? savedOrder : existingOrder,
      );

    if (isStaffRole) {
      setFirestoreOrders(updateState);
    } else {
      const nextExpiresAt = getNextCustomerSessionExpiry();
      setCustomerOrdersEnabled(true);
      setCustomerSessionExpiresAt(nextExpiresAt);
      setCustomerFirestoreOrders((previousOrders) => {
        const nextOrders = updateState(previousOrders);
        if (activeCustomerUid) {
          saveCustomerOrderSession(
            activeCustomerUid,
            nextOrders,
            nextExpiresAt,
          );
        }
        return nextOrders;
      });
    }

    return true;
  }

  // ==========================================================
  // CONFIRM ORIGINAL ORDER PAYMENT
  // ==========================================================

  async function confirmPayment(
    orderId: string,
    details?: ManualPaymentConfirmationInput,
  ): Promise<boolean> {
    if (role !== "staff" && role !== "admin") {
      console.warn("Smart Cafe: Unauthorized payment confirmation.", {
        orderId,
        role,
      });
      return false;
    }

    if (!user?.uid || user.uid.startsWith("local-")) {
      throw new Error(
        "A signed-in Staff or Admin Firebase account is required to confirm payments.",
      );
    }

    const currentOrder = orders.find((order) => order.id === orderId);
    if (!currentOrder) {
      console.error("Smart Cafe: Order not found:", orderId);
      return false;
    }

    const ownerUid = currentOrder.ownerUid;
    if (!ownerUid) {
      const isLegacyLocalOrder = legacyOrders.some(
        (legacy) => legacy.id === orderId,
      );
      if (isLegacyLocalOrder) {
        const now = new Date().toISOString();
        updateLegacyOrders((previous) =>
          previous.map((existing) =>
            existing.id === orderId
              ? {
                  ...existing,
                  paymentStatus: "paid" as const,
                  status:
                    existing.status === "payment-pending"
                      ? ("confirmed" as OrderStatus)
                      : existing.status,
                  ...(details?.settleAllUnpaidBatches
                    ? {
                        additionalBatches: (existing.additionalBatches ?? []).map(
                          (b) =>
                            b.status === "cancelled" || b.paymentStatus === "paid"
                              ? b
                              : {
                                  ...b,
                                  paymentStatus: "paid" as const,
                                  status:
                                    b.status === "payment-pending"
                                      ? ("confirmed" as const)
                                      : b.status,
                                  updatedAt: now,
                                },
                        ),
                      }
                    : {}),
                  ...(details?.transactionReference?.trim()
                    ? { paymentReference: details.transactionReference.trim() }
                    : {}),
                  updatedAt: now,
                }
              : existing,
          ),
        );
        return true;
      }
      console.warn("Smart Cafe: Order has no Firebase owner.", { orderId });
      return false;
    }

    try {
      const now = new Date().toISOString();
      const paymentRecordId = createPaymentRecordId();
      const verifierUid = user.uid;
      const verifierEmail = user.email;
      let createdRecord: PaymentRecord | null = null;

      const savedOrder = await updateFirestoreOrderTransaction(
        orderId,
        ownerUid,
        (latestOrder) => {
          const unpaidBatches = (latestOrder.additionalBatches ?? []).filter(
            (b) => b.status !== "cancelled" && b.paymentStatus === "pending",
          );
          const settleCombined = Boolean(details?.settleAllUnpaidBatches);
          const originalIsPending = latestOrder.paymentStatus === "pending";

          if (
            latestOrder.status === "cancelled" ||
            latestOrder.status === "completed" ||
            (!originalIsPending && (!settleCombined || unpaidBatches.length === 0)) ||
            (originalIsPending &&
              !settleCombined &&
              latestOrder.paymentMethod !== "upi" &&
              latestOrder.paymentMethod !== "counter")
          ) {
            throw new Error(
              "Payment confirmation is no longer valid for this order.",
            );
          }

          if (
            originalIsPending &&
            latestOrder.type === "takeaway" &&
            latestOrder.status === "payment-pending" &&
            !canChangeOrderStatus(latestOrder.status, "confirmed")
          ) {
            throw new Error("Invalid takeaway order status transition.");
          }

          const origDue = originalIsPending
            ? Math.max(0, Number(latestOrder.totalAmount) || 0)
            : 0;
          const batchesDue = unpaidBatches.reduce(
            (sum, b) => sum + Math.max(0, Number(b.totalAmount) || 0),
            0,
          );
          const combinedDue = Math.round((origDue + batchesDue) * 100) / 100;
          const shouldMarkUnpaidBatchesPaid =
            (settleCombined ||
              (details?.amountReceived !== undefined &&
                batchesDue > 0 &&
                Math.abs(details.amountReceived - combinedDue) <= 0.05)) &&
            unpaidBatches.length > 0;

          const expectedAmount = shouldMarkUnpaidBatchesPaid
            ? combinedDue
            : origDue;

          const amountReceived =
            details?.amountReceived !== undefined
              ? Math.round(Number(details.amountReceived) * 100) / 100
              : expectedAmount;

          if (!Number.isFinite(amountReceived) || amountReceived < 0) {
            throw new Error("Received amount cannot be negative.");
          }
          if (expectedAmount > 0 && amountReceived <= 0) {
            throw new Error("Received amount must be greater than ₹0.");
          }

          const resolvedReference =
            details?.transactionReference?.trim() ||
            latestOrder.paymentReference?.trim() ||
            undefined;

          if (
            latestOrder.paymentMethod === "upi" &&
            resolvedReference &&
            resolvedReference.length < 4
          ) {
            throw new Error(
              "UPI transaction reference must be at least 4 characters.",
            );
          }

          const updatedBatches = shouldMarkUnpaidBatchesPaid
            ? (latestOrder.additionalBatches ?? []).map((batch) =>
                batch.status === "cancelled" || batch.paymentStatus === "paid"
                  ? batch
                  : {
                      ...batch,
                      paymentStatus: "paid" as const,
                      ...(resolvedReference
                        ? { paymentReference: resolvedReference }
                        : {}),
                      paymentVerificationStatus: "verified" as const,
                      verifiedByUid: verifierUid,
                      verifiedByEmail: verifierEmail,
                      verifiedAt: now,
                      ...(details?.notes?.trim()
                        ? { paymentNotes: details.notes.trim() }
                        : {}),
                      collectedAmount: batch.totalAmount,
                      status:
                        batch.status === "payment-pending"
                          ? ("confirmed" as const)
                          : batch.status,
                      updatedAt: now,
                    },
              )
            : (latestOrder.additionalBatches ?? []);

          const eligibleAdditionalSubtotal = updatedBatches
            .filter(
              (batch) =>
                batch.paymentStatus === "paid" && batch.status !== "cancelled",
            )
            .reduce((total, batch) => total + batch.subtotal, 0);

          let nextRecords = [...(latestOrder.paymentRecords ?? [])];
          if (amountReceived > 0) {
            const record: PaymentRecord = {
              id: paymentRecordId,
              orderId,
              ownerUid,
              targetType: originalIsPending ? "original" : "batch",
              method:
                latestOrder.paymentMethod === "upi" ||
                latestOrder.paymentMethod === "counter"
                  ? latestOrder.paymentMethod
                  : "counter",
              amountExpected: expectedAmount,
              amountReceived,
              ...(resolvedReference
                ? { transactionReference: resolvedReference }
                : {}),
              verificationStatus: "verified",
              ...(latestOrder.paymentSubmittedAt
                ? { submittedAt: latestOrder.paymentSubmittedAt }
                : {}),
              verifiedByUid: verifierUid,
              verifiedByEmail: verifierEmail,
              verifiedAt: now,
              ...(details?.notes?.trim() ? { notes: details.notes.trim() } : {}),
              createdAt: now,
            };
            createdRecord = record;
            nextRecords = [...nextRecords, record];
          }

          return {
            ...latestOrder,
            paymentStatus: "paid",
            additionalBatches: updatedBatches,
            ...(resolvedReference
              ? { paymentReference: resolvedReference }
              : {}),
            paymentVerificationStatus: "verified",
            verifiedByUid: verifierUid,
            verifiedByEmail: verifierEmail,
            verifiedAt: now,
            ...(details?.notes?.trim()
              ? { paymentNotes: details.notes.trim() }
              : {}),
            ...(details?.salesChannel?.trim()
              ? { salesChannel: details.salesChannel.trim() }
              : {}),
            ...(details?.externalOrderRef?.trim()
              ? { externalOrderRef: details.externalOrderRef.trim() }
              : {}),
            collectedAmount: shouldMarkUnpaidBatchesPaid
              ? Math.round(
                  ((!originalIsPending
                    ? Number(
                        latestOrder.collectedAmount ?? latestOrder.totalAmount,
                      ) || 0
                    : 0) +
                    amountReceived) *
                    100,
                ) / 100
              : amountReceived,
            paymentRecords: nextRecords,
            luckyDrawEligibleSubtotal:
              latestOrder.subtotal + eligibleAdditionalSubtotal,
            ...(latestOrder.type === "takeaway" &&
            latestOrder.status === "payment-pending"
              ? { status: "confirmed" as OrderStatus }
              : {}),
            updatedAt: now,
          };
        },
      );

      if (createdRecord) {
        try {
          await recordVerifiedPayment(createdRecord, db);
        } catch (ledgerError) {
          console.warn(
            "Smart Cafe: Payment ledger entry write deferred:",
            ledgerError,
          );
        }
      }

      setFirestoreOrders((previousOrders) =>
        previousOrders.map((existingOrder) =>
          existingOrder.id === orderId ? savedOrder : existingOrder,
        ),
      );

      const paymentLabel =
        savedOrder.paymentMethod === "upi" ? "UPI" : "Cash / Counter";

      recordStaffHistoryEvent({
        dedupeKey: `order-payment-confirmed-${orderId}`,
        category: "order",
        title: "Payment Verified & Confirmed",
        description: `${paymentLabel} payment of ₹${(savedOrder.collectedAmount ?? savedOrder.totalAmount).toFixed(2)} verified by ${verifierEmail} for order ${orderId}.`,
        entityId: orderId,
      });

      return true;
    } catch (error) {
      console.error("Smart Cafe: Payment confirmation failed:", error);
      throw error instanceof Error
        ? error
        : new Error("Payment confirmation failed.");
    }
  }

  async function confirmSplitPayment(
    orderId: string,
    split: ManualSplitPaymentInput,
  ): Promise<boolean> {
    if (role !== "staff" && role !== "admin") {
      return false;
    }

    if (!user?.uid || user.uid.startsWith("local-")) {
      throw new Error(
        "A signed-in Staff or Admin Firebase account is required to record split payments.",
      );
    }

    const currentOrder = orders.find((order) => order.id === orderId);
    if (!currentOrder) {
      return false;
    }

    const cashAmount = Math.round((Number(split.cashAmount) || 0) * 100) / 100;
    const upiAmount = Math.round((Number(split.upiAmount) || 0) * 100) / 100;
    if (cashAmount <= 0 || upiAmount <= 0) {
      throw new Error(
        "Both Cash and UPI amounts must be greater than ₹0 for a split payment.",
      );
    }

    const combinedAmount = Math.round((cashAmount + upiAmount) * 100) / 100;

    if (!currentOrder.ownerUid) {
      const isLegacyLocalOrder = legacyOrders.some(
        (legacy) => legacy.id === orderId,
      );
      if (!isLegacyLocalOrder) {
        return false;
      }
      const now = new Date().toISOString();
      updateLegacyOrders((previous) =>
        previous.map((existing) =>
          existing.id === orderId
            ? {
                ...existing,
                paymentStatus: "paid" as const,
                isSplitPayment: true,
                collectedAmount: combinedAmount,
                status:
                  existing.status === "payment-pending"
                    ? ("confirmed" as OrderStatus)
                    : existing.status,
                updatedAt: now,
              }
            : existing,
        ),
      );
      return true;
    }
    const now = new Date().toISOString();
    const verifierUid = user.uid;
    const verifierEmail = user.email;
    const trimmedUpiRef = split.upiReference?.trim() || undefined;

    if (trimmedUpiRef && trimmedUpiRef.length < 4) {
      throw new Error("UPI reference must be at least 4 characters.");
    }

    let createdRecords: PaymentRecord[] = [];

    const savedOrder = await updateFirestoreOrderTransaction(
      orderId,
      currentOrder.ownerUid,
      (latestOrder) => {
        const unpaidBatches = (latestOrder.additionalBatches ?? []).filter(
          (batch) =>
            batch.status !== "cancelled" && batch.paymentStatus !== "paid",
        );
        const unpaidBatchTotal = unpaidBatches.reduce(
          (sum, batch) => sum + (Number(batch.totalAmount) || 0),
          0,
        );
        const originalIsPending = latestOrder.paymentStatus === "pending";

        if (
          latestOrder.status === "cancelled" ||
          latestOrder.status === "completed" ||
          (!originalIsPending && unpaidBatches.length === 0)
        ) {
          throw new Error(
            "Split payment confirmation is no longer valid for this order.",
          );
        }

        const origDue = originalIsPending
          ? Math.round(latestOrder.totalAmount * 100) / 100
          : 0;
        const combinedDue =
          Math.round((origDue + unpaidBatchTotal) * 100) / 100;
        const settlesUnpaidBatches =
          unpaidBatchTotal > 0 &&
          Math.abs(combinedAmount - combinedDue) <= 0.05;
        const expected = settlesUnpaidBatches ? combinedDue : origDue;

        if (Math.abs(combinedAmount - expected) > 0.05) {
          throw new Error(
            `Split total (₹${combinedAmount.toFixed(2)}) must equal order total (₹${expected.toFixed(2)}).`,
          );
        }

        const updatedBatches = settlesUnpaidBatches
          ? (latestOrder.additionalBatches ?? []).map((batch) =>
              batch.status === "cancelled" || batch.paymentStatus === "paid"
                ? batch
                : {
                    ...batch,
                    paymentStatus: "paid" as const,
                    ...(trimmedUpiRef ? { paymentReference: trimmedUpiRef } : {}),
                    paymentVerificationStatus: "verified" as const,
                    verifiedByUid: verifierUid,
                    verifiedByEmail: verifierEmail,
                    verifiedAt: now,
                    collectedAmount: batch.totalAmount,
                    status:
                      batch.status === "payment-pending"
                        ? ("confirmed" as const)
                        : batch.status,
                    updatedAt: now,
                  },
            )
          : (latestOrder.additionalBatches ?? []);

        const eligibleAdditionalSubtotal = updatedBatches
          .filter(
            (batch) =>
              batch.paymentStatus === "paid" && batch.status !== "cancelled",
          )
          .reduce((total, batch) => total + batch.subtotal, 0);

        const cashRecord: PaymentRecord = {
          id: createPaymentRecordId(),
          orderId,
          ownerUid: latestOrder.ownerUid,
          targetType: originalIsPending ? "original" : "batch",
          method: "cash",
          amountExpected: expected,
          amountReceived: cashAmount,
          verificationStatus: "verified",
          verifiedByUid: verifierUid,
          verifiedByEmail: verifierEmail,
          verifiedAt: now,
          notes: split.notes?.trim()
            ? `Split Cash: ${split.notes.trim()}`
            : `Split Cash portion (${orderId})`,
          createdAt: now,
        };

        const upiRecord: PaymentRecord = {
          id: createPaymentRecordId(),
          orderId,
          ownerUid: latestOrder.ownerUid,
          targetType: originalIsPending ? "original" : "batch",
          method: "upi",
          amountExpected: expected,
          amountReceived: upiAmount,
          ...(trimmedUpiRef ? { transactionReference: trimmedUpiRef } : {}),
          verificationStatus: "verified",
          verifiedByUid: verifierUid,
          verifiedByEmail: verifierEmail,
          verifiedAt: now,
          notes: split.notes?.trim()
            ? `Split UPI: ${split.notes.trim()}`
            : `Split UPI portion (${orderId})`,
          createdAt: now,
        };

        createdRecords = [cashRecord, upiRecord];

        const previousCollected = !originalIsPending
          ? Number(latestOrder.collectedAmount ?? latestOrder.totalAmount) || 0
          : 0;

        return {
          ...latestOrder,
          paymentStatus: "paid",
          isSplitPayment: true,
          additionalBatches: updatedBatches,
          ...(trimmedUpiRef ? { paymentReference: trimmedUpiRef } : {}),
          paymentVerificationStatus: "verified",
          verifiedByUid: verifierUid,
          verifiedByEmail: verifierEmail,
          verifiedAt: now,
          ...(split.notes?.trim() ? { paymentNotes: split.notes.trim() } : {}),
          collectedAmount:
            Math.round((previousCollected + combinedAmount) * 100) / 100,
          paymentRecords: [
            ...(latestOrder.paymentRecords ?? []),
            ...createdRecords,
          ],
          luckyDrawEligibleSubtotal:
            latestOrder.subtotal + eligibleAdditionalSubtotal,
          ...(latestOrder.type === "takeaway" &&
          latestOrder.status === "payment-pending"
            ? { status: "confirmed" as OrderStatus }
            : {}),
          updatedAt: now,
        };
      },
      db,
    );

    for (const rec of createdRecords) {
      try {
        await recordVerifiedPayment(rec, db);
      } catch (ledgerError) {
        console.warn("Smart Cafe: Split ledger write deferred:", ledgerError);
      }
    }

    setFirestoreOrders((previousOrders) =>
      previousOrders.map((existingOrder) =>
        existingOrder.id === orderId ? savedOrder : existingOrder,
      ),
    );

    recordStaffHistoryEvent({
      dedupeKey: `order-split-payment-${orderId}`,
      category: "order",
      title: "Split Payment Verified",
      description: `Split payment ₹${combinedAmount.toFixed(2)} (Cash ₹${cashAmount.toFixed(2)} + UPI ₹${upiAmount.toFixed(2)}) verified by ${verifierEmail} for order ${orderId}.`,
      entityId: orderId,
    });

    return true;
  }

  async function markPaymentFailed(
    orderId: string,
    reason?: string,
  ): Promise<boolean> {
    if (role !== "staff" && role !== "admin") {
      return false;
    }

    const currentOrder = orders.find((order) => order.id === orderId);
    if (!currentOrder || !currentOrder.ownerUid) {
      return false;
    }

    const now = new Date().toISOString();
    const savedOrder = await updateFirestoreOrderTransaction(
      orderId,
      currentOrder.ownerUid,
      (latestOrder) => {
        if (latestOrder.paymentStatus === "paid") {
          throw new Error("A paid order cannot be marked as failed.");
        }
        return {
          ...latestOrder,
          paymentStatus: "failed",
          paymentVerificationStatus: "rejected",
          ...(reason?.trim() ? { paymentNotes: reason.trim() } : {}),
          updatedAt: now,
        };
      },
      db,
    );

    setFirestoreOrders((previousOrders) =>
      previousOrders.map((existingOrder) =>
        existingOrder.id === orderId ? savedOrder : existingOrder,
      ),
    );

    return true;
  }

  // ==========================================================
  // CONFIRM ADDITIONAL BATCH PAYMENT
  // ==========================================================

  async function confirmAdditionalPayment(
    orderId: string,
    batchId: string,
    details?: ManualPaymentConfirmationInput,
  ): Promise<boolean> {
    if (role !== "staff" && role !== "admin") {
      console.warn("Smart Cafe: Unauthorized additional payment confirmation.", {
        orderId,
        batchId,
        role,
      });
      return false;
    }

    if (!user?.uid || user.uid.startsWith("local-")) {
      throw new Error(
        "A signed-in Staff or Admin Firebase account is required to confirm payments.",
      );
    }

    const currentOrder = orders.find((order) => order.id === orderId);
    if (!currentOrder) {
      return false;
    }

    const ownerUid = currentOrder.ownerUid;
    if (!ownerUid) {
      const isLegacyLocalOrder = legacyOrders.some(
        (legacy) => legacy.id === orderId,
      );
      if (isLegacyLocalOrder) {
        const now = new Date().toISOString();
        updateLegacyOrders((previous) =>
          previous.map((existing) =>
            existing.id === orderId
              ? {
                  ...existing,
                  additionalBatches: (existing.additionalBatches ?? []).map(
                    (batch) =>
                      batch.id === batchId
                        ? {
                            ...batch,
                            paymentStatus: "paid" as const,
                            status:
                              batch.status === "payment-pending"
                                ? ("confirmed" as const)
                                : batch.status,
                            updatedAt: now,
                          }
                        : batch,
                  ),
                  updatedAt: now,
                }
              : existing,
          ),
        );
        return true;
      }
      console.warn("Smart Cafe: Order has no Firebase owner.", { orderId });
      return false;
    }

    try {
      const now = new Date().toISOString();
      const paymentRecordId = createPaymentRecordId();
      const verifierUid = user.uid;
      const verifierEmail = user.email;
      let createdRecord: PaymentRecord | null = null;

      const savedOrder = await updateFirestoreOrderTransaction(
        orderId,
        ownerUid,
        (latestOrder) => {
          if (
            latestOrder.status === "cancelled" ||
            latestOrder.status === "completed"
          ) {
            throw new Error("This order can no longer be modified.");
          }

          const latestBatches = latestOrder.additionalBatches ?? [];
          const latestBatch = latestBatches.find(
            (batch) => batch.id === batchId,
          );

          if (!latestBatch) {
            throw new Error("The additional batch could not be found.");
          }

          if (
            latestBatch.paymentStatus !== "pending" ||
            latestBatch.status === "cancelled" ||
            latestBatch.status === "served"
          ) {
            throw new Error(
              "This additional payment is no longer eligible for confirmation.",
            );
          }

          if (
            latestBatch.paymentMethod !== "upi" &&
            latestBatch.paymentMethod !== "counter"
          ) {
            throw new Error(
              "This payment method cannot be manually confirmed.",
            );
          }

          const amountReceived =
            details?.amountReceived !== undefined
              ? Math.round(Number(details.amountReceived) * 100) / 100
              : latestBatch.totalAmount;

          if (!Number.isFinite(amountReceived) || amountReceived <= 0) {
            throw new Error("Received amount must be greater than ₹0.");
          }

          const submittedBatchRef =
            latestOrder.batchPaymentReferences?.[batchId]?.reference;
          const resolvedReference =
            details?.transactionReference?.trim() ||
            submittedBatchRef?.trim() ||
            latestBatch.paymentReference?.trim() ||
            undefined;

          const record: PaymentRecord = {
            id: paymentRecordId,
            orderId,
            ownerUid,
            targetType: "batch",
            batchId,
            method: latestBatch.paymentMethod,
            amountExpected: latestBatch.totalAmount,
            amountReceived,
            ...(resolvedReference
              ? { transactionReference: resolvedReference }
              : {}),
            verificationStatus: "verified",
            verifiedByUid: verifierUid,
            verifiedByEmail: verifierEmail,
            verifiedAt: now,
            ...(details?.notes?.trim() ? { notes: details.notes.trim() } : {}),
            createdAt: now,
          };
          createdRecord = record;

          const updatedBatches = latestBatches.map((batch) =>
            batch.id === batchId
              ? {
                  ...batch,
                  paymentStatus: "paid" as const,
                  ...(resolvedReference
                    ? { paymentReference: resolvedReference }
                    : {}),
                  paymentVerificationStatus: "verified" as const,
                  verifiedByUid: verifierUid,
                  verifiedByEmail: verifierEmail,
                  verifiedAt: now,
                  ...(details?.notes?.trim()
                    ? { paymentNotes: details.notes.trim() }
                    : {}),
                  collectedAmount: amountReceived,
                  status:
                    batch.status === "payment-pending"
                      ? ("confirmed" as const)
                      : batch.status,
                  updatedAt: now,
                }
              : batch,
          );

          const eligibleAdditionalSubtotal = updatedBatches
            .filter(
              (batch) =>
                batch.paymentStatus === "paid" && batch.status !== "cancelled",
            )
            .reduce((total, batch) => total + batch.subtotal, 0);

          return {
            ...latestOrder,
            additionalBatches: updatedBatches,
            paymentRecords: [...(latestOrder.paymentRecords ?? []), record],
            luckyDrawEligibleSubtotal:
              latestOrder.subtotal + eligibleAdditionalSubtotal,
            updatedAt: now,
          };
        },
      );

      if (createdRecord) {
        try {
          await recordVerifiedPayment(createdRecord, db);
        } catch (ledgerError) {
          console.warn(
            "Smart Cafe: Additional payment ledger entry write deferred:",
            ledgerError,
          );
        }
      }

      setFirestoreOrders((previousOrders) =>
        previousOrders.map((existingOrder) =>
          existingOrder.id === orderId ? savedOrder : existingOrder,
        ),
      );

      const savedBatch = savedOrder.additionalBatches?.find(
        (batch) => batch.id === batchId,
      );

      const paymentLabel =
        savedBatch?.paymentMethod === "upi" ? "UPI" : "Cash / Counter";

      recordStaffHistoryEvent({
        dedupeKey: `addition-payment-confirmed-${batchId}`,
        category: "order",
        title: "Additional Payment Verified & Confirmed",
        description: `${paymentLabel} payment of ₹${(savedBatch?.collectedAmount ?? savedBatch?.totalAmount ?? 0).toFixed(2)} verified by ${verifierEmail} for batch in order ${orderId}.`,
        entityId: orderId,
      });

      return true;
    } catch (error) {
      console.error(
        "Smart Cafe: Additional payment confirmation failed:",
        error,
      );
      return false;
    }
  }


  // ==========================================================
  // INDIVIDUAL ITEM CANCELLATION (UNAVAILABLE ITEM)
  // ==========================================================

  async function markOrderItemUnavailable(
    input: MarkOrderItemUnavailableInput,
  ): Promise<boolean> {
    if (role !== "admin" && role !== "staff" && role !== "kitchen") {
      console.warn(
        "Smart Cafe: Unauthorized item unavailability attempt.",
        { orderId: input.orderId, role },
      );
      return false;
    }

    if (!user?.uid || user.uid.startsWith("local-")) {
      throw new Error(
        "A signed-in Staff, Admin, or Kitchen Firebase account is required to mark items unavailable.",
      );
    }

    const reason = input.reason.trim();
    if (!reason) {
      throw new Error("Please provide a reason for item cancellation.");
    }

    const targetOrder = orders.find((order) => order.id === input.orderId);
    if (!targetOrder) {
      return false;
    }

    const ownerUid = targetOrder.ownerUid;
    if (!ownerUid) {
      throw new Error("Historical orders without a Firebase owner cannot be edited.");
    }

    const staffRole = role;
    const staffUid = user.uid;
    const now = new Date().toISOString();
    const targetType = input.targetType ?? "original";

    const savedOrder = await updateFirestoreOrderTransaction(
      input.orderId,
      ownerUid,
      (latestOrder) => {
        if (
          latestOrder.status === "completed" ||
          latestOrder.status === "cancelled"
        ) {
          throw new Error("Completed or cancelled orders cannot be modified.");
        }

        let cancelledItemSnapshot: OrderItem | null = null;
        let updatedItems = latestOrder.items;
        let updatedBatches = latestOrder.additionalBatches ?? [];
        const previousEligibleRefund =
          latestOrder.eligibleRefundAmount ?? 0;

        if (targetType === "batch") {
          if (!input.batchId) {
            throw new Error("Additional batch ID is required.");
          }

          let foundBatch = false;
          updatedBatches = updatedBatches.map((batch) => {
            if (batch.id !== input.batchId) return batch;
            foundBatch = true;
            if (batch.status === "cancelled") {
              throw new Error("This batch is already cancelled.");
            }
            const item = batch.items[input.itemIndex];
            if (!item) {
              throw new Error("Target item no longer exists in this batch.");
            }
            if (
              item.itemStatus === "unavailable" ||
              item.itemStatus === "cancelled"
            ) {
              throw new Error("This item has already been cancelled.");
            }

            const markedItem: OrderItem = {
              ...item,
              itemStatus: "unavailable",
              cancellationReason: reason,
              cancelledByUid: staffUid,
              cancelledByRole: staffRole,
              unavailableAt: now,
            };
            cancelledItemSnapshot = markedItem;

            return {
              ...batch,
              items: batch.items.map((entry, idx) =>
                idx === input.itemIndex ? markedItem : entry,
              ),
              updatedAt: now,
            };
          });

          if (!foundBatch) {
            throw new Error("Target additional batch not found.");
          }
        } else {
          const item = latestOrder.items[input.itemIndex];
          if (!item) {
            throw new Error("Target item no longer exists in this order.");
          }
          if (
            item.itemStatus === "unavailable" ||
            item.itemStatus === "cancelled"
          ) {
            throw new Error("This item has already been cancelled.");
          }

          const markedItem: OrderItem = {
            ...item,
            itemStatus: "unavailable",
            cancellationReason: reason,
            cancelledByUid: staffUid,
            cancelledByRole: staffRole,
            unavailableAt: now,
          };
          cancelledItemSnapshot = markedItem;

          updatedItems = latestOrder.items.map((entry, idx) =>
            idx === input.itemIndex ? markedItem : entry,
          );
        }

        const recalculated = recalculateOrderFinancials({
          ...latestOrder,
          items: updatedItems,
          additionalBatches: updatedBatches,
        });

        const nextRefundTotal = recalculated.eligibleRefundAmount ?? 0;
        const refundDelta = Math.max(
          0,
          Math.round((nextRefundTotal - previousEligibleRefund) * 100) / 100,
        );

        const itemSnap = cancelledItemSnapshot!;
        const cancellationRecord: OrderItemCancellationRecord = {
          id: `cancel-${crypto.randomUUID().slice(0, 12)}`,
          targetType,
          ...(input.batchId ? { batchId: input.batchId } : {}),
          itemIndex: input.itemIndex,
          ...(itemSnap.lineId ? { lineId: itemSnap.lineId } : {}),
          menuItemId: itemSnap.menuItemId,
          name: itemSnap.name,
          quantity: itemSnap.quantity,
          unitPrice: itemSnap.unitPrice,
          itemTotalBeforeTax:
            Math.round(itemSnap.unitPrice * itemSnap.quantity * 100) / 100,
          reason,
          staffUid,
          staffRole,
          markedUnavailableAt: now,
          refundEligibleAmount: refundDelta,
          refundStatus:
            refundDelta > 0 ? "pending-manual-refund" : "none",
        };

        return {
          ...recalculated,
          itemCancellations: [
            ...(latestOrder.itemCancellations ?? []),
            cancellationRecord,
          ],
          updatedAt: now,
        };
      },
      db,
    );

    setFirestoreOrders((previousOrders) =>
      previousOrders.map((existingOrder) =>
        existingOrder.id === input.orderId ? savedOrder : existingOrder,
      ),
    );

    const lastCancellation =
      savedOrder.itemCancellations?.[
        savedOrder.itemCancellations.length - 1
      ];

    recordStaffHistoryEvent({
      dedupeKey: `item-unavailable-${input.orderId}-${lastCancellation?.id ?? now}`,
      category: "order",
      title: "Item Marked Unavailable",
      description: `${lastCancellation?.name ?? "Item"} in order ${input.orderId} marked unavailable (${reason}).`,
      entityId: input.orderId,
    });

    return true;
  }

  async function updateKitchenItemPrepStatus(
    input: UpdateKitchenItemPrepInput,
  ): Promise<boolean> {
    if (
      !user?.uid ||
      (role !== "admin" && role !== "staff" && role !== "kitchen")
    ) {
      throw new Error(
        "Only signed-in Kitchen, Staff, or Admin accounts can update item preparation status.",
      );
    }

    if (role === "kitchen" && input.prepStatus === "completed") {
      throw new Error(
        "Kitchen status stops at Served. Completed status is managed by Staff or Admin.",
      );
    }

    const currentOrder = orders.find((order) => order.id === input.orderId);
    if (!currentOrder || !currentOrder.ownerUid) {
      throw new Error("Order could not be found.");
    }

    const now = new Date().toISOString();
    const targetType = input.targetType ?? "original";

    const savedOrder = await updateFirestoreOrderTransaction(
      input.orderId,
      currentOrder.ownerUid,
      (latestOrder) => {
        if (
          latestOrder.status === "completed" ||
          latestOrder.status === "cancelled"
        ) {
          throw new Error(
            "Preparation status cannot be updated on completed or cancelled orders.",
          );
        }

        const nextAllowedPrepStep: Record<KitchenPrepStatus, KitchenPrepStatus | null> = {
          queued: "accepted",
          accepted: "preparing",
          preparing: "ready",
          ready: "served",
          served: "completed",
          completed: null,
        };

        if (targetType === "batch") {
          if (!input.batchId) {
            throw new Error("Batch ID is required.");
          }
          const updatedBatches = (latestOrder.additionalBatches ?? []).map(
            (batch) => {
              if (batch.id !== input.batchId) return batch;
              const targetEntry = batch.items[input.itemIndex];
              if (!targetEntry) {
                throw new Error("Target item no longer exists in this batch.");
              }
              const currentPrep: KitchenPrepStatus =
                targetEntry.prepStatus ?? "queued";
              if (nextAllowedPrepStep[currentPrep] !== input.prepStatus) {
                throw new Error(
                  `Step-by-step workflow: cannot change item from "${currentPrep}" to "${input.prepStatus}".`,
                );
              }
              const nextBatchItems = batch.items.map((entry, idx) =>
                idx === input.itemIndex
                  ? {
                      ...entry,
                      prepStatus: input.prepStatus,
                      prepUpdatedAt: now,
                    }
                  : entry,
              );
              const normalizedBatchStart: OrderStatus =
                batch.status === "payment-pending" ? "confirmed" : batch.status;
              const derivedBatchNext = deriveNextOrderStatusFromItemPrep(
                normalizedBatchStart,
                nextBatchItems,
                undefined,
                latestOrder.type,
                getItemById,
              );
              let nextBatchStatus = batch.status;
              if (
                derivedBatchNext === "accepted" ||
                derivedBatchNext === "preparing" ||
                derivedBatchNext === "ready" ||
                (derivedBatchNext === "served" && batch.paymentStatus === "paid")
              ) {
                nextBatchStatus = derivedBatchNext;
              }
              return {
                ...batch,
                status: nextBatchStatus,
                items: nextBatchItems,
                updatedAt: now,
              };
            },
          );
          const derivedOrderStatus = deriveNextOrderStatusFromItemPrep(
            latestOrder.status,
            latestOrder.items,
            updatedBatches,
            latestOrder.type,
            getItemById,
          );
          const nextOrderStatus =
            latestOrder.type === "takeaway" &&
            latestOrder.paymentStatus !== "paid"
              ? latestOrder.status
              : derivedOrderStatus;

          return {
            ...latestOrder,
            status: nextOrderStatus,
            additionalBatches: updatedBatches,
            updatedAt: now,
          };
        }

        const targetItem = latestOrder.items[input.itemIndex];
        if (!targetItem) {
          throw new Error("Target item no longer exists in this order.");
        }
        const currentPrep: KitchenPrepStatus =
          targetItem.prepStatus ?? "queued";
        if (nextAllowedPrepStep[currentPrep] !== input.prepStatus) {
          throw new Error(
            `Step-by-step workflow: cannot change item from "${currentPrep}" to "${input.prepStatus}".`,
          );
        }

        const updatedItems = latestOrder.items.map((entry, idx) =>
          idx === input.itemIndex
            ? {
                ...entry,
                prepStatus: input.prepStatus,
                prepUpdatedAt: now,
              }
            : entry,
        );

        const derivedOrderStatus = deriveNextOrderStatusFromItemPrep(
          latestOrder.status,
          updatedItems,
          latestOrder.additionalBatches,
          latestOrder.type,
          getItemById,
        );
        const nextOrderStatus =
          latestOrder.type === "takeaway" &&
          latestOrder.paymentStatus !== "paid"
            ? latestOrder.status
            : derivedOrderStatus;

        return {
          ...latestOrder,
          status: nextOrderStatus,
          items: updatedItems,
          updatedAt: now,
        };
      },
      db,
    );

    setFirestoreOrders((previousOrders) =>
      previousOrders.map((existingOrder) =>
        existingOrder.id === input.orderId ? savedOrder : existingOrder,
      ),
    );

    return true;
  }

  async function updateOrderPriority(
    orderId: string,
    priority: KitchenPriority,
  ): Promise<boolean> {
    if (
      !user?.uid ||
      (role !== "admin" && role !== "staff" && role !== "kitchen")
    ) {
      throw new Error(
        "Only signed-in Kitchen, Staff, or Admin accounts can change order priority.",
      );
    }

    const currentOrder = orders.find((order) => order.id === orderId);
    if (!currentOrder || !currentOrder.ownerUid) {
      throw new Error("Order could not be found.");
    }

    const now = new Date().toISOString();

    const savedOrder = await updateFirestoreOrderTransaction(
      orderId,
      currentOrder.ownerUid,
      (latestOrder) => {
        if (
          latestOrder.status === "completed" ||
          latestOrder.status === "cancelled"
        ) {
          throw new Error(
            "Priority cannot be updated on completed or cancelled orders.",
          );
        }

        return {
          ...latestOrder,
          priority,
          priorityUpdatedAt: now,
          updatedAt: now,
        };
      },
      db,
    );

    setFirestoreOrders((previousOrders) =>
      previousOrders.map((existingOrder) =>
        existingOrder.id === orderId ? savedOrder : existingOrder,
      ),
    );

    return true;
  }

  async function acknowledgeItemCancellation(
    input: AcknowledgeItemCancellationInput,
  ): Promise<boolean> {
    const isStaffRole = role === "admin" || role === "staff";
    const activeCustomerUid =
      customerAuth.currentUser?.uid ?? customerUid;

    if (!isStaffRole && !activeCustomerUid) {
      return false;
    }

    const targetOrder = orders.find((order) => order.id === input.orderId);
    if (!targetOrder || !targetOrder.ownerUid) {
      return false;
    }

    const targetDb = isStaffRole ? db : customerDb;
    const now = new Date().toISOString();
    const targetType = input.targetType ?? "original";

    const savedOrder = await updateFirestoreOrderTransaction(
      input.orderId,
      targetOrder.ownerUid,
      (latestOrder) => {
        if (
          latestOrder.status === "completed" ||
          latestOrder.status === "cancelled"
        ) {
          throw new Error("Completed or cancelled orders cannot be modified.");
        }

        let updatedItems = latestOrder.items;
        let updatedBatches = latestOrder.additionalBatches ?? [];
        let changed = false;

        if (targetType === "batch") {
          updatedBatches = updatedBatches.map((batch) => {
            if (batch.id !== input.batchId) return batch;
            const item = batch.items[input.itemIndex];
            if (!item || item.itemStatus !== "unavailable") {
              return batch;
            }
            changed = true;
            return {
              ...batch,
              items: batch.items.map((entry, idx) =>
                idx === input.itemIndex
                  ? {
                      ...entry,
                      itemStatus: "cancelled" as const,
                      customerAcknowledgedAt: now,
                      cancelledAt: now,
                    }
                  : entry,
              ),
              updatedAt: now,
            };
          });
        } else {
          const item = latestOrder.items[input.itemIndex];
          if (item && item.itemStatus === "unavailable") {
            changed = true;
            updatedItems = latestOrder.items.map((entry, idx) =>
              idx === input.itemIndex
                ? {
                    ...entry,
                    itemStatus: "cancelled" as const,
                    customerAcknowledgedAt: now,
                    cancelledAt: now,
                  }
                : entry,
            );
          }
        }

        if (!changed) {
          throw new Error("This item is no longer awaiting acknowledgement.");
        }

        const updatedCancellations = (latestOrder.itemCancellations ?? []).map(
          (record) =>
            record.targetType === targetType &&
            record.itemIndex === input.itemIndex &&
            (targetType !== "batch" || record.batchId === input.batchId) &&
            !record.customerAcknowledgedAt
              ? { ...record, customerAcknowledgedAt: now }
              : record,
        );

        let pendingCount = 0;
        for (const item of updatedItems) {
          if (item.itemStatus === "unavailable" && !item.customerAcknowledgedAt) {
            pendingCount += 1;
          }
        }
        for (const batch of updatedBatches) {
          if (batch.status === "cancelled") continue;
          for (const item of batch.items) {
            if (item.itemStatus === "unavailable" && !item.customerAcknowledgedAt) {
              pendingCount += 1;
            }
          }
        }

        return {
          ...latestOrder,
          items: updatedItems,
          additionalBatches: updatedBatches,
          itemCancellations: updatedCancellations,
          pendingItemActionCount: pendingCount,
          updatedAt: now,
        };
      },
      targetDb,
    );

    const updateState = (previousOrders: FirestoreOrder[]) =>
      previousOrders.map((existingOrder) =>
        existingOrder.id === input.orderId ? savedOrder : existingOrder,
      );

    if (isStaffRole) {
      setFirestoreOrders(updateState);
    } else {
      const nextExpiresAt = Date.now() + CUSTOMER_ORDER_SESSION_TTL_MS;
      setCustomerOrdersEnabled(true);
      setCustomerSessionExpiresAt(nextExpiresAt);
      setCustomerFirestoreOrders((previousOrders) => {
        const nextOrders = updateState(previousOrders);
        if (activeCustomerUid) {
          saveCustomerOrderSession(activeCustomerUid, nextOrders, nextExpiresAt);
        }
        return nextOrders;
      });
    }

    return true;
  }

  async function completeOrderForTableRelease(
    orderId: string,
  ): Promise<boolean> {
    if (role !== "staff" && role !== "admin") {
      return false;
    }

    const currentOrder = orders.find((order) => order.id === orderId);

    if (!currentOrder) {
      return false;
    }

    if (
      currentOrder.status === "completed" ||
      currentOrder.status === "cancelled"
    ) {
      return true;
    }

    const ownerUid = (
      currentOrder as Order & { ownerUid?: string }
    ).ownerUid;

    if (!ownerUid) {
      const isLegacyLocalOrder = legacyOrders.some(
        (legacy) => legacy.id === orderId,
      );
      if (!isLegacyLocalOrder) {
        return false;
      }
      const now = new Date().toISOString();
      updateLegacyOrders((previous) =>
        previous.map((existing) =>
          existing.id === orderId
            ? {
                ...existing,
                paymentStatus: "paid" as const,
                status: "completed" as const,
                additionalBatches: (existing.additionalBatches ?? []).map(
                  (batch) =>
                    batch.status === "cancelled"
                      ? batch
                      : {
                          ...batch,
                          paymentStatus: "paid" as const,
                          status: "served" as const,
                          updatedAt: now,
                        },
                ),
                updatedAt: now,
              }
            : existing,
        ),
      );
      if (currentOrder.type === "dine-in" && currentOrder.tableId) {
        try {
          completeTableOrder(currentOrder.tableId, currentOrder.id);
        } catch (error) {
          console.error(
            "Smart Cafe: Moving legacy table to cleaning failed:",
            error,
          );
        }
      }
      return true;
    }

    const now = new Date().toISOString();

    try {
      const savedOrder = await updateFirestoreOrderTransaction(
        orderId,
        ownerUid,
        (latestOrder) => {
          if (
            latestOrder.status === "completed" ||
            latestOrder.status === "cancelled"
          ) {
            return latestOrder;
          }

          const updatedBatches = (latestOrder.additionalBatches ?? []).map(
            (batch) =>
              batch.status === "cancelled"
                ? batch
                : {
                    ...batch,
                    paymentStatus: "paid" as const,
                    status: "served" as const,
                    updatedAt: now,
                  },
          );

          const eligibleAdditionalSubtotal = updatedBatches
            .filter(
              (batch) =>
                batch.paymentStatus === "paid" &&
                batch.status !== "cancelled",
            )
            .reduce((total, batch) => total + batch.subtotal, 0);

          return {
            ...latestOrder,
            paymentStatus: "paid" as const,
            status: "completed" as const,
            additionalBatches: updatedBatches,
            luckyDrawEligibleSubtotal:
              latestOrder.subtotal + eligibleAdditionalSubtotal,
            updatedAt: now,
          };
        },
      );

      setFirestoreOrders((previousOrders) =>
        previousOrders.map((existingOrder) =>
          existingOrder.id === orderId ? savedOrder : existingOrder,
        ),
      );

      recordStaffHistoryEvent({
        dedupeKey: `order-completed-table-release-${orderId}-${now}`,
        category: "order",
        title: "Order Completed for Table Release",
        description: `Order ${orderId} was completed so its table could be made available.`,
        entityId: orderId,
      });

      try {
        cleanupGamingForOrder(savedOrder);
      } catch (error) {
        console.error("Smart Cafe: Gaming cleanup failed:", error);
      }

      try {
        notifyOrderLifecycle(savedOrder, "completed");
      } catch (error) {
        console.error("Smart Cafe: Queue cleanup failed:", error);
      }

      if (savedOrder.reservationId) {
        try {
          completeReservationForOrder(savedOrder.reservationId, savedOrder.id);
        } catch (error) {
          console.error("Smart Cafe: Reservation cleanup failed:", error);
        }
      }

      if (savedOrder.type === "dine-in" && savedOrder.tableId) {
        try {
          completeTableOrder(savedOrder.tableId, savedOrder.id);
        } catch (error) {
          console.error(
            "Smart Cafe: Moving table to cleaning failed:",
            error,
          );
        }
      }

      if (savedOrder.type === "room-service" && savedOrder.roomId) {
        void releaseLodgeRoomOrder(savedOrder.roomId, savedOrder.id, db).catch(
          (roomReleaseErr) => {
            console.error("Smart Cafe: Room QR release failed:", roomReleaseErr);
          },
        );
      }

      return true;
    } catch (error) {
      console.error(
        "Smart Cafe: Failed to complete order for table release:",
        error,
      );
      return false;
    }
  }

  async function modifyRunningOrderItem(
    input: ModifyRunningOrderItemInput,
  ): Promise<boolean> {
    if (role !== "staff" && role !== "admin") {
      throw new Error("Only staff or admin accounts can edit order items.");
    }

    const targetOrder = orders.find((order) => order.id === input.orderId);
    if (!targetOrder) {
      throw new Error(`Order #${input.orderId} was not found.`);
    }

    if (
      targetOrder.status === "completed" ||
      targetOrder.status === "cancelled"
    ) {
      throw new Error("Completed or cancelled orders cannot be edited.");
    }

    const nextQty = Math.max(0, Math.floor(Number(input.quantity) || 0));
    const now = new Date().toISOString();
    const targetType = input.targetType ?? "original";

    const applyEditTransform = (latestOrder: Order) => {
      if (
        latestOrder.status === "completed" ||
        latestOrder.status === "cancelled"
      ) {
        throw new Error("Completed or cancelled orders cannot be edited.");
      }

      let editedItemName = "";
      let prevQty = 0;
      let prevUnitPrice = 0;
      let resolvedNextPrice = 0;
      let updatedItems = [...(latestOrder.items ?? [])];
      let updatedBatches = [...(latestOrder.additionalBatches ?? [])];

      if (targetType === "batch") {
        if (!input.batchId) {
          throw new Error("Batch ID is required.");
        }
        let foundBatch = false;
        updatedBatches = updatedBatches.map((batch) => {
          if (batch.id !== input.batchId) return batch;
          foundBatch = true;
          const targetItem = batch.items[input.itemIndex];
          if (!targetItem) {
            throw new Error("Target item no longer exists in this batch.");
          }
          editedItemName = targetItem.name;
          prevQty = targetItem.quantity;
          prevUnitPrice = targetItem.unitPrice;
          resolvedNextPrice =
            input.unitPrice !== undefined &&
            Number.isFinite(input.unitPrice) &&
            input.unitPrice >= 0
              ? Math.round(input.unitPrice * 100) / 100
              : targetItem.unitPrice;

          let nextBatchItems: OrderItem[];
          if (nextQty <= 0) {
            nextBatchItems = batch.items.filter(
              (_, idx) => idx !== input.itemIndex,
            );
          } else {
            const trimmedNote = input.specialInstructions?.trim();
            nextBatchItems = batch.items.map((entry, idx) => {
              if (idx !== input.itemIndex) return entry;
              const updatedEntry: OrderItem = {
                ...entry,
                quantity: nextQty,
                unitPrice: resolvedNextPrice,
              };
              if (trimmedNote) {
                updatedEntry.specialInstructions = trimmedNote;
              } else {
                delete updatedEntry.specialInstructions;
              }
              return updatedEntry;
            });
          }

          const hasActiveInBatch = nextBatchItems.some(
            (i) => i.itemStatus !== "unavailable" && i.itemStatus !== "cancelled",
          );

          return {
            ...batch,
            items: nextBatchItems,
            status: hasActiveInBatch ? batch.status : ("cancelled" as const),
            updatedAt: now,
          };
        });

        if (!foundBatch) {
          throw new Error("Target KOT batch was not found.");
        }
      } else {
        const targetItem = updatedItems[input.itemIndex];
        if (!targetItem) {
          throw new Error("Target item no longer exists in this order.");
        }
        editedItemName = targetItem.name;
        prevQty = targetItem.quantity;
        prevUnitPrice = targetItem.unitPrice;
        resolvedNextPrice =
          input.unitPrice !== undefined &&
          Number.isFinite(input.unitPrice) &&
          input.unitPrice >= 0
            ? Math.round(input.unitPrice * 100) / 100
            : targetItem.unitPrice;

        if (nextQty <= 0) {
          updatedItems = updatedItems.filter(
            (_, idx) => idx !== input.itemIndex,
          );
        } else {
          const trimmedNote = input.specialInstructions?.trim();
          updatedItems = updatedItems.map((entry, idx) => {
            if (idx !== input.itemIndex) return entry;
            const updatedEntry: OrderItem = {
              ...entry,
              quantity: nextQty,
              unitPrice: resolvedNextPrice,
            };
            if (trimmedNote) {
              updatedEntry.specialInstructions = trimmedNote;
            } else {
              delete updatedEntry.specialInstructions;
            }
            return updatedEntry;
          });
        }
      }

      const anyRemainingActive =
        updatedItems.some(
          (i) => i.itemStatus !== "unavailable" && i.itemStatus !== "cancelled",
        ) ||
        updatedBatches.some(
          (b) =>
            b.status !== "cancelled" &&
            b.items.some(
              (i) =>
                i.itemStatus !== "unavailable" && i.itemStatus !== "cancelled",
            ),
        );

      const resolvedStaffName =
        input.staffName?.trim() ||
        user?.email?.trim() ||
        "Staff";
      const nextEditEntry = {
        id: `EDIT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        itemName: editedItemName,
        action: nextQty <= 0 ? ("removed" as const) : ("edited" as const),
        previousQty: prevQty,
        newQty: nextQty,
        previousUnitPrice: prevUnitPrice,
        newUnitPrice: nextQty <= 0 ? prevUnitPrice : resolvedNextPrice,
        reason:
          input.adminVerification?.reason?.trim() ||
          input.specialInstructions?.trim() ||
          "Running order edit",
        staffName: resolvedStaffName,
        actorUid: user?.uid || "staff",
        ...(user?.email ? { actorEmail: user.email } : {}),
        verifiedByAdmin: Boolean(
          input.adminVerification?.verifiedByAdmin ?? role === "admin",
        ),
        ...(input.adminVerification?.adminVerifierLabel
          ? { adminVerifierLabel: input.adminVerification.adminVerifierLabel }
          : {}),
        editedAt: now,
      };

      const recalculated = recalculateOrderFinancials({
        ...latestOrder,
        items: updatedItems,
        additionalBatches: updatedBatches,
        editHistory: [...(latestOrder.editHistory ?? []), nextEditEntry],
        status: anyRemainingActive ? latestOrder.status : ("cancelled" as const),
        ...(!anyRemainingActive && latestOrder.paymentStatus !== "paid"
          ? { paymentStatus: "cancelled" as const }
          : {}),
        updatedAt: now,
      });

      return { recalculated, editedItemName, anyRemainingActive };
    };

    const ownerUid = targetOrder.ownerUid;
    let savedOrder: Order;
    let editedName = "";
    let stillHasItems = true;

    if (!ownerUid) {
      const outcome = applyEditTransform(targetOrder);
      savedOrder = outcome.recalculated;
      editedName = outcome.editedItemName;
      stillHasItems = outcome.anyRemainingActive;
      updateLegacyOrders((prev) =>
        prev.map((o) => (o.id === input.orderId ? savedOrder : o)),
      );
    } else {
      let capturedName = "";
      let capturedActive = true;
      const persisted = await updateFirestoreOrderTransaction(
        input.orderId,
        ownerUid,
        (latestOrder) => {
          const outcome = applyEditTransform(latestOrder);
          capturedName = outcome.editedItemName;
          capturedActive = outcome.anyRemainingActive;
          const { ownerUid: _omitOwner, ...rest } =
            outcome.recalculated as FirestoreOrder;
          void _omitOwner;
          return {
            ...rest,
            ownerUid: latestOrder.ownerUid,
          } as FirestoreOrder;
        },
        db,
      );
      savedOrder = persisted;
      editedName = capturedName;
      stillHasItems = capturedActive;
      setFirestoreOrders((prev) =>
        prev.map((o) => (o.id === input.orderId ? persisted : o)),
      );
    }

    if (!stillHasItems && savedOrder.type === "dine-in" && savedOrder.tableId) {
      try {
        cancelTableOrder(savedOrder.tableId, savedOrder.id);
      } catch (err) {
        console.error(
          "Smart Cafe: Table cleanup after removing all items failed:",
          err,
        );
      }
    }

    recordStaffHistoryEvent({
      dedupeKey: `order-item-edit-${savedOrder.id}-${now}`,
      category: "order",
      title: nextQty <= 0 ? "Order Item Removed" : "Order Item Updated",
      description:
        nextQty <= 0
          ? `Removed "${editedName}" from Order #${savedOrder.id}.`
          : `Updated "${editedName}" (Qty ${nextQty}) on Order #${savedOrder.id}.`,
      entityId: savedOrder.id,
    });

    return true;
  }

  async function processOrderReturnReversal(
    input: ProcessOrderReturnInput,
  ): Promise<ProcessOrderReturnResult> {
    if (role !== "staff" && role !== "admin") {
      throw new Error(
        "Only staff or admin accounts can process order reversals.",
      );
    }

    if (!user?.uid || user.uid.startsWith("local-")) {
      throw new Error(
        "A signed-in Staff or Admin Firebase account is required to reverse orders.",
      );
    }

    const reason = input.reason.trim();
    if (!reason) {
      throw new Error("Please enter a reason for the return / reversal.");
    }

    const currentOrder = orders.find((order) => order.id === input.orderId);
    if (!currentOrder) {
      throw new Error(`Order #${input.orderId} was not found.`);
    }

    if (currentOrder.status === "cancelled") {
      throw new Error(`Order #${currentOrder.id} is already cancelled.`);
    }

    if (
      input.scope === "item" &&
      (!input.selectedItems || input.selectedItems.length === 0)
    ) {
      throw new Error(
        "Select at least one product to reverse, or choose Full Order Reversal.",
      );
    }

    const now = new Date().toISOString();
    const staffUid = user.uid;
    const staffRole: "admin" | "staff" = role === "admin" ? "admin" : "staff";
    const ownerUid = currentOrder.ownerUid;

    const applyReversalTransform = (latestOrder: Order) => {
      if (latestOrder.status === "cancelled") {
        throw new Error(`Order #${latestOrder.id} is already cancelled.`);
      }

      const preActiveTotal =
        (latestOrder.items ?? [])
          .filter(
            (i) => i.itemStatus !== "unavailable" && i.itemStatus !== "cancelled",
          )
          .reduce((s, i) => s + i.unitPrice * i.quantity, 0) +
        (latestOrder.additionalBatches ?? [])
          .filter((b) => b.status !== "cancelled")
          .reduce(
            (bs, b) =>
              bs +
              b.items
                .filter(
                  (i) =>
                    i.itemStatus !== "unavailable" &&
                    i.itemStatus !== "cancelled",
                )
                .reduce((s, i) => s + i.unitPrice * i.quantity, 0),
            0,
          );

      const newCancellationRecords: OrderItemCancellationRecord[] = [];
      const returnedItemsSummary: Array<{
        menuItemId: string;
        name: string;
        quantity: number;
      }> = [];

      const reverseLineList = (
        list: OrderItem[],
        targetType: "original" | "batch",
        batchId?: string,
        itemSelections?: Map<number, number>,
      ): OrderItem[] => {
        const nextList: OrderItem[] = [];
        list.forEach((item, idx) => {
          const isAlreadyOut =
            item.itemStatus === "unavailable" || item.itemStatus === "cancelled";

          if (isAlreadyOut) {
            nextList.push(item);
            return;
          }

          const shouldReverseAll = input.scope === "full-order";
          const requestedQty = itemSelections?.get(idx) ?? 0;
          const qtyToReverse = shouldReverseAll
            ? item.quantity
            : Math.min(item.quantity, Math.max(0, Math.floor(requestedQty)));

          if (qtyToReverse <= 0) {
            nextList.push(item);
            return;
          }

          returnedItemsSummary.push({
            menuItemId: item.menuItemId,
            name: item.name,
            quantity: qtyToReverse,
          });

          const preTaxAmount =
            Math.round(item.unitPrice * qtyToReverse * 100) / 100;
          const gstMult = 1 + (Math.max(0, Number(latestOrder.gstRate) || 0) / 100);
          const withTaxAmount = Math.round(preTaxAmount * gstMult * 100) / 100;

          const cancellationRecord: OrderItemCancellationRecord = {
            id: `REV-${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`,
            targetType,
            ...(batchId ? { batchId } : {}),
            itemIndex: idx,
            ...(item.lineId ? { lineId: item.lineId } : {}),
            menuItemId: item.menuItemId,
            name: item.name,
            quantity: qtyToReverse,
            unitPrice: item.unitPrice,
            itemTotalBeforeTax: preTaxAmount,
            reason,
            staffUid,
            staffRole,
            markedUnavailableAt: now,
            customerAcknowledgedAt: now,
            refundEligibleAmount: withTaxAmount,
            refundStatus: "none",
          };
          newCancellationRecords.push(cancellationRecord);

          const cancelledEntry: OrderItem = {
            ...item,
            ...(qtyToReverse < item.quantity
              ? { lineId: crypto.randomUUID().slice(0, 12) }
              : {}),
            quantity: qtyToReverse,
            itemStatus: "cancelled",
            cancellationReason: reason,
            cancelledByUid: staffUid,
            cancelledByRole: staffRole,
            cancelledAt: now,
            customerAcknowledgedAt: now,
          };

          if (qtyToReverse < item.quantity) {
            nextList.push({
              ...item,
              quantity: item.quantity - qtyToReverse,
            });
          }
          nextList.push(cancelledEntry);
        });
        return nextList;
      };

      const origSelections = new Map<number, number>();
      const batchSelections = new Map<string, Map<number, number>>();
      for (const sel of input.selectedItems ?? []) {
        const qty = sel.returnQuantity ?? Number.MAX_SAFE_INTEGER;
        if (sel.targetType === "batch" && sel.batchId) {
          const map = batchSelections.get(sel.batchId) ?? new Map<number, number>();
          map.set(sel.itemIndex, qty);
          batchSelections.set(sel.batchId, map);
        } else {
          origSelections.set(sel.itemIndex, qty);
        }
      }

      const updatedItems = reverseLineList(
        latestOrder.items ?? [],
        "original",
        undefined,
        origSelections,
      );

      const updatedBatches = (latestOrder.additionalBatches ?? []).map((batch) => {
        if (batch.status === "cancelled") return batch;
        const map = batchSelections.get(batch.id);
        if (input.scope !== "full-order" && (!map || map.size === 0)) {
          return batch;
        }
        const nextBatchItems = reverseLineList(
          batch.items,
          "batch",
          batch.id,
          map,
        );
        const remainingActiveInBatch = nextBatchItems.some(
          (entry) =>
            entry.itemStatus !== "unavailable" &&
            entry.itemStatus !== "cancelled",
        );
        return {
          ...batch,
          items: nextBatchItems,
          status:
            !remainingActiveInBatch || input.scope === "full-order"
              ? ("cancelled" as const)
              : batch.status,
          updatedAt: now,
        };
      });

      if (returnedItemsSummary.length === 0) {
        throw new Error("No active products selected for reversal.");
      }

      const anyRemainingActive =
        updatedItems.some(
          (i) => i.itemStatus !== "unavailable" && i.itemStatus !== "cancelled",
        ) ||
        updatedBatches.some(
          (b) =>
            b.status !== "cancelled" &&
            b.items.some(
              (i) =>
                i.itemStatus !== "unavailable" && i.itemStatus !== "cancelled",
            ),
        );

      const effectiveScope: "full-order" | "item" =
        input.scope === "full-order" || !anyRemainingActive
          ? "full-order"
          : "item";

      const recalculated = recalculateOrderFinancials({
        ...latestOrder,
        items: updatedItems,
        additionalBatches: updatedBatches,
      });

      const postActiveTotal =
        (recalculated.items ?? [])
          .filter(
            (i) => i.itemStatus !== "unavailable" && i.itemStatus !== "cancelled",
          )
          .reduce((s, i) => s + i.unitPrice * i.quantity, 0) +
        (recalculated.additionalBatches ?? [])
          .filter((b) => b.status !== "cancelled")
          .reduce(
            (bs, b) =>
              bs +
              b.items
                .filter(
                  (i) =>
                    i.itemStatus !== "unavailable" &&
                    i.itemStatus !== "cancelled",
                )
                .reduce((s, i) => s + i.unitPrice * i.quantity, 0),
            0,
          );

      const gstFactor = 1 + (Math.max(0, Number(latestOrder.gstRate) || 0) / 100);
      const cancelledAmountWithTax = Math.max(
        0,
        Math.round((preActiveTotal - postActiveTotal) * gstFactor * 100) / 100,
      );

      const collectedTotal = (() => {
        const explicitCollected = Number(latestOrder.collectedAmount ?? 0);
        if (explicitCollected > 0) return explicitCollected;
        let sum = latestOrder.paymentStatus === "paid" ? latestOrder.totalAmount : 0;
        for (const b of latestOrder.additionalBatches ?? []) {
          if (b.status !== "cancelled" && b.paymentStatus === "paid") {
            sum += b.totalAmount;
          }
        }
        return Math.round(sum * 100) / 100;
      })();

      const alreadyRefunded = Math.round(Number(latestOrder.refundedAmount ?? 0) * 100) / 100;
      const maxRemainingRefundable = Math.max(
        0,
        Math.round((collectedTotal - alreadyRefunded) * 100) / 100,
      );
      const actualRefundAmount = Math.min(
        maxRemainingRefundable,
        cancelledAmountWithTax,
      );

      const nextStatus: OrderStatus =
        effectiveScope === "full-order" ? "cancelled" : latestOrder.status;

      return {
        updatedOrder: {
          ...recalculated,
          status: nextStatus,
          ...(effectiveScope === "full-order" && collectedTotal === 0
            ? { paymentStatus: "cancelled" as const }
            : {}),
          itemCancellations: [
            ...(latestOrder.itemCancellations ?? []),
            ...newCancellationRecords,
          ],
          orderNotes: input.notes?.trim()
            ? `${latestOrder.orderNotes ? `${latestOrder.orderNotes} · ` : ""}Reversal: ${reason} (${input.notes.trim()})`
            : `${latestOrder.orderNotes ? `${latestOrder.orderNotes} · ` : ""}Reversal: ${reason}`,
          updatedAt: now,
        } as Order,
        effectiveScope,
        cancelledAmountWithTax,
        actualRefundAmount,
        cancellationRecordIds: newCancellationRecords.map((r) => r.id),
        returnedItemsSummary,
        nextStatus,
      };
    };

    let savedOrder: Order;
    let outcome: ReturnType<typeof applyReversalTransform>;

    if (!ownerUid) {
      const isLegacyLocalOrder = legacyOrders.some(
        (legacy) => legacy.id === input.orderId,
      );
      if (!isLegacyLocalOrder) {
        throw new Error(
          "This order has no Firebase owner and cannot be reversed.",
        );
      }
      outcome = applyReversalTransform(currentOrder);
      const nextOrder: Order = {
        ...outcome.updatedOrder,
        ...(outcome.actualRefundAmount > 0
          ? {
              refundedAmount:
                Math.round(
                  ((Number(currentOrder.refundedAmount ?? 0) || 0) +
                    outcome.actualRefundAmount) *
                    100,
                ) / 100,
              ...(outcome.effectiveScope === "full-order"
                ? { paymentStatus: "refunded" as const }
                : {}),
            }
          : {}),
      };
      updateLegacyOrders((prev) =>
        prev.map((o) => (o.id === input.orderId ? nextOrder : o)),
      );
      savedOrder = nextOrder;
    } else {
      let computedOutcome!: ReturnType<typeof applyReversalTransform>;
      const persisted = await updateFirestoreOrderTransaction(
        input.orderId,
        ownerUid,
        (latestOrder) => {
          computedOutcome = applyReversalTransform(latestOrder);
          const { ownerUid: _omitOwner, ...rest } = computedOutcome.updatedOrder;
          void _omitOwner;
          return {
            ...rest,
            ownerUid: latestOrder.ownerUid,
          } as FirestoreOrder;
        },
        db,
      );
      outcome = computedOutcome;
      savedOrder = persisted;
      setFirestoreOrders((prev) =>
        prev.map((o) => (o.id === input.orderId ? persisted : o)),
      );
    }

    let createdRefundId: string | undefined;
    const resolvedReversalStaff =
      input.staffName?.trim() ||
      user?.email?.trim() ||
      "Staff";
    const reversalNoteWithStaff = [
      `Staff: ${resolvedReversalStaff}`,
      input.notes?.trim() || "",
    ]
      .filter(Boolean)
      .join(" | ");

    if (outcome.actualRefundAmount > 0) {
      const createdRefund = await createManualRefundRequestInFirestore(
        {
          orderId: savedOrder.id,
          scope: outcome.effectiveScope,
          cancellationRecordIds: outcome.cancellationRecordIds,
          customerName: savedOrder.customer?.name || "Guest",
          originalPaymentReference: savedOrder.paymentReference,
          refundMethod: input.refundMethod,
          amount: outcome.actualRefundAmount,
          reason,
          notes: reversalNoteWithStaff,
          actorUid: staffUid,
          actorEmail: user.email ?? undefined,
        },
        db,
      );

      if (ownerUid) {
        await completeManualRefundInFirestore(
          {
            refundId: createdRefund.id,
            payoutReference: input.payoutReference?.trim() || undefined,
            notes: reversalNoteWithStaff,
            actorUid: staffUid,
            actorEmail: user.email ?? undefined,
          },
          db,
        );
      }
      createdRefundId = createdRefund.id;
    }

    if (outcome.nextStatus === "cancelled") {
      try {
        cleanupGamingForOrder(savedOrder);
      } catch (err) {
        console.error("Smart Cafe: Gaming cleanup failed:", err);
      }
      try {
        notifyOrderLifecycle(savedOrder, "cancelled");
      } catch (err) {
        console.error("Smart Cafe: Queue cleanup failed:", err);
      }
      if (savedOrder.type === "dine-in" && savedOrder.tableId) {
        try {
          cancelTableOrder(savedOrder.tableId, savedOrder.id);
        } catch (err) {
          console.error("Smart Cafe: Table cleanup on reversal failed:", err);
        }
      }
      if (savedOrder.type === "room-service" && savedOrder.roomId) {
        void releaseLodgeRoomOrder(savedOrder.roomId, savedOrder.id, db).catch(
          (roomReleaseErr) => {
            console.error("Smart Cafe: Room release on reversal failed:", roomReleaseErr);
          },
        );
      }
    }

    recordStaffHistoryEvent({
      dedupeKey: `order-reversal-${savedOrder.id}-${now}`,
      category: "order",
      title:
        outcome.effectiveScope === "full-order"
          ? "Order Reversed & Cancelled"
          : "Product Return / Partial Reversal",
      description: `By ${resolvedReversalStaff} · Order #${savedOrder.id}: ${outcome.returnedItemsSummary
        .map((i) => `${i.name} × ${i.quantity}`)
        .join(", ")} reversed (${reason})${
        outcome.actualRefundAmount > 0
          ? ` · Refunded ₹${outcome.actualRefundAmount.toFixed(2)}`
          : ""
      }.`,
      entityId: savedOrder.id,
    });

    return {
      orderId: savedOrder.id,
      scope: outcome.effectiveScope,
      cancelledAmount: outcome.cancelledAmountWithTax,
      refundAmount: outcome.actualRefundAmount,
      refundId: createdRefundId,
      cancelledOrderStatus: outcome.nextStatus,
      returnedItems: outcome.returnedItemsSummary,
    };
  }

  async function verifyRoomServiceCall(
    orderId: string,
    approved: boolean,
  ): Promise<boolean> {
    if (role !== "staff" && role !== "admin") {
      return false;
    }

    const currentOrder = orders.find((order) => order.id === orderId);
    if (!currentOrder || currentOrder.type !== "room-service") {
      return false;
    }

    const now = new Date().toISOString();
    const nextStatus: OrderStatus = approved ? "confirmed" : "cancelled";
    const verifierUid = user?.uid || "staff";
    const verifierEmail = user?.email || undefined;

    if (!currentOrder.ownerUid || !db) {
      updateLegacyOrders((previous) =>
        previous.map((existing) =>
          existing.id === orderId
            ? {
                ...existing,
                roomCallVerified: approved,
                roomCallVerifiedByUid: verifierUid,
                ...(verifierEmail ? { roomCallVerifiedByEmail: verifierEmail } : {}),
                roomCallVerifiedAt: now,
                status: nextStatus,
                updatedAt: now,
              }
            : existing,
        ),
      );
      return true;
    }

    try {
      const saved = await updateFirestoreOrderTransaction(
        orderId,
        currentOrder.ownerUid,
        (latest) => ({
          ...latest,
          roomCallVerified: approved,
          roomCallVerifiedByUid: verifierUid,
          ...(verifierEmail ? { roomCallVerifiedByEmail: verifierEmail } : {}),
          roomCallVerifiedAt: now,
          status: nextStatus,
          ...(approved ? {} : { cancellationReason: "Room call verification failed / declined" }),
          updatedAt: now,
        }),
        db,
      );

      setFirestoreOrders((prev) =>
        prev.map((entry) => (entry.id === orderId ? saved : entry)),
      );

      recordStaffHistoryEvent({
        dedupeKey: `room-verify-${orderId}-${approved ? "ok" : "reject"}-${now}`,
        category: "order",
        title: approved
          ? "Room Service Call Verified"
          : "Room Service Order Rejected",
        description: `${saved.roomServiceName || "Partner Room"} · Order #${saved.id}${
          approved ? " confirmed to Kitchen" : " declined during call verification"
        }.`,
        entityId: saved.id,
      });

      if (!approved && saved.roomId) {
        void releaseLodgeRoomOrder(saved.roomId, saved.id, db).catch(
          (roomReleaseErr) => {
            console.error(
              "Smart Cafe: Room release after declined call failed:",
              roomReleaseErr,
            );
          },
        );
      }

      return true;
    } catch (error) {
      console.error("Room service call verification failed:", error);
      return false;
    }
  }

  async function dispatchRoomServiceOrder(
    orderId: string,
    runnerName: string,
    markDelivered = false,
  ): Promise<boolean> {
    if (role !== "staff" && role !== "admin") {
      return false;
    }

    const currentOrder = orders.find((order) => order.id === orderId);
    if (!currentOrder || currentOrder.type !== "room-service") {
      return false;
    }

    const now = new Date().toISOString();
    const resolvedRunner = runnerName.trim() || currentOrder.roomRunnerName || "Room Runner";
    const nextDeliveryStatus = markDelivered ? "delivered" : "dispatched";

    if (!currentOrder.ownerUid || !db) {
      updateLegacyOrders((previous) =>
        previous.map((existing) =>
          existing.id === orderId
            ? {
                ...existing,
                roomDeliveryStatus: nextDeliveryStatus,
                roomRunnerName: resolvedRunner,
                ...(markDelivered
                  ? { roomDeliveredAt: now, status: "served" as OrderStatus }
                  : { roomDispatchedAt: now }),
                updatedAt: now,
              }
            : existing,
        ),
      );
      return true;
    }

    try {
      const saved = await updateFirestoreOrderTransaction(
        orderId,
        currentOrder.ownerUid,
        (latest) => ({
          ...latest,
          roomDeliveryStatus: nextDeliveryStatus,
          roomRunnerName: resolvedRunner,
          ...(markDelivered
            ? {
                roomDeliveredAt: now,
                status:
                  latest.status !== "completed" && latest.status !== "cancelled"
                    ? ("served" as OrderStatus)
                    : latest.status,
              }
            : { roomDispatchedAt: now }),
          updatedAt: now,
        }),
        db,
      );

      setFirestoreOrders((prev) =>
        prev.map((entry) => (entry.id === orderId ? saved : entry)),
      );

      recordStaffHistoryEvent({
        dedupeKey: `room-dispatch-${orderId}-${nextDeliveryStatus}-${now}`,
        category: "order",
        title: markDelivered
          ? "Room Order Delivered"
          : "Out for Room Delivery",
        description: `${saved.roomServiceName || "Partner Room"} · Order #${saved.id} (${resolvedRunner}).`,
        entityId: saved.id,
      });

      return true;
    } catch (error) {
      console.error("Room service dispatch failed:", error);
      return false;
    }
  }

  // ==========================================================
  // PROVIDER VALUE
  // ==========================================================

  const value: OrderContextType = {
    orders,
    ordersLoaded,
    createOrder,
    addItemsToOrder,
    getOrderById,
    getCustomerOrders,
    updateOrderStatus,
    updateAdditionalBatchStatus,
    markOrderItemUnavailable,
    updateKitchenItemPrepStatus,
    updateOrderPriority,
    acknowledgeItemCancellation,
    cancelOrder,
    submitPaymentReference,
    confirmPayment,
    confirmSplitPayment,
    markPaymentFailed,
    confirmAdditionalPayment,
    completeOrderForTableRelease,
    modifyRunningOrderItem,
    processOrderReturnReversal,
    verifyRoomServiceCall,
    dispatchRoomServiceOrder,
  };

  return (
    <OrderContext.Provider value={value}>
      {children}
    </OrderContext.Provider>
  );
}

// ============================================================
// ORDER CONTEXT HOOK
// ============================================================

export function useOrder(): OrderContextType {
  const context = useContext(OrderContext);

  if (!context) {
    throw new Error(
      "useOrder must be used inside an OrderProvider.",
    );
  }

  return context;
}