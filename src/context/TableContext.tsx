// =========================================================
// SMART CAFE - TABLE CONTEXT
// =========================================================
//
// Responsibilities:
//
// 1. Manage physical cafe tables.
// 2. Persist original and dynamically added tables.
// 3. Manage customer QR/table selection.
// 4. Track QR and manual table sessions separately.
// 5. Lock QR customers to their scanned table.
// 6. Enable or disable tables for new assignments.
// 7. Connect tables with orders safely.
// 8. Protect order ownership and table lifecycle.
// 9. Restore and repair stale saved table connections.
// 10. Automatically release tables after the admin-configured
//     cleaning duration.
//
// =========================================================

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { initialTables } from "../data/tables";

import type { CafeTable, TableStatus } from "../types/Table";

import { recordStaffHistoryEvent } from "../utils/staffHistory";

import { useSettings } from "./SettingsContext";

import { useAuth } from "./AuthContext";

import { onAuthStateChanged } from "firebase/auth";
import {
  createTableInFirestore,
  initializeTablesIfEmpty,
  occupyTableForCustomer,
  subscribeToTables,
  syncMissingInitialTables,
  updateTableInTransaction,
  type TableUpdater,
} from "../services/tableFirestore";
import { customerAuth, customerDb, db } from "../firebase";
import { CUSTOMER_BROWSER_DATA_TTL_MS } from "../utils/browserSessionTtl";

// =========================================================
// STORAGE KEYS
// =========================================================

const TABLE_SESSION_KEY = "smart-cafe-table-session";
const TABLE_STATUS_KEY = "smart-cafe-table-status";
const SCANNED_QR_TOKEN_KEY = "smart-cafe-scanned-qr-token";
const ORDERS_STORAGE_KEY = "smart-cafe-orders";

const CLEANING_CHECK_INTERVAL_MS = 1000;

const TERMINAL_ORDER_STATUSES = ["completed", "cancelled"] as const;

// =========================================================
// TABLE SESSION TYPES
// =========================================================

type TableSelectionSource = "qr" | "manual" | null;

export type QrTableIssue =
  | "not-found"
  | "disabled"
  | "occupied"
  | "reserved"
  | "cleaning"
  | null;

interface StoredTableSession {
  id: string;
  source: "qr" | "manual";
  qrToken?: string;
  orderId?: string;
  expiresAt?: number;
}

// =========================================================
// CONTEXT TYPE
// =========================================================

interface TableContextType {
  selectedTable: CafeTable | null;
  tables: CafeTable[];

  tableSelectionSource: TableSelectionSource;
  isQrTableLocked: boolean;
  isResolvingQrTable: boolean;
  scannedQrToken: string | null;
  qrMatchedTable: CafeTable | null;
  qrTableIssue: QrTableIssue;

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

  makeTableAvailable: (tableId: string) => boolean;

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
 * Check cached order status when available in localStorage.
 * Live Firestore orders are not stored in ORDERS_STORAGE_KEY, so missing
 * entries must remain active until the Firestore table listener reconciles state.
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

