import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  Check,
  ChefHat,
  ClipboardList,
  Flame,
  History,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Search,
  Utensils,
  Volume2,
  VolumeX,
} from "lucide-react";

import { useOrder } from "../../context/OrderContext";
import { useMenu } from "../../context/MenuContext";
import { useAuth } from "../../context/AuthContext";
import { useSettings } from "../../context/SettingsContext";
import { useTable } from "../../context/TableContext";
import type { KitchenPrepStatus, KitchenPriority, Order } from "../../types/Order";
import {
  orderRequiresKitchen,
  partitionOrderItemsWithIndex,
} from "../../utils/kitchenItems";
import KitchenOrderCard from "../../components/kitchen/KitchenOrderCard";
import OrderSlipModal from "../../components/orders/OrderSlipModal";

type KitchenViewMode = "active" | "history";
type KitchenFilter =
  | "all"
  | "confirmed"
  | "accepted"
  | "preparing"
  | "ready"
  | "priority"
  | "batches";

function priorityRank(priority?: KitchenPriority): number {
  if (priority === "rush") return 3;
  if (priority === "priority") return 2;
  return 1;
}

function playKitchenChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const tones = [880, 1174.66];
    tones.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.3);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 900);
  } catch {
    // Ignore browser autoplay restrictions
  }
}

