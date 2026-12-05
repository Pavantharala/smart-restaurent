import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { db, customerDb } from "../firebase";
import { useAuth } from "./AuthContext";
import { useMenu } from "./MenuContext";
import {
  adjustInventoryStockInFirestore,
  computeInventoryReport,
  subscribeToInventory,
  subscribeToInventoryLogs,
  upsertInventoryConfigInFirestore,
} from "../services/inventoryFirestore";
import type {
  InventoryItem,
  InventoryLog,
  InventoryReportSummary,
  InventoryUnit,
} from "../types/Inventory";
import type { MenuItem } from "../types/Menu";

interface InventoryContextValue {
  inventoryItems: InventoryItem[];
  inventoryLogs: InventoryLog[];
  inventoryMap: Map<string, InventoryItem>;
  lowStockItems: InventoryItem[];
  outOfStockItems: InventoryItem[];
  reportSummary: InventoryReportSummary;
  isLoading: boolean;
  logsLoading: boolean;

  getInventoryForItem: (menuItemId: string) => InventoryItem | undefined;
  /**
   * Returns remaining numeric stock when inventory tracking is enabled for this item,
   * or null when the item is untracked (unlimited unless menu isAvailable is false).
   */
  getAvailableStock: (menuItemId: string) => number | null;
  isItemOrderable: (menuItem: MenuItem) => boolean;
  setItemTracking: (input: {
    menuItem: MenuItem;
    trackInventory: boolean;
    stockQuantity: number;
    lowStockThreshold: number;
    unit: InventoryUnit;
    costPrice?: number;
    notes?: string;
  }) => Promise<InventoryItem>;
  adjustStock: (input: {
    menuItem: MenuItem;
    movementType:
      | "manual-add"
      | "manual-adjust"
      | "damaged"
      | "expired"
      | "restock";
    quantity: number;
    targetNewStock?: number;
    notes?: string;
    orderId?: string;
  }) => Promise<InventoryItem>;
}

const InventoryContext = createContext<InventoryContextValue | undefined>(
  undefined,
);

export function InventoryProvider({ children }: { children: ReactNode }) {
  const { user, role } = useAuth();
  const { menuItems } = useMenu();

  const isStaffOrAdmin = role === "admin" || role === "staff";
  const readDb = isStaffOrAdmin ? db : customerDb;

  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [inventoryLogs, setInventoryLogs] = useState<InventoryLog[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [logsLoading, setLogsLoading] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeToInventory(
      (items) => {
        setInventoryItems(items);
        setIsLoading(false);
      },
      () => {
        setIsLoading(false);
      },
      readDb,
    );

    return unsubscribe;
  }, [readDb]);

  useEffect(() => {
    if (!isStaffOrAdmin || !user) {
      return;
    }

    const unsubscribe = subscribeToInventoryLogs(
      (logs) => {
        setInventoryLogs(logs);
        setLogsLoading(false);
      },
      () => {
        setLogsLoading(false);
      },
      db,
    );

    return unsubscribe;
  }, [isStaffOrAdmin, user]);

  const inventoryMap = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const entry of inventoryItems) {
      map.set(entry.menuItemId, entry);
    }
    return map;
  }, [inventoryItems]);

  const lowStockItems = useMemo(
    () =>
      inventoryItems.filter(
        (entry) =>
          entry.trackInventory &&
          entry.stockQuantity > 0 &&
          entry.stockQuantity <= entry.lowStockThreshold,
      ),
    [inventoryItems],
  );

  const outOfStockItems = useMemo(
    () =>
      inventoryItems.filter(
        (entry) => entry.trackInventory && entry.stockQuantity <= 0,
      ),
    [inventoryItems],
  );

  const reportSummary = useMemo(
    () => computeInventoryReport(menuItems, inventoryItems, inventoryLogs),
    [menuItems, inventoryItems, inventoryLogs],
  );

  const getInventoryForItem = useCallback(
    (menuItemId: string) => inventoryMap.get(menuItemId),
    [inventoryMap],
  );

  const getAvailableStock = useCallback(
    (menuItemId: string): number | null => {
      const inv = inventoryMap.get(menuItemId);
      if (!inv || !inv.trackInventory) {
        return null;
      }
      return Math.max(0, inv.stockQuantity);
    },
    [inventoryMap],
  );

  const isItemOrderable = useCallback(
    (menuItem: MenuItem): boolean => {
      if (!menuItem.isAvailable) return false;
      const inv = inventoryMap.get(menuItem.id);
      if (inv && inv.trackInventory && inv.stockQuantity <= 0) {
        return false;
      }
      return true;
    },
    [inventoryMap],
  );

  const setItemTracking = useCallback(
    async (input: {
      menuItem: MenuItem;
      trackInventory: boolean;
      stockQuantity: number;
      lowStockThreshold: number;
      unit: InventoryUnit;
      costPrice?: number;
      notes?: string;
    }) => {
      if (!user || !isStaffOrAdmin) {
        throw new Error("Only staff or admin users can configure inventory.");
      }

      return upsertInventoryConfigInFirestore(
        {
          ...input,
          actorUid: user.uid,
          actorEmail: user.email ?? undefined,
          actorRole: role === "admin" ? "admin" : "staff",
        },
        db,
      );
    },
    [user, role, isStaffOrAdmin],
  );

  const adjustStock = useCallback(
    async (input: {
      menuItem: MenuItem;
      movementType:
        | "manual-add"
        | "manual-adjust"
        | "damaged"
        | "expired"
        | "restock";
      quantity: number;
      targetNewStock?: number;
      notes?: string;
      orderId?: string;
    }) => {
      if (!user || !isStaffOrAdmin) {
        throw new Error("Only staff or admin users can adjust stock.");
      }

      return adjustInventoryStockInFirestore(
        {
          ...input,
          actorUid: user.uid,
          actorEmail: user.email ?? undefined,
          actorRole: role === "admin" ? "admin" : "staff",
        },
        db,
      );
    },
    [user, role, isStaffOrAdmin],
  );

  const value: InventoryContextValue = {
    inventoryItems,
    inventoryLogs: isStaffOrAdmin ? inventoryLogs : [],
    inventoryMap,
    lowStockItems,
    outOfStockItems,
    reportSummary,
    isLoading,
    logsLoading,
    getInventoryForItem,
    getAvailableStock,
    isItemOrderable,
    setItemTracking,
    adjustStock,
  };

  return (
    <InventoryContext.Provider value={value}>
      {children}
    </InventoryContext.Provider>
  );
}

export function useInventory() {
  const context = useContext(InventoryContext);
  if (!context) {
    throw new Error("useInventory must be used inside an InventoryProvider");
  }
  return context;
}
