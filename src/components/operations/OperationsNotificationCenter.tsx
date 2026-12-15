import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Ban,
  Bell,
  BellRing,
  CalendarClock,
  CheckCheck,
  ChefHat,
  Clock3,
  CreditCard,
  Flame,
  Package,
  ShoppingBag,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

import { useOrder } from "../../context/OrderContext";
import { useReservation } from "../../context/ReservationContext";
import { useQueue } from "../../context/QueueContext";
import { useInventory } from "../../context/InventoryContext";
import { useMenu } from "../../context/MenuContext";
import { useTable } from "../../context/TableContext";
import { formatCurrency } from "../../utils/formatCurrency";
import { orderRequiresKitchen } from "../../utils/kitchenItems";
import {
  ensureAudioUnlocked,
  loadOpsSoundEnabled,
  playOperationsChime,
  saveOpsSoundEnabled,
  triggerDesktopBrowserNotification,
  type NotificationChimeKind,
} from "../../utils/operationsAudio";

import "./OperationsNotificationCenter.css";

export type NotificationSurface = "admin" | "staff" | "kitchen";
type NotificationCategory = "orders" | "payments" | "floor";
type NotificationSeverity = "order" | "urgent" | "ready";
type NotificationKind =
  | "order"
  | "payment"
  | "cancel"
  | "stock"
  | "queue"
  | "reservation"
  | "ready";
type FilterTab = "all" | NotificationCategory;

interface OpsNotificationItem {
  id: string;
  category: NotificationCategory;
  kind: NotificationKind;
  severity: NotificationSeverity;
  title: string;
  description: string;
  to: string;
  createdAtMs: number;
  read: boolean;
}

interface LiveToastItem extends OpsNotificationItem {
  toastKey: string;
}

interface OperationsNotificationCenterProps {
  surface: NotificationSurface;
}

const NOTIF_CHANNEL_NAME = "smart-cafe-ops-alerts";

function getStorageKey(surface: NotificationSurface): string {
  return `smart-cafe-ops-notif-${surface}`;
}

function loadStoredNotifications(
  surface: NotificationSurface,
): OpsNotificationItem[] {
  try {
    const raw = sessionStorage.getItem(getStorageKey(surface));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OpsNotificationItem[]).slice(0, 60) : [];
  } catch {
    return [];
  }
}

function saveStoredNotifications(
  surface: NotificationSurface,
  items: OpsNotificationItem[],
): void {
  try {
    sessionStorage.setItem(getStorageKey(surface), JSON.stringify(items.slice(0, 60)));
  } catch {
    // ignore storage quota errors
  }
}

function formatRelativeTime(createdAtMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - createdAtMs) / 1000));
  if (diffSec < 15) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

function getOrderTargetRoute(surface: NotificationSurface, orderId: string): string {
  if (surface === "kitchen") return "/kitchen";
  if (surface === "admin") return `/admin/orders/${encodeURIComponent(orderId)}`;
  return `/staff/orders/${encodeURIComponent(orderId)}`;
}