export default function KitchenPage() {
  const { role } = useAuth();
  const {
    orders,
    updateOrderStatus,
    markOrderItemUnavailable,
    updateKitchenItemPrepStatus,
    updateOrderPriority,
  } = useOrder();
  const { getItemById } = useMenu();
  const { settings } = useSettings();
  const { getTableById } = useTable();

  const [viewMode, setViewMode] = useState<KitchenViewMode>("active");
  const [activeFilter, setActiveFilter] = useState<KitchenFilter>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [currentTimeMs, setCurrentTimeMs] = useState(() => Date.now());
  const [kotModalOrder, setKotModalOrder] = useState<Order | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [chimeBanner, setChimeBanner] = useState("");
  const seenKitchenOrderIdsRef = useRef<Set<string> | null>(null);

  // Refresh live ticket wait-time display every 30s cleanly outside render.
  useEffect(() => {
    const timerId = window.setInterval(() => {
      setCurrentTimeMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timerId);
  }, []);

  const isRestrictedKitchenRole = role === "kitchen";

  // Active KDS tickets sorted by Priority (Rush -> Priority -> Normal) then newest first
  const kitchenOrders = useMemo(() => {
    return orders
      .filter(
        (order) =>
          [
            "confirmed",
            "accepted",
            "preparing",
            "ready",
            "served",
          ].includes(order.status) &&
          orderRequiresKitchen(order, getItemById),
      )
      .sort((a, b) => {
        const pDiff = priorityRank(b.priority) - priorityRank(a.priority);
        if (pDiff !== 0) return pDiff;
        const timeDifference =
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        return timeDifference !== 0
          ? timeDifference
          : b.id.localeCompare(a.id);
      });
  }, [orders, getItemById]);

  useEffect(() => {
    const activeIds = new Set(kitchenOrders.map((o) => o.id));
    if (seenKitchenOrderIdsRef.current === null) {
      seenKitchenOrderIdsRef.current = activeIds;
      return;
    }

    const newlyArrived = kitchenOrders.filter(
      (order) => !seenKitchenOrderIdsRef.current!.has(order.id),
    );
    seenKitchenOrderIdsRef.current = activeIds;

    if (newlyArrived.length > 0) {
      const latest = newlyArrived[0];
      setChimeBanner(
        `New Kitchen Order #${latest.id}${
          latest.type === "room-service" && latest.roomServiceName
            ? ` (${latest.roomServiceName} — Call Verified)`
            : ""
        }`,
      );
      if (soundEnabled) {
        playKitchenChime();
      }
    }
  }, [kitchenOrders, soundEnabled]);

  // History KDS tickets (completed, served, or cancelled kitchen orders)
  const historyOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return orders
      .filter(
        (order) =>
          ["served", "completed", "cancelled"].includes(order.status) &&
          orderRequiresKitchen(order, getItemById),
      )
      .filter((order) => {
        if (!q) return true;
        const matchOrder = order.id.toLowerCase().includes(q);
        const matchGuest = (order.customer?.name ?? "").toLowerCase().includes(q);
        const matchItem = order.items.some((i) =>
          i.name.toLowerCase().includes(q),
        );
        return matchOrder || matchGuest || matchItem;
      })
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt).getTime() -
          new Date(a.updatedAt || a.createdAt).getTime(),
      )
      .slice(0, 60);
  }, [orders, getItemById, searchTerm]);

  // Summary counts & real-time notification metrics
  const confirmedCount = kitchenOrders.filter(
    (order) => order.status === "confirmed",
  ).length;
  const acceptedCount = kitchenOrders.filter(
    (order) => order.status === "accepted",
  ).length;
  const preparingCount = kitchenOrders.filter(
    (order) => order.status === "preparing",
  ).length;
  const readyCount = kitchenOrders.filter(
    (order) => order.status === "ready",
  ).length;
  const priorityOrRushCount = kitchenOrders.filter(
    (order) => order.priority === "rush" || order.priority === "priority",
  ).length;
  const replacementOrAddedCount = kitchenOrders.filter((order) =>
    (order.additionalBatches ?? []).some(
      (b) =>
        b.status !== "cancelled" &&
        (order.type !== "takeaway" ||
          b.status !== "payment-pending" ||
          b.isReplacement),
    ),
  ).length;

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();

    return kitchenOrders
      .filter((order) => {
        if (activeFilter === "all") return true;
        if (activeFilter === "priority") {
          return order.priority === "rush" || order.priority === "priority";
        }
        if (activeFilter === "batches") {
          return (order.additionalBatches ?? []).some(
            (b) =>
              b.status !== "cancelled" &&
              (order.type !== "takeaway" ||
                b.status !== "payment-pending" ||
                b.isReplacement),
          );
        }
        return order.status === activeFilter;
      })
      .filter((order) => {
        if (!q) return true;
        const matchOrder = order.id.toLowerCase().includes(q);
        const matchGuest = (order.customer?.name ?? "").toLowerCase().includes(q);
        const matchItem = order.items.some((i) =>
          i.name.toLowerCase().includes(q),
        );
        return matchOrder || matchGuest || matchItem;
      });
  }, [kitchenOrders, activeFilter, searchTerm]);

  const filterLabels: Record<KitchenFilter, string> = {
    all: "All Active Tickets",
    confirmed: "New Orders",
    accepted: "Accepted",
    preparing: "Preparing",
    ready: "Ready",
    priority: "Rush / Priority Tickets",
    batches: "Additional / Replacement Items",
  };

  async function handleAcceptOrder(orderId: string) {
    try {
      const success = await updateOrderStatus(orderId, "accepted");
      if (!success) {
        window.alert("This order cannot be accepted in its current status.");
      }
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : "Unable to accept this order.",
      );
    }
  }

  async function handleCancelOrder(orderId: string) {
    const shouldCancel = window.confirm(
      "Are you sure this order should be cancelled?",
    );
    if (!shouldCancel) return;

    try {
      const success = await updateOrderStatus(orderId, "cancelled");
      if (!success) {
        window.alert("This order cannot be cancelled in its current status.");
      }
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : "Unable to cancel this order.",
      );
    }
  }

  async function handleStartPreparing(orderId: string) {
    try {
      const success = await updateOrderStatus(orderId, "preparing");
      if (!success) {
        window.alert("This order cannot start preparation yet.");
      }
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : "Unable to start preparation.",
      );
    }
  }

  async function handleMarkReady(orderId: string) {
    try {
      const success = await updateOrderStatus(orderId, "ready");
      if (!success) {
        window.alert("This order cannot be marked ready yet.");
      }
    } catch (error) {
      window.alert(
        error instanceof Error
          ? error.message
          : "Unable to mark this order ready.",
      );
    }
  }

  async function handleMarkItemUnavailable(
    orderId: string,
    itemIndex: number,
    reason: string,
    targetType: "original" | "batch" = "original",
    batchId?: string,
  ) {
    try {
      const success = await markOrderItemUnavailable({
        orderId,
        targetType,
        batchId,
        itemIndex,
        reason,
      });
      if (!success) {
        window.alert("This item could not be marked unavailable.");
      }
    } catch (error) {
      window.alert(
        error instanceof Error
          ? error.message
          : "Unable to mark this item unavailable.",
      );
    }
  }

  async function handleUpdateItemPrepStatus(input: {
    orderId: string;
    targetType: "original" | "batch";
    batchId?: string;
    itemIndex: number;
    prepStatus: KitchenPrepStatus;
  }) {
    try {
      await updateKitchenItemPrepStatus(input);
    } catch (error) {
      window.alert(
        error instanceof Error
          ? error.message
          : "Could not update item prep status.",
      );
    }
  }

  async function handleChangePriority(
    orderId: string,
    priority: KitchenPriority,
  ) {
    try {
      await updateOrderPriority(orderId, priority);
    } catch (error) {
      window.alert(
        error instanceof Error
          ? error.message
          : "Could not update order priority.",
      );
    }
  }

  async function handleMarkServed(orderId: string) {
    try {
      const success = await updateOrderStatus(orderId, "served");
      if (!success) {
        window.alert("This order cannot be marked served yet.");
      }
    } catch (error) {
      window.alert(
        error instanceof Error
          ? error.message
          : "Unable to mark this order served.",
      );
    }
  }

  return (
    <section className="page-placeholder">
      {/* HEADER & MODE SWITCHER */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: "12px",
          marginBottom: "20px",
        }}
      >
        <div>
          <p
            style={{
              margin: 0,
              fontSize: "13px",
              fontWeight: 700,
              letterSpacing: "1px",
              textTransform: "uppercase",
            }}
          >
            Kitchen Display System
          </p>

          <h1 style={{ margin: "6px 0 6px" }}>Kitchen Orders</h1>

          <p style={{ margin: 0, opacity: 0.72 }}>
            Real-time prep queue with order priority, item-level status, added/replacement alerts, and history.
          </p>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => setViewMode("active")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "9px 14px",
              borderRadius: "9px",
              border: "1px solid #d6d3d1",
              background: viewMode === "active" ? "#1c1917" : "#ffffff",
              color: viewMode === "active" ? "#ffffff" : "#1c1917",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            <ChefHat size={16} />
            Live Queue ({kitchenOrders.length})
          </button>

          <button
            type="button"
            onClick={() => setViewMode("history")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "9px 14px",
              borderRadius: "9px",
              border: "1px solid #d6d3d1",
              background: viewMode === "history" ? "#1c1917" : "#ffffff",
              color: viewMode === "history" ? "#ffffff" : "#1c1917",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            <History size={16} />
            Order History ({historyOrders.length})
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) playKitchenChime();
            }}
            title="Toggle audible chime for new Kitchen & verified Room Service orders"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "9px 14px",
              borderRadius: "9px",
              border: soundEnabled ? "1px solid #0f766e" : "1px solid #cbd5e1",
              background: soundEnabled ? "#f0fdfa" : "#f8fafc",
              color: soundEnabled ? "#0f766e" : "#475569",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
            {soundEnabled ? "Chime On" : "Muted"}
          </button>
        </div>
      </div>

      {chimeBanner && (
        <div
          role="status"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px",
            marginBottom: "14px",
            padding: "10px 14px",
            borderRadius: "10px",
            background: "#fffbeb",
            border: "1px solid #f59e0b",
            color: "#92400e",
            fontWeight: 700,
            fontSize: "0.9rem",
          }}
        >
          <span>{chimeBanner}</span>
          <button
            type="button"
            onClick={() => setChimeBanner("")}
            style={{
              border: "none",
              background: "transparent",
              color: "#92400e",
              cursor: "pointer",
              fontWeight: 700,
            }}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* LIVE SEARCH BAR */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          padding: "9px 12px",
          borderRadius: "10px",
          border: "1px solid rgba(128,128,128,0.3)",
          marginBottom: "16px",
          maxWidth: "460px",
        }}
      >
        <Search size={16} />
        <input
          type="search"
          placeholder="Search ticket ID, guest name, or dish..."
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          style={{
            border: "none",
            background: "transparent",
            outline: "none",
            width: "100%",
            color: "inherit",
          }}
        />
      </div>

      {viewMode === "active" ? (
        <>
          {/* SUMMARY CARDS */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
              gap: "12px",
              marginBottom: "18px",
            }}
          >
            <SummaryCard
              label="New Orders"
              value={confirmedCount}
              icon={<PackageCheck size={20} />}
              selected={activeFilter === "confirmed"}
              accentColor="#dc2626"
              onClick={() => setActiveFilter("confirmed")}
            />

            <SummaryCard
              label="Accepted"
              value={acceptedCount}
              icon={<Check size={20} />}
              selected={activeFilter === "accepted"}
              accentColor="#2563eb"
              onClick={() => setActiveFilter("accepted")}
            />

            <SummaryCard
              label="Preparing"
              value={preparingCount}
              icon={<Utensils size={20} />}
              selected={activeFilter === "preparing"}
              accentColor="#d97706"
              onClick={() => setActiveFilter("preparing")}
            />

            <SummaryCard
              label="Ready to Serve"
              value={readyCount}
              icon={<ChefHat size={20} />}
              selected={activeFilter === "ready"}
              accentColor="#16a34a"
              onClick={() => setActiveFilter("ready")}
            />

            <SummaryCard
              label="Rush / Priority"
              value={priorityOrRushCount}
              icon={<Flame size={20} />}
              selected={activeFilter === "priority"}
              accentColor="#b91c1c"
              onClick={() => setActiveFilter("priority")}
            />

            <SummaryCard
              label="Added / Replacements"
              value={replacementOrAddedCount}
              icon={<RefreshCw size={20} />}
              selected={activeFilter === "batches"}
              accentColor="#7c2d12"
              onClick={() => setActiveFilter("batches")}
            />
          </div>

          {/* QUICK ACCESS FILTERS */}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "10px",
              marginBottom: "18px",
              padding: "12px",
              border: "1px solid rgba(128,128,128,0.22)",
              borderRadius: "12px",
            }}
          >
            <span
              style={{
                display: "flex",
                alignItems: "center",
                gap: "7px",
                marginRight: "4px",
                fontWeight: 700,
              }}
            >
              <ClipboardList size={18} />
              Quick access
            </span>

            <FilterButton
              label="All Active"
              count={kitchenOrders.length}
              selected={activeFilter === "all"}
              onClick={() => setActiveFilter("all")}
            />

            <FilterButton
              label="New Orders"
              count={confirmedCount}
              selected={activeFilter === "confirmed"}
              onClick={() => setActiveFilter("confirmed")}
            />

            <FilterButton
              label="Rush / Priority"
              count={priorityOrRushCount}
              selected={activeFilter === "priority"}
              onClick={() => setActiveFilter("priority")}
            />

            <FilterButton
              label="Added / Replacements"
              count={replacementOrAddedCount}
              selected={activeFilter === "batches"}
              onClick={() => setActiveFilter("batches")}
            />

            {activeFilter !== "all" && (
              <button
                type="button"
                onClick={() => setActiveFilter("all")}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "7px",
                  padding: "9px 12px",
                  border: "1px solid rgba(128,128,128,0.35)",
                  borderRadius: "8px",
                  background: "transparent",
                  color: "inherit",
                  cursor: "pointer",
                  font: "inherit",
                }}
              >
                <RotateCcw size={16} />
                Reset filter
              </button>
            )}
          </div>

          {/* ORDER LIST HEADING */}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
              marginBottom: "16px",
            }}
          >
            <div>
              <h2 style={{ margin: 0, fontSize: "20px" }}>
                {filterLabels[activeFilter]}
              </h2>
              <p style={{ margin: "5px 0 0", opacity: 0.7, fontSize: "14px" }}>
                Showing {filteredOrders.length}{" "}
                {filteredOrders.length === 1 ? "order" : "orders"}
              </p>
            </div>
          </div>

          {filteredOrders.length === 0 ? (
            <div
              style={{
                padding: "40px 20px",
                textAlign: "center",
                border: "1px dashed currentColor",
                borderRadius: "12px",
                opacity: 0.75,
              }}
            >
              <ChefHat size={36} style={{ marginBottom: "10px" }} />
              <h3 style={{ margin: "0 0 8px" }}>
                {activeFilter === "all"
                  ? "No active kitchen tickets"
                  : `No ${filterLabels[activeFilter].toLowerCase()} right now`}
              </h3>
              <p style={{ margin: "0 0 16px" }}>
                Incoming kitchen orders and replacement requests appear here in real time.
              </p>
            </div>
          ) : (
            <div style={{ display: "grid", gap: "16px" }}>
              {filteredOrders.map((order) => {
                const { kitchenItems, staffCounterItems } =
                  partitionOrderItemsWithIndex(order.items, getItemById);

                return (
                  <KitchenOrderCard
                    key={order.id}
                    order={order}
                    kitchenItems={kitchenItems}
                    staffCounterItems={staffCounterItems.map((entry) => entry.item)}
                    currentTimeMs={currentTimeMs}
                    hideFinancials={isRestrictedKitchenRole}
                    canCancelOrder={!isRestrictedKitchenRole}
                    onAccept={handleAcceptOrder}
                    onCancel={handleCancelOrder}
                    onStartPreparing={handleStartPreparing}
                    onMarkReady={handleMarkReady}
                    onMarkServed={handleMarkServed}
                    onMarkItemUnavailable={handleMarkItemUnavailable}
                    onUpdateItemPrepStatus={handleUpdateItemPrepStatus}
                    onChangePriority={handleChangePriority}
                    onPrintKot={(targetOrder) => setKotModalOrder(targetOrder)}
                  />
                );
              })}
            </div>
          )}
        </>
      ) : (
        /* KITCHEN ORDER HISTORY VIEW */
        <div>
          <h2 style={{ margin: "0 0 12px", fontSize: "20px" }}>
            Kitchen Order History ({historyOrders.length})
          </h2>

          {historyOrders.length === 0 ? (
            <p style={{ opacity: 0.75 }}>
              No completed, served, or cancelled kitchen tickets match your search.
            </p>
          ) : (
            <div style={{ display: "grid", gap: "16px" }}>
              {historyOrders.map((order) => {
                const { kitchenItems, staffCounterItems } =
                  partitionOrderItemsWithIndex(order.items, getItemById);

                return (
                  <KitchenOrderCard
                    key={order.id}
                    order={order}
                    kitchenItems={kitchenItems}
                    staffCounterItems={staffCounterItems.map((entry) => entry.item)}
                    hideFinancials={isRestrictedKitchenRole}
                    readOnly
                    onAccept={handleAcceptOrder}
                    onCancel={handleCancelOrder}
                    onStartPreparing={handleStartPreparing}
                    onMarkReady={handleMarkReady}
                    onMarkServed={handleMarkServed}
                    onPrintKot={(targetOrder) => setKotModalOrder(targetOrder)}
                  />
                );
              })}
            </div>
          )}
        </div>
      )}

      {kotModalOrder && (
        <OrderSlipModal
          key={`kot-${kotModalOrder.id}`}
          order={kotModalOrder}
          settings={settings}
          tableNumber={
            kotModalOrder.tableId
              ? getTableById(kotModalOrder.tableId)?.number ?? kotModalOrder.tableId
              : undefined
          }
          defaultMode="kot"
          hideBillTab={isRestrictedKitchenRole}
          onClose={() => setKotModalOrder(null)}
        />
      )}
    </section>
  );
}

