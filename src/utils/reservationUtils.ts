import type {
  ReservationPayment,
  ReservationPaymentMethod,
  ReservationPaymentStatus,
  TableReservation,
  TableReservationSlot,
  TableReservationStatus,
} from "../types/Table";

// =========================================================
// DEFAULT RESERVATION PAYMENT
// =========================================================

export function createDefaultPayment(
  amountDue = 0,
): ReservationPayment {
  return {
    amountDue,
    amountPaid: 0,
    status: "not-paid",
    method: "no-payment",
  };
}

// =========================================================
// PAYMENT DATA NORMALIZATION
// =========================================================

export function normalizePayment(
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

export function normalizeReservations(
  value: unknown,
): TableReservation[] {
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

        customerId:
          typeof reservation.customerId === "string" &&
          reservation.customerId.trim()
            ? reservation.customerId.trim()
            : undefined,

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