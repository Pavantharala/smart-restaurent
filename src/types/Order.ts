
//
// SMART CAFE - ORDER TYPES
//
// Defines the structure used by customer orders.
//
// OrderItem and Order store price snapshots so future
// menu-price or GST changes do not affect old orders.
// Additional item batches have their own payment and
// kitchen status while retaining the original order ID.
//

import type { MenuCategory } from "./Menu";

export interface OrderCustomization {
  id: string;
  name: string;
  price: number;
}

export interface OrderItem {
  menuItemId: string;
  name: string;
  category?: MenuCategory;
  basePrice: number;
  customizations: OrderCustomization[];
  unitPrice: number;
  quantity: number;
  specialInstructions?: string;
  image?: string;
}

export type PaymentStatus =
  | "pending"
  | "paid"
  | "failed"
  | "refunded"
  | "cancelled";

export type OrderStatus =
  | "created"
  | "payment-pending"
  | "confirmed"
  | "accepted"
  | "preparing"
  | "ready"
  | "served"
  | "completed"
  | "cancelled";

export type OrderType =
  | "dine-in"
  | "waiting-lounge"
  | "takeaway";

export type PaymentMethod =
  | "upi"
  | "card"
  | "counter";

export interface OrderCustomer {
  name: string;
  phone?: string;
  email?: string;
}

// ============================================================
// ADDITIONAL ITEM BATCH
//
// Each time a customer adds more items to an existing order,
// the new items are stored as a separate batch.
//
// This keeps the original order payment and kitchen status
// independent from the newly added items.
// ============================================================

export interface OrderAdditionBatch {
  id: string;
  items: OrderItem[];

  status:
    | "payment-pending"
    | "confirmed"
    | "accepted"
    | "preparing"
    | "ready"
    | "served"
    | "cancelled";

  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;

  // Price snapshot for this additional batch.
  subtotal: number;
  gstRate: number;
  taxAmount: number;
  totalAmount: number;

  createdAt: string;
  updatedAt: string;
}

// ============================================================
// MAIN ORDER
// ============================================================

export interface Order {
  id: string;
  customerId?: string;
    // Firebase account that created this order.
  // Historical orders may not have this field.
  ownerUid?: string;
  customer: OrderCustomer;

  // Original items created with the order.
  items: OrderItem[];

  // Combined list of all additional items.
  // Retained for compatibility with existing order data.
  additionalItems: OrderItem[];

  // Separate payment and kitchen tracking for new additions.
  // Optional so older localStorage orders remain compatible.
  additionalBatches?: OrderAdditionBatch[];

  type: OrderType;
  status: OrderStatus;

  // Payment information for the original order.
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;

  // Original order price snapshot.
subtotal: number;

// Staff/Admin-maintained subtotal used for Lucky Draw eligibility.
// Includes the original subtotal and paid, non-cancelled additional batches.
luckyDrawEligibleSubtotal?: number;

  // GST percentage used for the original order.
  gstRate: number;

  // Original order GST amount.
  taxAmount: number;

  // Original order total including GST (after any reservation credit).
  totalAmount: number;

  // Paid reservation advance claimed against this order.
  reservationCreditApplied?: number;

  orderNotes?: string;

  tableId?: string;
  reservationId?: string;
  queueEntryId?: string;
  gamingSessionId?: string;

  createdAt: string;
  updatedAt: string;
}
