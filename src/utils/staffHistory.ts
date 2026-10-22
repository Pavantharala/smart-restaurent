// =========================================================
// SMART CAFE - STAFF HISTORY STORAGE
// =========================================================
//
// Stores historical events separately from operational data.
//
// IMPORTANT:
// - Does not change orders, queue, tables, or reservations.
// - Uses localStorage for this frontend-only implementation.
// - Does not store customer phone numbers or payment details.
// - Uses dedupeKey to avoid repeated event entries.
// =========================================================

import type {
  StaffHistoryCategory,
  StaffHistoryEvent,
} from "../types/StaffHistory";

export const STAFF_HISTORY_STORAGE_KEY =
  "smart-cafe-staff-history";

const MAX_HISTORY_EVENTS = 5000;

// =========================================================
// READ HISTORY
// =========================================================

export function getStaffHistoryEvents(): StaffHistoryEvent[] {
  try {
    const stored = localStorage.getItem(
      STAFF_HISTORY_STORAGE_KEY,
    );

    if (!stored) {
      return [];
    }

    const parsed: unknown = JSON.parse(stored);

    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
      .filter(isValidHistoryEvent)
      .sort(
        (a, b) =>
          new Date(b.timestamp).getTime() -
          new Date(a.timestamp).getTime(),
      );
  } catch (error) {
    console.error(
      "Failed to read Smart Cafe history:",
      error,
    );

    return [];
  }
}

// =========================================================
// VALIDATE HISTORY EVENT
// =========================================================

function isValidHistoryEvent(
  value: unknown,
): value is StaffHistoryEvent {
  if (!value || typeof value !== "object") {
    return false;
  }

  const event = value as Record<string, unknown>;

  const validCategories: StaffHistoryCategory[] = [
    "order",
    "queue",
    "table",
    "reservation",
  ];

  return (
    typeof event.id === "string" &&
    typeof event.title === "string" &&
    typeof event.description === "string" &&
    typeof event.timestamp === "string" &&
    !Number.isNaN(Date.parse(event.timestamp)) &&
    validCategories.includes(
      event.category as StaffHistoryCategory,
    )
  );
}

// =========================================================
// RECORD HISTORY EVENT
// =========================================================

export function recordStaffHistoryEvent(
  event: Omit<StaffHistoryEvent, "id" | "timestamp"> & {
    id?: string;
    timestamp?: string;
  },
): boolean {
  try {
    const existingEvents = getStaffHistoryEvents();

    // Prevent duplicate events when the same operation
    // is accidentally recorded more than once.
    if (
      event.dedupeKey &&
      existingEvents.some(
        (item) => item.dedupeKey === event.dedupeKey,
      )
    ) {
      return false;
    }

    const newEvent: StaffHistoryEvent = {
      ...event,
      id:
        event.id ??
        `history-${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 10)}`,
      timestamp: event.timestamp ?? new Date().toISOString(),
    };

    const updatedEvents = [
      newEvent,
      ...existingEvents,
    ].slice(0, MAX_HISTORY_EVENTS);

    localStorage.setItem(
      STAFF_HISTORY_STORAGE_KEY,
      JSON.stringify(updatedEvents),
    );

    // Custom event allows the current tab to refresh
    // its History page immediately after a new event.
    window.dispatchEvent(
      new CustomEvent("smart-cafe-history-updated"),
    );

    return true;
  } catch (error) {
    console.error(
      "Failed to record Smart Cafe history:",
      error,
    );

    return false;
  }
}

// =========================================================
// CLEAR HISTORY
// =========================================================
//
// Deliberately not exposed in the staff UI.
// History should not be accidentally deleted.
// =========================================================