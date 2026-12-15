import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";

import { db } from "../firebase";
import type { Order, PaymentRecord } from "../types/Order";
import type {
  CashReconciliationRecord,
  RefundMethod,
  RefundRecord,
  RefundScope,
} from "../types/Financial";

const PAYMENTS_COLLECTION = "payments";
const REFUNDS_COLLECTION = "refunds";
const RECONCILIATIONS_COLLECTION = "cashReconciliations";
const ORDERS_COLLECTION = "orders";

function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function removeUndefined<T extends object>(obj: T): T {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result as T;
}

export async function recordVerifiedPayment(
  payment: PaymentRecord,
  firestore: Firestore = db,
): Promise<void> {
  const paymentRef = doc(firestore, PAYMENTS_COLLECTION, payment.id);
  await setDoc(paymentRef, removeUndefined({ ...payment }));
}

export function subscribeToPayments(
  onPayments: (payments: PaymentRecord[]) => void,
  onError: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  const q = query(
    collection(firestore, PAYMENTS_COLLECTION),
    orderBy("createdAt", "desc"),
    limit(2000),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      onPayments(snapshot.docs.map((d) => d.data() as PaymentRecord));
    },
    onError,
  );
}

export function subscribeToRefunds(
  onRefunds: (refunds: RefundRecord[]) => void,
  onError: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  const q = query(
    collection(firestore, REFUNDS_COLLECTION),
    orderBy("createdAt", "desc"),
    limit(1000),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      onRefunds(snapshot.docs.map((d) => d.data() as RefundRecord));
    },
    onError,
  );
}

export async function createManualRefundRequestInFirestore(
  input: {
    orderId?: string;
    posTransactionId?: string;
    scope: RefundScope;
    cancellationRecordIds?: string[];
    customerName: string;
    originalPaymentReference?: string;
    refundMethod: RefundMethod;
    amount: number;
    reason: string;
    notes?: string;
    actorUid: string;
    actorEmail?: string;
  },
  firestore: Firestore = db,
): Promise<RefundRecord> {
  const refundAmount = roundMoney(input.amount);
  if (!Number.isFinite(refundAmount) || refundAmount <= 0) {
    throw new Error("Refund amount must be greater than ₹0.");
  }
  if (!input.reason.trim()) {
    throw new Error("A refund reason is required.");
  }

  const now = new Date().toISOString();
  const refundId = `REF-${crypto.randomUUID().replace(/-/g, "").slice(0, 14).toUpperCase()}`;

  const record: RefundRecord = removeUndefined({
    id: refundId,
    orderId: input.orderId,
    posTransactionId: input.posTransactionId,
    scope: input.scope,
    cancellationRecordIds: input.cancellationRecordIds,
    customerName: input.customerName.trim() || "Guest",
    originalPaymentReference: input.originalPaymentReference?.trim() || undefined,
    refundMethod: input.refundMethod,
    amount: refundAmount,
    reason: input.reason.trim(),
    status: "pending" as const,
    notes: input.notes?.trim() || undefined,
    createdByUid: input.actorUid,
    createdByEmail: input.actorEmail,
    createdAt: now,
  } as RefundRecord);

  await setDoc(doc(firestore, REFUNDS_COLLECTION, refundId), record);
  return record;
}

