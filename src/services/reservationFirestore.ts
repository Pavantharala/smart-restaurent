
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  where,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";

import type { TableReservation } from "../types/Table";
import { normalizeReservations } from "../utils/reservationUtils";

const RESERVATIONS_COLLECTION = "reservations";
const AVAILABILITY_COLLECTION = "reservationAvailability";

interface ReservationAvailability {
  id: string;
  tableId: string;
  date: string;
  startTime: string;
  endTime: string;
  status: TableReservation["status"];
  createdAt: string;
}

function toMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);

  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return -1;
  }

  return hours * 60 + minutes;
}

function slotsOverlap(
  first: { startTime: string; endTime: string },
  second: { startTime: string; endTime: string },
  bufferMinutes: number,
): boolean {
  const firstStart = toMinutes(first.startTime);
  const firstEnd = toMinutes(first.endTime);
  const secondStart = toMinutes(second.startTime);
  const secondEnd = toMinutes(second.endTime);

  if (
    firstStart < 0 ||
    firstEnd <= firstStart ||
    secondStart < 0 ||
    secondEnd <= secondStart
  ) {
    return false;
  }

  const buffer = Math.max(
    0,
    Math.min(120, Number(bufferMinutes) || 0),
  );

  return (
    firstStart < secondEnd + buffer &&
    firstEnd + buffer > secondStart
  );
}

function isActiveReservationStatus(
  status: TableReservation["status"],
): boolean {
  return !["cancelled", "completed", "no-show"].includes(status);
}

function cleanFirestoreValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => cleanFirestoreValue(item)) as unknown as T;
  }

  if (value && typeof value === "object") {
    const cleaned: Record<string, unknown> = {};

    for (const [key, child] of Object.entries(value)) {
      if (child !== undefined) {
        cleaned[key] = cleanFirestoreValue(child);
      }
    }

    return cleaned as T;
  }

  return value;
}

// ============================================================
// CUSTOMER RESERVATION CREATION
// ============================================================

export async function createFirestoreReservation(
  reservation: TableReservation,
  firestore: Firestore,
  turnoverBufferMinutes: number,
): Promise<void> {
  if (
    !reservation.id ||
    !reservation.ownerUid ||
    !reservation.tableId ||
    reservation.status !== "pending"
  ) {
    throw new Error("Invalid reservation details.");
  }

  const reservationRef = doc(
    firestore,
    RESERVATIONS_COLLECTION,
    reservation.id,
  );

  const availabilityRef = doc(
    firestore,
    AVAILABILITY_COLLECTION,
    reservation.id,
  );

  const availabilityQuery = query(
    collection(firestore, AVAILABILITY_COLLECTION),
    where("tableId", "==", reservation.tableId),
    where("date", "==", reservation.slot.date),
  );

  const availability: ReservationAvailability = {
    id: reservation.id,
    tableId: reservation.tableId,
    date: reservation.slot.date,
    startTime: reservation.slot.startTime,
    endTime: reservation.slot.endTime,
    status: "pending",
    createdAt: reservation.createdAt,
  };

  // Read the availability query outside the transaction.
  // Firestore client transactions do not support transaction.get(query).
  const existingAvailability = await getDocs(availabilityQuery);

  const conflict = existingAvailability.docs.some((item) => {
    const existing =
      item.data() as ReservationAvailability;

    return (
      isActiveReservationStatus(existing.status) &&
      slotsOverlap(
        reservation.slot,
        existing,
        turnoverBufferMinutes,
      )
    );
  });

  if (conflict) {
    throw new Error(
      "This table is no longer available for the selected time.",
    );
  }

  const sanitizedReservation = cleanFirestoreValue(reservation);
  const sanitizedAvailability = cleanFirestoreValue(availability);

  // Transactionally create both records.
  // Note: Check availabilityRef (publicly readable to signed-in guests) rather than
  // calling transaction.get(reservationRef) on a non-existent doc, while Firestore
  // create rules guarantee reservationRef cannot overwrite an existing document.
  await runTransaction(firestore, async (transaction) => {
    const existingAvailabilityDocument =
      await transaction.get(availabilityRef);

    if (existingAvailabilityDocument.exists()) {
      throw new Error("This reservation ID already exists.");
    }

    transaction.set(reservationRef, sanitizedReservation);
    transaction.set(availabilityRef, sanitizedAvailability);
  });
}

