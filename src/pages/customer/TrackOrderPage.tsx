import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChefHat,
  Clock,
  Gamepad2,
  Gift,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";

import { useOrder } from "../../context/OrderContext";
import { useTable } from "../../context/TableContext";
import { useSettings } from "../../context/SettingsContext";
import { customerDb } from "../../firebase";
import {
  subscribeToPublicOrderTrack,
  type PublicOrderTrack,
} from "../../services/orderTrackFirestore";
import { formatCurrency } from "../../utils/formatCurrency";
import type { OrderStatus } from "../../types/Order";
import "./TrackOrderPage.css";

interface TrackStep {
  key: OrderStatus;
  label: string;
  description: string;
}

const STANDARD_STEPS: TrackStep[] = [
  { key: "confirmed", label: "Order Confirmed", description: "Order confirmed & queued" },
  { key: "accepted", label: "Accepted", description: "Kitchen has accepted your order" },
  { key: "preparing", label: "Preparing", description: "Freshly being cooked" },
  { key: "ready", label: "Ready", description: "Ready for pickup or serving" },
  { key: "served", label: "Served", description: "Delivered to you" },
  { key: "completed", label: "Completed", description: "Order completed" },
];

const ROOM_STEPS: TrackStep[] = [
  { key: "payment-pending", label: "Verifying Room Call", description: "Call verification in progress" },
  ...STANDARD_STEPS,
];

const STATUS_RANK: Record<OrderStatus, number> = {
  created: -1,
  "payment-pending": -1,
  confirmed: 0,
  accepted: 1,
  preparing: 2,
  ready: 3,
  served: 4,
  completed: 5,
  cancelled: -2,
};

function formatOrderTypeLabel(type: PublicOrderTrack["type"]): string {
  switch (type) {
    case "dine-in":
      return "Dine-In";
    case "waiting-lounge":
      return "Waiting Lounge";
    case "room-service":
      return "Room Service";
    default:
      return "Takeaway";
  }
}

function formatPrepPill(prep: string, itemStatus?: string): string {
  if (itemStatus === "cancelled") return "Cancelled";
  if (itemStatus === "unavailable") return "Unavailable";
  return prep ? prep.charAt(0).toUpperCase() + prep.slice(1) : "Queued";
}

