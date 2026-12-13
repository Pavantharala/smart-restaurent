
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

export type OrderItemStatus = "active" | "unavailable" | "cancelled";

export type KitchenPrepStatus =
  | "queued"
  | "accepted"
  | "preparing"
  | "ready"
  | "served"
  | "completed";
export type KitchenPriority = "normal" | "priority" | "rush";

export interface OrderItem {
  lineId?: string;
  menuItemId: string;
  name: string;
  category?: MenuCategory;
  basePrice: number;
  customizations: OrderCustomization[];
  unitPrice: number;
  quantity: number;
  specialInstructions?: string;
  image?: string;
  itemStatus?: OrderItemStatus;
  prepStatus?: KitchenPrepStatus;
  prepUpdatedAt?: string;
  cancellationReason?: string;
  cancelledByUid?: string;
  cancelledByRole?: "admin" | "staff" | "kitchen";
  unavailableAt?: string;
  customerAcknowledgedAt?: string;
  cancelledAt?: string;
}

export interface OrderItemCancellationRecord {
  id: string;
  targetType: "original" | "batch";
  batchId?: string;
  itemIndex: number;
  lineId?: string;
  menuItemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  itemTotalBeforeTax: number;
  reason: string;
  staffUid: string;
  staffRole: "admin" | "staff" | "kitchen";
  markedUnavailableAt: string;
  customerAcknowledgedAt?: string;
  refundEligibleAmount: number;
  refundStatus: "none" | "pending-manual-refund" | "refunded";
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
  | "takeaway"
  | "room-service";

export type PaymentMethod =
  | "upi"
  | "card"
  | "counter";

export type PaymentVerificationStatus =
  | "not-submitted"
  | "submitted-pending-verification"
  | "verified"
  | "rejected";

export interface BatchUpiSubmission {
  reference: string;
  verificationStatus: PaymentVerificationStatus;
  submittedAt: string;
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  posTransactionId?: string;
  ownerUid?: string;
  targetType: "original" | "batch" | "pos";
  batchId?: string;
  method: "upi" | "counter" | "cash" | "card";
  amountExpected: number;
  amountReceived: number;
  transactionReference?: string;
  verificationStatus: PaymentVerificationStatus;
  submittedByUid?: string;
  submittedAt?: string;
  verifiedByUid?: string;
  verifiedByEmail?: string;
  verifiedAt?: string;
  notes?: string;
  createdAt: string;
}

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

  // Manual UPI / Cash verification fields.
  paymentReference?: string;
  paymentVerificationStatus?: PaymentVerificationStatus;
  paymentSubmittedAt?: string;
  verifiedByUid?: string;
  verifiedByEmail?: string;
  verifiedAt?: string;
  paymentNotes?: string;

  // Price snapshot for this additional batch.
  subtotal: number;
  gstRate: number;
  taxAmount: number;
  totalAmount: number;

  // Preserved original prices & item cancellation adjustments.
  originalSubtotal?: number;
  originalTaxAmount?: number;
  originalTotalAmount?: number;
  collectedAmount?: number;
  eligibleRefundAmount?: number;

  // Phase 4 & 10: Replacement / Parcel service metadata.
  serviceType?: "dine-in" | "takeaway";
  isReplacement?: boolean;
  replacesItemNames?: string[];
  replacesItemIndex?: number;
  replacesTargetType?: "original" | "batch";
  replacesBatchId?: string;
  originalBatchTotalBeforeCredit?: number;
  cancelledCreditApplied?: number;
  inventoryDeducted?: boolean;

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
  salesChannel?: string;
  externalOrderRef?: string;

  // Payment information for the original order.
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  paymentReference?: string;
  paymentVerificationStatus?: PaymentVerificationStatus;
  paymentSubmittedAt?: string;
  verifiedByUid?: string;
  verifiedByEmail?: string;
  verifiedAt?: string;
  paymentNotes?: string;
  batchPaymentReferences?: Record<string, BatchUpiSubmission>;
  paymentRecords?: PaymentRecord[];
  isSplitPayment?: boolean;
  refundedAmount?: number;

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

  // Preserved original bill & item-level cancellation balances.
  originalSubtotal?: number;
  originalTaxAmount?: number;
  originalTotalAmount?: number;
  collectedAmount?: number;
  eligibleRefundAmount?: number;
  pendingItemActionCount?: number;
  itemCancellations?: OrderItemCancellationRecord[];

  // Paid reservation advance claimed against this order.
  reservationCreditApplied?: number;

  orderNotes?: string;

  tableId?: string;
  reservationId?: string;
  queueEntryId?: string;
  gamingSessionId?: string;
  roomId?: string;
  roomServiceName?: string;
  roomCallVerified?: boolean;
  roomCallVerifiedByUid?: string;
  roomCallVerifiedByEmail?: string;
  roomCallVerifiedAt?: string;
  roomDeliveryStatus?: "pending" | "dispatched" | "delivered";
  roomRunnerName?: string;
  roomDispatchedAt?: string;
  roomDeliveredAt?: string;
  inventoryDeducted?: boolean;
  priority?: KitchenPriority;
  priorityUpdatedAt?: string;

  editHistory?: OrderEditAuditEntry[];

  createdAt: string;
  updatedAt: string;
}

export interface OrderEditAuditEntry {
  id: string;
  itemName: string;
  action: "edited" | "removed";
  previousQty: number;
  newQty: number;
  previousUnitPrice: number;
  newUnitPrice: number;
  reason: string;
  staffName?: string;
  actorUid: string;
  actorEmail?: string;
  verifiedByAdmin: boolean;
  adminVerifierLabel?: string;
  editedAt: string;
}
