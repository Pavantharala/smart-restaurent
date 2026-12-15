
// PART 1 — IMPORTS AND TYPES

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { QueueEntry, QueueStatus } from "../types/Queue";
import { onAuthStateChanged } from "firebase/auth";
import { customerAuth, customerDb, db } from "../firebase";
import { useAuth } from "./AuthContext";
import { useTable } from "./TableContext";
import { useReservation } from "./ReservationContext";
import { useSettings } from "./SettingsContext";
import { useOrder } from "./OrderContext";
import {
  saveFirestoreQueueEntry,
  subscribeToCustomerQueue,
  subscribeToStaffQueue,
  syncFirestoreQueueEntries,
} from "../services/queueFirestore";
import type { Order } from "../types/Order";

import {
  validateQueueEntryId,
  validateQueueOrderReference,
  validateQueueReservationReference,
} from "../utils/queueIntegrity";
import { recordStaffHistoryEvent } from "../utils/staffHistory";
import {
  CUSTOMER_BROWSER_DATA_TTL_MS,
  isWithinCustomerBrowserWindow,
} from "../utils/browserSessionTtl";

const QUEUE_STORAGE_KEY = "smart-cafe-queue";
const ORDERS_STORAGE_KEY = "smart-cafe-orders";

interface StoredQueueCache {
  expiresAt: number;
  entries: QueueEntry[];
}
const ORDER_LIFECYCLE_EVENT = "smart-cafe-order-lifecycle";

const RESERVATION_CANCEL_REQUEST_EVENT =
  "smart-cafe-reservation-cancel-request";

const RESERVATION_AUTO_EXPIRY_REQUEST_EVENT =
  "smart-cafe-reservation-auto-expiry-request";

const QUEUE_TOKEN_PREFIX = "WL";

interface ReservationTerminationDetail {
  reservationId?: string;
  tableId?: string;
  handled: boolean;
  success: boolean;
  reason?: string;
  completion?: Promise<boolean>;
  commitReservation: () => Promise<boolean> | boolean;
}

interface StoredOrderOwnershipReference {
  id: string;
  reservationId?: string;
}

interface QueueContextType {
  queue: QueueEntry[];
  queueLoaded: boolean;
  addToQueue: (input: {
    customerId: string;
    orderId?: string;
    order?: Order;
    reservationId?: string;
    partySize: number;
    notifyWhenReady?: boolean;
  }) => QueueEntry;
  getQueueEntryById: (queueEntryId: string) => QueueEntry | undefined;
  getQueueEntryByOrderId: (orderId: string) => QueueEntry | undefined;
  getQueueEntryByToken: (queueToken: string) => QueueEntry | undefined;
  updateQueueStatus: (queueEntryId: string, status: QueueStatus) => boolean;
  assignTable: (queueEntryId: string, tableId: string) => boolean;
  changeAssignedTable: (
    queueEntryId: string,
    newTableId: string,
  ) => boolean;
  markAsSeated: (queueEntryId: string) => boolean;
  cancelQueueEntry: (queueEntryId: string) => boolean;
  getWaitingEntries: () => QueueEntry[];
}

const QueueContext = createContext<QueueContextType | undefined>(undefined);

function normalizeQueueStatus(value: unknown): QueueStatus {
  if (
    value === "waiting" ||
    value === "table-ready" ||
    value === "seated" ||
    value === "completed" ||
    value === "cancelled"
  ) {
    return value;
  }

  return "waiting";
}

function normalizeQueue(value: unknown): QueueEntry[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((rawEntry, index) => {
    if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
      return [];
    }

    const entry = rawEntry as Record<string, unknown>;
    const partySize = Number(entry.partySize);
    const position = Number(entry.position);
    const wait = Number(entry.estimatedWaitMinutes);

    return [
      {
        ...entry,
        id:
          typeof entry.id === "string" && entry.id.trim()
            ? entry.id
            : `Q${Date.now()}-${index}`,
        queueToken:
          typeof entry.queueToken === "string" && entry.queueToken.trim()
            ? entry.queueToken
            : `${QUEUE_TOKEN_PREFIX}-${Date.now()}-${index}`,
        customerId:
          typeof entry.customerId === "string" && entry.customerId.trim()
            ? entry.customerId
            : `guest-${index}`,
        orderId: typeof entry.orderId === "string" ? entry.orderId : undefined,
        reservationId:
          typeof entry.reservationId === "string"
            ? entry.reservationId
            : undefined,
        partySize:
          Number.isFinite(partySize) && partySize > 0 ? partySize : 1,
        position:
          Number.isFinite(position) && position >= 0 ? position : 0,
        estimatedWaitMinutes:
          Number.isFinite(wait) && wait >= 0 ? wait : 0,
        joinedAt:
          typeof entry.joinedAt === "string"
            ? entry.joinedAt
            : new Date().toISOString(),
        status: normalizeQueueStatus(entry.status),
        assignedTableId:
          typeof entry.assignedTableId === "string"
            ? entry.assignedTableId
            : undefined,
        notifyWhenReady:
          typeof entry.notifyWhenReady === "boolean"
            ? entry.notifyWhenReady
            : true,
      } as QueueEntry,
    ];
  });
}

function padNumber(value: number): string {
  return String(value).padStart(2, "0");
}

function getLocalDateKey(date: Date): string {
  return [
    date.getFullYear(),
    padNumber(date.getMonth() + 1),
    padNumber(date.getDate()),
  ].join("-");
}

function getLocalTimeKey(date: Date): string {
  return [
    padNumber(date.getHours()),
    padNumber(date.getMinutes()),
  ].join(":");
}

function isValidQueueStatusTransition(
  currentStatus: QueueStatus,
  nextStatus: QueueStatus,
): boolean {
  if (currentStatus === nextStatus) return true;

  if (currentStatus === "waiting") {
    return nextStatus === "table-ready" || nextStatus === "cancelled";
  }

  if (currentStatus === "table-ready") {
    return nextStatus === "seated" || nextStatus === "cancelled";
  }

  if (currentStatus === "seated") {
    return nextStatus === "completed" || nextStatus === "cancelled";
  }

  return false;
}