export default function OperationsNotificationCenter({
  surface,
}: OperationsNotificationCenterProps) {
  const navigate = useNavigate();
  const { orders, ordersLoaded } = useOrder();
  const { reservations, reservationsLoaded } = useReservation();
  const { queue, queueLoaded } = useQueue();
  const { lowStockItems, outOfStockItems, isLoading: inventoryLoading } = useInventory();
  const { getItemById } = useMenu();
  const { getTableById } = useTable();

  const [open, setOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState<FilterTab>("all");
  const [soundEnabled, setSoundEnabled] = useState<boolean>(loadOpsSoundEnabled);
  const [desktopPermission, setDesktopPermission] = useState<string>(() =>
    typeof window !== "undefined" && "Notification" in window
      ? Notification.permission
      : "denied",
  );
  const [notifications, setNotifications] = useState<OpsNotificationItem[]>(() =>
    loadStoredNotifications(surface),
  );
  const [liveToasts, setLiveToasts] = useState<LiveToastItem[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const panelRef = useRef<HTMLDivElement | null>(null);
  const toastTimersRef = useRef<number[]>([]);
  const toastSeqRef = useRef(0);
  const channelRef = useRef<BroadcastChannel | null>(null);

  // Snapshots for diffing live Firestore updates only AFTER initial hydration completes
  const ordersSnapshotRef = useRef<Map<
    string,
    {
      status: string;
      batchCount: number;
      priority: string;
      utrStatus: string;
      pendingActionCount: number;
    }
  > | null>(null);
  const reservationsSetRef = useRef<Set<string> | null>(null);
  const queueSetRef = useRef<Set<string> | null>(null);
  const stockSetRef = useRef<Set<string> | null>(null);

  function getOrderContextLabel(order: {
    type: string;
    tableId?: string;
    roomServiceName?: string;
  }): string {
    if (order.type === "dine-in") {
      if (!order.tableId) return "Dine-In";
      const tableNum = getTableById(order.tableId)?.number;
      return `Table ${tableNum ?? order.tableId}`;
    }
    if (order.type === "room-service") {
      return order.roomServiceName || "Room Service";
    }
    if (order.type === "waiting-lounge") {
      return "Waiting Lounge";
    }
    return "Takeaway";
  }

  // Unlock shared Web Audio context on first user interaction anywhere in app
  useEffect(() => {
    ensureAudioUnlocked();

    return () => {
      toastTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
      toastTimersRef.current = [];
    };
  }, []);

  // Sync notifications read/clear state across open tabs on same surface
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    try {
      const channel = new BroadcastChannel(NOTIF_CHANNEL_NAME);
      channelRef.current = channel;
      channel.onmessage = (event: MessageEvent<{ surface?: string; type?: string; id?: string }>) => {
        const msg = event.data;
        if (!msg || msg.surface !== surface) return;
        if (msg.type === "mark-all-read") {
          setNotifications((prev) => {
            const next = prev.map((entry) => ({ ...entry, read: true }));
            saveStoredNotifications(surface, next);
            return next;
          });
        } else if (msg.type === "clear") {
          setNotifications([]);
          saveStoredNotifications(surface, []);
        } else if (msg.type === "mark-one" && msg.id) {
          setNotifications((prev) => {
            const next = prev.map((entry) =>
              entry.id === msg.id ? { ...entry, read: true } : entry,
            );
            saveStoredNotifications(surface, next);
            return next;
          });
        }
      };
      return () => {
        channel.close();
        channelRef.current = null;
      };
    } catch {
      return undefined;
    }
  }, [surface]);

  // Sync sound preference across components (e.g., KitchenPage button)
  useEffect(() => {
    function handleSoundSync(event: Event) {
      const custom = event as CustomEvent<boolean>;
      if (typeof custom.detail === "boolean") {
        setSoundEnabled(custom.detail);
      }
    }
    window.addEventListener("smart-cafe-ops-sound-change", handleSoundSync);
    return () =>
      window.removeEventListener("smart-cafe-ops-sound-change", handleSoundSync);
  }, []);

  // Refresh relative timestamps when dropdown is open
  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [open]);

  // Close panel on outside click or Escape
  useEffect(() => {
    if (!open) return;
    function handleMouseDown(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function pushLiveEvents(newItems: OpsNotificationItem[], chimeKind: NotificationChimeKind) {
    if (newItems.length === 0) return;

    setNotifications((prev) => {
      const existingIds = new Set(prev.map((entry) => entry.id));
      const deduped = newItems.filter((item) => !existingIds.has(item.id));
      const next = [...deduped, ...prev].slice(0, 60);
      saveStoredNotifications(surface, next);
      return next;
    });

    const toastsToAdd: LiveToastItem[] = newItems.slice(0, 3).map((item) => {
      toastSeqRef.current += 1;
      return {
        ...item,
        toastKey: `${item.id}-${toastSeqRef.current}`,
      };
    });

    setLiveToasts((prev) => [...toastsToAdd, ...prev].slice(0, 3));

    toastsToAdd.forEach((t) => {
      const timerId = window.setTimeout(() => {
        setLiveToasts((current) =>
          current.filter((entry) => entry.toastKey !== t.toastKey),
        );
        toastTimersRef.current = toastTimersRef.current.filter((id) => id !== timerId);
      }, 6500);
      toastTimersRef.current.push(timerId);
    });

    if (soundEnabled) {
      playOperationsChime(chimeKind);
    }

    const head = newItems[0];
    triggerDesktopBrowserNotification(
      head.title,
      head.description,
      head.id,
    );
  }

  // Watch live Orders stream for Admin, Staff, and Kitchen (ONLY after Firestore snapshot hydrates)
  useEffect(() => {
    if (!ordersLoaded) return;

    const nextMap = new Map<
      string,
      {
        status: string;
        batchCount: number;
        priority: string;
        utrStatus: string;
        pendingActionCount: number;
      }
    >();

    for (const order of orders) {
      const submittedBatchUtrs = Object.values(
        order.batchPaymentReferences ?? {},
      ).filter(
        (sub) => sub.verificationStatus === "submitted-pending-verification",
      ).length;

      nextMap.set(order.id, {
        status: order.status,
        batchCount: (order.additionalBatches ?? []).filter(
          (b) => b.status !== "cancelled",
        ).length,
        priority: order.priority ?? "normal",
        utrStatus: `${order.paymentVerificationStatus ?? "not-submitted"}:${submittedBatchUtrs}`,
        pendingActionCount: order.pendingItemActionCount ?? 0,
      });
    }

    if (ordersSnapshotRef.current === null) {
      ordersSnapshotRef.current = nextMap;
      return;
    }

    const prevMap = ordersSnapshotRef.current;
    ordersSnapshotRef.current = nextMap;

    const detected: OpsNotificationItem[] = [];
    let bestChime: NotificationChimeKind = "order";
    const stamp = Date.now();

    for (const order of orders) {
      const curr = nextMap.get(order.id)!;
      const prev = prevMap.get(order.id);
      const needsKitchen = orderRequiresKitchen(order, getItemById);
      const locationLabel = getOrderContextLabel(order);
      const route = getOrderTargetRoute(surface, order.id);

      // 1. Brand-new order arrived
      if (!prev) {
        if (order.status === "completed" || order.status === "cancelled") {
          continue;
        }

        if (surface === "kitchen") {
          if (
            !needsKitchen ||
            !["confirmed", "accepted", "preparing", "ready"].includes(order.status)
          ) {
            continue;
          }
          const isRush = curr.priority === "rush" || curr.priority === "priority";
          if (isRush) bestChime = "urgent";
          detected.push({
            id: `kds-new-${order.id}-${stamp}`,
            category: "orders",
            kind: "order",
            severity: isRush ? "urgent" : "order",
            title: `New Kitchen Ticket #${order.id}`,
            description: `${locationLabel} · ${order.items.length} item(s)${
              isRush ? ` · ${curr.priority.toUpperCase()}` : ""
            }`,
            to: route,
            createdAtMs: stamp,
            read: false,
          });
        } else {
          const isRoomCallPending =
            order.type === "room-service" && order.status === "payment-pending";
          if (isRoomCallPending) bestChime = "urgent";
          detected.push({
            id: `order-new-${order.id}-${stamp}`,
            category: "orders",
            kind: "order",
            severity: isRoomCallPending ? "urgent" : "order",
            title: isRoomCallPending
              ? `Verify Room Service #${order.id}`
              : `New Order #${order.id}`,
            description: `${locationLabel} · ${order.customer?.name || "Guest"} · ${formatCurrency(
              order.totalAmount,
            )}`,
            to: route,
            createdAtMs: stamp,
            read: false,
          });
        }
        continue;
      }

      // 2. Active order was cancelled -> alert Kitchen & Operations immediately so cooking stops
      if (prev.status !== "cancelled" && curr.status === "cancelled") {
        if (surface !== "kitchen" || needsKitchen) {
          bestChime = "urgent";
          detected.push({
            id: `cancel-${order.id}-${stamp}`,
            category: "orders",
            kind: "cancel",
            severity: "urgent",
            title: `Order Cancelled #${order.id}`,
            description:
              surface === "kitchen"
                ? `${locationLabel} · Stop preparation immediately.`
                : `${locationLabel} · Order #${order.id} has been cancelled.`,
            to: route,
            createdAtMs: stamp,
            read: false,
          });
        }
      }

      // 3. Additional / replacement items added to an existing order
      if (curr.batchCount > prev.batchCount) {
        if (surface !== "kitchen" || needsKitchen) {
          bestChime = "urgent";
          detected.push({
            id: `batch-${order.id}-${curr.batchCount}-${stamp}`,
            category: "orders",
            kind: "order",
            severity: "urgent",
            title: `Added Items on #${order.id}`,
            description: `${locationLabel} · Customer added additional/replacement items.`,
            to: route,
            createdAtMs: stamp,
            read: false,
          });
        }
      }

      // 4. Customer acknowledged unavailable item / resolved pending action
      if (
        surface !== "kitchen" &&
        prev.pendingActionCount > 0 &&
        curr.pendingActionCount < prev.pendingActionCount &&
        curr.status !== "cancelled"
      ) {
        detected.push({
          id: `item-ack-${order.id}-${curr.pendingActionCount}-${stamp}`,
          category: "orders",
          kind: "order",
          severity: "ready",
          title: `Unavailable Item Resolved #${order.id}`,
          description: `${locationLabel} · Customer acknowledged unavailable item change.`,
          to: route,
          createdAtMs: stamp,
          read: false,
        });
      }

      // 5. Kitchen priority escalation
      if (
        surface === "kitchen" &&
        curr.priority !== prev.priority &&
        (curr.priority === "rush" || curr.priority === "priority")
      ) {
        bestChime = "urgent";
        detected.push({
          id: `prio-${order.id}-${curr.priority}-${stamp}`,
          category: "orders",
          kind: "order",
          severity: "urgent",
          title: `${curr.priority.toUpperCase()} Priority: #${order.id}`,
          description: `${locationLabel} escalated by floor staff.`,
          to: route,
          createdAtMs: stamp,
          read: false,
        });
      }

      // 6. Kitchen marked order Ready -> alert Staff & Admin to serve
      if (
        surface !== "kitchen" &&
        prev.status !== "ready" &&
        curr.status === "ready"
      ) {
        if (bestChime === "order") bestChime = "ready";
        detected.push({
          id: `ready-${order.id}-${stamp}`,
          category: "orders",
          kind: "ready",
          severity: "ready",
          title: `Order #${order.id} Ready to Serve`,
          description: `${locationLabel} · Kitchen finished preparing items.`,
          to: route,
          createdAtMs: stamp,
          read: false,
        });
      }

      // 7. UPI UTR verification reference submitted -> alert Staff & Admin
      if (
        surface !== "kitchen" &&
        curr.utrStatus !== prev.utrStatus &&
        (order.paymentVerificationStatus === "submitted-pending-verification" ||
          Object.values(order.batchPaymentReferences ?? {}).some(
            (s) => s.verificationStatus === "submitted-pending-verification",
          ))
      ) {
        bestChime = "urgent";
        detected.push({
          id: `utr-${order.id}-${curr.utrStatus}-${stamp}`,
          category: "payments",
          kind: "payment",
          severity: "urgent",
          title: `UPI Reference Submitted #${order.id}`,
          description: `${locationLabel} · Verify payment UTR in ${
            surface === "admin" ? "Payments" : "Live Orders"
          }.`,
          to: surface === "admin" ? "/admin/payments" : route,
          createdAtMs: stamp,
          read: false,
        });
      }
    }

    if (detected.length > 0) {
      pushLiveEvents(detected, bestChime);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, ordersLoaded, surface, getItemById]);

  // Watch Reservations, Waiting Queue, and Low-Stock Inventory (Staff & Admin only, AFTER hydration)
  useEffect(() => {
    if (surface === "kitchen" || !reservationsLoaded) return;

    const nextRes = new Set(
      reservations
        .filter((r) => r.status === "pending" || r.status === "confirmed")
        .map((r) => r.id),
    );
    if (reservationsSetRef.current === null) {
      reservationsSetRef.current = nextRes;
    } else {
      const prevRes = reservationsSetRef.current;
      reservationsSetRef.current = nextRes;
      const newReservations = reservations.filter(
        (r) => nextRes.has(r.id) && !prevRes.has(r.id),
      );
      if (newReservations.length > 0) {
        const stamp = Date.now();
        pushLiveEvents(
          newReservations.map((r) => ({
            id: `res-${r.id}-${stamp}`,
            category: "floor",
            kind: "reservation",
            severity: "order",
            title: `New Table Reservation`,
            description: `${r.customerName} · ${r.partySize} guests on ${r.slot.date} at ${r.slot.startTime}`,
            to: surface === "admin" ? "/admin/reservations" : "/staff/reservations",
            createdAtMs: stamp,
            read: false,
          })),
          "order",
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reservations, reservationsLoaded, surface]);

  useEffect(() => {
    if (surface === "kitchen" || !queueLoaded) return;

    const nextQueue = new Set(
      queue.filter((q) => q.status === "waiting").map((q) => q.id),
    );
    if (queueSetRef.current === null) {
      queueSetRef.current = nextQueue;
    } else {
      const prevQueue = queueSetRef.current;
      queueSetRef.current = nextQueue;
      const newGuests = queue.filter(
        (q) => nextQueue.has(q.id) && !prevQueue.has(q.id),
      );
      if (newGuests.length > 0) {
        const stamp = Date.now();
        pushLiveEvents(
          newGuests.map((q) => ({
            id: `queue-${q.id}-${stamp}`,
            category: "floor",
            kind: "queue",
            severity: "order",
            title: `Waiting Lounge: ${q.queueToken}`,
            description: `Party of ${q.partySize} joined the waiting queue.`,
            to: surface === "admin" ? "/admin/queue" : "/staff/queue",
            createdAtMs: stamp,
            read: false,
          })),
          "order",
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, queueLoaded, surface]);

  useEffect(() => {
    if (surface === "kitchen" || inventoryLoading) return;

    const alertedStock = [...outOfStockItems, ...lowStockItems];
    const nextStock = new Set(alertedStock.map((item) => item.id));

    if (stockSetRef.current === null) {
      stockSetRef.current = nextStock;
    } else {
      const prevStock = stockSetRef.current;
      stockSetRef.current = nextStock;
      const newlyLow = alertedStock.filter((item) => !prevStock.has(item.id));
      if (newlyLow.length > 0) {
        const stamp = Date.now();
        pushLiveEvents(
          newlyLow.map((item) => ({
            id: `stock-${item.id}-${stamp}`,
            category: "floor",
            kind: "stock",
            severity: item.stockQuantity <= 0 ? "urgent" : "order",
            title:
              item.stockQuantity <= 0
                ? `Out of Stock: ${item.name}`
                : `Low Stock Alert: ${item.name}`,
            description: `${item.stockQuantity} ${item.unit} remaining (threshold ${item.lowStockThreshold}).`,
            to: surface === "admin" ? "/admin/inventory" : "/staff/items",
            createdAtMs: stamp,
            read: false,
          })),
          newlyLow.some((item) => item.stockQuantity <= 0) ? "urgent" : "order",
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lowStockItems, outOfStockItems, inventoryLoading, surface]);

  // Live Actionable Queue Counts ("Needs Attention Now")
  const pendingSummary = useMemo(() => {
    if (surface === "kitchen") {
      const kOrders = orders.filter(
        (o) =>
          ["confirmed", "accepted", "preparing", "ready"].includes(o.status) &&
          orderRequiresKitchen(o, getItemById),
      );
      const newTickets = kOrders.filter((o) => o.status === "confirmed").length;
      const rushTickets = kOrders.filter(
        (o) => o.priority === "rush" || o.priority === "priority",
      ).length;
      return {
        totalActionable: newTickets,
        chips: [
          ...(newTickets > 0
            ? [{ label: `${newTickets} New Ticket${newTickets > 1 ? "s" : ""}`, to: "/kitchen", tone: "urgent" }]
            : []),
          ...(rushTickets > 0
            ? [{ label: `${rushTickets} Rush / Priority`, to: "/kitchen", tone: "urgent" }]
            : []),
        ],
      };
    }

    const ordersPath = surface === "admin" ? "/admin/orders" : "/staff/orders";
    const paymentsPath = surface === "admin" ? "/admin/payments" : "/staff/orders";
    const queuePath = surface === "admin" ? "/admin/queue" : "/staff/queue";
    const stockPath = surface === "admin" ? "/admin/inventory" : "/staff/items";

    const roomPendingVerify = orders.filter(
      (o) => o.type === "room-service" && o.status === "payment-pending",
    ).length;
    const readyToServe = orders.filter((o) => o.status === "ready").length;
    const utrPending = orders.filter(
      (o) =>
        o.status !== "cancelled" &&
        (o.paymentVerificationStatus === "submitted-pending-verification" ||
          Object.values(o.batchPaymentReferences ?? {}).some(
            (s) => s.verificationStatus === "submitted-pending-verification",
          )),
    ).length;
    const waitingGuests = queue.filter((q) => q.status === "waiting").length;
    const lowOrOutCount = lowStockItems.length + outOfStockItems.length;

    const chips: { label: string; to: string; tone: string }[] = [];
    if (roomPendingVerify > 0) {
      chips.push({
        label: `${roomPendingVerify} Room Call Verify`,
        to: ordersPath,
        tone: "urgent",
      });
    }
    if (utrPending > 0) {
      chips.push({
        label: `${utrPending} UPI to Verify`,
        to: paymentsPath,
        tone: "urgent",
      });
    }
    if (readyToServe > 0) {
      chips.push({
        label: `${readyToServe} Ready to Serve`,
        to: ordersPath,
        tone: "ready",
      });
    }
    if (waitingGuests > 0) {
      chips.push({
        label: `${waitingGuests} in Waiting Queue`,
        to: queuePath,
        tone: "normal",
      });
    }
    if (lowOrOutCount > 0) {
      chips.push({
        label: `${lowOrOutCount} Low/Out Stock`,
        to: stockPath,
        tone: "urgent",
      });
    }

    return {
      totalActionable: roomPendingVerify + utrPending + readyToServe,
      chips,
    };
  }, [surface, orders, queue, lowStockItems, outOfStockItems, getItemById]);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const badgeNumber = unreadCount > 0 ? unreadCount : pendingSummary.totalActionable;

  const visibleNotifications = useMemo(() => {
    if (activeFilter === "all") return notifications;
    return notifications.filter((n) => n.category === activeFilter);
  }, [notifications, activeFilter]);

  function handleToggleSound() {
    const next = !soundEnabled;
    setSoundEnabled(next);
    saveOpsSoundEnabled(next);
    if (next) {
      playOperationsChime("order");
    }
  }

  async function handleEnableDesktopAlerts() {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    try {
      const perm = await Notification.requestPermission();
      setDesktopPermission(perm);
    } catch {
      // Ignore permission dialog cancellation
    }
  }

  function handleItemClick(item: OpsNotificationItem) {
    setNotifications((prev) => {
      const next = prev.map((entry) =>
        entry.id === item.id ? { ...entry, read: true } : entry,
      );
      saveStoredNotifications(surface, next);
      return next;
    });
    channelRef.current?.postMessage({ surface, type: "mark-one", id: item.id });
    setOpen(false);
    navigate(item.to);
  }

  function handleMarkAllRead() {
    setNotifications((prev) => {
      const next = prev.map((entry) => ({ ...entry, read: true }));
      saveStoredNotifications(surface, next);
      return next;
    });
    channelRef.current?.postMessage({ surface, type: "mark-all-read" });
  }

  function handleClearNotifications() {
    setNotifications([]);
    saveStoredNotifications(surface, []);
    channelRef.current?.postMessage({ surface, type: "clear" });
  }

  function renderItemIcon(item: OpsNotificationItem) {
    switch (item.kind) {
      case "payment":
        return <CreditCard size={16} />;
      case "cancel":
        return <Ban size={16} />;
      case "stock":
        return <Package size={16} />;
      case "queue":
        return <Clock3 size={16} />;
      case "reservation":
        return <CalendarClock size={16} />;
      case "ready":
        return <ChefHat size={16} />;
      default:
        return item.severity === "urgent" ? <Flame size={16} /> : <ShoppingBag size={16} />;
    }
  }

  return (
    <>
      <div className="ops-notif-wrapper" ref={panelRef}>
        <button
          type="button"
          className={`ops-notif-trigger ${
            unreadCount > 0
              ? "has-unread"
              : badgeNumber > 0
                ? "has-unread is-action-only"
                : ""
          }`}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`Notifications (${badgeNumber})`}
          onClick={() => {
            setNowMs(Date.now());
            setOpen((prev) => !prev);
          }}
        >
          {unreadCount > 0 ? <BellRing size={16} /> : <Bell size={16} />}
          <span className="hide-sm">Alerts</span>
          {badgeNumber > 0 && (
            <span className="ops-notif-badge">{badgeNumber > 99 ? "99+" : badgeNumber}</span>
          )}
        </button>

        {open && (
          <div
            className="ops-notif-panel"
            role="dialog"
            aria-label="Live Operations Notifications"
          >
            <div className="ops-notif-head">
              <div className="ops-notif-head-title">
                <strong>
                  {surface === "kitchen"
                    ? "Kitchen Live Alerts"
                    : surface === "admin"
                      ? "Admin Operations Alerts"
                      : "Staff Floor Alerts"}
                </strong>
                <span>
                  {unreadCount > 0
                    ? `${unreadCount} unread alert${unreadCount > 1 ? "s" : ""}`
                    : "Monitoring live orders & updates"}
                </span>
              </div>

              <div className="ops-notif-head-actions">
                <button
                  type="button"
                  onClick={handleToggleSound}
                  className={`ops-notif-icon-btn ${soundEnabled ? "" : "is-muted"}`}
                  title={soundEnabled ? "Mute alert chimes" : "Enable alert chimes"}
                >
                  {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                  <span>{soundEnabled ? "Sound" : "Muted"}</span>
                </button>

                {desktopPermission === "default" && (
                  <button
                    type="button"
                    onClick={() => void handleEnableDesktopAlerts()}
                    className="ops-notif-icon-btn"
                    title="Enable browser popup notifications when tab is in background"
                  >
                    Desktop
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="ops-notif-icon-btn"
                  aria-label="Close notifications"
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            {pendingSummary.chips.length > 0 && (
              <div className="ops-notif-summary-bar">
                {pendingSummary.chips.map((chip) => (
                  <Link
                    key={chip.label}
                    to={chip.to}
                    onClick={() => setOpen(false)}
                    className={`ops-notif-summary-chip ${chip.tone}`}
                  >
                    <span>{chip.label}</span>
                  </Link>
                ))}
              </div>
            )}

            <div className="ops-notif-toolbar">
              <div className="ops-notif-filters">
                <button
                  type="button"
                  className={`ops-notif-filter-btn ${activeFilter === "all" ? "is-active" : ""}`}
                  onClick={() => setActiveFilter("all")}
                >
                  All ({notifications.length})
                </button>
                <button
                  type="button"
                  className={`ops-notif-filter-btn ${activeFilter === "orders" ? "is-active" : ""}`}
                  onClick={() => setActiveFilter("orders")}
                >
                  Orders
                </button>
                {surface !== "kitchen" && (
                  <>
                    <button
                      type="button"
                      className={`ops-notif-filter-btn ${activeFilter === "payments" ? "is-active" : ""}`}
                      onClick={() => setActiveFilter("payments")}
                    >
                      Payments
                    </button>
                    <button
                      type="button"
                      className={`ops-notif-filter-btn ${activeFilter === "floor" ? "is-active" : ""}`}
                      onClick={() => setActiveFilter("floor")}
                    >
                      Floor &amp; Stock
                    </button>
                  </>
                )}
              </div>

              {notifications.length > 0 && (
                <div className="ops-notif-bulk-actions">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      className="ops-notif-text-btn"
                      onClick={handleMarkAllRead}
                    >
                      <CheckCheck
                        size={12}
                        style={{ display: "inline", verticalAlign: "-2px", marginRight: "3px" }}
                      />
                      Read all
                    </button>
                  )}
                  <button
                    type="button"
                    className="ops-notif-text-btn"
                    onClick={handleClearNotifications}
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            <div className="ops-notif-list">
              {visibleNotifications.length === 0 ? (
                <div className="ops-notif-empty">
                  No recent events in this view. New orders, cancellations, payments,
                  reservations, queue arrivals, and stock warnings appear here live with an alert chime.
                </div>
              ) : (
                visibleNotifications.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`ops-notif-item ${item.read ? "" : "is-unread"}`}
                    onClick={() => handleItemClick(item)}
                    style={{ textAlign: "left", borderRight: "none", borderLeft: "none", borderTop: "none" }}
                  >
                    <div className={`ops-notif-item-icon severity-${item.severity}`}>
                      {renderItemIcon(item)}
                    </div>

                    <div className="ops-notif-item-body">
                      <div className="ops-notif-item-top">
                        <strong>{item.title}</strong>
                        <span className="ops-notif-item-time">
                          {formatRelativeTime(item.createdAtMs, nowMs)}
                        </span>
                      </div>
                      <p className="ops-notif-item-desc">{item.description}</p>
                    </div>

                    {!item.read && <span className="ops-notif-unread-dot" />}
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* LIVE POPUP TOASTS */}
      {liveToasts.length > 0 && (
        <div className="ops-toast-stack" aria-live="polite">
          {liveToasts.map((toast) => (
            <div
              key={toast.toastKey}
              className={`ops-toast-card severity-${toast.severity}`}
            >
              <div className="ops-toast-icon" aria-hidden="true">
                {toast.severity === "urgent" ? (
                  <AlertTriangle size={16} />
                ) : toast.severity === "ready" ? (
                  <ChefHat size={16} />
                ) : (
                  <BellRing size={16} />
                )}
              </div>

              <div
                className="ops-toast-content"
                role="button"
                tabIndex={0}
                onClick={() => {
                  setLiveToasts((curr) =>
                    curr.filter((t) => t.toastKey !== toast.toastKey),
                  );
                  handleItemClick(toast);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setLiveToasts((curr) =>
                      curr.filter((t) => t.toastKey !== toast.toastKey),
                    );
                    handleItemClick(toast);
                  }
                }}
              >
                <strong>{toast.title}</strong>
                <p>{toast.description}</p>
              </div>

              <button
                type="button"
                className="ops-toast-close"
                aria-label="Dismiss notification"
                onClick={() =>
                  setLiveToasts((curr) =>
                    curr.filter((t) => t.toastKey !== toast.toastKey),
                  )
                }
              >
                <X size={15} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
