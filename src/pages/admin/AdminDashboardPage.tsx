import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Check,
  ChefHat,
  Copy,
  CreditCard,
  PackageX,
  QrCode,
  ReceiptText,
  RotateCcw,
  ShoppingBag,
  TrendingUp,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { useOrder } from "../../context/OrderContext";
import { useMenu } from "../../context/MenuContext";
import { useInventory } from "../../context/InventoryContext";
import { usePos } from "../../context/PosContext";
import { useTable } from "../../context/TableContext";
import { useQueue } from "../../context/QueueContext";
import { useReservation } from "../../context/ReservationContext";
import { useGaming } from "../../context/GamingContext";
import { useSettings } from "../../context/SettingsContext";
import TakeawayQrCard from "../../components/orders/TakeawayQrCard";
import { formatCurrency } from "../../utils/formatCurrency";
import { orderRequiresKitchen } from "../../utils/kitchenItems";

import "./AdminDashboardPage.css";

type Period = "today" | "yesterday" | "week" | "month" | "year" | "custom";

interface DateRange {
  start: Date;
  endExclusive: Date;
  label: string;
}

interface RevenueBucket {
  label: string;
  start: Date;
  endExclusive: Date;
  revenue: number;
}

interface BestSellerRow {
  key: string;
  name: string;
  quantity: number;
  revenue: number;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function localDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateInput(value: string): Date | null {
  if (!value) return null;

  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;

  const date = new Date(year, month - 1, day);
  return localDateString(date) === value ? date : null;
}

function getDateRange(
  period: Period,
  customStart: string,
  customEnd: string,
): DateRange {
  const today = startOfDay(new Date());

  if (period === "today") {
    return {
      start: today,
      endExclusive: addDays(today, 1),
      label: "Today",
    };
  }

  if (period === "yesterday") {
    return {
      start: addDays(today, -1),
      endExclusive: today,
      label: "Yesterday",
    };
  }

  if (period === "week") {
    const start = addDays(today, -((today.getDay() + 6) % 7));
    return {
      start,
      endExclusive: addDays(start, 7),
      label: "This Week",
    };
  }

  if (period === "month") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return {
      start,
      endExclusive: new Date(today.getFullYear(), today.getMonth() + 1, 1),
      label: "This Month",
    };
  }

  if (period === "year") {
    const start = new Date(today.getFullYear(), 0, 1);
    return {
      start,
      endExclusive: new Date(today.getFullYear() + 1, 0, 1),
      label: "This Year",
    };
  }

  const parsedStart = parseDateInput(customStart);
  const parsedEnd = parseDateInput(customEnd);

  if (
    !parsedStart ||
    !parsedEnd ||
    parsedStart.getTime() > parsedEnd.getTime()
  ) {
    return {
      start: today,
      endExclusive: addDays(today, 1),
      label: "Custom Range — choose valid dates",
    };
  }

  return {
    start: parsedStart,
    endExclusive: addDays(parsedEnd, 1),
    label: `${parsedStart.toLocaleDateString("en-IN")} – ${parsedEnd.toLocaleDateString("en-IN")}`,
  };
}

function isInsideRange(dateValue: string, range: DateRange): boolean {
  const timestamp = new Date(dateValue).getTime();

  return (
    Number.isFinite(timestamp) &&
    timestamp >= range.start.getTime() &&
    timestamp < range.endExclusive.getTime()
  );
}

function getPreviousRange(range: DateRange): DateRange {
  const duration = range.endExclusive.getTime() - range.start.getTime();
  return {
    start: new Date(range.start.getTime() - duration),
    endExclusive: range.start,
    label: "Previous equivalent period",
  };
}

