
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { QueueEntry, QueueStatus } from "../types/Queue";
import { useTable } from "./TableContext";
import { useReservation } from "./ReservationContext";
import { useSettings } from "./SettingsContext";

import {
  validateQueueEntryId,
  validateQueueOrderReference,
  validateQueueReservationReference,
} from "../utils/queueIntegrity";
import { recordStaffHistoryEvent } from "../utils/staffHistory";

const QUEUE_STORAGE_KEY = "smart-cafe-queue";
const ORDERS_STORAGE_KEY = "smart-cafe-orders";
const ORDER_LIFECYCLE_EVENT = "smart-cafe-order-lifecycle";
const QUEUE_TOKEN_PREFIX = "WL";

interface QueueContextType {
  queue: QueueEntry[];

  addToQueue: (input: {
    customerId: string;
    orderId?: string;
    reservationId?: string;
    partySize: number;
    notifyWhenReady?: boolean;
  }) => QueueEntry;

  getQueueEntryById: (queueEntryId: string) => QueueEntry | undefined;
  getQueueEntryByOrderId: (orderId: string) => QueueEntry | undefined;
  getQueueEntryByToken: (queueToken: string) => QueueEntry | undefined;

  updateQueueStatus: (
    queueEntryId: string,
    status: QueueStatus,
  ) => boolean;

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

// =========================================================
// QUEUE NORMALIZATION
// =========================================================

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
    if (
      !rawEntry ||
      typeof rawEntry !== "object" ||
      Array.isArray(rawEntry)
    ) {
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
          typeof entry.queueToken === "string" &&
          entry.queueToken.trim()
            ? entry.queueToken
            : `${QUEUE_TOKEN_PREFIX}-${Date.now()}-${index}`,
        customerId:
          typeof entry.customerId === "string" &&
          entry.customerId.trim()
            ? entry.customerId
            : `guest-${index}`,
        orderId:
          typeof entry.orderId === "string"
            ? entry.orderId
            : undefined,
        reservationId:
          typeof entry.reservationId === "string"
            ? entry.reservationId
            : undefined,
        partySize:
          Number.isFinite(partySize) && partySize > 0
            ? partySize
            : 1,
        position:
          Number.isFinite(position) && position >= 0
            ? position
            : 0,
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

// =========================================================
// DATE AND TIME HELPERS
// =========================================================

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

// =========================================================
// QUEUE STATUS VALIDATION
// =========================================================

function isValidQueueStatusTransition(
  currentStatus: QueueStatus,
  nextStatus: QueueStatus,
): boolean {
  if (currentStatus === nextStatus) return true;

  if (currentStatus === "waiting") {
    return (
      nextStatus === "table-ready" ||
      nextStatus === "cancelled"
    );
  }

  if (currentStatus === "table-ready") {
    return (
      nextStatus === "seated" ||
      nextStatus === "cancelled"
    );
  }

  if (currentStatus === "seated") {
    return (
      nextStatus === "completed" ||
      nextStatus === "cancelled"
    );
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

  if (
    orderStatus === "completed" &&
    currentQueueStatus === "seated"
  ) {
    return "completed";
  }

  return null;
}

// =========================================================
// QUEUE PROVIDER
// =========================================================

export function QueueProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { settings } = useSettings();

  const {
    tables,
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

      return saved ? normalizeQueue(JSON.parse(saved)) : [];
    } catch (error) {
      console.error("Failed to load Smart Cafe queue:", error);
      return [];
    }
  });

  // =======================================================
  // QUEUE PERSISTENCE
  // =======================================================

  // Save first. Return false if browser storage rejects the update.
  const saveQueue = (updatedQueue: QueueEntry[]): boolean => {
    try {
      localStorage.setItem(
        QUEUE_STORAGE_KEY,
        JSON.stringify(updatedQueue),
      );

      return true;
    } catch (error) {
      console.error("Failed to save Smart Cafe queue:", error);
      return false;
    }
  };