export default function TrackOrderPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryOrderId =
    searchParams.get("orderId")?.trim().replace(/^#/, "").toUpperCase() || "";
  const [inputValue, setInputValue] = useState(queryOrderId);
  const [trackState, setTrackState] = useState<{
    orderId: string;
    track: PublicOrderTrack | null;
    error: string;
  } | null>(null);

  const { getOrderById, orders } = useOrder();
  const { getTableById } = useTable();
  const { settings } = useSettings();

  const activeOrderId = queryOrderId;
  const localOrOwnerOrder = activeOrderId ? getOrderById(activeOrderId) : undefined;
  const publicTrack =
    trackState && trackState.orderId === activeOrderId ? trackState.track : null;
  const lookupError =
    trackState && trackState.orderId === activeOrderId ? trackState.error : "";
  const loading = Boolean(
    activeOrderId && (!trackState || trackState.orderId !== activeOrderId),
  );

  useEffect(() => {
    if (!activeOrderId) return;

    const unsub = subscribeToPublicOrderTrack(
      activeOrderId,
      (track) => {
        setTrackState({ orderId: activeOrderId, track, error: "" });
      },
      (err) => {
        setTrackState({
          orderId: activeOrderId,
          track: null,
          error: err.message || "Unable to fetch live order status.",
        });
      },
      customerDb,
    );

    return () => unsub();
  }, [activeOrderId]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = inputValue.trim().replace(/^#/, "").toUpperCase();
    if (!cleaned) return;
    setSearchParams({ orderId: cleaned });
  }

  const resolvedTrack: PublicOrderTrack | null =
    publicTrack ??
    (localOrOwnerOrder
      ? {
          id: localOrOwnerOrder.id,
          type: localOrOwnerOrder.type,
          status: localOrOwnerOrder.status,
          paymentStatus: localOrOwnerOrder.paymentStatus,
          paymentMethod: localOrOwnerOrder.paymentMethod,
          subtotal: localOrOwnerOrder.subtotal,
          taxAmount: localOrOwnerOrder.taxAmount,
          totalAmount: localOrOwnerOrder.totalAmount,
          itemCount: localOrOwnerOrder.items.reduce((s, i) => s + i.quantity, 0),
          tableId: localOrOwnerOrder.tableId,
          tableLabel: localOrOwnerOrder.tableId
            ? String(getTableById(localOrOwnerOrder.tableId)?.number ?? localOrOwnerOrder.tableId)
            : undefined,
          roomServiceName: localOrOwnerOrder.roomServiceName,
          itemsSummary: localOrOwnerOrder.items.map((item) => ({
            name: item.name,
            quantity: item.quantity,
            prepStatus: item.prepStatus || "queued",
            itemStatus: item.itemStatus,
          })),
          createdAt: localOrOwnerOrder.createdAt,
          updatedAt: localOrOwnerOrder.updatedAt || localOrOwnerOrder.createdAt,
        }
      : null);

  const steps =
    resolvedTrack?.type === "room-service" ? ROOM_STEPS : STANDARD_STEPS;
  const currentRank = resolvedTrack
    ? (STATUS_RANK[resolvedTrack.status] ?? 0)
    : -1;
  const recentOrderIds = orders.slice(0, 4).map((o) => o.id);
  const tableDisplay = resolvedTrack
    ? resolvedTrack.type === "room-service"
      ? resolvedTrack.roomServiceName || "Room Delivery"
      : resolvedTrack.tableLabel
        ? `Table ${resolvedTrack.tableLabel}`
        : resolvedTrack.type === "takeaway"
          ? "Pickup Counter"
          : "Lounge"
    : "—";

  return (
    <div className="stitch-track-page">
      <div className="stitch-track-container">
        {/* TOP HERO / SEARCH HEADER */}
        <section className="stitch-track-search-card">
          <div className="stitch-track-search-top">
            <div>
              <span className="stitch-eyebrow">LIVE ORDER TRACKER</span>
              <h1>Track Your Order</h1>
              <p>
                Enter your Order ID (like <strong>ARDT1426-2</strong>) to see
                live kitchen prep, payment &amp; pickup updates.
              </p>
            </div>
            <div className="stitch-track-hero-icon" aria-hidden="true">
              <ChefHat size={24} />
            </div>
          </div>

          <form onSubmit={handleSubmit} className="stitch-track-form">
            <div className="stitch-track-input-wrap">
              <Search size={18} />
              <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="Enter Order ID (e.g. ARDT1426-2)"
                aria-label="Order ID"
              />
            </div>
            <button type="submit" className="stitch-btn-dark">
              Track Status <ArrowRight size={16} />
            </button>
          </form>

          {recentOrderIds.length > 0 && (
            <div className="stitch-track-quick-chips">
              <span>Your recent orders:</span>
              {recentOrderIds.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`stitch-quick-chip${activeOrderId === id ? " is-active" : ""}`}
                  onClick={() => {
                    setInputValue(id);
                    setSearchParams({ orderId: id });
                  }}
                >
                  #{id}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* TRACKING DETAILS */}
        {activeOrderId && (
          <div className="stitch-track-grid">
            <div className="stitch-track-main">
              {loading && !resolvedTrack ? (
                <div className="stitch-card stitch-track-state">
                  <Clock size={22} />
                  <p>Checking live status for Order #{activeOrderId}...</p>
                </div>
              ) : !resolvedTrack ? (
                <div className="stitch-card stitch-track-state">
                  <Sparkles size={22} />
                  <h3>Order #{activeOrderId} not synced yet</h3>
                  <p>
                    {lookupError ||
                      "Please double-check your Order ID from your WhatsApp message or bill receipt, or view your signed-in Orders."}
                  </p>
                  <div className="stitch-track-empty-actions">
                    <Link to="/orders" className="stitch-btn-dark">
                      View My Orders
                    </Link>
                    <Link to="/menu" className="stitch-btn-soft">
                      Order Fresh Food
                    </Link>
                  </div>
                </div>
              ) : (
                <>
                  {/* METADATA + ITEMS CARD */}
                  <section className="stitch-card">
                    <div className="stitch-track-card-head">
                      <div>
                        <span className="stitch-eyebrow">
                          {new Date(resolvedTrack.createdAt).toLocaleString("en-IN", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </span>
                        <h2 className="stitch-mono-title">Order #{resolvedTrack.id}</h2>
                      </div>
                      <span
                        className={`stitch-status-pill is-${
                          resolvedTrack.status === "cancelled"
                            ? "danger"
                            : resolvedTrack.status === "completed" ||
                                resolvedTrack.status === "ready" ||
                                resolvedTrack.status === "served"
                              ? "success"
                              : "warm"
                        }`}
                      >
                        {resolvedTrack.status.replace(/-/g, " ").toUpperCase()}
                      </span>
                    </div>

                    <div className="stitch-inset-grid-4">
                      <div className="stitch-inset-tile">
                        <small>Order Type</small>
                        <strong>{formatOrderTypeLabel(resolvedTrack.type)}</strong>
                      </div>
                      <div className="stitch-inset-tile">
                        <small>Service Point</small>
                        <strong>{tableDisplay}</strong>
                      </div>
                      <div className="stitch-inset-tile">
                        <small>Payment</small>
                        <strong
                          style={{
                            color:
                              resolvedTrack.paymentStatus === "paid"
                                ? "#1B6B46"
                                : "#994700",
                          }}
                        >
                          {resolvedTrack.paymentStatus.toUpperCase()} ·{" "}
                          {resolvedTrack.paymentMethod.toUpperCase()}
                        </strong>
                      </div>
                      <div className="stitch-inset-tile">
                        <small>Total Amount</small>
                        <strong className="stitch-mono">
                          {formatCurrency(resolvedTrack.totalAmount)}
                        </strong>
                      </div>
                    </div>

                    <div className="stitch-track-items-section">
                      <h3>
                        Items Ordered ({resolvedTrack.itemsSummary.length})
                      </h3>
                      <div className="stitch-track-items-list">
                        {resolvedTrack.itemsSummary.map((item, idx) => (
                          <div key={`${item.name}-${idx}`} className="stitch-track-item-row">
                            <span className="stitch-track-item-name">
                              <strong>{item.quantity}×</strong> {item.name}
                            </span>
                            <span
                              className={`stitch-prep-chip is-${item.itemStatus || item.prepStatus}`}
                            >
                              {formatPrepPill(item.prepStatus, item.itemStatus)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </section>

                  {/* NUMBERED PROGRESS TIMELINE */}
                  <section className="stitch-card">
                    <div className="stitch-track-timeline-head">
                      <h2>Track Your Order</h2>
                      <span className="stitch-live-badge">Live Sync</span>
                    </div>

                    {resolvedTrack.status === "cancelled" ? (
                      <div className="stitch-cancelled-box">
                        This order was cancelled. If a payment was deducted, please
                        contact {settings.restaurantName || "our counter staff"}.
                      </div>
                    ) : (
                      <div className="stitch-step-timeline">
                        {steps.map((step, index) => {
                          const stepRank = STATUS_RANK[step.key] ?? index;
                          const isDone =
                            currentRank >= stepRank && stepRank >= 0;
                          const isCurrent = resolvedTrack.status === step.key;
                          return (
                            <div
                              key={step.key}
                              className={`stitch-step-row${isDone ? " is-done" : ""}${
                                isCurrent ? " is-current" : ""
                              }`}
                            >
                              <div className="stitch-step-circle">
                                {isDone && !isCurrent ? (
                                  <Check size={14} strokeWidth={2.75} />
                                ) : (
                                  <span>{index + 1}</span>
                                )}
                              </div>
                              <div className="stitch-step-copy">
                                <strong>{step.label}</strong>
                                <small>{step.description}</small>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </>
              )}
            </div>

            {/* RIGHT SIDEBAR: ORDER MORE + ALL CUSTOMER OPERATIONS */}
            <aside className="stitch-track-side">
              <div className="stitch-dark-card">
                <span className="stitch-dark-eyebrow">HUNGRY FOR MORE?</span>
                <h3>Order Food or Add Items</h3>
                <p>
                  Browse fresh bakes, hot drinks, desserts, and snacks from{" "}
                  {settings.restaurantName || "Aroma Bakery"}.
                </p>
                <div className="stitch-dark-card-actions">
                  {localOrOwnerOrder &&
                  localOrOwnerOrder.status !== "completed" &&
                  localOrOwnerOrder.status !== "cancelled" ? (
                    <Link
                      to={`/menu?addToOrder=${encodeURIComponent(localOrOwnerOrder.id)}`}
                      className="stitch-btn-orange"
                    >
                      <Plus size={16} /> Add More to Order #{localOrOwnerOrder.id}
                    </Link>
                  ) : (
                    <Link to="/menu" className="stitch-btn-orange">
                      <ShoppingBag size={16} /> Order Online Now
                    </Link>
                  )}
                  <Link to="/orders" className="stitch-btn-dark-outline">
                    View Full My Orders
                  </Link>
                </div>
              </div>

              <div className="stitch-card stitch-ops-card">
                <h3>Customer Quick Actions</h3>
                <div className="stitch-ops-list">
                  <Link to="/menu" className="stitch-ops-row">
                    <span className="stitch-ops-icon">
                      <UtensilsCrossed size={16} />
                    </span>
                    <div>
                      <strong>Explore Menu</strong>
                      <small>Place a fresh dine-in or takeaway order</small>
                    </div>
                    <ArrowRight size={15} />
                  </Link>
                  <Link to="/reserve-table" className="stitch-ops-row">
                    <span className="stitch-ops-icon">
                      <CalendarDays size={16} />
                    </span>
                    <div>
                      <strong>Reserve a Table</strong>
                      <small>Book your spot for lunch or dinner</small>
                    </div>
                    <ArrowRight size={15} />
                  </Link>
                  <Link to="/games" className="stitch-ops-row">
                    <span className="stitch-ops-icon">
                      <Gamepad2 size={16} />
                    </span>
                    <div>
                      <strong>Cafe Games Zone</strong>
                      <small>Play solo or with friends while you wait</small>
                    </div>
                    <ArrowRight size={15} />
                  </Link>
                  {settings.luckyDrawEnabled && (
                    <Link to="/lucky-draw" className="stitch-ops-row">
                      <span className="stitch-ops-icon">
                        <Gift size={16} />
                      </span>
                      <div>
                        <strong>Lucky Draw</strong>
                        <small>Enter eligible orders to win prizes</small>
                      </div>
                      <ArrowRight size={15} />
                    </Link>
                  )}
                </div>
              </div>
            </aside>
          </div>
        )}

        {!activeOrderId && (
          <div className="stitch-track-actions-grid">
            <Link to="/menu" className="stitch-card stitch-action-tile">
              <div className="stitch-ops-icon">
                <UtensilsCrossed size={20} />
              </div>
              <h3>Order Food Online</h3>
              <p>Fresh cakes, snacks, coffee &amp; cold beverages ready fast.</p>
              <span className="stitch-inline-cta">
                Browse Menu <ArrowRight size={15} />
              </span>
            </Link>
            <Link to="/reserve-table" className="stitch-card stitch-action-tile">
              <div className="stitch-ops-icon">
                <CalendarDays size={20} />
              </div>
              <h3>Reserve a Table</h3>
              <p>Pick your preferred time slot &amp; table in seconds.</p>
              <span className="stitch-inline-cta">
                Book Table <ArrowRight size={15} />
              </span>
            </Link>
            <Link to="/games" className="stitch-card stitch-action-tile">
              <div className="stitch-ops-icon">
                <Gamepad2 size={20} />
              </div>
              <h3>Play Cafe Games</h3>
              <p>Enjoy mini-games while waiting for fresh kitchen prep.</p>
              <span className="stitch-inline-cta">
                Play Now <ArrowRight size={15} />
              </span>
            </Link>
            <Link to="/lucky-draw" className="stitch-card stitch-action-tile">
              <div className="stitch-ops-icon">
                <Gift size={20} />
              </div>
              <h3>Lucky Draw</h3>
              <p>Check active campaigns, rules &amp; winners list.</p>
              <span className="stitch-inline-cta">
                Open Lucky Draw <ArrowRight size={15} />
              </span>
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
