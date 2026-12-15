import type { MenuCategory, MenuItem } from "../types/Menu";
import type {
  KitchenPrepStatus,
  Order,
  OrderAdditionBatch,
  OrderItem,
  OrderStatus,
} from "../types/Order";
import { isItemUnavailableOrCancelled } from "./orderCancellation";
import { resolveMenuItemImage } from "./menuImages";

type CategoryLookup = (id: string) => MenuItem | undefined;

const STAFF_COUNTER_CATEGORIES: ReadonlySet<MenuCategory> = new Set([
  "drinks",
  "desserts",
  "bakery",
  "pastries",
  "sweets",
  "cakes",
]);

/**
 * Determines whether an order item belongs to Staff counter service
 * (cooldrinks and desserts) rather than Kitchen preparation (food/snacks/specials).
 */
export function isStaffCounterItem(
  item: Pick<OrderItem, "menuItemId" | "name"> & {
    category?: MenuCategory;
  },
  getItemById?: CategoryLookup,
): boolean {
  const normalizedId = item.menuItemId.trim().toLowerCase();
  if (
    normalizedId.startsWith("drink-") ||
    normalizedId.startsWith("dessert-")
  ) {
    return true;
  }

  const resolvedCategory =
    item.category ?? getItemById?.(item.menuItemId)?.category;

  return resolvedCategory ? STAFF_COUNTER_CATEGORIES.has(resolvedCategory) : false;
}

export interface PartitionedOrderItem {
  item: OrderItem;
  originalIndex: number;
}

/**
 * Splits a list of order items into food items prepared in the kitchen
 * and cooldrinks/desserts handled directly by staff, preserving original indices.
 */
export function partitionOrderItemsWithIndex(
  items: OrderItem[],
  getItemById?: CategoryLookup,
): {
  kitchenItems: PartitionedOrderItem[];
  staffCounterItems: PartitionedOrderItem[];
} {
  const kitchenItems: PartitionedOrderItem[] = [];
  const staffCounterItems: PartitionedOrderItem[] = [];

  items.forEach((item, originalIndex) => {
    if (isStaffCounterItem(item, getItemById)) {
      staffCounterItems.push({ item, originalIndex });
    } else {
      kitchenItems.push({ item, originalIndex });
    }
  });

  return { kitchenItems, staffCounterItems };
}

/**
 * Splits a list of order items into food items prepared in the kitchen
 * and cooldrinks/desserts handled directly by staff.
 */
export function partitionOrderItems(
  items: OrderItem[],
  getItemById?: CategoryLookup,
): {
  kitchenItems: OrderItem[];
  staffCounterItems: OrderItem[];
} {
  const { kitchenItems, staffCounterItems } = partitionOrderItemsWithIndex(
    items,
    getItemById,
  );

  return {
    kitchenItems: kitchenItems.map((entry) => entry.item),
    staffCounterItems: staffCounterItems.map((entry) => entry.item),
  };
}

/**
 * Partitions all items (base order items + non-cancelled additional batches)
 * into kitchen food items and non-kitchen Staff items (cooldrinks & desserts).
 */
export function partitionAllOrderItems(
  order: Pick<Order, "items" | "additionalBatches">,
  getItemById?: CategoryLookup,
): {
  kitchenItems: OrderItem[];
  staffCounterItems: OrderItem[];
} {
  const basePartition = partitionOrderItems(order.items, getItemById);
  const kitchenItems = [...basePartition.kitchenItems];
  const staffCounterItems = [...basePartition.staffCounterItems];

  for (const batch of order.additionalBatches ?? []) {
    if (batch.status === "cancelled") {
      continue;
    }

    const batchPartition = partitionOrderItems(batch.items, getItemById);
    kitchenItems.push(...batchPartition.kitchenItems);
    staffCounterItems.push(...batchPartition.staffCounterItems);
  }

  return { kitchenItems, staffCounterItems };
}

/**
 * Collects all cooldrinks and desserts across an order's base items
 * and non-cancelled additional batches for Staff counter service.
 */
export function getOrderStaffCounterItems(
  order: Pick<Order, "items" | "additionalBatches">,
  getItemById?: CategoryLookup,
): OrderItem[] {
  return partitionAllOrderItems(order, getItemById).staffCounterItems;
}

export function getOrderItemImage(
  item: Pick<OrderItem, "menuItemId" | "name" | "category" | "image">,
  getItemById?: CategoryLookup,
): string {
  const menuItem = getItemById?.(item.menuItemId);
  return resolveMenuItemImage({
    id: item.menuItemId,
    name: item.name,
    category: menuItem?.category ?? item.category,
    foodType: menuItem?.foodType,
    image: menuItem?.image || item.image,
  });
}

