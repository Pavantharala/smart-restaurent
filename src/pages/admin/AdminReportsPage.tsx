import { useEffect, useMemo, useState } from "react";
import {
  Ban,
  BarChart3,
  Boxes,
  Download,
  ShoppingBag,
  TrendingUp,
  UserCheck,
} from "lucide-react";

import { useOrder } from "../../context/OrderContext";
import { usePos } from "../../context/PosContext";
import { useMenu } from "../../context/MenuContext";
import { useInventory } from "../../context/InventoryContext";
import { useAuth } from "../../context/AuthContext";
import { useSettings } from "../../context/SettingsContext";
import {
  subscribeToCashReconciliations,
  subscribeToRefunds,
} from "../../services/paymentFirestore";
import type {
  CashReconciliationRecord,
  RefundRecord,
} from "../../types/Financial";
import { formatCategoryName } from "../../data/categories";
import { formatCurrency } from "../../utils/formatCurrency";
import { isItemUnavailableOrCancelled } from "../../utils/orderCancellation";

import "./AdminReportsPage.css";

type ReportTab = "sales" | "products" | "cancellations" | "inventory" | "staff";
type PeriodFilter =
  | "today"
  | "yesterday"
  | "week"
  | "month"
  | "all"
  | "custom";
type ChannelFilter = "all" | "online" | "pos";

function getLocalDateStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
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

