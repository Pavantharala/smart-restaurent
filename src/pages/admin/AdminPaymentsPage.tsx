import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Banknote,
  CheckCircle2,
  Clock3,
  Download,
  RotateCcw,
  ShieldAlert,
  Wallet,
} from "lucide-react";

import { useOrder } from "../../context/OrderContext";
import { usePos } from "../../context/PosContext";
import { useAuth } from "../../context/AuthContext";
import {
  completeManualRefundInFirestore,
  createManualRefundRequestInFirestore,
  saveCashReconciliationInFirestore,
  subscribeToCashReconciliations,
  subscribeToPayments,
  subscribeToRefunds,
} from "../../services/paymentFirestore";
import type { PaymentRecord } from "../../types/Order";
import type {
  CashReconciliationRecord,
  RefundMethod,
  RefundRecord,
  RefundScope,
} from "../../types/Financial";
import { formatCurrency } from "../../utils/formatCurrency";
import ManualPaymentVerifyPanel from "../../components/orders/ManualPaymentVerifyPanel";

import "./AdminPaymentsPage.css";

type DashboardTab =
  | "verifications"
  | "transactions"
  | "refunds"
  | "reconciliation";

type PeriodFilter =
  | "today"
  | "yesterday"
  | "week"
  | "month"
  | "all"
  | "custom";

type MethodFilter = "all" | "upi" | "cash" | "counter";
type StatusFilter = "all" | "paid" | "pending" | "failed" | "refunded";

interface PendingPaymentQueueItem {
  key: string;
  orderId: string;
  customerName: string;
  targetType: "original" | "batch" | "combined";
  batchId?: string;
  batchCount?: number;
  method: "upi" | "counter" | "card";
  expectedAmount: number;
  customerReference?: string;
  verificationStatus?: string;
  createdAt: string;
}

function getLocalDateStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isoToLocalDateStr(iso: string | undefined): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return getLocalDateStr(parsed);
}

function formatExactCash(amount: number): string {
  const num = Number(amount) || 0;
  const hasDecimals = Math.abs(num - Math.round(num)) > 0.004;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(num);
}

function resolveWindow(
  period: PeriodFilter,
  customStart: string,
  customEnd: string,
): { startMs: number | null; endMs: number | null; label: string } {
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  );

  if (period === "all") {
    return { startMs: null, endMs: null, label: "All Time" };
  }
  if (period === "today") {
    return {
      startMs: startOfToday.getTime(),
      endMs: startOfToday.getTime() + 86_400_000,
      label: "Today",
    };
  }
  if (period === "yesterday") {
    return {
      startMs: startOfToday.getTime() - 86_400_000,
      endMs: startOfToday.getTime(),
      label: "Yesterday",
    };
  }
  if (period === "week") {
    return {
      startMs: startOfToday.getTime() - 6 * 86_400_000,
      endMs: startOfToday.getTime() + 86_400_000,
      label: "Last 7 Days",
    };
  }
  if (period === "month") {
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    return {
      startMs: startOfMonth.getTime(),
      endMs: startOfToday.getTime() + 86_400_000,
      label: "This Month",
    };
  }

  const parsedStart = new Date(`${customStart}T00:00:00`).getTime();
  const parsedEnd = new Date(`${customEnd}T23:59:59.999`).getTime();
  if (
    !Number.isFinite(parsedStart) ||
    !Number.isFinite(parsedEnd) ||
    parsedEnd < parsedStart
  ) {
    return { startMs: null, endMs: null, label: "Custom Range" };
  }
  return {
    startMs: parsedStart,
    endMs: parsedEnd,
    label: `${customStart} to ${customEnd}`,
  };
}

function isWithinMs(
  iso: string | undefined,
  startMs: number | null,
  endMs: number | null,
): boolean {
  if (startMs === null || endMs === null) return true;
  if (!iso) return false;
  const ts = new Date(iso).getTime();
  return Number.isFinite(ts) && ts >= startMs && ts <= endMs;
}

