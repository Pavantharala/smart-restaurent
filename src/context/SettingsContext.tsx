
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { onAuthStateChanged } from "firebase/auth";
import { useAuth } from "./AuthContext";
import { customerAuth, customerDb, db } from "../firebase";

import {
  savePublicSettings,
  subscribeToPublicSettings,
} from "../services/settingsFirestore";

import type { CafeSettings } from "../types/Settings";

const SETTINGS_STORAGE_KEY = "smart-cafe-settings";

// =========================================================
// DEFAULT SETTINGS
// =========================================================

const DEFAULT_SETTINGS: CafeSettings = {
  // Restaurant information
  restaurantName: "Aroma Bakery",
  restaurantPhone: "99514 94666",
  restaurantAddress:
    "# 3-1-778, Opp: Court, Vavilalapally, Karimnagar - 505 001",

  // Restaurant operating controls
  restaurantOpen: true,
  restaurantOpeningTime: "09:00",
  restaurantClosingTime: "22:00",
  reservationsEnabled: true,

  // GST configuration
  gstRate: 5,

  // Gaming
  gamingDurationMinutes: 60,
  gamingClosingCountdownMinutes: 5,

  // Table cleaning
  cleaningDurationMinutes: 5,

  // Waiting Lounge / Queue
  queueWaitTimePerPositionMinutes: 10,
  queueProjectedUsageMinutes: 60,

  // Reservation operating hours
  lunchStartTime: "12:00",
  lunchEndTime: "15:00",
  dinnerStartTime: "18:00",
  dinnerEndTime: "22:00",
  reservationSlotIntervalMinutes: 30,

  // Reservation rules
  reservationTurnoverBufferMinutes: 10,
  reservationBookingWindowDays: 30,
  defaultReservationDurationMinutes: 60,

  // Automatic reservation expiry
  reservationAutoExpiryEnabled: true,
  reservationExpiryGraceMinutes: 5,

  // Reservation payment
  reservationAmount: 200,
  reservationPartialPaymentAmount: 100,
  reservationPaymentRequired: false,

  // Customer notifications
  queueNotificationsEnabled: true,
  reservationNotificationsEnabled: true,

  // Lucky Draw
  luckyDrawEnabled: false,

  // Payment configuration
  upiPaymentsEnabled: false,
  upiId: "",
  upiPayeeName: "Aroma Bakery",
  upiQrImage: "",
  paymentDisplayName: "Aroma Bakery Payments",
  paymentInstructions:
    "Complete your payment using the payment option provided.",

  cardPaymentsEnabled: false,
  counterPaymentsEnabled: true,

  // Admin-managed custom categories
  customCategories: [],
};

// =========================================================
// CONTEXT TYPE
// =========================================================

interface SettingsContextType {
  settings: CafeSettings;

  updateSettings: (
    updates: Partial<CafeSettings>,
  ) => Promise<boolean>;

  resetSettings: () => Promise<boolean>;
}

const SettingsContext =
  createContext<SettingsContextType | undefined>(undefined);

// =========================================================
// VALIDATION HELPERS
// =========================================================

function normalizeTime(value: unknown, fallback: string): string {
  if (typeof value !== "string") {
    return fallback;
  }

  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    return fallback;
  }

  return value;
}

function safeNumber(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const number = Number(value);

  if (!Number.isFinite(number)) {
    return fallback;
  }

  return Math.max(minimum, Math.min(maximum, number));
}

function safeInteger(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const number = Number(value);

  if (!Number.isInteger(number)) {
    return fallback;
  }

  return Math.max(minimum, Math.min(maximum, number));
}

function safeBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function safeText(
  value: unknown,
  fallback: string,
  maximumLength: number,
): string {
  if (typeof value !== "string") {
    return fallback;
  }

  return value.trim().slice(0, maximumLength);
}

function normalizeUpiId(value: unknown): string {
  const upiId = safeText(value, "", 120);

  if (!upiId) {
    return "";
  }

  // Basic UPI ID format validation.
  const upiPattern =
    /^[A-Za-z0-9._-]{2,100}@[A-Za-z0-9.-]{2,64}$/;

  return upiPattern.test(upiId) ? upiId : "";
}

