
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  updateDoc,
  where,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";

import { db } from "../firebase";
import {
  prepareInventoryDeductionsInTransaction,
  type StockDeductionActorMetadata,
  type StockDeductionRequest,
} from "./inventoryFirestore";

import type {
  Order,
  OrderAdditionBatch,
  OrderItem,
  OrderStatus,
} from "../types/Order";
import { syncOrderTrackInFirestore } from "./orderTrackFirestore";

const ORDERS_COLLECTION = "orders";

export type FirestoreOrder = Order & {
  ownerUid: string;
};

// ============================================================
// CLEAN ORDER DATA
// ============================================================

function cleanOrderItem(item: OrderItem): OrderItem {
  const { image, ...itemWithoutImage } = item;

  return {
    ...itemWithoutImage,
    ...(image && !image.startsWith("data:")
      ? { image }
      : {}),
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
    throw new Error(
      "Order ID and Firebase owner UID are required.",
    );
  }

  const prepared = {
    ...order,

    items: order.items.map(cleanOrderItem),

    additionalItems: (
      order.additionalItems ?? []
    ).map(cleanOrderItem),

    additionalBatches: (
      order.additionalBatches ?? []
    ).map((batch) => ({
      ...batch,
      items: batch.items.map(cleanOrderItem),
    })),
  };

  const cleaned = removeUndefined(
    prepared,
  ) as FirestoreOrder;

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

// ============================================================
// CREATE ORDER
// ============================================================

// Default: primary Staff/Admin Firestore.
// Customer checkout will explicitly pass customerDb.

export interface OrderInventoryDeductionOptions {
  items: StockDeductionRequest[];
  metadata: StockDeductionActorMetadata;
}

export async function createFirestoreOrder(
  order: FirestoreOrder,
  firestore: Firestore = db,
  inventoryDeduction?: OrderInventoryDeductionOptions,
): Promise<void> {
  const prepared = prepareOrder(order);

  const orderRef = doc(
    firestore,
    ORDERS_COLLECTION,
    prepared.id,
  );

  await runTransaction(firestore, async (transaction) => {
    const existingOrder = await transaction.get(orderRef);

    if (existingOrder.exists()) {
      throw new Error("This order ID already exists.");
    }

    const commitInventory =
      inventoryDeduction && !prepared.inventoryDeducted
        ? await prepareInventoryDeductionsInTransaction(
            transaction,
            firestore,
            inventoryDeduction.items,
          )
        : null;

    const finalOrder = commitInventory
      ? prepareOrder({ ...prepared, inventoryDeducted: true })
      : prepared;

    transaction.set(orderRef, finalOrder);

    if (commitInventory && inventoryDeduction) {
      commitInventory(inventoryDeduction.metadata);
    }
  });

  void syncOrderTrackInFirestore(prepared, firestore).catch(() => {
    // Non-blocking public tracking projection sync
  });
}

// ============================================================
// UPDATE COMPLETE ORDER
// ============================================================

export async function updateFirestoreOrder(
  order: FirestoreOrder,
  firestore: Firestore = db,
): Promise<void> {
  const prepared = prepareOrder(order);

  const orderRef = doc(
    firestore,
    ORDERS_COLLECTION,
    prepared.id,
  );

  const {
    id: _id,
    ownerUid,
    ...orderFields
  } = prepared;

  const existingOrder = await getDoc(orderRef);

  if (!existingOrder.exists()) {
    throw new Error(
      "The order does not exist in Firestore.",
    );
  }

  if (existingOrder.data().ownerUid !== ownerUid) {
    throw new Error(
      "The order owner does not match.",
    );
  }

  await updateDoc(orderRef, orderFields);

  void syncOrderTrackInFirestore(prepared, firestore).catch(() => {
    // Non-blocking public tracking projection sync
  });
}

// ============================================================
// TRANSACTIONAL ORDER UPDATE
// ============================================================

// Used by Staff/Admin order management and payment workflows.
// Database defaults to the primary Staff/Admin connection.

export async function updateFirestoreOrderTransaction(
  orderId: string,
  ownerUid: string,
  updateOrder: (
    currentOrder: FirestoreOrder,
  ) => FirestoreOrder,
  firestore: Firestore = db,
  inventoryDeduction?: OrderInventoryDeductionOptions,
): Promise<FirestoreOrder> {
  const orderRef = doc(
    firestore,
    ORDERS_COLLECTION,
    orderId,
  );

  const updatedOrder = await runTransaction(firestore, async (transaction) => {
    const snapshot = await transaction.get(orderRef);

    if (!snapshot.exists()) {
      throw new Error(
        "The order does not exist in Firestore.",
      );
    }

    const currentOrder = snapshot.data() as FirestoreOrder;

    if (currentOrder.ownerUid !== ownerUid) {
      throw new Error(
        "The order owner does not match.",
      );
    }

    const commitInventory = inventoryDeduction
      ? await prepareInventoryDeductionsInTransaction(
          transaction,
          firestore,
          inventoryDeduction.items,
        )
      : null;

    const nextOrder = prepareOrder(
      updateOrder(currentOrder),
    );

    if (
      nextOrder.id !== orderId ||
      nextOrder.ownerUid !== ownerUid
    ) {
      throw new Error(
        "An order update cannot change its ID or owner.",
      );
    }

    const {
      id: _id,
      ownerUid: _savedOwnerUid,
      ...orderFields
    } = nextOrder;

    transaction.update(orderRef, orderFields);

    if (commitInventory && inventoryDeduction) {
      commitInventory(inventoryDeduction.metadata);
    }

    return nextOrder;
  });

  void syncOrderTrackInFirestore(updatedOrder, firestore).catch(() => {
    // Non-blocking public tracking projection sync
  });

  return updatedOrder;
}

// ============================================================
// UPDATE ORDER STATUS
// ============================================================

// Used by the restricted Kitchen status workflow.
// Defaults to the primary database.

export async function updateFirestoreOrderStatus(
  orderId: string,
  ownerUid: string,
  status: OrderStatus,
  updatedAt: string,
  firestore: Firestore = db,
  syncedPayload?: {
    items?: OrderItem[];
    additionalBatches?: OrderAdditionBatch[];
  },
): Promise<void> {
  const orderRef = doc(
    firestore,
    ORDERS_COLLECTION,
    orderId,
  );

  const existingOrder = await getDoc(orderRef);

  if (!existingOrder.exists()) {
    throw new Error(
      "The order does not exist in Firestore.",
    );
  }

  if (existingOrder.data().ownerUid !== ownerUid) {
    throw new Error(
      "The order owner does not match.",
    );
  }

  const updateFields: Record<string, unknown> = {
    status,
    updatedAt,
  };

  if (syncedPayload?.items !== undefined) {
    updateFields.items = removeUndefined(
      syncedPayload.items.map(cleanOrderItem),
    );
  }

  if (syncedPayload?.additionalBatches !== undefined) {
    updateFields.additionalBatches = removeUndefined(
      syncedPayload.additionalBatches.map((batch) => ({
        ...batch,
        items: batch.items.map(cleanOrderItem),
      })),
    );
  }

  await updateDoc(orderRef, updateFields);

  const existingData = existingOrder.data() as FirestoreOrder;
  void syncOrderTrackInFirestore(
    {
      ...existingData,
      id: orderId,
      status,
      updatedAt,
      ...(syncedPayload?.items ? { items: syncedPayload.items } : {}),
      ...(syncedPayload?.additionalBatches
        ? { additionalBatches: syncedPayload.additionalBatches }
        : {}),
    },
    firestore,
  ).catch(() => {
    // Non-blocking public tracking projection sync
  });
}

// ============================================================
// CUSTOMER ORDER SUBSCRIPTION
// ============================================================

// Customer UID must be used with customerDb.
// The database defaults to primary db until explicitly passed.

export function subscribeToCustomerOrders(
  ownerUid: string,
  onOrders: (orders: FirestoreOrder[]) => void,
  onError: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  const ordersQuery = query(
    collection(firestore, ORDERS_COLLECTION),
    where("ownerUid", "==", ownerUid),
  );

  return onSnapshot(
    ordersQuery,
    (snapshot) => {
      onOrders(
        snapshot.docs.map(
          (orderDocument) =>
            orderDocument.data() as FirestoreOrder,
        ),
      );
    },
    onError,
  );
}

// ============================================================
// STAFF / ADMIN / KITCHEN ORDER SUBSCRIPTION
// ============================================================

// Staff roles continue using the primary database.

export function subscribeToStaffOrders(
  onOrders: (orders: FirestoreOrder[]) => void,
  onError: (error: Error) => void,
  firestore: Firestore = db,
  maxRecords = 2000,
): Unsubscribe {
  const ordersQuery = query(
    collection(firestore, ORDERS_COLLECTION),
    orderBy("createdAt", "desc"),
    limit(maxRecords),
  );

  return onSnapshot(
    ordersQuery,
    (snapshot) => {
      onOrders(
        snapshot.docs.map(
          (orderDocument) =>
            orderDocument.data() as FirestoreOrder,
        ),
      );
    },
    onError,
  );
}
