import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";

import { db } from "../firebase";
import type { GamingSession, GamingSessionStatus } from "../types/Gaming";

const GAMING_SESSIONS_COLLECTION = "gamingSessions";

function cleanSession(
  session: GamingSession,
  ownerUid?: string,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    ...session,
    ...(ownerUid ? { ownerUid } : {}),
  };

  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined),
  );
}

function isValidStatus(value: unknown): value is GamingSessionStatus {
  return (
    value === "active" ||
    value === "closing" ||
    value === "expired" ||
    value === "cancelled"
  );
}

function toGamingSession(
  id: string,
  data: Record<string, unknown>,
): GamingSession | null {
  if (
    typeof data.orderId !== "string" ||
    (data.mode !== "single-player" && data.mode !== "multiplayer") ||
    typeof data.startedAt !== "string" ||
    typeof data.expiresAt !== "string" ||
    typeof data.closingStartsAt !== "string" ||
    !isValidStatus(data.status)
  ) {
    return null;
  }

  return {
    id,
    orderId: data.orderId,
    mode: data.mode,
    startedAt: data.startedAt,
    expiresAt: data.expiresAt,
    closingStartsAt: data.closingStartsAt,
    status: data.status,
    ...(typeof data.customerId === "string"
      ? { customerId: data.customerId }
      : {}),
    ...(typeof data.gameId === "string" ? { gameId: data.gameId } : {}),
    ...(typeof data.endedAt === "string" ? { endedAt: data.endedAt } : {}),
    ...(typeof data.playerCount === "number"
      ? { playerCount: data.playerCount }
      : {}),
  };
}

export function subscribeToStaffGamingSessions(
  onSessions: (sessions: GamingSession[]) => void,
  onError: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  return onSnapshot(
    collection(firestore, GAMING_SESSIONS_COLLECTION),
    (snapshot) => {
      const sessions = snapshot.docs
        .map((docSnap) =>
          toGamingSession(
            docSnap.id,
            docSnap.data() as Record<string, unknown>,
          ),
        )
        .filter((s): s is GamingSession => s !== null);

      onSessions(sessions);
    },
    onError,
  );
}

export function subscribeToCustomerGamingSessions(
  ownerUid: string,
  onSessions: (sessions: GamingSession[]) => void,
  onError: (error: Error) => void,
  firestore: Firestore,
): Unsubscribe {
  const q = query(
    collection(firestore, GAMING_SESSIONS_COLLECTION),
    where("ownerUid", "==", ownerUid),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const sessions = snapshot.docs
        .map((docSnap) =>
          toGamingSession(
            docSnap.id,
            docSnap.data() as Record<string, unknown>,
          ),
        )
        .filter((s): s is GamingSession => s !== null);

      onSessions(sessions);
    },
    onError,
  );
}

export async function saveFirestoreGamingSession(
  session: GamingSession,
  ownerUid: string | undefined,
  firestore: Firestore = db,
): Promise<void> {
  const sessionRef = doc(firestore, GAMING_SESSIONS_COLLECTION, session.id);

  await setDoc(
    sessionRef,
    {
      ...cleanSession(session, ownerUid),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}