export async function completeManualRefundInFirestore(
  input: {
    refundId: string;
    payoutReference?: string;
    notes?: string;
    actorUid: string;
    actorEmail?: string;
  },
  firestore: Firestore = db,
): Promise<RefundRecord> {
  const refundRef = doc(firestore, REFUNDS_COLLECTION, input.refundId);
  const now = new Date().toISOString();

  return runTransaction(firestore, async (transaction) => {
    const refundSnap = await transaction.get(refundRef);
    if (!refundSnap.exists()) {
      throw new Error("Refund record not found.");
    }

    const currentRefund = refundSnap.data() as RefundRecord;
    if (currentRefund.status === "completed") {
      throw new Error("This refund has already been marked completed.");
    }

    let orderSnapData: Order | null = null;
    const orderRef = currentRefund.orderId
      ? doc(firestore, ORDERS_COLLECTION, currentRefund.orderId)
      : null;

    if (orderRef) {
      const orderSnap = await transaction.get(orderRef);
      if (orderSnap.exists()) {
        orderSnapData = orderSnap.data() as Order;
      }
    }

    const updatedRefund: RefundRecord = removeUndefined({
      ...currentRefund,
      status: "completed" as const,
      payoutReference: input.payoutReference?.trim() || undefined,
      notes: input.notes?.trim() || currentRefund.notes,
      completedByUid: input.actorUid,
      completedByEmail: input.actorEmail,
      completedAt: now,
    } as RefundRecord);

    transaction.set(refundRef, updatedRefund);

    if (orderRef && orderSnapData) {
      const collected = roundMoney(
        orderSnapData.collectedAmount ??
          (orderSnapData.paymentStatus === "paid" ? orderSnapData.totalAmount : 0),
      );
      const alreadyRefunded = roundMoney(orderSnapData.refundedAmount ?? 0);

      if (collected <= 0) {
        throw new Error(
          "Cannot complete refund: no payment was collected for this order.",
        );
      }
      if (alreadyRefunded + currentRefund.amount > collected + 0.05) {
        throw new Error(
          `Refund exceeds collected payment amount (Collected ₹${collected.toFixed(2)}, already refunded ₹${alreadyRefunded.toFixed(2)}).`,
        );
      }

      const nextRefundedAmount = roundMoney(alreadyRefunded + currentRefund.amount);
      const nextEligibleRefund = Math.max(
        0,
        roundMoney((orderSnapData.eligibleRefundAmount ?? 0) - currentRefund.amount),
      );

      const updatedCancellations = (orderSnapData.itemCancellations ?? []).map(
        (rec) => {
          const matchesExplicit = currentRefund.cancellationRecordIds?.includes(
            rec.id,
          );
          const matchesImplicit =
            currentRefund.scope === "full-order" &&
            rec.refundStatus === "pending-manual-refund";

          if (matchesExplicit || matchesImplicit) {
            return { ...rec, refundStatus: "refunded" as const };
          }
          return rec;
        },
      );

      transaction.update(orderRef, {
        refundedAmount: nextRefundedAmount,
        eligibleRefundAmount: nextEligibleRefund,
        itemCancellations: updatedCancellations,
        ...(currentRefund.scope === "full-order"
          ? { paymentStatus: "refunded" }
          : {}),
        updatedAt: now,
      });
    }

    return updatedRefund;
  });
}

export function subscribeToCashReconciliations(
  onRecords: (records: CashReconciliationRecord[]) => void,
  onError: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  const q = query(
    collection(firestore, RECONCILIATIONS_COLLECTION),
    orderBy("closedAt", "desc"),
    limit(120),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      onRecords(
        snapshot.docs.map((d) => d.data() as CashReconciliationRecord),
      );
    },
    onError,
  );
}

export async function saveCashReconciliationInFirestore(
  input: Omit<CashReconciliationRecord, "id" | "createdAt" | "closedAt">,
  firestore: Firestore = db,
): Promise<CashReconciliationRecord> {
  const now = new Date().toISOString();
  const id = `CASHDRAWER-${input.shiftDate}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

  const record: CashReconciliationRecord = removeUndefined({
    ...input,
    id,
    staffName: input.staffName?.trim() || undefined,
    mismatchReason: input.mismatchReason?.trim() || undefined,
    openingCash: roundMoney(input.openingCash),
    cashSalesOnline: roundMoney(input.cashSalesOnline),
    cashSalesPos: roundMoney(input.cashSalesPos),
    totalCashSales: roundMoney(input.totalCashSales),
    cashRefundsIssued: roundMoney(input.cashRefundsIssued),
    approvedExpenses: roundMoney(input.approvedExpenses),
    cashWithdrawals: roundMoney(input.cashWithdrawals),
    expectedClosingCash: roundMoney(input.expectedClosingCash),
    actualClosingCash: roundMoney(input.actualClosingCash),
    actualPhysicalCash:
      input.actualPhysicalCash !== undefined
        ? roundMoney(input.actualPhysicalCash)
        : undefined,
    actualOnlineCash:
      input.actualOnlineCash !== undefined
        ? roundMoney(input.actualOnlineCash)
        : undefined,
    difference: roundMoney(input.difference),
    closedAt: now,
    createdAt: now,
  });

  await setDoc(doc(firestore, RECONCILIATIONS_COLLECTION, id), record);
  return record;
}
