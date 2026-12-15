import {
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";

import { db } from "../firebase";
import type {
  Order,
  OrderItem,
  OrderStatus,
  OrderType,
  PaymentMethod,
  PaymentStatus,
} from "../types/Order";

export const ORDER_TRACK_COLLECTION = "orderTrack";

export interface PublicOrderTrackItem {
  name: string;
  quantity: number;
  prepStatus: string;
  itemStatus?: "active" | "unavailable" | "cancelled";
}

export interface PublicOrderTrack {
  id: string;
  type: OrderType;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  itemCount: number;
  tableId?: string;
  tableLabel?: string;
  roomServiceName?: string;
  itemsSummary: PublicOrderTrackItem[];
  createdAt: string;
  updatedAt: string;
}

function collectActiveOrderItems(order: Order): OrderItem[] {
  const baseItems = Array.isArray(order.items) ? order.items : [];
  const batchItems = (order.additionalBatches ?? [])
    .filter((batch) => batch.status !== "cancelled")
    .flatMap((batch) => batch.items ?? []);
  return [...baseItems, ...batchItems];
}

function summarizeTrackItem(item: OrderItem): PublicOrderTrackItem {
  return {
    name: String(item.name || "Item"),
    quantity: Number(item.quantity || 1),
    prepStatus: String(item.prepStatus || "queued"),
    ...(item.itemStatus ? { itemStatus: item.itemStatus } : {}),
  };
}

export function buildPublicOrderTrackPayload(
  order: Order,
  tableLabel?: string,
): PublicOrderTrack {
  const allItems = collectActiveOrderItems(order);
  const itemsSummary = allItems
    .slice(0, 60)
    .map(summarizeTrackItem);
  const itemCount = allItems.reduce(
    (sum, item) =>
      item.itemStatus === "cancelled" || item.itemStatus === "unavailable"
        ? sum
        : sum + Number(item.quantity || 0),
    0,
  );

  return {
    id: order.id,
    type: order.type,
    status: order.status,
    paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod,
    subtotal: Number(order.subtotal || 0),
    taxAmount: Number(order.taxAmount || 0),
    totalAmount: Number(order.totalAmount || 0),
    itemCount,
    ...(order.tableId ? { tableId: order.tableId } : {}),
    ...(tableLabel ? { tableLabel } : {}),
    ...(order.roomServiceName ? { roomServiceName: order.roomServiceName } : {}),
    itemsSummary,
    createdAt: order.createdAt || new Date().toISOString(),
    updatedAt: order.updatedAt || order.createdAt || new Date().toISOString(),
  };
}

export async function syncOrderTrackInFirestore(
  order: Order,
  firestore: Firestore = db,
  tableLabel?: string,
): Promise<void> {
  if (!order?.id) return;
  const payload = buildPublicOrderTrackPayload(order, tableLabel);
  await setDoc(doc(firestore, ORDER_TRACK_COLLECTION, order.id), payload, {
    merge: true,
  });
}

export async function getPublicOrderTrack(
  orderId: string,
  firestore: Firestore = db,
): Promise<PublicOrderTrack | null> {
  const cleanId = orderId.trim().replace(/^#/, "").toUpperCase();
  if (!cleanId) return null;
  const snap = await getDoc(doc(firestore, ORDER_TRACK_COLLECTION, cleanId));
  if (!snap.exists()) return null;
  return snap.data() as PublicOrderTrack;
}

export function subscribeToPublicOrderTrack(
  orderId: string,
  onTrack: (track: PublicOrderTrack | null) => void,
  onError?: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  const cleanId = orderId.trim().replace(/^#/, "").toUpperCase();
  return onSnapshot(
    doc(firestore, ORDER_TRACK_COLLECTION, cleanId),
    (snapshot) => {
      onTrack(snapshot.exists() ? (snapshot.data() as PublicOrderTrack) : null);
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}
