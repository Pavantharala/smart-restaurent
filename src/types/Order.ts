


// =========================================================
// SMART CAFE - ORDER TYPES
// =========================================================
//
// Defines the structure used by customer orders.
//
// OrderItem and Order store price snapshots so future
// menu-price or GST changes do not affect old orders.
// =========================================================

export interface OrderCustomization {
  id: string;
  name: string;
  price: number;
}

export interface OrderItem {
  menuItemId: string;
  name: string;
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

export interface Order {
  id: string;
  customerId?: string;
  customer: OrderCustomer;

  items: OrderItem[];
  additionalItems: OrderItem[];

  type: OrderType;
  status: OrderStatus;

  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;

  // Price snapshot at the time the order is created.
  subtotal: number;

  // GST percentage used for this order.
  gstRate: number;

  // GST amount calculated using the saved GST rate.
  taxAmount: number;

  // Final amount including GST.
  totalAmount: number;

  orderNotes?: string;

  tableId?: string;
  reservationId?: string;
  queueEntryId?: string;
  gamingSessionId?: string;

  createdAt: string;
  updatedAt: string;
}