function normalizeLegacyBrandText(
  value: string,
  legacyValues: string[],
  replacement: string,
): string {
  const trimmed = value.trim();
  if (!trimmed || legacyValues.includes(trimmed.toLowerCase())) {
    return replacement;
  }
  return trimmed;
}

function normalizeCustomCategories(
  rawCategories: unknown,
): NonNullable<CafeSettings["customCategories"]> {
  if (!Array.isArray(rawCategories)) {
    return [];
  }

  const seen = new Set<string>();
  const valid: NonNullable<CafeSettings["customCategories"]> = [];

  for (const entry of rawCategories) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const id =
      typeof rec.id === "string"
        ? rec.id
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, "-")
            .replace(/^-+|-+$/g, "")
        : "";
    const name = typeof rec.name === "string" ? rec.name.trim() : "";

    if (!id || !name || seen.has(id)) continue;
    seen.add(id);

    valid.push({
      id,
      name: name.slice(0, 48),
      icon:
        typeof rec.icon === "string" && rec.icon.trim()
          ? rec.icon.trim().slice(0, 8)
          : "🍽️",
      description:
        typeof rec.description === "string"
          ? rec.description.trim().slice(0, 120)
          : "",
    });
  }

  return valid;
}

// =========================================================
// NORMALIZE SAVED SETTINGS
// =========================================================

