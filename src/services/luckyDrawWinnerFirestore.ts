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
  drawnAt: Timestamp | null;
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

      onWinner({
        orderId: data.orderId,
        drawnAt: data.drawnAt?.toDate().toISOString() ?? "",
      });
    },
    onError,
  );
}

// Save the official winner using the signed-in Admin account.
// Firestore rules independently verify the Admin role.
export async function saveFirestoreLuckyDrawWinner(
  orderId: string,
  adminUid: string,
): Promise<void> {
  const normalizedOrderId = orderId.trim();

  if (!normalizedOrderId) {
    throw new Error("A valid winning Order ID is required.");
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
    orderId: normalizedOrderId,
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