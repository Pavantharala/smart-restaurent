import type { MenuCategory } from "./Menu";

export type InventoryUnit = "pcs" | "plates" | "cups" | "bottles" | "packs" | "kg";

export type InventoryMovementType =
  | "initial"
  | "manual-add"
  | "manual-adjust"
  | "online-sale"
  | "pos-sale"
  | "damaged"
  | "expired"
  | "restock";

export interface InventoryItem {
  id: string; // Matches MenuItem.id (no barcode fields)
  menuItemId: string;
  name: string;
  category: MenuCategory;
  trackInventory: boolean;
  stockQuantity: number;
  lowStockThreshold: number;
  unit: InventoryUnit;
  costPrice?: number;
  lastChangeType?: InventoryMovementType;
  lastOrderId?: string;
  lastActorUid?: string;
  updatedByUid?: string;
  updatedByEmail?: string;
  updatedAt: string;
  createdAt: string;
}

export interface InventoryLog {
  id: string;
  inventoryId: string;
  menuItemId: string;
  itemName: string;
  category: MenuCategory;
  movementType: InventoryMovementType;
  previousStock: number;
  delta: number;
  newStock: number;
  orderId?: string;
  batchId?: string;
  notes?: string;
  actorUid: string;
  actorEmail?: string;
  actorRole?: "admin" | "staff" | "customer";
  createdAt: string;
}

export interface InventoryReportSummary {
  trackedCount: number;
  untrackedCount: number;
  healthyStockCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  totalUnitsOnHand: number;
  estimatedStockRetailValue: number;
  estimatedStockCostValue: number;
  damagedUnitsCount: number;
  expiredUnitsCount: number;
}
