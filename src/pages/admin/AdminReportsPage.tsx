import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Ban,
  BarChart3,
  BedDouble,
  Boxes,
  CreditCard,
  Download,
  Printer,
  ReceiptText,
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

type ReportTab = "sales" | "products" | "cancellations" | "inventory" | "staff" | "lodge";

function extractLodgeName(roomServiceName?: string): string {
  const raw = roomServiceName?.trim();
  if (!raw) return "Partner Lodge";
  const idx = raw.indexOf(" - ");
  return idx > 0 ? raw.slice(0, idx).trim() : raw;
}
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
    let roomServiceSales = 0;
    let roomServiceCount = 0;

    const lodgeMap = new Map<
      string,
      {
        lodgeName: string;
        totalOrders: number;
        paidOrders: number;
        paidTotal: number;
        pendingOrders: number;
        pendingTotal: number;
        cancelledOrders: number;
        dispatchedOrders: number;
      }
    >();

    function getLodgeEntry(lodgeName: string) {
      const existing = lodgeMap.get(lodgeName);
      if (existing) return existing;
      const created = {
        lodgeName,
        totalOrders: 0,
        paidOrders: 0,
        paidTotal: 0,
        pendingOrders: 0,
        pendingTotal: 0,
        cancelledOrders: 0,
        dispatchedOrders: 0,
      };
      lodgeMap.set(lodgeName, created);
      return created;
    }

    let posSales = 0;
    let posDiscounts = 0;
    let posTax = 0;
    let posCount = 0;
    let directPosSales = 0;
    let directPosCount = 0;

    // Daily trend series for interactive Sales graphs
    const dailyMap = new Map<
      string,
      { dateKey: string; online: number; pos: number; count: number }
    >();

    function recordDailyPoint(
      iso: string | undefined,
      source: "online" | "pos",
      amount: number,
    ) {
      if (!iso) return;
      const d = new Date(iso);
      const dateKey = Number.isNaN(d.getTime())
        ? iso.slice(0, 10)
        : getLocalDateStr(d);
      const prev = dailyMap.get(dateKey) ?? {
        dateKey,
        online: 0,
        pos: 0,
        count: 0,
      };
      if (source === "online") {
        prev.online += amount;
      } else {
        prev.pos += amount;
      }
      prev.count += 1;
      dailyMap.set(dateKey, prev);
    }

    // Admin-configured + historically used custom external sales channels (e.g., Zomato, Swiggy)
    const customChannelMap = new Map<
      string,
      {
        channelName: string;
        ordersCount: number;
        revenue: number;
        isConfigured: boolean;
      }
    >();

    for (const configured of settings.customOrderChannels ?? []) {
      const cleaned = configured.trim();
      if (!cleaned) continue;
      customChannelMap.set(cleaned.toLowerCase(), {
        channelName: cleaned,
        ordersCount: 0,
        revenue: 0,
        isConfigured: true,
      });
    }

    function recordCustomChannelSale(rawChannel: string | undefined, amount: number) {
      const cleaned = rawChannel?.trim();
      if (!cleaned || cleaned.toLowerCase() === "direct counter") {
        return false;
      }
      const key = cleaned.toLowerCase();
      const existing = customChannelMap.get(key);
      if (existing) {
        existing.ordersCount += 1;
        existing.revenue += amount;
      } else {
        customChannelMap.set(key, {
          channelName: cleaned,
          ordersCount: 1,
          revenue: amount,
          isConfigured: false,
        });
      }
      return true;
    }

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

        if (order.type === "room-service") {
          const lodgeRow = getLodgeEntry(extractLodgeName(order.roomServiceName));
          lodgeRow.totalOrders += 1;
          if (order.status === "cancelled") {
            lodgeRow.cancelledOrders += 1;
          } else if (order.paymentStatus === "paid") {
            lodgeRow.paidOrders += 1;
            lodgeRow.paidTotal += order.collectedAmount ?? order.totalAmount;
          } else {
            lodgeRow.pendingOrders += 1;
            lodgeRow.pendingTotal += order.totalAmount;
          }
          if (order.roomDeliveryStatus === "dispatched" || order.roomDeliveryStatus === "delivered") {
            lodgeRow.dispatchedOrders += 1;
          }
        }

        if (order.status === "cancelled") {
          cancelledOrdersCount += 1;
          cancelledOrdersValue += order.originalTotalAmount ?? order.totalAmount;
        } else if (order.paymentStatus === "paid") {
          const collected = order.collectedAmount ?? order.totalAmount;
          onlineSales += collected;
          onlineTax += order.taxAmount;
          onlineCount += 1;
          recordDailyPoint(order.createdAt, "online", collected);

          const countedCustomOnline = recordCustomChannelSale(
            order.salesChannel,
            collected,
          );
          if (!countedCustomOnline) {
            if (order.type === "dine-in") {
              dineInSales += collected;
              dineInCount += 1;
            } else if (order.type === "waiting-lounge") {
              waitingSales += collected;
              waitingCount += 1;
            } else if (order.type === "room-service") {
              roomServiceSales += collected;
              roomServiceCount += 1;
            } else {
              takeawaySales += collected;
              takeawayCount += 1;
            }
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
        recordDailyPoint(tx.createdAt, "pos", tx.totalAmount);
        if (!recordCustomChannelSale(tx.salesChannel, tx.totalAmount)) {
          directPosSales += tx.totalAmount;
          directPosCount += 1;
        }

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
      directPosSales: Math.round(directPosSales * 100) / 100,
      directPosCount,
      customChannelRows: Array.from(customChannelMap.values())
        .map((row) => ({
          ...row,
          revenue: Math.round(row.revenue * 100) / 100,
        }))
        .sort((a, b) => b.revenue - a.revenue || a.channelName.localeCompare(b.channelName)),
      totalBillsCount,
      averageTicket,
      dineInSales: Math.round(dineInSales * 100) / 100,
      dineInCount,
      waitingSales: Math.round(waitingSales * 100) / 100,
      waitingCount,
      takeawaySales: Math.round(takeawaySales * 100) / 100,
      takeawayCount,
      roomServiceSales: Math.round(roomServiceSales * 100) / 100,
      roomServiceCount,
      lodgeRows: Array.from(lodgeMap.values()).sort(
        (a, b) =>
          b.paidTotal + b.pendingTotal - (a.paidTotal + a.pendingTotal),
      ),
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
      dailySeries: Array.from(dailyMap.values())
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
        .slice(-14)
        .map((pt) => {
          const total = Math.round((pt.online + pt.pos) * 100) / 100;
          const shortLabel = pt.dateKey.slice(5);
          return {
            dateKey: pt.dateKey,
            label: shortLabel,
            online: Math.round(pt.online * 100) / 100,
            pos: Math.round(pt.pos * 100) / 100,
            total,
            count: pt.count,
          };
        }),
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
    settings.customOrderChannels,
  ]);

  function exportSalesCsv() {
    const channelHeaders = analytics.customChannelRows.map(
      (row) => `${row.channelName} Sales`,
    );
    const channelValues = analytics.customChannelRows.map((row) =>
      row.revenue.toFixed(2),
    );
    downloadCsv(`smart-cafe-sales-summary-${todayStr}.csv`, [
      ["Window", "Channel Filter", "Total Revenue", "Net Revenue", "Tax Collected", "Counter Discounts", "Completed Refunds", "Online Sales", "Direct Counter Sales", ...channelHeaders, "Online Orders", "Counter Receipts", "Avg Bill"],
      [
        activeWindow.label,
        channelFilter,
        analytics.totalRevenue.toFixed(2),
        analytics.netRevenue.toFixed(2),
        analytics.totalTax.toFixed(2),
        analytics.posDiscounts.toFixed(2),
        analytics.completedRefundsValue.toFixed(2),
        analytics.onlineSales.toFixed(2),
        analytics.directPosSales.toFixed(2),
        ...channelValues,
        String(analytics.onlineCount),
        String(analytics.posCount),
        analytics.averageTicket.toFixed(2),
      ],
    ]);
  }

  function exportProductsCsv() {
    const rows: string[][] = [
      ["Product ID", "Name", "Category", "Unit Price", "Online Qty", "Counter Qty", "Total Units Sold", "Gross Revenue"],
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
      ["Staff / Cashier", "Verified Online Payments", "Verified Online Total", "Counter Bills", "Counter Total", "Item Cancellations", "Drawer Closings"],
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

  function exportLodgeCsv() {
    const rows: string[][] = [
      ["Partner Lodge", "Total Room Orders", "Paid Orders", "Paid Sales", "Pending Settlement Orders", "Pending Amount", "Dispatched", "Cancelled"],
    ];
    for (const l of analytics.lodgeRows) {
      rows.push([
        l.lodgeName,
        String(l.totalOrders),
        String(l.paidOrders),
        l.paidTotal.toFixed(2),
        String(l.pendingOrders),
        l.pendingTotal.toFixed(2),
        String(l.dispatchedOrders),
        String(l.cancelledOrders),
      ]);
    }
    downloadCsv(`aroma-partner-lodge-settlement-${todayStr}.csv`, rows);
  }

  return (
    <div className="admin-reports-page">
      <div className="admin-reports-header">
        <div>
          <h1>Business Reports &amp; Analytics</h1>
          <p>
            Unified reporting across Online Orders, Counter Billing,
            Shared Inventory, Refunds &amp; Staff Operations. Active window:{" "}
            <strong>{activeWindow.label}</strong>
          </p>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
          <Link to="/admin/billing" className="reports-btn" style={{ textDecoration: "none" }}>
            <ReceiptText size={15} />
            Counter Billing
          </Link>
          <Link to="/admin/payments" className="reports-btn" style={{ textDecoration: "none" }}>
            <CreditCard size={15} />
            Payments &amp; Drawer
          </Link>
          <Link to="/admin/staff" className="reports-btn" style={{ textDecoration: "none" }}>
            <UserCheck size={15} />
            Staff Activity
          </Link>
          <button type="button" className="reports-btn" onClick={() => window.print()}>
            <Printer size={15} />
            Print
          </button>
          <button type="button" className="reports-btn" onClick={exportSalesCsv}>
            <Download size={15} />
            Export Sales CSV
          </button>
        </div>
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
          <option value="all">All Channels (Online + Counter)</option>
          <option value="online">Online Ordering Only</option>
          <option value="pos">Counter Billing Only</option>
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
          <span>Online vs Counter Billing</span>
          <strong>
            {formatCurrency(analytics.onlineSales)} /{" "}
            {formatCurrency(analytics.posSales)}
          </strong>
          <small>
            {analytics.onlineCount} online · {analytics.posCount} counter receipts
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

        <button
          type="button"
          className={`reports-tab ${activeTab === "lodge" ? "active" : ""}`}
          onClick={() => setActiveTab("lodge")}
        >
          <BedDouble size={15} />
          Partner Lodges ({analytics.lodgeRows.length})
        </button>
      </nav>

      {/* TAB 1: SALES & CHANNELS */}
      {activeTab === "sales" && (
        <section className="reports-panel">
          <div className="reports-panel-top">
            <h2>Sales Graphs &amp; Channel Breakdown ({activeWindow.label})</h2>
            <button type="button" className="reports-btn" onClick={exportSalesCsv}>
              <Download size={14} /> Export CSV
            </button>
          </div>

          {(() => {
            const maxDayTotal = Math.max(
              1,
              ...analytics.dailySeries.map((d) => d.total),
            );
            const channelSlices = [
              {
                label: "Dine-In",
                value: analytics.dineInSales,
                color: "#6b1028",
              },
              {
                label: "Takeaway",
                value: analytics.takeawaySales,
                color: "#d97706",
              },
              {
                label: "Wait Lounge",
                value: analytics.waitingSales,
                color: "#2563eb",
              },
              {
                label: "Room Service",
                value: analytics.roomServiceSales,
                color: "#7c3aed",
              },
              {
                label: "Direct Counter",
                value: analytics.directPosSales,
                color: "#0f766e",
              },
              ...analytics.customChannelRows.map((ch, idx) => ({
                label: ch.channelName,
                value: ch.revenue,
                color: ["#db2777", "#ea580c", "#0891b2", "#4f46e5"][idx % 4],
              })),
            ].filter((s) => s.value > 0);

            const sliceTotal = Math.max(
              1,
              channelSlices.reduce((s, c) => s + c.value, 0),
            );
            const circumference = 2 * Math.PI * 56;
            let cumulativeOffset = 0;

            return (
              <div className="reports-charts-grid">
                <div className="reports-chart-card">
                  <div className="reports-chart-head">
                    <h3>Daily Sales Trend (Online vs Counter)</h3>
                    <div className="reports-legend">
                      <span className="reports-legend-item">
                        <span
                          className="reports-legend-dot"
                          style={{ background: "#0f766e" }}
                        />
                        Online ({formatCurrency(analytics.onlineSales)})
                      </span>
                      <span className="reports-legend-item">
                        <span
                          className="reports-legend-dot"
                          style={{ background: "#6b1028" }}
                        />
                        Counter ({formatCurrency(analytics.posSales)})
                      </span>
                    </div>
                  </div>

                  {analytics.dailySeries.length === 0 ? (
                    <p style={{ margin: 0, color: "#64748b", fontSize: "0.86rem" }}>
                      No completed sales recorded inside {activeWindow.label} yet.
                    </p>
                  ) : (
                    <div className="reports-bar-chart">
                      {analytics.dailySeries.map((day) => {
                        const onlinePct = (day.online / maxDayTotal) * 100;
                        const posPct = (day.pos / maxDayTotal) * 100;
                        return (
                          <div
                            key={day.dateKey}
                            className="reports-bar-col"
                            title={`${day.dateKey} | Online: ${formatCurrency(
                              day.online,
                            )} | Counter: ${formatCurrency(day.pos)} | Total: ${formatCurrency(
                              day.total,
                            )} (${day.count} bills)`}
                          >
                            <span className="reports-bar-value">
                              ₹{Math.round(day.total)}
                            </span>
                            <div className="reports-bar-stack">
                              <div
                                className="reports-bar-seg-online"
                                style={{ height: `${onlinePct}%` }}
                              />
                              <div
                                className="reports-bar-seg-pos"
                                style={{ height: `${posPct}%` }}
                              />
                            </div>
                            <span className="reports-bar-label">{day.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="reports-chart-card">
                  <div className="reports-chart-head">
                    <h3>Revenue Mix by Channel</h3>
                  </div>

                  {channelSlices.length === 0 ? (
                    <p style={{ margin: 0, color: "#64748b", fontSize: "0.86rem" }}>
                      Channel distribution appears once paid orders or counter bills are recorded.
                    </p>
                  ) : (
                    <div className="reports-donut-layout">
                      <div className="reports-donut-wrap">
                        <svg viewBox="0 0 140 140" width="156" height="156">
                          <circle
                            cx="70"
                            cy="70"
                            r="56"
                            fill="none"
                            stroke="#e2e8f0"
                            strokeWidth="20"
                          />
                          {channelSlices.map((slice) => {
                            const frac = slice.value / sliceTotal;
                            const dash = frac * circumference;
                            const strokeDashoffset = -cumulativeOffset;
                            cumulativeOffset += dash;
                            return (
                              <circle
                                key={slice.label}
                                cx="70"
                                cy="70"
                                r="56"
                                fill="none"
                                stroke={slice.color}
                                strokeWidth="20"
                                strokeDasharray={`${dash} ${circumference}`}
                                strokeDashoffset={strokeDashoffset}
                                transform="rotate(-90 70 70)"
                              />
                            );
                          })}
                        </svg>
                        <div className="reports-donut-center">
                          <small>Gross</small>
                          <strong>{formatCurrency(analytics.totalRevenue)}</strong>
                        </div>
                      </div>

                      <div className="reports-hbar-list">
                        {channelSlices.map((slice) => {
                          const pct = Math.round((slice.value / sliceTotal) * 100);
                          return (
                            <div key={slice.label} className="reports-hbar-row">
                              <div className="reports-hbar-meta">
                                <strong>{slice.label}</strong>
                                <span>
                                  {formatCurrency(slice.value)} ({pct}%)
                                </span>
                              </div>
                              <div className="reports-hbar-track">
                                <div
                                  className="reports-hbar-fill"
                                  style={{
                                    width: `${Math.max(4, pct)}%`,
                                    background: slice.color,
                                  }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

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
                  <td>Partner Lodge Room Service</td>
                  <td>{analytics.roomServiceCount}</td>
                  <td>
                    <strong>{formatCurrency(analytics.roomServiceSales)}</strong>
                  </td>
                  <td>
                    {analytics.totalRevenue > 0
                      ? `${((analytics.roomServiceSales / analytics.totalRevenue) * 100).toFixed(1)}%`
                      : "0%"}
                  </td>
                </tr>
                <tr>
                  <td>Counter Direct Billing</td>
                  <td>{analytics.directPosCount}</td>
                  <td>
                    <strong>{formatCurrency(analytics.directPosSales)}</strong>
                  </td>
                  <td>
                    {analytics.totalRevenue > 0
                      ? `${((analytics.directPosSales / analytics.totalRevenue) * 100).toFixed(1)}%`
                      : "0%"}
                  </td>
                </tr>
                {analytics.customChannelRows.map((ch) => (
                  <tr key={ch.channelName}>
                    <td>
                      <strong>{ch.channelName}</strong>{" "}
                      <span
                        style={{
                          marginLeft: "6px",
                          padding: "2px 7px",
                          borderRadius: "999px",
                          background: "#fdf2f4",
                          color: "#6b1028",
                          fontSize: "0.72rem",
                          fontWeight: 700,
                        }}
                      >
                        {ch.isConfigured ? "Custom Channel" : "Historical"}
                      </span>
                    </td>
                    <td>{ch.ordersCount}</td>
                    <td>
                      <strong>{formatCurrency(ch.revenue)}</strong>
                    </td>
                    <td>
                      {analytics.totalRevenue > 0
                        ? `${((ch.revenue / analytics.totalRevenue) * 100).toFixed(1)}%`
                        : "0%"}
                    </td>
                  </tr>
                ))}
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

          {analytics.allProductsRanked.some((p) => p.totalQty > 0) && (
            <div className="reports-chart-card">
              <div className="reports-chart-head">
                <h3>Top Selling Products Chart (Units &amp; Revenue)</h3>
              </div>
              <div className="reports-hbar-list">
                {(() => {
                  const topItems = analytics.allProductsRanked
                    .filter((p) => p.totalQty > 0)
                    .slice(0, 8);
                  const maxQty = Math.max(1, ...topItems.map((t) => t.totalQty));
                  return topItems.map((item, idx) => {
                    const pct = Math.round((item.totalQty / maxQty) * 100);
                    return (
                      <div key={`chart-prod-${item.id}`} className="reports-hbar-row">
                        <div className="reports-hbar-meta">
                          <strong>
                            {idx + 1}. {item.name}
                          </strong>
                          <span>
                            {item.totalQty} sold · {formatCurrency(item.revenue)}
                          </span>
                        </div>
                        <div className="reports-hbar-track">
                          <div
                            className="reports-hbar-fill"
                            style={{
                              width: `${Math.max(4, pct)}%`,
                              background: idx < 3 ? "#6b1028" : "#0f766e",
                            }}
                          />
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          )}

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
                    <th>Counter</th>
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
              <small>Across online + counter</small>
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
                  <th>Counter Bills Processed</th>
                  <th>Counter Sales Total</th>
                  <th>Items Marked Unavailable</th>
                  <th>Cash Drawer Closings</th>
                </tr>
              </thead>
              <tbody>
                {analytics.staffRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ color: "#57534e" }}>
                      No verified staff or billing activity recorded in this window.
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

      {/* TAB 6: PARTNER LODGE SETTLEMENT */}
      {activeTab === "lodge" && (
        <section className="reports-panel">
          <div className="reports-panel-top">
            <div>
              <h2>Partner Lodge Room Service Settlement ({activeWindow.label})</h2>
              <p style={{ margin: "4px 0 0", color: "#57534e", fontSize: "0.86rem" }}>
                Track paid vs pending settlement totals grouped by Partner Lodge for monthly reconciliation.
              </p>
            </div>
            <button
              type="button"
              className="reports-btn"
              onClick={exportLodgeCsv}
            >
              <Download size={14} /> Export Lodge CSV
            </button>
          </div>

          <div className="reports-table-wrap">
            <table className="reports-table">
              <thead>
                <tr>
                  <th>Partner Lodge</th>
                  <th>Total Orders</th>
                  <th>Paid Orders</th>
                  <th>Paid Revenue</th>
                  <th>Pending Settlement</th>
                  <th>Pending Amount</th>
                  <th>Dispatched</th>
                  <th>Cancelled</th>
                </tr>
              </thead>
              <tbody>
                {analytics.lodgeRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ color: "#57534e" }}>
                      No Partner Lodge room service orders recorded in {activeWindow.label}.
                    </td>
                  </tr>
                ) : (
                  analytics.lodgeRows.map((row) => (
                    <tr key={row.lodgeName}>
                      <td>
                        <strong>{row.lodgeName}</strong>
                      </td>
                      <td>{row.totalOrders}</td>
                      <td>{row.paidOrders}</td>
                      <td style={{ color: "#15803d", fontWeight: 700 }}>
                        {formatCurrency(row.paidTotal)}
                      </td>
                      <td>{row.pendingOrders}</td>
                      <td style={{ color: row.pendingTotal > 0 ? "#b45309" : undefined, fontWeight: 700 }}>
                        {formatCurrency(row.pendingTotal)}
                      </td>
                      <td>{row.dispatchedOrders}</td>
                      <td>{row.cancelledOrders}</td>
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