function escapeCsvCell(value: string | number | undefined): string {
  const str = String(value ?? "");
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows.map((row) => row.map(escapeCsvCell).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function AdminPaymentsPage() {
  const navigate = useNavigate();
  const {
    orders,
    confirmPayment,
    confirmSplitPayment,
    markPaymentFailed,
    confirmAdditionalPayment,
  } = useOrder();
  const { posTransactions } = usePos();
  const { user, role } = useAuth();

  const todayStr = getLocalDateStr(new Date());

  const [activeTab, setActiveTab] = useState<DashboardTab>("verifications");
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>("today");
  const [customStart, setCustomStart] = useState(todayStr);
  const [customEnd, setCustomEnd] = useState(todayStr);
  const [methodFilter, setMethodFilter] = useState<MethodFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const [ledgerRecords, setLedgerRecords] = useState<PaymentRecord[]>([]);
  const [refundRecords, setRefundRecords] = useState<RefundRecord[]>([]);
  const [reconciliationRecords, setReconciliationRecords] = useState<
    CashReconciliationRecord[]
  >([]);

  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  // Refund Modal / Form State
  const [refundOrderId, setRefundOrderId] = useState("");
  const [refundScope, setRefundScope] = useState<RefundScope>("full-order");
  const [refundCustomerName, setRefundCustomerName] = useState("");
  const [refundOrigRef, setRefundOrigRef] = useState("");
  const [refundMethod, setRefundMethod] = useState<RefundMethod>("cash");
  const [refundAmountInput, setRefundAmountInput] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [refundSubmitting, setRefundSubmitting] = useState(false);

  // Reconciliation Drawer State
  const [shiftDate, setShiftDate] = useState(todayStr);
  const [openingCashInput, setOpeningCashInput] = useState("1000");
  const [expensesInput, setExpensesInput] = useState("0");
  const [expenseNotes, setExpenseNotes] = useState("");
  const [withdrawalsInput, setWithdrawalsInput] = useState("0");
  const [withdrawalNotes, setWithdrawalNotes] = useState("");
  const [physicalCashInput, setPhysicalCashInput] = useState("");
  const [onlineCashInput, setOnlineCashInput] = useState("");
  const [reconStaffName, setReconStaffName] = useState("");
  const [reconMismatchReason, setReconMismatchReason] = useState("");
  const [drawerNotes, setDrawerNotes] = useState("");
  const [savingDrawer, setSavingDrawer] = useState(false);

  useEffect(() => {
    if (
      (role !== "admin" && role !== "staff") ||
      !user?.uid ||
      user.uid.startsWith("local-")
    ) {
      return;
    }

    const unsubPay = subscribeToPayments(
      (records) => setLedgerRecords(records),
      (err) => console.warn("[Smart Cafe] Payments listener error:", err),
    );
    const unsubRefunds = subscribeToRefunds(
      (records) => setRefundRecords(records),
      (err) => console.warn("[Smart Cafe] Refunds listener error:", err),
    );
    const unsubRecon = subscribeToCashReconciliations(
      (records) => setReconciliationRecords(records),
      (err) => console.warn("[Smart Cafe] Reconciliations listener error:", err),
    );

    return () => {
      unsubPay();
      unsubRefunds();
      unsubRecon();
    };
  }, [role, user?.uid]);

  const activeWindow = useMemo(
    () => resolveWindow(periodFilter, customStart, customEnd),
    [periodFilter, customStart, customEnd],
  );

  // Financial Metrics separated cleanly across Gross, Discounts, Collections, Pending, Failed, Refunds, Outstanding
  const dashboardData = useMemo(() => {
    let grossOnline = 0;
    let onlineCollected = 0;
    let grossPos = 0;
    let posCollected = 0;
    let discounts = 0;
    let upiCollections = 0;
    let cashCollections = 0;
    let pendingAmount = 0;
    let failedAmount = 0;
    let failedCount = 0;
    let splitCount = 0;
    let splitTotal = 0;
    let pendingRefundEligible = 0;

    const pendingQueue: PendingPaymentQueueItem[] = [];
    const fallbackLedger: PaymentRecord[] = [];

    for (const order of orders) {
      if (order.status === "cancelled") continue;

      const unpaidBatches = (order.additionalBatches ?? []).filter(
        (b) => b.status !== "cancelled" && b.paymentStatus === "pending",
      );
      const origPending = order.paymentStatus === "pending";
      const totalPendingDue =
        Math.round(
          ((origPending ? Number(order.totalAmount) || 0 : 0) +
            unpaidBatches.reduce(
              (s, b) => s + (Number(b.totalAmount) || 0),
              0,
            )) *
            100,
        ) / 100;

      if (origPending || unpaidBatches.length > 0) {
        const hasUpi =
          (origPending && order.paymentMethod === "upi") ||
          unpaidBatches.some((b) => b.paymentMethod === "upi");
        const firstBatchRef = unpaidBatches
          .map(
            (b) =>
              order.batchPaymentReferences?.[b.id]?.reference ??
              b.paymentReference,
          )
          .find(Boolean);
        const firstBatchStatus = unpaidBatches
          .map(
            (b) =>
              order.batchPaymentReferences?.[b.id]?.verificationStatus ??
              b.paymentVerificationStatus,
          )
          .find(Boolean);

        pendingQueue.push({
          key: `combined-${order.id}`,
          orderId: order.id,
          customerName: order.customer.name || "Guest",
          targetType:
            unpaidBatches.length > 0 && !origPending && unpaidBatches.length === 1
              ? "batch"
              : unpaidBatches.length > 0
                ? "combined"
                : "original",
          ...(unpaidBatches.length === 1 && !origPending
            ? { batchId: unpaidBatches[0].id }
            : {}),
          batchCount: unpaidBatches.length,
          method: hasUpi
            ? "upi"
            : origPending
              ? order.paymentMethod
              : unpaidBatches[0].paymentMethod,
          expectedAmount: totalPendingDue,
          customerReference: order.paymentReference || firstBatchRef,
          verificationStatus: order.paymentVerificationStatus || firstBatchStatus,
          createdAt: order.createdAt,
        });
      }

      if (!isWithinMs(order.createdAt, activeWindow.startMs, activeWindow.endMs)) {
        continue;
      }

      // Apply method & status filters cleanly to order metrics
      const matchesStatus =
        statusFilter === "all" || order.paymentStatus === statusFilter;

      if (matchesStatus) {
        if (order.paymentStatus === "paid") {
          grossOnline += order.totalAmount;
          const collected = order.collectedAmount ?? order.totalAmount;
          onlineCollected += collected;

          if (order.isSplitPayment && (order.paymentRecords ?? []).length > 0) {
            splitCount += 1;
            splitTotal += collected;
            for (const rec of order.paymentRecords ?? []) {
              if (rec.method === "upi") upiCollections += rec.amountReceived;
              else cashCollections += rec.amountReceived;
            }
          } else if (order.paymentMethod === "upi") {
            upiCollections += collected;
          } else {
            cashCollections += collected;
          }

          if ((order.paymentRecords ?? []).length > 0) {
            fallbackLedger.push(...(order.paymentRecords ?? []));
          } else {
            fallbackLedger.push({
              id: `ORD-${order.id}`,
              orderId: order.id,
              targetType: "original",
              method: order.paymentMethod,
              amountExpected: order.totalAmount,
              amountReceived: collected,
              transactionReference: order.paymentReference,
              verificationStatus: "verified",
              verifiedByUid: order.verifiedByUid,
              verifiedByEmail: order.verifiedByEmail,
              verifiedAt: order.verifiedAt ?? order.updatedAt,
              createdAt: order.createdAt,
            });
          }
        } else if (order.paymentStatus === "pending") {
          pendingAmount += order.totalAmount;
        } else if (order.paymentStatus === "failed") {
          failedAmount += order.totalAmount;
          failedCount += 1;
        }
      }

      pendingRefundEligible += Math.max(0, Number(order.eligibleRefundAmount ?? 0));

      for (const batch of order.additionalBatches ?? []) {
        if (batch.status === "cancelled") continue;
        if (statusFilter !== "all" && batch.paymentStatus !== statusFilter) {
          continue;
        }
        if (batch.paymentStatus === "paid") {
          const bCollected = batch.collectedAmount ?? batch.totalAmount;
          grossOnline += batch.totalAmount;
          onlineCollected += bCollected;
          if (batch.paymentMethod === "upi") upiCollections += bCollected;
          else cashCollections += bCollected;

          fallbackLedger.push({
            id: `BATCH-${batch.id}`,
            orderId: order.id,
            targetType: "batch",
            batchId: batch.id,
            method: batch.paymentMethod,
            amountExpected: batch.totalAmount,
            amountReceived: bCollected,
            transactionReference: batch.paymentReference,
            verificationStatus: "verified",
            verifiedByUid: batch.verifiedByUid,
            verifiedByEmail: batch.verifiedByEmail,
            verifiedAt: batch.verifiedAt ?? batch.updatedAt,
            createdAt: batch.createdAt,
          });
        } else if (batch.paymentStatus === "pending") {
          pendingAmount += batch.totalAmount;
        }
      }
    }

    // Include POS counter transactions in window
    for (const tx of posTransactions) {
      if (tx.status !== "completed") continue;
      if (!isWithinMs(tx.createdAt, activeWindow.startMs, activeWindow.endMs)) {
        continue;
      }
      if (statusFilter !== "all" && statusFilter !== "paid") continue;

      grossPos += tx.subtotal + tx.taxAmount;
      discounts += tx.discountAmount;
      posCollected += tx.totalAmount;
      upiCollections += tx.upiReceived;
      cashCollections += tx.cashReceived;
      if (tx.paymentMode === "split") {
        splitCount += 1;
        splitTotal += tx.totalAmount;
      }

      for (const pRec of tx.paymentRecords ?? []) {
        fallbackLedger.push(pRec);
      }
    }

    // Completed Refunds strictly from issued manual refund records
    let completedRefundsTotal = 0;
    let completedCashRefunds = 0;
    let completedUpiRefunds = 0;
    for (const ref of refundRecords) {
      if (ref.status !== "completed") continue;
      const dateRef = ref.completedAt || ref.createdAt;
      if (!isWithinMs(dateRef, activeWindow.startMs, activeWindow.endMs)) {
        continue;
      }
      completedRefundsTotal += ref.amount;
      if (ref.refundMethod === "cash") completedCashRefunds += ref.amount;
      else completedUpiRefunds += ref.amount;
    }

    const totalGrossSales = Math.round((grossOnline + grossPos) * 100) / 100;
    const netSales = Math.max(
      0,
      Math.round(
        (onlineCollected + posCollected - completedRefundsTotal) * 100,
      ) / 100,
    );

    const mergedMap = new Map<string, PaymentRecord>();
    for (const item of fallbackLedger) mergedMap.set(item.id, item);
    for (const item of ledgerRecords) mergedMap.set(item.id, item);

    const filteredLedger = Array.from(mergedMap.values())
      .filter((rec) =>
        isWithinMs(rec.createdAt, activeWindow.startMs, activeWindow.endMs),
      )
      .filter((rec) => {
        if (methodFilter === "all") return true;
        if (methodFilter === "cash" || methodFilter === "counter") {
          return rec.method === "cash" || rec.method === "counter";
        }
        return rec.method === methodFilter;
      })
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );

    return {
      totalGrossSales,
      discounts: Math.round(discounts * 100) / 100,
      netSales,
      upiCollections: Math.round(upiCollections * 100) / 100,
      cashCollections: Math.round(cashCollections * 100) / 100,
      onlineSales: Math.round(onlineCollected * 100) / 100,
      posSales: Math.round(posCollected * 100) / 100,
      pendingAmount: Math.round(pendingAmount * 100) / 100,
      failedAmount: Math.round(failedAmount * 100) / 100,
      failedCount,
      completedRefundsTotal: Math.round(completedRefundsTotal * 100) / 100,
      completedCashRefunds: Math.round(completedCashRefunds * 100) / 100,
      completedUpiRefunds: Math.round(completedUpiRefunds * 100) / 100,
      splitCount,
      splitTotal: Math.round(splitTotal * 100) / 100,
      outstandingBalances:
        Math.round((pendingAmount + pendingRefundEligible) * 100) / 100,
      pendingQueue: pendingQueue
        .filter((item) => {
          if (methodFilter === "all") return true;
          if (methodFilter === "cash" || methodFilter === "counter") {
            return item.method === "counter";
          }
          return item.method === methodFilter;
        })
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        ),
      filteredLedger,
    };
  }, [
    orders,
    posTransactions,
    refundRecords,
    ledgerRecords,
    activeWindow,
    methodFilter,
    statusFilter,
  ]);

  // Item cancellations needing manual refund resolution
  const itemRefundCandidates = useMemo(() => {
    const existingRefundCancellationIds = new Set<string>();
    for (const ref of refundRecords) {
      for (const id of ref.cancellationRecordIds ?? []) {
        existingRefundCancellationIds.add(id);
      }
    }

    const candidates: {
      orderId: string;
      customerName: string;
      cancellationId: string;
      itemName: string;
      amount: number;
      method: RefundMethod;
      paymentReference?: string;
    }[] = [];

    for (const order of orders) {
      if (order.paymentStatus !== "paid") continue;
      for (const rec of order.itemCancellations ?? []) {
        if (
          rec.refundStatus === "pending-manual-refund" &&
          rec.refundEligibleAmount > 0 &&
          !existingRefundCancellationIds.has(rec.id)
        ) {
          candidates.push({
            orderId: order.id,
            customerName: order.customer.name || "Guest",
            cancellationId: rec.id,
            itemName: rec.name,
            amount: rec.refundEligibleAmount,
            method: order.paymentMethod === "upi" ? "upi" : "cash",
            paymentReference: order.paymentReference,
          });
        }
      }
    }

    return candidates;
  }, [orders, refundRecords]);

  // Day's Cash Reconciliation Calculations (bound cleanly to shiftDate)
  const shiftCashSummary = useMemo(() => {
    let cashSalesOnline = 0;
    let cashSalesPos = 0;
    let cashRefundsIssued = 0;

    for (const order of orders) {
      if (order.status === "cancelled") continue;
      if (
        order.paymentStatus === "paid" &&
        isoToLocalDateStr(order.verifiedAt || order.updatedAt || order.createdAt) === shiftDate
      ) {
        if (order.isSplitPayment && (order.paymentRecords ?? []).length > 0) {
          for (const rec of order.paymentRecords ?? []) {
            if (rec.method === "cash" || rec.method === "counter") {
              cashSalesOnline += rec.amountReceived;
            }
          }
        } else if (order.paymentMethod === "counter") {
          cashSalesOnline += order.collectedAmount ?? order.totalAmount;
        }
      }

      for (const batch of order.additionalBatches ?? []) {
        if (
          batch.status !== "cancelled" &&
          batch.paymentStatus === "paid" &&
          batch.paymentMethod === "counter" &&
          isoToLocalDateStr(batch.verifiedAt || batch.updatedAt || batch.createdAt) === shiftDate
        ) {
          cashSalesOnline += batch.collectedAmount ?? batch.totalAmount;
        }
      }
    }

    for (const tx of posTransactions) {
      if (
        tx.status === "completed" &&
        isoToLocalDateStr(tx.createdAt) === shiftDate
      ) {
        cashSalesPos += tx.cashReceived;
      }
    }

    for (const ref of refundRecords) {
      if (
        ref.status === "completed" &&
        ref.refundMethod === "cash" &&
        isoToLocalDateStr(ref.completedAt || ref.createdAt) === shiftDate
      ) {
        cashRefundsIssued += ref.amount;
      }
    }

    const totalCashSales = Math.round((cashSalesOnline + cashSalesPos) * 100) / 100;
    const openingCash = Math.max(0, Number(openingCashInput) || 0);
    const expenses = Math.max(0, Number(expensesInput) || 0);
    const withdrawals = Math.max(0, Number(withdrawalsInput) || 0);
    const expectedPhysicalClosing =
      Math.round(
        (openingCash +
          cashSalesPos -
          cashRefundsIssued -
          expenses -
          withdrawals) *
          100,
      ) / 100;
    const expectedOnlineClosing = Math.round(cashSalesOnline * 100) / 100;
    const expectedClosing =
      Math.round((expectedPhysicalClosing + expectedOnlineClosing) * 100) / 100;

    const hasEnteredPhysical = physicalCashInput.trim() !== "";
    const hasEnteredOnline = onlineCashInput.trim() !== "";
    const hasEnteredActual = hasEnteredPhysical || hasEnteredOnline;
    const parsedPhysical = Number(physicalCashInput);
    const parsedOnline = Number(onlineCashInput);
    const actualPhysicalCash =
      hasEnteredPhysical && Number.isFinite(parsedPhysical)
        ? Math.round(parsedPhysical * 100) / 100
        : 0;
    const actualOnlineCash =
      hasEnteredOnline && Number.isFinite(parsedOnline)
        ? Math.round(parsedOnline * 100) / 100
        : 0;
    const actualClosing = hasEnteredActual
      ? Math.round((actualPhysicalCash + actualOnlineCash) * 100) / 100
      : expectedClosing;
    const difference = Math.round((actualClosing - expectedClosing) * 100) / 100;
    const hasVariance = Math.abs(difference) > 0.01;

    return {
      cashSalesOnline: Math.round(cashSalesOnline * 100) / 100,
      cashSalesPos: Math.round(cashSalesPos * 100) / 100,
      totalCashSales,
      cashRefundsIssued: Math.round(cashRefundsIssued * 100) / 100,
      openingCash,
      expenses,
      withdrawals,
      expectedPhysicalClosing,
      expectedOnlineClosing,
      expectedClosing,
      actualPhysicalCash,
      actualOnlineCash,
      actualClosing,
      difference,
      hasVariance,
      hasEnteredActual,
      hasEnteredPhysical,
      hasEnteredOnline,
    };
  }, [
    orders,
    posTransactions,
    refundRecords,
    shiftDate,
    openingCashInput,
    expensesInput,
    withdrawalsInput,
    physicalCashInput,
    onlineCashInput,
  ]);

  async function handleCreateRefund(event: React.FormEvent) {
    event.preventDefault();
    setErrorMessage("");
    setBannerMessage("");
    if (!user?.uid) return;

    try {
      setRefundSubmitting(true);
      const created = await createManualRefundRequestInFirestore({
        orderId: refundOrderId.trim() || undefined,
        scope: refundScope,
        customerName: refundCustomerName || "Guest",
        originalPaymentReference: refundOrigRef || undefined,
        refundMethod,
        amount: Number(refundAmountInput),
        reason: refundReason,
        actorUid: user.uid,
        actorEmail: user.email ?? undefined,
      });
      setBannerMessage(
        `Created PENDING refund ${created.id} for ₹${created.amount.toFixed(2)}. Issue payout first, then confirm completion.`,
      );
      setRefundOrderId("");
      setRefundCustomerName("");
      setRefundOrigRef("");
      setRefundAmountInput("");
      setRefundReason("");
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Failed to create refund request.",
      );
    } finally {
      setRefundSubmitting(false);
    }
  }

  async function handleCreateItemCandidateRefund(
    cand: (typeof itemRefundCandidates)[number],
  ) {
    if (!user?.uid) return;
    setErrorMessage("");
    try {
      const created = await createManualRefundRequestInFirestore({
        orderId: cand.orderId,
        scope: "item",
        cancellationRecordIds: [cand.cancellationId],
        customerName: cand.customerName,
        originalPaymentReference: cand.paymentReference,
        refundMethod: cand.method,
        amount: cand.amount,
        reason: `Unavailable item refund: ${cand.itemName}`,
        actorUid: user.uid,
        actorEmail: user.email ?? undefined,
      });
      setBannerMessage(
        `Created pending item refund ${created.id} (${formatCurrency(created.amount)}).`,
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Failed to queue refund.",
      );
    }
  }

  async function handleCompleteRefund(rec: RefundRecord) {
    if (!user?.uid) return;
    const payoutRef = window.prompt(
      `Confirm manual ${rec.refundMethod.toUpperCase()} refund of ${formatCurrency(rec.amount)} is ACTUALLY ISSUED to ${rec.customerName}.\n\nEnter payout reference / UPI UTR (optional for Cash):`,
      "",
    );
    if (payoutRef === null) return;

    setErrorMessage("");
    try {
      await completeManualRefundInFirestore({
        refundId: rec.id,
        payoutReference: payoutRef,
        actorUid: user.uid,
        actorEmail: user.email ?? undefined,
      });
      setBannerMessage(`Marked refund ${rec.id} as Completed & Issued.`);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Could not complete refund.",
      );
    }
  }

  async function handleSaveReconciliation(event: React.FormEvent) {
    event.preventDefault();
    if (!user?.uid) return;
    setErrorMessage("");
    setBannerMessage("");

    if (
      !shiftCashSummary.hasEnteredPhysical ||
      !Number.isFinite(Number(physicalCashInput)) ||
      Number(physicalCashInput) < 0 ||
      !shiftCashSummary.hasEnteredOnline ||
      !Number.isFinite(Number(onlineCashInput)) ||
      Number(onlineCashInput) < 0
    ) {
      setErrorMessage(
        "Please enter valid Physical Cash Counted (₹) and Online Cash Counted (₹).",
      );
      return;
    }

    if (shiftCashSummary.hasVariance && reconMismatchReason.trim().length < 4) {
      setErrorMessage(
        "Actual counted cash differs from expected cash. Please enter a mismatch reason.",
      );
      return;
    }

    try {
      setSavingDrawer(true);
      const saved = await saveCashReconciliationInFirestore({
        shiftDate,
        openingCash: shiftCashSummary.openingCash,
        cashSalesOnline: shiftCashSummary.cashSalesOnline,
        cashSalesPos: shiftCashSummary.cashSalesPos,
        totalCashSales: shiftCashSummary.totalCashSales,
        cashRefundsIssued: shiftCashSummary.cashRefundsIssued,
        approvedExpenses: shiftCashSummary.expenses,
        expenseNotes: expenseNotes.trim() || undefined,
        cashWithdrawals: shiftCashSummary.withdrawals,
        withdrawalNotes: withdrawalNotes.trim() || undefined,
        expectedClosingCash: shiftCashSummary.expectedClosing,
        actualClosingCash: shiftCashSummary.actualClosing,
        actualPhysicalCash: shiftCashSummary.actualPhysicalCash,
        actualOnlineCash: shiftCashSummary.actualOnlineCash,
        difference: shiftCashSummary.difference,
        mismatchReason: shiftCashSummary.hasVariance
          ? reconMismatchReason.trim()
          : undefined,
        notes: drawerNotes.trim() || undefined,
        staffUid: user.uid,
        staffName: reconStaffName.trim() || undefined,
        staffEmail: user.email ?? undefined,
      });
      setBannerMessage(
        `Saved Cash Drawer Reconciliation ${saved.id} (Difference: ${
          saved.difference >= 0 ? "+" : ""
        }${formatExactCash(saved.difference)}).`,
      );
      setPhysicalCashInput("");
      setOnlineCashInput("");
      setReconMismatchReason("");
      setDrawerNotes("");
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Could not save cash reconciliation.",
      );
    } finally {
      setSavingDrawer(false);
    }
  }

  function handleExportTransactionsCsv() {
    const rows: string[][] = [
      [
        "Payment ID",
        "Date",
        "Reference Order / Receipt",
        "Channel",
        "Method",
        "Expected",
        "Received",
        "UTR / Transaction Ref",
        "Verified By",
        "Notes",
      ],
    ];

    for (const rec of dashboardData.filteredLedger) {
      rows.push([
        rec.id,
        rec.createdAt,
        rec.orderId,
        rec.targetType === "pos"
          ? "Counter Billing"
          : rec.targetType === "batch"
            ? "Online Addition Batch"
            : "Online Order",
        rec.method.toUpperCase(),
        rec.amountExpected.toFixed(2),
        rec.amountReceived.toFixed(2),
        rec.transactionReference ?? "",
        rec.verifiedByEmail ?? rec.verifiedByUid ?? "",
        rec.notes ?? "",
      ]);
    }

    downloadCsv(`smart-cafe-payments-${todayStr}.csv`, rows);
  }

  return (
    <div className="admin-payments-page">
      <div className="admin-payments-header">
        <div>
          <h1>Payments, Refunds &amp; Cash Reconciliation</h1>
          <p>
            Manual UPI/Cash verification, split payments, refund audit ledger,
            and daily cash drawer closing. Active window:{" "}
            <strong>{activeWindow.label}</strong>
          </p>
        </div>

        <button
          type="button"
          className="payments-btn"
          onClick={handleExportTransactionsCsv}
        >
          <Download size={15} />
          Export Transactions CSV
        </button>
      </div>

      {/* Filters Bar */}
      <section className="payments-filter-bar">
        <div className="payments-pill-group">
          {(
            [
              { id: "today", label: "Today" },
              { id: "yesterday", label: "Yesterday" },
              { id: "week", label: "Last 7 Days" },
              { id: "month", label: "Monthly" },
              { id: "all", label: "All Time" },
              { id: "custom", label: "Custom" },
            ] as { id: PeriodFilter; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              className={`payments-pill ${
                periodFilter === item.id ? "active" : ""
              }`}
              onClick={() => setPeriodFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {periodFilter === "custom" && (
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <input
              type="date"
              className="payments-input"
              value={customStart}
              onChange={(event) => setCustomStart(event.target.value)}
            />
            <span>to</span>
            <input
              type="date"
              className="payments-input"
              value={customEnd}
              onChange={(event) => setCustomEnd(event.target.value)}
            />
          </div>
        )}

        <select
          className="payments-select"
          value={methodFilter}
          onChange={(event) =>
            setMethodFilter(event.target.value as MethodFilter)
          }
        >
          <option value="all">All Payment Methods</option>
          <option value="upi">UPI Only</option>
          <option value="cash">Cash / Counter Only</option>
        </select>

        <select
          className="payments-select"
          value={statusFilter}
          onChange={(event) =>
            setStatusFilter(event.target.value as StatusFilter)
          }
        >
          <option value="all">All Payment Statuses</option>
          <option value="paid">Paid / Verified</option>
          <option value="pending">Pending Verification</option>
          <option value="failed">Failed</option>
          <option value="refunded">Refunded</option>
        </select>
      </section>

      {bannerMessage && (
        <div
          style={{
            background: "#dcfce7",
            border: "1px solid #86efac",
            color: "#166534",
            padding: "10px 14px",
            borderRadius: "10px",
            fontWeight: 600,
            fontSize: "0.9rem",
          }}
        >
          {bannerMessage}
        </div>
      )}

      {errorMessage && (
        <div
          style={{
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#b91c1c",
            padding: "10px 14px",
            borderRadius: "10px",
            fontWeight: 600,
            fontSize: "0.9rem",
          }}
        >
          {errorMessage}
        </div>
      )}

      {/* Full Financial KPI Grid (Actionable Cards) */}
      <section className="payments-kpi-grid">
        <button
          type="button"
          className="payments-kpi-card is-actionable"
          onClick={() => {
            setMethodFilter("all");
            setStatusFilter("all");
            setActiveTab("transactions");
          }}
        >
          <span>Total Gross Sales</span>
          <strong>{formatCurrency(dashboardData.totalGrossSales)}</strong>
          <small>Online + Counter before discounts</small>
          <em className="payments-kpi-cta">
            View Ledger <ArrowRight size={13} />
          </em>
        </button>

        <button
          type="button"
          className="payments-kpi-card is-actionable"
          onClick={() => navigate("/admin/logs")}
        >
          <span>Discounts Given</span>
          <strong>{formatCurrency(dashboardData.discounts)}</strong>
          <small>Authorized counter discounts</small>
          <em className="payments-kpi-cta">
            Audit Discounts <ArrowRight size={13} />
          </em>
        </button>

        <button
          type="button"
          className="payments-kpi-card success is-actionable"
          onClick={() => {
            setMethodFilter("all");
            setStatusFilter("paid");
            setActiveTab("transactions");
          }}
        >
          <span>Net Collections</span>
          <strong>{formatCurrency(dashboardData.netSales)}</strong>
          <small>Collected minus completed refunds</small>
          <em className="payments-kpi-cta">
            View Paid Bills <ArrowRight size={13} />
          </em>
        </button>

        <button
          type="button"
          className="payments-kpi-card is-actionable"
          onClick={() => {
            setMethodFilter("upi");
            setStatusFilter("paid");
            setActiveTab("transactions");
          }}
        >
          <span>UPI Collections</span>
          <strong>{formatCurrency(dashboardData.upiCollections)}</strong>
          <small>Online + Billing + Split UPI</small>
          <em className="payments-kpi-cta">
            Filter UPI Only <ArrowRight size={13} />
          </em>
        </button>

        <button
          type="button"
          className="payments-kpi-card is-actionable"
          onClick={() => {
            setMethodFilter("cash");
            setStatusFilter("paid");
            setActiveTab("transactions");
          }}
        >
          <span>Cash Collections</span>
          <strong>{formatCurrency(dashboardData.cashCollections)}</strong>
          <small>Counter + Billing + Split Cash</small>
          <em className="payments-kpi-cta">
            Filter Cash Only <ArrowRight size={13} />
          </em>
        </button>

        <button
          type="button"
          className="payments-kpi-card is-actionable"
          onClick={() => navigate("/admin/reports")}
        >
          <span>Online vs Counter Billing</span>
          <strong>
            {formatCurrency(dashboardData.onlineSales)} /{" "}
            {formatCurrency(dashboardData.posSales)}
          </strong>
          <small>Separated by channel</small>
          <em className="payments-kpi-cta">
            Channel Reports <ArrowRight size={13} />
          </em>
        </button>

        <button
          type="button"
          className={`payments-kpi-card is-actionable ${
            dashboardData.pendingAmount > 0 ? "warn" : ""
          }`}
          onClick={() => {
            setStatusFilter("pending");
            setActiveTab("verifications");
          }}
        >
          <span>Pending Payments</span>
          <strong>{formatCurrency(dashboardData.pendingAmount)}</strong>
          <small>{dashboardData.pendingQueue.length} waiting approval</small>
          <em className="payments-kpi-cta">
            Review &amp; Approve <ArrowRight size={13} />
          </em>
        </button>

        <button
          type="button"
          className={`payments-kpi-card is-actionable ${
            dashboardData.failedCount > 0 ? "danger" : ""
          }`}
          onClick={() => {
            setMethodFilter("all");
            setStatusFilter("failed");
            navigate("/admin/orders");
          }}
        >
          <span>Failed Payments</span>
          <strong>{formatCurrency(dashboardData.failedAmount)}</strong>
          <small>{dashboardData.failedCount} rejected / failed</small>
          <em className="payments-kpi-cta">
            Inspect Orders <ArrowRight size={13} />
          </em>
        </button>

        <button
          type="button"
          className="payments-kpi-card is-actionable"
          onClick={() => setActiveTab("refunds")}
        >
          <span>Refunds Completed</span>
          <strong>{formatCurrency(dashboardData.completedRefundsTotal)}</strong>
          <small>
            Cash: {formatCurrency(dashboardData.completedCashRefunds)} · UPI:{" "}
            {formatCurrency(dashboardData.completedUpiRefunds)}
          </small>
          <em className="payments-kpi-cta">
            Open Refunds <ArrowRight size={13} />
          </em>
        </button>

        <button
          type="button"
          className="payments-kpi-card is-actionable"
          onClick={() => {
            setMethodFilter("all");
            setStatusFilter("paid");
            setActiveTab("transactions");
          }}
        >
          <span>Split Payments</span>
          <strong>{formatCurrency(dashboardData.splitTotal)}</strong>
          <small>{dashboardData.splitCount} split orders/bills</small>
          <em className="payments-kpi-cta">
            View Transactions <ArrowRight size={13} />
          </em>
        </button>

        <button
          type="button"
          className="payments-kpi-card warn is-actionable"
          onClick={() =>
            setActiveTab(
              dashboardData.pendingQueue.length > 0 ? "verifications" : "refunds",
            )
          }
        >
          <span>Outstanding Balances</span>
          <strong>{formatCurrency(dashboardData.outstandingBalances)}</strong>
          <small>Unpaid bills + pending item refunds</small>
          <em className="payments-kpi-cta">
            Resolve Balances <ArrowRight size={13} />
          </em>
        </button>
      </section>

      {/* Tabs */}
      <nav className="payments-tabs" aria-label="Payment Dashboard Tabs">
        <button
          type="button"
          className={`payments-tab ${
            activeTab === "verifications" ? "active" : ""
          }`}
          onClick={() => setActiveTab("verifications")}
        >
          <Clock3 size={16} />
          Pending Verifications ({dashboardData.pendingQueue.length})
        </button>

        <button
          type="button"
          className={`payments-tab ${
            activeTab === "transactions" ? "active" : ""
          }`}
          onClick={() => setActiveTab("transactions")}
        >
          <Wallet size={16} />
          Transaction History ({dashboardData.filteredLedger.length})
        </button>

        <button
          type="button"
          className={`payments-tab ${activeTab === "refunds" ? "active" : ""}`}
          onClick={() => setActiveTab("refunds")}
        >
          <RotateCcw size={16} />
          Refund Management ({refundRecords.length})
        </button>

        <button
          type="button"
          className={`payments-tab ${
            activeTab === "reconciliation" ? "active" : ""
          }`}
          onClick={() => setActiveTab("reconciliation")}
        >
          <Banknote size={16} />
          Cash Counter Reconciliation
        </button>
      </nav>

      {/* TAB 1: PENDING VERIFICATIONS + SPLIT PAYMENT + MARK FAILED */}
      {activeTab === "verifications" && (
        <section className="payments-panel">
          <h2 style={{ margin: 0, fontSize: "1.1rem" }}>
            Pending Manual Payment Approvals
          </h2>
          <p style={{ margin: 0, color: "#57534e", fontSize: "0.88rem" }}>
            Confirm full UPI/Cash receipts, record Split Payment (Cash + UPI) on
            counter settlement, or mark unverified attempts as Failed.
          </p>

          {dashboardData.pendingQueue.length === 0 ? (
            <p style={{ color: "#15803d", fontWeight: 600 }}>
              All active orders and additional batches are settled.
            </p>
          ) : (
            <div style={{ display: "grid", gap: "12px" }}>
              {dashboardData.pendingQueue.map((item) => {
                const isExpanded = expandedKey === item.key;
                return (
                  <article
                    key={item.key}
                    style={{
                      padding: "14px",
                      border: "1px solid #e7e5e4",
                      borderRadius: "12px",
                      background: "#fafaf9",
                      display: "grid",
                      gap: "8px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: "10px",
                      }}
                    >
                      <div>
                        <strong>
                          <Link to={`/admin/orders/${item.orderId}`}>
                            {item.orderId}
                          </Link>
                        </strong>{" "}
                        · {item.customerName}
                        <div style={{ fontSize: "0.82rem", color: "#57534e" }}>
                          {item.targetType === "combined"
                            ? `Combined Order (${item.batchCount ?? 0} added ${
                                (item.batchCount ?? 0) === 1 ? "batch" : "batches"
                              })`
                            : item.targetType === "batch"
                              ? `Additional Batch ${item.batchId}`
                              : "Original Order"}{" "}
                          · Method: {item.method.toUpperCase()} · Expected:{" "}
                          <strong>{formatCurrency(item.expectedAmount)}</strong>
                        </div>
                        {item.customerReference && (
                          <div style={{ fontSize: "0.82rem", color: "#92400e" }}>
                            Submitted UTR: <code>{item.customerReference}</code>
                          </div>
                        )}
                      </div>

                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        {(item.targetType === "original" ||
                          item.targetType === "combined") && (
                          <button
                            type="button"
                            className="payments-btn danger"
                            onClick={() => {
                              const reason = window.prompt(
                                `Mark payment for ${item.orderId} as FAILED? Reason:`,
                                "Payment not received / UTR invalid",
                              );
                              if (reason !== null) {
                                void markPaymentFailed(item.orderId, reason);
                              }
                            }}
                          >
                            <ShieldAlert size={14} /> Mark Failed
                          </button>
                        )}

                        <button
                          type="button"
                          className="payments-btn primary"
                          onClick={() =>
                            setExpandedKey(isExpanded ? null : item.key)
                          }
                        >
                          <CheckCircle2 size={14} />
                          {isExpanded ? "Hide Panel" : "Verify / Split Pay"}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <ManualPaymentVerifyPanel
                        orderId={item.orderId}
                        method={item.method}
                        expectedAmount={item.expectedAmount}
                        customerReference={item.customerReference}
                        verificationStatus={item.verificationStatus}
                        buttonLabel={
                          item.targetType === "combined"
                            ? `Confirm Combined (${formatCurrency(item.expectedAmount)})`
                            : item.targetType === "batch"
                              ? "Confirm Batch Payment"
                              : "Confirm Order Payment"
                        }
                        onConfirm={(details) =>
                          item.targetType === "batch" && item.batchId
                            ? confirmAdditionalPayment(
                                item.orderId,
                                item.batchId,
                                details,
                              )
                            : confirmPayment(item.orderId, {
                                ...details,
                                amountReceived:
                                  details?.amountReceived ?? item.expectedAmount,
                                settleAllUnpaidBatches: true,
                              })
                        }
                        onConfirmSplit={(split) =>
                          confirmSplitPayment(item.orderId, split)
                        }
                      />
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: TRANSACTION LEDGER */}
      {activeTab === "transactions" && (
        <section className="payments-panel">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "10px",
            }}
          >
            <h2 style={{ margin: 0, fontSize: "1.1rem" }}>
              Verified Payment Transactions ({dashboardData.filteredLedger.length})
            </h2>

            <button
              type="button"
              className="payments-btn"
              onClick={handleExportTransactionsCsv}
            >
              <Download size={14} /> Export CSV
            </button>
          </div>

          {dashboardData.filteredLedger.length === 0 ? (
            <p style={{ color: "#57534e" }}>
              No verified transactions match the current filters.
            </p>
          ) : (
            <div className="payments-table-wrap">
              <table className="payments-table">
                <thead>
                  <tr>
                    <th>Order / Receipt</th>
                    <th>Channel</th>
                    <th>Method</th>
                    <th>Received</th>
                    <th>UTR / Reference</th>
                    <th>Verified By</th>
                    <th>Date &amp; Time</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboardData.filteredLedger.map((rec) => (
                    <tr key={rec.id}>
                      <td>
                        {rec.targetType === "pos" ? (
                          <strong>{rec.orderId}</strong>
                        ) : (
                          <Link to={`/admin/orders/${rec.orderId}`}>
                            <strong>{rec.orderId}</strong>
                          </Link>
                        )}
                      </td>
                      <td>
                        {rec.targetType === "pos"
                          ? "Counter Billing"
                          : rec.targetType === "batch"
                            ? "Add-More Batch"
                            : "Online Order"}
                      </td>
                      <td>{rec.method.toUpperCase()}</td>
                      <td>
                        <strong>{formatCurrency(rec.amountReceived)}</strong>
                      </td>
                      <td>{rec.transactionReference || "—"}</td>
                      <td>{rec.verifiedByEmail || rec.verifiedByUid || "Staff"}</td>
                      <td>
                        {new Date(
                          rec.verifiedAt || rec.createdAt,
                        ).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: MANUAL REFUND MANAGEMENT */}
      {activeTab === "refunds" && (
        <div style={{ display: "grid", gap: "16px" }}>
          {itemRefundCandidates.length > 0 && (
            <section className="payments-panel" style={{ borderColor: "#fcd34d" }}>
              <h2 style={{ margin: 0, fontSize: "1.05rem", color: "#92400e" }}>
                Item-Level Cancelled Items Awaiting Refund Queue (
                {itemRefundCandidates.length})
              </h2>
              <div className="payments-table-wrap">
                <table className="payments-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Guest</th>
                      <th>Cancelled Item</th>
                      <th>Refund Due</th>
                      <th>Orig Method</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {itemRefundCandidates.map((cand) => (
                      <tr key={cand.cancellationId}>
                        <td>
                          <Link to={`/admin/orders/${cand.orderId}`}>
                            {cand.orderId}
                          </Link>
                        </td>
                        <td>{cand.customerName}</td>
                        <td>{cand.itemName}</td>
                        <td>
                          <strong>{formatCurrency(cand.amount)}</strong>
                        </td>
                        <td>{cand.method.toUpperCase()}</td>
                        <td>
                          <button
                            type="button"
                            className="payments-btn primary"
                            onClick={() =>
                              void handleCreateItemCandidateRefund(cand)
                            }
                          >
                            Queue Pending Refund
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Create Manual Refund Request */}
          <form className="payments-panel" onSubmit={handleCreateRefund}>
            <h2 style={{ margin: 0, fontSize: "1.1rem" }}>
              Create Manual Refund Request
            </h2>
            <p style={{ margin: 0, color: "#57534e", fontSize: "0.86rem" }}>
              Refunds are always created as <strong>Pending</strong> first and
              must only be marked Completed after staff actually issues Cash or
              UPI transfer.
            </p>

            <div className="payments-reconcile-grid">
              <div className="payments-field">
                <label>Scope</label>
                <select
                  className="payments-select"
                  value={refundScope}
                  onChange={(event) =>
                    setRefundScope(event.target.value as RefundScope)
                  }
                >
                  <option value="full-order">Full Order Refund</option>
                  <option value="item">Item-Level Refund</option>
                  <option value="pos">Counter Receipt Refund</option>
                </select>
              </div>

              <div className="payments-field">
                <label>Order / Receipt ID (recommended)</label>
                <input
                  type="text"
                  className="payments-input"
                  placeholder="e.g., SCD-... or SCP-..."
                  value={refundOrderId}
                  onChange={(event) => setRefundOrderId(event.target.value)}
                />
              </div>

              <div className="payments-field">
                <label>Guest Name</label>
                <input
                  type="text"
                  className="payments-input"
                  placeholder="Guest name"
                  value={refundCustomerName}
                  onChange={(event) =>
                    setRefundCustomerName(event.target.value)
                  }
                />
              </div>

              <div className="payments-field">
                <label>Refund Method</label>
                <select
                  className="payments-select"
                  value={refundMethod}
                  onChange={(event) =>
                    setRefundMethod(event.target.value as RefundMethod)
                  }
                >
                  <option value="cash">Cash Refund</option>
                  <option value="upi">UPI Manual Transfer</option>
                </select>
              </div>

              <div className="payments-field">
                <label>Refund Amount (₹)</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  className="payments-input"
                  value={refundAmountInput}
                  onChange={(event) => setRefundAmountInput(event.target.value)}
                  required
                />
              </div>

              <div className="payments-field">
                <label>Original Payment Ref / UTR</label>
                <input
                  type="text"
                  className="payments-input"
                  placeholder="Optional reference"
                  value={refundOrigRef}
                  onChange={(event) => setRefundOrigRef(event.target.value)}
                />
              </div>
            </div>

            <div className="payments-field">
              <label>Refund Reason (Required)</label>
              <input
                type="text"
                className="payments-input"
                placeholder="e.g., Item unavailable after UPI paid / Customer cancelled at counter"
                value={refundReason}
                onChange={(event) => setRefundReason(event.target.value)}
                required
              />
            </div>

            <div>
              <button
                type="submit"
                className="payments-btn primary"
                disabled={refundSubmitting}
              >
                {refundSubmitting
                  ? "Creating Refund Record..."
                  : "Record Pending Refund Request"}
              </button>
            </div>
          </form>

          {/* Refund History */}
          <section className="payments-panel">
            <h2 style={{ margin: 0, fontSize: "1.1rem" }}>
              Refund History ({refundRecords.length})
            </h2>

            {refundRecords.length === 0 ? (
              <p style={{ color: "#57534e" }}>No refunds recorded yet.</p>
            ) : (
              <div className="payments-table-wrap">
                <table className="payments-table">
                  <thead>
                    <tr>
                      <th>Refund ID</th>
                      <th>Order / Receipt</th>
                      <th>Scope</th>
                      <th>Method</th>
                      <th>Amount</th>
                      <th>Reason</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {refundRecords.map((ref) => (
                      <tr key={ref.id}>
                        <td>
                          <strong>{ref.id}</strong>
                        </td>
                        <td>{ref.orderId || ref.posTransactionId || "Manual"}</td>
                        <td>{ref.scope}</td>
                        <td>{ref.refundMethod.toUpperCase()}</td>
                        <td>
                          <strong>{formatCurrency(ref.amount)}</strong>
                        </td>
                        <td>{ref.reason}</td>
                        <td>
                          <span
                            style={{
                              padding: "3px 9px",
                              borderRadius: "999px",
                              fontSize: "0.75rem",
                              fontWeight: 700,
                              background:
                                ref.status === "completed"
                                  ? "#dcfce7"
                                  : "#fef3c7",
                              color:
                                ref.status === "completed"
                                  ? "#166534"
                                  : "#92400e",
                            }}
                          >
                            {ref.status === "completed"
                              ? "Issued / Completed"
                              : "Pending Issue"}
                          </span>
                        </td>
                        <td>
                          {ref.status === "pending" ? (
                            <button
                              type="button"
                              className="payments-btn success"
                              onClick={() => void handleCompleteRefund(ref)}
                            >
                              Confirm Refund Issued
                            </button>
                          ) : (
                            <small style={{ color: "#57534e" }}>
                              {ref.payoutReference
                                ? `Ref: ${ref.payoutReference}`
                                : `By ${ref.completedByEmail || "Staff"}`}
                            </small>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: CASH COUNTER RECONCILIATION */}
      {activeTab === "reconciliation" && (
        <div style={{ display: "grid", gap: "18px" }}>
          <form className="payments-panel" onSubmit={handleSaveReconciliation}>
            <div className="pay-recon-header">
              <div>
                <span className="pay-recon-eyebrow">
                  SHIFT HANDOVER &amp; DRAWER AUDIT
                </span>
                <h2 style={{ margin: 0, fontSize: "1.22rem", color: "#0f172a" }}>
                  Daily Cash Counter Reconciliation
                </h2>
                <p style={{ margin: "4px 0 0", color: "#64748b", fontSize: "0.86rem" }}>
                  Cash sales and cash refunds for the chosen date populate automatically from verified Online Counter + Counter Billing Cash records.
                </p>
              </div>
              <Link
                to="/admin/staff"
                className="payments-btn"
                style={{ textDecoration: "none" }}
              >
                View in Staff Management →
              </Link>
            </div>

            <div className="pay-recon-layout">
              <div className="pay-recon-inputs">
                {/* 1. SHIFT & OPENING */}
                <div className="pay-recon-group">
                  <div className="pay-recon-group-title">
                    1. Shift Details &amp; Opening Cash
                  </div>
                  <div className="pay-recon-row">
                    <div className="payments-field">
                      <label>Shift Date</label>
                      <input
                        type="date"
                        className="payments-input"
                        value={shiftDate}
                        onChange={(event) => setShiftDate(event.target.value)}
                        required
                      />
                    </div>

                    <div className="payments-field">
                      <label>Operator / Staff Name (Optional)</label>
                      <input
                        type="text"
                        className="payments-input"
                        placeholder={user?.email || "Admin / Cashier name"}
                        value={reconStaffName}
                        onChange={(event) => setReconStaffName(event.target.value)}
                      />
                    </div>

                    <div className="payments-field">
                      <label>Opening Cash Balance (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="payments-input"
                        value={openingCashInput}
                        onChange={(event) => setOpeningCashInput(event.target.value)}
                        required
                      />
                    </div>
                  </div>
                </div>

                {/* 2. DEDUCTIONS */}
                <div className="pay-recon-group">
                  <div className="pay-recon-group-title">
                    2. Approved Expenses &amp; Cash Drops (Optional)
                  </div>
                  <div className="pay-recon-row">
                    <div className="payments-field">
                      <label>Approved Expenses (-) (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="payments-input"
                        value={expensesInput}
                        onChange={(event) => setExpensesInput(event.target.value)}
                      />
                    </div>

                    <div className="payments-field">
                      <label>Expense Description</label>
                      <input
                        type="text"
                        className="payments-input"
                        placeholder="e.g., Milk, cups, ice"
                        value={expenseNotes}
                        onChange={(event) => setExpenseNotes(event.target.value)}
                      />
                    </div>
                  </div>

                  <div className="pay-recon-row">
                    <div className="payments-field">
                      <label>Cash Withdrawals / Owner Drop (-) (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="payments-input"
                        value={withdrawalsInput}
                        onChange={(event) => setWithdrawalsInput(event.target.value)}
                      />
                    </div>

                    <div className="payments-field">
                      <label>Withdrawal Note</label>
                      <input
                        type="text"
                        className="payments-input"
                        placeholder="e.g., Safe drop"
                        value={withdrawalNotes}
                        onChange={(event) => setWithdrawalNotes(event.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {/* 3. PHYSICAL + ONLINE COUNT */}
                <div className="pay-recon-group is-highlight">
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "8px",
                    }}
                  >
                    <span className="pay-recon-group-title">
                      3. Physical Counter &amp; Online Cash Count
                    </span>
                    <button
                      type="button"
                      className="pay-recon-fill-btn"
                      onClick={() => {
                        setPhysicalCashInput(
                          shiftCashSummary.expectedPhysicalClosing.toFixed(2),
                        );
                        setOnlineCashInput(
                          shiftCashSummary.expectedOnlineClosing.toFixed(2),
                        );
                      }}
                    >
                      Fill Exact Expected ({formatExactCash(shiftCashSummary.expectedClosing)})
                    </button>
                  </div>

                  <div className="pay-recon-row">
                    <div className="payments-field">
                      <label>
                        Physical Cash Counted (₹) *{" "}
                        <small style={{ color: "#64748b", fontWeight: 600 }}>
                          (Expected {formatExactCash(shiftCashSummary.expectedPhysicalClosing)})
                        </small>
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="payments-input"
                        style={{ fontWeight: 800 }}
                        placeholder={shiftCashSummary.expectedPhysicalClosing.toFixed(2)}
                        value={physicalCashInput}
                        onChange={(event) => setPhysicalCashInput(event.target.value)}
                        required
                      />
                    </div>

                    <div className="payments-field">
                      <label>
                        Online Cash Counted (₹) *{" "}
                        <small style={{ color: "#64748b", fontWeight: 600 }}>
                          (Expected {formatExactCash(shiftCashSummary.expectedOnlineClosing)})
                        </small>
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="payments-input"
                        style={{ fontWeight: 800 }}
                        placeholder={shiftCashSummary.expectedOnlineClosing.toFixed(2)}
                        value={onlineCashInput}
                        onChange={(event) => setOnlineCashInput(event.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <div className="payments-field">
                    <label>Closing Remarks</label>
                    <input
                      type="text"
                      className="payments-input"
                      placeholder="Shift handover notes"
                      value={drawerNotes}
                      onChange={(event) => setDrawerNotes(event.target.value)}
                    />
                  </div>

                  {shiftCashSummary.hasEnteredActual && shiftCashSummary.hasVariance && (
                    <div
                      className="payments-field"
                      style={{
                        padding: "12px",
                        borderRadius: "12px",
                        background: "#fef2f2",
                        border: "1px solid #fca5a5",
                      }}
                    >
                      <label style={{ color: "#991b1b" }}>
                        Reason for Cash Difference ({shiftCashSummary.difference >= 0 ? "+" : ""}
                        {formatExactCash(shiftCashSummary.difference)}) *
                      </label>
                      <input
                        type="text"
                        required
                        className="payments-input"
                        placeholder="Explain why Physical + Online cash differs from expected cash"
                        value={reconMismatchReason}
                        onChange={(event) => setReconMismatchReason(event.target.value)}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* EXECUTIVE RIGHT AUDIT CARD */}
              <aside className="pay-recon-summary-card">
                <div className="pay-recon-summary-banner">
                  <div>
                    <small>LIVE SYSTEM DRAWER AUDIT</small>
                    <strong>{shiftDate}</strong>
                  </div>
                  <span className="pay-recon-summary-pill">
                    Expected {formatExactCash(shiftCashSummary.expectedClosing)}
                  </span>
                </div>

                <div className="pay-recon-ledger">
                  <div className="pay-recon-line">
                    <span>Opening Cash Balance</span>
                    <strong>{formatExactCash(shiftCashSummary.openingCash)}</strong>
                  </div>

                  <div className="pay-recon-line">
                    <div>
                      <span>Verified Cash Sales</span>
                      <div className="pay-recon-subchips">
                        <span>Online {formatExactCash(shiftCashSummary.cashSalesOnline)}</span>
                        <span>Counter {formatExactCash(shiftCashSummary.cashSalesPos)}</span>
                      </div>
                    </div>
                    <strong style={{ color: "#0f766e" }}>
                      +{formatExactCash(shiftCashSummary.totalCashSales)}
                    </strong>
                  </div>

                  <div className="pay-recon-line">
                    <span>Completed Cash Refunds (-)</span>
                    <strong style={{ color: "#b91c1c" }}>
                      -{formatExactCash(shiftCashSummary.cashRefundsIssued)}
                    </strong>
                  </div>

                  <div className="pay-recon-line">
                    <span>Approved Expenses &amp; Drops (-)</span>
                    <strong style={{ color: "#b91c1c" }}>
                      -{formatExactCash(shiftCashSummary.expenses + shiftCashSummary.withdrawals)}
                    </strong>
                  </div>
                </div>

                <div className="pay-recon-compare-grid">
                  <div className="pay-recon-compare-box is-expected">
                    <small>EXPECTED CLOSING CASH</small>
                    <strong>{formatExactCash(shiftCashSummary.expectedClosing)}</strong>
                  </div>
                  <div className="pay-recon-compare-box is-submitted">
                    <small>SUBMITTED (PHYS + ONLINE)</small>
                    <strong>
                      {shiftCashSummary.hasEnteredActual
                        ? formatExactCash(shiftCashSummary.actualClosing)
                        : "Enter counts"}
                    </strong>
                    {shiftCashSummary.hasEnteredActual && (
                      <span style={{ fontSize: "0.7rem", color: "#475569", fontWeight: 700 }}>
                        Phys {formatExactCash(shiftCashSummary.actualPhysicalCash)} · Onl{" "}
                        {formatExactCash(shiftCashSummary.actualOnlineCash)}
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className={`pay-recon-diff-pill ${
                    !shiftCashSummary.hasEnteredActual
                      ? "is-neutral"
                      : shiftCashSummary.hasVariance
                        ? "is-variance"
                        : "is-exact"
                  }`}
                >
                  <span>Drawer Difference (Actual - Expected)</span>
                  <strong>
                    {shiftCashSummary.difference >= 0 ? "+" : ""}
                    {formatExactCash(shiftCashSummary.difference)}
                  </strong>
                </div>

                <button
                  type="submit"
                  className="payments-btn success"
                  disabled={savingDrawer}
                  style={{
                    margin: "0 18px",
                    width: "calc(100% - 36px)",
                    justifyContent: "center",
                    padding: "13px 16px",
                    fontSize: "0.94rem",
                    borderRadius: "12px",
                  }}
                >
                  {savingDrawer
                    ? "Closing Cash Drawer..."
                    : "Close Counter & Save Reconciliation"}
                </button>
              </aside>
            </div>
          </form>

          {/* Reconciliation History */}
          <section className="payments-panel">
            <h2 style={{ margin: 0, fontSize: "1.1rem" }}>
              Past Cash Counter Closings ({reconciliationRecords.length})
            </h2>

            {reconciliationRecords.length === 0 ? (
              <p style={{ color: "#57534e" }}>
                No shift cash closings recorded yet.
              </p>
            ) : (
              <div className="payments-table-wrap">
                <table className="payments-table">
                  <thead>
                    <tr>
                      <th>Shift Date</th>
                      <th>Opening</th>
                      <th>Cash Sales</th>
                      <th>Refunds / Out</th>
                      <th>Expected</th>
                      <th>Actual Counted</th>
                      <th>Difference</th>
                      <th>Closed By / Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reconciliationRecords.map((rec) => (
                      <tr key={rec.id}>
                        <td>
                          <strong>{rec.shiftDate}</strong>
                          <div style={{ fontSize: "0.75rem", color: "#78716c" }}>
                            {new Date(rec.closedAt).toLocaleTimeString()}
                          </div>
                        </td>
                        <td>{formatExactCash(rec.openingCash)}</td>
                        <td>{formatExactCash(rec.totalCashSales)}</td>
                        <td>
                          {formatExactCash(
                            rec.cashRefundsIssued +
                              rec.approvedExpenses +
                              rec.cashWithdrawals,
                          )}
                        </td>
                        <td>{formatExactCash(rec.expectedClosingCash)}</td>
                        <td>
                          <strong>{formatExactCash(rec.actualClosingCash)}</strong>
                          {(rec.actualPhysicalCash !== undefined ||
                            rec.actualOnlineCash !== undefined) && (
                            <div style={{ fontSize: "0.72rem", color: "#64748b" }}>
                              Phys {formatExactCash(rec.actualPhysicalCash ?? 0)} + Onl{" "}
                              {formatExactCash(rec.actualOnlineCash ?? 0)}
                            </div>
                          )}
                        </td>
                        <td>
                          <strong
                            style={{
                              color:
                                Math.abs(rec.difference) <= 0.01
                                  ? "#15803d"
                                  : rec.difference < 0
                                    ? "#b91c1c"
                                    : "#b45309",
                            }}
                          >
                            {rec.difference >= 0 ? "+" : ""}
                            {formatExactCash(rec.difference)}
                          </strong>
                        </td>
                        <td>
                          <strong>{rec.staffName || rec.staffEmail || rec.staffUid}</strong>
                          {rec.mismatchReason && (
                            <div style={{ fontSize: "0.74rem", color: "#b91c1c", fontWeight: 700 }}>
                              Reason: {rec.mismatchReason}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
