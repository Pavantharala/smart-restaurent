import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";

import { db } from "../firebase";
import {
  aggregateStockRequests,
  prepareInventoryDeductionsInTransaction,
} from "./inventoryFirestore";
import {
  allocateSerialOrderId,
  generateFormattedOrderId,
} from "../utils/orderId";
import type { PaymentRecord } from "../types/Order";
import type {
  CreatePosTransactionInput,
  PosCartLine,
  PosTransaction,
} from "../types/Pos";

export const POS_TRANSACTIONS_COLLECTION = "posTransactions";
const PAYMENTS_COLLECTION = "payments";

function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function removeUndefined(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(removeUndefined);
  }
  if (value && typeof value === "object") {
    const cleaned: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      if (child !== undefined) {
        cleaned[key] = removeUndefined(child);
      }
    }
    return cleaned;
  }
  return value;
}

export function generatePosReceiptId(): string {
  return generateFormattedOrderId("counter-bill");
}

function createPosPaymentId(): string {
  return `PAY-${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
}

export function computePosTotals(input: {
  items: PosCartLine[];
  discountType: "none" | "percentage" | "fixed";
  discountValue: number;
  gstRate: number;
}) {
  const subtotal = roundMoney(
    input.items.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0,
    ),
  );

  let discountAmount = 0;
  if (input.discountType === "percentage") {
    const pct = Math.max(0, Math.min(100, Number(input.discountValue) || 0));
    discountAmount = roundMoney(subtotal * (pct / 100));
  } else if (input.discountType === "fixed") {
    discountAmount = roundMoney(
      Math.max(0, Math.min(subtotal, Number(input.discountValue) || 0)),
    );
  }

  discountAmount = Math.min(subtotal, discountAmount);
  const taxableSubtotal = roundMoney(Math.max(0, subtotal - discountAmount));
  const cleanGstRate = Math.max(0, Math.min(100, Number(input.gstRate) || 0));
  const taxAmount = roundMoney(taxableSubtotal * (cleanGstRate / 100));
  const totalAmount = roundMoney(taxableSubtotal + taxAmount);

  return {
    subtotal,
    discountAmount,
    taxableSubtotal,
    gstRate: cleanGstRate,
    taxAmount,
    totalAmount,
  };
}

export function subscribeToPosTransactions(
  onTransactions: (transactions: PosTransaction[]) => void,
  onError?: (error: Error) => void,
  firestore: Firestore = db,
  maxRecords = 2000,
): Unsubscribe {
  const q = query(
    collection(firestore, POS_TRANSACTIONS_COLLECTION),
    orderBy("createdAt", "desc"),
    limit(maxRecords),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      onTransactions(
        snapshot.docs.map((docSnap) => docSnap.data() as PosTransaction),
      );
    },
    (error) => {
      console.error("Smart Cafe: POS transactions listener error:", error);
      onError?.(error);
    },
  );
}

export async function createPosTransactionInFirestore(
  input: CreatePosTransactionInput,
  actor: {
    uid: string;
    email?: string;
    role: "admin" | "staff";
  },
  firestore: Firestore = db,
): Promise<PosTransaction> {
  if (input.items.length === 0) {
    throw new Error("Add at least one item to complete a billing sale.");
  }

  const sanitizedItems: PosCartLine[] = input.items.map((item) => {
    const qty = Math.floor(Number(item.quantity) || 0);
    if (qty <= 0 || item.unitPrice < 0) {
      throw new Error(`Invalid quantity or price for "${item.name}".`);
    }
    return {
      ...item,
      quantity: qty,
      unitPrice: roundMoney(item.unitPrice),
      note: item.note?.trim() || undefined,
    };
  });

  const totals = computePosTotals({
    items: sanitizedItems,
    discountType: input.discountType,
    discountValue: input.discountValue,
    gstRate: input.gstRate,
  });

  const cashReceived =
    input.paymentMode === "upi"
      ? 0
      : roundMoney(Math.max(0, Number(input.cashReceived) || 0));
  const upiReceived =
    input.paymentMode === "cash"
      ? 0
      : roundMoney(Math.max(0, Number(input.upiReceived) || 0));

  if (totals.totalAmount > 0 && cashReceived + upiReceived <= 0) {
    throw new Error("Received payment amount must be greater than ₹0.");
  }

  if (Math.abs(cashReceived + upiReceived - totals.totalAmount) > 0.01) {
    throw new Error(
      `Payment total (₹${(cashReceived + upiReceived).toFixed(2)}) must equal the final bill of ₹${totals.totalAmount.toFixed(2)}.`,
    );
  }

  if (upiReceived > 0 && !input.upiConfirmedByStaff) {
    throw new Error(
      "Confirm that you verified the UPI payment in the restaurant UPI app before completing the bill.",
    );
  }

  const cashTendered =
    input.cashTendered !== undefined
      ? roundMoney(Math.max(cashReceived, Number(input.cashTendered) || 0))
      : undefined;
  const changeReturned =
    cashTendered !== undefined
      ? roundMoney(Math.max(0, cashTendered - cashReceived))
      : undefined;

  const receiptId = await allocateSerialOrderId("counter-bill", firestore);
  const now = new Date().toISOString();
  const trimmedUpiRef = input.upiReference?.trim() || undefined;

  const paymentRecords: PaymentRecord[] = [];
  if (cashReceived > 0) {
    paymentRecords.push({
      id: createPosPaymentId(),
      orderId: receiptId,
      posTransactionId: receiptId,
      targetType: "pos",
      method: "cash",
      amountExpected: cashReceived,
      amountReceived: cashReceived,
      verificationStatus: "verified",
      submittedAt: now,
      verifiedByUid: actor.uid,
      verifiedByEmail: actor.email,
      verifiedAt: now,
      notes: `Billing Cash Counter (${receiptId})`,
      createdAt: now,
    });
  }

  if (upiReceived > 0) {
    paymentRecords.push({
      id: createPosPaymentId(),
      orderId: receiptId,
      posTransactionId: receiptId,
      targetType: "pos",
      method: "upi",
      amountExpected: upiReceived,
      amountReceived: upiReceived,
      transactionReference: trimmedUpiRef,
      verificationStatus: "verified",
      submittedAt: now,
      verifiedByUid: actor.uid,
      verifiedByEmail: actor.email,
      verifiedAt: now,
      notes: `Billing UPI Verified (${receiptId})`,
      createdAt: now,
    });
  }

  const posTransaction: PosTransaction = {
    id: receiptId,
    receiptNumber: receiptId,
    channel: "pos-counter",
    salesChannel: input.salesChannel?.trim() || "Direct Counter",
    externalOrderRef: input.externalOrderRef?.trim() || undefined,
    customerName: input.customerName?.trim() || "Walk-in Customer",
    customerPhone: input.customerPhone?.trim() || undefined,
    items: sanitizedItems,
    subtotal: totals.subtotal,
    discountType: input.discountType,
    discountValue: roundMoney(Number(input.discountValue) || 0),
    discountAmount: totals.discountAmount,
    discountReason: input.discountReason?.trim() || undefined,
    taxableSubtotal: totals.taxableSubtotal,
    gstRate: totals.gstRate,
    taxAmount: totals.taxAmount,
    totalAmount: totals.totalAmount,
    paymentMode: input.paymentMode,
    cashReceived,
    cashTendered,
    changeReturned,
    upiReceived,
    upiReference: trimmedUpiRef,
    paymentRecords,
    status: "completed",
    inventoryDeducted: true,
    cashierUid: actor.uid,
    cashierEmail: actor.email,
    cashierRole: actor.role,
    notes: input.notes?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  };

  const stockRequests = aggregateStockRequests(
    sanitizedItems.map((item) => ({
      menuItemId: item.menuItemId,
      name: item.name,
      quantity: item.quantity,
    })),
  );

  const posRef = doc(firestore, POS_TRANSACTIONS_COLLECTION, receiptId);

  await runTransaction(firestore, async (transaction) => {
    const existingSnap = await transaction.get(posRef);
    if (existingSnap.exists()) {
      throw new Error("Duplicate billing receipt ID detected. Please try again.");
    }

    const commitInventory = await prepareInventoryDeductionsInTransaction(
      transaction,
      firestore,
      stockRequests,
    );

    transaction.set(posRef, removeUndefined(posTransaction));

    for (const payment of paymentRecords) {
      const paymentRef = doc(firestore, PAYMENTS_COLLECTION, payment.id);
      transaction.set(paymentRef, removeUndefined(payment));
    }

    commitInventory({
      movementType: "pos-sale",
      orderId: receiptId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      notes: `Counter billing sale (${receiptId})`,
    });
  });

  return posTransaction;
}

export function formatPosReceiptText(
  tx: PosTransaction,
  cafe: {
    restaurantName: string;
    restaurantAddress?: string;
    restaurantPhone?: string;
  },
): string {
  const lines: string[] = [
    cafe.restaurantName.toUpperCase(),
    cafe.restaurantAddress || "",
    cafe.restaurantPhone ? `Tel: ${cafe.restaurantPhone}` : "",
    "----------------------------------------",
    `Receipt: ${tx.receiptNumber}`,
    tx.salesChannel && tx.salesChannel !== "Direct Counter"
      ? `Source:  ${tx.salesChannel}${tx.externalOrderRef ? ` (#${tx.externalOrderRef})` : ""}`
      : "",
    `Date:    ${new Date(tx.createdAt).toLocaleString()}`,
    `Guest:   ${tx.customerName}${tx.customerPhone ? ` (${tx.customerPhone})` : ""}`,
    `Cashier: ${tx.cashierEmail || tx.cashierUid}`,
    "----------------------------------------",
  ].filter(Boolean);

  let originalItemsSubtotal = 0;
  let hasPriceOverride = false;

  for (const item of tx.items) {
    const lineTotal = (item.unitPrice * item.quantity).toFixed(2);
    const origUnit =
      typeof item.originalUnitPrice === "number" &&
      Number.isFinite(item.originalUnitPrice)
        ? item.originalUnitPrice
        : item.unitPrice;
    originalItemsSubtotal += origUnit * item.quantity;
    const priceChanged = Math.abs(origUnit - item.unitPrice) > 0.005;
    if (priceChanged) hasPriceOverride = true;

    lines.push(`${item.name}`);
    lines.push(
      `  ${item.quantity} x ₹${item.unitPrice.toFixed(2)} = ₹${lineTotal}${
        priceChanged ? ` (Orig: ₹${origUnit.toFixed(2)})` : ""
      }`,
    );
    if (item.note) {
      lines.push(`  Note: ${item.note}`);
    }
  }

  lines.push("----------------------------------------");
  if (hasPriceOverride || tx.discountAmount > 0) {
    lines.push(`Original Amount: ₹${originalItemsSubtotal.toFixed(2)}`);
  }
  lines.push(`Subtotal:        ₹${tx.subtotal.toFixed(2)}`);
  if (tx.discountAmount > 0) {
    lines.push(`Discount:       -₹${tx.discountAmount.toFixed(2)}`);
  }
  lines.push(
    `GST (${tx.gstRate}%):      ₹${tx.taxAmount.toFixed(2)}`,
  );
  lines.push(`TOTAL PAID:      ₹${tx.totalAmount.toFixed(2)}`);
  lines.push("----------------------------------------");
  lines.push(`Payment Mode:    ${tx.paymentMode.toUpperCase()}`);
  if (tx.cashReceived > 0) {
    lines.push(`  Cash Received: ₹${tx.cashReceived.toFixed(2)}`);
  }
  if (tx.changeReturned && tx.changeReturned > 0) {
    lines.push(`  Change Given:  ₹${tx.changeReturned.toFixed(2)}`);
  }
  if (tx.upiReceived > 0) {
    lines.push(`  UPI Received:  ₹${tx.upiReceived.toFixed(2)}`);
    if (tx.upiReference) {
      lines.push(`  UPI Ref/UTR:   ${tx.upiReference}`);
    }
  }
  lines.push("----------------------------------------");
  lines.push(`Thank you for visiting ${cafe.restaurantName || "Aroma Bakery"}!`);
  lines.push("Order & Track: https://smart-restaurent-6837a.web.app");
  return lines.join("\n");
}
