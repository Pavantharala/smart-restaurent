
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  runTransaction,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";

import { db } from "../firebase";
import type {
  Order,
  OrderItem,
  OrderStatus,
} from "../types/Order";

const ORDERS_COLLECTION = "orders";

// Only newly created Firebase-owned orders belong in this collection.
// Historical orders without ownerUid remain legacy records.
export type FirestoreOrder = Order & {
  ownerUid: string;
};

// Remove undefined values because Firestore does not accept them.
// Also avoid storing large Base64 images in order documents.
function cleanOrderItem(item: OrderItem): OrderItem {
  const { image, ...itemWithoutImage } = item;

  return {
    ...itemWithoutImage,
    ...(image && !image.startsWith("data:") ? { image } : {}),
  };
}

function removeUndefined(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(removeUndefined);
  }

  if (value && typeof value === "object") {
    const cleaned: Record<string, unknown> = {};

    for (const [key, child] of Object.entries(value)) {
      if (child !== undefined) {
        cleaned[key] = removeUndefined(child);
      }
    }

    return cleaned;
  }

  return value;
}

function prepareOrder(order: FirestoreOrder): FirestoreOrder {
  if (!order.ownerUid || !order.id) {
    throw new Error("Order ID and Firebase owner UID are required.");
  }

  const prepared = {
    ...order,
    items: order.items.map(cleanOrderItem),
    additionalItems: (order.additionalItems ?? []).map(cleanOrderItem),
    additionalBatches: (order.additionalBatches ?? []).map((batch) => ({
      ...batch,
      items: batch.items.map(cleanOrderItem),
    })),
  };

  const cleaned = removeUndefined(prepared) as FirestoreOrder;

  // Leave room below Firestore's 1 MiB document limit.
  const documentSize = new TextEncoder().encode(
    JSON.stringify(cleaned),
  ).length;

  if (documentSize > 850 * 1024) {
    throw new Error(
      "This order is too large to save. Please reduce its data and try again.",
    );
  }

  return cleaned;
}

// Create only. Never overwrite an existing order with the same ID.
export async function createFirestoreOrder(
  order: FirestoreOrder,
): Promise<void> {
  const prepared = prepareOrder(order);
  const orderRef = doc(db, ORDERS_COLLECTION, prepared.id);

  await runTransaction(db, async (transaction) => {
    const existingOrder = await transaction.get(orderRef);

    if (existingOrder.exists()) {
      throw new Error("This order ID already exists.");
    }

    transaction.set(orderRef, prepared);
  });
}

// Update an existing order without changing its original ID or owner.
export async function updateFirestoreOrder(
  order: FirestoreOrder,
): Promise<void> {
  const prepared = prepareOrder(order);
  const orderRef = doc(db, ORDERS_COLLECTION, prepared.id);

  const { id, ownerUid, ...orderFields } = prepared;

  const existingOrder = await getDoc(orderRef);

  if (!existingOrder.exists()) {
    throw new Error("The order does not exist in Firestore.");
  }

  if (existingOrder.data().ownerUid !== ownerUid) {
    throw new Error("The order owner does not match.");
  }

  await updateDoc(orderRef, orderFields);
}

// Kitchen can update only the main order status and timestamp.
// Payment, customer, item and pricing fields are never written here.
export async function updateFirestoreOrderStatus(
  orderId: string,
  ownerUid: string,
  status: OrderStatus,
  updatedAt: string,
): Promise<void> {
  const orderRef = doc(db, ORDERS_COLLECTION, orderId);
  const existingOrder = await getDoc(orderRef);

  if (!existingOrder.exists()) {
    throw new Error("The order does not exist in Firestore.");
  }

  if (existingOrder.data().ownerUid !== ownerUid) {
    throw new Error("The order owner does not match.");
  }

  await updateDoc(orderRef, {
    status,
    updatedAt,
  });
}

// Customers can subscribe only to orders matching their Firebase UID.
// Firestore rules must enforce this restriction too.
export function subscribeToCustomerOrders(
  ownerUid: string,
  onOrders: (orders: FirestoreOrder[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const ordersQuery = query(
    collection(db, ORDERS_COLLECTION),
    where("ownerUid", "==", ownerUid),
  );

  return onSnapshot(
    ordersQuery,
    (snapshot) => {
      onOrders(
        snapshot.docs.map(
          (orderDocument) => orderDocument.data() as FirestoreOrder,
        ),
      );
    },
    onError,
  );
}

// Staff/admin subscription.
// Actual authorization must be enforced by Firestore security rules.
export function subscribeToStaffOrders(
  onOrders: (orders: FirestoreOrder[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    collection(db, ORDERS_COLLECTION),
    (snapshot) => {
      onOrders(
        snapshot.docs.map(
          (orderDocument) => orderDocument.data() as FirestoreOrder,
        ),
      );
    },
    onError,
  );
}
