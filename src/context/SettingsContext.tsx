
// =========================================================
// SMART CAFE - SETTINGS CONTEXT
// =========================================================

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { CafeSettings } from "../types/Settings";

const SETTINGS_STORAGE_KEY = "smart-cafe-settings";

// =========================================================
// DEFAULT SETTINGS
// =========================================================

const DEFAULT_SETTINGS: CafeSettings = {
  restaurantName: "Smart Cafe",
  restaurantPhone: "",
  restaurantAddress: "",

  restaurantOpen: true,
  restaurantOpeningTime: "09:00",
  restaurantClosingTime: "22:00",
  reservationsEnabled: true,

  gstRate: 5,

  gamingDurationMinutes: 60,
  gamingClosingCountdownMinutes: 5,

  cleaningDurationMinutes: 5,

  queueWaitTimePerPositionMinutes: 10,
  queueProjectedUsageMinutes: 60,

  lunchStartTime: "12:00",
  lunchEndTime: "18:00",
  dinnerStartTime: "18:00",
  dinnerEndTime: "22:00",
  reservationSlotIntervalMinutes: 30,

  reservationTurnoverBufferMinutes: 10,
  reservationBookingWindowDays: 30,
  defaultReservationDurationMinutes: 60,

  // Automatic reservation expiry
  reservationAutoExpiryEnabled: true,
  reservationExpiryGraceMinutes: 5,

  reservationAmount: 200,
  reservationPartialPaymentAmount: 100,
  reservationPaymentRequired: false,

  queueNotificationsEnabled: true,
  reservationNotificationsEnabled: true,

  luckyDrawEnabled: false,
};

// =========================================================
// CONTEXT TYPE
// =========================================================

interface SettingsContextType {
  settings: CafeSettings;
  updateSettings: (updates: Partial<CafeSettings>) => void;
  resetSettings: () => void;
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

// =========================================================
// NORMALIZE SAVED SETTINGS
// Older saved settings receive the new defaults.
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

    restaurantName:
      typeof merged.restaurantName === "string"
        ? merged.restaurantName
        : DEFAULT_SETTINGS.restaurantName,

    restaurantPhone:
      typeof merged.restaurantPhone === "string"
        ? merged.restaurantPhone
        : DEFAULT_SETTINGS.restaurantPhone,

    restaurantAddress:
      typeof merged.restaurantAddress === "string"
        ? merged.restaurantAddress
        : DEFAULT_SETTINGS.restaurantAddress,

    restaurantOpen:
      typeof merged.restaurantOpen === "boolean"
        ? merged.restaurantOpen
        : DEFAULT_SETTINGS.restaurantOpen,

    restaurantOpeningTime: normalizeTime(
      merged.restaurantOpeningTime,
      DEFAULT_SETTINGS.restaurantOpeningTime,
    ),

    restaurantClosingTime: normalizeTime(
      merged.restaurantClosingTime,
      DEFAULT_SETTINGS.restaurantClosingTime,
    ),

    reservationsEnabled:
      typeof merged.reservationsEnabled === "boolean"
        ? merged.reservationsEnabled
        : DEFAULT_SETTINGS.reservationsEnabled,

    gstRate: safeNumber(
      merged.gstRate,
      DEFAULT_SETTINGS.gstRate,
      0,
      100,
    ),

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

    cleaningDurationMinutes: safeInteger(
      merged.cleaningDurationMinutes,
      DEFAULT_SETTINGS.cleaningDurationMinutes,
      1,
      60,
    ),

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

    // Automatic reservation expiry
    reservationAutoExpiryEnabled:
      typeof merged.reservationAutoExpiryEnabled === "boolean"
        ? merged.reservationAutoExpiryEnabled
        : DEFAULT_SETTINGS.reservationAutoExpiryEnabled,

    reservationExpiryGraceMinutes: safeInteger(
      merged.reservationExpiryGraceMinutes,
      DEFAULT_SETTINGS.reservationExpiryGraceMinutes,
      1,
      120,
    ),

    reservationAmount,

    reservationPartialPaymentAmount: Math.min(
      reservationAmount,
      partialPaymentAmount,
    ),

    reservationPaymentRequired: Boolean(
      merged.reservationPaymentRequired,
    ),

    queueNotificationsEnabled: Boolean(
      merged.queueNotificationsEnabled,
    ),

    reservationNotificationsEnabled: Boolean(
      merged.reservationNotificationsEnabled,
    ),

    luckyDrawEnabled:
      typeof merged.luckyDrawEnabled === "boolean"
        ? merged.luckyDrawEnabled
        : DEFAULT_SETTINGS.luckyDrawEnabled,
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

function persistSettings(settings: CafeSettings): void {
  try {
    localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify(settings),
    );
  } catch (error) {
    console.error("Failed to save Smart Cafe settings:", error);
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

  useEffect(() => {
    persistSettings(settings);
  }, [settings]);

  const updateSettings = useCallback(
    (updates: Partial<CafeSettings>) => {
      const nextSettings = normalizeSettings({
        ...settings,
        ...updates,
      });

      persistSettings(nextSettings);
      setSettings(nextSettings);
    },
    [settings],
  );

  const resetSettings = useCallback(() => {
    const defaultSettings = { ...DEFAULT_SETTINGS };

    persistSettings(defaultSettings);
    setSettings(defaultSettings);
  }, []);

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
