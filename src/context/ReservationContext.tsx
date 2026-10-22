// =========================================================
// SMART CAFE - RESERVATION CONTEXT
// =========================================================

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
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

function createDefaultPayment(): ReservationPayment {
  return {
    amountDue: 0,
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
// For example, a 30-day window permits dates through 30 days from today.
function isWithinBookingWindow(
  slot: TableReservationSlot,
  bookingWindowDays: number,
): boolean {
  if (!isValidReservationSlot(slot)) {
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
    return reservations.some((reservation) => {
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

    if (
      !isTableAvailableForReservationInternal(
        input.tableId,
        bookingSlot,
      )
    ) {
      console.warn(
        "Reservation creation blocked because the table/time is unavailable.",
      );
      return null;
    }

    const payment = normalizePayment(
      input.payment ?? createDefaultPayment(),
    );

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

    setReservations((current) => [...current, reservation]);

    recordReservationEvent(
      reservation,
      "pending",
      "Reservation Created",
      `Reservation ${reservation.id} was created for table ${table.number} on ${reservation.slot.date} from ${reservation.slot.startTime} to ${reservation.slot.endTime}.`,
    );

    return reservation;
  };

  // =========================================================
  // CANCEL RESERVATION
  // =========================================================

  const cancelReservation = (reservationId: string) => {
    const reservation = reservations.find(
      (item) => item.id === reservationId,
    );

    if (
      !reservation ||
      reservation.status === "completed" ||
      reservation.status === "cancelled"
    ) {
      return;
    }

    setReservations((current) =>
      current.map((item) =>
        item.id === reservationId
          ? { ...item, status: "cancelled" }
          : item,
      ),
    );

    recordReservationEvent(
      reservation,
      "cancelled",
      "Reservation Cancelled",
      `Reservation ${reservation.id} for table ${reservation.tableId} was cancelled.`,
    );
  };

  // =========================================================
  // CONFIRM RESERVATION
  // Existing bookings are not invalidated merely because
  // the admin later changes the booking window.
  // =========================================================

  const confirmReservation = (
    reservationId: string,
  ): boolean => {
    const reservation = reservations.find(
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

    setReservations((current) =>
      current.map((item) =>
        item.id === reservationId
          ? { ...item, status: "confirmed" }
          : item,
      ),
    );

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
    const reservation = reservations.find(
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

    setReservations((current) =>
      current.map((item) =>
        item.id === reservationId &&
        ["pending", "confirmed", "waiting"].includes(item.status)
          ? { ...item, status: "checked-in" }
          : item,
      ),
    );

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
    const reservation = reservations.find(
      (item) => item.id === reservationId,
    );

    if (
      !reservation ||
      !["pending", "confirmed"].includes(reservation.status)
    ) {
      return false;
    }

    setReservations((current) =>
      current.map((item) =>
        item.id === reservationId &&
        ["pending", "confirmed"].includes(item.status)
          ? { ...item, status: "waiting" }
          : item,
      ),
    );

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
    const reservation = reservations.find(
      (item) => item.id === reservationId,
    );

    if (
      !reservation ||
      reservation.status !== "checked-in"
    ) {
      return;
    }

    setReservations((current) =>
      current.map((item) =>
        item.id === reservationId &&
        item.status === "checked-in"
          ? { ...item, status: "completed" }
          : item,
      ),
    );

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
    const reservation = reservations.find(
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

    setReservations((current) =>
      current.map((item) =>
        item.id === reservationId &&
        ["pending", "confirmed", "waiting"].includes(item.status)
          ? { ...item, status: "no-show" }
          : item,
      ),
    );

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