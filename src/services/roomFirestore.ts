import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  setDoc,
  updateDoc,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";

import { db } from "../firebase";
import type { LodgeRoom } from "../types/Room";

export const LODGE_ROOMS_COLLECTION = "lodgeRooms";

function createRoomToken(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
  }
  return Math.random().toString(36).slice(2, 14).toUpperCase();
}

export function buildRoomQrUrl(
  room: Pick<LodgeRoom, "id" | "roomServiceName" | "lodgeName" | "roomNumber" | "qrToken">,
): string {
  const params = new URLSearchParams({
    room: room.id,
    roomName: room.roomServiceName,
    lodgeName: room.lodgeName,
    roomNo: room.roomNumber,
    token: room.qrToken,
  });
  return `${window.location.origin}/?${params.toString()}`;
}

export function subscribeToLodgeRooms(
  onRooms: (rooms: LodgeRoom[]) => void,
  onError?: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  return onSnapshot(
    collection(firestore, LODGE_ROOMS_COLLECTION),
    (snapshot) => {
      const rooms = snapshot.docs
        .map((d) => d.data() as LodgeRoom)
        .sort((a, b) => a.roomServiceName.localeCompare(b.roomServiceName));
      onRooms(rooms);
    },
    (error) => {
      if ((error as { code?: string }).code === "permission-denied") {
        console.warn(
          "Smart Cafe: Partner Lodge Rooms awaiting Firestore rules publish (deploy firestore.rules).",
        );
        onError?.(
          new Error(
            "Firestore rules update pending: publish firestore.rules in Firebase Console (or run firebase deploy --only firestore:rules) to sync Partner Lodge Room QRs.",
          ),
        );
        return;
      }
      console.error("Smart Cafe: Lodge rooms listener error:", error);
      onError?.(error);
    },
  );
}

export async function createLodgeRoomInFirestore(
  input: {
    lodgeName: string;
    roomNumber: string;
    roomServiceName?: string;
    adminUid: string;
  },
  firestore: Firestore = db,
): Promise<LodgeRoom> {
  const lodgeName = input.lodgeName.trim();
  const roomNumber = input.roomNumber.trim();
  if (!lodgeName || !roomNumber) {
    throw new Error("Partner Lodge Name and Room Number/Name are required.");
  }

  const roomServiceName =
    input.roomServiceName?.trim() || `${lodgeName} - Room ${roomNumber}`;
  const slug = `${lodgeName}-${roomNumber}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const id = `room-${slug}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();

  const room: LodgeRoom = {
    id,
    lodgeName,
    roomNumber,
    roomServiceName,
    qrToken: createRoomToken(),
    isEnabled: true,
    createdAt: now,
    updatedAt: now,
    updatedByUid: input.adminUid,
  };

  await setDoc(doc(firestore, LODGE_ROOMS_COLLECTION, id), room);
  return room;
}

export async function toggleLodgeRoomEnabledInFirestore(
  roomId: string,
  isEnabled: boolean,
  adminUid: string,
  firestore: Firestore = db,
): Promise<void> {
  await updateDoc(doc(firestore, LODGE_ROOMS_COLLECTION, roomId), {
    isEnabled,
    updatedAt: new Date().toISOString(),
    updatedByUid: adminUid,
  });
}

export async function deleteLodgeRoomInFirestore(
  roomId: string,
  firestore: Firestore = db,
): Promise<void> {
  await deleteDoc(doc(firestore, LODGE_ROOMS_COLLECTION, roomId));
}

export async function getLodgeRoomById(
  roomId: string,
  firestore: Firestore = db,
): Promise<LodgeRoom | null> {
  const snap = await getDoc(doc(firestore, LODGE_ROOMS_COLLECTION, roomId));
  if (!snap.exists()) {
    return null;
  }
  return snap.data() as LodgeRoom;
}

/**
 * Atomically occupies a Partner Lodge Room with an active order (just like a dine-in table).
 * Rejects if another active order already occupies the room until that order is completed.
 */
export async function assignOrderToLodgeRoom(
  roomId: string,
  orderId: string,
  ownerUid: string,
  firestore: Firestore = db,
): Promise<void> {
  const roomRef = doc(firestore, LODGE_ROOMS_COLLECTION, roomId);
  await runTransaction(firestore, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) {
      throw new Error(
        "This Partner Lodge Room QR is no longer active. Please contact Lodge Reception.",
      );
    }
    const room = snap.data() as LodgeRoom;
    if (room.isEnabled === false) {
      throw new Error(
        `${room.roomServiceName || "This room"} is currently disabled. Please contact Lodge Reception.`,
      );
    }
    if (room.activeOrderId && room.activeOrderId !== orderId) {
      throw new Error(
        `${room.roomServiceName || "This room"} currently has an active order (#${room.activeOrderId}). New orders can be placed once the current order is completed.`,
      );
    }
    tx.update(roomRef, {
      activeOrderId: orderId,
      activeOrderOwnerUid: ownerUid,
      updatedAt: new Date().toISOString(),
    });
  });
}

/**
 * Releases a Partner Lodge Room so the QR is unlocked for the next customer
 * once the active order completes or is cancelled.
 */
export async function releaseLodgeRoomOrder(
  roomId: string,
  expectedOrderId?: string,
  firestore: Firestore = db,
): Promise<void> {
  const roomRef = doc(firestore, LODGE_ROOMS_COLLECTION, roomId);
  await runTransaction(firestore, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;
    const room = snap.data() as LodgeRoom;
    if (
      expectedOrderId &&
      room.activeOrderId &&
      room.activeOrderId !== expectedOrderId
    ) {
      return;
    }
    tx.update(roomRef, {
      activeOrderId: deleteField(),
      activeOrderOwnerUid: deleteField(),
      updatedAt: new Date().toISOString(),
    });
  });
}
