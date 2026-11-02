
// =========================================================
// SMART CAFE - RESERVATION CONTEXT
// =========================================================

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
  type ReservationPaymentMethod,
  type ReservationPaymentStatus,
  type TableReservation,
  type TableReservationSlot,
  type TableReservationStatus,
} from "../types/Table";

import { useTable } from "./TableContext";
import { useSettings } from "./SettingsContext";
import { recordStaffHistoryEvent } from "../utils/staffHistory";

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
  sendReservationToWaiting: (reservationId: string) => boolean;
  completeReservation: (reservationId: string) => void;
  markReservationNoShow: (reservationId: string) => void;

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
// PAYMENT HELPERS
// =========================================================

function createDefaultPayment(amountDue = 0): ReservationPayment {
  return {
    amountDue,
    amountPaid: 0,
    status: "not-paid",
    method: "no-payment",
  };
}

function normalizePayment(
  payment?: Partial<ReservationPayment>,
): ReservationPayment {
  const rawAmountDue = Number(payment?.amountDue ?? 0);

  const amountDue = Number.isFinite(rawAmountDue)
    ? Math.max(rawAmountDue, 0)
    : 0;

  const rawAmountPaid = Number(payment?.amountPaid ?? 0);

  const safeAmountPaid = Number.isFinite(rawAmountPaid)
    ? Math.max(rawAmountPaid, 0)
    : 0;

  const amountPaid = Math.min(safeAmountPaid, amountDue);

  let status: ReservationPaymentStatus;

  if (payment?.status === "refunded") {
    status = "refunded";
  } else if (amountPaid <= 0) {
    status = "not-paid";
  } else if (amountDue > 0 && amountPaid >= amountDue) {
    status = "fully-paid";
  } else {
    status = "partially-paid";
  }

  const allowedMethods: ReservationPaymentMethod[] = [
    "no-payment",
    "upi",
    "card",
    "cash",
  ];

  let method: ReservationPaymentMethod =
    allowedMethods.includes(
      payment?.method as ReservationPaymentMethod,
    )
      ? (payment?.method as ReservationPaymentMethod)
      : "no-payment";

  if (amountPaid <= 0) {
    method = "no-payment";
  }

  return {
    amountDue,
    amountPaid,
    status,
    method,
    transactionId: payment?.transactionId,
    paidAt: payment?.paidAt,
  };
}

// =========================================================
// RESERVATION DATA NORMALIZATION
// =========================================================

function normalizeReservations(value: unknown): TableReservation[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter(
      (reservation): reservation is Record<string, unknown> =>
        reservation !== null &&
        typeof reservation === "object" &&
        !Array.isArray(reservation),
    )
    .map((reservation) => {
      const rawPartySize = Number(reservation.partySize);

      const partySize =
        Number.isInteger(rawPartySize) && rawPartySize > 0
          ? rawPartySize
          : 1;

      const rawSlot = reservation.slot as
        | Partial<TableReservationSlot>
        | undefined;

      const slot: TableReservationSlot = {
        date:
          typeof rawSlot?.date === "string"
            ? rawSlot.date
            : "",
        startTime:
          typeof rawSlot?.startTime === "string"
            ? rawSlot.startTime
            : "",
        endTime:
          typeof rawSlot?.endTime === "string"
            ? rawSlot.endTime
            : "",
      };

      const allowedStatuses: TableReservationStatus[] = [
        "pending",
        "confirmed",
        "waiting",
        "checked-in",
        "cancelled",
        "completed",
        "no-show",
      ];

      const status = allowedStatuses.includes(
        reservation.status as TableReservationStatus,
      )
        ? (reservation.status as TableReservationStatus)
        : "pending";

      return {
        ...(reservation as unknown as TableReservation),
        id:
          typeof reservation.id === "string"
            ? reservation.id
            : `RES-LEGACY-${Math.random().toString(36).slice(2)}`,
        tableId:
          typeof reservation.tableId === "string"
            ? reservation.tableId
            : "",
        customerName:
          typeof reservation.customerName === "string"
            ? reservation.customerName
            : "",
        customerPhone:
          typeof reservation.customerPhone === "string"
            ? reservation.customerPhone
            : "",
        partySize,
        slot,
        status,
        payment: normalizePayment(
          reservation.payment as
            | Partial<ReservationPayment>
            | undefined,
        ),
        createdAt:
          typeof reservation.createdAt === "string"
            ? reservation.createdAt
            : new Date().toISOString(),
      };
    });
}

// =========================================================
// TIME AND DATE HELPERS
// =========================================================

