
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  type CafeTable,
  type ReservationPayment,
  type TableReservation,
  type TableReservationSlot,
  type TableReservationStatus,
} from "../types/Table";

import { useTable } from "./TableContext";
import { useSettings } from "./SettingsContext";
import { recordStaffHistoryEvent } from "../utils/staffHistory";

import {
  createDefaultPayment,
  normalizePayment,
  normalizeReservations,
} from "../utils/reservationUtils";

const RESERVATION_STORAGE_KEY = "smart-cafe-table-reservations";

// =========================================================
// INPUT TYPES
// =========================================================

export interface CreateReservationInput {
  tableId: string;
  customerName: string;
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

  createReservation: (
    input: CreateReservationInput,
  ) => TableReservation | null;

  cancelReservation: (reservationId: string) => void;
  confirmReservation: (reservationId: string) => boolean;
  checkInReservation: (reservationId: string) => boolean;

  rollbackReservationCheckIn: (
    reservationId: string,
    previousStatus: TableReservationStatus,
  ) => boolean;

  sendReservationToWaiting: (reservationId: string) => boolean;
  completeReservation: (reservationId: string) => void;
  markReservationNoShow: (reservationId: string) => void;

  linkReservationToOrder: (
    reservationId: string,
    orderId: string,
  ) => boolean;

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
  const { tables } = useTable();
  const { settings } = useSettings();

  const [reservations, setReservations] =
    useState<TableReservation[]>(() => {
      try {
        const stored = localStorage.getItem(
          RESERVATION_STORAGE_KEY,
        );

        return stored
          ? normalizeReservations(JSON.parse(stored))
          : [];
      } catch (error) {
        console.error("Failed to load reservations:", error);
        return [];
      }
    });

  // =======================================================
  // SYNCHRONOUS RESERVATION PROTECTION
  // =======================================================

  const reservationsRef = useRef(reservations);

  useEffect(() => {
    reservationsRef.current = reservations;
  }, [reservations]);

  useEffect(() => {
    try {
      localStorage.setItem(
        RESERVATION_STORAGE_KEY,
        JSON.stringify(reservations),
      );
    } catch (error) {
      console.error("Failed to save reservations:", error);
    }
  }, [reservations]);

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

  // This check is intentionally used for physical check-in.
  // It must NOT be used to decide future reservation availability.

  const isTablePhysicallyAvailable = (
    table: CafeTable | undefined,
  ): boolean => {
    if (!table || table.isEnabled === false) {
      return false;
    }

    if (table.orderId) {
      return false;
    }

    return (
      table.status === "available" ||
      table.status === "reserved"
    );
  };

  // Future reservations only require the table to be enabled.
  // Its current physical status may change before the booking date.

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

    // Current physical occupancy or cleaning does not block
    // a future reservation. Only disabled or missing tables do.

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

  const createReservation = (
    input: CreateReservationInput,
  ): TableReservation | null => {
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

    // Explicitly check that the table exists before using it.
    // Current physical occupancy does not block future bookings.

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

    // Final availability check includes enabled state,
    // date, time, meal period, and overlapping reservations.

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
        settings.reservationPaymentRequired,
      )
    ) {
      console.warn(
        "Reservation creation blocked: payment details do not satisfy the current admin payment settings.",
      );

      return null;
    }

    const reservation: TableReservation = {
      id: `RES-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      tableId: input.tableId,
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

    const nextReservations = [
      ...reservationsRef.current,
      reservation,
    ];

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
    "checked-in": ["completed"],
    cancelled: [],
    completed: [],
    "no-show": [],
  };

  // =======================================================
  // PERSISTENT STATUS UPDATE
  // =======================================================

  const updateReservationStatus = (
    reservationId: string,
    nextStatus: TableReservationStatus,
  ): boolean => {
    const currentReservations = reservationsRef.current;

    const reservation = currentReservations.find(
      (item) => item.id === reservationId,
    );

    if (!reservation) {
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

    const nextReservations = currentReservations.map(
      (item) =>
        item.id === reservationId
          ? { ...item, status: nextStatus }
          : item,
    );

    try {
      localStorage.setItem(
        RESERVATION_STORAGE_KEY,
        JSON.stringify(nextReservations),
      );
    } catch (error) {
      console.error(
        "Failed to persist reservation status update:",
        error,
      );

      return false;
    }

    reservationsRef.current = nextReservations;
    setReservations(nextReservations);

    return true;
  };

  // =======================================================
  // RESERVATION ↔ ORDER LINKING
  // =======================================================

  const linkReservationToOrder = (
    reservationId: string,
    orderId: string,
  ): boolean => {
    if (
      !reservationId ||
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
      reservation.status !== "checked-in"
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

    const nextReservations = currentReservations.map(
      (item) =>
        item.id === reservationId
          ? { ...item, orderId }
          : item,
    );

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

  const cancelReservation = (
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
        "cancelled",
      )
    ) {
      return;
    }

    recordReservationEvent(
      reservation,
      "cancelled",
      "Reservation Cancelled",
      `Reservation ${reservation.id} for table ${reservation.tableId} was cancelled.`,
    );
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

    if (!reservation) {
      return false;
    }

    const table = tables.find(
      (item) => item.id === reservation.tableId,
    );

    // Physical availability is still required at check-in.

    if (!isTablePhysicallyAvailable(table)) {
      console.warn(
        "Reservation check-in blocked: the assigned table is unavailable.",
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

    try {
      localStorage.setItem(
        RESERVATION_STORAGE_KEY,
        JSON.stringify(nextReservations),
      );
    } catch (error) {
      console.error(
        "Failed to persist reservation check-in rollback:",
        error,
      );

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
      `Reservation ${reservation.id} was completed.`,
    );
  };

  // =======================================================
  // MARK RESERVATION AS NO-SHOW
  // =======================================================

  const markReservationNoShow = (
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
        "no-show",
      )
    ) {
      return;
    }

    recordReservationEvent(
      reservation,
      "no-show",
      "Reservation Marked No-Show",
      `Reservation ${reservation.id} was marked as a no-show.`,
    );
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
      // Disabled tables are excluded, but current physical
      // occupancy/cleaning does not block a future reservation.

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

  const value = useMemo<ReservationContextValue>(
    () => ({
      reservations,
      createReservation,
      cancelReservation,
      confirmReservation,
      checkInReservation,
      rollbackReservationCheckIn,
      sendReservationToWaiting,
      completeReservation,
      markReservationNoShow,

      linkReservationToOrder,
      completeReservationForOrder,
      unlinkReservationFromOrder,

      getReservationById,
      getReservationsForTable,
      isTableAvailableForReservation,
      hasConflictingReservationForTable,
      getAvailableTablesForReservation,
    }),
    [
      reservations,
      tables,
      settings.restaurantOpen,
      settings.reservationsEnabled,
      settings.restaurantOpeningTime,
      settings.restaurantClosingTime,
      settings.lunchStartTime,
      settings.lunchEndTime,
      settings.dinnerStartTime,
      settings.dinnerEndTime,
      settings.reservationSlotIntervalMinutes,
      settings.reservationAmount,
      settings.reservationPartialPaymentAmount,
      settings.reservationPaymentRequired,
      settings.reservationTurnoverBufferMinutes,
      settings.reservationBookingWindowDays,
      settings.defaultReservationDurationMinutes,
    ],
  );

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