function SummaryCard({
  label,
  value,
  icon,
  selected,
  accentColor,
  onClick,
}: {
  label: string;
  value: number;
  icon: ReactNode;
  selected: boolean;
  accentColor: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      style={{
        width: "100%",
        padding: "16px 18px",
        border: selected
          ? `2px solid ${accentColor}`
          : "1px solid #e2e8f0",
        borderRadius: "16px",
        background: selected ? `${accentColor}12` : "#ffffff",
        color: "#0f172a",
        textAlign: "left",
        cursor: "pointer",
        font: "inherit",
        boxShadow: "0 3px 12px rgba(15, 23, 42, 0.04)",
        transition: "border-color 0.15s ease, transform 0.14s ease",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          color: accentColor,
          fontWeight: 600,
        }}
      >
        {icon}
        <span>{label}</span>
      </div>

      <strong style={{ display: "block", marginTop: "8px", fontSize: "26px" }}>
        {value}
      </strong>

      <span style={{ display: "block", marginTop: "4px", fontSize: "12px", opacity: 0.7 }}>
        Click to filter
      </span>
    </button>
  );
}

function FilterButton({
  label,
  count,
  selected,
  onClick,
}: {
  label: string;
  count: number;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "8px",
        padding: "9px 14px",
        border: selected
          ? "1px solid #0f766e"
          : "1px solid #cbd5e1",
        borderRadius: "10px",
        background: selected ? "#0f766e" : "#ffffff",
        color: selected ? "#ffffff" : "#0f172a",
        cursor: "pointer",
        font: "inherit",
        fontWeight: selected ? 800 : 600,
      }}
    >
      <span>{label}</span>

      <span
        style={{
          minWidth: "22px",
          padding: "2px 7px",
          borderRadius: "20px",
          background: selected ? "rgba(255,255,255,0.22)" : "#f1f5f9",
          color: selected ? "#ffffff" : "#334155",
          textAlign: "center",
          fontSize: "12px",
          fontWeight: 800,
        }}
      >
        {count}
      </span>
    </button>
  );
}