function convertToMinutes(time: string): number {
  if (typeof time !== "string" || !/^\d{2}:\d{2}$/.test(time)) {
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

// The reservation must fit completely within operating hours.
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

// A reservation must fit completely inside either configured meal period.
// Start times must also follow the admin-configured slot interval.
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
    ![lunchStart, lunchEnd, dinnerStart, dinnerEnd, start, end].every(
      Number.isFinite,
    ) ||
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

  return (start - selectedMealStart) % slotIntervalMinutes === 0;
}

// Payment details must match the amount configured by the administrator.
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
    payment.amountDue !== reservationAmount ||
    !Number.isFinite(payment.amountPaid) ||
    payment.amountPaid < 0 ||
    payment.amountPaid > payment.amountDue ||
    payment.status === "refunded"
  ) {
    return false;
  }

  if (payment.amountPaid > 0) {
    if (payment.method === "no-payment") {
      return false;
    }

    if (
      payment.amountPaid < payment.amountDue &&
      payment.amountPaid < partialPaymentAmount
    ) {
      return false;
    }
  }

  if (paymentRequired) {
    return (
      reservationAmount > 0 &&
      payment.amountPaid > 0 &&
      payment.method !== "no-payment"
    );
  }

  return true;
}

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

  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  return convertToMinutes(slot.startTime) > currentMinutes;
}

// The final bookable date is today plus the configured number of days.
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

