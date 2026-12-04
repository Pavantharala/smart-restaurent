import type { MenuCategory, MenuItem } from "../types/Menu";
import type { Order, OrderItem } from "../types/Order";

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
  const kitchenItems: OrderItem[] = [];
  const staffCounterItems: OrderItem[] = [];

  for (const item of items) {
    if (isStaffCounterItem(item, getItemById)) {
      staffCounterItems.push(item);
    } else {
      kitchenItems.push(item);
    }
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
  const baseStaffItems = partitionOrderItems(
    order.items,
    getItemById,
  ).staffCounterItems;

  const batchStaffItems = (order.additionalBatches ?? [])
    .filter((batch) => batch.status !== "cancelled")
    .flatMap(
      (batch) =>
        partitionOrderItems(batch.items, getItemById).staffCounterItems,
    );

  return [...baseStaffItems, ...batchStaffItems];
}

/**
 * Returns true only if the order contains at least one food item
 * (in its base items or any confirmed/active additional batch) for the Kitchen.
 * Orders with only cooldrinks and/or desserts return false so they go to Staff only.
 */
export function orderRequiresKitchen(
  order: Pick<Order, "items" | "additionalBatches">,
  getItemById?: CategoryLookup,
): boolean {
  const { kitchenItems } = partitionOrderItems(order.items, getItemById);
  if (kitchenItems.length > 0) {
    return true;
  }

  return (order.additionalBatches ?? []).some((batch) => {
    if (
      batch.status === "payment-pending" ||
      batch.status === "cancelled"
    ) {
      return false;
    }

    return (
      partitionOrderItems(batch.items, getItemById).kitchenItems.length > 0
    );
  });
}