function normalizeSettings(
  value: Partial<CafeSettings>,
): CafeSettings {
  const merged: CafeSettings = {
    ...DEFAULT_SETTINGS,
    ...value,
  };

  const reservationAmount = safeNumber(
    merged.reservationAmount,
    DEFAULT_SETTINGS.reservationAmount,
    0,
    10000000,
  );

  const partialPaymentAmount = safeNumber(
    merged.reservationPartialPaymentAmount,
    DEFAULT_SETTINGS.reservationPartialPaymentAmount,
    0,
    reservationAmount,
  );

  return {
    ...merged,

    // Restaurant information
    restaurantName: normalizeLegacyBrandText(
      safeText(
        merged.restaurantName,
        DEFAULT_SETTINGS.restaurantName,
        120,
      ),
      ["smart cafe", "smart restaurant", "smart restro", "smart-restaurent"],
      DEFAULT_SETTINGS.restaurantName,
    ),

    restaurantPhone:
      safeText(
        merged.restaurantPhone,
        DEFAULT_SETTINGS.restaurantPhone,
        30,
      ) || DEFAULT_SETTINGS.restaurantPhone,

    restaurantAddress:
      safeText(
        merged.restaurantAddress,
        DEFAULT_SETTINGS.restaurantAddress,
        500,
      ) || DEFAULT_SETTINGS.restaurantAddress,

    // Restaurant controls
    restaurantOpen: safeBoolean(
      merged.restaurantOpen,
      DEFAULT_SETTINGS.restaurantOpen,
    ),

    restaurantOpeningTime: normalizeTime(
      merged.restaurantOpeningTime,
      DEFAULT_SETTINGS.restaurantOpeningTime,
    ),

    restaurantClosingTime: normalizeTime(
      merged.restaurantClosingTime,
      DEFAULT_SETTINGS.restaurantClosingTime,
    ),

    reservationsEnabled: safeBoolean(
      merged.reservationsEnabled,
      DEFAULT_SETTINGS.reservationsEnabled,
    ),

    // GST
    gstRate: safeNumber(
      merged.gstRate,
      DEFAULT_SETTINGS.gstRate,
      0,
      100,
    ),

    // Gaming
    gamingDurationMinutes: safeNumber(
      merged.gamingDurationMinutes,
      DEFAULT_SETTINGS.gamingDurationMinutes,
      5,
      1440,
    ),

    gamingClosingCountdownMinutes: safeNumber(
      merged.gamingClosingCountdownMinutes,
      DEFAULT_SETTINGS.gamingClosingCountdownMinutes,
      0,
      60,
    ),

    // Cleaning
    cleaningDurationMinutes: safeInteger(
      merged.cleaningDurationMinutes,
      DEFAULT_SETTINGS.cleaningDurationMinutes,
      1,
      60,
    ),

    // Queue
    queueWaitTimePerPositionMinutes: safeNumber(
      merged.queueWaitTimePerPositionMinutes,
      DEFAULT_SETTINGS.queueWaitTimePerPositionMinutes,
      1,
      120,
    ),

    queueProjectedUsageMinutes: safeNumber(
      merged.queueProjectedUsageMinutes,
      DEFAULT_SETTINGS.queueProjectedUsageMinutes,
      5,
      1440,
    ),

    // Reservation operating hours
    lunchStartTime: normalizeTime(
      merged.lunchStartTime,
      DEFAULT_SETTINGS.lunchStartTime,
    ),

    lunchEndTime: normalizeTime(
      merged.lunchEndTime,
      DEFAULT_SETTINGS.lunchEndTime,
    ),

    dinnerStartTime: normalizeTime(
      merged.dinnerStartTime,
      DEFAULT_SETTINGS.dinnerStartTime,
    ),

    dinnerEndTime: normalizeTime(
      merged.dinnerEndTime,
      DEFAULT_SETTINGS.dinnerEndTime,
    ),

    reservationSlotIntervalMinutes: safeInteger(
      merged.reservationSlotIntervalMinutes,
      DEFAULT_SETTINGS.reservationSlotIntervalMinutes,
      5,
      120,
    ),

    // Reservation rules
    reservationTurnoverBufferMinutes: safeNumber(
      merged.reservationTurnoverBufferMinutes,
      DEFAULT_SETTINGS.reservationTurnoverBufferMinutes,
      0,
      120,
    ),

    reservationBookingWindowDays: safeInteger(
      merged.reservationBookingWindowDays,
      DEFAULT_SETTINGS.reservationBookingWindowDays,
      1,
      365,
    ),

    defaultReservationDurationMinutes: safeInteger(
      merged.defaultReservationDurationMinutes,
      DEFAULT_SETTINGS.defaultReservationDurationMinutes,
      15,
      480,
    ),

    // Automatic expiry
    reservationAutoExpiryEnabled: safeBoolean(
      merged.reservationAutoExpiryEnabled,
      DEFAULT_SETTINGS.reservationAutoExpiryEnabled,
    ),

    reservationExpiryGraceMinutes: safeInteger(
      merged.reservationExpiryGraceMinutes,
      DEFAULT_SETTINGS.reservationExpiryGraceMinutes,
      1,
      120,
    ),

    // Reservation payment
    reservationAmount,

    reservationPartialPaymentAmount: Math.min(
      reservationAmount,
      partialPaymentAmount,
    ),

    reservationPaymentRequired: safeBoolean(
      merged.reservationPaymentRequired,
      DEFAULT_SETTINGS.reservationPaymentRequired,
    ),

    // Notifications
    queueNotificationsEnabled: safeBoolean(
      merged.queueNotificationsEnabled,
      DEFAULT_SETTINGS.queueNotificationsEnabled,
    ),

    reservationNotificationsEnabled: safeBoolean(
      merged.reservationNotificationsEnabled,
      DEFAULT_SETTINGS.reservationNotificationsEnabled,
    ),

    // Lucky Draw
    luckyDrawEnabled: safeBoolean(
      merged.luckyDrawEnabled,
      DEFAULT_SETTINGS.luckyDrawEnabled,
    ),

    // Payment configuration
    upiPaymentsEnabled: safeBoolean(
      merged.upiPaymentsEnabled,
      DEFAULT_SETTINGS.upiPaymentsEnabled,
    ),

    upiId: normalizeUpiId(merged.upiId),

    upiPayeeName: normalizeLegacyBrandText(
      safeText(
        merged.upiPayeeName,
        DEFAULT_SETTINGS.upiPayeeName,
        100,
      ),
      ["smart cafe", "restro"],
      DEFAULT_SETTINGS.upiPayeeName,
    ),

    upiQrImage: safeText(
      merged.upiQrImage,
      DEFAULT_SETTINGS.upiQrImage,
      400000,
    ),

    paymentDisplayName: normalizeLegacyBrandText(
      safeText(
        merged.paymentDisplayName,
        DEFAULT_SETTINGS.paymentDisplayName,
        100,
      ),
      ["smart cafe payments"],
      DEFAULT_SETTINGS.paymentDisplayName,
    ),

    paymentInstructions: safeText(
      merged.paymentInstructions,
      DEFAULT_SETTINGS.paymentInstructions,
      500,
    ),

    cardPaymentsEnabled: safeBoolean(
      merged.cardPaymentsEnabled,
      DEFAULT_SETTINGS.cardPaymentsEnabled,
    ),

    counterPaymentsEnabled: safeBoolean(
      merged.counterPaymentsEnabled,
      DEFAULT_SETTINGS.counterPaymentsEnabled,
    ),

    customCategories: normalizeCustomCategories(merged.customCategories),
  };
}