    if (!order) return true;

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
// VALIDATE SAVED CUSTOMER SESSION
// =========================================================

function isValidStoredSession(
  value: unknown,
): value is StoredTableSession {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  if (
    !("id" in value) ||
    typeof value.id !== "string" ||
    !value.id.trim()
  ) {
    return false;
  }

  if (
    !("source" in value) ||
    (value.source !== "qr" && value.source !== "manual")
  ) {
    return false;
  }

  if (
    "qrToken" in value &&
    value.qrToken !== undefined &&
    typeof value.qrToken !== "string"
  ) {
    return false;
  }

  if (
    "orderId" in value &&
    value.orderId !== undefined &&
    typeof value.orderId !== "string"
  ) {
    return false;
  }

  return true;
}

function extractQrTokenFromSearch(search: string): string | null {
  const rawToken = new URLSearchParams(search).get("table");
  const trimmed = rawToken?.trim();

  return trimmed ? trimmed : null;
}

function findTableByQrToken(
  tableList: CafeTable[],
  qrToken: string,
): CafeTable | undefined {
  const normalized = qrToken.trim();

  if (!normalized) {
    return undefined;
  }

  return (
    tableList.find((table) => table.qrToken === normalized) ??
    tableList.find(
      (table) =>
        table.qrToken.trim().toLowerCase() ===
        normalized.toLowerCase(),
    )
  );
}

function readSavedTableSession(): StoredTableSession | null {
  try {
    const saved = localStorage.getItem(TABLE_SESSION_KEY);

    if (!saved) {
      return null;
    }

    const parsed: unknown = JSON.parse(saved);

    if (isValidStoredSession(parsed)) {
      const rawExpiresAt = (parsed as StoredTableSession).expiresAt;
      if (typeof rawExpiresAt !== "number" || Date.now() > rawExpiresAt) {
        localStorage.removeItem(TABLE_SESSION_KEY);
        return null;
      }
      return parsed;
    }

    localStorage.removeItem(TABLE_SESSION_KEY);
  } catch (error) {
    console.error(
      "Smart Cafe: Failed to read saved table session:",
      error,
    );

    try {
      localStorage.removeItem(TABLE_SESSION_KEY);
    } catch {
      // Browser storage may be unavailable.
    }
  }

  return null;
}

function readScannedQrTokenFromStorage(): string | null {
  try {
    const saved = sessionStorage.getItem(SCANNED_QR_TOKEN_KEY)?.trim();
    return saved ? saved : null;
  } catch {
    return null;
  }
}

function saveScannedQrTokenToStorage(qrToken: string | null): void {
  try {
    if (qrToken) {
      sessionStorage.setItem(SCANNED_QR_TOKEN_KEY, qrToken);
    } else {
      sessionStorage.removeItem(SCANNED_QR_TOKEN_KEY);
    }
  } catch {
    // Browser storage may be unavailable.
  }
}

function isSameActiveOrderForTable(
  liveTable: CafeTable,
  savedSession: StoredTableSession | null,
): boolean {
  if (!savedSession?.orderId || liveTable.status !== "occupied") {
    return false;
  }

  // Public customer table snapshots omit private orderId; keep the
  // customer's saved order session while their table remains occupied.
  if (liveTable.orderId === undefined) {
    return true;
  }

  return liveTable.orderId === savedSession.orderId;
}

// =========================================================
// TABLE PROVIDER
// =========================================================

export function TableProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { settings } = useSettings();
  const {
  user: authUser,
  role: authRole,
  loading: authLoading,
  continueAsGuest,
} = useAuth();
  const [selectedTable, setSelectedTable] =
    useState<CafeTable | null>(null);

  const [tableSelectionSource, setTableSelectionSource] =
    useState<TableSelectionSource>(null);

  const [scannedQrToken, setScannedQrToken] =
    useState<string | null>(() => {
      const fromUrl = extractQrTokenFromSearch(window.location.search);

      if (fromUrl) {
        saveScannedQrTokenToStorage(fromUrl);
        return fromUrl;
      }

      return readScannedQrTokenFromStorage();
    });

  const [qrMatchedTable, setQrMatchedTable] =
    useState<CafeTable | null>(null);

  const [qrTableIssue, setQrTableIssue] =
    useState<QrTableIssue>(null);

  const [tablesReady, setTablesReady] = useState<boolean>(false);

  const isLocalDevUser = Boolean(
    authUser?.uid && authUser.uid.startsWith("local-"),
  );

  const effectiveTablesReady = tablesReady || isLocalDevUser;

  const [tables, setTables] = useState<CafeTable[]>(() =>
    loadSavedTables(),
  );

  // Keep an immediate copy for safe ownership checks.
  const tablesRef = useRef<CafeTable[]>(tables);

  // =======================================================
  // REAL-TIME FIRESTORE TABLE SUBSCRIPTION
  // =======================================================