function getQueueStatusForOrderStatus(
  currentQueueStatus: QueueStatus,
  orderStatus: string,
): QueueStatus | null {
  if (orderStatus === "cancelled") {
    if (
      currentQueueStatus === "waiting" ||
      currentQueueStatus === "table-ready" ||
      currentQueueStatus === "seated"
    ) {
      return "cancelled";
    }

    return null;
  }

  if (orderStatus === "completed" && currentQueueStatus === "seated") {
    return "completed";
  }

  return null;
}

// PART 2 — PROVIDER AND STABLE HELPERS

export function QueueProvider({ children }: { children: ReactNode }) {
  const { user, role, loading: authLoading } = useAuth();
  const { settings } = useSettings();
  const { getOrderById } = useOrder();

  const {
    updateTableStatus,
    setTableOrder,
    clearTableOrder,
    getTableById,
  } = useTable();

  const {
    reservations,
    hasConflictingReservationForTable,
    checkInReservation,
    rollbackReservationCheckIn,
  } = useReservation();

  const [queue, setQueue] = useState<QueueEntry[]>(() => {
    try {
      const saved = localStorage.getItem(QUEUE_STORAGE_KEY);
      if (!saved) return [];

      const nowMs = Date.now();
      const parsed = JSON.parse(saved) as
        | Partial<StoredQueueCache>
        | unknown[];

      let rawEntries: unknown[] = [];
      if (
        parsed &&
        !Array.isArray(parsed) &&
        typeof parsed === "object" &&
        typeof parsed.expiresAt === "number" &&
        Array.isArray(parsed.entries)
      ) {
        if (nowMs > parsed.expiresAt) {
          localStorage.removeItem(QUEUE_STORAGE_KEY);
          return [];
        }
        rawEntries = parsed.entries;
      } else {
        // Legacy untimestamped queue storage is purged when entries are older than 1 hour.
        rawEntries = Array.isArray(parsed) ? parsed : [];
      }

      const recent = normalizeQueue(rawEntries).filter((entry) =>
        isWithinCustomerBrowserWindow(entry.joinedAt, nowMs),
      );
      if (recent.length === 0) {
        localStorage.removeItem(QUEUE_STORAGE_KEY);
      }
      return recent;
    } catch (error) {
      console.error("Failed to load Smart Cafe queue:", error);
      return [];
    }
  });

  // Keep the latest queue available immediately, even before React rerenders.
  const queueRef = useRef<QueueEntry[]>(queue);
  const [queueLoaded, setQueueLoaded] = useState<boolean>(false);

  const saveQueue = useCallback((updatedQueue: QueueEntry[]): boolean => {
    try {
      const payload: StoredQueueCache = {
        expiresAt: Date.now() + CUSTOMER_BROWSER_DATA_TTL_MS,
        entries: updatedQueue,
      };
      localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch (error) {
      console.error("Failed to save Smart Cafe queue:", error);
      return false;
    }
  }, []);

  // Subscribe to shared Firestore queue entries.
  useEffect(() => {
    if (authLoading || user?.uid.startsWith("local-")) {
      return;
    }

    if ((role === "admin" || role === "staff") && user?.uid) {
      setQueueLoaded(false);
      return subscribeToStaffQueue(
        (sharedQueue) => {
          setQueueLoaded(true);
          if (sharedQueue.length === 0) return;
          saveQueue(sharedQueue);
          queueRef.current = sharedQueue;
          setQueue(sharedQueue);
        },
        (error) => {
          setQueueLoaded(true);
          console.error("Smart Cafe: Staff queue sync failed:", error);
        },
        db,
      );
    }
    setQueueLoaded(false);

    let unsubscribeQueue: (() => void) | undefined;

    const unsubscribeAuth = onAuthStateChanged(
      customerAuth,
      (customerUser) => {
        unsubscribeQueue?.();
        unsubscribeQueue = undefined;

        if (!customerUser) {
          return;
        }

        unsubscribeQueue = subscribeToCustomerQueue(
          customerUser.uid,
          (customerQueue) => {
            const recentRemote = customerQueue.filter((entry) =>
              isWithinCustomerBrowserWindow(entry.joinedAt),
            );
            const merged = queueRef.current.filter((item) =>
              isWithinCustomerBrowserWindow(item.joinedAt),
            );
            recentRemote.forEach((remoteEntry) => {
              const idx = merged.findIndex((item) => item.id === remoteEntry.id);
              if (idx >= 0) {
                merged[idx] = remoteEntry;
              } else {
                merged.push(remoteEntry);
              }
            });

            saveQueue(merged);
            queueRef.current = merged;
            setQueue(merged);
          },
          (error) => {
            console.error("Smart Cafe: Customer queue sync failed:", error);
          },
          customerDb,
        );
      },
    );

    return () => {
      unsubscribeAuth();
      unsubscribeQueue?.();
    };
  }, [authLoading, user?.uid, role, saveQueue]);

  const commitQueue = useCallback(
    (updatedQueue: QueueEntry[]): boolean => {
      const previousQueue = queueRef.current;

      if (!saveQueue(updatedQueue)) {
        console.warn(
          "Smart Cafe queue update cancelled because persistence failed.",
        );
        return false;
      }

      queueRef.current = updatedQueue;
      setQueue(updatedQueue);

      const changedEntries = updatedQueue.filter((entry) => {
        const prev = previousQueue.find((item) => item.id === entry.id);
        return !prev || JSON.stringify(prev) !== JSON.stringify(entry);
      });

      if (changedEntries.length > 0 && !user?.uid.startsWith("local-")) {
        if ((role === "admin" || role === "staff") && user?.uid) {
          void syncFirestoreQueueEntries(changedEntries, db).catch((error) => {
            console.error("Smart Cafe: Failed to sync queue to Firestore:", error);
          });
        } else if (customerAuth.currentUser?.uid) {
          const customerUid = customerAuth.currentUser.uid;
          changedEntries
            .filter((entry) => entry.ownerUid === customerUid)
            .forEach((entry) => {
              void saveFirestoreQueueEntry(entry, customerDb).catch((error) => {
                console.error(
                  "Smart Cafe: Failed to sync customer queue entry:",
                  error,
                );
              });
            });
        }
      }

      return true;
    },
    [saveQueue, role, user?.uid],
  );

  const recordQueueStatusChange = useCallback(
    (entry: QueueEntry, nextStatus: QueueStatus) => {
      if (entry.status === nextStatus) return;

      recordStaffHistoryEvent({
        dedupeKey: `queue-status-${entry.id}-${entry.status}-${nextStatus}`,
        category: "queue",
        title: "Queue Status Updated",
        description: `Queue token ${entry.queueToken} changed from ${entry.status} to ${nextStatus}.`,
        entityId: entry.id,
      });
    },
    [],
  );

  const safelyReleaseQueueTable = useCallback(
    (tableId: string): boolean => {
      const table = getTableById(tableId);

      if (!table) {
        console.warn(`Queue could not release table ${tableId}: not found.`);
        return false;
      }

      if (table.orderId) {
        console.warn(
          `Queue refused to release ${tableId}: owned by ${table.orderId}.`,
        );
        return false;
      }

      if (table.status !== "reserved") {
        console.warn(
          `Queue refused to release ${tableId}: status is ${table.status}.`,
        );
        return false;
      }

      updateTableStatus(tableId, "available");

      return getTableById(tableId)?.status === "available";
    },
    [getTableById, updateTableStatus],
  );

  const releaseTableForCancellation = useCallback(
    (tableId: string): boolean => {
      const table = getTableById(tableId);

      if (!table || table.status !== "reserved" || table.orderId) {
        console.warn(
          `Queue did not release table ${tableId} because it is missing, changed, or order-owned.`,
        );
        return false;
      }

      return safelyReleaseQueueTable(tableId);
    },
    [getTableById, safelyReleaseQueueTable],
  );

  const restoreReservedTable = useCallback(
    (
      tableId: string,
      expectedOrderId?: string,
      expectedStatus?: "occupied",
    ): boolean => {
      let table = getTableById(tableId);

      if (!table) {
        console.error(`Queue rollback failed: table ${tableId} was not found.`);
        return false;
      }

      if (expectedOrderId) {
        if (table.orderId !== expectedOrderId) {
          console.error("Queue rollback blocked: table order ownership changed.", {
            tableId,
            expectedOrderId,
            actualOrderId: table.orderId,
          });
          return false;
        }

        clearTableOrder(tableId, expectedOrderId);
        table = getTableById(tableId);
      } else if (table.orderId) {
        console.error("Queue rollback blocked: table is owned by an order.", {
          tableId,
          orderId: table.orderId,
        });
        return false;
      } else if (
        expectedStatus
          ? table.status !== expectedStatus
          : table.status !== "available" && table.status !== "reserved"
      ) {
        console.error(
          "Queue rollback blocked: table status changed and cannot be safely restored.",
          {
            tableId,
            status: table.status,
            expectedStatus,
          },
        );
        return false;
      }

      if (!table) return false;

      if (table.status !== "reserved") {
        updateTableStatus(tableId, "reserved");
      }

      const restoredTable = getTableById(tableId);

      const restored =
        restoredTable?.status === "reserved" && !restoredTable.orderId;

      if (!restored) {
        console.error(
          `Queue rollback could not restore table ${tableId} to reserved.`,
        );
      }

      return restored;
    },
    [getTableById, clearTableOrder, updateTableStatus],
  );

  // PART 3 — QUEUE STORAGE SYNCHRONIZATION

  useEffect(() => {
    const handleStorageChange = (event: StorageEvent) => {
      if (event.key !== QUEUE_STORAGE_KEY) return;

      if (!event.newValue) {
        queueRef.current = [];
        setQueue([]);
        return;
      }

      try {
        const updatedQueue = normalizeQueue(JSON.parse(event.newValue));

        queueRef.current = updatedQueue;
        setQueue(updatedQueue);
      } catch (error) {
        console.error("Failed to synchronize Smart Cafe queue:", error);
      }
    };

    window.addEventListener("storage", handleStorageChange);

    return () => {
      window.removeEventListener("storage", handleStorageChange);
    };
  }, []);

  const generateQueueToken = (orderId?: string): string => {
    if (orderId) {
      const numericPart = orderId.replace(/\D/g, "");

      if (numericPart) {
        const token = `${QUEUE_TOKEN_PREFIX}-${numericPart}`;

        if (!queue.some((entry) => entry.queueToken === token)) {
          return token;
        }
      }
    }

    return `${QUEUE_TOKEN_PREFIX}-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 6)}`;
  };

  const createProjectedQueueSlot = () => {
    const start = new Date();

    const end = new Date(
      start.getTime() + settings.queueProjectedUsageMinutes * 60 * 1000,
    );

    if (getLocalDateKey(start) !== getLocalDateKey(end)) {
      return null;
    }

    return {
      date: getLocalDateKey(start),
      startTime: getLocalTimeKey(start),
      endTime: getLocalTimeKey(end),
    };
  };

  const recalculateQueue = useCallback(
    (currentQueue: QueueEntry[]): QueueEntry[] => {
      let activePosition = 0;

      return currentQueue.map((entry) => {
        const active =
          entry.status === "waiting" || entry.status === "table-ready";

        if (!active) {
          return { ...entry, position: 0, estimatedWaitMinutes: 0 };
        }

        activePosition += 1;

        return {
          ...entry,
          position: activePosition,
          estimatedWaitMinutes:
            activePosition * settings.queueWaitTimePerPositionMinutes,
        };
      });
    },
    [settings.queueWaitTimePerPositionMinutes],
  );

  // PART 4 — ORDER LIFECYCLE SYNCHRONIZATION

  useEffect(() => {
    const handleOrderLifecycle = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          orderId?: string;
          status?: string;
          queueEntryId?: string;
        }>
      ).detail;

      if (!detail) return;

      const entry = detail.queueEntryId
        ? queue.find((item) => item.id === detail.queueEntryId)
        : detail.orderId
          ? queue.find((item) => item.orderId === detail.orderId)
          : undefined;

      if (!entry) return;

      if (
        detail.orderId &&
        entry.orderId &&
        detail.orderId !== entry.orderId
      ) {
        console.warn(
          "Queue lifecycle event ignored because the order IDs do not match.",
        );
        return;
      }

      const nextStatus = getQueueStatusForOrderStatus(
        entry.status,
        detail.status ?? "",
      );

      if (!nextStatus) return;

      const shouldReleaseTable =
        nextStatus === "cancelled" &&
        entry.status === "table-ready" &&
        !!entry.assignedTableId;

      if (shouldReleaseTable && entry.assignedTableId) {
        if (!releaseTableForCancellation(entry.assignedTableId)) {
          console.warn(
            "Order cancellation could not update its queue entry because the assigned table could not be released.",
          );
          return;
        }
      }

      const updatedQueue = recalculateQueue(
        queue.map((item) =>
          item.id === entry.id ? { ...item, status: nextStatus } : item,
        ),
      );

      if (!commitQueue(updatedQueue)) {
        if (shouldReleaseTable && entry.assignedTableId) {
          const restored = restoreReservedTable(entry.assignedTableId);

          if (!restored) {
            console.error(
              "Order lifecycle cancellation rollback failed: assigned table could not be restored.",
            );
          }
        }

        return;
      }

      recordQueueStatusChange(entry, nextStatus);
    };

    window.addEventListener(ORDER_LIFECYCLE_EVENT, handleOrderLifecycle);

    return () => {
      window.removeEventListener(ORDER_LIFECYCLE_EVENT, handleOrderLifecycle);
    };
  }, [
    queue,
    releaseTableForCancellation,
    recalculateQueue,
    commitQueue,
    restoreReservedTable,
    recordQueueStatusChange,
  ]);

  // PART 5 — CROSS-TAB ORDER STORAGE SYNCHRONIZATION

  useEffect(() => {
    const handleOrderStorageChange = (event: StorageEvent) => {
      if (event.key !== ORDERS_STORAGE_KEY || !event.newValue) return;

      try {
        const storedOrders: unknown = JSON.parse(event.newValue);
        if (!Array.isArray(storedOrders)) return;

        const validOrders = storedOrders.filter(
          (
            item,
          ): item is {
            id?: string;
            queueEntryId?: string;
            status?: string;
          } =>
            item !== null &&
            typeof item === "object" &&
            !Array.isArray(item) &&
            (typeof item.id === "string" ||
              typeof item.queueEntryId === "string") &&
            typeof item.status === "string",
        );

        let hasChanges = false;

        const changedEntries: {
          entry: QueueEntry;
          nextStatus: QueueStatus;
        }[] = [];

        const updatedQueue = queue.map((entry) => {
          const order = validOrders.find(
            (item) =>
              (entry.orderId && item.id === entry.orderId) ||
              entry.id === item.queueEntryId,
          );

          if (!order) return entry;

          if (
            entry.orderId &&
            order.id &&
            entry.orderId !== order.id
          ) {
            return entry;
          }

          const nextStatus = getQueueStatusForOrderStatus(
            entry.status,
            order.status ?? "",
          );

          if (!nextStatus || nextStatus === entry.status) return entry;

          hasChanges = true;
          changedEntries.push({ entry, nextStatus });

          return { ...entry, status: nextStatus };
        });

        if (!hasChanges) return;

        const releasedTables: string[] = [];
        const releasedTableIds = new Set<string>();

        for (const { entry, nextStatus } of changedEntries) {
          if (
            nextStatus !== "cancelled" ||
            entry.status !== "table-ready" ||
            !entry.assignedTableId
          ) {
            continue;
          }

          const tableId = entry.assignedTableId;

          if (releasedTableIds.has(tableId)) {
            continue;
          }

          if (!releaseTableForCancellation(tableId)) {
            console.warn(
              `Queue synchronization skipped cancellation for ${entry.id}: assigned table could not be released.`,
            );

            for (const releasedTableId of releasedTables) {
              const restored = restoreReservedTable(releasedTableId);

              if (!restored) {
                console.error(
                  `Cross-tab cancellation rollback failed for table ${releasedTableId}.`,
                );
              }
            }

            return;
          }

          releasedTables.push(tableId);
          releasedTableIds.add(tableId);
        }

        const recalculated = recalculateQueue(updatedQueue);

        if (!commitQueue(recalculated)) {
          for (const tableId of releasedTables) {
            const restored = restoreReservedTable(tableId);

            if (!restored) {
              console.error(
                `Cross-tab cancellation rollback failed for table ${tableId}.`,
              );
            }
          }

          return;
        }

        for (const { entry, nextStatus } of changedEntries) {
          recordQueueStatusChange(entry, nextStatus);
        }
      } catch (error) {
        console.error(
          "Smart Cafe: Failed to synchronize queue with orders:",
          error,
        );
      }
    };

    window.addEventListener("storage", handleOrderStorageChange);

    return () => {
      window.removeEventListener("storage", handleOrderStorageChange);
    };
  }, [
    queue,
    releaseTableForCancellation,
    recalculateQueue,
    commitQueue,
    restoreReservedTable,
    recordQueueStatusChange,
  ]);

  // PART 6 — ADD QUEUE ENTRY

  const addToQueue = (input: {
    customerId: string;
    orderId?: string;
    order?: Order;
    reservationId?: string;
    partySize: number;
    notifyWhenReady?: boolean;
  }): QueueEntry => {
    if (!input.customerId?.trim()) {
      throw new Error("A valid customer reference is required.");
    }

    if (!Number.isInteger(input.partySize) || input.partySize <= 0) {
      throw new Error("Party size must be a positive number.");
    }

    const linkedReservation = input.reservationId
      ? reservations.find(
          (reservation) => reservation.id === input.reservationId,
        )
      : undefined;

    if (input.reservationId && !linkedReservation) {
      throw new Error("The linked reservation could not be found.");
    }

    if (linkedReservation) {
      if (
        linkedReservation.status !== "pending" &&
        linkedReservation.status !== "confirmed"
      ) {
        throw new Error(
          "Only pending or confirmed reservations can be sent to the Waiting Lounge.",
        );
      }

      if (linkedReservation.partySize !== input.partySize) {
        throw new Error(
          "Queue party size does not match the reservation party size.",
        );
      }

      if (linkedReservation.orderId !== input.orderId) {
        throw new Error(
          "The queue order does not match the reservation's linked order.",
        );
      }
    }

    if (input.orderId) {
      const existingEntry = queue.find(
        (entry) => entry.orderId === input.orderId,
      );

      if (existingEntry) {
        const sameRequest =
          existingEntry.customerId === input.customerId &&
          existingEntry.reservationId === input.reservationId &&
          existingEntry.partySize === input.partySize;

        if (!sameRequest) {
          throw new Error(
            "This order already has a queue entry with different customer, reservation, or party details.",
          );
        }

        if (
          existingEntry.status !== "waiting" &&
          existingEntry.status !== "table-ready" &&
          existingEntry.status !== "seated"
        ) {
          throw new Error(
            "This order already has a historical queue entry. A new entry cannot be created for the same order.",
          );
        }

        return existingEntry;
      }
    }

    const orderError = validateQueueOrderReference(
      queue,
      input.orderId,
      input.order,
    );

    if (orderError) {
      console.warn(
        "Smart Cafe: Queue order validation failed:",
        orderError,
      );
      throw new Error(orderError);
    }

    const reservationError = validateQueueReservationReference(
      queue,
      input.reservationId,
    );

    if (reservationError) {
      console.warn(
        "Smart Cafe: Queue reservation validation failed:",
        reservationError,
      );
      throw new Error(reservationError);
    }

    const queueId = `Q${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;

    const idError = validateQueueEntryId(queue, queueId);

    if (idError) {
      console.error(
        "Smart Cafe: Queue ID validation failed:",
        idError,
      );
      throw new Error(idError);
    }

    const newEntry: QueueEntry = {
      id: queueId,
      queueToken: generateQueueToken(input.orderId),
      ownerUid:
    linkedReservation?.ownerUid ??
    input.order?.ownerUid ??
    customerAuth.currentUser?.uid ??
    undefined,
      customerId: input.customerId,
      orderId: input.orderId,
      reservationId: input.reservationId,
      partySize: input.partySize,
      position: 0,
      estimatedWaitMinutes: 0,
      joinedAt: new Date().toISOString(),
      status: "waiting",
      notifyWhenReady: input.notifyWhenReady ?? true,
    };

    const updatedQueue = recalculateQueue([
      ...queue,
      newEntry,
    ]);

    if (!commitQueue(updatedQueue)) {
      throw new Error(
        "Could not add customer to queue because saving failed.",
      );
    }

    recordStaffHistoryEvent({
      dedupeKey: `queue-created-${newEntry.id}`,
      category: "queue",
      title: "Queue Entry Created",
      description: `Queue token ${newEntry.queueToken} was added for a party of ${newEntry.partySize}.`,
      entityId: newEntry.id,
    });

    return (
      updatedQueue.find((entry) => entry.id === newEntry.id) ??
      newEntry
    );
  };

  // PART 7 — QUEUE LOOKUP AND STATUS UPDATE

  const getQueueEntryById = (id: string) =>
    queue.find((entry) => entry.id === id);

  const getQueueEntryByOrderId = (orderId: string) =>
    queue.find((entry) => entry.orderId === orderId);

  const getQueueEntryByToken = (token: string) =>
    queue.find((entry) => entry.queueToken === token);

  const updateQueueStatus = (
    queueEntryId: string,
    status: QueueStatus,
  ): boolean => {
    const entry = queue.find((item) => item.id === queueEntryId);

    if (!entry) {
      console.warn(`Queue entry ${queueEntryId} was not found.`);
      return false;
    }

    if (!isValidQueueStatusTransition(entry.status, status)) {
      console.warn(
        `Invalid queue status transition: ${entry.status} -> ${status}`,
      );
      return false;
    }

    if (
      (status === "table-ready" || status === "seated") &&
      !entry.assignedTableId
    ) {
      console.warn("A queue customer needs an assigned table first.");
      return false;
    }

    const shouldReleaseTable =
      status === "cancelled" &&
      entry.status === "table-ready" &&
      !!entry.assignedTableId;

    if (shouldReleaseTable && entry.assignedTableId) {
      if (!releaseTableForCancellation(entry.assignedTableId)) {
        console.warn(
          "Queue cancellation stopped because the assigned table could not be released.",
        );
        return false;
      }
    }

    const updatedQueue = recalculateQueue(
      queue.map((item) =>
        item.id === queueEntryId ? { ...item, status } : item,
      ),
    );

    if (!commitQueue(updatedQueue)) {
      if (shouldReleaseTable && entry.assignedTableId) {
        const restored = restoreReservedTable(entry.assignedTableId);

        if (!restored) {
          console.error(
            "Queue cancellation rollback failed: the table could not be restored.",
          );
        }
      }

      return false;
    }

    recordQueueStatusChange(entry, status);
    return true;
  };

  // PART 8 — TABLE RESERVATION PROTECTION

  const isTableProtectedByReservation = (
    tableId: string,
    excludeReservationId?: string,
  ): boolean => {
    const projectedSlot = createProjectedQueueSlot();

    if (!projectedSlot) return true;

    return hasConflictingReservationForTable(
      tableId,
      projectedSlot,
      excludeReservationId,
    );
  };

  // PART 9 — ASSIGN TABLE

  const assignTable = (
    queueEntryId: string,
    tableId: string,
  ): boolean => {
    const entry = queue.find((item) => item.id === queueEntryId);

    if (!entry) {
      console.warn(`Queue entry ${queueEntryId} was not found.`);
      return false;
    }

    if (entry.status !== "waiting") {
      console.warn("Only waiting customers can be assigned a table.");
      return false;
    }

    if (entry.reservationId) {
      const reservation = reservations.find(
        (item) => item.id === entry.reservationId,
      );

      if (
        !reservation ||
        reservation.tableId !== tableId ||
        reservation.status !== "waiting"
      ) {
        console.warn(
          "Assignment blocked: reservation must be waiting and use its designated table.",
          {
            queueEntryId,
            reservationId: entry.reservationId,
            requestedTableId: tableId,
          },
        );
        return false;
      }
    }

    const table = getTableById(tableId);

    if (!table) {
      console.warn(`Table ${tableId} was not found.`);
      return false;
    }

    if (
      table.isEnabled === false ||
      table.status !== "available" ||
      table.orderId
    ) {
      console.warn(`Table ${tableId} is not available.`);
      return false;
    }

    if (table.capacity < entry.partySize) {
      console.warn(`Table ${tableId} does not have enough capacity.`);
      return false;
    }

    if (isTableProtectedByReservation(tableId, entry.reservationId)) {
      console.warn(`Table ${tableId} conflicts with a reservation.`);
      return false;
    }

    updateTableStatus(tableId, "reserved");

    const reservedTable = getTableById(tableId);

    if (
      !reservedTable ||
      reservedTable.status !== "reserved" ||
      reservedTable.orderId
    ) {
      console.warn(
        "Table assignment stopped because reserving the table failed.",
      );
      return false;
    }

    const updatedQueue = recalculateQueue(
      queue.map((item) =>
        item.id === queueEntryId
          ? {
              ...item,
              status: "table-ready" as QueueStatus,
              assignedTableId: tableId,
            }
          : item,
      ),
    );

    if (!commitQueue(updatedQueue)) {
      const restored = safelyReleaseQueueTable(tableId);

      if (!restored) {
        console.error(
          "Queue assignment rollback failed: newly reserved table could not be released.",
          { queueEntryId, tableId },
        );
      }

      return false;
    }

    recordStaffHistoryEvent({
      dedupeKey: `queue-table-assigned-${queueEntryId}-${tableId}`,
      category: "queue",
      title: "Table Assigned",
      description: `Queue token ${entry.queueToken} was assigned a table.`,
      entityId: queueEntryId,
    });

    recordQueueStatusChange(entry, "table-ready");
    return true;
  };

  // PART 10 — CHANGE ASSIGNED TABLE

  const changeAssignedTable = (
    queueEntryId: string,
    newTableId: string,
  ): boolean => {
    const entry = queue.find((item) => item.id === queueEntryId);

    if (!entry) {
      console.warn(`Queue entry ${queueEntryId} was not found.`);
      return false;
    }

    if (entry.status !== "table-ready") {
      console.warn("Only table-ready queue entries can change tables.");
      return false;
    }

    if (entry.reservationId) {
      const reservation = reservations.find(
        (item) => item.id === entry.reservationId,
      );

      if (
        !reservation ||
        reservation.tableId !== newTableId ||
        reservation.status !== "waiting"
      ) {
        console.warn(
          "Reassignment blocked: reservation-linked customers must use their designated table.",
          {
            queueEntryId,
            reservationId: entry.reservationId,
            requestedTableId: newTableId,
          },
        );
        return false;
      }
    }

    const oldTableId = entry.assignedTableId;

    if (!oldTableId) {
      console.warn("No current table is assigned.");
      return false;
    }

    if (oldTableId === newTableId) {
      console.warn("The selected table is already assigned.");
      return false;
    }

    const oldTable = getTableById(oldTableId);

    if (!oldTable || oldTable.status !== "reserved" || oldTable.orderId) {
      console.warn(
        "Table reassignment stopped because the previous table is no longer safely reserved.",
      );
      return false;
    }

    const newTable = getTableById(newTableId);

    if (!newTable) {
      console.warn(`Table ${newTableId} was not found.`);
      return false;
    }

    if (
      newTable.isEnabled === false ||
      newTable.status !== "available" ||
      newTable.orderId
    ) {
      console.warn(`Table ${newTableId} is not available.`);
      return false;
    }

    if (newTable.capacity < entry.partySize) {
      console.warn(`Table ${newTableId} does not have enough capacity.`);
      return false;
    }

    if (isTableProtectedByReservation(newTableId, entry.reservationId)) {
      console.warn(`Table ${newTableId} conflicts with a reservation.`);
      return false;
    }

    updateTableStatus(newTableId, "reserved");

    const reservedNewTable = getTableById(newTableId);

    if (
      !reservedNewTable ||
      reservedNewTable.status !== "reserved" ||
      reservedNewTable.orderId
    ) {
      console.warn(
        "Table reassignment stopped because the new table could not be reserved.",
      );
      return false;
    }

    if (!safelyReleaseQueueTable(oldTableId)) {
      const releasedNewTable = safelyReleaseQueueTable(newTableId);

      if (!releasedNewTable) {
        console.error(
          "Table reassignment rollback failed: new table could not be released.",
        );
      }

      console.warn(
        "Table reassignment cancelled: previous table could not be released.",
      );
      return false;
    }

    const updatedQueue = recalculateQueue(
      queue.map((item) =>
        item.id === queueEntryId
          ? {
              ...item,
              status: "table-ready" as QueueStatus,
              assignedTableId: newTableId,
            }
          : item,
      ),
    );

    if (!commitQueue(updatedQueue)) {
      const oldTableRestored = restoreReservedTable(oldTableId);
      const newTableReleased = safelyReleaseQueueTable(newTableId);

      if (!oldTableRestored || !newTableReleased) {
        console.error("Table reassignment rollback was incomplete.", {
          queueEntryId,
          oldTableId,
          newTableId,
          oldTableRestored,
          newTableReleased,
        });
      }

      return false;
    }

    recordStaffHistoryEvent({
      dedupeKey: `queue-table-changed-${queueEntryId}-${oldTableId}-${newTableId}`,
      category: "queue",
      title: "Queue Table Changed",
      description: `Queue token ${entry.queueToken} was moved from one table to another.`,
      entityId: queueEntryId,
    });

    return true;
  };

  // PART 11 — MARK CUSTOMER AS SEATED

  const markAsSeated = (queueEntryId: string): boolean => {
    const entry = queue.find((item) => item.id === queueEntryId);

    if (!entry) {
      console.warn(`Queue entry ${queueEntryId} was not found.`);
      return false;
    }

    if (entry.status !== "table-ready") {
      console.warn("Only table-ready customers can be marked as seated.");
      return false;
    }

    const tableId = entry.assignedTableId;

    if (!tableId) {
      console.warn("Cannot seat customer without an assigned table.");
      return false;
    }

    const table = getTableById(tableId);

    if (!table || table.status !== "reserved" || table.orderId) {
      console.warn(
        "Seating blocked: assigned table is missing, no longer reserved, or already order-owned.",
        { queueEntryId, tableId },
      );
      return false;
    }

    let reservationId: string | undefined;

    let previousReservationStatus:
      | "confirmed"
      | "waiting"
      | undefined;

    if (entry.reservationId) {
      const reservation = reservations.find(
        (item) => item.id === entry.reservationId,
      );

      if (
        !reservation ||
        reservation.tableId !== tableId ||
        (reservation.status !== "confirmed" &&
          reservation.status !== "waiting")
      ) {
        console.warn(
          "Seating blocked: linked reservation is missing, belongs to another table, or cannot be checked in.",
          {
            queueEntryId,
            reservationId: entry.reservationId,
          },
        );
        return false;
      }

      reservationId = reservation.id;
      previousReservationStatus = reservation.status;
    }

    let reservationCheckedIn = false;

    if (reservationId) {
      if (!checkInReservation(reservationId)) {
        console.warn(
          "Seating stopped because reservation check-in failed.",
          { queueEntryId, reservationId },
        );
        return false;
      }

      reservationCheckedIn = true;
    }

    let tableTransitioned = false;

    if (entry.orderId) {
      tableTransitioned = setTableOrder(
        tableId,
        entry.orderId,
        undefined,
        true,
      );
    } else {
      updateTableStatus(tableId, "occupied");

      const occupiedTable = getTableById(tableId);

      tableTransitioned =
        occupiedTable?.status === "occupied" && !occupiedTable.orderId;
    }

    if (!tableTransitioned) {
      let reservationRestored = true;

      if (
        reservationCheckedIn &&
        reservationId &&
        previousReservationStatus
      ) {
        reservationRestored = rollbackReservationCheckIn(
          reservationId,
          previousReservationStatus,
        );
      }

      if (!reservationRestored) {
        console.error(
          "Reservation rollback failed after table transition failure.",
          { queueEntryId, reservationId, tableId },
        );
      }

      console.warn(
        "Seating stopped because the table transition failed.",
        { queueEntryId, tableId },
      );

      return false;
    }

    const updatedQueue = recalculateQueue(
      queue.map((item) =>
        item.id === queueEntryId
          ? { ...item, status: "seated" as QueueStatus }
          : item,
      ),
    );

    if (!commitQueue(updatedQueue)) {
      let reservationRestored = true;

      if (
        reservationCheckedIn &&
        reservationId &&
        previousReservationStatus
      ) {
        reservationRestored = rollbackReservationCheckIn(
          reservationId,
          previousReservationStatus,
        );
      }

      const tableRestored = restoreReservedTable(
        tableId,
        entry.orderId,
        entry.orderId ? undefined : "occupied",
      );

      if (!reservationRestored || !tableRestored) {
        console.error("Seating rollback was incomplete.", {
          queueEntryId,
          reservationId,
          tableId,
          reservationRestored,
          tableRestored,
        });
      }

      return false;
    }

    recordQueueStatusChange(entry, "seated");

    recordStaffHistoryEvent({
      dedupeKey: `queue-seated-${queueEntryId}`,
      category: "queue",
      title: "Customer Seated",
      description: `Queue token ${entry.queueToken} was marked as seated.`,
      entityId: entry.id,
    });

    return true;
  };

  // PART 12 — CANCEL QUEUE ENTRY

  const cancelQueueEntry = (queueEntryId: string): boolean => {
    const entry = queue.find((item) => item.id === queueEntryId);

    if (!entry) {
      console.warn(`Queue entry ${queueEntryId} was not found.`);
      return false;
    }

    if (entry.status === "cancelled" || entry.status === "completed") {
      console.warn("This queue entry is already in a terminal state.");
      return false;
    }

    return updateQueueStatus(queueEntryId, "cancelled");
  };

  // PART 13 — COORDINATED RESERVATION CANCELLATION / EXPIRY

  const coordinateReservationTermination = useCallback(async(
    detail: ReservationTerminationDetail,
    options: {
      allowUnlinkedOrderOwnedTable?: boolean;
    } = {},
  ): Promise<boolean> => {
    detail.success = false;

    if (
      typeof detail.reservationId !== "string" ||
      !detail.reservationId.trim() ||
      typeof detail.commitReservation !== "function"
    ) {
      detail.reason = "Invalid reservation coordination request.";
      return false;
    }

    const linkedEntries = queue.filter(
      (entry) =>
        entry.reservationId === detail.reservationId &&
        (
          entry.status === "waiting" ||
          entry.status === "table-ready" ||
          entry.status === "seated"
        ),
    );

    if (linkedEntries.length > 1) {
      detail.reason =
        "Multiple active queue entries are linked to this reservation.";

      return false;
    }

    const entry = linkedEntries[0];

    if (entry?.status === "seated") {
      detail.reason =
        "The linked queue entry is already seated.";

      return false;
    }

    let tableId = detail.tableId;

    if (entry?.status === "table-ready") {
      if (!entry.assignedTableId) {
        detail.reason =
          "The table-ready queue entry has no assigned table.";

        return false;
      }

      if (
        !tableId ||
        tableId !== entry.assignedTableId
      ) {
        detail.reason =
          "The reservation table does not match the queue entry's assigned table.";

        return false;
      }

      tableId = entry.assignedTableId;
    }

    if (!tableId) {
      detail.reason = "The reservation table ID is missing.";
      return false;
    }

    const tableBefore = getTableById(tableId);

    if (!tableBefore) {
      detail.reason = "The reservation table could not be found.";
      return false;
    }

    const tableOwnedByOrder = Boolean(tableBefore.orderId);

    // An order-owned table can only be preserved during automatic
    // expiry after verifying that its owning order is unrelated.
    if (tableOwnedByOrder) {
      if (!options.allowUnlinkedOrderOwnedTable) {
        detail.reason =
          "The reservation table is currently owned by an order.";

        return false;
      }

      const liveOrder = tableBefore.orderId
        ? getOrderById(tableBefore.orderId)
        : undefined;

      let owningOrder: StoredOrderOwnershipReference | undefined = liveOrder
        ? { id: liveOrder.id, reservationId: liveOrder.reservationId }
        : undefined;

      if (!owningOrder) {
        let storedOrders: unknown;

        try {
          storedOrders = JSON.parse(
            localStorage.getItem(ORDERS_STORAGE_KEY) || "[]",
          );
        } catch {
          detail.reason =
            "The owning order could not be verified from stored orders.";

          return false;
        }

        if (!Array.isArray(storedOrders)) {
          detail.reason =
            "The stored orders data is invalid; table ownership could not be verified.";

          return false;
        }

        owningOrder = storedOrders.find(
          (order: unknown): order is StoredOrderOwnershipReference => {
            if (
              !order ||
              typeof order !== "object" ||
              Array.isArray(order)
            ) {
              return false;
            }

            const candidate = order as Record<string, unknown>;

            return (
              typeof candidate.id === "string" &&
              candidate.id === tableBefore.orderId
            );
          },
        );
      }

      if (!owningOrder) {
        detail.reason =
          "The table-owning order could not be verified.";

        return false;
      }

      if (
        owningOrder.reservationId !== undefined &&
        typeof owningOrder.reservationId !== "string"
      ) {
        detail.reason =
          "The table-owning order has invalid reservation information.";

        return false;
      }

      if (owningOrder.reservationId === detail.reservationId) {
        detail.reason =
          "The table-owning order is linked to this reservation.";

        return false;
      }
    } else if (
      tableBefore.status !== "reserved" &&
      tableBefore.status !== "available" &&
      tableBefore.status !== "cleaning"
    ) {
      detail.reason =
        `The reservation table cannot be released from status ${tableBefore.status}.`;

      return false;
    }

    const tableWasReserved =
      !tableOwnedByOrder &&
      tableBefore.status === "reserved";

    if (
      entry?.status === "table-ready" &&
      !tableWasReserved &&
      !tableOwnedByOrder
    ) {
      detail.reason =
        "The table-ready queue entry's table is no longer reserved.";

      return false;
    }

    // Never release an order-owned table.
    if (tableWasReserved) {
      if (!safelyReleaseQueueTable(tableId)) {
        detail.reason =
          "The reservation table could not be released safely.";

        return false;
      }
    }

    const previousQueue = queue;

    if (entry) {
      const updatedQueue = recalculateQueue(
        queue.map((item) =>
          item.id === entry.id
            ? { ...item, status: "cancelled" as QueueStatus }
            : item,
        ),
      );

      if (!commitQueue(updatedQueue)) {
        if (tableWasReserved) {
          const restored = restoreReservedTable(tableId);

          if (!restored) {
            console.error(
              "Reservation coordination rollback failed: table could not be restored after queue persistence failure.",
              {
                reservationId: detail.reservationId,
                tableId,
              },
            );
          }
        }

        detail.reason =
          "The queue cancellation could not be persisted.";

        return false;
      }
    }

    // ReservationContext commits the reservation only after
    // the queue and table operations have succeeded.
    let reservationCommitted = false;
let reservationCommitThrew = false;

try {
  reservationCommitted = await detail.commitReservation();
} catch (error) {
  reservationCommitThrew = true;

  console.error(
    "Reservation commit threw an unexpected error:",
    error,
    {
      reservationId: detail.reservationId,
      tableId,
    },
  );
}

if (!reservationCommitted) {
  let queueRestored = true;

  if (entry) {
    queueRestored = commitQueue(previousQueue);
  }

  let tableRestored = true;

  if (tableWasReserved) {
    tableRestored = restoreReservedTable(tableId);
  }

  if (!queueRestored || !tableRestored) {
    console.error(
      "CRITICAL: Reservation coordination rollback was incomplete.",
      {
        reservationId: detail.reservationId,
        tableId,
        queueRestored,
        tableRestored,
      },
    );
  }

  detail.reason = reservationCommitThrew
    ? "Reservation commit threw an error; queue/table rollback was attempted."
    : "Reservation persistence failed; queue/table rollback was attempted.";

  return false;
}

    if (entry) {
      recordQueueStatusChange(entry, "cancelled");
    }

    detail.success = true;
    return true;
  }, [
    queue,
    getTableById,
    getOrderById,
    safelyReleaseQueueTable,
    recalculateQueue,
    commitQueue,
    restoreReservedTable,
    recordQueueStatusChange,
  ]);

  // PART 14 — RESERVATION EVENT LISTENERS

  useEffect(() => {
    const handleReservationCancelRequest = (event: Event) => {
      const detail = (
        event as CustomEvent<ReservationTerminationDetail>
      ).detail;

      if (!detail) return;

      detail.handled = true;
      detail.success = false;

      // Manual cancellation retains the original ownership protection.
      detail.completion = coordinateReservationTermination(detail);
    };

    window.addEventListener(
      RESERVATION_CANCEL_REQUEST_EVENT,
      handleReservationCancelRequest,
    );

    return () => {
      window.removeEventListener(
        RESERVATION_CANCEL_REQUEST_EVENT,
        handleReservationCancelRequest,
      );
    };
  }, [coordinateReservationTermination]);

  useEffect(() => {
    const handleAutomaticReservationExpiry = (event: Event) => {
      const detail = (
        event as CustomEvent<ReservationTerminationDetail>
      ).detail;

      if (!detail) return;

      detail.handled = true;
      detail.success = false;

      // Automatic expiry may preserve a table owned by a verified,
      // unrelated order. The order itself is never modified.
      detail.completion = coordinateReservationTermination(detail, {
        allowUnlinkedOrderOwnedTable: true,
      });
    };

    window.addEventListener(
      RESERVATION_AUTO_EXPIRY_REQUEST_EVENT,
      handleAutomaticReservationExpiry,
    );

    return () => {
      window.removeEventListener(
        RESERVATION_AUTO_EXPIRY_REQUEST_EVENT,
        handleAutomaticReservationExpiry,
      );
    };
  }, [coordinateReservationTermination]);

  // PART 15 — CONTEXT VALUE

  const getWaitingEntries = () =>
    queue.filter(
      (entry) =>
        entry.status === "waiting" || entry.status === "table-ready",
    );

  const value: QueueContextType = {
    queue,
    queueLoaded,
    addToQueue,
    getQueueEntryById,
    getQueueEntryByOrderId,
    getQueueEntryByToken,
    updateQueueStatus,
    assignTable,
    changeAssignedTable,
    markAsSeated,
    cancelQueueEntry,
    getWaitingEntries,
  };

  return (
    <QueueContext.Provider value={value}>
      {children}
    </QueueContext.Provider>
  );
}

export function useQueue() {
  const context = useContext(QueueContext);

  if (!context) {
    throw new Error("useQueue must be used inside QueueProvider");
  }

  return context;
}
