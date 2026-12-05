import type {
  Order,
  OrderAdditionBatch,
  OrderItem,
} from "../types/Order";

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function isItemUnavailableOrCancelled(item: OrderItem): boolean {
  return item.itemStatus === "unavailable" || item.itemStatus === "cancelled";
}

export function isItemPendingCustomerDecision(item: OrderItem): boolean {
  return item.itemStatus === "unavailable" && !item.customerAcknowledgedAt;
}

export function countPendingUnavailableItems(
  order: Pick<Order, "items" | "additionalBatches">,
): number {
  let count = order.items.filter(isItemPendingCustomerDecision).length;

  for (const batch of order.additionalBatches ?? []) {
    if (batch.status === "cancelled") continue;
    count += batch.items.filter(isItemPendingCustomerDecision).length;
  }

  return count;
}

export function recalculateBatchFinancials(
  batch: OrderAdditionBatch,
): OrderAdditionBatch {
  const originalSubtotal =
    batch.originalSubtotal ?? batch.subtotal;
  const originalTaxAmount =
    batch.originalTaxAmount ?? batch.taxAmount;
  const originalTotalAmount =
    batch.originalTotalAmount ?? batch.totalAmount;

  const activeSubtotal = roundCurrency(
    batch.items
      .filter((item) => !isItemUnavailableOrCancelled(item))
      .reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
  );

  const gstRate = Math.max(0, Math.min(100, Number(batch.gstRate) || 0));
  const taxAmount = roundCurrency(activeSubtotal * (gstRate / 100));
  const totalAmount = roundCurrency(activeSubtotal + taxAmount);

  // Only refund amounts actually collected (never refund uncollected pending bills).
  const collectedAmount =
    batch.collectedAmount ??
    (batch.paymentStatus === "paid" ? originalTotalAmount : 0);
  const eligibleRefundAmount =
    collectedAmount > totalAmount
      ? roundCurrency(collectedAmount - totalAmount)
      : 0;

  return {
    ...batch,
    originalSubtotal,
    originalTaxAmount,
    originalTotalAmount,
    subtotal: activeSubtotal,
    taxAmount,
    totalAmount,
    collectedAmount,
    eligibleRefundAmount,
  };
}

export function recalculateOrderFinancials<T extends Order>(order: T): T {
  const originalSubtotal = order.originalSubtotal ?? order.subtotal;
  const originalTaxAmount = order.originalTaxAmount ?? order.taxAmount;
  const originalTotalAmount = order.originalTotalAmount ?? order.totalAmount;

  const activeSubtotal = roundCurrency(
    order.items
      .filter((item) => !isItemUnavailableOrCancelled(item))
      .reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
  );

  const gstRate = Math.max(0, Math.min(100, Number(order.gstRate) || 0));
  const taxAmount = roundCurrency(activeSubtotal * (gstRate / 100));
  const rawTotal = roundCurrency(activeSubtotal + taxAmount);
  const reservationCredit = Math.max(0, Number(order.reservationCreditApplied) || 0);
  const totalAmount = roundCurrency(Math.max(0, rawTotal - reservationCredit));

  // Only calculate eligible refund against verified collected money.
  const mainCollectedAmount =
    order.collectedAmount ??
    (order.paymentStatus === "paid" ? originalTotalAmount : 0);
  const mainEligibleRefund =
    mainCollectedAmount > totalAmount
      ? roundCurrency(mainCollectedAmount - totalAmount)
      : 0;

  const updatedBatches = (order.additionalBatches ?? []).map((batch) =>
    batch.status === "cancelled" ? batch : recalculateBatchFinancials(batch),
  );

  const batchesEligibleRefund = updatedBatches.reduce(
    (sum, batch) => sum + (batch.eligibleRefundAmount ?? 0),
    0,
  );

  // Subtract cancelled-item credit already redeemed on replacement batches so credit is never double-refunded.
  const creditRedeemed = updatedBatches.reduce(
    (sum, batch) =>
      batch.status === "cancelled"
        ? sum
        : sum + Math.max(0, Number(batch.cancelledCreditApplied) || 0),
    0,
  );

  const netEligibleRefund = Math.max(
    0,
    roundCurrency(mainEligibleRefund + batchesEligibleRefund - creditRedeemed),
  );

  const nextOrder: T = {
    ...order,
    originalSubtotal,
    originalTaxAmount,
    originalTotalAmount,
    subtotal: activeSubtotal,
    taxAmount,
    totalAmount,
    collectedAmount: mainCollectedAmount,
    eligibleRefundAmount: netEligibleRefund,
    additionalBatches: updatedBatches,
  };

  nextOrder.pendingItemActionCount = countPendingUnavailableItems(nextOrder);

  return nextOrder;
}