  useEffect(() => {
    if (authLoading || isLocalDevUser) {
      return;
    }

    const startSubscription = (
      targetDb: typeof db,
      includePrivate: boolean,
    ) =>
      subscribeToTables(
        (sharedTables) => {
          // Initialize Firestore once from staff/admin if collection is empty.
          if (sharedTables.length === 0) {
            if (includePrivate && authUser?.uid) {
              void initializeTablesIfEmpty(
                tablesRef.current,
                authUser.uid,
              ).catch((error) => {
                console.error(
                  "Smart Cafe: Table initialization failed:",
                  error,
                );
                setTablesReady(true);
              });
            } else {
              setTablesReady(true);
            }
            return;
          }

          if (includePrivate && authUser?.uid) {
            const missingInitial = initialTables.filter(
              (init) =>
                !sharedTables.some(
                  (t) => t.id === init.id || t.number === init.number,
                ),
            );
            if (missingInitial.length > 0) {
              void syncMissingInitialTables(
                initialTables,
                sharedTables,
                authUser.uid,
              ).catch((error) => {
                console.error(
                  "Smart Cafe: Missing initial table sync failed:",
                  error,
                );
              });
            }
          }

          // Merge any missing default table locally immediately until Firestore listener updates.
          const mergedSharedTables = [...sharedTables];
          for (const init of initialTables) {
            if (
              !mergedSharedTables.some(
                (t) => t.id === init.id || t.number === init.number,
              )
            ) {
              mergedSharedTables.push(normalizeTable(init));
            }
          }
          mergedSharedTables.sort((a, b) => a.number - b.number);

          tablesRef.current = mergedSharedTables;
          setTables(mergedSharedTables);
          setTablesReady(true);

          try {
            localStorage.setItem(
              TABLE_STATUS_KEY,
              JSON.stringify(sharedTables),
            );
          } catch {
            // Browser storage may be unavailable.
          }
        },
        (error) => {
          console.error(
            "Smart Cafe: Firestore table subscription failed:",
            error,
          );
          setTablesReady(true);
        },
        includePrivate,
        targetDb,
      );

    if (authUser?.uid) {
      const isStaffOrAdmin =
        authRole === "admin" || authRole === "staff";

      return startSubscription(db, isStaffOrAdmin);
    }

    let cancelled = false;
    const unsubscribeTables = startSubscription(customerDb, false);

    const unsubscribeAuth = onAuthStateChanged(
      customerAuth,
      (customerUser) => {
        if (cancelled) return;

        if (!customerUser) {
          void continueAsGuest().catch((error) => {
            console.error(
              "Smart Cafe: Guest table auth failed:",
              error,
            );
          });
        }
      },
    );

    return () => {
      cancelled = true;
      unsubscribeAuth();
      unsubscribeTables();
    };
  }, [authLoading, authUser?.uid, authRole, isLocalDevUser, continueAsGuest]);

  // =======================================================
  // SAVE TABLE CHANGES
  // =======================================================

  const syncStaffTableUpdate = useCallback(
    (tableId: string, updater: TableUpdater) => {
      if (
        !authUser?.uid ||
        authUser.uid.startsWith("local-") ||
        (authRole !== "admin" && authRole !== "staff")
      ) {
        return;
      }

      void updateTableInTransaction(
        tableId,
        authUser.uid,
        updater,
        db,
      ).catch((error) => {
        console.error(
          "Smart Cafe: Failed to sync table update to Firestore:",
          error,
        );
      });
    },
    [authUser, authRole],
  );

  const commitTables = useCallback((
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
  }, []);

  // =======================================================
  // CUSTOMER SESSION HELPERS
  // =======================================================

