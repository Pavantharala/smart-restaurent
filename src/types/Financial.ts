export type RefundScope = "item" | "full-order" | "pos";
export type RefundMethod = "cash" | "upi";
export type RefundStatus = "pending" | "completed";

export interface RefundRecord {
  id: string;
  orderId?: string;
  posTransactionId?: string;
  scope: RefundScope;
  cancellationRecordIds?: string[];
  customerName: string;
  originalPaymentReference?: string;
  refundMethod: RefundMethod;
  amount: number;
  reason: string;
  status: RefundStatus;
  payoutReference?: string;
  notes?: string;
  createdByUid: string;
  createdByEmail?: string;
  createdAt: string;
  completedByUid?: string;
  completedByEmail?: string;
  completedAt?: string;
}

export interface CashReconciliationRecord {
  id: string;
  shiftDate: string; // YYYY-MM-DD
  openingCash: number;
  cashSalesOnline: number;
  cashSalesPos: number;
  totalCashSales: number;
  cashRefundsIssued: number;
  approvedExpenses: number;
  expenseNotes?: string;
  cashWithdrawals: number;
  withdrawalNotes?: string;
  expectedClosingCash: number;
  actualClosingCash: number;
  actualPhysicalCash?: number;
  actualOnlineCash?: number;
  difference: number;
  mismatchReason?: string;
  notes?: string;
  staffUid: string;
  staffName?: string;
  staffEmail?: string;
  closedAt: string;
  createdAt: string;
}

export interface ManualSplitPaymentInput {
  cashAmount: number;
  upiAmount: number;
  upiReference?: string;
  notes?: string;
}
