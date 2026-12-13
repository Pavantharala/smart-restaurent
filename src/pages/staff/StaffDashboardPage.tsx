import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Banknote,
  CalendarCheck,
  ChefHat,
  CreditCard,
  Gamepad2,
  ReceiptText,
  TrendingUp,
  Users,
  Utensils,
} from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import { useMenu } from "../../context/MenuContext";
import { useOrder } from "../../context/OrderContext";
import { usePos } from "../../context/PosContext";
import { useTable } from "../../context/TableContext";
import { useQueue } from "../../context/QueueContext";
import { useReservation } from "../../context/ReservationContext";
import { useGaming } from "../../context/GamingContext";
import { useSettings } from "../../context/SettingsContext";
import {
  saveCashReconciliationInFirestore,
  subscribeToCashReconciliations,
  subscribeToRefunds,
} from "../../services/paymentFirestore";
import { recordSecurityAuditLog } from "../../services/securityFirestore";
import type {
  CashReconciliationRecord,
  RefundRecord,
} from "../../types/Financial";
import { formatCurrency } from "../../utils/formatCurrency";
import OrderItemThumbnail from "../../components/orders/OrderItemThumbnail";
import RoomCallVerifyBanner from "../../components/orders/RoomCallVerifyBanner";
import {
  getOrderStaffCounterItems,
  orderRequiresKitchen,
} from "../../utils/kitchenItems";

import "./StaffDashboardPage.css";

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

