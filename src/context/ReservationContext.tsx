
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  type CafeTable,
  type ReservationPayment,
  type ReservationPaymentMethod,
  type TableReservation,
  type TableReservationSlot,
  type TableReservationStatus,
} from "../types/Table";

import { useTable } from "./TableContext";
import { useSettings } from "./SettingsContext";
import { recordStaffHistoryEvent } from "../utils/staffHistory";
import { allocateSerialOrderId } from "../utils/orderId";

import { onAuthStateChanged } from "firebase/auth";

import {
  createDefaultPayment,
  normalizePayment,
  normalizeReservations,
} from "../utils/reservationUtils";

import {
  db,
  customerAuth,
  customerDb,
} from "../firebase";

import { useAuth } from "./AuthContext";

import {
  createFirestoreReservation,
  linkReservationOrderInFirestore,
  subscribeToCustomerReservations,
  subscribeToStaffReservations,
  updateFirestoreReservation,
} from "../services/reservationFirestore";
import {
  CUSTOMER_BROWSER_DATA_TTL_MS,
  isWithinCustomerBrowserWindow,
} from "../utils/browserSessionTtl";

const RESERVATION_STORAGE_KEY = "smart-cafe-table-reservations";

interface StoredCustomerReservations {
  expiresAt: number;
  reservations: TableReservation[];
}

function loadRecentCustomerReservations(): TableReservation[] {
  try {
    const raw = localStorage.getItem(RESERVATION_STORAGE_KEY);
    if (!raw) return [];

    const nowMs = Date.now();
    const parsed = JSON.parse(raw) as Partial<StoredCustomerReservations>;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof parsed.expiresAt !== "number" ||
      nowMs > parsed.expiresAt ||
      !Array.isArray(parsed.reservations)
    ) {
      localStorage.removeItem(RESERVATION_STORAGE_KEY);
      return [];
    }

    const recent = normalizeReservations(parsed.reservations).filter((item) =>
      isWithinCustomerBrowserWindow(item.createdAt, nowMs),
    );
    if (recent.length === 0) {
      localStorage.removeItem(RESERVATION_STORAGE_KEY);
      return [];
    }

    return recent;
  } catch (error) {
    console.error("Failed to load reservations:", error);
    return [];
  }
}

function saveCustomerReservationCache(
  nextReservations: TableReservation[],
  operation: string,
): boolean {
  try {
    if (nextReservations.length === 0) {
      localStorage.removeItem(RESERVATION_STORAGE_KEY);
      return true;
    }
    const payload: StoredCustomerReservations = {
      expiresAt: Date.now() + CUSTOMER_BROWSER_DATA_TTL_MS,
      reservations: nextReservations,
    };
    localStorage.setItem(
      RESERVATION_STORAGE_KEY,
      JSON.stringify(payload),
    );
    return true;
  } catch (error) {
    console.error(
      `Failed to persist reservations during ${operation}:`,
      error,
    );
    return false;
  }
}

const RESERVATION_CANCEL_REQUEST_EVENT =
  "smart-cafe-reservation-cancel-request";

const RESERVATION_AUTO_EXPIRY_REQUEST_EVENT =
  "smart-cafe-reservation-auto-expiry-request";

// =========================================================
// INPUT TYPES
// =========================================================

export interface CreateReservationInput {
  tableId: string;
  customerName: string;
  customerId?: string;
  ownerUid?: string;
  customerPhone: string;
  partySize: number;
  slot: TableReservationSlot;
  status?: TableReservationStatus;
  payment?: ReservationPayment;
  orderId?: string;
}

// =========================================================
// CONTEXT TYPE
// =========================================================

interface ReservationContextValue {
  reservations: TableReservation[];
  reservationsLoaded: boolean;

  createReservation: (
  input: CreateReservationInput,
) => Promise<TableReservation | null>;

  cancelReservation: (reservationId: string) => Promise<boolean>;
  confirmReservation: (reservationId: string) => boolean;

  checkInReservation: (reservationId: string) => boolean;

  rollbackReservationCheckIn: (
    reservationId: string,
    previousStatus: TableReservationStatus,
  ) => boolean;

  sendReservationToWaiting: (reservationId: string) => boolean;
  completeReservation: (reservationId: string) => void;
  markReservationNoShow: (reservationId: string) => boolean;

  linkReservationToOrder: (
    reservationId: string,
    orderId: string,
  ) => Promise<boolean>;

  recordReservationPayment: (
    reservationId: string,
    amountPaid: number,
    method: ReservationPaymentMethod,
    transactionId?: string,
  ) => Promise<boolean>;

  completeReservationForOrder: (
    reservationId: string,
    orderId: string,
  ) => boolean;

  unlinkReservationFromOrder: (
    reservationId: string,
    orderId: string,
  ) => boolean;

  getReservationById: (
    reservationId: string,
  ) => TableReservation | undefined;

  getReservationsForTable: (
    tableId: string,
  ) => TableReservation[];

  isTableAvailableForReservation: (
    tableId: string,
    slot: TableReservationSlot,
    excludeReservationId?: string,
  ) => boolean;

  hasConflictingReservationForTable: (
    tableId: string,
    slot: TableReservationSlot,
    excludeReservationId?: string,
  ) => boolean;

  getAvailableTablesForReservation: (
    slot: TableReservationSlot,
    partySize: number,
  ) => CafeTable[];
}

const ReservationContext =
  createContext<ReservationContextValue | undefined>(undefined);

// =========================================================
// TIME AND DATE HELPERS
// =========================================================

function convertToMinutes(time: string): number {
  if (
    typeof time !== "string" ||
    !/^\d{2}:\d{2}$/.test(time)
  ) {
    return NaN;
  }

  const [hours, minutes] = time.split(":").map(Number);

  if (
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return NaN;
  }

  return hours * 60 + minutes;
}

