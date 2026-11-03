
// =========================================================
// SMART CAFE - TABLE CONTEXT
// =========================================================
//
// Responsibilities:
//
// 1. Manage physical cafe tables.
// 2. Persist original and dynamically added tables.
// 3. Manage customer QR/table selection.
// 4. Enable or disable tables for new assignments.
// 5. Connect tables with orders safely.
// 6. Protect order ownership and table lifecycle.
// 7. Restore and repair stale saved table connections.
// 8. Automatically release tables after the admin-configured
//    cleaning duration.
//
// =========================================================

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { initialTables } from "../data/tables";

import type { CafeTable, TableStatus } from "../types/Table";

import { recordStaffHistoryEvent } from "../utils/staffHistory";

import { useSettings } from "./SettingsContext";

// =========================================================
// STORAGE KEYS
// =========================================================

const TABLE_SESSION_KEY = "smart-cafe-table-session";
const TABLE_STATUS_KEY = "smart-cafe-table-status";
const ORDERS_STORAGE_KEY = "smart-cafe-orders";

// Check cleaning tables every second.
const CLEANING_CHECK_INTERVAL_MS = 1000;

const TERMINAL_ORDER_STATUSES = ["completed", "cancelled"] as const;

// =========================================================
// CONTEXT TYPE
// =========================================================

interface TableContextType {
  selectedTable: CafeTable | null;
  tables: CafeTable[];

  setTableFromQrToken: (qrToken: string) => void;
  setTableByNumber: (tableNumber: number) => void;
  clearTable: () => void;

  updateTableStatus: (tableId: string, status: TableStatus) => void;

  setTableEnabled: (tableId: string, enabled: boolean) => boolean;

  addTable: (tableNumber: number, capacity: number) => boolean;

  setTableOrder: (
    tableId: string,
    orderId: string,
    staleOrderId?: string,
    allowReservedAssignment?: boolean,
  ) => boolean;

  clearTableOrder: (
    tableId: string,
    expectedOrderId?: string,
  ) => boolean;

  cancelTableOrder: (
    tableId: string,
    expectedOrderId: string,
  ) => boolean;

  completeTableOrder: (
    tableId: string,
    expectedOrderId: string,
  ) => boolean;

  releaseTable: (tableId: string) => boolean;

  getTableById: (tableId: string) => CafeTable | undefined;
}

const TableContext = createContext<TableContextType | undefined>(undefined);

// =========================================================
// ORDER STATUS HELPERS
// =========================================================

function isTerminalOrderStatus(status: string | undefined): boolean {
  return (
    status === TERMINAL_ORDER_STATUSES[0] ||
    status === TERMINAL_ORDER_STATUSES[1]
  );
}

/**
 * Treat missing order records as stale connections.
 * If storage cannot be read, preserve ownership for safety.
 */
function isStoredOrderActive(orderId: string): boolean {
  try {
    const storedOrders = localStorage.getItem(ORDERS_STORAGE_KEY);

    if (!storedOrders) return true;

    const parsedOrders: unknown = JSON.parse(storedOrders);

    if (!Array.isArray(parsedOrders)) return true;

    const order = parsedOrders.find(
      (item: unknown) =>
        typeof item === "object" &&
        item !== null &&
        "id" in item &&
        item.id === orderId,
    );

    if (!order) return false;

    const status =
      typeof order === "object" &&
      order !== null &&
      "status" in order &&
      typeof order.status === "string"
        ? order.status
        : undefined;

    return !isTerminalOrderStatus(status);
  } catch (error) {
    console.error(
      "Smart Cafe: Failed to inspect stored order:",
      error,
    );

    return true;
  }
}

// =========================================================
// TABLE NORMALIZATION
// =========================================================

/**
 * Normalize older saved tables.
 *
 * - Missing isEnabled means enabled.
 * - Cleaning tables must have a valid cleaning start time.
 * - Tables outside cleaning must not retain a cleaning timer.
 */
function normalizeTable(table: CafeTable): CafeTable {
  let cleaningStartedAt: string | undefined;

  if (table.status === "cleaning") {
    const savedTime = table.cleaningStartedAt;

    cleaningStartedAt =
      typeof savedTime === "string" &&
      Number.isFinite(Date.parse(savedTime))
        ? savedTime
        : new Date().toISOString();
  }

  return {
    ...table,
    isEnabled: table.isEnabled !== false,
    cleaningStartedAt,
  };
}

