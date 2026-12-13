import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  type Firestore,
  type Transaction,
  type Unsubscribe,
} from "firebase/firestore";

import { db } from "../firebase";
import type { MenuCategory, MenuItem } from "../types/Menu";
import type {
  InventoryItem,
  InventoryLog,
  InventoryMovementType,
  InventoryReportSummary,
  InventoryUnit,
} from "../types/Inventory";

export const INVENTORY_COLLECTION = "inventory";
export const INVENTORY_LOGS_COLLECTION = "inventoryLogs";

export interface StockDeductionRequest {
  menuItemId: string;
  name: string;
  quantity: number;
}

export interface StockDeductionActorMetadata {
  movementType: "online-sale" | "pos-sale";
  orderId: string;
  batchId?: string;
  actorUid: string;
  actorEmail?: string;
  actorRole?: "admin" | "staff" | "customer";
  notes?: string;
}

function createInventoryLogId(): string {
  return `INVLOG-${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
}

function removeUndefined<T extends Record<string, unknown>>(obj: T): T {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned as T;
}

export function normalizeInventoryItem(
  raw: Record<string, unknown>,
  docId: string,
): InventoryItem | null {
  if (!raw || typeof raw !== "object") return null;

  const menuItemId =
    typeof raw.menuItemId === "string" && raw.menuItemId.trim()
      ? raw.menuItemId.trim()
      : docId;
  const name =
    typeof raw.name === "string" && raw.name.trim()
      ? raw.name.trim()
      : menuItemId;
  const category = (
    typeof raw.category === "string" ? raw.category : "food"
  ) as MenuCategory;
  const trackInventory = raw.trackInventory === true;
  const stockQuantity = Math.max(
    0,
    Math.floor(Number(raw.stockQuantity ?? 0) || 0),
  );
  const lowStockThreshold = Math.max(
    0,
    Math.floor(Number(raw.lowStockThreshold ?? 5) || 0),
  );
  const unit = (
    typeof raw.unit === "string" ? raw.unit : "pcs"
  ) as InventoryUnit;
  const nowIso = new Date().toISOString();

  return {
    id: docId,
    menuItemId,
    name,
    category,
    trackInventory,
    stockQuantity,
    lowStockThreshold,
    unit,
    costPrice:
      typeof raw.costPrice === "number" && Number.isFinite(raw.costPrice)
        ? raw.costPrice
        : undefined,
    lastChangeType:
      typeof raw.lastChangeType === "string"
        ? (raw.lastChangeType as InventoryMovementType)
        : undefined,
    lastOrderId:
      typeof raw.lastOrderId === "string" ? raw.lastOrderId : undefined,
    lastActorUid:
      typeof raw.lastActorUid === "string" ? raw.lastActorUid : undefined,
    updatedByUid:
      typeof raw.updatedByUid === "string" ? raw.updatedByUid : undefined,
    updatedByEmail:
      typeof raw.updatedByEmail === "string" ? raw.updatedByEmail : undefined,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : nowIso,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : nowIso,
  };
}

export function subscribeToInventory(
  onItems: (items: InventoryItem[]) => void,
  onError?: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  return onSnapshot(
    collection(firestore, INVENTORY_COLLECTION),
    (snapshot) => {
      const items = snapshot.docs
        .map((docSnap) =>
          normalizeInventoryItem(
            docSnap.data() as Record<string, unknown>,
            docSnap.id,
          ),
        )
        .filter((item): item is InventoryItem => item !== null)
        .sort((a, b) => a.name.localeCompare(b.name));

      onItems(items);
    },
    (error) => {
      console.error("Smart Cafe: Inventory listener error:", error);
      onError?.(error);
    },
  );
}

export function subscribeToInventoryLogs(
  onLogs: (logs: InventoryLog[]) => void,
  onError?: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  const logsQuery = query(
    collection(firestore, INVENTORY_LOGS_COLLECTION),
    orderBy("createdAt", "desc"),
    limit(300),
  );

  return onSnapshot(
    logsQuery,
    (snapshot) => {
      const logs = snapshot.docs.map(
        (docSnap) => docSnap.data() as InventoryLog,
      );
      onLogs(logs);
    },
    (error) => {
      console.error("Smart Cafe: Inventory logs listener error:", error);
      onError?.(error);
    },
  );
}

/**
 * Merges duplicate menuItemId lines (e.g. different customizations on the same item)
 * so concurrent and multi-line stock validation always checks cumulative quantity.
 */
export function aggregateStockRequests(
  items: StockDeductionRequest[],
): StockDeductionRequest[] {
  const grouped = new Map<string, StockDeductionRequest>();

  for (const item of items) {
    const qty = Math.max(0, Math.floor(Number(item.quantity) || 0));
    if (!item.menuItemId || qty <= 0) continue;

    const existing = grouped.get(item.menuItemId);
    if (existing) {
      existing.quantity += qty;
    } else {
      grouped.set(item.menuItemId, {
        menuItemId: item.menuItemId,
        name: item.name,
        quantity: qty,
      });
    }
  }

  return Array.from(grouped.values());
}

/**
 * Reads inventory docs inside an open Firestore transaction BEFORE any writes occur.
 * Throws cleanly if any tracked item is out of stock or has fewer units than requested.
 * Returns a writer closure to apply atomic updates + immutable audit logs after order writes.
 */
export async function prepareInventoryDeductionsInTransaction(
  transaction: Transaction,
  firestore: Firestore,
  items: StockDeductionRequest[],
): Promise<(metadata: StockDeductionActorMetadata) => void> {
  const requests = aggregateStockRequests(items);
  if (requests.length === 0) {
    return () => {};
  }

  const trackedSnapshots: Array<{
    item: InventoryItem;
    requestedQty: number;
  }> = [];

  for (const req of requests) {
    const invRef = doc(firestore, INVENTORY_COLLECTION, req.menuItemId);
    const invSnap = await transaction.get(invRef);

    if (!invSnap.exists()) {
      continue; // Untracked items stay orderable until configured in Inventory
    }

    const parsed = normalizeInventoryItem(
      invSnap.data() as Record<string, unknown>,
      invSnap.id,
    );

    if (!parsed || !parsed.trackInventory) {
      continue;
    }

    if (parsed.stockQuantity <= 0) {
      throw new Error(
        `"${parsed.name}" is currently out of stock. Please remove it from your cart.`,
      );
    }

    if (parsed.stockQuantity < req.quantity) {
      throw new Error(
        `Only ${parsed.stockQuantity} ${parsed.unit} of "${parsed.name}" left in stock (requested ${req.quantity}).`,
      );
    }

    trackedSnapshots.push({
      item: parsed,
      requestedQty: req.quantity,
    });
  }

  return (metadata: StockDeductionActorMetadata) => {
    if (trackedSnapshots.length === 0) return;

    const now = new Date().toISOString();

    for (const { item, requestedQty } of trackedSnapshots) {
      const nextStock = Math.max(0, item.stockQuantity - requestedQty);
      const invRef = doc(firestore, INVENTORY_COLLECTION, item.menuItemId);

      transaction.update(invRef, {
        stockQuantity: nextStock,
        updatedAt: now,
        lastChangeType: metadata.movementType,
        lastOrderId: metadata.orderId,
        lastActorUid: metadata.actorUid,
      });

      const logId = createInventoryLogId();
      const logRef = doc(firestore, INVENTORY_LOGS_COLLECTION, logId);
      const logPayload = removeUndefined({
        id: logId,
        inventoryId: item.id,
        menuItemId: item.menuItemId,
        itemName: item.name,
        category: item.category,
        movementType: metadata.movementType,
        previousStock: item.stockQuantity,
        delta: -requestedQty,
        newStock: nextStock,
        orderId: metadata.orderId,
        batchId: metadata.batchId,
        notes:
          metadata.notes ||
          (metadata.movementType === "pos-sale"
            ? `Counter billing sale (${metadata.orderId})`
            : `Online order sale (${metadata.orderId})`),
        actorUid: metadata.actorUid,
        actorEmail: metadata.actorEmail,
        actorRole: metadata.actorRole ?? "customer",
        createdAt: now,
      });

      transaction.set(logRef, logPayload);
    }
  };
}

export async function upsertInventoryConfigInFirestore(
  input: {
    menuItem: MenuItem;
    trackInventory: boolean;
    stockQuantity: number;
    lowStockThreshold: number;
    unit: InventoryUnit;
    costPrice?: number;
    actorUid: string;
    actorEmail?: string;
    actorRole: "admin" | "staff";
    notes?: string;
  },
  firestore: Firestore = db,
): Promise<InventoryItem> {
  const sanitizedStock = Math.max(0, Math.floor(Number(input.stockQuantity) || 0));
  const sanitizedThreshold = Math.max(
    0,
    Math.floor(Number(input.lowStockThreshold) || 0),
  );
  const sanitizedCost =
    input.costPrice !== undefined && Number.isFinite(input.costPrice) && input.costPrice >= 0
      ? Math.round(input.costPrice * 100) / 100
      : undefined;

  const invRef = doc(firestore, INVENTORY_COLLECTION, input.menuItem.id);
  const now = new Date().toISOString();

  return runTransaction(firestore, async (transaction) => {
    const existingSnap = await transaction.get(invRef);
    const existing = existingSnap.exists()
      ? normalizeInventoryItem(
          existingSnap.data() as Record<string, unknown>,
          existingSnap.id,
        )
      : null;

    const previousStock = existing ? existing.stockQuantity : 0;
    const delta = sanitizedStock - previousStock;
    const movementType: InventoryMovementType = existing
      ? "manual-adjust"
      : "initial";

    const nextRecord: InventoryItem = removeUndefined({
      id: input.menuItem.id,
      menuItemId: input.menuItem.id,
      name: input.menuItem.name,
      category: input.menuItem.category,
      trackInventory: input.trackInventory,
      stockQuantity: sanitizedStock,
      lowStockThreshold: sanitizedThreshold,
      unit: input.unit,
      costPrice: sanitizedCost,
      lastChangeType: movementType,
      lastActorUid: input.actorUid,
      updatedByUid: input.actorUid,
      updatedByEmail: input.actorEmail,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });

    transaction.set(invRef, nextRecord);

    if (!existing || delta !== 0 || existing.trackInventory !== input.trackInventory) {
      const logId = createInventoryLogId();
      const logRef = doc(firestore, INVENTORY_LOGS_COLLECTION, logId);
      const logEntry = removeUndefined({
        id: logId,
        inventoryId: input.menuItem.id,
        menuItemId: input.menuItem.id,
        itemName: input.menuItem.name,
        category: input.menuItem.category,
        movementType,
        previousStock,
        delta,
        newStock: sanitizedStock,
        notes:
          input.notes?.trim() ||
          (existing
            ? `Updated stock settings (${input.trackInventory ? "Tracking On" : "Tracking Off"})`
            : `Initialized inventory tracking (${sanitizedStock} ${input.unit})`),
        actorUid: input.actorUid,
        actorEmail: input.actorEmail,
        actorRole: input.actorRole,
        createdAt: now,
      });
      transaction.set(logRef, logEntry);
    }

    return nextRecord;
  });
}

export async function adjustInventoryStockInFirestore(
  input: {
    menuItem: MenuItem;
    movementType: "manual-add" | "manual-adjust" | "damaged" | "expired" | "restock";
    quantity: number;
    targetNewStock?: number;
    notes?: string;
    actorUid: string;
    actorEmail?: string;
    actorRole: "admin" | "staff";
    orderId?: string;
  },
  firestore: Firestore = db,
): Promise<InventoryItem> {
  const invRef = doc(firestore, INVENTORY_COLLECTION, input.menuItem.id);
  const now = new Date().toISOString();

  return runTransaction(firestore, async (transaction) => {
    const snap = await transaction.get(invRef);
    const existing = snap.exists()
      ? normalizeInventoryItem(snap.data() as Record<string, unknown>, snap.id)
      : null;

    const currentStock = existing ? existing.stockQuantity : 0;
    let nextStock = currentStock;

    if (input.movementType === "manual-adjust") {
      if (
        input.targetNewStock === undefined ||
        !Number.isFinite(input.targetNewStock) ||
        input.targetNewStock < 0
      ) {
        throw new Error("Adjusted stock quantity must be 0 or greater.");
      }
      nextStock = Math.floor(input.targetNewStock);
    } else if (
      input.movementType === "manual-add" ||
      input.movementType === "restock"
    ) {
      const addQty = Math.floor(Number(input.quantity) || 0);
      if (addQty <= 0) {
        throw new Error("Quantity to add must be greater than 0.");
      }
      nextStock = currentStock + addQty;
    } else {
      // damaged or expired deduction
      const deductQty = Math.floor(Number(input.quantity) || 0);
      if (deductQty <= 0) {
        throw new Error("Write-off quantity must be greater than 0.");
      }
      if (deductQty > currentStock) {
        throw new Error(
          `Cannot mark ${deductQty} units as ${input.movementType}: only ${currentStock} in stock.`,
        );
      }
      nextStock = currentStock - deductQty;
    }

    const delta = nextStock - currentStock;
    const baseRecord: InventoryItem = existing ?? {
      id: input.menuItem.id,
      menuItemId: input.menuItem.id,
      name: input.menuItem.name,
      category: input.menuItem.category,
      trackInventory: true,
      stockQuantity: 0,
      lowStockThreshold: 5,
      unit: "pcs",
      createdAt: now,
      updatedAt: now,
    };

    const updatedRecord: InventoryItem = removeUndefined({
      ...baseRecord,
      name: input.menuItem.name,
      category: input.menuItem.category,
      trackInventory: existing ? existing.trackInventory : true,
      stockQuantity: nextStock,
      lastChangeType: input.movementType,
      lastOrderId: input.orderId ?? baseRecord.lastOrderId,
      lastActorUid: input.actorUid,
      updatedByUid: input.actorUid,
      updatedByEmail: input.actorEmail,
      updatedAt: now,
    });

    transaction.set(invRef, updatedRecord);

    const logId = createInventoryLogId();
    const logRef = doc(firestore, INVENTORY_LOGS_COLLECTION, logId);
    const logEntry = removeUndefined({
      id: logId,
      inventoryId: updatedRecord.id,
      menuItemId: updatedRecord.menuItemId,
      itemName: updatedRecord.name,
      category: updatedRecord.category,
      movementType: input.movementType,
      previousStock: currentStock,
      delta,
      newStock: nextStock,
      orderId: input.orderId,
      notes: input.notes?.trim() || undefined,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      actorRole: input.actorRole,
      createdAt: now,
    });

    transaction.set(logRef, logEntry);
    return updatedRecord;
  });
}

export function computeInventoryReport(
  menuItems: MenuItem[],
  inventoryItems: InventoryItem[],
  logs: InventoryLog[],
): InventoryReportSummary {
  const invMap = new Map<string, InventoryItem>();
  for (const inv of inventoryItems) {
    invMap.set(inv.menuItemId, inv);
  }

  let trackedCount = 0;
  let untrackedCount = 0;
  let healthyStockCount = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  let totalUnitsOnHand = 0;
  let estimatedStockRetailValue = 0;
  let estimatedStockCostValue = 0;

  for (const item of menuItems) {
    const inv = invMap.get(item.id);
    if (!inv || !inv.trackInventory) {
      untrackedCount += 1;
      continue;
    }

    trackedCount += 1;
    totalUnitsOnHand += inv.stockQuantity;
    estimatedStockRetailValue += inv.stockQuantity * item.price;
    if (inv.costPrice !== undefined) {
      estimatedStockCostValue += inv.stockQuantity * inv.costPrice;
    }

    if (inv.stockQuantity <= 0) {
      outOfStockCount += 1;
    } else if (inv.stockQuantity <= inv.lowStockThreshold) {
      lowStockCount += 1;
    } else {
      healthyStockCount += 1;
    }
  }

  let damagedUnitsCount = 0;
  let expiredUnitsCount = 0;
  for (const entry of logs) {
    if (entry.movementType === "damaged") {
      damagedUnitsCount += Math.abs(entry.delta);
    } else if (entry.movementType === "expired") {
      expiredUnitsCount += Math.abs(entry.delta);
    }
  }

  return {
    trackedCount,
    untrackedCount,
    healthyStockCount,
    lowStockCount,
    outOfStockCount,
    totalUnitsOnHand,
    estimatedStockRetailValue: Math.round(estimatedStockRetailValue * 100) / 100,
    estimatedStockCostValue: Math.round(estimatedStockCostValue * 100) / 100,
    damagedUnitsCount,
    expiredUnitsCount,
  };
}