// ============================================================
// CUSTOMER RESERVATION SUBSCRIPTION
// ============================================================

export function subscribeToCustomerReservations(
  ownerUid: string,
  onReservations: (reservations: TableReservation[]) => void,
  onError: (error: Error) => void,
  firestore: Firestore,
): Unsubscribe {
  const reservationsQuery = query(
    collection(firestore, RESERVATIONS_COLLECTION),
    where("ownerUid", "==", ownerUid),
  );

  return onSnapshot(
    reservationsQuery,
    (snapshot) => {
      const reservations = normalizeReservations(
        snapshot.docs.map((item) => ({
          ...item.data(),
          id: item.id,
        })),
      );

      onReservations(
        [...reservations].sort(
          (a, b) => b.createdAt.localeCompare(a.createdAt),
        ),
      );
    },
    onError,
  );
}

// ============================================================
// STAFF / ADMIN RESERVATION SUBSCRIPTION
// ============================================================

export function subscribeToStaffReservations(
  onReservations: (reservations: TableReservation[]) => void,
  onError: (error: Error) => void,
  firestore: Firestore,
  maxRecords = 1000,
): Unsubscribe {
  const reservationsQuery = query(
    collection(firestore, RESERVATIONS_COLLECTION),
    orderBy("createdAt", "desc"),
    limit(maxRecords),
  );

  return onSnapshot(
    reservationsQuery,
    (snapshot) => {
      const reservations = normalizeReservations(
        snapshot.docs.map((item) => ({
          ...item.data(),
          id: item.id,
        })),
      );

      onReservations(
        [...reservations].sort(
          (a, b) => b.createdAt.localeCompare(a.createdAt),
        ),
      );
    },
    onError,
  );
}

// ============================================================
// STAFF / ADMIN RESERVATION UPDATE
// ============================================================

export async function updateFirestoreReservation(
  reservation: TableReservation,
  firestore: Firestore,
): Promise<void> {
  if (!reservation.id || !reservation.ownerUid) {
    throw new Error("Invalid reservation update.");
  }

  const reservationRef = doc(
    firestore,
    RESERVATIONS_COLLECTION,
    reservation.id,
  );

  const availabilityRef = doc(
    firestore,
    AVAILABILITY_COLLECTION,
    reservation.id,
  );

  await runTransaction(firestore, async (transaction) => {
    const existing = await transaction.get(reservationRef);

    const existingAvailability =
      await transaction.get(availabilityRef);

    if (!existing.exists()) {
      throw new Error(
        "The reservation does not exist in Firestore.",
      );
    }

    if (existing.data().ownerUid !== reservation.ownerUid) {
      throw new Error("Reservation owner cannot be changed.");
    }

    if (!existingAvailability.exists()) {
      throw new Error(
        "Reservation availability record is missing.",
      );
    }

    transaction.set(reservationRef, cleanFirestoreValue(reservation));

    transaction.update(availabilityRef, {
      status: reservation.status,
    });
  });
}

// ============================================================
// LINK ORDER TO RESERVATION (CUSTOMER OR STAFF)
// ============================================================

export async function linkReservationOrderInFirestore(
  reservationId: string,
  ownerUid: string,
  orderId: string,
  firestore: Firestore,
): Promise<void> {
  const reservationRef = doc(
    firestore,
    RESERVATIONS_COLLECTION,
    reservationId,
  );

  await runTransaction(firestore, async (transaction) => {
    const existing = await transaction.get(reservationRef);

    if (!existing.exists()) {
      throw new Error("The reservation does not exist in Firestore.");
    }

    const data = existing.data();

    if (data.ownerUid !== ownerUid) {
      throw new Error("Reservation owner does not match.");
    }

    if (data.orderId && data.orderId !== orderId) {
      throw new Error("This reservation is already linked to another order.");
    }

    transaction.update(reservationRef, { orderId });
  });
}