export default function AdminReportsPage() {
  const { orders } = useOrder();
  const { posTransactions } = usePos();
  const { menuItems } = useMenu();
  const { inventoryLogs, inventoryMap, reportSummary } = useInventory();
  const { settings } = useSettings();
  const { user, role } = useAuth();

  const todayStr = getLocalDateStr(new Date());

  const [activeTab, setActiveTab] = useState<ReportTab>("sales");
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>("week");
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>("all");
  const [customStart, setCustomStart] = useState(todayStr);
  const [customEnd, setCustomEnd] = useState(todayStr);

  const [refundRecords, setRefundRecords] = useState<RefundRecord[]>([]);
  const [reconciliationRecords, setReconciliationRecords] = useState<
    CashReconciliationRecord[]
  >([]);

  useEffect(() => {
    if (
      (role !== "admin" && role !== "staff") ||
      !user?.uid ||
      user.uid.startsWith("local-")
    ) {
      return;
    }

    const unsubRefunds = subscribeToRefunds(
      (records) => setRefundRecords(records),
      (err) => console.warn("[Smart Cafe] Reports refunds listener:", err),
    );
    const unsubRecon = subscribeToCashReconciliations(
      (records) => setReconciliationRecords(records),
      (err) => console.warn("[Smart Cafe] Reports cash drawer listener:", err),
    );

    return () => {
      unsubRefunds();
      unsubRecon();
    };
  }, [role, user?.uid]);

  const activeWindow = useMemo(
    () => resolveWindow(periodFilter, customStart, customEnd),
    [periodFilter, customStart, customEnd],
  );

  const analytics = useMemo(() => {
    let onlineSales = 0;
    let onlineTax = 0;
    let onlineCount = 0;
    let dineInSales = 0;
    let dineInCount = 0;
    let waitingSales = 0;
    let waitingCount = 0;
    let takeawaySales = 0;
    let takeawayCount = 0;

    let posSales = 0;
    let posDiscounts = 0;
    let posTax = 0;
    let posCount = 0;

    let cancelledOrdersCount = 0;
    let cancelledOrdersValue = 0;

    const cancelledItemRows: {
      orderId: string;
      itemName: string;
      qty: number;
      amount: number;
      reason: string;
      staffUid: string;
      refundStatus: string;
      markedAt: string;
    }[] = [];

    // Seed product stats map with ALL menu items so least-selling / 0-sales items appear
    const productStats = new Map<
      string,
      {
        id: string;
        name: string;
        category: string;
        price: number;
        onlineQty: number;
        posQty: number;
        totalQty: number;
        revenue: number;
      }
    >();

    for (const item of menuItems) {
      productStats.set(item.id, {
        id: item.id,
        name: item.name,
        category: item.category,
        price: item.price,
        onlineQty: 0,
        posQty: 0,
        totalQty: 0,
        revenue: 0,
      });
    }

    const staffActivityMap = new Map<
      string,
      {
        actor: string;
        verifiedPaymentsCount: number;
        verifiedPaymentsTotal: number;
        posBillsCount: number;
        posBillsTotal: number;
        itemCancellationsCount: number;
        drawerClosingsCount: number;
      }
    >();

    function getStaffEntry(actorKey: string) {
      const normalized = actorKey.trim() || "System";
      const existing = staffActivityMap.get(normalized);
      if (existing) return existing;
      const created = {
        actor: normalized,
        verifiedPaymentsCount: 0,
        verifiedPaymentsTotal: 0,
        posBillsCount: 0,
        posBillsTotal: 0,
        itemCancellationsCount: 0,
        drawerClosingsCount: 0,
      };
      staffActivityMap.set(normalized, created);
      return created;
    }

    if (channelFilter !== "pos") {
      for (const order of orders) {
        if (
          !isWithinMs(order.createdAt, activeWindow.startMs, activeWindow.endMs)
        ) {
          continue;
        }

        if (order.status === "cancelled") {
          cancelledOrdersCount += 1;
          cancelledOrdersValue += order.originalTotalAmount ?? order.totalAmount;
        } else if (order.paymentStatus === "paid") {
          const collected = order.collectedAmount ?? order.totalAmount;
          onlineSales += collected;
          onlineTax += order.taxAmount;
          onlineCount += 1;

          if (order.type === "dine-in") {
            dineInSales += collected;
            dineInCount += 1;
          } else if (order.type === "waiting-lounge") {
            waitingSales += collected;
            waitingCount += 1;
          } else {
            takeawaySales += collected;
            takeawayCount += 1;
          }

          if (order.verifiedByEmail || order.verifiedByUid) {
            const staff = getStaffEntry(
              order.verifiedByEmail || order.verifiedByUid || "Staff",
            );
            staff.verifiedPaymentsCount += 1;
            staff.verifiedPaymentsTotal += collected;
          }
        }

        if (order.status !== "cancelled") {
          for (const item of order.items) {
            if (isItemUnavailableOrCancelled(item)) continue;
            const prev = productStats.get(item.menuItemId) ?? {
              id: item.menuItemId,
              name: item.name,
              category: item.category ?? "food",
              price: item.unitPrice,
              onlineQty: 0,
              posQty: 0,
              totalQty: 0,
              revenue: 0,
            };
            prev.onlineQty += item.quantity;
            prev.totalQty += item.quantity;
            prev.revenue += item.unitPrice * item.quantity;
            productStats.set(item.menuItemId, prev);
          }
        }

        for (const batch of order.additionalBatches ?? []) {
          if (batch.status === "cancelled") continue;
          if (batch.paymentStatus === "paid" && order.status !== "cancelled") {
            const bTotal = batch.collectedAmount ?? batch.totalAmount;
            onlineSales += bTotal;
            onlineTax += batch.taxAmount;

            if (batch.serviceType === "takeaway") {
              takeawaySales += bTotal;
            } else if (order.type === "dine-in") {
              dineInSales += bTotal;
            }

            if (batch.verifiedByEmail || batch.verifiedByUid) {
              const staff = getStaffEntry(
                batch.verifiedByEmail || batch.verifiedByUid || "Staff",
              );
              staff.verifiedPaymentsCount += 1;
              staff.verifiedPaymentsTotal += bTotal;
            }
          }

          if (order.status !== "cancelled") {
            for (const item of batch.items) {
              if (isItemUnavailableOrCancelled(item)) continue;
              const prev = productStats.get(item.menuItemId) ?? {
                id: item.menuItemId,
                name: item.name,
                category: item.category ?? "food",
                price: item.unitPrice,
                onlineQty: 0,
                posQty: 0,
                totalQty: 0,
                revenue: 0,
              };
              prev.onlineQty += item.quantity;
              prev.totalQty += item.quantity;
              prev.revenue += item.unitPrice * item.quantity;
              productStats.set(item.menuItemId, prev);
            }
          }
        }

        for (const rec of order.itemCancellations ?? []) {
          cancelledItemRows.push({
            orderId: order.id,
            itemName: rec.name,
            qty: rec.quantity,
            amount: rec.itemTotalBeforeTax,
            reason: rec.reason,
            staffUid: rec.staffUid,
            refundStatus: rec.refundStatus,
            markedAt: rec.markedUnavailableAt,
          });
          const staff = getStaffEntry(rec.staffUid);
          staff.itemCancellationsCount += 1;
        }
      }
    }

    if (channelFilter !== "online") {
      for (const tx of posTransactions) {
        if (tx.status !== "completed") continue;
        if (!isWithinMs(tx.createdAt, activeWindow.startMs, activeWindow.endMs)) {
          continue;
        }

        posSales += tx.totalAmount;
        posDiscounts += tx.discountAmount;
        posTax += tx.taxAmount;
        posCount += 1;

        const staff = getStaffEntry(tx.cashierEmail || tx.cashierUid);
        staff.posBillsCount += 1;
        staff.posBillsTotal += tx.totalAmount;

        for (const item of tx.items) {
          const prev = productStats.get(item.menuItemId) ?? {
            id: item.menuItemId,
            name: item.name,
            category: item.category,
            price: item.unitPrice,
            onlineQty: 0,
            posQty: 0,
            totalQty: 0,
            revenue: 0,
          };
          prev.posQty += item.quantity;
          prev.totalQty += item.quantity;
          prev.revenue += item.unitPrice * item.quantity;
          productStats.set(item.menuItemId, prev);
        }
      }
    }

    for (const drawer of reconciliationRecords) {
      if (!isWithinMs(drawer.closedAt, activeWindow.startMs, activeWindow.endMs)) {
        continue;
      }
      const staff = getStaffEntry(drawer.staffEmail || drawer.staffUid);
      staff.drawerClosingsCount += 1;
    }

    const windowRefunds = refundRecords.filter((ref) =>
      isWithinMs(
        ref.completedAt || ref.createdAt,
        activeWindow.startMs,
        activeWindow.endMs,
      ),
    );
    const completedRefundsValue = windowRefunds
      .filter((r) => r.status === "completed")
      .reduce((sum, r) => sum + r.amount, 0);

    const totalRevenue = Math.round((onlineSales + posSales) * 100) / 100;
    const netRevenue = Math.max(
      0,
      Math.round((totalRevenue - completedRefundsValue) * 100) / 100,
    );
    const totalBillsCount = onlineCount + posCount;
    const averageTicket =
      totalBillsCount > 0
        ? Math.round((totalRevenue / totalBillsCount) * 100) / 100
        : 0;

    const allProductsRanked = Array.from(productStats.values()).sort(
      (a, b) => b.totalQty - a.totalQty || b.revenue - a.revenue,
    );
    const leastSellingProducts = [...allProductsRanked]
      .sort((a, b) => a.totalQty - b.totalQty || a.revenue - b.revenue)
      .slice(0, 15);

    const shrinkageLogs = inventoryLogs.filter(
      (log) =>
        (log.movementType === "damaged" || log.movementType === "expired") &&
        isWithinMs(log.createdAt, activeWindow.startMs, activeWindow.endMs),
    );

    return {
      totalRevenue,
      netRevenue,
      onlineSales: Math.round(onlineSales * 100) / 100,
      posSales: Math.round(posSales * 100) / 100,
      totalTax: Math.round((onlineTax + posTax) * 100) / 100,
      posDiscounts: Math.round(posDiscounts * 100) / 100,
      onlineCount,
      posCount,
      totalBillsCount,
      averageTicket,
      dineInSales: Math.round(dineInSales * 100) / 100,
      dineInCount,
      waitingSales: Math.round(waitingSales * 100) / 100,
      waitingCount,
      takeawaySales: Math.round(takeawaySales * 100) / 100,
      takeawayCount,
      allProductsRanked,
      leastSellingProducts,
      cancelledOrdersCount,
      cancelledOrdersValue: Math.round(cancelledOrdersValue * 100) / 100,
      cancelledItemRows: cancelledItemRows.sort(
        (a, b) =>
          new Date(b.markedAt).getTime() - new Date(a.markedAt).getTime(),
      ),
      windowRefunds,
      completedRefundsValue: Math.round(completedRefundsValue * 100) / 100,
      shrinkageLogs,
      staffRows: Array.from(staffActivityMap.values()).sort(
        (a, b) =>
          b.posBillsTotal +
          b.verifiedPaymentsTotal -
          (a.posBillsTotal + a.verifiedPaymentsTotal),
      ),
    };
  }, [
    orders,
    posTransactions,
    menuItems,
    refundRecords,
    reconciliationRecords,
    inventoryLogs,
    activeWindow,
    channelFilter,
  ]);

  function exportSalesCsv() {
    downloadCsv(`smart-cafe-sales-summary-${todayStr}.csv`, [
      ["Window", "Channel Filter", "Total Revenue", "Net Revenue", "Tax Collected", "POS Discounts", "Completed Refunds", "Online Sales", "POS Sales", "Online Orders", "POS Receipts", "Avg Bill"],
      [
        activeWindow.label,
        channelFilter,
        analytics.totalRevenue.toFixed(2),
        analytics.netRevenue.toFixed(2),
        analytics.totalTax.toFixed(2),
        analytics.posDiscounts.toFixed(2),
        analytics.completedRefundsValue.toFixed(2),
        analytics.onlineSales.toFixed(2),
        analytics.posSales.toFixed(2),
        String(analytics.onlineCount),
        String(analytics.posCount),
        analytics.averageTicket.toFixed(2),
      ],
    ]);
  }

  function exportProductsCsv() {
    const rows: string[][] = [
      ["Product ID", "Name", "Category", "Unit Price", "Online Qty", "POS Qty", "Total Units Sold", "Gross Revenue"],
    ];
    for (const row of analytics.allProductsRanked) {
      rows.push([
        row.id,
        row.name,
        row.category,
        row.price.toFixed(2),
        String(row.onlineQty),
        String(row.posQty),
        String(row.totalQty),
        row.revenue.toFixed(2),
      ]);
    }
    downloadCsv(`smart-cafe-product-report-${todayStr}.csv`, rows);
  }

  function exportCancellationsCsv() {
    const rows: string[][] = [
      ["Order ID", "Item", "Qty", "Amount Before Tax", "Reason", "Staff", "Refund Status", "Timestamp"],
    ];
    for (const r of analytics.cancelledItemRows) {
      rows.push([
        r.orderId,
        r.itemName,
        String(r.qty),
        r.amount.toFixed(2),
        r.reason,
        r.staffUid,
        r.refundStatus,
        r.markedAt,
      ]);
    }
    downloadCsv(`smart-cafe-cancellations-${todayStr}.csv`, rows);
  }

  function exportStaffCsv() {
    const rows: string[][] = [
      ["Staff / Cashier", "Verified Online Payments", "Verified Online Total", "POS Bills", "POS Total", "Item Cancellations", "Drawer Closings"],
    ];
    for (const s of analytics.staffRows) {
      rows.push([
        s.actor,
        String(s.verifiedPaymentsCount),
        s.verifiedPaymentsTotal.toFixed(2),
        String(s.posBillsCount),
        s.posBillsTotal.toFixed(2),
        String(s.itemCancellationsCount),
        String(s.drawerClosingsCount),
      ]);
    }
    downloadCsv(`smart-cafe-staff-report-${todayStr}.csv`, rows);
  }

  return (
    <div className="admin-reports-page">
      <div className="admin-reports-header">
        <div>
          <h1>Business Reports &amp; Analytics</h1>
          <p>
            Unified reporting across Online Orders, POS Counter Billing,
            Shared Inventory, Refunds &amp; Staff Operations. Active window:{" "}
            <strong>{activeWindow.label}</strong>
          </p>
        </div>

        <button type="button" className="reports-btn" onClick={exportSalesCsv}>
          <Download size={15} />
          Export Sales CSV
        </button>
      </div>

      {/* Filters */}
      <section className="reports-filter-bar">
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
          value={channelFilter}
          onChange={(event) =>
            setChannelFilter(event.target.value as ChannelFilter)
          }
        >
          <option value="all">All Channels (Online + POS)</option>
          <option value="online">Online Ordering Only</option>
          <option value="pos">POS Counter Only</option>
        </select>
      </section>

      {/* Top Executive KPIs */}
      <section className="reports-kpi-grid">
        <div className="reports-kpi-card">
          <span>Gross Collections</span>
          <strong>{formatCurrency(analytics.totalRevenue)}</strong>
          <small>{analytics.totalBillsCount} paid orders &amp; receipts</small>
        </div>

        <div className="reports-kpi-card">
          <span>Net Revenue</span>
          <strong>{formatCurrency(analytics.netRevenue)}</strong>
          <small>After completed manual refunds</small>
        </div>

        <div className="reports-kpi-card">
          <span>Online vs POS Sales</span>
          <strong>
            {formatCurrency(analytics.onlineSales)} /{" "}
            {formatCurrency(analytics.posSales)}
          </strong>
          <small>
            {analytics.onlineCount} online · {analytics.posCount} POS receipts
          </small>
        </div>

        <div className="reports-kpi-card">
          <span>GST Collected</span>
          <strong>{formatCurrency(analytics.totalTax)}</strong>
          <small>Discounts: {formatCurrency(analytics.posDiscounts)}</small>
        </div>

        <div className="reports-kpi-card">
          <span>Average Ticket Value</span>
          <strong>{formatCurrency(analytics.averageTicket)}</strong>
          <small>Across completed channels</small>
        </div>

        <div className="reports-kpi-card">
          <span>Refunds &amp; Cancelled</span>
          <strong>{formatCurrency(analytics.completedRefundsValue)}</strong>
          <small>
            {analytics.cancelledOrdersCount} cancelled orders ·{" "}
            {analytics.cancelledItemRows.length} item cancellations
          </small>
        </div>
      </section>

      {/* Tabs */}
      <nav className="reports-tabs" aria-label="Report Sections">
        <button
          type="button"
          className={`reports-tab ${activeTab === "sales" ? "active" : ""}`}
          onClick={() => setActiveTab("sales")}
        >
          <TrendingUp size={15} />
          Sales &amp; Channels
        </button>

        <button
          type="button"
          className={`reports-tab ${activeTab === "products" ? "active" : ""}`}
          onClick={() => setActiveTab("products")}
        >
          <ShoppingBag size={15} />
          Best &amp; Least Selling ({analytics.allProductsRanked.length})
        </button>

        <button
          type="button"
          className={`reports-tab ${
            activeTab === "cancellations" ? "active" : ""
          }`}
          onClick={() => setActiveTab("cancellations")}
        >
          <Ban size={15} />
          Cancellations &amp; Refunds
        </button>

        <button
          type="button"
          className={`reports-tab ${activeTab === "inventory" ? "active" : ""}`}
          onClick={() => setActiveTab("inventory")}
        >
          <Boxes size={15} />
          Inventory &amp; Shrinkage
        </button>

        <button
          type="button"
          className={`reports-tab ${activeTab === "staff" ? "active" : ""}`}
          onClick={() => setActiveTab("staff")}
        >
          <UserCheck size={15} />
          Staff Activity ({analytics.staffRows.length})
        </button>
      </nav>

      {/* TAB 1: SALES & CHANNELS */}
      {activeTab === "sales" && (
        <section className="reports-panel">
          <div className="reports-panel-top">
            <h2>Channel Breakdown ({activeWindow.label})</h2>
            <button type="button" className="reports-btn" onClick={exportSalesCsv}>
              <Download size={14} /> Export CSV
            </button>
          </div>

          <div className="reports-table-wrap">
            <table className="reports-table">
              <thead>
                <tr>
                  <th>Channel / Order Type</th>
                  <th>Paid Orders / Bills</th>
                  <th>Total Revenue</th>
                  <th>Share of Gross</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Dine-In Orders</td>
                  <td>{analytics.dineInCount}</td>
                  <td>
                    <strong>{formatCurrency(analytics.dineInSales)}</strong>
                  </td>
                  <td>
                    {analytics.totalRevenue > 0
                      ? `${((analytics.dineInSales / analytics.totalRevenue) * 100).toFixed(1)}%`
                      : "0%"}
                  </td>
                </tr>
                <tr>
                  <td>Waiting Lounge Orders</td>
                  <td>{analytics.waitingCount}</td>
                  <td>
                    <strong>{formatCurrency(analytics.waitingSales)}</strong>
                  </td>
                  <td>
                    {analytics.totalRevenue > 0
                      ? `${((analytics.waitingSales / analytics.totalRevenue) * 100).toFixed(1)}%`
                      : "0%"}
                  </td>
                </tr>
                <tr>
                  <td>Takeaway &amp; Parcel Batches</td>
                  <td>{analytics.takeawayCount}</td>
                  <td>
                    <strong>{formatCurrency(analytics.takeawaySales)}</strong>
                  </td>
                  <td>
                    {analytics.totalRevenue > 0
                      ? `${((analytics.takeawaySales / analytics.totalRevenue) * 100).toFixed(1)}%`
                      : "0%"}
                  </td>
                </tr>
                <tr>
                  <td>POS Bakery Counter Billing</td>
                  <td>{analytics.posCount}</td>
                  <td>
                    <strong>{formatCurrency(analytics.posSales)}</strong>
                  </td>
                  <td>
                    {analytics.totalRevenue > 0
                      ? `${((analytics.posSales / analytics.totalRevenue) * 100).toFixed(1)}%`
                      : "0%"}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 2: BEST & LEAST SELLING PRODUCTS */}
      {activeTab === "products" && (
        <section className="reports-panel">
          <div className="reports-panel-top">
            <h2>Product Sales Ranking</h2>
            <button
              type="button"
              className="reports-btn"
              onClick={exportProductsCsv}
            >
              <Download size={14} /> Export CSV
            </button>
          </div>

          <div className="reports-split-grid">
            <div className="reports-table-wrap">
              <h3 style={{ margin: "0 0 8px", fontSize: "0.96rem" }}>
                <BarChart3 size={15} /> Top 15 Best Selling Items
              </h3>
              <table className="reports-table" style={{ minWidth: "460px" }}>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Online</th>
                    <th>POS</th>
                    <th>Total Sold</th>
                    <th>Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.allProductsRanked.slice(0, 15).map((row) => (
                    <tr key={`top-${row.id}`}>
                      <td>
                        <strong>{row.name}</strong>
                        <div style={{ fontSize: "0.75rem", color: "#78716c" }}>
                          {formatCategoryName(
                            row.category,
                            settings.customCategories,
                          )}
                        </div>
                      </td>
                      <td>{row.onlineQty}</td>
                      <td>{row.posQty}</td>
                      <td>
                        <strong>{row.totalQty}</strong>
                      </td>
                      <td>{formatCurrency(row.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="reports-table-wrap">
              <h3 style={{ margin: "0 0 8px", fontSize: "0.96rem" }}>
                Slowest / Least Selling Items (Bottom 15)
              </h3>
              <table className="reports-table" style={{ minWidth: "460px" }}>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Category</th>
                    <th>Units Sold</th>
                    <th>Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.leastSellingProducts.map((row) => (
                    <tr key={`low-${row.id}`}>
                      <td>
                        <strong>{row.name}</strong>
                      </td>
                      <td>
                        {formatCategoryName(
                          row.category,
                          settings.customCategories,
                        )}
                      </td>
                      <td>{row.totalQty}</td>
                      <td>{formatCurrency(row.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: CANCELLATIONS & REFUNDS */}
      {activeTab === "cancellations" && (
        <section className="reports-panel">
          <div className="reports-panel-top">
            <h2>
              Item Cancellations ({analytics.cancelledItemRows.length}) &amp;
              Refunds ({analytics.windowRefunds.length})
            </h2>
            <button
              type="button"
              className="reports-btn"
              onClick={exportCancellationsCsv}
            >
              <Download size={14} /> Export Cancellations CSV
            </button>
          </div>

          <p style={{ margin: 0, color: "#57534e", fontSize: "0.88rem" }}>
            Full cancelled orders in window:{" "}
            <strong>{analytics.cancelledOrdersCount}</strong> (
            {formatCurrency(analytics.cancelledOrdersValue)}) · Completed manual
            refunds in window:{" "}
            <strong>{formatCurrency(analytics.completedRefundsValue)}</strong>
          </p>

          <div className="reports-table-wrap">
            <table className="reports-table">
              <thead>
                <tr>
                  <th>Order ID</th>
                  <th>Item</th>
                  <th>Qty</th>
                  <th>Amount</th>
                  <th>Reason</th>
                  <th>Staff</th>
                  <th>Refund Status</th>
                </tr>
              </thead>
              <tbody>
                {analytics.cancelledItemRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ color: "#57534e" }}>
                      No item-level cancellations recorded yet.
                    </td>
                  </tr>
                ) : (
                  analytics.cancelledItemRows.map((row, idx) => (
                    <tr key={`${row.orderId}-${idx}`}>
                      <td>
                        <strong>{row.orderId}</strong>
                      </td>
                      <td>{row.itemName}</td>
                      <td>{row.qty}</td>
                      <td>{formatCurrency(row.amount)}</td>
                      <td>{row.reason}</td>
                      <td>{row.staffUid}</td>
                      <td>{row.refundStatus}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 4: INVENTORY & SHRINKAGE */}
      {activeTab === "inventory" && (
        <section className="reports-panel">
          <div className="reports-panel-top">
            <h2>Shared Inventory &amp; Shrinkage Report</h2>
          </div>

          <div className="reports-kpi-grid">
            <div className="reports-kpi-card">
              <span>Tracked SKUs</span>
              <strong>{reportSummary.trackedCount}</strong>
              <small>{reportSummary.untrackedCount} untracked</small>
            </div>
            <div className="reports-kpi-card">
              <span>Out of Stock / Low Stock</span>
              <strong>
                {reportSummary.outOfStockCount} / {reportSummary.lowStockCount}
              </strong>
              <small>Across online + POS</small>
            </div>
            <div className="reports-kpi-card">
              <span>Retail Valuation</span>
              <strong>
                {formatCurrency(reportSummary.estimatedStockRetailValue)}
              </strong>
              <small>{reportSummary.totalUnitsOnHand} units on hand</small>
            </div>
            <div className="reports-kpi-card">
              <span>Damaged / Expired (Window)</span>
              <strong>{analytics.shrinkageLogs.length}</strong>
              <small>Write-off entries logged</small>
            </div>
          </div>

          <div className="reports-table-wrap">
            <table className="reports-table">
              <thead>
                <tr>
                  <th>Date &amp; Time</th>
                  <th>Item</th>
                  <th>Loss Type</th>
                  <th>Quantity Lost</th>
                  <th>Current Remaining</th>
                  <th>Logged By</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {analytics.shrinkageLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ color: "#57534e" }}>
                      No damaged or expired write-offs recorded in{" "}
                      {activeWindow.label}.
                    </td>
                  </tr>
                ) : (
                  analytics.shrinkageLogs.map((log) => (
                    <tr key={log.id}>
                      <td>{new Date(log.createdAt).toLocaleString()}</td>
                      <td>
                        <strong>{log.itemName}</strong>
                      </td>
                      <td>{log.movementType.toUpperCase()}</td>
                      <td style={{ color: "#b91c1c", fontWeight: 700 }}>
                        {log.delta}
                      </td>
                      <td>
                        {inventoryMap.get(log.menuItemId)?.stockQuantity ??
                          log.newStock}
                      </td>
                      <td>{log.actorEmail || log.actorUid}</td>
                      <td>{log.notes || "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 5: STAFF ACTIVITY */}
      {activeTab === "staff" && (
        <section className="reports-panel">
          <div className="reports-panel-top">
            <h2>Staff &amp; Cashier Operational Audit</h2>
            <button
              type="button"
              className="reports-btn"
              onClick={exportStaffCsv}
            >
              <Download size={14} /> Export Staff CSV
            </button>
          </div>

          <div className="reports-table-wrap">
            <table className="reports-table">
              <thead>
                <tr>
                  <th>Staff / Cashier</th>
                  <th>Verified Online Payments</th>
                  <th>Online Verified Amount</th>
                  <th>POS Bills Processed</th>
                  <th>POS Sales Total</th>
                  <th>Items Marked Unavailable</th>
                  <th>Cash Drawer Closings</th>
                </tr>
              </thead>
              <tbody>
                {analytics.staffRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ color: "#57534e" }}>
                      No verified staff or POS activity recorded in this window.
                    </td>
                  </tr>
                ) : (
                  analytics.staffRows.map((row) => (
                    <tr key={row.actor}>
                      <td>
                        <strong>{row.actor}</strong>
                      </td>
                      <td>{row.verifiedPaymentsCount}</td>
                      <td>{formatCurrency(row.verifiedPaymentsTotal)}</td>
                      <td>{row.posBillsCount}</td>
                      <td>{formatCurrency(row.posBillsTotal)}</td>
                      <td>{row.itemCancellationsCount}</td>
                      <td>{row.drawerClosingsCount}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
