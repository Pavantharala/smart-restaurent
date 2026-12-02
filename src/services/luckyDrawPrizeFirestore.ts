import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import type { LuckyDrawPrize } from "../types/LuckyDraw";

const PRIZES_COLLECTION = "luckyDrawPrizes";

function cleanPrize(prize: LuckyDrawPrize): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(prize).filter(([, value]) => value !== undefined),
  );
}

function toLuckyDrawPrize(
  id: string,
  data: Record<string, unknown>,
): LuckyDrawPrize | null {
  if (typeof data.name !== "string" || !data.name.trim()) {
    return null;
  }

  const value = Number(data.value);
  const quantity = Number(data.quantity);

  return {
    id,
    prizeType:
      data.prizeType === "menu-product" ? "menu-product" : "custom",
    name: data.name.trim(),
    description: typeof data.description === "string" ? data.description : "",
    value: Number.isFinite(value) && value >= 0 ? value : 0,
    quantity:
      Number.isFinite(quantity) && quantity >= 1 ? Math.floor(quantity) : 1,
    imageUrl: typeof data.imageUrl === "string" ? data.imageUrl : "",
    active: typeof data.active === "boolean" ? data.active : true,
    ...(typeof data.menuItemId === "string"
      ? { menuItemId: data.menuItemId }
      : {}),
  };
}

export function subscribeToLuckyDrawPrizes(
  onPrizes: (prizes: LuckyDrawPrize[]) => void,
  onError: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  return onSnapshot(
    collection(firestore, PRIZES_COLLECTION),
    (snapshot) => {
      const prizes = snapshot.docs
        .map((docSnap) =>
          toLuckyDrawPrize(
            docSnap.id,
            docSnap.data() as Record<string, unknown>,
          ),
        )
        .filter((prize): prize is LuckyDrawPrize => prize !== null);

      onPrizes(prizes);
    },
    onError,
  );
}

export async function saveLuckyDrawPrizeToFirestore(
  prize: LuckyDrawPrize,
  adminUid: string,
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== adminUid) {
    throw new Error("A verified Admin account is required.");
  }

  const prizeRef = doc(db, PRIZES_COLLECTION, prize.id);

  await setDoc(prizeRef, {
    ...cleanPrize(prize),
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteLuckyDrawPrizeFromFirestore(
  prizeId: string,
  adminUid: string,
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== adminUid) {
    throw new Error("A verified Admin account is required.");
  }

  await deleteDoc(doc(db, PRIZES_COLLECTION, prizeId));
}
