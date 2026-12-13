import { useEffect, useState } from "react";

import type { LuckyDrawWinner } from "../types/LuckyDraw";
import type { CafeSettings } from "../types/Settings";

export type WinnerVisibilityUnit = CafeSettings["luckyDrawWinnerVisibleUnit"];

type WinnerVisibilitySettings = Pick<
  CafeSettings,
  | "luckyDrawWinnerBannerEnabled"
  | "luckyDrawWinnerVisibleValue"
  | "luckyDrawWinnerVisibleUnit"
>;

const UNIT_MULTIPLIER_MS: Record<WinnerVisibilityUnit, number> = {
  minutes: 60 * 1000,
  hours: 60 * 60 * 1000,
  days: 24 * 60 * 60 * 1000,
};

/** Converts the configured winner announcement duration into milliseconds (0 = no auto-expiry). */
export function getLuckyDrawVisibilityDurationMs(
  value: number,
  unit: WinnerVisibilityUnit,
): number {
  const safeValue = Number(value);
  if (!Number.isFinite(safeValue) || safeValue <= 0) {
    return 0;
  }
  const multiplier = UNIT_MULTIPLIER_MS[unit] ?? UNIT_MULTIPLIER_MS.hours;
  return Math.floor(safeValue) * multiplier;
}

/** Returns the epoch timestamp (ms) when a winner announcement expires for customers, or null if it does not auto-expire. */
export function getLuckyDrawWinnerExpiresAtMs(
  winner: LuckyDrawWinner | null,
  settings: WinnerVisibilitySettings,
): number | null {
  if (!winner?.drawnAt) {
    return null;
  }

  const durationMs = getLuckyDrawVisibilityDurationMs(
    settings.luckyDrawWinnerVisibleValue,
    settings.luckyDrawWinnerVisibleUnit,
  );

  if (durationMs <= 0) {
    return null;
  }

  const drawnAtMs = new Date(winner.drawnAt).getTime();
  if (!Number.isFinite(drawnAtMs)) {
    return null;
  }

  return drawnAtMs + durationMs;
}

/** Checks whether the winner banner should be displayed on customer-facing pages at `nowMs`. */
export function isLuckyDrawWinnerVisibleToCustomer(
  winner: LuckyDrawWinner | null,
  settings: WinnerVisibilitySettings,
  nowMs: number = Date.now(),
): boolean {
  if (!winner || settings.luckyDrawWinnerBannerEnabled === false) {
    return false;
  }

  const expiresAtMs = getLuckyDrawWinnerExpiresAtMs(winner, settings);
  if (expiresAtMs !== null && nowMs >= expiresAtMs) {
    return false;
  }

  return true;
}

/** React hook that automatically hides the customer banner as soon as the visible period completes. */
export function useLuckyDrawWinnerVisibility(
  winner: LuckyDrawWinner | null,
  settings: WinnerVisibilitySettings,
): {
  isVisible: boolean;
  expiresAtMs: number | null;
  isPeriodCompleted: boolean;
} {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const expiresAtMs = getLuckyDrawWinnerExpiresAtMs(winner, settings);

  useEffect(() => {
    if (expiresAtMs === null) {
      return;
    }

    const remainingMs = expiresAtMs - Date.now();
    // Clamp timeout delay below 32-bit signed max (~24.8 days) so long durations stay safe.
    const clampedDelay =
      remainingMs <= 0 ? 0 : Math.min(remainingMs + 250, 2_000_000_000);
    const timer = window.setTimeout(() => {
      setNowMs(Date.now());
    }, clampedDelay);

    return () => window.clearTimeout(timer);
  }, [expiresAtMs, winner?.orderId, winner?.drawnAt]);

  const isPeriodCompleted =
    expiresAtMs !== null && nowMs >= expiresAtMs;

  return {
    isVisible: isLuckyDrawWinnerVisibleToCustomer(winner, settings, nowMs),
    expiresAtMs,
    isPeriodCompleted,
  };
}
