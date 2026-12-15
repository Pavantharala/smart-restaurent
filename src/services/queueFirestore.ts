import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";

import { db } from "../firebase";
import type { QueueEntry, QueueStatus } from "../types/Queue";

const QUEUE_COLLECTION = "queue";

function cleanObject<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined),
  );
}

function isValidQueueStatus(value: unknown): value is QueueStatus {
  return (
    value === "waiting" ||
    value === "table-ready" ||
    value === "seated" ||
    value === "completed" ||
    value === "cancelled"
  );
}

function toQueueEntry(id: string, data: Record<string, unknown>): QueueEntry | null {
  if (
    typeof data.queueToken !== "string" ||
    typeof data.customerId !== "string" ||
    typeof data.partySize !== "number" ||
    !isValidQueueStatus(data.status) ||
    typeof data.joinedAt !== "string"
  ) {
    return null;
  }

  return {
    id,
    queueToken: data.queueToken,
    customerId: data.customerId,
    partySize: data.partySize,
    position: typeof data.position === "number" ? data.position : 0,
    estimatedWaitMinutes:
      typeof data.estimatedWaitMinutes === "number" ? data.estimatedWaitMinutes : 0,
    joinedAt: data.joinedAt,
    status: data.status,
    notifyWhenReady:
      typeof data.notifyWhenReady === "boolean" ? data.notifyWhenReady : true,
    ...(typeof data.ownerUid === "string" ? { ownerUid: data.ownerUid } : {}),
    ...(typeof data.orderId === "string" ? { orderId: data.orderId } : {}),
    ...(typeof data.reservationId === "string"
      ? { reservationId: data.reservationId }
      : {}),
    ...(typeof data.assignedTableId === "string"
      ? { assignedTableId: data.assignedTableId }
      : {}),
  };
}

export function subscribeToStaffQueue(
  onQueue: (entries: QueueEntry[]) => void,
  onError: (error: Error) => void,
  firestore: Firestore = db,
  maxRecords = 300,
): Unsubscribe {
  const queueQuery = query(
    collection(firestore, QUEUE_COLLECTION),
    orderBy("joinedAt", "desc"),
    limit(maxRecords),
  );

  return onSnapshot(
    queueQuery,
    (snapshot) => {
      const entries = snapshot.docs
        .map((docSnap) =>
          toQueueEntry(docSnap.id, docSnap.data() as Record<string, unknown>),
        )
        .filter((entry): entry is QueueEntry => entry !== null)
        .sort(
          (a, b) =>
            new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime(),
        );

      onQueue(entries);
    },
    onError,
  );
}

export function subscribeToCustomerQueue(
  ownerUid: string,
  onQueue: (entries: QueueEntry[]) => void,
  onError: (error: Error) => void,
  firestore: Firestore,
): Unsubscribe {
  const q = query(
    collection(firestore, QUEUE_COLLECTION),
    where("ownerUid", "==", ownerUid),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const entries = snapshot.docs
        .map((docSnap) =>
          toQueueEntry(docSnap.id, docSnap.data() as Record<string, unknown>),
        )
        .filter((entry): entry is QueueEntry => entry !== null)
        .sort(
          (a, b) =>
            new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime(),
        );

      onQueue(entries);
    },
    onError,
  );
}

export async function saveFirestoreQueueEntry(
  entry: QueueEntry,
  firestore: Firestore = db,
): Promise<void> {
  const entryRef = doc(firestore, QUEUE_COLLECTION, entry.id);

  await setDoc(
    entryRef,
    {
      ...cleanObject(entry as unknown as Record<string, unknown>),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}

export async function syncFirestoreQueueEntries(
  entries: QueueEntry[],
  firestore: Firestore = db,
): Promise<void> {
  if (entries.length === 0) return;

  const batch = writeBatch(firestore);

  for (const entry of entries) {
    const entryRef = doc(firestore, QUEUE_COLLECTION, entry.id);
    batch.set(
      entryRef,
      {
        ...cleanObject(entry as unknown as Record<string, unknown>),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  }

  await batch.commit();
}
