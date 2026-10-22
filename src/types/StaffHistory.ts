// =========================================================
// SMART CAFE - STAFF HISTORY TYPES
// =========================================================
//
// Defines the structure of historical activity records.
//
// History is separate from active operational records.
// Recording history must not modify orders, tables,
// queue entries, or reservations.
// =========================================================

export type StaffHistoryCategory =
  | "order"
  | "queue"
  | "table"
  | "reservation";

export interface StaffHistoryEvent {
  // Unique identifier for this historical event.
  id: string;

  // Used to prevent recording the same event twice.
  dedupeKey?: string;

  // Category used by the History page filters.
  category: StaffHistoryCategory;

  // Short, readable event description.
  title: string;

  // Additional context, without private customer details.
  description: string;

  // ID of the related order, queue entry, table,
  // or reservation, where applicable.
  entityId?: string;

  // ISO timestamp of the event.
  timestamp: string;

  // Optional staff identifier, if the app provides one.
  staffId?: string;
}