// =========================================================
// LOAD SETTINGS FROM LOCAL STORAGE
// =========================================================

function loadSettings(): CafeSettings {
  try {
    const stored = localStorage.getItem(SETTINGS_STORAGE_KEY);

    if (!stored) {
      return { ...DEFAULT_SETTINGS };
    }

    const parsed: unknown = JSON.parse(stored);

    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return { ...DEFAULT_SETTINGS };
    }

    return normalizeSettings(parsed as Partial<CafeSettings>);
  } catch (error) {
    console.error("Failed to load Smart Cafe settings:", error);
    return { ...DEFAULT_SETTINGS };
  }
}

// =========================================================
// SAVE SETTINGS TO LOCAL STORAGE
// =========================================================

function persistSettings(settings: CafeSettings): boolean {
  try {
    localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify(settings),
    );

    return true;
  } catch (error) {
    console.error("Failed to save Smart Cafe settings:", error);
    return false;
  }
}

// =========================================================
// PROVIDER
// =========================================================

export function SettingsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [settings, setSettings] = useState<CafeSettings>(
    loadSettings,
  );

  const { user, role, loading, continueAsGuest } = useAuth();

  // =======================================================
  // CROSS-TAB SETTINGS SYNCHRONIZATION
  // =======================================================

  useEffect(() => {
    const handleStorageChange = (event: StorageEvent) => {
      if (event.key !== SETTINGS_STORAGE_KEY) {
        return;
      }

      if (event.newValue === null) {
        setSettings({ ...DEFAULT_SETTINGS });
        return;
      }

      try {
        const parsed: unknown = JSON.parse(event.newValue);

        if (
          typeof parsed !== "object" ||
          parsed === null ||
          Array.isArray(parsed)
        ) {
          console.error(
            "Invalid Smart Cafe settings received from another tab.",
          );
          return;
        }

        const normalizedSettings = normalizeSettings(
          parsed as Partial<CafeSettings>,
        );

        setSettings(normalizedSettings);
      } catch (error) {
        console.error(
          "Failed to synchronize Smart Cafe settings:",
          error,
        );
      }
    };

    window.addEventListener("storage", handleStorageChange);

    return () => {
      window.removeEventListener("storage", handleStorageChange);
    };
  }, []);

  // =======================================================
  // FIRESTORE SETTINGS SYNCHRONIZATION
  // =======================================================

  useEffect(() => {
    if (
      loading ||
      user?.uid.startsWith("local-")
    ) {
      return;
    }

    const startSubscription = (targetDb: typeof db) =>
      subscribeToPublicSettings(
        (remoteSettings) => {
          const normalizedSettings = normalizeSettings(
            remoteSettings,
          );

          persistSettings(normalizedSettings);
          setSettings(normalizedSettings);
        },
        () => {
          // No cloud settings document exists yet.
          // Preserve the existing local settings.
          console.info(
            "[Smart Cafe] Firestore settings document not created yet.",
          );
        },
        (error) => {
          console.error(
            "[Smart Cafe] Firestore settings sync failed:",
            error,
          );
        },
        targetDb,
      );

    if (user) {
      return startSubscription(db);
    }

    let cancelled = false;
    let unsubscribeSettings: (() => void) | undefined;

    const unsubscribeAuth = onAuthStateChanged(
      customerAuth,
      (customerUser) => {
        if (cancelled) return;

        if (!customerUser) {
          void continueAsGuest().catch((error) => {
            console.error(
              "[Smart Cafe] Customer settings guest auth failed:",
              error,
            );
          });
          return;
        }

        unsubscribeSettings?.();
        unsubscribeSettings = startSubscription(customerDb);
      },
    );

    return () => {
      cancelled = true;
      unsubscribeAuth();
      unsubscribeSettings?.();
    };
  }, [user, loading, continueAsGuest]);

  // =======================================================
  // CHECK LOCAL DEVELOPMENT ADMIN
  // =======================================================

  const isLocalDevelopmentAdmin =
    import.meta.env.DEV &&
    role === "admin" &&
    Boolean(user?.uid.startsWith("local-"));

  // =======================================================
  // UPDATE SETTINGS
  // =======================================================

  const updateSettings = useCallback(
    async (
      updates: Partial<CafeSettings>,
    ): Promise<boolean> => {
      const nextSettings = normalizeSettings({
        ...settings,
        ...updates,
      });

      // Local development Admin:
      // Save locally without attempting a cloud write.
      if (isLocalDevelopmentAdmin) {
        const savedSuccessfully = persistSettings(nextSettings);

        if (!savedSuccessfully) {
          return false;
        }

        setSettings(nextSettings);
        return true;
      }

      // Only a Firebase Admin can save cloud settings.
      if (role !== "admin" || !user) {
        console.error(
          "[Smart Cafe] Only an Admin can update settings.",
        );
        return false;
      }

      try {
        // Firestore security rules must verify the Admin role.
        await savePublicSettings(nextSettings, user.uid);

        // Cloud save succeeded. Keep a local fallback too.
        persistSettings(nextSettings);

        setSettings(nextSettings);
        return true;
      } catch (error) {
        console.error(
          "[Smart Cafe] Failed to update cloud settings:",
          error,
        );

        return false;
      }
    },
    [settings, isLocalDevelopmentAdmin, role, user],
  );

  // =======================================================
  // RESET SETTINGS
  // =======================================================

  const resetSettings = useCallback(
    async (): Promise<boolean> => {
      const defaultSettings = { ...DEFAULT_SETTINGS };

      // Local development Admin:
      // Reset only local settings.
      if (isLocalDevelopmentAdmin) {
        const savedSuccessfully = persistSettings(defaultSettings);

        if (!savedSuccessfully) {
          return false;
        }

        setSettings(defaultSettings);
        return true;
      }

      // Only a Firebase Admin can reset cloud settings.
      if (role !== "admin" || !user) {
        console.error(
          "[Smart Cafe] Only an Admin can reset settings.",
        );
        return false;
      }

      try {
        await savePublicSettings(defaultSettings, user.uid);

        persistSettings(defaultSettings);
        setSettings(defaultSettings);

        return true;
      } catch (error) {
        console.error(
          "[Smart Cafe] Failed to reset cloud settings:",
          error,
        );

        return false;
      }
    },
    [isLocalDevelopmentAdmin, role, user],
  );

  // =======================================================
  // CONTEXT VALUE
  // =======================================================

  const value = useMemo(
    () => ({
      settings,
      updateSettings,
      resetSettings,
    }),
    [settings, updateSettings, resetSettings],
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

// =========================================================
// CUSTOM HOOK
// =========================================================

export function useSettings() {
  const context = useContext(SettingsContext);

  if (!context) {
    throw new Error(
      "useSettings must be used inside SettingsProvider",
    );
  }

  return context;
}
