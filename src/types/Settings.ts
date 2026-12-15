
// =========================================================
// SMART CAFE - SETTINGS TYPES
// =========================================================

export type PromoBannerTheme =
  | "espresso"
  | "terracotta"
  | "amber"
  | "emerald"
  | "plum";

export type PromoBannerLayoutStyle =
  | "editorial-split"
  | "full-bleed"
  | "compact-strip";

export type PromoBannerTransitionStyle =
  | "slide"
  | "fade"
  | "zoom";

export interface PromoBanner {
  id: string;
  badge?: string;
  title: string;
  subtitle?: string;
  promoCode?: string;
  ctaLabel?: string;
  ctaLink?: string;
  imageUrl?: string;
  theme?: PromoBannerTheme;
  textColor?: string;
  layoutStyle?: PromoBannerLayoutStyle;
  active: boolean;
  sortOrder?: number;
}

export interface CafeSettings {
  // Restaurant information
  restaurantName: string;
  restaurantPhone: string;
  restaurantAddress: string;

  // Restaurant operating controls
  restaurantOpen: boolean;
  restaurantOpeningTime: string;
  restaurantClosingTime: string;
  enforceOperatingHours?: boolean;
  reservationsEnabled: boolean;
  dineInEnabled: boolean;
  takeawayEnabled: boolean;
  waitingLoungeEnabled: boolean;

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
  luckyDrawWinnerBannerEnabled: boolean;
  luckyDrawWinnerVisibleValue: number;
  luckyDrawWinnerVisibleUnit: "minutes" | "hours" | "days";
  luckyDrawAnnouncementTitle: string;
  luckyDrawAnnouncementMessage: string;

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

  // Admin-managed custom & disabled menu categories
  customCategories?: {
    id: string;
    name: string;
    icon: string;
    description: string;
  }[];
  disabledCategories?: string[];

  // Admin-managed external / future sales & delivery channels (e.g. Zomato, Swiggy)
  customOrderChannels?: string[];

  // Admin-managed Counter Settlement payment/platform buttons & extra settlement fields
  customSettlementModes?: string[];
  settlementFeatures?: {
    enableExtraDiscount?: boolean;
    enableParcelCharge?: boolean;
  };

  // Admin-managed Gallery showcase items, categories & display toggles
  galleryConfig?: import("./Gallery").GalleryConfig;

  // Admin-managed Google Review integration
  googleReviewEnabled?: boolean;
  googleReviewUrl?: string;

  // Admin-managed Sliding Promotional Banners
  promoBannersEnabled?: boolean;
  promoBannerAutoSlide?: boolean;
  promoBannerIntervalSeconds?: number;
  promoBannerDefaultStyle?: PromoBannerLayoutStyle;
  promoBannerTransition?: PromoBannerTransitionStyle;
  promoBanners?: PromoBanner[];
}
