import {
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Firestore,
  type Timestamp,
  type Unsubscribe,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import type { LuckyDrawWinner } from "../types/LuckyDraw";

const WINNERS_COLLECTION = "luckyDrawWinners";
const WINNER_DOCUMENT = "current";

interface FirestoreLuckyDrawWinner {
  orderId: string;
  orderIds?: unknown;
  drawnAt: Timestamp | null;
}

function normalizeWinnerOrderIds(
  rawOrderIds: unknown,
  fallbackOrderId: string,
): string[] {
  const fromArray = Array.isArray(rawOrderIds)
    ? rawOrderIds
        .map((id) => (typeof id === "string" ? id.trim() : ""))
        .filter((id) => id.length > 0)
    : [];
  const merged = fromArray.length > 0 ? fromArray : [fallbackOrderId.trim()];
  return Array.from(new Set(merged.filter(Boolean)));
}

// Listen for the public winner announcement.
export function subscribeToLuckyDrawWinner(
  onWinner: (winner: LuckyDrawWinner | null) => void,
  onError: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  const winnerRef = doc(
    firestore,
    WINNERS_COLLECTION,
    WINNER_DOCUMENT,
  );

  return onSnapshot(
    winnerRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onWinner(null);
        return;
      }

      const data =
        snapshot.data() as FirestoreLuckyDrawWinner;
      const orderIds = normalizeWinnerOrderIds(
        data.orderIds,
        data.orderId || "",
      );

      onWinner({
        orderId: orderIds[0] ?? data.orderId,
        orderIds,
        drawnAt: data.drawnAt?.toDate().toISOString() ?? "",
      });
    },
    onError,
  );
}

// Save one or more official winners using the signed-in Admin account.
// Firestore rules independently verify the Admin role.
export async function saveFirestoreLuckyDrawWinner(
  orderIdsOrSingle: string | string[],
  adminUid: string,
): Promise<void> {
  const rawList = Array.isArray(orderIdsOrSingle)
    ? orderIdsOrSingle
    : [orderIdsOrSingle];
  const uniqueOrderIds = Array.from(
    new Set(rawList.map((id) => id.trim()).filter(Boolean)),
  );

  if (uniqueOrderIds.length === 0) {
    throw new Error("At least one valid winning Order ID is required.");
  }

  if (
    !auth.currentUser ||
    auth.currentUser.uid !== adminUid
  ) {
    throw new Error("A verified Admin account is required.");
  }

  const winnerRef = doc(
    db,
    WINNERS_COLLECTION,
    WINNER_DOCUMENT,
  );

  await setDoc(winnerRef, {
    orderId: uniqueOrderIds[0],
    orderIds: uniqueOrderIds,
    drawnAt: serverTimestamp(),
  });
}

// Clear the current winner record (Admin only).
export async function clearFirestoreLuckyDrawWinner(
  adminUid: string,
): Promise<void> {
  if (
    !auth.currentUser ||
    auth.currentUser.uid !== adminUid
  ) {
    throw new Error("A verified Admin account is required.");
  }

  const winnerRef = doc(
    db,
    WINNERS_COLLECTION,
    WINNER_DOCUMENT,
  );

  await deleteDoc(winnerRef);
}