// Set the end time using the duration configured by the admin.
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

  // Overnight reservations are not supported in this version.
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
  const existingStart = convertToMinutes(existingSlot.startTime);
  const existingEnd = convertToMinutes(existingSlot.endTime);

  const safeBuffer = Number.isFinite(turnoverBufferMinutes)
    ? Math.max(0, turnoverBufferMinutes)
    : 0;

  const newProtectedEnd = newEnd + safeBuffer;
  const existingProtectedEnd = existingEnd + safeBuffer;

  // A buffer is required between reservations, but not twice the buffer.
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

  // Keeps the latest reservations available immediately,
  // without waiting for React to re-render.
  const reservationsRef = useRef(reservations);

  // Keep the reference synchronized with React state.
  useEffect(() => {
    reservationsRef.current = reservations;
  }, [reservations]);

  // Persist reservations whenever React state changes.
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

  // Restaurant must be open and reservations enabled.
  const isReservationBookingAllowed = (): boolean => {
    return (
      settings.restaurantOpen === true &&
      settings.reservationsEnabled === true
    );
  };

  // Shared conflict logic. Terminal reservations do not block tables.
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

  // Shared availability validation for the requested slot.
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

    const table = tables.find((item) => item.id === tableId);

    if (!table || table.isEnabled === false) {
      return false;
    }

    return !hasConflictingReservationForTableInternal(
      tableId,
      slot,
      excludeReservationId,
    );
  };

  // =========================================================
  // CREATE RESERVATION
  // =========================================================

  const createReservation = (
    input: CreateReservationInput,
  ): TableReservation | null => {
    if (!input || typeof input !== "object") {
      return null;
    }

    if (!isReservationBookingAllowed()) {
      console.warn(
        "Reservation creation blocked: restaurant is closed or reservations are disabled.",
      );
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

    if (!table || table.isEnabled === false) {
      return null;
    }

    if (
      !Number.isInteger(table.capacity) ||
      table.capacity <= 0 ||
      partySize > table.capacity
    ) {
      return null;
    }

    // The admin-configured duration determines the saved end time.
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

    // Customer-created reservations may only start as pending.
    if (
      input.status !== undefined &&
      input.status !== "pending"
    ) {
      return null;
    }

    // Check the latest reservation reference before creation.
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
      Math.max(0, Number(settings.reservationPartialPaymentAmount) || 0),
    );

    // Reject malformed or overpaid raw values before normalization can clamp them.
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
      input.payment ?? createDefaultPayment(configuredReservationAmount),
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
      orderId: input.orderId,
      createdAt: new Date().toISOString(),
    };

    // Update the reference immediately.
    // A second rapid submission will now detect this booking.
    const nextReservations = [
      ...reservationsRef.current,
      reservation,
    ];

    reservationsRef.current = nextReservations;

    // Update React state and preserve localStorage persistence.
    setReservations(nextReservations);

    recordReservationEvent(
      reservation,
      "pending",
      "Reservation Created",
      `Reservation ${reservation.id} was created for table ${table.number} on ${reservation.slot.date} from ${reservation.slot.startTime} to ${reservation.slot.endTime}.`,
    );

    return reservation;
  };

  // =========================================================
  // UPDATE RESERVATION STATUS HELPER
  // =========================================================

  // Updates both the synchronous reference and React state.
  const updateReservationStatus = (
    reservationId: string,
    nextStatus: TableReservationStatus,
  ) => {
    const nextReservations = reservationsRef.current.map((item) =>
      item.id === reservationId
        ? { ...item, status: nextStatus }
        : item,
    );

    reservationsRef.current = nextReservations;
    setReservations(nextReservations);
  };

  // =========================================================
  // CANCEL RESERVATION
  // =========================================================

  const cancelReservation = (reservationId: string) => {
    const reservation = reservationsRef.current.find(
      (item) => item.id === reservationId,
    );

    if (
      !reservation ||
      reservation.status === "completed" ||
      reservation.status === "cancelled"
    ) {
      return;
    }

    updateReservationStatus(reservationId, "cancelled");

    recordReservationEvent(
      reservation,
      "cancelled",
      "Reservation Cancelled",
      `Reservation ${reservation.id} for table ${reservation.tableId} was cancelled.`,
    );
  };

  // =========================================================
  // CONFIRM RESERVATION
  // =========================================================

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

    updateReservationStatus(reservationId, "confirmed");

    recordReservationEvent(
      reservation,
      "confirmed",
      "Reservation Confirmed",
      `Reservation ${reservation.id} for table ${reservation.tableId} was confirmed.`,
    );

    return true;
  };

  // =========================================================
  // CHECK IN RESERVATION
  // =========================================================

  const checkInReservation = (
    reservationId: string,
  ): boolean => {
    const reservation = reservationsRef.current.find(
      (item) => item.id === reservationId,
    );

    if (
      !reservation ||
      !["pending", "confirmed", "waiting"].includes(
        reservation.status,
      )
    ) {
      return false;
    }

    updateReservationStatus(reservationId, "checked-in");

    recordReservationEvent(
      reservation,
      "checked-in",
      "Reservation Checked In",
      `Reservation ${reservation.id} was checked in.`,
    );

    return true;
  };

  // =========================================================
  // MOVE RESERVATION TO WAITING
  // =========================================================

  const sendReservationToWaiting = (
    reservationId: string,
  ): boolean => {
    const reservation = reservationsRef.current.find(
      (item) => item.id === reservationId,
    );

    if (
      !reservation ||
      !["pending", "confirmed"].includes(reservation.status)
    ) {
      return false;
    }

    updateReservationStatus(reservationId, "waiting");

    recordReservationEvent(
      reservation,
      "waiting",
      "Reservation Added to Waiting",
      `Reservation ${reservation.id} was moved to the waiting state.`,
    );

    return true;
  };

  // =========================================================
  // COMPLETE RESERVATION
  // =========================================================

  const completeReservation = (reservationId: string) => {
    const reservation = reservationsRef.current.find(
      (item) => item.id === reservationId,
    );

    if (
      !reservation ||
      reservation.status !== "checked-in"
    ) {
      return;
    }

    updateReservationStatus(reservationId, "completed");

    recordReservationEvent(
      reservation,
      "completed",
      "Reservation Completed",
      `Reservation ${reservation.id} was completed.`,
    );
  };

  // =========================================================
  // MARK RESERVATION AS NO-SHOW
  // =========================================================

  const markReservationNoShow = (reservationId: string) => {
    const reservation = reservationsRef.current.find(
      (item) => item.id === reservationId,
    );

    if (
      !reservation ||
      !["pending", "confirmed", "waiting"].includes(
        reservation.status,
      )
    ) {
      return;
    }

    updateReservationStatus(reservationId, "no-show");

    recordReservationEvent(
      reservation,
      "no-show",
      "Reservation Marked No-Show",
      `Reservation ${reservation.id} was marked as a no-show.`,
    );
  };

  // =========================================================
  // RESERVATION LOOKUPS
  // =========================================================

  const getReservationById = (reservationId: string) =>
    reservations.find(
      (reservation) => reservation.id === reservationId,
    );

  const getReservationsForTable = (tableId: string) =>
    reservations.filter(
      (reservation) => reservation.tableId === tableId,
    );

  // =========================================================
  // PUBLIC AVAILABILITY FUNCTIONS
  // =========================================================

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
      if (table.isEnabled === false) {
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

  // =========================================================
  // CONTEXT VALUE
  // =========================================================

  const value = useMemo<ReservationContextValue>(
    () => ({
      reservations,
      createReservation,
      cancelReservation,
      confirmReservation,
      checkInReservation,
      sendReservationToWaiting,
      completeReservation,
      markReservationNoShow,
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