function formatPercentageChange(current: number, previous: number): string {
  if (previous === 0) {
    return current === 0 ? "0%" : "No previous baseline";
  }

  const percentage = ((current - previous) / previous) * 100;
  const sign = percentage > 0 ? "+" : "";
  return `${sign}${percentage.toFixed(1)}%`;
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function KpiCard({
  label,
  value,
  detail,
  to,
  tone = "neutral",
}: {
  label: string;
  value: string | number;
  detail: string;
  to?: string;
  tone?: "neutral" | "brand" | "success" | "warn" | "danger";
}) {
  const cardBody = (
    <article className={`dashboard-stat-card tone-${tone}`}>
      <div className="dashboard-stat-top">
        <p className="dashboard-stat-label">{label}</p>
        {to && <ArrowUpRight size={15} className="dashboard-stat-arrow" />}
      </div>
      <h2 className="dashboard-stat-value">{value}</h2>
      <p className="dashboard-stat-detail">{detail}</p>
    </article>
  );

  if (to) {
    return (
      <Link to={to} className="dashboard-stat-link">
        {cardBody}
      </Link>
    );
  }

  return cardBody;
}

export default function AdminDashboardPage() {
  const { orders } = useOrder();
  const { menuItems, getItemById } = useMenu();
  const { lowStockItems, outOfStockItems } = useInventory();
  const { posTransactions } = usePos();
  const { tables } = useTable();
  const { queue } = useQueue();
  const { reservations } = useReservation();
  const { sessions } = useGaming();
  const { settings } = useSettings();

  const today = localDateString(new Date());

  const [period, setPeriod] = useState<Period>("today");
  const [customStart, setCustomStart] = useState(today);
  const [customEnd, setCustomEnd] = useState(today);
  const [copiedTableId, setCopiedTableId] = useState<string | null>(null);

  const handleCopyTableQr = async (tableId: string, qrToken: string) => {
    const qrUrl = `${window.location.origin}/?table=${encodeURIComponent(qrToken)}`;
    try {
      await navigator.clipboard.writeText(qrUrl);
      setCopiedTableId(tableId);
      window.setTimeout(() => setCopiedTableId(null), 2000);
    } catch {
      setCopiedTableId(null);
    }
  };

  const dateRange = useMemo(
    () => getDateRange(period, customStart, customEnd),
    [period, customStart, customEnd],
  );

  const previousRange = useMemo(
    () => getPreviousRange(dateRange),
    [dateRange],
  );

  const metrics = useMemo(() => {
    const rangeOrders = orders.filter((order) =>
      isInsideRange(order.createdAt, dateRange),
    );

    let onlineSales = 0;
    let upiCollections = 0;
    let cashCounterCollections = 0;
    let paidUnits = 0;
    let pendingAmount = 0;
    let refundedAmount = 0;
    let refundedCount = 0;
    let cancelledOrdersInRange = 0;
    let cancelledBatchesInRange = 0;

    const productSalesMap = new Map<string, BestSellerRow>();

    for (const order of rangeOrders) {
      if (order.status === "cancelled") {
        cancelledOrdersInRange += 1;
      } else {
        if (order.paymentStatus === "paid") {
          const collected = order.collectedAmount ?? order.totalAmount;
          onlineSales += collected;
          paidUnits += 1;
          if (order.isSplitPayment && (order.paymentRecords ?? []).length > 0) {
            for (const rec of order.paymentRecords ?? []) {
              if (rec.method === "upi") upiCollections += rec.amountReceived;
              else cashCounterCollections += rec.amountReceived;
            }
          } else if (order.paymentMethod === "upi") {
            upiCollections += collected;
          } else {
            cashCounterCollections += collected;
          }
        } else if (order.paymentStatus === "pending") {
          pendingAmount += order.totalAmount;
        } else if (order.paymentStatus === "refunded") {
          refundedAmount += order.totalAmount;
          refundedCount += 1;
        }

        // Accumulate original items for Best Sellers
        for (const item of order.items) {
          const prev = productSalesMap.get(item.menuItemId) ?? {
            key: item.menuItemId,
            name: item.name,
            quantity: 0,
            revenue: 0,
          };
          prev.quantity += item.quantity;
          prev.revenue += item.unitPrice * item.quantity;
          productSalesMap.set(item.menuItemId, prev);
        }
      }

      for (const batch of order.additionalBatches ?? []) {
        if (batch.status === "cancelled") {
          cancelledBatchesInRange += 1;
          continue;
        }
        if (order.status === "cancelled") continue;

        if (batch.paymentStatus === "paid") {
          const batchCollected = batch.collectedAmount ?? batch.totalAmount;
          onlineSales += batchCollected;
          if (batch.paymentMethod === "upi") {
            upiCollections += batchCollected;
          } else {
            cashCounterCollections += batchCollected;
          }
        } else if (batch.paymentStatus === "pending") {
          pendingAmount += batch.totalAmount;
        } else if (batch.paymentStatus === "refunded") {
          refundedAmount += batch.totalAmount;
          refundedCount += 1;
        }

        for (const item of batch.items) {
          const prev = productSalesMap.get(item.menuItemId) ?? {
            key: item.menuItemId,
            name: item.name,
            quantity: 0,
            revenue: 0,
          };
          prev.quantity += item.quantity;
          prev.revenue += item.unitPrice * item.quantity;
          productSalesMap.set(item.menuItemId, prev);
        }
      }
    }

    const rangePosTransactions = posTransactions.filter(
      (tx) => tx.status === "completed" && isInsideRange(tx.createdAt, dateRange),
    );

    let posSales = 0;
    for (const tx of rangePosTransactions) {
      posSales += tx.totalAmount;
      upiCollections += tx.upiReceived;
      cashCounterCollections += tx.cashReceived;
      paidUnits += 1;

      for (const item of tx.items) {
        const prev = productSalesMap.get(item.menuItemId) ?? {
          key: item.menuItemId,
          name: item.name,
          quantity: 0,
          revenue: 0,
        };
        prev.quantity += item.quantity;
        prev.revenue += item.unitPrice * item.quantity;
        productSalesMap.set(item.menuItemId, prev);
      }
    }

    const totalSales = onlineSales + posSales;

    const nonCancelledInRange = rangeOrders.filter(
      (order) => order.status !== "cancelled",
    );
    const completedInRange = rangeOrders.filter(
      (order) => order.status === "completed",
    ).length;

    const averageOrderValue =
      nonCancelledInRange.length > 0
        ? onlineSales / Math.max(1, paidUnits)
        : 0;

    // Live overall operational counts
    const pendingOrdersLive = orders.filter(
      (order) =>
        order.status !== "completed" && order.status !== "cancelled",
    );
    const completedOrdersAll = orders.filter(
      (order) => order.status === "completed",
    ).length;

    // Kitchen live queue breakdown
    const activeKitchenOrders = pendingOrdersLive.filter((order) =>
      orderRequiresKitchen(order, getItemById),
    );
    const kitchenConfirmed = activeKitchenOrders.filter(
      (order) => order.status === "confirmed",
    ).length;
    const kitchenAccepted = activeKitchenOrders.filter(
      (order) => order.status === "accepted",
    ).length;
    const kitchenPreparing = activeKitchenOrders.filter(
      (order) => order.status === "preparing",
    ).length;
    const kitchenReady = activeKitchenOrders.filter(
      (order) => order.status === "ready",
    ).length;

    const unavailableMenuItems = menuItems.filter((item) => !item.isAvailable);

    const bestSellingProducts = Array.from(productSalesMap.values())
      .sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue)
      .slice(0, 5);

    const sortedOrders = [...orders].sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

    const recentOrders = sortedOrders.slice(0, 6);
    const recentPayments = sortedOrders
      .filter((order) => order.status !== "cancelled")
      .slice(0, 6);

    const availableTables = tables.filter(
      (table) => table.isEnabled !== false && table.status === "available",
    ).length;
    const occupiedTables = tables.filter(
      (table) => table.status === "occupied",
    ).length;
    const cleaningTables = tables.filter(
      (table) => table.status === "cleaning",
    ).length;
    const waitingQueue = queue.filter(
      (entry) => entry.status === "waiting" || entry.status === "table-ready",
    ).length;
    const activeReservations = reservations.filter((reservation) =>
      ["pending", "confirmed", "waiting", "checked-in"].includes(
        reservation.status,
      ),
    ).length;
    const activeSessions = sessions.filter(
      (session) => session.status === "active" || session.status === "closing",
    ).length;

    return {
      totalSales,
      onlineSales,
      posSales,
      posCount: rangePosTransactions.length,
      upiCollections,
      cashCounterCollections,
      pendingAmount,
      refundedAmount,
      refundedCount,
      cancelledCount: cancelledOrdersInRange + cancelledBatchesInRange,
      rangeOrderCount: rangeOrders.length,
      paidUnits,
      averageOrderValue,
      pendingOrdersLive: pendingOrdersLive.length,
      completedInRange,
      completedOrdersAll,
      unavailableCount:
        unavailableMenuItems.length + outOfStockItems.length,
      lowStockCount: lowStockItems.length,
      outOfStockCount: outOfStockItems.length,
      totalMenuItems: menuItems.length,
      kitchenActiveTotal: activeKitchenOrders.length,
      kitchenConfirmed,
      kitchenAccepted,
      kitchenPreparing,
      kitchenReady,
      bestSellingProducts,
      recentOrders,
      recentPayments,
      availableTables,
      occupiedTables,
      cleaningTables,
      totalTables: tables.length,
      waitingQueue,
      activeReservations,
      activeSessions,
    };
  }, [
    orders,
    posTransactions,
    menuItems,
    lowStockItems,
    outOfStockItems,
    tables,
    queue,
    reservations,
    sessions,
    dateRange,
    getItemById,
  ]);

  const comparison = useMemo(() => {
    const previousOrders = orders.filter((order) =>
      isInsideRange(order.createdAt, previousRange),
    );

    let previousRevenue = 0;
    for (const order of previousOrders) {
      if (order.status === "cancelled") continue;
      if (order.paymentStatus === "paid") {
        previousRevenue += order.totalAmount;
      }
      for (const batch of order.additionalBatches ?? []) {
        if (batch.status !== "cancelled" && batch.paymentStatus === "paid") {
          previousRevenue += batch.totalAmount;
        }
      }
    }

    const previousPos = posTransactions.filter(
      (tx) =>
        tx.status === "completed" && isInsideRange(tx.createdAt, previousRange),
    );
    for (const tx of previousPos) {
      previousRevenue += tx.totalAmount;
    }

    return {
      previousRevenue,
      previousOrderCount: previousOrders.length,
      revenueChange: formatPercentageChange(
        metrics.totalSales,
        previousRevenue,
      ),
      orderChange: formatPercentageChange(
        metrics.rangeOrderCount,
        previousOrders.length,
      ),
    };
  }, [
    orders,
    posTransactions,
    previousRange,
    metrics.totalSales,
    metrics.rangeOrderCount,
  ]);

  const revenueBuckets = useMemo<RevenueBucket[]>(() => {
    const start = dateRange.start;
    const end = dateRange.endExclusive;
    const totalDays = Math.ceil((end.getTime() - start.getTime()) / 86_400_000);
    const buckets: RevenueBucket[] = [];

    if (totalDays <= 31) {
      for (
        let cursor = startOfDay(start);
        cursor < end;
        cursor = addDays(cursor, 1)
      ) {
        buckets.push({
          label: cursor.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
          }),
          start: cursor,
          endExclusive: addDays(cursor, 1),
          revenue: 0,
        });
      }
    } else {
      let cursor = new Date(start.getFullYear(), start.getMonth(), 1);
      while (cursor < end) {
        const bucketEnd = new Date(
          cursor.getFullYear(),
          cursor.getMonth() + 1,
          1,
        );
        buckets.push({
          label: cursor.toLocaleDateString("en-IN", {
            month: "short",
            year: "2-digit",
          }),
          start: cursor,
          endExclusive: bucketEnd,
          revenue: 0,
        });
        cursor = bucketEnd;
      }
    }

    for (const order of orders) {
      if (
        order.status === "cancelled" ||
        !isInsideRange(order.createdAt, dateRange)
      ) {
        continue;
      }

      const timestamp = new Date(order.createdAt).getTime();
      const bucket = buckets.find(
        (item) =>
          timestamp >= item.start.getTime() &&
          timestamp < item.endExclusive.getTime(),
      );

      if (!bucket) continue;

      if (order.paymentStatus === "paid") {
        bucket.revenue += order.totalAmount;
      }
      for (const batch of order.additionalBatches ?? []) {
        if (batch.status !== "cancelled" && batch.paymentStatus === "paid") {
          bucket.revenue += batch.totalAmount;
        }
      }
    }

    for (const tx of posTransactions) {
      if (
        tx.status !== "completed" ||
        !isInsideRange(tx.createdAt, dateRange)
      ) {
        continue;
      }

      const timestamp = new Date(tx.createdAt).getTime();
      const bucket = buckets.find(
        (item) =>
          timestamp >= item.start.getTime() &&
          timestamp < item.endExclusive.getTime(),
      );

      if (bucket) {
        bucket.revenue += tx.totalAmount;
      }
    }

    return buckets;
  }, [orders, posTransactions, dateRange]);

  const maximumRevenue = Math.max(
    1,
    ...revenueBuckets.map((bucket) => bucket.revenue),
  );

  const customDatesInvalid =
    period === "custom" &&
    (!parseDateInput(customStart) ||
      !parseDateInput(customEnd) ||
      customStart > customEnd);

  return (
    <section className="admin-dashboard">
      <header className="dashboard-heading">
        <div>
          <p className="dashboard-eyebrow">CONTROL CENTER OVERVIEW</p>
          <h1>Restaurant Dashboard</h1>
          <p className="dashboard-subtitle">
            Live sales, kitchen progress, collections, and operations on
            Firebase Spark.
          </p>
        </div>

        <div className="dashboard-heading-actions">
          <Link to="/admin/tables" className="dashboard-action-btn">
            <QrCode size={15} />
            <span>Tables &amp; QR Codes</span>
          </Link>
          <Link to="/admin/billing" className="dashboard-action-btn primary">
            <ReceiptText size={15} />
            <span>Open Counter Billing</span>
          </Link>
          <Link to="/admin/orders" className="dashboard-action-btn">
            <ShoppingBag size={15} />
            <span>Manage Orders</span>
          </Link>
        </div>
      </header>

      {/* Date Filter Bar */}
      <section className="dashboard-filter-bar" aria-label="Date range filters">
        <div className="dashboard-period-filters">
          {(
            [
              ["today", "Today"],
              ["yesterday", "Yesterday"],
              ["week", "This Week"],
              ["month", "This Month"],
              ["year", "This Year"],
              ["custom", "Custom Range"],
            ] as [Period, string][]
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`dashboard-period-button ${period === value ? "active" : ""}`}
              onClick={() => setPeriod(value)}
              aria-pressed={period === value}
            >
              {label}
            </button>
          ))}
        </div>

        {period === "custom" && (
          <div className="dashboard-custom-dates">
            <label>
              Start date
              <input
                type="date"
                value={customStart}
                max={customEnd || undefined}
                onChange={(event) => setCustomStart(event.target.value)}
              />
            </label>

            <label>
              End date
              <input
                type="date"
                value={customEnd}
                min={customStart || undefined}
                onChange={(event) => setCustomEnd(event.target.value)}
              />
            </label>
          </div>
        )}

        {customDatesInvalid && (
          <p className="dashboard-validation-message">
            Choose a valid start and end date (end date must be on or after
            start date).
          </p>
        )}

        <p className="dashboard-range-label">
          Active Window: <strong>{dateRange.label}</strong>
        </p>
      </section>

      {/* Primary KPI Grid */}
      <section className="dashboard-section">
        <div className="dashboard-stats-grid">
          <KpiCard
            label="Total Sales (Period)"
            value={formatCurrency(metrics.totalSales)}
            detail={`${comparison.revenueChange} vs previous period`}
            to="/admin/payments"
            tone="brand"
          />
          <KpiCard
            label="Total Orders (Period)"
            value={metrics.rangeOrderCount}
            detail={`${comparison.orderChange} vs prior · ${metrics.paidUnits} paid`}
            to="/admin/orders"
          />
          <KpiCard
            label="Pending Orders (Live)"
            value={metrics.pendingOrdersLive}
            detail={`${formatCurrency(metrics.pendingAmount)} awaiting verification in window`}
            to="/admin/orders"
            tone={metrics.pendingOrdersLive > 0 ? "warn" : "neutral"}
          />
          <KpiCard
            label="Completed Orders"
            value={metrics.completedInRange}
            detail={`${metrics.completedOrdersAll} completed all-time`}
            to="/admin/orders"
            tone="success"
          />
          <KpiCard
            label="UPI Collections"
            value={formatCurrency(metrics.upiCollections)}
            detail="Manually confirmed UPI payments in window"
            to="/admin/payments"
          />
          <KpiCard
            label="Cash / Counter Collections"
            value={formatCurrency(metrics.cashCounterCollections)}
            detail="Confirmed counter & card payments in window"
            to="/admin/payments"
          />
          <KpiCard
            label="Online vs Counter Billing"
            value={`${formatCurrency(metrics.onlineSales)} / ${formatCurrency(metrics.posSales)}`}
            detail={`Online active · ${metrics.posCount} counter receipts in window`}
            to="/admin/billing"
          />
          <KpiCard
            label="Unavailable / Low Stock"
            value={metrics.unavailableCount + metrics.lowStockCount}
            detail={`${metrics.outOfStockCount} out of stock · ${metrics.lowStockCount} low stock · ${metrics.totalMenuItems} items`}
            to="/admin/inventory"
            tone={
              metrics.unavailableCount + metrics.lowStockCount > 0
                ? "warn"
                : "neutral"
            }
          />
          <KpiCard
            label="Refunds (Period)"
            value={formatCurrency(metrics.refundedAmount)}
            detail={`${metrics.refundedCount} refunded · Manual ledger in Phase 10`}
            to="/admin/payments"
          />
          <KpiCard
            label="Cancelled Orders & Batches"
            value={metrics.cancelledCount}
            detail="Item-level cancellations added in Phase 3"
            to="/admin/orders"
            tone={metrics.cancelledCount > 0 ? "danger" : "neutral"}
          />
        </div>
      </section>

      {/* Analytics Row: Revenue Trend + Kitchen Live Status */}
      <section className="dashboard-split-grid">
        <div className="dashboard-panel">
          <div className="dashboard-chart-heading">
            <div>
              <h3>
                <TrendingUp size={16} className="inline-icon" /> Revenue Trend
              </h3>
              <p>
                Paid online & batch collections for <strong>{dateRange.label}</strong>
              </p>
            </div>
            <strong>{formatCurrency(metrics.totalSales)}</strong>
          </div>

          {revenueBuckets.length === 0 ? (
            <p className="dashboard-chart-empty">
              No dates available for this range.
            </p>
          ) : (
            <div className="dashboard-chart-scroll">
              <div
                className="dashboard-bar-chart"
                style={{
                  minWidth: `${Math.max(revenueBuckets.length * 46, 100)}px`,
                }}
              >
                {revenueBuckets.map((bucket) => {
                  const height =
                    bucket.revenue > 0
                      ? Math.max(
                          6,
                          (bucket.revenue / maximumRevenue) * 100,
                        )
                      : 0;

                  return (
                    <div
                      className="dashboard-bar-column"
                      key={bucket.start.toISOString()}
                      title={`${bucket.label}: ${formatCurrency(bucket.revenue)}`}
                    >
                      <span className="dashboard-bar-value">
                        {bucket.revenue > 0
                          ? formatCurrency(bucket.revenue)
                          : ""}
                      </span>
                      <div className="dashboard-bar-track">
                        <div
                          className="dashboard-bar"
                          style={{ height: `${height}%` }}
                        />
                      </div>
                      <span className="dashboard-bar-label">
                        {bucket.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="dashboard-comparison-strip">
            <span>
              Previous period:{" "}
              <strong>{formatCurrency(comparison.previousRevenue)}</strong>
            </span>
            <span>
              Avg paid ticket:{" "}
              <strong>{formatCurrency(metrics.averageOrderValue)}</strong>
            </span>
          </div>
        </div>

        <div className="dashboard-panel">
          <div className="dashboard-panel-header">
            <div>
              <h3>
                <ChefHat size={16} className="inline-icon" /> Kitchen Status
              </h3>
              <p>Live food-order queue (drinks/desserts go to Staff Counter)</p>
            </div>
            <Link to="/admin/kitchen" className="dashboard-text-link">
              Open Kitchen →
            </Link>
          </div>

          <div className="kitchen-mini-grid">
            <div className="kitchen-mini-tile">
              <span>Confirmed</span>
              <strong>{metrics.kitchenConfirmed}</strong>
            </div>
            <div className="kitchen-mini-tile">
              <span>Accepted</span>
              <strong>{metrics.kitchenAccepted}</strong>
            </div>
            <div className="kitchen-mini-tile warm">
              <span>Preparing</span>
              <strong>{metrics.kitchenPreparing}</strong>
            </div>
            <div className="kitchen-mini-tile success">
              <span>Ready</span>
              <strong>{metrics.kitchenReady}</strong>
            </div>
          </div>

          <div className="dashboard-panel-divider" />

          <div className="dashboard-panel-header compact">
            <h3>Floor & Operations</h3>
            <Link
              to="/admin/reservations-queue"
              className="dashboard-text-link"
            >
              Floor Hub →
            </Link>
          </div>

          <ul className="ops-compact-list">
            <li>
              <span>Tables Ready / Occupied / Cleaning</span>
              <strong>
                {metrics.availableTables} / {metrics.occupiedTables} /{" "}
                {metrics.cleaningTables} ({metrics.totalTables} total)
              </strong>
            </li>
            <li>
              <span>Waiting Lounge Guests</span>
              <strong>{metrics.waitingQueue} active</strong>
            </li>
            <li>
              <span>Active Reservations</span>
              <strong>{metrics.activeReservations}</strong>
            </li>
            <li>
              <span>Active Gaming Sessions</span>
              <strong>{metrics.activeSessions}</strong>
            </li>
          </ul>
        </div>
      </section>

      {/* Best Sellers & Recent Payments */}
      <section className="dashboard-split-grid">
        <div className="dashboard-panel">
          <div className="dashboard-panel-header">
            <div>
              <h3>Best-Selling Products</h3>
              <p>Top ordered items in {dateRange.label}</p>
            </div>
            <Link to="/admin/menu" className="dashboard-text-link">
              View Menu →
            </Link>
          </div>

          {metrics.bestSellingProducts.length === 0 ? (
            <div className="dashboard-empty compact">
              <PackageX size={20} />
              <p>No non-cancelled item sales in this date window yet.</p>
            </div>
          ) : (
            <ul className="best-sellers-list">
              {metrics.bestSellingProducts.map((product, index) => (
                <li key={product.key}>
                  <div className="best-seller-rank">#{index + 1}</div>
                  <div className="best-seller-info">
                    <strong>{product.name}</strong>
                    <span>{product.quantity} units ordered</span>
                  </div>
                  <div className="best-seller-rev">
                    {formatCurrency(product.revenue)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="dashboard-panel">
          <div className="dashboard-panel-header">
            <div>
              <h3>
                <CreditCard size={16} className="inline-icon" /> Recent Payments
              </h3>
              <p>Latest payment verification states</p>
            </div>
            <Link to="/admin/payments" className="dashboard-text-link">
              Payments Hub →
            </Link>
          </div>

          {metrics.recentPayments.length === 0 ? (
            <div className="dashboard-empty compact">
              <RotateCcw size={20} />
              <p>No recent payment records yet.</p>
            </div>
          ) : (
            <ul className="recent-payments-list">
              {metrics.recentPayments.map((order) => (
                <li key={order.id}>
                  <div>
                    <Link
                      to={`/admin/orders/${order.id}`}
                      className="dashboard-order-link"
                    >
                      {order.id}
                    </Link>
                    <span>
                      {order.customer.name || "Guest"} ·{" "}
                      {order.paymentMethod.toUpperCase()}
                    </span>
                  </div>
                  <div className="recent-payment-right">
                    <strong>
                      {formatCurrency(
                        order.totalAmount +
                          (order.additionalBatches ?? [])
                            .filter((b) => b.status !== "cancelled")
                            .reduce((s, b) => s + b.totalAmount, 0),
                      )}
                    </strong>
                    <span
                      className={`payment-pill ${order.paymentStatus}`}
                    >
                      {order.paymentStatus}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* All Tables & Takeaway QR Hub */}
      <section className="dashboard-section dashboard-qr-hub-panel">
        <div className="dashboard-panel-header">
          <div>
            <h3>
              <QrCode size={16} className="inline-icon" /> All Tables &amp; Takeaway QR Codes
            </h3>
            <p>
              Scan, copy links, or manage Dine-In Table QRs ({tables.length} tables) and Takeaway Counter QR ordering.
            </p>
          </div>
          <Link to="/admin/tables" className="dashboard-text-link">
            Manage &amp; Print All QRs →
          </Link>
        </div>

        <div style={{ marginBottom: "16px" }}>
          <TakeawayQrCard restaurantName={settings.restaurantName} />
        </div>

        <div className="dashboard-tables-qr-grid">
          {tables.map((table) => {
            const tableQrUrl = `${window.location.origin}/?table=${encodeURIComponent(table.qrToken)}`;
            const isEnabled = table.isEnabled !== false;

            return (
              <article
                key={table.id}
                className={`dashboard-table-qr-card status-${table.status}${
                  !isEnabled ? " is-disabled" : ""
                }`}
              >
                <div className="dashboard-table-qr-top">
                  <div>
                    <strong>Table {table.number}</strong>
                    <small>
                      {table.capacity} seats{!isEnabled ? " · Disabled" : ""}
                    </small>
                  </div>
                  <span className={`dashboard-table-pill status-${table.status}`}>
                    {table.status}
                  </span>
                </div>

                <div className="dashboard-table-qr-body">
                  <div className="dashboard-table-qr-svg">
                    <QRCodeSVG
                      value={tableQrUrl}
                      size={92}
                      level="H"
                      includeMargin
                      title={`QR code for Table ${table.number}`}
                    />
                  </div>

                  <div className="dashboard-table-qr-meta">
                    <small>Token: {table.qrToken}</small>
                    {table.orderId && (
                      <Link
                        to={`/admin/orders/${table.orderId}`}
                        className="dashboard-order-link"
                        style={{ fontSize: "12px" }}
                      >
                        Order: {table.orderId}
                      </Link>
                    )}

                    <button
                      type="button"
                      className="dashboard-table-copy-btn"
                      onClick={() => void handleCopyTableQr(table.id, table.qrToken)}
                    >
                      {copiedTableId === table.id ? (
                        <>
                          <Check size={13} />
                          Copied Link
                        </>
                      ) : (
                        <>
                          <Copy size={13} />
                          Copy QR Link
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Recent Orders Table */}
      <section className="dashboard-section">
        <div className="dashboard-table-heading">
          <div>
            <h2 className="dashboard-section-title">Recent Orders</h2>
          </div>
          <Link to="/admin/orders" className="dashboard-text-link">
            View All Orders →
          </Link>
        </div>

        {metrics.recentOrders.length === 0 ? (
          <div className="dashboard-empty">
            <h3>No orders yet</h3>
            <p>New customer and counter orders will appear here in real time.</p>
          </div>
        ) : (
          <div className="dashboard-table-wrapper">
            <table className="dashboard-orders-table">
              <thead>
                <tr>
                  <th>Order ID</th>
                  <th>Customer</th>
                  <th>Type</th>
                  <th>Total</th>
                  <th>Order Status</th>
                  <th>Payment</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {metrics.recentOrders.map((order) => (
                  <tr key={order.id}>
                    <td className="dashboard-order-id">
                      <Link
                        to={`/admin/orders/${order.id}`}
                        className="dashboard-order-link"
                      >
                        {order.id}
                      </Link>
                    </td>
                    <td>{order.customer.name || "Guest"}</td>
                    <td>{order.type.replace("-", " ")}</td>
                    <td>
                      {formatCurrency(
                        order.totalAmount +
                          (order.additionalBatches ?? [])
                            .filter((b) => b.status !== "cancelled")
                            .reduce((s, b) => s + b.totalAmount, 0),
                      )}
                    </td>
                    <td>
                      <span className="dashboard-status">
                        {order.status.replaceAll("-", " ")}
                      </span>
                    </td>
                    <td>
                      <span className={`payment-pill ${order.paymentStatus}`}>
                        {order.paymentMethod.toUpperCase()} ·{" "}
                        {order.paymentStatus}
                      </span>
                    </td>
                    <td>{formatDateTime(order.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}