function minutesToTime(totalMinutes: number): string | null {
  if (
    !Number.isInteger(totalMinutes) ||
    totalMinutes < 0 ||
    totalMinutes >= 1440
  ) {
    return null;
  }

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function isValidReservationSlot(
  slot: TableReservationSlot,
): boolean {
  if (
    !slot ||
    typeof slot.date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(slot.date)
  ) {
    return false;
  }

  const [year, month, day] = slot.date.split("-").map(Number);

  const calendarDate = new Date(0);
  calendarDate.setUTCHours(0, 0, 0, 0);
  calendarDate.setUTCFullYear(year, month - 1, day);

  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    return false;
  }

  const startMinutes = convertToMinutes(slot.startTime);
  const endMinutes = convertToMinutes(slot.endTime);

  return (
    Number.isFinite(startMinutes) &&
    Number.isFinite(endMinutes) &&
    endMinutes > startMinutes
  );
}

function isWithinOperatingHours(
  slot: TableReservationSlot,
  openingTime: string,
  closingTime: string,
): boolean {
  if (!isValidReservationSlot(slot)) {
    return false;
  }

  const start = convertToMinutes(slot.startTime);
  const end = convertToMinutes(slot.endTime);
  const opening = convertToMinutes(openingTime);
  const closing = convertToMinutes(closingTime);

  if (
    ![start, end, opening, closing].every(Number.isFinite) ||
    closing <= opening
  ) {
    return false;
  }

  return start >= opening && end <= closing;
}

function isWithinConfiguredMealPeriod(
  slot: TableReservationSlot,
  lunchStartTime: string,
  lunchEndTime: string,
  dinnerStartTime: string,
  dinnerEndTime: string,
  slotIntervalMinutes: number,
): boolean {
  if (!isValidReservationSlot(slot)) {
    return false;
  }

  const lunchStart = convertToMinutes(lunchStartTime);
  const lunchEnd = convertToMinutes(lunchEndTime);
  const dinnerStart = convertToMinutes(dinnerStartTime);
  const dinnerEnd = convertToMinutes(dinnerEndTime);
  const start = convertToMinutes(slot.startTime);
  const end = convertToMinutes(slot.endTime);

  if (
    ![
      lunchStart,
      lunchEnd,
      dinnerStart,
      dinnerEnd,
      start,
      end,
    ].every(Number.isFinite) ||
    !Number.isInteger(slotIntervalMinutes) ||
    slotIntervalMinutes < 5 ||
    slotIntervalMinutes > 120 ||
    lunchStart >= lunchEnd ||
    dinnerStart >= dinnerEnd ||
    lunchEnd > dinnerStart
  ) {
    return false;
  }

  const fitsLunch = start >= lunchStart && end <= lunchEnd;
  const fitsDinner = start >= dinnerStart && end <= dinnerEnd;

  if (!fitsLunch && !fitsDinner) {
    return false;
  }

  const selectedMealStart = fitsLunch ? lunchStart : dinnerStart;

  return (
    (start - selectedMealStart) % slotIntervalMinutes === 0
  );
}

// =========================================================
// PAYMENT VALIDATION
// =========================================================

function isValidReservationPayment(
  payment: ReservationPayment,
  reservationAmount: number,
  partialPaymentAmount: number,
  paymentRequired: boolean,
): boolean {
  if (
    !Number.isFinite(reservationAmount) ||
    reservationAmount < 0 ||
    !Number.isFinite(partialPaymentAmount) ||
    partialPaymentAmount < 0 ||
    partialPaymentAmount > reservationAmount ||
    payment.amountDue !== reservationAmount ||
    !Number.isFinite(payment.amountPaid) ||
    payment.amountPaid < 0 ||
    payment.amountPaid > payment.amountDue ||
    payment.status === "refunded"
  ) {
    return false;
  }

  if (payment.amountPaid === 0) {
    if (
      payment.method !== "no-payment" ||
      payment.transactionId ||
      payment.paidAt
    ) {
      return false;
    }

    return !paymentRequired;
  }

  if (
    !["upi", "card", "cash"].includes(payment.method) ||
    typeof payment.transactionId !== "string" ||
    !payment.transactionId.trim() ||
    typeof payment.paidAt !== "string" ||
    !Number.isFinite(Date.parse(payment.paidAt))
  ) {
    return false;
  }

  if (payment.amountPaid === reservationAmount) {
    return reservationAmount > 0;
  }

  return (
    partialPaymentAmount > 0 &&
    partialPaymentAmount < reservationAmount &&
    payment.amountPaid === partialPaymentAmount
  );
}

// =========================================================
// FUTURE DATE VALIDATION
// =========================================================

function isReservationInFuture(
  slot: TableReservationSlot,
): boolean {
  if (!isValidReservationSlot(slot)) {
    return false;
  }

  const now = new Date();

  const today = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");

  if (slot.date < today) {
    return false;
  }

  if (slot.date > today) {
    return true;
  }

  const currentMinutes =
    now.getHours() * 60 + now.getMinutes();

  return convertToMinutes(slot.startTime) > currentMinutes;
}

function isWithinBookingWindow(
  slot: TableReservationSlot,
  bookingWindowDays: number,
): boolean {
  if (!isValidReservationSlot(slot)) {
    return false;
  }

  if (
    !Number.isInteger(bookingWindowDays) ||
    bookingWindowDays < 0
  ) {
    return false;
  }

  const now = new Date();

  const today = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  );

  const lastBookableDate = new Date(today);

  lastBookableDate.setDate(
    lastBookableDate.getDate() + bookingWindowDays,
  );

  const [year, month, day] = slot.date.split("-").map(Number);

  const bookingDate = new Date(year, month - 1, day);

  return (
    bookingDate >= today &&
    bookingDate <= lastBookableDate
  );
}

function applyDefaultReservationDuration(
  slot: TableReservationSlot,
  durationMinutes: number,
): TableReservationSlot | null {
  if (!isValidReservationSlot(slot)) {
    return null;
  }

  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 15 ||
    durationMinutes > 480
  ) {
    return null;
  }

  const startMinutes = convertToMinutes(slot.startTime);

  const endTime = minutesToTime(
    startMinutes + durationMinutes,
  );

  if (!endTime) {
    return null;
  }

  return {
    date: slot.date,
    startTime: slot.startTime,
    endTime,
  };
}

// =========================================================
// RESERVATION CONFLICT HELPERS
// =========================================================

