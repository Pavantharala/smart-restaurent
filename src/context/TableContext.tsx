
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  initialTables,
  getTableByQrToken,
  getTableByNumber,
} from "../data/tables";

import type { CafeTable, TableStatus } from "../types/Table";
import { recordStaffHistoryEvent } from "../utils/staffHistory";

const TABLE_SESSION_KEY = "smart-cafe-table-session";
const TABLE_STATUS_KEY = "smart-cafe-table-status";
const ORDERS_STORAGE_KEY = "smart-cafe-orders";

const TERMINAL_ORDER_STATUSES = ["completed", "cancelled"] as const;

interface TableContextType {
  selectedTable: CafeTable | null;
  tables: CafeTable[];

  setTableFromQrToken: (qrToken: string) => void;
  setTableByNumber: (tableNumber: number) => void;
  clearTable: () => void;

  updateTableStatus: (tableId: string, status: TableStatus) => void;

  setTableEnabled: (tableId: string, enabled: boolean) => boolean;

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
    console.error("Smart Cafe: Failed to inspect stored order:", error);
    return true;
  }
}

/**
 * Older saved tables do not contain isEnabled.
 * Treat them as enabled to preserve existing installations.
 */
function normalizeTable(table: CafeTable): CafeTable {
  return {
    ...table,
    isEnabled: table.isEnabled !== false,
  };
}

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

    return initialTables.map((initialTable) => {
      const savedTable = parsedTables.find(
        (table: unknown) =>
          typeof table === "object" &&
          table !== null &&
          "id" in table &&
          table.id === initialTable.id,
      );

      if (!savedTable) return normalizeTable(initialTable);

      const mergedTable = normalizeTable({
        ...initialTable,
        ...savedTable,
      } as CafeTable);

      const orderId = mergedTable.orderId;

      if (!orderId) return mergedTable;

      if (isStoredOrderActive(orderId)) {
        return { ...mergedTable, status: "occupied" };
      }

      console.warn(
        "Smart Cafe: Repairing stale table/order connection.",
        {
          tableId: initialTable.id,
          orderId,
        },
      );

      return {
        ...mergedTable,
        orderId: undefined,
        status: "cleaning",
      };
    });
  } catch (error) {
    console.error("Smart Cafe: Failed to load saved table status:", error);

    return initialTables.map(normalizeTable);
  }
}

export function TableProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [selectedTable, setSelectedTable] =
    useState<CafeTable | null>(null);

  const [tables, setTables] = useState<CafeTable[]>(() =>
    loadSavedTables(),
  );

  // Keep an immediate copy so ownership checks use the latest state.
  const tablesRef = useRef<CafeTable[]>(tables);

  /**
   * Persist first, then update React state.
   *
   * If localStorage fails, the state is not changed and callers
   * receive false. This protects other contexts from assuming
   * that an unsaved table operation succeeded.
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

  // Save normalized or repaired initial table data once on startup.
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

  // Restore the saved customer table session.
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

  // Keep the selected table synchronized with live table state.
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

  // Restore QR table selection from ?table=QR-SMART-CAFE-T04.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qrToken = params.get("table");

    if (!qrToken) return;

    const table = getTableByQrToken(qrToken);

    if (!table) {
      console.warn(
        `Smart Cafe: No table found for QR token: ${qrToken}`,
      );

      return;
    }

    const liveTable = tables.find(
      (item) => item.id === table.id,
    );

    if (!liveTable) return;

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

  const setTableFromQrToken = (qrToken: string) => {
    const table = getTableByQrToken(qrToken);

    if (!table) {
      console.warn(
        `Smart Cafe: No table found for QR token: ${qrToken}`,
      );

      return;
    }

    const liveTable = tablesRef.current.find(
      (item) => item.id === table.id,
    );

    if (!liveTable) return;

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

  const setTableByNumber = (tableNumber: number) => {
    const table = getTableByNumber(tableNumber);

    if (!table) {
      console.warn(
        `Smart Cafe: No table found for table number: ${tableNumber}`,
      );

      return;
    }

    const liveTable = tablesRef.current.find(
      (item) => item.id === table.id,
    );

    if (!liveTable) return;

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

  // Update physical status without breaking active order ownership.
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

    const committed = commitTables((currentTables) =>
      currentTables.map((table) =>
        table.id === tableId
          ? { ...table, status: requestedStatus }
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

  // Enable or disable a table without changing its physical status.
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

    // Never disable a table that still belongs to an active order.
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
      description: `Table ${currentTable.number} was ${enabled ? "enabled for" : "disabled for"} new customer assignments.`,
      entityId: tableId,
    });

    return true;
  };

  // Connect an order to a table.
  // A validated reservation or queue entry may claim a reserved table.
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

  // Clear only the order connection; do not automatically release the table.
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

  // Only the owning order may move its table to cleaning.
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
      updatedTable.status === "cleaning";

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
        },
      );
    }

    return transitioned;
  };

  const cancelTableOrder = (
    tableId: string,
    expectedOrderId: string,
  ): boolean =>
    moveOwnedTableToCleaning(
      tableId,
      expectedOrderId,
      "cancelled",
    );

  const completeTableOrder = (
    tableId: string,
    expectedOrderId: string,
  ): boolean =>
    moveOwnedTableToCleaning(
      tableId,
      expectedOrderId,
      "completed",
    );

  // Staff/admin may release a table only after cleaning is complete.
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

  const getTableById = (
    tableId: string,
  ): CafeTable | undefined =>
    tablesRef.current.find(
      (table) => table.id === tableId,
    );

  const value = useMemo<TableContextType>(
    () => ({
      selectedTable,
      tables,
      setTableFromQrToken,
      setTableByNumber,
      clearTable,
      updateTableStatus,
      setTableEnabled,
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

export function useTable(): TableContextType {
  const context = useContext(TableContext);

  if (!context) {
    throw new Error(
      "useTable must be used inside TableProvider",
    );
  }

  return context;
}