/**
 * Returns true only if the order contains at least one food item
 * (in its base items or any confirmed/active additional batch) for the Kitchen.
 * Orders with only cooldrinks and/or desserts return false so they go to Staff only.
 */
export function orderRequiresKitchen(
  order: Pick<Order, "items" | "additionalBatches"> & { type?: Order["type"] },
  getItemById?: CategoryLookup,
): boolean {
  const { kitchenItems } = partitionOrderItems(order.items, getItemById);
  if (kitchenItems.length > 0) {
    return true;
  }

  return (order.additionalBatches ?? []).some((batch) => {
    if (batch.status === "cancelled") {
      return false;
    }

    if (
      order.type === "takeaway" &&
      batch.status === "payment-pending" &&
      !batch.isReplacement
    ) {
      return false;
    }

    return (
      partitionOrderItems(batch.items, getItemById).kitchenItems.length > 0
    );
  });
}

// ============================================================
// KITCHEN <-> CUSTOMER LIVE PREP STATUS SYNCHRONIZATION
// ============================================================

export const PREP_STAGE_RANK: Record<KitchenPrepStatus, number> = {
  queued: 0,
  accepted: 1,
  preparing: 2,
  ready: 3,
  served: 4,
  completed: 5,
};

export function orderStatusToPrepStatus(
  status: OrderStatus,
): KitchenPrepStatus | null {
  switch (status) {
    case "accepted":
      return "accepted";
    case "preparing":
      return "preparing";
    case "ready":
      return "ready";
    case "served":
      return "served";
    case "completed":
      return "completed";
    default:
      return null;
  }
}

export function syncItemsPrepStatusToStage(
  items: OrderItem[],
  targetPrep: KitchenPrepStatus | null,
  now: string,
  options: {
    kitchenOnly?: boolean;
    getItemById?: CategoryLookup;
  } = {},
): OrderItem[] {
  if (!targetPrep) {
    return items;
  }

  const targetRank = PREP_STAGE_RANK[targetPrep];
  let changed = false;

  const nextItems = items.map((item) => {
    if (isItemUnavailableOrCancelled(item)) {
      return item;
    }

    if (options.kitchenOnly && isStaffCounterItem(item, options.getItemById)) {
      return item;
    }

    const currentPrep: KitchenPrepStatus = item.prepStatus ?? "queued";
    if (PREP_STAGE_RANK[currentPrep] >= targetRank) {
      return item;
    }

    changed = true;
    return {
      ...item,
      prepStatus: targetPrep,
      prepUpdatedAt: now,
    };
  });

  return changed ? nextItems : items;
}

export function syncAdditionalBatchesPrepStatusToStage(
  batches: OrderAdditionBatch[] | undefined,
  orderType: Order["type"],
  targetPrep: KitchenPrepStatus | null,
  now: string,
  options: {
    kitchenOnly?: boolean;
    advanceBatchStatus?: boolean;
    getItemById?: CategoryLookup;
  } = {},
): OrderAdditionBatch[] | undefined {
  if (!batches || batches.length === 0 || !targetPrep) {
    return batches;
  }

  let changed = false;

  const nextBatches = batches.map((batch) => {
    if (batch.status === "cancelled") {
      return batch;
    }

    if (
      orderType === "takeaway" &&
      batch.status === "payment-pending" &&
      !batch.isReplacement
    ) {
      return batch;
    }

    const syncedItems = syncItemsPrepStatusToStage(
      batch.items,
      targetPrep,
      now,
      {
        kitchenOnly: options.kitchenOnly,
        getItemById: options.getItemById,
      },
    );

    let nextBatchStatus = batch.status;
    if (options.advanceBatchStatus) {
      const batchStatusRank: Partial<Record<OrderAdditionBatch["status"], number>> = {
        "payment-pending": 0,
        confirmed: 0,
        accepted: 1,
        preparing: 2,
        ready: 3,
        served: 4,
      };
      const currentBatchRank = batchStatusRank[batch.status];
      const cappedTargetStatus: OrderAdditionBatch["status"] | null =
        targetPrep === "completed" || targetPrep === "served"
          ? batch.paymentStatus === "paid"
            ? "served"
            : "ready"
          : targetPrep === "accepted" ||
              targetPrep === "preparing" ||
              targetPrep === "ready"
            ? targetPrep
            : null;
      const cappedRank = cappedTargetStatus
        ? PREP_STAGE_RANK[cappedTargetStatus === "ready" || cappedTargetStatus === "preparing" || cappedTargetStatus === "accepted" || cappedTargetStatus === "served" ? cappedTargetStatus : "queued"]
        : -1;

      if (
        cappedTargetStatus &&
        currentBatchRank !== undefined &&
        currentBatchRank < cappedRank
      ) {
        nextBatchStatus = cappedTargetStatus;
      }
    }

    if (syncedItems !== batch.items || nextBatchStatus !== batch.status) {
      changed = true;
      return {
        ...batch,
        items: syncedItems,
        status: nextBatchStatus,
        updatedAt: now,
      };
    }

    return batch;
  });

  return changed ? nextBatches : batches;
}

