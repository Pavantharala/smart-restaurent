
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

  // GST configuration (percentage)
  gstRate: number;

  // Gaming
  gamingDurationMinutes: number;
  gamingClosingCountdownMinutes: number;

  // Table cleaning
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

  // Automatic reservation expiry
  reservationAutoExpiryEnabled: boolean;
  reservationExpiryGraceMinutes: number;

  // Reservation Payment
  reservationAmount: number;
  reservationPartialPaymentAmount: number;
  reservationPaymentRequired: boolean;

  // Customer Notifications
  queueNotificationsEnabled: boolean;
  reservationNotificationsEnabled: boolean;

  // Lucky Draw
  luckyDrawEnabled: boolean;

  // =======================================================
  // PAYMENT CONFIGURATION
  // =======================================================

  // UPI dynamic QR configuration
  upiPaymentsEnabled: boolean;
  upiId: string;
  upiPayeeName: string;
  upiQrImage: string;
  paymentDisplayName: string;
  paymentInstructions: string;

// Other payment methods
  cardPaymentsEnabled: boolean;
  counterPaymentsEnabled: boolean;

  // Admin-managed custom menu categories
  customCategories?: {
    id: string;
    name: string;
    icon: string;
    description: string;
  }[];
}