function formatOrderLabel(status: string): string {
  return status
    .replace(/-/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function StaffDashboardPage() {
  const location = useLocation();
  const { user, role } = useAuth();
  const { settings } = useSettings();
  const { getItemById } = useMenu();
  const { orders } = useOrder();
  const { posTransactions } = usePos();
  const { tables, getTableById } = useTable();
  const { queue } = useQueue();
  const { reservations } = useReservation();
  const { sessions } = useGaming();
  const [tableStatusFilter, setTableStatusFilter] = useState<
    "all" | "occupied" | "available"
  >("all");

  // Daily Cash Counter Reconciliation state
  const todayStr = getLocalDateStr(new Date());
  const [shiftDate, setShiftDate] = useState<string>(todayStr);
  const [openingCashInput, setOpeningCashInput] = useState("1000");
  const [expensesInput, setExpensesInput] = useState("0");
  const [expenseNotes, setExpenseNotes] = useState("");
  const [withdrawalsInput, setWithdrawalsInput] = useState("0");
  const [withdrawalNotes, setWithdrawalNotes] = useState("");
  const [physicalCashInput, setPhysicalCashInput] = useState("");
  const [onlineCashInput, setOnlineCashInput] = useState("");
  const [staffNameInput, setStaffNameInput] = useState("");
  const [mismatchReasonInput, setMismatchReasonInput] = useState("");
  const [closingRemarks, setClosingRemarks] = useState("");
  const [savingRecon, setSavingRecon] = useState(false);
  const [reconSuccessMsg, setReconSuccessMsg] = useState("");
  const [reconErrorMsg, setReconErrorMsg] = useState("");

  const [refundRecords, setRefundRecords] = useState<RefundRecord[]>([]);
  const [reconciliationRecords, setReconciliationRecords] = useState<
    CashReconciliationRecord[]
  >([]);

  useEffect(() => {
    if (
      !user?.uid ||
      user.uid.startsWith("local-") ||
      (role !== "staff" && role !== "admin")
    ) {
      return undefined;
    }

    const unsubRefunds = subscribeToRefunds(
      (rows) => setRefundRecords(rows),
      () => undefined,
    );
    const unsubRecon = subscribeToCashReconciliations(
      (rows) => setReconciliationRecords(rows),
      () => undefined,
    );

    return () => {
      unsubRefunds();
      unsubRecon();
    };
  }, [user?.uid, role]);

  useEffect(() => {
    if (location.hash === "#cash-closing") {
      const el = document.getElementById("cash-closing");
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [location.hash]);

  const summary = useMemo(() => {
    const activeOrders = orders
      .filter(
        (order) =>
          order.status !== "completed" && order.status !== "cancelled",
      )
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );

    const preparingOrReady = activeOrders.filter(
      (order) =>
        order.status === "accepted" ||
        order.status === "preparing" ||
        order.status === "ready",
    ).length;

    const pendingPaymentOrders = orders.filter(
      (order) =>
        order.status !== "cancelled" &&
        (order.paymentStatus === "pending" ||
          (order.additionalBatches ?? []).some(
            (batch) =>
              batch.status !== "cancelled" &&
              batch.paymentStatus === "pending",
          )),
    );

    const pendingAmount = pendingPaymentOrders.reduce((sum, order) => {
      const mainPending =
        order.paymentStatus === "pending" ? order.totalAmount : 0;
      const batchPending = (order.additionalBatches ?? [])
        .filter(
          (batch) =>
            batch.status !== "cancelled" && batch.paymentStatus === "pending",
        )
        .reduce((bSum, batch) => bSum + (Number(batch.totalAmount) || 0), 0);
      return sum + mainPending + batchPending;
    }, 0);

    const enabledTables = tables.filter((table) => table.isEnabled !== false);
    const availableTables = enabledTables.filter(
      (table) => table.status === "available",
    ).length;
    const occupiedTables = enabledTables.filter(
      (table) => table.status === "occupied",
    ).length;
    const cleaningTables = enabledTables.filter(
      (table) => table.status === "cleaning",
    ).length;

    const waitingQueue = queue.filter(
      (entry) => entry.status === "waiting",
    ).length;
    const readyQueue = queue.filter(
      (entry) => entry.status === "table-ready",
    ).length;

    const activeReservations = reservations.filter(
      (reservation) =>
        reservation.status === "pending" ||
        reservation.status === "confirmed" ||
        reservation.status === "waiting" ||
        reservation.status === "checked-in",
    ).length;

    const activeGaming = sessions.filter(
      (session) =>
        session.status === "active" || session.status === "closing",
    ).length;

    const staffCounterOrders = activeOrders
      .map((order) => {
        const staffCounterItems = getOrderStaffCounterItems(
          order,
          getItemById,
        );
        return {
          order,
          staffCounterItems,
          needsKitchen: orderRequiresKitchen(order, getItemById),
        };
      })
      .filter((entry) => entry.staffCounterItems.length > 0);

    return {
      activeOrders,
      staffCounterOrders,
      preparingOrReady,
      pendingPaymentCount: pendingPaymentOrders.length,
      pendingAmount,
      enabledTables,
      availableTables,
      occupiedTables,
      cleaningTables,
      waitingQueue,
      readyQueue,
      activeReservations,
      activeGaming,
    };
  }, [orders, tables, queue, reservations, sessions, getItemById]);

  // Live Today's Sales & Shift Cash Reconciliation Summary
  const todaySalesSummary = useMemo(() => {
    let onlineSales = 0;
    let onlineCash = 0;
    let onlineUpi = 0;
    let onlineOrdersCount = 0;
    let counterSales = 0;
    let counterCash = 0;
    let counterUpi = 0;
    let counterBillsCount = 0;

    for (const order of orders) {
      if (order.status === "cancelled") continue;
      if (
        order.paymentStatus === "paid" &&
        isoToLocalDateStr(order.verifiedAt || order.updatedAt || order.createdAt) === todayStr
      ) {
        const collected = order.collectedAmount ?? order.totalAmount;
        onlineSales += collected;
        onlineOrdersCount += 1;
        if (order.isSplitPayment && (order.paymentRecords ?? []).length > 0) {
          for (const rec of order.paymentRecords ?? []) {
            if (rec.method === "cash" || rec.method === "counter") {
              onlineCash += rec.amountReceived;
            } else if (rec.method === "upi") {
              onlineUpi += rec.amountReceived;
            }
          }
        } else if (order.paymentMethod === "upi") {
          onlineUpi += collected;
        } else {
          onlineCash += collected;
        }
      }

      for (const batch of order.additionalBatches ?? []) {
        if (
          batch.status !== "cancelled" &&
          batch.paymentStatus === "paid" &&
          isoToLocalDateStr(batch.verifiedAt || batch.updatedAt || batch.createdAt) === todayStr
        ) {
          const bCollected = batch.collectedAmount ?? batch.totalAmount;
          onlineSales += bCollected;
          if (batch.paymentMethod === "upi") {
            onlineUpi += bCollected;
          } else {
            onlineCash += bCollected;
          }
        }
      }
    }

    for (const tx of posTransactions) {
      if (tx.status !== "completed") continue;
      if (isoToLocalDateStr(tx.createdAt) !== todayStr) continue;
      counterSales += tx.totalAmount;
      counterCash += tx.cashReceived;
      counterUpi += tx.upiReceived;
      counterBillsCount += 1;
    }

    return {
      totalSales: Math.round((onlineSales + counterSales) * 100) / 100,
      onlineSales: Math.round(onlineSales * 100) / 100,
      counterSales: Math.round(counterSales * 100) / 100,
      totalCash: Math.round((onlineCash + counterCash) * 100) / 100,
      totalUpi: Math.round((onlineUpi + counterUpi) * 100) / 100,
      totalCount: onlineOrdersCount + counterBillsCount,
      onlineOrdersCount,
      counterBillsCount,
    };
  }, [orders, posTransactions, todayStr]);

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
      if (tx.status === "completed" && isoToLocalDateStr(tx.createdAt) === shiftDate) {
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

    const totalCashSales =
      Math.round((cashSalesOnline + cashSalesPos) * 100) / 100;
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

  const todayClosingsForDate = useMemo(
    () =>
      reconciliationRecords.filter(
        (rec) =>
          rec.shiftDate === shiftDate ||
          isoToLocalDateStr(rec.closedAt) === shiftDate,
      ),
    [reconciliationRecords, shiftDate],
  );

  async function handleSubmitDailyReconciliation(event: FormEvent) {
    event.preventDefault();
    setReconErrorMsg("");
    setReconSuccessMsg("");

    if (!user?.uid) {
      setReconErrorMsg("Sign in as Staff or Admin before submitting cash closing.");
      return;
    }

    const cleanStaffName = staffNameInput.trim();
    if (cleanStaffName.length < 2) {
      setReconErrorMsg(
        "Please enter your Staff Name so Admin knows who submitted this shift counter.",
      );
      return;
    }

    if (
      !shiftCashSummary.hasEnteredPhysical ||
      !Number.isFinite(Number(physicalCashInput)) ||
      Number(physicalCashInput) < 0 ||
      !shiftCashSummary.hasEnteredOnline ||
      !Number.isFinite(Number(onlineCashInput)) ||
      Number(onlineCashInput) < 0
    ) {
      setReconErrorMsg(
        "Enter both Physical Counter Cash Counted (₹) and Online Cash Counted (₹) before closing counter.",
      );
      return;
    }

    const cleanVarianceReason = mismatchReasonInput.trim();
    if (shiftCashSummary.hasVariance && cleanVarianceReason.length < 4) {
      setReconErrorMsg(
        `Actual cash differs from updated expected cash by ${formatCurrency(
          Math.abs(shiftCashSummary.difference),
        )}. Enter a clear reason why the amounts do not match.`,
      );
      return;
    }

    try {
      setSavingRecon(true);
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
          ? cleanVarianceReason
          : undefined,
        notes: closingRemarks.trim() || undefined,
        staffUid: user.uid,
        staffName: cleanStaffName,
        staffEmail: user.email ?? undefined,
      });

      await recordSecurityAuditLog({
        actionType: "cash-drawer-close",
        severity: shiftCashSummary.hasVariance ? "warning" : "info",
        summary: `Cash counter closed by ${cleanStaffName} for ${shiftDate}: Submitted ${formatCurrency(
          saved.actualClosingCash,
        )} vs Expected ${formatCurrency(saved.expectedClosingCash)} (Diff ${
          saved.difference >= 0 ? "+" : ""
        }${formatCurrency(saved.difference)})`,
        reason:
          saved.mismatchReason ||
          saved.notes ||
          "Exact counter match submitted",
        amountImpact: saved.difference,
        actorUid: user.uid,
        actorEmail: user.email ?? undefined,
        actorRole: role === "admin" ? "admin" : "staff",
        verifiedByAdmin: role === "admin",
        adminVerifierLabel: `Staff: ${cleanStaffName}`,
      });

      setReconSuccessMsg(
        `Saved ${saved.id} — Submitted ${formatCurrency(
          saved.actualClosingCash,
        )} (Expected ${formatCurrency(saved.expectedClosingCash)}). Visible now in Admin Staff Management.`,
      );
      setPhysicalCashInput("");
      setOnlineCashInput("");
      setMismatchReasonInput("");
      setClosingRemarks("");
    } catch (err) {
      setReconErrorMsg(
        err instanceof Error
          ? err.message
          : "Could not save daily cash reconciliation.",
      );
    } finally {
      setSavingRecon(false);
    }
  }

  return (
    <section className="staff-dashboard">
      {/* HEADER */}
      <header className="staff-dashboard-header">
        <div>
          <p className="staff-dashboard-eyebrow">
            {settings.restaurantName.toUpperCase()} • STAFF OPERATIONS
          </p>
          <h1>Staff Dashboard</h1>
          <p className="staff-dashboard-subtitle">
            Monitor active orders, table floor status, payments, queue, and
            reservations in real time.
          </p>
        </div>

        <div className="staff-dashboard-actions">
          <Link to="/staff/billing" className="staff-btn-primary">
            <ReceiptText size={16} />
            Open Billing Terminal
          </Link>
          <Link to="/staff/orders" className="staff-btn-secondary">
            Manage Orders
          </Link>
          <Link to="/staff/tables" className="staff-btn-secondary">
            Floor Tables
          </Link>
        </div>
      </header>

      {/* LIVE METRICS */}
      <div className="staff-stats-grid">
        <article className="staff-stat-card">
          <div className="staff-stat-top">
            <p className="staff-stat-label">Active Orders</p>
            <span className="staff-stat-icon">
              <ChefHat size={17} />
            </span>
          </div>
          <h2 className="staff-stat-value">{summary.activeOrders.length}</h2>
          <p className="staff-stat-detail">
            {summary.preparingOrReady} currently in kitchen or ready to serve
          </p>
        </article>

        <article className="staff-stat-card">
          <div className="staff-stat-top">
            <p className="staff-stat-label">Pending Payments</p>
            <span className="staff-stat-icon">
              <CreditCard size={17} />
            </span>
          </div>
          <h2 className="staff-stat-value">{summary.pendingPaymentCount}</h2>
          <p className="staff-stat-detail">
            {formatCurrency(summary.pendingAmount)} awaiting verification
          </p>
        </article>

        <article className="staff-stat-card">
          <div className="staff-stat-top">
            <p className="staff-stat-label">Tables Overview</p>
            <span className="staff-stat-icon">
              <Utensils size={17} />
            </span>
          </div>
          <h2 className="staff-stat-value">
            {summary.availableTables} / {summary.enabledTables.length}
          </h2>
          <p className="staff-stat-detail">
            Available • {summary.occupiedTables} occupied •{" "}
            {summary.cleaningTables} cleaning
          </p>
        </article>

        <article className="staff-stat-card">
          <div className="staff-stat-top">
            <p className="staff-stat-label">Waiting Lounge Queue</p>
            <span className="staff-stat-icon">
              <Users size={17} />
            </span>
          </div>
          <h2 className="staff-stat-value">
            {summary.waitingQueue + summary.readyQueue}
          </h2>
          <p className="staff-stat-detail">
            {summary.waitingQueue} waiting • {summary.readyQueue} table ready
          </p>
        </article>

        <article className="staff-stat-card">
          <div className="staff-stat-top">
            <p className="staff-stat-label">Active Reservations</p>
            <span className="staff-stat-icon">
              <CalendarCheck size={17} />
            </span>
          </div>
          <h2 className="staff-stat-value">{summary.activeReservations}</h2>
          <p className="staff-stat-detail">
            Pending, confirmed, waiting, or checked-in bookings
          </p>
        </article>

        <article className="staff-stat-card">
          <div className="staff-stat-top">
            <p className="staff-stat-label">Gaming Sessions</p>
            <span className="staff-stat-icon">
              <Gamepad2 size={17} />
            </span>
          </div>
          <h2 className="staff-stat-value">{summary.activeGaming}</h2>
          <p className="staff-stat-detail">
            Live single-player & multiplayer sessions active
          </p>
        </article>
      </div>

      {/* TODAY'S LIVE SALES SNAPSHOT FOR STAFF */}
      <section className="staff-panel staff-sales-panel" style={{ marginBottom: "18px" }}>
        <div className="staff-panel-header">
          <div>
            <h2>Today&apos;s Live Sales Overview ({todayStr})</h2>
            <p className="staff-counter-note">
              Real-time revenue across Online Verified Orders &amp; Counter Billing — use these figures when submitting your manual shift cash report.
            </p>
          </div>
          <a href="#cash-closing" className="staff-btn-primary">
            <Banknote size={15} />
            Submit Counter Closing
          </a>
        </div>

        <div className="staff-today-sales-grid">
          <div className="staff-today-sales-tile is-highlight">
            <span>Today&apos;s Total Sales</span>
            <strong>{formatCurrency(todaySalesSummary.totalSales)}</strong>
            <small>{todaySalesSummary.totalCount} paid orders &amp; bills today</small>
          </div>
          <div className="staff-today-sales-tile">
            <span>Online Sales</span>
            <strong>{formatCurrency(todaySalesSummary.onlineSales)}</strong>
            <small>{todaySalesSummary.onlineOrdersCount} verified online orders</small>
          </div>
          <div className="staff-today-sales-tile">
            <span>Counter Billing Sales</span>
            <strong>{formatCurrency(todaySalesSummary.counterSales)}</strong>
            <small>{todaySalesSummary.counterBillsCount} counter bills</small>
          </div>
          <div className="staff-today-sales-tile">
            <span>Total Cash vs UPI Today</span>
            <strong>
              Cash {formatCurrency(todaySalesSummary.totalCash)}
            </strong>
            <small>UPI Collected: {formatCurrency(todaySalesSummary.totalUpi)}</small>
          </div>
        </div>
      </section>

      {/* DAILY CASH COUNTER RECONCILIATION (STAFF MANUAL SUBMISSION + LIVE COMPARISON) */}
      <section
        id="cash-closing"
        className="staff-panel staff-recon-panel"
        style={{ marginBottom: "18px" }}
      >
        <div className="staff-recon-top-header">
          <div>
            <span className="staff-recon-eyebrow">SHIFT HANDOVER &amp; DRAWER AUDIT</span>
            <h2>Daily Cash Counter Reconciliation</h2>
            <p className="staff-counter-note">
              Cash sales and cash refunds for the chosen date populate automatically from verified Online Counter + Counter Billing Cash records. If you do not submit this closing, today&apos;s unclosed system cash figure remains flagged in Admin Staff Management.
            </p>
          </div>
          <span
            className={`staff-recon-status-badge ${
              todayClosingsForDate.length > 0 ? "is-done" : "is-pending"
            }`}
          >
            {todayClosingsForDate.length > 0
              ? `✓ Submitted (${todayClosingsForDate.length})`
              : "● Not Submitted Today"}
          </span>
        </div>

        <form onSubmit={(e) => void handleSubmitDailyReconciliation(e)}>
          <div className="staff-recon-layout">
            <div className="staff-recon-inputs">
              {/* STEP 1: SHIFT & OPENING FLOAT */}
              <div className="staff-recon-group">
                <div className="staff-recon-group-title">
                  1. Shift Details &amp; Opening Cash
                </div>
                <div className="staff-recon-row">
                  <label className="staff-recon-field">
                    <span>Shift Date</span>
                    <input
                      type="date"
                      className="staff-recon-input"
                      value={shiftDate}
                      onChange={(e) => setShiftDate(e.target.value)}
                    />
                  </label>

                  <label className="staff-recon-field">
                    <span>Staff Name *</span>
                    <input
                      type="text"
                      required
                      className="staff-recon-input"
                      placeholder="Enter staff full name"
                      value={staffNameInput}
                      onChange={(e) => setStaffNameInput(e.target.value)}
                    />
                  </label>

                  <label className="staff-recon-field">
                    <span>Opening Cash Balance (₹)</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      className="staff-recon-input"
                      value={openingCashInput}
                      onChange={(e) => setOpeningCashInput(e.target.value)}
                    />
                  </label>
                </div>
              </div>

              {/* STEP 2: EXPENSES & OWNER DROPS */}
              <div className="staff-recon-group">
                <div className="staff-recon-group-title">
                  2. Approved Expenses &amp; Cash Drops (Optional)
                </div>
                <div className="staff-recon-row">
                  <label className="staff-recon-field">
                    <span>Approved Expenses (-) (₹)</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      className="staff-recon-input"
                      value={expensesInput}
                      onChange={(e) => setExpensesInput(e.target.value)}
                    />
                  </label>

                  <label className="staff-recon-field">
                    <span>Expense Description</span>
                    <input
                      type="text"
                      className="staff-recon-input"
                      placeholder="e.g., Milk, cups, ice"
                      value={expenseNotes}
                      onChange={(e) => setExpenseNotes(e.target.value)}
                    />
                  </label>
                </div>

                <div className="staff-recon-row">
                  <label className="staff-recon-field">
                    <span>Cash Withdrawals / Owner Drop (-) (₹)</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      className="staff-recon-input"
                      value={withdrawalsInput}
                      onChange={(e) => setWithdrawalsInput(e.target.value)}
                    />
                  </label>

                  <label className="staff-recon-field">
                    <span>Withdrawal Note</span>
                    <input
                      type="text"
                      className="staff-recon-input"
                      placeholder="e.g., Safe drop"
                      value={withdrawalNotes}
                      onChange={(e) => setWithdrawalNotes(e.target.value)}
                    />
                  </label>
                </div>
              </div>

              {/* STEP 3: PHYSICAL & ONLINE CASH COUNT */}
              <div className="staff-recon-group is-highlight">
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "8px",
                  }}
                >
                  <span className="staff-recon-group-title" style={{ marginBottom: 0 }}>
                    3. Physical Counter &amp; Online Cash Count
                  </span>
                  <button
                    type="button"
                    className="staff-recon-fill-btn"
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

                <div className="staff-recon-row">
                  <label className="staff-recon-field">
                    <span>
                      Physical Cash Counted (₹) *{" "}
                      <small style={{ color: "#64748b", fontWeight: 600 }}>
                        (Expected {formatExactCash(shiftCashSummary.expectedPhysicalClosing)})
                      </small>
                    </span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      required
                      className="staff-recon-input staff-recon-input-lg"
                      placeholder={shiftCashSummary.expectedPhysicalClosing.toFixed(2)}
                      value={physicalCashInput}
                      onChange={(e) => setPhysicalCashInput(e.target.value)}
                    />
                  </label>

                  <label className="staff-recon-field">
                    <span>
                      Online Cash Counted (₹) *{" "}
                      <small style={{ color: "#64748b", fontWeight: 600 }}>
                        (Expected {formatExactCash(shiftCashSummary.expectedOnlineClosing)})
                      </small>
                    </span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      required
                      className="staff-recon-input staff-recon-input-lg"
                      placeholder={shiftCashSummary.expectedOnlineClosing.toFixed(2)}
                      value={onlineCashInput}
                      onChange={(e) => setOnlineCashInput(e.target.value)}
                    />
                  </label>
                </div>

                <label className="staff-recon-field">
                  <span>Closing Remarks</span>
                  <input
                    type="text"
                    className="staff-recon-input"
                    placeholder="Shift handover notes"
                    value={closingRemarks}
                    onChange={(e) => setClosingRemarks(e.target.value)}
                  />
                </label>

                {shiftCashSummary.hasEnteredActual && shiftCashSummary.hasVariance && (
                  <label className="staff-recon-field staff-recon-mismatch-box">
                    <span>
                      Reason for Cash Difference ({shiftCashSummary.difference >= 0 ? "+" : ""}
                      {formatExactCash(shiftCashSummary.difference)}) *
                    </span>
                    <input
                      type="text"
                      required
                      className="staff-recon-input"
                      placeholder="Mandatory: Explain why counted Physical + Online cash differs from expected cash"
                      value={mismatchReasonInput}
                      onChange={(e) => setMismatchReasonInput(e.target.value)}
                    />
                  </label>
                )}
              </div>
            </div>

            {/* RIGHT SIDE-BY-SIDE LIVE UPDATED VS SUBMITTED SUMMARY */}
            <aside className="staff-recon-summary-card">
              <div className="staff-recon-summary-banner">
                <div>
                  <small>LIVE SYSTEM DRAWER AUDIT</small>
                  <strong>{shiftDate}</strong>
                </div>
                <span className="staff-recon-summary-pill">
                  Expected {formatExactCash(shiftCashSummary.expectedClosing)}
                </span>
              </div>

              <div className="staff-recon-ledger">
                <div className="staff-recon-line">
                  <span>Opening Cash Balance</span>
                  <strong>{formatExactCash(shiftCashSummary.openingCash)}</strong>
                </div>

                <div className="staff-recon-line">
                  <div>
                    <span>Verified Cash Sales</span>
                    <div className="staff-recon-subchips">
                      <span>Online {formatExactCash(shiftCashSummary.cashSalesOnline)}</span>
                      <span>Counter {formatExactCash(shiftCashSummary.cashSalesPos)}</span>
                    </div>
                  </div>
                  <strong className="is-pos">
                    +{formatExactCash(shiftCashSummary.totalCashSales)}
                  </strong>
                </div>

                <div className="staff-recon-line">
                  <span>Completed Cash Refunds (-)</span>
                  <strong className="is-neg">
                    -{formatExactCash(shiftCashSummary.cashRefundsIssued)}
                  </strong>
                </div>

                <div className="staff-recon-line">
                  <span>Approved Expenses &amp; Drops (-)</span>
                  <strong className="is-neg">
                    -{formatExactCash(shiftCashSummary.expenses + shiftCashSummary.withdrawals)}
                  </strong>
                </div>
              </div>

              <div className="staff-recon-compare-grid">
                <div className="staff-recon-compare-box is-expected">
                  <small>UPDATED EXPECTED CASH</small>
                  <strong>{formatExactCash(shiftCashSummary.expectedClosing)}</strong>
                </div>
                <div className="staff-recon-compare-box is-submitted">
                  <small>SUBMITTED (PHYSICAL + ONLINE)</small>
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
                className={`staff-recon-diff-pill ${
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

              {reconErrorMsg && (
                <div className="staff-recon-alert is-error" role="alert">
                  {reconErrorMsg}
                </div>
              )}
              {reconSuccessMsg && (
                <div className="staff-recon-alert is-success" role="status">
                  ✓ {reconSuccessMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={savingRecon}
                className="staff-btn-primary staff-recon-submit-btn"
              >
                <TrendingUp size={16} />
                {savingRecon
                  ? "Saving Reconciliation..."
                  : "Close Counter & Save Reconciliation"}
              </button>
            </aside>
          </div>
        </form>

        {todayClosingsForDate.length > 0 && (
          <div style={{ marginTop: "14px", display: "grid", gap: "8px" }}>
            <strong style={{ fontSize: "0.84rem", color: "#334155" }}>
              Submitted Counter Closings for {shiftDate}:
            </strong>
            {todayClosingsForDate.map((rec) => (
              <div
                key={rec.id}
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  gap: "10px",
                  padding: "10px 12px",
                  borderRadius: "10px",
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  fontSize: "0.82rem",
                }}
              >
                <span>
                  <strong>{rec.staffName || rec.staffEmail || rec.staffUid}</strong> · Submitted{" "}
                  <strong>{formatExactCash(rec.actualClosingCash)}</strong> (Expected{" "}
                  {formatExactCash(rec.expectedClosingCash)})
                  {rec.mismatchReason ? ` · Reason: ${rec.mismatchReason}` : ""}
                </span>
                <strong
                  style={{
                    color: Math.abs(rec.difference) > 0.01 ? "#b91c1c" : "#15803d",
                  }}
                >
                  Diff: {rec.difference >= 0 ? "+" : ""}
                  {formatExactCash(rec.difference)} ·{" "}
                  {new Date(rec.closedAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </strong>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* STAFF COUNTER QUEUE: COOLDRINKS & DESSERTS */}
      <section className="staff-panel staff-counter-panel">
        <div className="staff-panel-header">
          <div>
            <h2>Cooldrinks &amp; Desserts • Staff Service</h2>
            <p className="staff-counter-note">
              Only food items go to Kitchen — cooldrinks and desserts are routed
              here for Staff to serve.
            </p>
          </div>
          <Link to="/staff/orders" className="staff-panel-link">
            Open Orders →
          </Link>
        </div>

        {summary.staffCounterOrders.length === 0 ? (
          <p className="staff-empty-text">
            No pending cooldrinks or desserts orders for staff service right now.
          </p>
        ) : (
          <div className="staff-orders-list">
            {summary.staffCounterOrders.map(
              ({ order, staffCounterItems, needsKitchen }) => {
                const table = order.tableId
                  ? getTableById(order.tableId)
                  : undefined;

                return (
                  <div key={`${order.id}-counter`} className="staff-order-row">
                    <div className="staff-order-main">
                      <span className="staff-order-id">{order.id}</span>
                      <span className="staff-order-sub">
                        {order.customer.name} •{" "}
                        {order.type === "dine-in"
                          ? table
                            ? `Table ${table.number}`
                            : "Dine In"
                          : order.type === "room-service"
                            ? `Room Service${order.roomServiceName ? ` • ${order.roomServiceName}` : ""}`
                            : formatOrderLabel(order.type)}
                      </span>
                      <div className="staff-counter-item-chips">
                        {staffCounterItems.map((item, idx) => (
                          <div
                            key={`${order.id}-chip-${item.menuItemId}-${idx}`}
                            className="staff-counter-item-chip"
                          >
                            <OrderItemThumbnail item={item} size="sm" />
                            <span>
                              {item.quantity} × {item.name}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="staff-order-right">
                      <span className="staff-pill staff-counter-pill">
                        {needsKitchen
                          ? "Staff Counter + Kitchen Food"
                          : "Staff Only (No Kitchen)"}
                      </span>
                      <span className={`staff-pill status-${order.status}`}>
                        {formatOrderLabel(order.status)}
                      </span>
                      <Link
                        to={`/staff/orders/${encodeURIComponent(order.id)}`}
                        className="staff-btn-secondary"
                      >
                        Serve / Open
                      </Link>
                    </div>
                  </div>
                );
              },
            )}
          </div>
        )}
      </section>

      {/* PENDING ROOM SERVICE CALL VERIFICATIONS */}
      {summary.activeOrders.some(
        (order) => order.type === "room-service" && !order.roomCallVerified,
      ) && (
        <section className="staff-panel" style={{ marginBottom: "18px" }}>
          <div className="staff-panel-header">
            <div>
              <h2>Partner Lodge Room Service — Call Verification</h2>
              <p className="staff-counter-note">
                Call the guest below to confirm their Room Service order before sending it to the Kitchen.
              </p>
            </div>
          </div>
          <div style={{ display: "grid", gap: "10px" }}>
            {summary.activeOrders
              .filter(
                (order) =>
                  order.type === "room-service" && !order.roomCallVerified,
              )
              .map((order) => (
                <div key={`room-verify-${order.id}`}>
                  <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#475569" }}>
                    Order #{order.id} · {formatCurrency(order.totalAmount)}
                  </div>
                  <RoomCallVerifyBanner order={order} compact />
                </div>
              ))}
          </div>
        </section>
      )}

      {/* LIVE WORKSPACE PANELS */}
      <div className="staff-panels-grid">
        {/* LIVE ACTIVE ORDERS */}
        <section className="staff-panel">
          <div className="staff-panel-header">
            <h2>Live Orders Queue</h2>
            <Link to="/staff/orders" className="staff-panel-link">
              View All Orders →
            </Link>
          </div>

          {summary.activeOrders.length === 0 ? (
            <p className="staff-empty-text">
              No active orders right now. New dine-in, waiting-lounge, and
              takeaway orders will appear here automatically.
            </p>
          ) : (
            <div className="staff-orders-list">
              {summary.activeOrders.slice(0, 8).map((order) => {
                const table = order.tableId
                  ? getTableById(order.tableId)
                  : undefined;

                const batchCount = (order.additionalBatches ?? []).length;

                const combinedTotal =
                  order.totalAmount +
                  (order.additionalBatches ?? [])
                    .filter((batch) => batch.status !== "cancelled")
                    .reduce(
                      (sum, batch) => sum + (Number(batch.totalAmount) || 0),
                      0,
                    );

                const nonKitchenItems = getOrderStaffCounterItems(
                  order,
                  getItemById,
                );

                return (
                  <div key={order.id} className="staff-order-row">
                    <div className="staff-order-main">
                      <span className="staff-order-id">{order.id}</span>
                      <span className="staff-order-sub">
                        {order.customer.name} •{" "}
                        {order.type === "dine-in"
                          ? table
                            ? `Table ${table.number}`
                            : "Dine In"
                          : order.type === "room-service"
                            ? `Room Service${order.roomServiceName ? ` • ${order.roomServiceName}` : ""}`
                            : formatOrderLabel(order.type)}
                        {batchCount > 0
                          ? ` • +${batchCount} added ${batchCount === 1 ? "batch" : "batches"}`
                          : ""}
                      </span>
                      {nonKitchenItems.length > 0 && (
                        <div className="staff-counter-item-chips">
                          {nonKitchenItems.map((item, idx) => (
                            <div
                              key={`${order.id}-live-chip-${item.menuItemId}-${idx}`}
                              className="staff-counter-item-chip"
                            >
                              <OrderItemThumbnail item={item} size="sm" />
                              <span>
                                {item.quantity} × {item.name}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="staff-order-right">
                      <span className={`staff-pill status-${order.status}`}>
                        {formatOrderLabel(order.status)}
                      </span>
                      <span
                        className={`staff-pill payment-${order.paymentStatus}`}
                      >
                        {formatOrderLabel(order.paymentStatus)}
                      </span>
                      <strong className="staff-order-amount">
                        {formatCurrency(combinedTotal)}
                      </strong>
                      <Link
                        to={`/staff/orders/${encodeURIComponent(order.id)}`}
                        className="staff-btn-secondary"
                      >
                        Open
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* TABLES & QUICK NAVIGATION */}
        <div className="staff-side-stack">
          <section className="staff-panel">
            <div className="staff-panel-header">
              <h2>Floor Tables (Tap to Bill)</h2>
              <Link to="/staff/tables" className="staff-panel-link">
                Manage Tables →
              </Link>
            </div>

            <div className="staff-floor-filters">
              {(
                [
                  ["all", "All"],
                  ["occupied", "Running Orders"],
                  ["available", "Available"],
                ] as const
              ).map(([filterKey, label]) => (
                <button
                  key={filterKey}
                  type="button"
                  className={`staff-floor-filter-btn ${
                    tableStatusFilter === filterKey ? "active" : ""
                  }`}
                  onClick={() => setTableStatusFilter(filterKey)}
                >
                  {label}
                </button>
              ))}
            </div>

            {summary.enabledTables.length === 0 ? (
              <p className="staff-empty-text">No active tables configured.</p>
            ) : (
              <div className="staff-tables-grid">
                {summary.enabledTables
                  .filter((table) => {
                    if (tableStatusFilter === "all") return true;
                    return table.status === tableStatusFilter;
                  })
                  .map((table) => {
                    const runningOrder = summary.activeOrders.find(
                      (o) =>
                        o.type === "dine-in" &&
                        (o.tableId === table.id || o.id === table.orderId),
                    );
                    const runningTotal = runningOrder
                      ? runningOrder.totalAmount +
                        (runningOrder.additionalBatches ?? [])
                          .filter((b) => b.status !== "cancelled")
                          .reduce(
                            (s, b) => s + (Number(b.totalAmount) || 0),
                            0,
                          )
                      : 0;

                    return (
                      <Link
                        key={table.id}
                        to={`/staff/billing?tableId=${encodeURIComponent(table.id)}`}
                        className={`staff-table-tile pos-tile-${
                          runningOrder ? "occupied" : table.status
                        }`}
                      >
                        <div className="staff-table-tile-top">
                          <strong>Table {table.number}</strong>
                          <span className={`staff-pill table-${table.status}`}>
                            {runningOrder
                              ? "Running"
                              : formatOrderLabel(table.status)}
                          </span>
                        </div>
                        <span className="staff-table-meta">
                          {runningOrder
                            ? `#${runningOrder.id.slice(-6)} · ${formatCurrency(runningTotal)}`
                            : `${table.capacity} seats · Tap to Bill`}
                        </span>
                      </Link>
                    );
                  })}
              </div>
            )}
          </section>

          <section className="staff-panel">
            <div className="staff-panel-header">
              <h2>Quick Operations</h2>
            </div>

            <div className="staff-quick-links">
              <Link to="/staff/queue" className="staff-quick-link-card">
                <strong>Waiting Queue</strong>
                <span>{summary.waitingQueue} waiting guests</span>
              </Link>
              <Link to="/staff/reservations" className="staff-quick-link-card">
                <strong>Reservations</strong>
                <span>{summary.activeReservations} active bookings</span>
              </Link>
              <Link to="/staff/billing" className="staff-quick-link-card">
                <strong>Quick Billing</strong>
                <span>Tables, KOT &amp; counter bill</span>
              </Link>
              <Link to="/staff/history" className="staff-quick-link-card">
                <strong>Activity History</strong>
                <span>View shift logs & actions</span>
              </Link>
            </div>
          </section>
        </div>
      </div>
    </section>
  );
}
