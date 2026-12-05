import type { MenuCategory, MenuItem } from "../types/Menu";
import type { Order, OrderItem } from "../types/Order";
import { resolveMenuItemImage } from "./menuImages";

type CategoryLookup = (id: string) => MenuItem | undefined;

const STAFF_COUNTER_CATEGORIES: ReadonlySet<MenuCategory> = new Set([
  "drinks",
  "desserts",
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