/**
 * Derives at most one valid Kitchen forward step on the overall order status
 * when individual items advance in `updateKitchenItemPrepStatus`:
 * - `confirmed -> accepted` when at least one active item reaches accepted+
 * - `accepted -> preparing` when at least one active item starts preparing+
 * - `preparing -> ready` when ALL active items are ready+
 * - `ready -> served` when ALL active items are served+
 */
export function deriveNextOrderStatusFromItemPrep(
  currentStatus: OrderStatus,
  items: OrderItem[],
  additionalBatches: OrderAdditionBatch[] | undefined,
  orderType: Order["type"],
  getItemById?: CategoryLookup,
): OrderStatus {
  const baseActiveKitchen = items.filter(
    (item) =>
      !isItemUnavailableOrCancelled(item) &&
      !isStaffCounterItem(item, getItemById),
  );

  let activeTracked = baseActiveKitchen;

  if (activeTracked.length === 0) {
    const batchActiveKitchen: OrderItem[] = [];
    for (const batch of additionalBatches ?? []) {
      if (batch.status === "cancelled") continue;
      if (
        orderType === "takeaway" &&
        batch.status === "payment-pending" &&
        !batch.isReplacement
      ) {
        continue;
      }
      for (const item of batch.items) {
        if (
          !isItemUnavailableOrCancelled(item) &&
          !isStaffCounterItem(item, getItemById)
        ) {
          batchActiveKitchen.push(item);
        }
      }
    }
    activeTracked =
      batchActiveKitchen.length > 0
        ? batchActiveKitchen
        : items.filter((item) => !isItemUnavailableOrCancelled(item));
  }

  if (activeTracked.length === 0) {
    return currentStatus;
  }

  const ranks = activeTracked.map(
    (item) => PREP_STAGE_RANK[item.prepStatus ?? "queued"],
  );
  const maxRank = Math.max(...ranks);
  const minRank = Math.min(...ranks);

  if (currentStatus === "confirmed" && maxRank >= PREP_STAGE_RANK.accepted) {
    return "accepted";
  }

  if (currentStatus === "accepted" && maxRank >= PREP_STAGE_RANK.preparing) {
    return "preparing";
  }

  if (currentStatus === "preparing" && minRank >= PREP_STAGE_RANK.ready) {
    return "ready";
  }

  if (currentStatus === "ready" && minRank >= PREP_STAGE_RANK.served) {
    return "served";
  }

  return currentStatus;
}

export type CustomerItemPrepTone =
  | "queued"
  | "accepted"
  | "preparing"
  | "ready"
  | "served"
  | "counter"
  | "danger";

export function getCustomerItemPrepDisplay(
  item: OrderItem,
  orderStatus: OrderStatus,
  batchStatus?: OrderAdditionBatch["status"],
  getItemById?: CategoryLookup,
): { label: string; tone: CustomerItemPrepTone } {
  if (isItemUnavailableOrCancelled(item)) {
    const awaitingCustomer =
      item.itemStatus === "unavailable" && !item.customerAcknowledgedAt;
    return {
      label: awaitingCustomer ? "Unavailable" : "Cancelled",
      tone: "danger",
    };
  }

  if (orderStatus === "cancelled" || batchStatus === "cancelled") {
    return { label: "Cancelled", tone: "danger" };
  }

  if (isStaffCounterItem(item, getItemById)) {
    if (
      orderStatus === "completed" ||
      orderStatus === "served" ||
      batchStatus === "served"
    ) {
      return { label: "Served", tone: "served" };
    }
    return { label: "Counter Item", tone: "counter" };
  }

  const effectivePrep: KitchenPrepStatus =
    item.prepStatus ??
    (orderStatus === "completed" || orderStatus === "served"
      ? orderStatus
      : "queued");

  switch (effectivePrep) {
    case "accepted":
      return { label: "Accepted", tone: "accepted" };
    case "preparing":
      return { label: "Preparing", tone: "preparing" };
    case "ready":
      return { label: "Ready", tone: "ready" };
    case "served":
      return { label: "Served", tone: "served" };
    case "completed":
      return { label: "Completed", tone: "served" };
    default:
      return { label: "In Queue", tone: "queued" };
  }
}