  // Persist before changing React state.
  const commitQueue = (updatedQueue: QueueEntry[]): boolean => {
    if (!saveQueue(updatedQueue)) {
      console.warn(
        "Smart Cafe queue update cancelled because persistence failed.",
      );

      return false;
    }

    setQueue(updatedQueue);
    return true;
  };

  const recordQueueStatusChange = (
    entry: QueueEntry,
    nextStatus: QueueStatus,
  ) => {
    if (entry.status === nextStatus) return;

    recordStaffHistoryEvent({
      dedupeKey: `queue-status-${entry.id}-${entry.status}-${nextStatus}`,
      category: "queue",
      title: "Queue Status Updated",
      description: `Queue token ${entry.queueToken} changed from ${entry.status} to ${nextStatus}.`,
      entityId: entry.id,
    });
  };

  // =======================================================
  // TABLE RELEASE AND RESTORATION
  // =======================================================

  // Release only a reserved table that has no active order.
  const safelyReleaseQueueTable = (tableId: string): boolean => {
    const table = getTableById(tableId);

    if (!table) {
      console.warn(
        `Queue could not release table ${tableId}: not found.`,
      );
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
  };

  const releaseTableForCancellation = (tableId: string): boolean => {
    const table = getTableById(tableId);

    if (
      !table ||
      table.status !== "reserved" ||
      table.orderId
    ) {
      console.warn(
        `Queue did not release table ${tableId} because it is missing, changed, or order-owned.`,
      );

      return false;
    }

    return safelyReleaseQueueTable(tableId);
  };

  // Restore a table to reserved state after a failed queue operation.
  const restoreReservedTable = (
    tableId: string,
    expectedOrderId?: string,
  ): boolean => {
    let table = getTableById(tableId);

    if (!table) {
      console.error(
        `Queue rollback failed: table ${tableId} was not found.`,
      );
      return false;
    }

    if (expectedOrderId) {
      if (table.orderId !== expectedOrderId) {
        console.error(
          "Queue rollback blocked: table order ownership changed.",
          { tableId, expectedOrderId, actualOrderId: table.orderId },
        );
        return false;
      }

      clearTableOrder(tableId, expectedOrderId);
      table = getTableById(tableId);
    } else if (table.orderId) {
      console.error(
        "Queue rollback blocked: table is owned by an order.",
        { tableId, orderId: table.orderId },
      );
      return false;
    }

    if (!table) return false;

    if (table.status !== "reserved") {
      updateTableStatus(tableId, "reserved");
    }

    const restoredTable = getTableById(tableId);

    const restored =
      restoredTable?.status === "reserved" &&
      !restoredTable.orderId;

    if (!restored) {
      console.error(
        `Queue rollback could not restore table ${tableId} to reserved.`,
      );
    }

    return restored;
  };

  // =======================================================
  // CROSS-TAB QUEUE SYNCHRONIZATION
  // =======================================================

  useEffect(() => {
    const handleStorageChange = (event: StorageEvent) => {
      if (event.key !== QUEUE_STORAGE_KEY) return;

      if (!event.newValue) {
        setQueue([]);
        return;
      }

      try {
        setQueue(normalizeQueue(JSON.parse(event.newValue)));
      } catch (error) {
        console.error(
          "Failed to synchronize Smart Cafe queue:",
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
  // TOKEN GENERATION
  // =======================================================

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

  // =======================================================
  // PROJECTED RESERVATION SLOT
  // =======================================================

  const createProjectedQueueSlot = () => {
    const start = new Date();

    const end = new Date(
      start.getTime() +
        settings.queueProjectedUsageMinutes * 60 * 1000,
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

  // =======================================================
  // QUEUE RECALCULATION
  // =======================================================

  const recalculateQueue = (
    currentQueue: QueueEntry[],
  ): QueueEntry[] => {
    let activePosition = 0;

    return currentQueue.map((entry) => {
      const active =
        entry.status === "waiting" ||
        entry.status === "table-ready";

      if (!active) {
        return {
          ...entry,
          position: 0,
          estimatedWaitMinutes: 0,
        };
      }

      activePosition += 1;

      return {
        ...entry,
        position: activePosition,
        estimatedWaitMinutes:
          activePosition *
          settings.queueWaitTimePerPositionMinutes,
      };
    });
  };

  // =======================================================
  // ORDER LIFECYCLE SYNCHRONIZATION
  // =======================================================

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

      const updatedQueue = recalculateQueue(
        queue.map((item) =>
          item.id === entry.id
            ? { ...item, status: nextStatus }
            : item,
        ),
      );

      // Do not release the table or update state if saving fails.
      if (!commitQueue(updatedQueue)) {
        return;
      }

      if (
        nextStatus === "cancelled" &&
        entry.status === "table-ready" &&
        entry.assignedTableId
      ) {
        releaseTableForCancellation(entry.assignedTableId);
      }

      recordQueueStatusChange(entry, nextStatus);
    };

    window.addEventListener(
      ORDER_LIFECYCLE_EVENT,
      handleOrderLifecycle,
    );

    return () => {
      window.removeEventListener(
        ORDER_LIFECYCLE_EVENT,
        handleOrderLifecycle,
      );
    };
  }, [queue, settings, tables, updateTableStatus]);

  // =======================================================
  // CROSS-TAB ORDER SYNCHRONIZATION
  // =======================================================

  useEffect(() => {
    const handleOrderStorageChange = (event: StorageEvent) => {
      if (
        event.key !== ORDERS_STORAGE_KEY ||
        !event.newValue
      ) {
        return;
      }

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

          if (!nextStatus || nextStatus === entry.status) {
            return entry;
          }

          hasChanges = true;
          changedEntries.push({ entry, nextStatus });

          return { ...entry, status: nextStatus };
        });

        if (!hasChanges) return;

        const recalculated = recalculateQueue(updatedQueue);

        // Persist the queue before changing table state.
        if (!commitQueue(recalculated)) {
          return;
        }

        for (const { entry, nextStatus } of changedEntries) {
          if (
            nextStatus === "cancelled" &&
            entry.status === "table-ready" &&
            entry.assignedTableId
          ) {
            releaseTableForCancellation(
              entry.assignedTableId,
            );
          }

          recordQueueStatusChange(entry, nextStatus);
        }
      } catch (error) {
        console.error(
          "Smart Cafe: Failed to synchronize queue with orders:",
          error,
        );
      }
    };

    window.addEventListener(
      "storage",
      handleOrderStorageChange,
    );

    return () => {
      window.removeEventListener(
        "storage",
        handleOrderStorageChange,
      );
    };
  }, [queue, settings, tables, updateTableStatus]);

  // =======================================================
  // ADD CUSTOMER TO QUEUE
  // =======================================================

  const addToQueue = (input: {
    customerId: string;
    orderId?: string;
    reservationId?: string;
    partySize: number;
    notifyWhenReady?: boolean;
  }): QueueEntry => {
    if (!Number.isInteger(input.partySize) || input.partySize <= 0) {
      throw new Error("Party size must be a positive number.");
    }

    const orderError = validateQueueOrderReference(
      queue,
      input.orderId,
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

  // =======================================================
  // QUEUE LOOKUPS
  // =======================================================

  const getQueueEntryById = (id: string) =>
    queue.find((entry) => entry.id === id);

  const getQueueEntryByOrderId = (orderId: string) =>
    queue.find((entry) => entry.orderId === orderId);

  const getQueueEntryByToken = (token: string) =>
    queue.find((entry) => entry.queueToken === token);

  // =======================================================
  // UPDATE QUEUE STATUS
  // =======================================================

  const updateQueueStatus = (
    queueEntryId: string,
    status: QueueStatus,
  ): boolean => {
    const entry = queue.find(
      (item) => item.id === queueEntryId,
    );

    if (!entry) {
      console.warn(
        `Queue entry ${queueEntryId} was not found.`,
      );
      return false;
    }

    if (!isValidQueueStatusTransition(entry.status, status)) {
      console.warn(
        `Invalid queue status transition: ${entry.status} -> ${status}`,
      );
      return false;
    }

    if (status === "table-ready" && !entry.assignedTableId) {
      console.warn(
        "A queue customer needs an assigned table first.",
      );
      return false;
    }

    if (status === "seated" && !entry.assignedTableId) {
      console.warn(
        "A seated queue customer needs an assigned table.",
      );
      return false;
    }

    const shouldReleaseTable =
      status === "cancelled" &&
      entry.status === "table-ready" &&
      !!entry.assignedTableId;

    // Release first, but restore the table if queue persistence fails.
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
        item.id === queueEntryId
          ? { ...item, status }
          : item,
      ),
    );

    if (!commitQueue(updatedQueue)) {
      if (shouldReleaseTable && entry.assignedTableId) {
        const restored = restoreReservedTable(
          entry.assignedTableId,
        );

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

  // =======================================================
  // RESERVATION PROTECTION
  // =======================================================

  const isTableProtectedByReservation = (
    tableId: string,
  ): boolean => {
    const projectedSlot = createProjectedQueueSlot();

    if (!projectedSlot) return true;

    return hasConflictingReservationForTable(
      tableId,
      projectedSlot,
    );
  };

  // =======================================================
  // ASSIGN TABLE
  // =======================================================

  const assignTable = (
    queueEntryId: string,
    tableId: string,
  ): boolean => {
    const entry = queue.find(
      (item) => item.id === queueEntryId,
    );

    if (!entry) {
      console.warn(
        `Queue entry ${queueEntryId} was not found.`,
      );
      return false;
    }

    if (entry.status !== "waiting") {
      console.warn(
        "Only waiting customers can be assigned a table.",
      );
      return false;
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
      console.warn(
        `Table ${tableId} does not have enough capacity.`,
      );
      return false;
    }

    if (isTableProtectedByReservation(tableId)) {
      console.warn(
        `Table ${tableId} conflicts with a reservation.`,
      );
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

  // =======================================================
  // CHANGE ASSIGNED TABLE
  // =======================================================

  const changeAssignedTable = (
    queueEntryId: string,
    newTableId: string,
  ): boolean => {
    const entry = queue.find(
      (item) => item.id === queueEntryId,
    );

    if (!entry) {
      console.warn(
        `Queue entry ${queueEntryId} was not found.`,
      );
      return false;
    }

    if (entry.status !== "table-ready") {
      console.warn(
        "Only table-ready queue entries can change tables.",
      );
      return false;
    }

    const oldTableId = entry.assignedTableId;

    if (!oldTableId) {
      console.warn("No current table is assigned.");
      return false;
    }

    if (oldTableId === newTableId) {
      console.warn(
        "The selected table is already assigned.",
      );
      return false;
    }

    const oldTable = getTableById(oldTableId);

    if (
      !oldTable ||
      oldTable.status !== "reserved" ||
      oldTable.orderId
    ) {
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
      console.warn(
        `Table ${newTableId} does not have enough capacity.`,
      );
      return false;
    }

    if (isTableProtectedByReservation(newTableId)) {
      console.warn(
        `Table ${newTableId} conflicts with a reservation.`,
      );
      return false;
    }

    // Reserve the replacement table first.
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

    // Release the previous table.
    if (!safelyReleaseQueueTable(oldTableId)) {
      const releasedNewTable =
        safelyReleaseQueueTable(newTableId);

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
      // Restore the old table and release the replacement.
      const oldTableRestored =
        restoreReservedTable(oldTableId);

      const newTableReleased =
        safelyReleaseQueueTable(newTableId);

      if (!oldTableRestored || !newTableReleased) {
        console.error(
          "Table reassignment rollback was incomplete.",
          {
            queueEntryId,
            oldTableId,
            newTableId,
            oldTableRestored,
            newTableReleased,
          },
        );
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

  // =======================================================
  // MARK CUSTOMER AS SEATED
  // =======================================================

  const markAsSeated = (
    queueEntryId: string,
  ): boolean => {
    const entry = queue.find(
      (item) => item.id === queueEntryId,
    );

    if (!entry) {
      console.warn(
        `Queue entry ${queueEntryId} was not found.`,
      );
      return false;
    }

    if (entry.status !== "table-ready") {
      console.warn(
        "Only table-ready customers can be marked as seated.",
      );
      return false;
    }

    const tableId = entry.assignedTableId;

    if (!tableId) {
      console.warn(
        "Cannot seat customer without an assigned table.",
      );
      return false;
    }

    const table = getTableById(tableId);

    if (
      !table ||
      table.status !== "reserved" ||
      table.orderId
    ) {
      console.warn(
        "Seating blocked: assigned table is missing, no longer reserved, or already order-owned.",
        { queueEntryId, tableId },
      );
      return false;
    }

    let reservationId: string | undefined;
    let previousReservationStatus:
      | "pending"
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
        !["pending", "confirmed", "waiting"].includes(
          reservation.status,
        )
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
      previousReservationStatus = reservation.status as
        | "pending"
        | "confirmed"
        | "waiting";
    }

    // Transition the physical table first.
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
        occupiedTable?.status === "occupied" &&
        !occupiedTable.orderId;
    }

    if (!tableTransitioned) {
      console.warn(
        "Seating stopped because the table transition failed.",
        { queueEntryId, tableId },
      );
      return false;
    }

    // Check in the linked reservation.
    if (
      reservationId &&
      !checkInReservation(reservationId)
    ) {
      const tableRestored = restoreReservedTable(
        tableId,
        entry.orderId,
      );

      if (!tableRestored) {
        console.error(
          "Seating rollback failed after reservation check-in failure.",
          { queueEntryId, reservationId, tableId },
        );
      }

      console.warn(
        "Seating stopped because reservation check-in failed.",
        { queueEntryId, reservationId },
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

    // Save queue after table and reservation transitions.
    if (!commitQueue(updatedQueue)) {
      let reservationRestored = true;

      if (reservationId && previousReservationStatus) {
        reservationRestored = rollbackReservationCheckIn(
          reservationId,
          previousReservationStatus,
        );
      }

      const tableRestored = restoreReservedTable(
        tableId,
        entry.orderId,
      );

      if (!reservationRestored || !tableRestored) {
        console.error(
          "Seating rollback was incomplete.",
          {
            queueEntryId,
            reservationId,
            tableId,
            reservationRestored,
            tableRestored,
          },
        );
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

  // =======================================================
  // CANCEL QUEUE ENTRY
  // =======================================================

  const cancelQueueEntry = (
    queueEntryId: string,
  ): boolean => {
    const entry = queue.find(
      (item) => item.id === queueEntryId,
    );

    if (!entry) {
      console.warn(
        `Queue entry ${queueEntryId} was not found.`,
      );
      return false;
    }

    if (
      entry.status === "cancelled" ||
      entry.status === "completed"
    ) {
      console.warn(
        "This queue entry is already in a terminal state.",
      );
      return false;
    }

    return updateQueueStatus(
      queueEntryId,
      "cancelled",
    );
  };

  // =======================================================
  // GET WAITING ENTRIES
  // =======================================================

  const getWaitingEntries = () =>
    queue.filter(
      (entry) =>
        entry.status === "waiting" ||
        entry.status === "table-ready",
    );

  // =======================================================
  // CONTEXT VALUE
  // =======================================================

  const value = useMemo<QueueContextType>(
    () => ({
      queue,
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
    }),
    [
      queue,
      tables,
      reservations,
      hasConflictingReservationForTable,
      checkInReservation,
      rollbackReservationCheckIn,
      settings,
      updateTableStatus,
      setTableOrder,
      clearTableOrder,
      getTableById,
    ],
  );

  return (
    <QueueContext.Provider value={value}>
      {children}
    </QueueContext.Provider>
  );
}

// =========================================================
// CUSTOM HOOK
// =========================================================

export function useQueue() {
  const context = useContext(QueueContext);

  if (!context) {
    throw new Error(
      "useQueue must be used inside QueueProvider",
    );
  }

  return context;
}
