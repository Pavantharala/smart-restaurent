// =========================================================
// SMART CAFE - SETTINGS TYPES
// =========================================================

export interface CafeSettings {
  // Restaurant information
  restaurantName: string;
  restaurantPhone: string;
  restaurantAddress: string;

  // Restaurant operating controls
  restaurantOpen: boolean;
  restaurantOpeningTime: string;
  restaurantClosingTime: string;
  reservationsEnabled: boolean;

  // Gaming
  gamingDurationMinutes: number;
  gamingClosingCountdownMinutes: number;

  cleaningDurationMinutes: number;
  // Waiting Lounge / Queue
  queueWaitTimePerPositionMinutes: number;
  queueProjectedUsageMinutes: number;

  // Reservation operating hours (24-hour format)
  lunchStartTime: string;
  lunchEndTime: string;
  dinnerStartTime: string;
  dinnerEndTime: string;
  reservationSlotIntervalMinutes: number;

  // Reservation rules
  reservationTurnoverBufferMinutes: number;
  reservationBookingWindowDays: number;
  defaultReservationDurationMinutes: number;

  // Reservation Payment
  reservationAmount: number;
  reservationPartialPaymentAmount: number;
  reservationPaymentRequired: boolean;

  // Customer Notifications
  queueNotificationsEnabled: boolean;
  reservationNotificationsEnabled: boolean;

  // Lucky Draw
  luckyDrawEnabled: boolean;
}