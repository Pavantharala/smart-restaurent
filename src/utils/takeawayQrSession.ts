import { useSyncExternalStore } from "react";

const TAKEAWAY_QR_STORAGE_KEY = "smart-cafe-scanned-takeaway-qr";
const TAKEAWAY_QR_EVENT = "smart-cafe-takeaway-qr-change";

/**
 * Checks whether the current browser tab has an active Takeaway QR scan session.
 */
export function isTakeawayQrSessionActive(): boolean {
  try {
    return sessionStorage.getItem(TAKEAWAY_QR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Marks the current session as scanned from a Takeaway Counter QR code.
 */
export function activateTakeawayQrSession(): void {
  try {
    sessionStorage.setItem(TAKEAWAY_QR_STORAGE_KEY, "1");
    window.dispatchEvent(new Event(TAKEAWAY_QR_EVENT));
  } catch {
    // Ignore storage unavailability.
  }
}

/**
 * Clears the Takeaway QR session lock (e.g., when switching to Dine-In or after checkout).
 */
export function clearTakeawayQrSession(): void {
  try {
    if (sessionStorage.getItem(TAKEAWAY_QR_STORAGE_KEY) !== null) {
      sessionStorage.removeItem(TAKEAWAY_QR_STORAGE_KEY);
      window.dispatchEvent(new Event(TAKEAWAY_QR_EVENT));
    }
  } catch {
    // Ignore storage unavailability.
  }
}

/**
 * Returns the canonical URL embedded inside printed/counter Takeaway QR codes.
 */
export function buildTakeawayQrUrl(): string {
  return `${window.location.origin}/menu?takeaway=qr`;
}

/**
 * Checks whether URL search params contain an explicit Takeaway QR query flag.
 */
export function hasTakeawayQrQueryParam(search: string): boolean {
  const value = new URLSearchParams(search).get("takeaway")?.trim().toLowerCase();
  return value === "qr" || value === "1" || value === "true";
}

function subscribeTakeawayQrSession(callback: () => void): () => void {
  const handler = () => callback();
  window.addEventListener(TAKEAWAY_QR_EVENT, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(TAKEAWAY_QR_EVENT, handler);
    window.removeEventListener("storage", handler);
  };
}

/**
 * Subscribes a React component to Takeaway QR lock state in sessionStorage.
 */
export function useTakeawayQrSession() {
  const isTakeawayQrLocked = useSyncExternalStore(
    subscribeTakeawayQrSession,
    isTakeawayQrSessionActive,
    () => false,
  );

  return {
    isTakeawayQrLocked,
    activateTakeawayQr: activateTakeawayQrSession,
    clearTakeawayQr: clearTakeawayQrSession,
  };
}