  /**
   * Save only the information needed to restore a session.
   */
  const saveTableSession = useCallback((
    table: CafeTable,
    source: "qr" | "manual",
    orderId?: string,
  ): boolean => {
    const session: StoredTableSession = {
      id: table.id,
      source,
      expiresAt: Date.now() + CUSTOMER_BROWSER_DATA_TTL_MS,
      ...(source === "qr" ? { qrToken: table.qrToken } : {}),
      ...(orderId ? { orderId } : {}),
    };

    try {
      localStorage.setItem(
        TABLE_SESSION_KEY,
        JSON.stringify(session),
      );

      return true;
    } catch (error) {
      console.error(
        "Smart Cafe: Failed to save table session:",
        error,
      );

      return false;
    }
  }, []);

  /**
   * Clear the selected table and its saved session.
   */
  const clearSavedTableSession = useCallback(() => {
    setSelectedTable(null);
    setTableSelectionSource(null);

    try {
      localStorage.removeItem(TABLE_SESSION_KEY);
    } catch (error) {
      console.error(
        "Smart Cafe: Failed to clear table session:",
        error,
      );
    }
  }, []);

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

  useEffect(() => {
    const checkCleaningTables = () => {
      const now = Date.now();

      const cleaningDurationMinutes = Math.max(
        1,
        Number(settings.cleaningDurationMinutes) || 5,
      );
      const cleaningDurationMs = cleaningDurationMinutes * 60 * 1000;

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

          if (table.status !== "cleaning") return table;

          if (table.orderId) return table;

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

        syncStaffTableUpdate(oldTable.id, (current) =>
          current.status === "cleaning" && !current.orderId
            ? {
                ...current,
                status: "available",
                cleaningStartedAt: undefined,
              }
            : current,
        );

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

    checkCleaningTables();

    const intervalId = window.setInterval(
      checkCleaningTables,
      CLEANING_CHECK_INTERVAL_MS,
    );

    return () => {
      window.clearInterval(intervalId);
    };
  }, [settings.cleaningDurationMinutes, commitTables, syncStaffTableUpdate]);

  // =======================================================
  // RESTORE AND VALIDATE CUSTOMER TABLE SESSION
  // =======================================================

  /**
   * QR URL has priority over a previous manual session.
   *
   * A QR session can be restored when:
   * 1. Its table is available for a new order; or
   * 2. Its saved orderId still owns the occupied table.
   *
   * A manual session follows the same ownership rule,
   * but it does not lock the customer to a QR token.
   */
  useEffect(() => {
    const savedSession = readSavedTableSession();
    const urlQrToken = extractQrTokenFromSearch(window.location.search);
    const activeQrToken = urlQrToken ?? scannedQrToken;

    // -----------------------------------------------------
    // QR URL / SCANNED TOKEN RESTORATION
    // -----------------------------------------------------

    if (activeQrToken) {
      if (urlQrToken && urlQrToken !== scannedQrToken) {
        saveScannedQrTokenToStorage(urlQrToken);
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setScannedQrToken(urlQrToken);
      }

      const liveTable = findTableByQrToken(tables, activeQrToken);

      if (!liveTable) {
        if (!effectiveTablesReady) {
          return;
        }

        clearSavedTableSession();
        setQrMatchedTable(null);
        setQrTableIssue("not-found");

        console.warn(
          "Smart Cafe: QR table not found.",
          activeQrToken,
        );

        return;
      }

      if (liveTable.isEnabled === false) {
        if (!effectiveTablesReady) {
          return;
        }

        clearSavedTableSession();
        setQrMatchedTable(liveTable);
        setQrTableIssue("disabled");

        console.warn(
          "Smart Cafe: QR table is disabled.",
          activeQrToken,
        );

        return;
      }

      const sameSavedQrSession =
        savedSession !== null &&
        savedSession.source === "qr" &&
        savedSession.id === liveTable.id &&
        savedSession.qrToken === liveTable.qrToken;

      const tableAvailable =
        liveTable.status === "available" &&
        !liveTable.orderId;

      const sameActiveOrder =
        sameSavedQrSession &&
        isSameActiveOrderForTable(liveTable, savedSession);

      if (tableAvailable) {
        setSelectedTable(liveTable);
        setTableSelectionSource("qr");
        setQrMatchedTable(liveTable);
        setQrTableIssue(null);
        saveTableSession(liveTable, "qr");
        return;
      }

      // Keep an existing QR session only for its own order.
      if (sameActiveOrder) {
        setSelectedTable(liveTable);
        setTableSelectionSource("qr");
        setQrMatchedTable(liveTable);
        setQrTableIssue(null);
        return;
      }

      if (!effectiveTablesReady) {
        return;
      }

      clearSavedTableSession();
      setQrMatchedTable(liveTable);
      setQrTableIssue(
        liveTable.status === "available" ? "occupied" : liveTable.status,
      );

      console.warn(
        `Smart Cafe: Table ${liveTable.number} is not available for a new QR session.`,
      );

      return;
    }

    // -----------------------------------------------------
    // NO QR URL - RESTORE SAVED SESSION
    // -----------------------------------------------------

    setQrMatchedTable(null);
    setQrTableIssue(null);

    if (!savedSession) {
      setSelectedTable(null);
      setTableSelectionSource(null);
      return;
    }

    const liveTable = tables.find(
      (table) => table.id === savedSession.id,
    );

    if (!liveTable) {
      if (!effectiveTablesReady) {
        return;
      }

      clearSavedTableSession();
      return;
    }

    if (liveTable.isEnabled === false) {
      if (!effectiveTablesReady) {
        return;
      }

      clearSavedTableSession();
      return;
    }

    // QR sessions must still use the original QR token.
    if (
      savedSession.source === "qr" &&
      savedSession.qrToken !== liveTable.qrToken
    ) {
      clearSavedTableSession();
      return;
    }

    const tableAvailable =
      liveTable.status === "available" &&
      !liveTable.orderId;

    const sameActiveOrder = isSameActiveOrderForTable(
      liveTable,
      savedSession,
    );

    if (!tableAvailable && !sameActiveOrder) {
      if (!effectiveTablesReady) {
        return;
      }

      clearSavedTableSession();
      return;
    }

    setSelectedTable(liveTable);
    setTableSelectionSource(savedSession.source);

    if (savedSession.source === "qr") {
      setQrMatchedTable(liveTable);
    }
  }, [
    tables,
    effectiveTablesReady,
    scannedQrToken,
    saveTableSession,
    clearSavedTableSession,
  ]);

  // =======================================================
  // SELECT TABLE BY QR TOKEN
  // =======================================================

  const setTableFromQrToken = useCallback((
    qrToken: string,
  ) => {
    const normalizedToken = qrToken.trim();

    if (!normalizedToken) {
      return;
    }

    saveScannedQrTokenToStorage(normalizedToken);
    setScannedQrToken(normalizedToken);

    const liveTable = findTableByQrToken(
      tablesRef.current,
      normalizedToken,
    );

    if (!liveTable) {
      if (effectiveTablesReady) {
        clearSavedTableSession();
        setQrMatchedTable(null);
        setQrTableIssue("not-found");
        console.warn(
          `Smart Cafe: No table found for QR token: ${normalizedToken}`,
        );
      }
      return;
    }

    if (liveTable.isEnabled === false) {
      if (effectiveTablesReady) {
        clearSavedTableSession();
        setQrMatchedTable(liveTable);
        setQrTableIssue("disabled");
        console.warn(
          `Smart Cafe: Table ${liveTable.number} is disabled.`,
        );
      }
      return;
    }

    const savedSession = readSavedTableSession();
    const sameSavedQrSession =
      savedSession !== null &&
      savedSession.source === "qr" &&
      savedSession.id === liveTable.id &&
      savedSession.qrToken === liveTable.qrToken;

    const tableAvailable =
      liveTable.status === "available" &&
      !liveTable.orderId;

    const sameActiveOrder =
      sameSavedQrSession &&
      isSameActiveOrderForTable(liveTable, savedSession);

    if (!tableAvailable && !sameActiveOrder) {
      if (effectiveTablesReady) {
        clearSavedTableSession();
        setQrMatchedTable(liveTable);
        setQrTableIssue(
          liveTable.status === "available" ? "occupied" : liveTable.status,
        );
        console.warn(
          `Smart Cafe: Table ${liveTable.number} is not available for a new QR session.`,
        );
      }
      return;
    }

    setSelectedTable(liveTable);
    setTableSelectionSource("qr");
    setQrMatchedTable(liveTable);
    setQrTableIssue(null);

    if (tableAvailable) {
      saveTableSession(liveTable, "qr");
    }
  }, [effectiveTablesReady, saveTableSession, clearSavedTableSession]);

  // =======================================================
  // SELECT TABLE BY NUMBER
  // =======================================================

  const setTableByNumber = useCallback((
    tableNumber: number,
  ) => {
    if (tableSelectionSource === "qr") {
      console.warn(
        "Smart Cafe: QR-selected table cannot be changed manually.",
      );
      return;
    }

    const liveTable = tablesRef.current.find(
      (table) => table.number === tableNumber,
    );

    if (!liveTable) {
      console.warn(
        `Smart Cafe: No table found for table number: ${tableNumber}`,
      );
      return;
    }

    if (
      liveTable.isEnabled === false ||
      liveTable.status !== "available" ||
      liveTable.orderId
    ) {
      console.warn(
        `Smart Cafe: Table ${liveTable.number} is not available.`,
      );
      return;
    }

    setSelectedTable(liveTable);
    setTableSelectionSource("manual");

    saveTableSession(liveTable, "manual");
  }, [tableSelectionSource, saveTableSession]);

  // =======================================================
  // CLEAR CUSTOMER TABLE SESSION
  // =======================================================

  const clearTable = useCallback(() => {
    saveScannedQrTokenToStorage(null);
    setScannedQrToken(null);
    setQrMatchedTable(null);
    setQrTableIssue(null);
    clearSavedTableSession();
  }, [clearSavedTableSession]);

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

    syncStaffTableUpdate(tableId, (current) => ({
      ...current,
      status: requestedStatus,
      cleaningStartedAt,
    }));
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

    syncStaffTableUpdate(tableId, (current) => ({
      ...current,
      isEnabled: enabled,
    }));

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

    if (
      authUser?.uid &&
      !authUser.uid.startsWith("local-") &&
      (authRole === "admin" || authRole === "staff")
    ) {
      void createTableInFirestore(newTable, authUser.uid, db).catch(
        (error) => {
          console.error(
            "Smart Cafe: Failed to create table in Firestore:",
            error,
          );
        },
      );
    }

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

  const setTableOrder = useCallback((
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
      if (
        authUser?.uid &&
        !authUser.uid.startsWith("local-") &&
        (authRole === "admin" || authRole === "staff")
      ) {
        syncStaffTableUpdate(tableId, (current) => ({
          ...current,
          status: "occupied",
          orderId,
          cleaningStartedAt: undefined,
        }));
      } else if (
        !authUser?.uid &&
        customerAuth.currentUser?.uid
      ) {
        void occupyTableForCustomer(
          tableId,
          orderId,
          customerAuth.currentUser.uid,
          customerDb,
          allowReservedAssignment,
        ).catch((error) => {
          console.error(
            "Smart Cafe: Failed to occupy customer table in Firestore:",
            error,
          );
        });
      }

      // Keep the customer's session linked to the order.
      // This allows the same customer to refresh during
      // their active order without losing their table.
      try {
        const saved = localStorage.getItem(TABLE_SESSION_KEY);

        if (saved) {
          const parsed: unknown = JSON.parse(saved);

          if (
            isValidStoredSession(parsed) &&
            parsed.id === tableId
          ) {
            saveTableSession(
              committedTable,
              parsed.source,
              orderId,
            );
          }
        }
      } catch (error) {
        console.error(
          "Smart Cafe: Failed to update saved order session:",
          error,
        );
      }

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
  }, [commitTables, saveTableSession, syncStaffTableUpdate, authUser, authRole]);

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
      syncStaffTableUpdate(tableId, (current) => ({
        ...current,
        orderId: undefined,
      }));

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
   *
   * The customer's saved session is invalidated here,
   * preventing reuse of the completed/cancelled order session.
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

    if (currentTable.orderId && currentTable.orderId !== expectedOrderId) {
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
          (table.orderId && table.orderId !== expectedOrderId)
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

    syncStaffTableUpdate(tableId, (current) =>
      !current.orderId || current.orderId === expectedOrderId
        ? {
            ...current,
            orderId: undefined,
            status: "cleaning",
            cleaningStartedAt,
          }
        : current,
    );

    // Invalidate the saved customer session only when
    // it belongs to the order that just ended.
    try {
      const saved = localStorage.getItem(TABLE_SESSION_KEY);

      if (saved) {
        const parsed: unknown = JSON.parse(saved);

        if (
          isValidStoredSession(parsed) &&
          parsed.id === tableId &&
          parsed.orderId === expectedOrderId
        ) {
          clearSavedTableSession();
        }
      }
    } catch (error) {
      console.error(
        "Smart Cafe: Failed to invalidate completed customer session:",
        error,
      );
    }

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

  const releaseTable = (tableId: string): boolean => {
    const currentTable = tablesRef.current.find(
      (table) => table.id === tableId,
    );

    if (!currentTable) {
      console.warn(
        "Smart Cafe: Cannot release table. Table not found.",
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
      syncStaffTableUpdate(tableId, (current) =>
        !current.orderId && current.status === "cleaning"
          ? {
              ...current,
              orderId: undefined,
              status: "available",
              cleaningStartedAt: undefined,
            }
          : current,
      );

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
  // DIRECTLY SET TABLE TO AVAILABLE (STAFF / ADMIN)
  // =======================================================

  const makeTableAvailable = (tableId: string): boolean => {
    const currentTable = tablesRef.current.find(
      (table) => table.id === tableId,
    );

    if (!currentTable) {
      return false;
    }

    const committed = commitTables((currentTables) =>
      currentTables.map((table) =>
        table.id === tableId
          ? {
              ...table,
              orderId: undefined,
              status: "available",
              cleaningStartedAt: undefined,
            }
          : table,
      ),
    );

    if (!committed) return false;

    const updatedTable = tablesRef.current.find(
      (table) => table.id === tableId,
    );

    const becameAvailable =
      updatedTable !== undefined &&
      updatedTable.orderId === undefined &&
      updatedTable.status === "available";

    if (becameAvailable) {
      syncStaffTableUpdate(tableId, (current) => ({
        ...current,
        orderId: undefined,
        status: "available",
        cleaningStartedAt: undefined,
      }));

      recordStaffHistoryEvent({
        dedupeKey: `table-available-${tableId}-${Date.now()}`,
        category: "table",
        title: "Table Marked Available",
        description: `Table ${updatedTable.number} was updated to available.`,
        entityId: tableId,
      });
    }

    return becameAvailable;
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

   // ==========================================================
  // CONTEXT VALUE
  // ==========================================================

  const value: TableContextType = {
    selectedTable,
    tables,
    tableSelectionSource,
    isQrTableLocked: tableSelectionSource === "qr",
    isResolvingQrTable: Boolean(
      scannedQrToken &&
      !effectiveTablesReady &&
      tableSelectionSource !== "qr",
    ),
    scannedQrToken,
    qrMatchedTable,
    qrTableIssue,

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
    makeTableAvailable,

      getTableById,
  };

  // ==========================================================
  // PROVIDER RETURN
  // ==========================================================

  return (
    <TableContext.Provider value={value}>
      {children}
    </TableContext.Provider>
  );
}

// =========================================================
// USE TABLE HOOK
// =========================================================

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