function slotsOverlap(
  newSlot: TableReservationSlot,
  existingSlot: TableReservationSlot,
  turnoverBufferMinutes: number,
): boolean {
  if (
    !isValidReservationSlot(newSlot) ||
    !isValidReservationSlot(existingSlot)
  ) {
    return false;
  }

  if (newSlot.date !== existingSlot.date) {
    return false;
  }

  const newStart = convertToMinutes(newSlot.startTime);
  const newEnd = convertToMinutes(newSlot.endTime);

  const existingStart = convertToMinutes(
    existingSlot.startTime,
  );

  const existingEnd = convertToMinutes(
    existingSlot.endTime,
  );

  const safeBuffer = Number.isFinite(turnoverBufferMinutes)
    ? Math.max(0, turnoverBufferMinutes)
    : 0;

  const newProtectedEnd = newEnd + safeBuffer;
  const existingProtectedEnd = existingEnd + safeBuffer;

  return (
    newStart < existingProtectedEnd &&
    newProtectedEnd > existingStart
  );
}

// =========================================================
// RESERVATION PROVIDER
// =========================================================

export function ReservationProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { tables, updateTableStatus } = useTable();
  const { settings } = useSettings();
  const { user, role } = useAuth();

  const [reservations, setReservations] = useState<TableReservation[]>(
    loadRecentCustomerReservations,
  );
  const [reservationsLoaded, setReservationsLoaded] = useState<boolean>(false);

  // =======================================================
  // SYNCHRONOUS RESERVATION PROTECTION
  // =======================================================

  const reservationsRef = useRef(reservations);

  useEffect(() => {
    reservationsRef.current = reservations;
  }, [reservations]);

  useEffect(() => {
  let unsubscribeReservations: (() => void) | undefined;

  if (
    (role === "admin" || role === "staff") &&
    user &&
    !user.uid.startsWith("local-")
  ) {
    setReservationsLoaded(false);
    unsubscribeReservations = subscribeToStaffReservations(
      (nextReservations) => {
        reservationsRef.current = nextReservations;
        setReservations(nextReservations);
        setReservationsLoaded(true);
      },
      (error) => {
        setReservationsLoaded(true);
        console.error(
          "Failed to sync staff reservations:",
          error,
        );
      },
      db,
    );

    return () => {
      unsubscribeReservations?.();
    };
  }

  setReservationsLoaded(false);

  const unsubscribeAuth = onAuthStateChanged(
    customerAuth,
    (customerUser) => {
      unsubscribeReservations?.();
      unsubscribeReservations = undefined;

      if (!customerUser) {
        reservationsRef.current = [];
        setReservations([]);
        return;
      }

      unsubscribeReservations = subscribeToCustomerReservations(
        customerUser.uid,
        (nextReservations) => {
          const recentReservations = nextReservations.filter((item) =>
            isWithinCustomerBrowserWindow(item.createdAt),
          );
          reservationsRef.current = recentReservations;
          setReservations(recentReservations);
          saveCustomerReservationCache(recentReservations, "customer sync");
        },
        (error) => {
          console.error(
            "Failed to sync customer reservations:",
            error,
          );
        },
        customerDb,
      );
    },
  );

  return () => {
    unsubscribeAuth();
    unsubscribeReservations?.();
  };
}, [role, user]);

  // =======================================================
  // CENTRALIZED PERSISTENCE
  // =======================================================

  const persistReservations = (
    nextReservations: TableReservation[],
    operation: string,
  ): boolean => saveCustomerReservationCache(nextReservations, operation);

  // Automatically purge guest reservations once they pass the 1-hour browser window.
  useEffect(() => {
    if (role === "admin" || role === "staff" || reservations.length === 0) {
      return;
    }

    const nowMs = Date.now();
    const valid = reservations.filter((item) =>
      isWithinCustomerBrowserWindow(item.createdAt, nowMs),
    );
    if (valid.length !== reservations.length) {
      const timer = window.setTimeout(() => {
        reservationsRef.current = valid;
        setReservations(valid);
        saveCustomerReservationCache(valid, "expiry cleanup");
      }, 0);
      return () => window.clearTimeout(timer);
    }

    const earliestExpiryMs = Math.min(
      ...reservations.map(
        (item) =>
          new Date(item.createdAt).getTime() + CUSTOMER_BROWSER_DATA_TTL_MS,
      ),
    );
    if (!Number.isFinite(earliestExpiryMs)) {
      return;
    }

    const delayMs = Math.max(0, earliestExpiryMs - nowMs);
    const timer = window.setTimeout(() => {
      const remaining = reservationsRef.current.filter((item) =>
        isWithinCustomerBrowserWindow(item.createdAt),
      );
      reservationsRef.current = remaining;
      setReservations(remaining);
      if (remaining.length === 0) {
        try {
          localStorage.removeItem(RESERVATION_STORAGE_KEY);
        } catch {
          // Ignore storage cleanup errors.
        }
      } else {
        persistReservations(remaining, "expiry cleanup");
      }
    }, delayMs + 250);

    return () => window.clearTimeout(timer);
  }, [reservations, role]);
  const recordReservationEvent = (
    reservation: TableReservation,
    nextStatus: TableReservationStatus,
    title: string,
    description: string,
  ) => {
    recordStaffHistoryEvent({
      dedupeKey: `reservation-${reservation.id}-${nextStatus}`,
      category: "reservation",
      title,
      description,
      entityId: reservation.id,
    });
  };

  const isReservationBookingAllowed = (): boolean => {
    return (
      settings.restaurantOpen === true &&
      settings.reservationsEnabled === true
    );
  };

  // =======================================================
  // TABLE VALIDATION
  // =======================================================

  const isTableEnabledForReservation = (
    table: CafeTable | undefined,
  ): boolean => {
    return Boolean(table && table.isEnabled !== false);
  };

  // =======================================================
  // RESERVATION CONFLICT VALIDATION
  // =======================================================

  const hasConflictingReservationForTableInternal = (
    tableId: string,
    slot: TableReservationSlot,
    excludeReservationId?: string,
  ): boolean => {
    return reservationsRef.current.some((reservation) => {
      if (
        excludeReservationId &&
        reservation.id === excludeReservationId
      ) {
        return false;
      }

      if (
        reservation.status === "cancelled" ||
        reservation.status === "completed" ||
        reservation.status === "no-show"
      ) {
        return false;
      }

      if (reservation.tableId !== tableId) {
        return false;
      }

      return slotsOverlap(
        slot,
        reservation.slot,
        settings.reservationTurnoverBufferMinutes,
      );
    });
  };

  const isTableAvailableForReservationInternal = (
    tableId: string,
    slot: TableReservationSlot,
    excludeReservationId?: string,
  ): boolean => {
    if (!isReservationBookingAllowed()) {
      return false;
    }

    if (!isReservationInFuture(slot)) {
      return false;
    }

    if (
      !isWithinOperatingHours(
        slot,
        settings.restaurantOpeningTime,
        settings.restaurantClosingTime,
      )
    ) {
      return false;
    }

    if (
      !isWithinConfiguredMealPeriod(
        slot,
        settings.lunchStartTime,
        settings.lunchEndTime,
        settings.dinnerStartTime,
        settings.dinnerEndTime,
        settings.reservationSlotIntervalMinutes,
      )
    ) {
      return false;
    }

    const table = tables.find(
      (item) => item.id === tableId,
    );

    if (!isTableEnabledForReservation(table)) {
      return false;
    }

    return !hasConflictingReservationForTableInternal(
      tableId,
      slot,
      excludeReservationId,
    );
  };

  // =======================================================
  // CREATE RESERVATION
  // =======================================================

  const createReservation = async (
  input: CreateReservationInput,
): Promise<TableReservation | null> => {
    if (!input || typeof input !== "object") {
      return null;
    }

    const customerName =
      typeof input.customerName === "string"
        ? input.customerName.trim()
        : "";

    if (!customerName) {
      return null;
    }

    const partySize = Number(input.partySize);

    if (!Number.isInteger(partySize) || partySize <= 0) {
      return null;
    }

    const table = tables.find(
      (item) => item.id === input.tableId,
    );

    if (!table || !isTableEnabledForReservation(table)) {
      console.warn(
        "Reservation creation blocked: the selected table does not exist or is disabled.",
      );

      return null;
    }

    if (
      !Number.isInteger(table.capacity) ||
      table.capacity <= 0 ||
      partySize > table.capacity
    ) {
      return null;
    }

    const bookingSlot = applyDefaultReservationDuration(
      input.slot,
      settings.defaultReservationDurationMinutes,
    );

    if (
      !bookingSlot ||
      !isReservationInFuture(bookingSlot) ||
      !isWithinBookingWindow(
        bookingSlot,
        settings.reservationBookingWindowDays,
      )
    ) {
      console.warn(
        "Reservation creation blocked: invalid date, past time, or date outside the booking window.",
      );

      return null;
    }

    if (
      !isWithinOperatingHours(
        bookingSlot,
        settings.restaurantOpeningTime,
        settings.restaurantClosingTime,
      )
    ) {
      console.warn(
        "Reservation creation blocked: requested time is outside operating hours.",
      );

      return null;
    }

    if (
      input.status !== undefined &&
      input.status !== "pending"
    ) {
      return null;
    }

    if (
      !isTableAvailableForReservationInternal(
        input.tableId,
        bookingSlot,
      )
    ) {
      console.warn(
        "Reservation creation blocked because the table/time is unavailable or already booked.",
      );

      return null;
    }

    const configuredReservationAmount = Math.max(
      0,
      Number(settings.reservationAmount) || 0,
    );

    const configuredPartialPaymentAmount = Math.min(
      configuredReservationAmount,
      Math.max(
        0,
        Number(settings.reservationPartialPaymentAmount) || 0,
      ),
    );

    if (input.payment) {
      const rawAmountDue = Number(input.payment.amountDue);
      const rawAmountPaid = Number(input.payment.amountPaid);

      if (
        !Number.isFinite(rawAmountDue) ||
        !Number.isFinite(rawAmountPaid) ||
        rawAmountDue !== configuredReservationAmount ||
        rawAmountPaid < 0 ||
        rawAmountPaid > rawAmountDue
      ) {
        console.warn(
          "Reservation creation blocked: invalid payment amounts were supplied.",
        );

        return null;
      }
    }

    const payment = normalizePayment(
      input.payment ??
        createDefaultPayment(configuredReservationAmount),
    );

    if (
      !isValidReservationPayment(
        payment,
        configuredReservationAmount,
        configuredPartialPaymentAmount,
        settings.reservationPaymentRequired &&
          settings.upiPaymentsEnabled,
      )
    ) {
      console.warn(
        "Reservation creation blocked: payment details do not satisfy the current admin payment settings.",
      );

      return null;
    }

    const reservationId = await allocateSerialOrderId("reservation", customerDb);

    const reservation: TableReservation = {
      id: reservationId,
      tableId: input.tableId,

      ownerUid:
    typeof input.ownerUid === "string" &&
    input.ownerUid.trim()
      ? input.ownerUid.trim()
      : undefined,
      
      customerId:
        typeof input.customerId === "string" &&
        input.customerId.trim()
          ? input.customerId.trim()
          : undefined,

      customerName,
      customerPhone:
        typeof input.customerPhone === "string"
          ? input.customerPhone.trim()
          : "",
      partySize,
      slot: bookingSlot,
      status: "pending",
      payment,
      createdAt: new Date().toISOString(),
    };

    try {
  await createFirestoreReservation(
    reservation,
    customerDb,
    settings.reservationTurnoverBufferMinutes,
  );
} catch (error) {
  console.error(
    "Firestore reservation creation failed:",
    error,
  );
  return null;
}

const nextReservations = [
  ...reservationsRef.current,
  reservation,
];

// Local storage is only a cache.
// Firestore is the primary reservation record.
persistReservations(
  nextReservations,
  "reservation creation",
);

    reservationsRef.current = nextReservations;
    setReservations(nextReservations);

    recordReservationEvent(
      reservation,
      "pending",
      "Reservation Created",
      `Reservation ${reservation.id} was created for table ${table.number} on ${reservation.slot.date} from ${reservation.slot.startTime} to ${reservation.slot.endTime}.`,
    );

    return reservation;
  };

  // =======================================================
  // RESERVATION STATUS TRANSITION INTEGRITY
  // =======================================================

  const ALLOWED_RESERVATION_TRANSITIONS: Record<
    TableReservationStatus,
    readonly TableReservationStatus[]
  > = {
    pending: [
      "confirmed",
      "waiting",
      "cancelled",
      "no-show",
    ],
    confirmed: [
      "checked-in",
      "waiting",
      "cancelled",
      "no-show",
    ],
    waiting: [
      "checked-in",
      "cancelled",
      "no-show",
    ],
    "checked-in": ["completed", "cancelled"],
    cancelled: [],
    completed: [],
    "no-show": [],
  };

  // =======================================================
  // PERSISTENT STATUS UPDATE
  // =======================================================

  const updateReservationStatus = async (
  reservationId: string,
  nextStatus: TableReservationStatus,
): Promise<boolean> => {
  const currentReservations = reservationsRef.current;

  const reservation = currentReservations.find(
    (item) => item.id === reservationId,
  );

  if (!reservation) {
    return false;
  }

  // Never change a reservation while an order is linked,
  // except when completing its matching checked-in order.
  if (reservation.orderId && nextStatus !== "completed") {
    console.warn(
      "Reservation status update blocked because an order is still linked.",
      { reservationId, nextStatus },
    );
    return false;
  }

  if (
    reservation.orderId &&
    (reservation.status !== "checked-in" ||
      nextStatus !== "completed")
  ) {
    return false;
  }

  const allowedTransitions =
    ALLOWED_RESERVATION_TRANSITIONS[reservation.status];

  if (!allowedTransitions.includes(nextStatus)) {
    console.warn(
      `Invalid reservation transition: ${reservation.status} -> ${nextStatus}`,
    );
    return false;
  }

  const updatedReservation = {
    ...reservation,
    status: nextStatus,
  };

  // Real staff/admin sessions must save to Firestore first.
  const isLocalSession = user?.uid.startsWith("local-") === true;
  const isStaffSession =
    (role === "admin" || role === "staff") && !!user;

  if (isStaffSession && !isLocalSession) {
    try {
      await updateFirestoreReservation(updatedReservation, db);
    } catch (error) {
      console.error(
        "Failed to save reservation status to Firestore:",
        error,
      );
      return false;
    }
  } else if (!isLocalSession) {
    // Customer cancellation will get its own restricted
    // Firestore operation in the next step.
    return false;
  }

  const nextReservations = currentReservations.map((item) =>
    item.id === reservationId ? updatedReservation : item,
  );

  if (
    !persistReservations(
      nextReservations,
      `status update to ${nextStatus}`,
    )
  ) {
    return false;
  }

  reservationsRef.current = nextReservations;
  setReservations(nextReservations);

  return true;
};
 
  // =======================================================
  // AUTOMATIC RESERVATION EXPIRY
  // =======================================================

  const processAutomaticReservationExpiry = async () => {
    if (settings.reservationAutoExpiryEnabled !== true) {
      return;
    }

    const configuredGraceMinutes = Number(
      settings.reservationExpiryGraceMinutes,
    );

    const graceMinutes =
      Number.isInteger(configuredGraceMinutes) &&
      configuredGraceMinutes >= 1 &&
      configuredGraceMinutes <= 120
        ? configuredGraceMinutes
        : 5;

    const now = Date.now();

    const expiredReservations =
      reservationsRef.current.filter((reservation) => {
        if (
          !["pending", "confirmed", "waiting"].includes(
            reservation.status,
          )
        ) {
          return false;
        }

        if (reservation.orderId) {
          return false;
        }

        if (!isValidReservationSlot(reservation.slot)) {
          return false;
        }

        const slotEnd = new Date(
          `${reservation.slot.date}T${reservation.slot.endTime}:00`,
        );

        const slotEndTime = slotEnd.getTime();

        if (!Number.isFinite(slotEndTime)) {
          return false;
        }

        const expiryTime =
          slotEndTime + graceMinutes * 60 * 1000;

        return now >= expiryTime;
      });

    for (const expiredReservation of expiredReservations) {
      const currentReservation =
        reservationsRef.current.find(
          (item) => item.id === expiredReservation.id,
        );

      if (
        !currentReservation ||
        !["pending", "confirmed", "waiting"].includes(
          currentReservation.status,
        ) ||
        currentReservation.orderId
      ) {
        continue;
      }

      const detail: {
        reservationId: string;
        tableId: string;
        handled: boolean;
        success: boolean;
        reason?: string;
        completion?: Promise<boolean>;
        commitReservation: () => Promise<boolean>;
      } = {
        reservationId: currentReservation.id,
        tableId: currentReservation.tableId,
        handled: false,
        success: false,

        commitReservation: () => {
          const latest = reservationsRef.current.find(
            (item) => item.id === currentReservation.id,
          );

          if (
            !latest ||
            !["pending", "confirmed", "waiting"].includes(
              latest.status,
            ) ||
            latest.orderId
          ) {
            return Promise.resolve(false);
          }

          return updateReservationStatus(
            latest.id,
            "cancelled",
          );
        },
      };

      window.dispatchEvent(
        new CustomEvent(
          RESERVATION_AUTO_EXPIRY_REQUEST_EVENT,
          { detail },
        ),
      );

      if (detail.completion) {
        await detail.completion;
      }

      if (!detail.handled || !detail.success) {
        console.warn(
          "Automatic reservation expiry skipped because coordinated queue/table/reservation persistence failed.",
          {
            reservationId: currentReservation.id,
            reason: detail.reason,
          },
        );

        continue;
      }

      recordReservationEvent(
        currentReservation,
        "cancelled",
        "Reservation Automatically Expired",
        `Reservation ${currentReservation.id} expired after its scheduled end time and the configured ${graceMinutes}-minute grace period.`,
      );
    }
  };

  // =======================================================
  // AUTOMATIC EXPIRY SCHEDULER
  // =======================================================

  // Keep the latest expiry function available to the scheduler.
  const processAutomaticReservationExpiryRef = useRef(
    processAutomaticReservationExpiry,
  );

  // Refresh the function reference after every render.
  useEffect(() => {
    processAutomaticReservationExpiryRef.current =
      processAutomaticReservationExpiry;
  });

  useEffect(() => {
    if (settings.reservationAutoExpiryEnabled !== true) {
      return;
    }

    const initialCheck = window.setTimeout(() => {
      processAutomaticReservationExpiryRef.current();
    }, 0);

    const expiryInterval = window.setInterval(() => {
      processAutomaticReservationExpiryRef.current();
    }, 30 * 1000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        processAutomaticReservationExpiryRef.current();
      }
    };

    const handleWindowFocus = () => {
      processAutomaticReservationExpiryRef.current();
    };

    document.addEventListener(
      "visibilitychange",
      handleVisibilityChange,
    );

    window.addEventListener("focus", handleWindowFocus);

    return () => {
      window.clearTimeout(initialCheck);
      window.clearInterval(expiryInterval);

      document.removeEventListener(
        "visibilitychange",
        handleVisibilityChange,
      );

      window.removeEventListener(
        "focus",
        handleWindowFocus,
      );
    };
  }, [
    settings.reservationAutoExpiryEnabled,
    settings.reservationExpiryGraceMinutes,
  ]);

  // =======================================================
  // RESERVATION ↔ ORDER LINKING
  // =======================================================

  const linkReservationToOrder = async (
    reservationId: string,
    orderId: string,
  ): Promise<boolean> => {
    if (
      typeof reservationId !== "string" ||
      !reservationId.trim() ||
      typeof orderId !== "string" ||
      !orderId.trim()
    ) {
      return false;
    }

    const currentReservations = reservationsRef.current;

    const reservation = currentReservations.find(
      (item) => item.id === reservationId,
    );

    if (
      !reservation ||
      !["pending", "confirmed", "waiting", "checked-in"].includes(
        reservation.status,
      )
    ) {
      return false;
    }

    if (reservation.orderId) {
      return reservation.orderId === orderId;
    }

    const duplicateLink = currentReservations.some(
      (item) =>
        item.id !== reservationId &&
        item.orderId === orderId,
    );

    if (duplicateLink) {
      return false;
    }

    const isLocalSession = user?.uid.startsWith("local-") === true;
    const isStaffSession =
      (role === "admin" || role === "staff") && !!user;
    const firestoreOwnerUid =
      reservation.ownerUid ?? customerAuth.currentUser?.uid;

    if (!isLocalSession && firestoreOwnerUid) {
      try {
        await linkReservationOrderInFirestore(
          reservationId,
          firestoreOwnerUid,
          orderId,
          isStaffSession ? db : customerDb,
        );
      } catch (error) {
        console.error(
          "Failed to link reservation to order in Firestore:",
          error,
        );
        return false;
      }
    }

    const nextReservations = reservationsRef.current.map(
      (item) =>
        item.id === reservationId
          ? { ...item, orderId }
          : item,
    );

    if (
      !persistReservations(
        nextReservations,
        "linking reservation to order",
      )
    ) {
      return false;
    }

    reservationsRef.current = nextReservations;
    setReservations(nextReservations);

    recordStaffHistoryEvent({
      dedupeKey: `reservation-order-linked-${reservationId}-${orderId}`,
      category: "reservation",
      title: "Reservation Linked to Order",
      description: `Reservation ${reservationId} was linked to order ${orderId}.`,
      entityId: reservationId,
    });

    return true;
  };

  const recordReservationPayment = async (
    reservationId: string,
    amountPaid: number,
    method: ReservationPaymentMethod,
    transactionId?: string,
  ): Promise<boolean> => {
    const reservation = reservationsRef.current.find(
      (item) => item.id === reservationId,
    );

    if (!reservation) {
      return false;
    }

    const amountDue = Math.max(
      0,
      Number(reservation.payment?.amountDue ?? settings.reservationAmount) ||
        0,
    );

    const safePaid = Math.min(
      amountDue,
      Math.max(0, Number(amountPaid) || 0),
    );

    if (safePaid <= 0) {
      return false;
    }

    const updatedPayment = normalizePayment({
      amountDue,
      amountPaid: safePaid,
      method,
      transactionId:
        transactionId?.trim() ||
        reservation.payment?.transactionId ||
        `RESPAY-${Date.now().toString().slice(-6)}`,
      paidAt: new Date().toISOString(),
    });

    const updatedReservation: TableReservation = {
      ...reservation,
      payment: updatedPayment,
    };

    const isLocalSession = user?.uid.startsWith("local-") === true;
    const isStaffSession =
      (role === "admin" || role === "staff") && !!user;

    if (isStaffSession && !isLocalSession && reservation.ownerUid) {
      try {
        await updateFirestoreReservation(updatedReservation, db);
      } catch (error) {
        console.error(
          "Failed to persist reservation payment to Firestore:",
          error,
        );
        return false;
      }
    }

    const nextReservations = reservationsRef.current.map((item) =>
      item.id === reservationId ? updatedReservation : item,
    );

    if (
      !persistReservations(
        nextReservations,
        "recording reservation payment",
      )
    ) {
      return false;
    }

    reservationsRef.current = nextReservations;
    setReservations(nextReservations);

    recordStaffHistoryEvent({
      dedupeKey: `reservation-payment-${reservationId}-${safePaid}`,
      category: "reservation",
      title: "Reservation Advance Recorded",
      description: `Recorded ₹${safePaid} (${method.toUpperCase()}) for reservation ${reservationId}.`,
      entityId: reservationId,
    });

    return true;
  };

  const completeReservationForOrder = (
    reservationId: string,
    orderId: string,
  ): boolean => {
    const reservation = reservationsRef.current.find(
      (item) => item.id === reservationId,
    );

    if (
      !reservation ||
      reservation.orderId !== orderId ||
      reservation.status !== "checked-in"
    ) {
      return false;
    }

    if (
      !updateReservationStatus(
        reservationId,
        "completed",
      )
    ) {
      return false;
    }

    recordReservationEvent(
      reservation,
      "completed",
      "Reservation Completed",
      `Reservation ${reservationId} was completed with order ${orderId}.`,
    );

    return true;
  };

  const unlinkReservationFromOrder = (
    reservationId: string,
    orderId: string,
  ): boolean => {
    const currentReservations = reservationsRef.current;

    const reservation = currentReservations.find(
      (item) => item.id === reservationId,
    );

    if (
      !reservation ||
      reservation.orderId !== orderId
    ) {
      return false;
    }

    const nextReservations = currentReservations.map(
      (item) => {
        if (item.id !== reservationId) {
          return item;
        }

        const updatedReservation = { ...item };
        delete updatedReservation.orderId;

        return updatedReservation;
      },
    );

    if (
      !persistReservations(
        nextReservations,
        "unlinking reservation from order",
      )
    ) {
      return false;
    }

    reservationsRef.current = nextReservations;
    setReservations(nextReservations);

    recordStaffHistoryEvent({
      dedupeKey: `reservation-order-unlinked-${reservationId}-${orderId}`,
      category: "reservation",
      title: "Reservation Order Link Removed",
      description: `Order ${orderId} was cancelled and unlinked from reservation ${reservationId}.`,
      entityId: reservationId,
    });

    return true;
  };

  // =======================================================
  // CANCEL RESERVATION
  // =======================================================

  const cancelReservation = async (
    reservationId: string,
  ): Promise<boolean> => {
    const reservation = reservationsRef.current.find(
      (item) => item.id === reservationId,
    );

    if (!reservation) {
      return false;
    }

    const allowedTransitions =
      ALLOWED_RESERVATION_TRANSITIONS[reservation.status];

    if (!allowedTransitions.includes("cancelled")) {
      console.warn(
        `Reservation cancellation blocked for status: ${reservation.status}`,
      );

      return false;
    }

    const detail: {
      reservationId: string;
      tableId: string;
      handled: boolean;
      success: boolean;
      reason?: string;
      completion?: Promise<boolean>;
      commitReservation: () => Promise<boolean>;
    } = {
      reservationId,
      tableId: reservation.tableId,
      handled: false,
      success: false,

      commitReservation: () => {
        const latest = reservationsRef.current.find(
          (item) => item.id === reservationId,
        );

        if (
        !latest ||
        latest.orderId ||
        !ALLOWED_RESERVATION_TRANSITIONS[
          latest.status
        ].includes("cancelled")
      ) {
          return Promise.resolve(false);
        }

        return updateReservationStatus(
          reservationId,
          "cancelled",
        );
      },
    };

    window.dispatchEvent(
      new CustomEvent(
        RESERVATION_CANCEL_REQUEST_EVENT,
        { detail },
      ),
    );

    if (detail.completion) {
      await detail.completion;
    }

    if (!detail.handled || !detail.success) {
      console.warn(
        "Reservation cancellation stopped because coordinated queue/table/reservation persistence failed.",
        {
          reservationId,
          reason: detail.reason,
        },
      );

      return false;
    }

    recordReservationEvent(
      reservation,
      "cancelled",
      "Reservation Cancelled",
      `Reservation ${reservation.id} for table ${reservation.tableId} was cancelled.`,
    );

    return true;
  };

  // =======================================================
  // CONFIRM RESERVATION
  // =======================================================

  const confirmReservation = (
    reservationId: string,
  ): boolean => {
    const reservation = reservationsRef.current.find(
      (item) => item.id === reservationId,
    );

    if (!reservation || reservation.status !== "pending") {
      return false;
    }

    if (!isReservationInFuture(reservation.slot)) {
      return false;
    }

    if (
      !isTableAvailableForReservationInternal(
        reservation.tableId,
        reservation.slot,
        reservation.id,
      )
    ) {
      console.warn(
        "Reservation confirmation blocked because the restaurant, table, or time is unavailable.",
      );

      return false;
    }

    if (
      !updateReservationStatus(
        reservationId,
        "confirmed",
      )
    ) {
      return false;
    }

    recordReservationEvent(
      reservation,
      "confirmed",
      "Reservation Confirmed",
      `Reservation ${reservation.id} for table ${reservation.tableId} was confirmed.`,
    );

    return true;
  };

  // =======================================================
  // CHECK IN RESERVATION
  // =======================================================

  const checkInReservation = (
    reservationId: string,
  ): boolean => {
    const reservation = reservationsRef.current.find(
      (item) => item.id === reservationId,
    );

    if (
      !reservation ||
      !["confirmed", "waiting"].includes(reservation.status)
    ) {
      return false;
    }

    const table = tables.find(
      (item) => item.id === reservation.tableId,
    );

    if (!table || table.isEnabled === false) {
      console.warn(
        "Reservation check-in blocked: assigned table is missing or disabled.",
        {
          reservationId,
          tableId: reservation.tableId,
        },
      );

      return false;
    }

    if (
      table.status !== "available" &&
      table.status !== "reserved"
    ) {
      console.warn(
        "Reservation check-in blocked: assigned table is unavailable.",
        {
          reservationId,
          tableId: table.id,
          tableStatus: table.status,
        },
      );

      return false;
    }

    if (table.orderId) {
      console.warn(
        "Reservation check-in blocked: assigned table is already owned by an order.",
        {
          reservationId,
          tableId: table.id,
          orderId: table.orderId,
        },
      );

      return false;
    }

    if (
      !updateReservationStatus(
        reservationId,
        "checked-in",
      )
    ) {
      return false;
    }

    if (table.status === "available" && !table.orderId) {
      updateTableStatus(table.id, "reserved");
    }

    recordReservationEvent(
      reservation,
      "checked-in",
      "Reservation Checked In",
      `Reservation ${reservation.id} was checked in.`,
    );

    return true;
  };

  // =======================================================
  // ROLLBACK RESERVATION CHECK-IN
  // =======================================================

  const rollbackReservationCheckIn = (
    reservationId: string,
    previousStatus: TableReservationStatus,
  ): boolean => {
    const validPreviousStatuses: TableReservationStatus[] = [
      "pending",
      "confirmed",
      "waiting",
    ];

    if (!validPreviousStatuses.includes(previousStatus)) {
      console.warn(
        "Reservation check-in rollback blocked: invalid previous status.",
      );

      return false;
    }

    const reservation = reservationsRef.current.find(
      (item) => item.id === reservationId,
    );

    if (
      !reservation ||
      reservation.status !== "checked-in"
    ) {
      console.warn(
        "Reservation check-in rollback blocked: reservation is not checked in.",
      );

      return false;
    }

    const nextReservations = reservationsRef.current.map(
      (item) =>
        item.id === reservationId
          ? { ...item, status: previousStatus }
          : item,
    );

    if (
      !persistReservations(
        nextReservations,
        "reservation check-in rollback",
      )
    ) {
      return false;
    }

    reservationsRef.current = nextReservations;
    setReservations(nextReservations);

    console.info(
      `Reservation ${reservationId} restored to ${previousStatus}.`,
    );

    return true;
  };

  // =======================================================
  // MOVE RESERVATION TO WAITING
  // =======================================================

  const sendReservationToWaiting = (
    reservationId: string,
  ): boolean => {
    const reservation = reservationsRef.current.find(
      (item) => item.id === reservationId,
    );

    if (!reservation) {
      return false;
    }
    // Never cancel a reservation while an order is still linked.
      if (reservation.orderId) {
        console.warn(
          "Reservation cancellation blocked because an order is still linked.",
          { reservationId },
        );
        return false;
      }

    if (
      !updateReservationStatus(
        reservationId,
        "waiting",
      )
    ) {
      return false;
    }

    recordReservationEvent(
      reservation,
      "waiting",
      "Reservation Added to Waiting",
      `Reservation ${reservation.id} was moved to the waiting state.`,
    );

    return true;
  };

  // =======================================================
  // COMPLETE RESERVATION
  // =======================================================

  const completeReservation = (
    reservationId: string,
  ) => {
    const reservation = reservationsRef.current.find(
      (item) => item.id === reservationId,
    );

    if (!reservation) {
      return;
    }

    if (
      !updateReservationStatus(
        reservationId,
        "completed",
      )
    ) {
      return;
    }

    recordReservationEvent(
      reservation,
      "completed",
      "Reservation Completed",
      `Reservation ${reservationId} was completed.`,
    );
  };

  // =======================================================
  // MARK RESERVATION AS NO-SHOW
  // =======================================================

  const markReservationNoShow = (
    reservationId: string,
  ): boolean => {
    const reservation = reservationsRef.current.find(
      (item) => item.id === reservationId,
    );

    if (!reservation) {
      return false;
    }

    if (
      !updateReservationStatus(
        reservationId,
        "no-show",
      )
    ) {
      return false;
    }

    recordReservationEvent(
      reservation,
      "no-show",
      "Reservation Marked No-Show",
      `Reservation ${reservationId} was marked as a no-show.`,
    );

    return true;
  };

  // =======================================================
  // RESERVATION LOOKUPS
  // =======================================================

  const getReservationById = (
    reservationId: string,
  ) =>
    reservationsRef.current.find(
      (reservation) => reservation.id === reservationId,
    );

  const getReservationsForTable = (
    tableId: string,
  ) =>
    reservationsRef.current.filter(
      (reservation) => reservation.tableId === tableId,
    );

  // =======================================================
  // PUBLIC AVAILABILITY FUNCTIONS
  // =======================================================

  const isTableAvailableForReservation = (
    tableId: string,
    slot: TableReservationSlot,
    excludeReservationId?: string,
  ): boolean => {
    const bookingSlot = applyDefaultReservationDuration(
      slot,
      settings.defaultReservationDurationMinutes,
    );

    if (
      !bookingSlot ||
      !isWithinBookingWindow(
        bookingSlot,
        settings.reservationBookingWindowDays,
      )
    ) {
      return false;
    }

    return isTableAvailableForReservationInternal(
      tableId,
      bookingSlot,
      excludeReservationId,
    );
  };

  const hasConflictingReservationForTable = (
    tableId: string,
    slot: TableReservationSlot,
    excludeReservationId?: string,
  ): boolean => {
    if (!isValidReservationSlot(slot)) {
      return true;
    }

    if (!tables.some((table) => table.id === tableId)) {
      return true;
    }

    return hasConflictingReservationForTableInternal(
      tableId,
      slot,
      excludeReservationId,
    );
  };

  const getAvailableTablesForReservation = (
    slot: TableReservationSlot,
    partySize: number,
  ): CafeTable[] => {
    if (!isReservationBookingAllowed()) {
      return [];
    }

    if (!Number.isInteger(partySize) || partySize <= 0) {
      return [];
    }

    const bookingSlot = applyDefaultReservationDuration(
      slot,
      settings.defaultReservationDurationMinutes,
    );

    if (
      !bookingSlot ||
      !isReservationInFuture(bookingSlot) ||
      !isWithinBookingWindow(
        bookingSlot,
        settings.reservationBookingWindowDays,
      )
    ) {
      return [];
    }

    if (
      !isWithinOperatingHours(
        bookingSlot,
        settings.restaurantOpeningTime,
        settings.restaurantClosingTime,
      )
    ) {
      return [];
    }

    return tables.filter((table) => {
      if (!isTableEnabledForReservation(table)) {
        return false;
      }

      if (
        !Number.isInteger(table.capacity) ||
        table.capacity <= 0 ||
        table.capacity < partySize
      ) {
        return false;
      }

      return isTableAvailableForReservationInternal(
        table.id,
        bookingSlot,
      );
    });
  };

  // =======================================================
  // CONTEXT VALUE
  // =======================================================

  const value: ReservationContextValue = {
    reservations,
    reservationsLoaded,
    createReservation,
    cancelReservation,
    confirmReservation,
    checkInReservation,
    rollbackReservationCheckIn,
    sendReservationToWaiting,
    completeReservation,
    markReservationNoShow,

    linkReservationToOrder,
    recordReservationPayment,
    completeReservationForOrder,
    unlinkReservationFromOrder,

    getReservationById,
    getReservationsForTable,
    isTableAvailableForReservation,
    hasConflictingReservationForTable,
    getAvailableTablesForReservation,
  };

  return (
    <ReservationContext.Provider value={value}>
      {children}
    </ReservationContext.Provider>
  );
}

// =========================================================
// CUSTOM HOOK
// =========================================================

export function useReservation() {
  const context = useContext(ReservationContext);

  if (!context) {
    throw new Error(
      "useReservation must be used inside ReservationProvider",
    );
  }

  return context;
}
