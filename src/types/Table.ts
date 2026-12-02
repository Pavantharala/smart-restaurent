// =========================================================
// SMART CAFE - TABLE TYPES
// =========================================================

// =========================================================
// PHYSICAL TABLE STATUS
// =========================================================

export type TableStatus =
  | "available"
  | "occupied"
  | "reserved"
  | "cleaning";

// =========================================================
// RESERVATION STATUS
// =========================================================

export type TableReservationStatus =
  | "pending"
  | "confirmed"
  | "waiting"
  | "checked-in"
  | "cancelled"
  | "completed"
  | "no-show";

// =========================================================
// RESERVATION PAYMENT STATUS
// =========================================================

export type ReservationPaymentStatus =
  | "not-paid"
  | "partially-paid"
  | "fully-paid"
  | "refunded";

// =========================================================
// RESERVATION PAYMENT METHOD
// =========================================================

export type ReservationPaymentMethod =
  | "no-payment"
  | "upi"
  | "card"
  | "cash";

// =========================================================
// RESERVATION TIME SLOT
// =========================================================

export interface TableReservationSlot {
  date: string;
  startTime: string;
  endTime: string;
}

// =========================================================
// RESERVATION PAYMENT
// =========================================================

export interface ReservationPayment {
  amountDue: number;
  amountPaid: number;
  status: ReservationPaymentStatus;
  method: ReservationPaymentMethod;
  transactionId?: string;
  paidAt?: string;
}

// =========================================================
// TABLE RESERVATION
// =========================================================

export interface TableReservation {
  id: string;
    // Firebase account that created this reservation.
  // Older reservations may not have this field.
  ownerUid?: string;
  tableId: string;

  // Optional customer profile association.
  // Existing guest reservations remain compatible.
  customerId?: string;

  customerName: string;
  customerPhone: string;
  partySize: number;
  slot: TableReservationSlot;
  status: TableReservationStatus;
  payment: ReservationPayment;
  orderId?: string;
  createdAt: string;
}

// =========================================================
// CAFE TABLE
// =========================================================

export interface CafeTable {
  id: string;
  number: number;
  capacity: number;
  status: TableStatus;
  qrToken: string;

  // Order currently associated with the table.
  orderId?: string;

  // Optional gaming station.
  gamingStationId?: string;

  // Controls whether the table accepts new bookings/orders.
  // Older saved tables default to enabled.
  isEnabled?: boolean;

  // Time when the table entered cleaning.
  // Used by the automatic 5-minute cleaning timer.
  cleaningStartedAt?: string;
}