// =========================================================
// SAVED TABLE VALIDATION
// =========================================================

function isValidSavedTable(table: unknown): table is CafeTable {
  if (typeof table !== "object" || table === null) {
    return false;
  }

  if (
    !("id" in table) ||
    typeof table.id !== "string" ||
    !table.id.trim()
  ) {
    return false;
  }

  if (
    !("number" in table) ||
    typeof table.number !== "number" ||
    !Number.isInteger(table.number) ||
    table.number <= 0
  ) {
    return false;
  }

  if (
    !("capacity" in table) ||
    typeof table.capacity !== "number" ||
    !Number.isInteger(table.capacity) ||
    table.capacity <= 0
  ) {
    return false;
  }

  if (
    !("qrToken" in table) ||
    typeof table.qrToken !== "string" ||
    !table.qrToken.trim()
  ) {
    return false;
  }

  if (
    !("status" in table) ||
    !["available", "occupied", "reserved", "cleaning"].includes(
      String(table.status),
    )
  ) {
    return false;
  }

  return true;
}

// =========================================================
// LOAD SAVED TABLES
// =========================================================

function loadSavedTables(): CafeTable[] {
  try {
    const savedTables = localStorage.getItem(TABLE_STATUS_KEY);

    if (!savedTables) {
      return initialTables.map(normalizeTable);
    }

    const parsedTables: unknown = JSON.parse(savedTables);

    if (!Array.isArray(parsedTables)) {
      console.warn(
        "Smart Cafe: Invalid saved table data. Using initial tables.",
      );

      return initialTables.map(normalizeTable);
    }

    const validSavedTables = parsedTables.filter(isValidSavedTable);

    const mergedTables = new Map<string, CafeTable>();

    // Restore original tables and their saved changes.
    initialTables.forEach((initialTable) => {
      const savedTable = validSavedTables.find(
        (table) => table.id === initialTable.id,
      );

      mergedTables.set(
        initialTable.id,
        normalizeTable({
          ...initialTable,
          ...savedTable,
        }),
      );
    });

    // Restore dynamically added tables.
    validSavedTables.forEach((savedTable) => {
      if (!mergedTables.has(savedTable.id)) {
        mergedTables.set(
          savedTable.id,
          normalizeTable(savedTable),
        );
      }
    });

    const uniqueTables: CafeTable[] = [];

    const usedIds = new Set<string>();
    const usedNumbers = new Set<number>();
    const usedQrTokens = new Set<string>();

    for (const table of mergedTables.values()) {
      if (
        usedIds.has(table.id) ||
        usedNumbers.has(table.number) ||
        usedQrTokens.has(table.qrToken)
      ) {
        console.warn(
          "Smart Cafe: Skipping duplicate saved table:",
          table,
        );

        continue;
      }

      usedIds.add(table.id);
      usedNumbers.add(table.number);
      usedQrTokens.add(table.qrToken);

      let normalizedTable = normalizeTable(table);

      const orderId = normalizedTable.orderId;

      if (orderId) {
        if (isStoredOrderActive(orderId)) {
          // An active order keeps ownership of its table.
          normalizedTable = {
            ...normalizedTable,
            status: "occupied",
            cleaningStartedAt: undefined,
          };
        } else {
          // A stale order connection moves the table into cleaning.
          console.warn(
            "Smart Cafe: Repairing stale table/order connection.",
            {
              tableId: normalizedTable.id,
              orderId,
            },
          );

          normalizedTable = {
            ...normalizedTable,
            orderId: undefined,
            status: "cleaning",
            cleaningStartedAt: new Date().toISOString(),
          };
        }
      }

      uniqueTables.push(normalizedTable);
    }

    return uniqueTables;
  } catch (error) {
    console.error(
      "Smart Cafe: Failed to load saved table status:",
      error,
    );

    return initialTables.map(normalizeTable);
  }
}

// =========================================================
// TABLE PROVIDER
// =========================================================

export function TableProvider({
  children,
}: {
  children: ReactNode;
}) {
  // Read the cleaning duration from Admin Settings.
  const { settings } = useSettings();

  const [selectedTable, setSelectedTable] =
    useState<CafeTable | null>(null);

  const [tables, setTables] = useState<CafeTable[]>(() =>
    loadSavedTables(),
  );

  // Keep an immediate copy for safe ownership checks.
  const tablesRef = useRef<CafeTable[]>(tables);

  // =======================================================
  // SAVE TABLE CHANGES
  // =======================================================

  /**
   * Persist first, then update React state.
   *
   * If localStorage fails, the state is not changed.
   */
  const commitTables = (
    updater: (currentTables: CafeTable[]) => CafeTable[],
  ): boolean => {
    const nextTables = updater(tablesRef.current);

    try {
      localStorage.setItem(
        TABLE_STATUS_KEY,
        JSON.stringify(nextTables),
      );
    } catch (error) {
      console.error(
        "Smart Cafe: Table update could not be saved:",
        error,
      );

      return false;
    }

    tablesRef.current = nextTables;
    setTables(nextTables);

    return true;
  };

  // =======================================================
  // SAVE NORMALIZED TABLE DATA ON STARTUP
  // =======================================================

  useEffect(() => {
    try {
      localStorage.setItem(
        TABLE_STATUS_KEY,
        JSON.stringify(tablesRef.current),
      );
    } catch (error) {
      console.error(
        "Smart Cafe: Failed to save initial table data:",
        error,
      );
    }
  }, []);

  // =======================================================
  // AUTOMATIC TABLE CLEANING TIMER
  // =======================================================

  /**
   * Automatically releases tables after the duration
   * configured in Admin Settings.
   *
   * Safety checks:
   * 1. Table must still be in cleaning.
   * 2. Table must not have an orderId.
   * 3. Its saved cleaning timestamp must be unchanged.
   *
   * Changing the configured duration does not restart
   * the cleaning timestamp.
   */
  useEffect(() => {
    const checkCleaningTables = () => {
      const now = Date.now();

      const cleaningDurationMs =
        settings.cleaningDurationMinutes * 60 * 1000;

      const dueTables = tablesRef.current.filter((table) => {
        if (table.status !== "cleaning") return false;

        if (table.orderId) return false;

        if (!table.cleaningStartedAt) return false;

        const startedAt = Date.parse(table.cleaningStartedAt);

        if (!Number.isFinite(startedAt)) return false;

        return now - startedAt >= cleaningDurationMs;
      });

      if (dueTables.length === 0) return;

      const dueTableIds = new Set(
        dueTables.map((table) => table.id),
      );

      const dueTimestamps = new Map(
        dueTables.map((table) => [
          table.id,
          table.cleaningStartedAt,
        ]),
      );

      const committed = commitTables((currentTables) =>
        currentTables.map((table) => {
          if (!dueTableIds.has(table.id)) return table;

          // Recheck the latest state before releasing.
          if (table.status !== "cleaning") return table;

          if (table.orderId) return table;

          // Do not release if a new cleaning cycle has started.
          if (
            table.cleaningStartedAt !==
            dueTimestamps.get(table.id)
          ) {
            return table;
          }

          return {
            ...table,
            status: "available",
            cleaningStartedAt: undefined,
          };
        }),
      );

      if (!committed) return;

      // Record history only for tables actually released.
      dueTables.forEach((oldTable) => {
        const updatedTable = tablesRef.current.find(
          (table) => table.id === oldTable.id,
        );

        if (
          !updatedTable ||
          updatedTable.status !== "available" ||
          updatedTable.orderId ||
          updatedTable.cleaningStartedAt
        ) {
          return;
        }

        recordStaffHistoryEvent({
          dedupeKey: `table-auto-released-${oldTable.id}-${oldTable.cleaningStartedAt}`,
          category: "table",
          title: "Table Automatically Released",
          description: `Table ${oldTable.number} completed its ${settings.cleaningDurationMinutes}-minute cleaning period and is available again.`,
          entityId: oldTable.id,
        });

        console.log(
          "Smart Cafe: Table automatically released after cleaning.",
          {
            tableId: oldTable.id,
            tableNumber: oldTable.number,
            cleaningDurationMinutes: settings.cleaningDurationMinutes,
          },
        );
      });
    };

    // Check immediately and then at the configured interval.
    checkCleaningTables();

    const intervalId = window.setInterval(
      checkCleaningTables,
      CLEANING_CHECK_INTERVAL_MS,
    );

    return () => {
      window.clearInterval(intervalId);
    };
  }, [settings.cleaningDurationMinutes]);

  // =======================================================
  // RESTORE CUSTOMER TABLE SESSION
  // =======================================================

  useEffect(() => {
    try {
      const saved = localStorage.getItem(TABLE_SESSION_KEY);

      if (!saved) return;

      const parsed: unknown = JSON.parse(saved);

      if (
        typeof parsed !== "object" ||
        parsed === null ||
        !("id" in parsed) ||
        typeof parsed.id !== "string"
      ) {
        localStorage.removeItem(TABLE_SESSION_KEY);
        return;
      }

      const liveTable = tables.find(
        (table) => table.id === parsed.id,
      );

      if (!liveTable || liveTable.isEnabled === false) {
        localStorage.removeItem(TABLE_SESSION_KEY);
        setSelectedTable(null);
        return;
      }

      setSelectedTable(liveTable);
    } catch (error) {
      console.error(
        "Smart Cafe: Failed to restore table session:",
        error,
      );

      try {
        localStorage.removeItem(TABLE_SESSION_KEY);
      } catch {
        // Browser storage may be unavailable.
      }
    }
  }, [tables]);

  // =======================================================
  // SYNCHRONIZE SELECTED TABLE
  // =======================================================

  useEffect(() => {
    if (!selectedTable) return;

    const liveTable = tables.find(
      (table) => table.id === selectedTable.id,
    );

    if (!liveTable || liveTable.isEnabled === false) {
      setSelectedTable(null);

      try {
        localStorage.removeItem(TABLE_SESSION_KEY);
      } catch (error) {
        console.error(
          "Smart Cafe: Failed to clear table session:",
          error,
        );
      }

      return;
    }

    if (JSON.stringify(liveTable) !== JSON.stringify(selectedTable)) {
      setSelectedTable(liveTable);

      try {
        localStorage.setItem(
          TABLE_SESSION_KEY,
          JSON.stringify(liveTable),
        );
      } catch (error) {
        console.error(
          "Smart Cafe: Failed to save selected table:",
          error,
        );
      }
    }
  }, [tables, selectedTable]);

  // =======================================================
  // RESTORE TABLE FROM QR URL
  // =======================================================

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qrToken = params.get("table");

    if (!qrToken) return;

    const liveTable = tablesRef.current.find(
      (item) => item.qrToken === qrToken,
    );

    if (!liveTable) {
      console.warn(
        `Smart Cafe: No table found for QR token: ${qrToken}`,
      );

      return;
    }

    if (liveTable.isEnabled === false) {
      setSelectedTable(null);

      try {
        localStorage.removeItem(TABLE_SESSION_KEY);
      } catch (error) {
        console.error(
          "Smart Cafe: Failed to clear disabled table session:",
          error,
        );
      }

      console.warn(
        `Smart Cafe: Table ${liveTable.number} is currently disabled.`,
      );

      return;
    }

    setSelectedTable(liveTable);

    try {
      localStorage.setItem(
        TABLE_SESSION_KEY,
        JSON.stringify(liveTable),
      );
    } catch (error) {
      console.error(
        "Smart Cafe: Failed to save QR table session:",
        error,
      );
    }
  }, [tables]);

  // =======================================================
  // SELECT TABLE BY QR TOKEN
  // =======================================================

  const setTableFromQrToken = (qrToken: string) => {
    const liveTable = tablesRef.current.find(
      (item) => item.qrToken === qrToken,
    );

    if (!liveTable) {
      console.warn(
        `Smart Cafe: No table found for QR token: ${qrToken}`,
      );

      return;
    }

    if (liveTable.isEnabled === false) {
      console.warn(
        `Smart Cafe: Table ${liveTable.number} is disabled.`,
      );

      return;
    }

    setSelectedTable(liveTable);

    try {
      localStorage.setItem(
        TABLE_SESSION_KEY,
        JSON.stringify(liveTable),
      );
    } catch (error) {
      console.error(
        "Smart Cafe: Failed to save table session:",
        error,
      );
    }
  };

  // =======================================================
  // SELECT TABLE BY NUMBER
  // =======================================================

  const setTableByNumber = (tableNumber: number) => {
    const liveTable = tablesRef.current.find(
      (table) => table.number === tableNumber,
    );

    if (!liveTable) {
      console.warn(
        `Smart Cafe: No table found for table number: ${tableNumber}`,
      );

      return;
    }

    if (liveTable.isEnabled === false) {
      console.warn(
        `Smart Cafe: Table ${liveTable.number} is disabled.`,
      );

      return;
    }

    setSelectedTable(liveTable);

    try {
      localStorage.setItem(
        TABLE_SESSION_KEY,
        JSON.stringify(liveTable),
      );
    } catch (error) {
      console.error(
        "Smart Cafe: Failed to save table session:",
        error,
      );
    }
  };

  // =======================================================
  // CLEAR CUSTOMER TABLE SESSION
  // =======================================================

  const clearTable = () => {
    setSelectedTable(null);

    try {
      localStorage.removeItem(TABLE_SESSION_KEY);
    } catch (error) {
      console.error(
        "Smart Cafe: Failed to clear table session:",
        error,
      );
    }
  };

  // =======================================================
  // UPDATE PHYSICAL TABLE STATUS
  // =======================================================

  const updateTableStatus = (
    tableId: string,
    requestedStatus: TableStatus,
  ) => {
    const currentTable = tablesRef.current.find(
      (table) => table.id === tableId,
    );

    if (!currentTable) return;

    if (
      currentTable.orderId &&
      requestedStatus !== "occupied"
    ) {
      console.warn(
        "Smart Cafe: Cannot change the status of an order-owned table.",
        {
          tableId,
          orderId: currentTable.orderId,
          requestedStatus,
        },
      );

      return;
    }

    if (currentTable.status === requestedStatus) return;

    const cleaningStartedAt =
      requestedStatus === "cleaning"
        ? new Date().toISOString()
        : undefined;

    const committed = commitTables((currentTables) =>
      currentTables.map((table) =>
        table.id === tableId
          ? {
              ...table,
              status: requestedStatus,
              cleaningStartedAt,
            }
          : table,
      ),
    );

    if (!committed) return;

    recordStaffHistoryEvent({
      dedupeKey: `table-status-${tableId}-${currentTable.status}-${requestedStatus}`,
      category: "table",
      title: "Table Status Updated",
      description: `Table ${currentTable.number} changed from ${currentTable.status} to ${requestedStatus}.`,
      entityId: tableId,
    });
  };

  // =======================================================
  // ENABLE OR DISABLE TABLE
  // =======================================================

  const setTableEnabled = (
    tableId: string,
    enabled: boolean,
  ): boolean => {
    const currentTable = tablesRef.current.find(
      (table) => table.id === tableId,
    );

    if (!currentTable) {
      console.warn(
        "Smart Cafe: Cannot change enabled state. Table not found:",
        tableId,
      );

      return false;
    }

    if ((currentTable.isEnabled !== false) === enabled) {
      return true;
    }

    // Never disable a table that still belongs to an order.
    if (!enabled && currentTable.orderId) {
      console.warn(
        "Smart Cafe: Cannot disable a table with an active order.",
        {
          tableId,
          orderId: currentTable.orderId,
        },
      );

      return false;
    }

    const committed = commitTables((currentTables) =>
      currentTables.map((table) =>
        table.id === tableId
          ? { ...table, isEnabled: enabled }
          : table,
      ),
    );

    if (!committed) return false;

    const updatedTable = tablesRef.current.find(
      (table) => table.id === tableId,
    );

    if (updatedTable?.isEnabled !== enabled) {
      return false;
    }

    recordStaffHistoryEvent({
      dedupeKey: `table-enabled-${tableId}-${enabled}-${Date.now()}`,
      category: "table",
      title: enabled ? "Table Enabled" : "Table Disabled",
      description: `Table ${currentTable.number} was ${
        enabled ? "enabled for" : "disabled for"
      } new customer assignments.`,
      entityId: tableId,
    });

    return true;
  };

  // =======================================================
  // ADD NEW TABLE
  // =======================================================

  const addTable = (
    tableNumber: number,
    capacity: number,
  ): boolean => {
    if (
      !Number.isInteger(tableNumber) ||
      tableNumber <= 0 ||
      !Number.isInteger(capacity) ||
      capacity <= 0
    ) {
      console.warn(
        "Smart Cafe: Invalid table number or capacity.",
      );

      return false;
    }

    const currentTables = tablesRef.current;

    const duplicateNumber = currentTables.some(
      (table) => table.number === tableNumber,
    );

    if (duplicateNumber) {
      console.warn(
        `Smart Cafe: Table number ${tableNumber} already exists.`,
      );

      return false;
    }

    const paddedNumber = String(tableNumber).padStart(2, "0");

    const newTable: CafeTable = {
      id: `T-${paddedNumber}`,
      number: tableNumber,
      capacity,
      status: "available",
      qrToken: `QR-SMART-CAFE-T${paddedNumber}`,
      isEnabled: true,
    };

    const duplicateId = currentTables.some(
      (table) => table.id === newTable.id,
    );

    const duplicateQrToken = currentTables.some(
      (table) => table.qrToken === newTable.qrToken,
    );

    if (duplicateId || duplicateQrToken) {
      console.warn(
        "Smart Cafe: Generated table ID or QR token already exists.",
        newTable,
      );

      return false;
    }

    const committed = commitTables((currentTables) => [
      ...currentTables,
      newTable,
    ]);

    if (!committed) return false;

    recordStaffHistoryEvent({
      dedupeKey: `table-created-${newTable.id}`,
      category: "table",
      title: "New Table Added",
      description: `Table ${newTable.number} with capacity ${newTable.capacity} was added.`,
      entityId: newTable.id,
    });

    console.log(
      "Smart Cafe: New table added successfully.",
      newTable,
    );

    return true;
  };

  // =======================================================
  // CONNECT ORDER TO TABLE
  // =======================================================

  const setTableOrder = (
    tableId: string,
    orderId: string,
    staleOrderId?: string,
    allowReservedAssignment = false,
  ): boolean => {
    if (
      typeof orderId !== "string" ||
      !orderId.trim()
    ) {
      return false;
    }

    const currentTable = tablesRef.current.find(
      (table) => table.id === tableId,
    );

    if (!currentTable) {
      console.error(
        "Smart Cafe: Cannot assign order. Table not found:",
        tableId,
      );

      return false;
    }

    if (currentTable.orderId === orderId) {
      return currentTable.status === "occupied";
    }

    if (currentTable.orderId) {
      console.error(
        "Smart Cafe: Another order already owns this table.",
        {
          tableId,
          existingOrderId: currentTable.orderId,
          requestedOrderId: orderId,
        },
      );

      return false;
    }

    if (currentTable.isEnabled === false) {
      console.error(
        "Smart Cafe: Cannot assign an order to a disabled table.",
        {
          tableId,
          orderId,
        },
      );

      return false;
    }

    const canAssignTable =
      currentTable.status === "available" ||
      (allowReservedAssignment &&
        currentTable.status === "reserved");

    if (!canAssignTable) {
      console.error(
        "Smart Cafe: Cannot assign order. Table is not available.",
        {
          tableId,
          status: currentTable.status,
          staleOrderId,
        },
      );

      return false;
    }

    const committed = commitTables((currentTables) =>
      currentTables.map((table) => {
        if (table.id !== tableId) return table;

        const canAssignCurrentTable =
          table.status === "available" ||
          (allowReservedAssignment &&
            table.status === "reserved");

        if (
          table.isEnabled === false ||
          table.orderId ||
          !canAssignCurrentTable
        ) {
          return table;
        }

        return {
          ...table,
          status: "occupied",
          orderId,
          cleaningStartedAt: undefined,
        };
      }),
    );

    if (!committed) return false;

    const committedTable = tablesRef.current.find(
      (table) => table.id === tableId,
    );

    const assigned =
      committedTable?.orderId === orderId &&
      committedTable.status === "occupied";

    if (assigned && committedTable) {
      recordStaffHistoryEvent({
        dedupeKey: `table-order-assigned-${tableId}-${orderId}`,
        category: "table",
        title: "Order Assigned to Table",
        description: `Order ${orderId} was assigned to table ${committedTable.number}.`,
        entityId: tableId,
      });

      console.log(
        "Smart Cafe: Table assigned successfully.",
        {
          tableId,
          orderId,
          staleOrderIdProvided: Boolean(staleOrderId),
          reservedAssignmentAllowed: allowReservedAssignment,
        },
      );
    }

    return assigned;
  };

  // =======================================================
  // CLEAR TABLE ORDER CONNECTION
  // =======================================================

  const clearTableOrder = (
    tableId: string,
    expectedOrderId?: string,
  ): boolean => {
    const currentTable = tablesRef.current.find(
      (table) => table.id === tableId,
    );

    if (!currentTable) {
      console.warn(
        "Smart Cafe: Cannot clear order. Table not found:",
        tableId,
      );

      return false;
    }

    if (!currentTable.orderId) return true;

    if (
      expectedOrderId &&
      currentTable.orderId !== expectedOrderId
    ) {
      console.warn(
        "Smart Cafe: Refusing to clear another order's table.",
        {
          tableId,
          expectedOrderId,
          currentOrderId: currentTable.orderId,
        },
      );

      return false;
    }

    const clearedOrderId = currentTable.orderId;

    const committed = commitTables((currentTables) =>
      currentTables.map((table) => {
        if (table.id !== tableId) return table;

        if (
          expectedOrderId &&
          table.orderId !== expectedOrderId
        ) {
          return table;
        }

        return {
          ...table,
          orderId: undefined,
        };
      }),
    );

    if (!committed) return false;

    const updatedTable = tablesRef.current.find(
      (table) => table.id === tableId,
    );

    const cleared =
      updatedTable !== undefined &&
      updatedTable.orderId === undefined;

    if (cleared) {
      recordStaffHistoryEvent({
        dedupeKey: `table-order-cleared-${tableId}-${clearedOrderId}`,
        category: "table",
        title: "Table Order Connection Cleared",
        description: `Order ${clearedOrderId} was disconnected from table ${currentTable.number}.`,
        entityId: tableId,
      });
    }

    return cleared;
  };

  // =======================================================
  // MOVE OWNED TABLE TO CLEANING
  // =======================================================

  /**
   * Only the owning order may move its table to cleaning.
   * The cleaning timer starts at this transition.
   */
  const moveOwnedTableToCleaning = (
    tableId: string,
    expectedOrderId: string,
    operation: "cancelled" | "completed",
  ): boolean => {
    if (
      typeof expectedOrderId !== "string" ||
      !expectedOrderId.trim()
    ) {
      return false;
    }

    const currentTable = tablesRef.current.find(
      (table) => table.id === tableId,
    );

    if (!currentTable) {
      console.warn(
        "Smart Cafe: Cannot move table to cleaning. Table not found.",
        {
          tableId,
          expectedOrderId,
        },
      );

      return false;
    }

    if (currentTable.orderId !== expectedOrderId) {
      console.warn(
        "Smart Cafe: Refusing terminal table transition because ownership changed.",
        {
          tableId,
          expectedOrderId,
          currentOrderId: currentTable.orderId,
          operation,
        },
      );

      return false;
    }

    const cleaningStartedAt = new Date().toISOString();

    const committed = commitTables((currentTables) =>
      currentTables.map((table) => {
        if (
          table.id !== tableId ||
          table.orderId !== expectedOrderId
        ) {
          return table;
        }

        return {
          ...table,
          orderId: undefined,
          status: "cleaning",
          cleaningStartedAt,
        };
      }),
    );

    if (!committed) return false;

    const updatedTable = tablesRef.current.find(
      (table) => table.id === tableId,
    );

    const transitioned =
      updatedTable !== undefined &&
      updatedTable.orderId === undefined &&
      updatedTable.status === "cleaning" &&
      updatedTable.cleaningStartedAt === cleaningStartedAt;

    if (transitioned) {
      recordStaffHistoryEvent({
        dedupeKey: `table-order-${operation}-${tableId}-${expectedOrderId}`,
        category: "table",
        title:
          operation === "completed"
            ? "Completed Order Table Cleanup"
            : "Cancelled Order Table Cleanup",
        description: `Table ${updatedTable.number} was moved to cleaning after order ${expectedOrderId} was ${operation}.`,
        entityId: tableId,
      });

      console.log(
        `Smart Cafe: ${operation} order moved its table to cleaning.`,
        {
          tableId,
          orderId: expectedOrderId,
          cleaningStartedAt,
        },
      );
    }

    return transitioned;
  };

  // =======================================================
  // CANCEL TABLE ORDER
  // =======================================================

  const cancelTableOrder = (
    tableId: string,
    expectedOrderId: string,
  ): boolean =>
    moveOwnedTableToCleaning(
      tableId,
      expectedOrderId,
      "cancelled",
    );

  // =======================================================
  // COMPLETE TABLE ORDER
  // =======================================================

  const completeTableOrder = (
    tableId: string,
    expectedOrderId: string,
  ): boolean =>
    moveOwnedTableToCleaning(
      tableId,
      expectedOrderId,
      "completed",
    );

  // =======================================================
  // MANUAL RELEASE TABLE
  // =======================================================

  /**
   * Staff/admin may release a table manually while it is
   * in cleaning. Automatic release also happens after the
   * configured cleaning duration.
   */
  const releaseTable = (tableId: string): boolean => {
    const currentTable = tablesRef.current.find(
      (table) => table.id === tableId,
    );

    if (!currentTable) {
      console.warn(
        "Smart Cafe: Cannot release table. Table not found:",
        tableId,
      );

      return false;
    }

    if (currentTable.orderId) {
      console.warn(
        "Smart Cafe: Cannot release a table that still has an order.",
        {
          tableId,
          orderId: currentTable.orderId,
        },
      );

      return false;
    }

    if (currentTable.status !== "cleaning") {
      console.warn(
        "Smart Cafe: Only a table in cleaning can be released.",
        {
          tableId,
          status: currentTable.status,
        },
      );

      return false;
    }

    const committed = commitTables((currentTables) =>
      currentTables.map((table) => {
        if (table.id !== tableId) return table;

        if (table.orderId || table.status !== "cleaning") {
          return table;
        }

        return {
          ...table,
          orderId: undefined,
          status: "available",
          cleaningStartedAt: undefined,
        };
      }),
    );

    if (!committed) return false;

    const releasedTable = tablesRef.current.find(
      (table) => table.id === tableId,
    );

    const released =
      releasedTable !== undefined &&
      releasedTable.orderId === undefined &&
      releasedTable.status === "available";

    if (released) {
      recordStaffHistoryEvent({
        dedupeKey: `table-released-${tableId}-${Date.now()}`,
        category: "table",
        title: "Table Released",
        description: `Table ${releasedTable.number} was released and is available again.`,
        entityId: tableId,
      });

      console.log(
        "Smart Cafe: Table released successfully.",
        { tableId },
      );
    }

    return released;
  };

  // =======================================================
  // GET TABLE BY ID
  // =======================================================

  const getTableById = (
    tableId: string,
  ): CafeTable | undefined =>
    tablesRef.current.find(
      (table) => table.id === tableId,
    );

  // =======================================================
  // CONTEXT VALUE
  // =======================================================

  const value = useMemo<TableContextType>(
    () => ({
      selectedTable,
      tables,

      setTableFromQrToken,
      setTableByNumber,
      clearTable,

      updateTableStatus,
      setTableEnabled,
      addTable,

      setTableOrder,
      clearTableOrder,
      cancelTableOrder,
      completeTableOrder,
      releaseTable,

      getTableById,
    }),
    [selectedTable, tables],
  );

  return (
    <TableContext.Provider value={value}>
      {children}
    </TableContext.Provider>
  );
}

// =========================================================
// USE TABLE HOOK
// =========================================================

export function useTable(): TableContextType {
  const context = useContext(TableContext);

  if (!context) {
    throw new Error(
      "useTable must be used inside TableProvider",
    );
  }

  return context;
}
