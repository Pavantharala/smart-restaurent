import {
  AlertCircle,
  Check,
  CircleX,
  Clock,
  CupSoda,
  Flame,
  PackageCheck,
  Play,
  Printer,
  RefreshCw,
  Utensils,
} from "lucide-react";

import type {
  KitchenPrepStatus,
  KitchenPriority,
  Order,
  OrderItem,
} from "../../types/Order";
import { formatCurrency } from "../../utils/formatCurrency";
import type { PartitionedOrderItem } from "../../utils/kitchenItems";
import { isStaffCounterItem } from "../../utils/kitchenItems";
import { isItemUnavailableOrCancelled } from "../../utils/orderCancellation";
import OrderItemThumbnail from "../orders/OrderItemThumbnail";
import MarkItemUnavailableButton from "../orders/MarkItemUnavailableButton";
import { useMenu } from "../../context/MenuContext";

import "./KitchenOrderCard.css";

interface KitchenOrderCardProps {
  order: Order;
  kitchenItems?: PartitionedOrderItem[];
  staffCounterItems?: OrderItem[];
  currentTimeMs?: number;
  hideFinancials?: boolean;
  canCancelOrder?: boolean;
  readOnly?: boolean;
  onAccept: (orderId: string) => void;
  onCancel: (orderId: string) => void;
  onStartPreparing: (orderId: string) => void;
  onMarkReady: (orderId: string) => void;
  onMarkServed: (orderId: string) => void;
  onMarkItemUnavailable?: (
    orderId: string,
    itemIndex: number,
    reason: string,
    targetType?: "original" | "batch",
    batchId?: string,
  ) => Promise<void>;
  onUpdateItemPrepStatus?: (input: {
    orderId: string;
    targetType: "original" | "batch";
    batchId?: string;
    itemIndex: number;
    prepStatus: KitchenPrepStatus;
  }) => Promise<void>;
  onChangePriority?: (
    orderId: string,
    priority: KitchenPriority,
  ) => Promise<void>;
  onPrintKot?: (order: Order) => void;
}

const PREP_STEPS: { id: KitchenPrepStatus; label: string }[] = [
  { id: "accepted", label: "Accept" },
  { id: "preparing", label: "Preparing" },
  { id: "ready", label: "Ready" },
  { id: "served", label: "Served" },
];

const PREP_FLOW_ORDER: KitchenPrepStatus[] = [
  "queued",
  "accepted",
  "preparing",
  "ready",
  "served",
  "completed",
];

function getNextPrepStep(current: KitchenPrepStatus): KitchenPrepStatus | null {
  const idx = PREP_FLOW_ORDER.indexOf(current);
  if (idx < 0 || idx >= PREP_FLOW_ORDER.length - 1) return null;
  return PREP_FLOW_ORDER[idx + 1];
}

function getStatusLabel(status: Order["status"]): string {
  switch (status) {
    case "confirmed":
      return "Confirmed";
    case "accepted":
      return "Accepted";
    case "preparing":
      return "Preparing";
    case "ready":
      return "Ready";
    case "served":
      return "Served";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    default:
      return status;
  }
}

function getStatusClass(status: Order["status"]): string {
  switch (status) {
    case "confirmed":
      return "confirmed";
    case "accepted":
      return "accepted";
    case "preparing":
      return "preparing";
    case "ready":
      return "ready";
    case "served":
      return "served";
    default:
      return "";
  }
}

export default function KitchenOrderCard({
  order,
  kitchenItems,
  staffCounterItems = [],
  currentTimeMs,
  hideFinancials = false,
  canCancelOrder = true,
  readOnly = false,
  onAccept,
  onCancel,
  onStartPreparing,
  onMarkReady,
  onMarkServed,
  onMarkItemUnavailable,
  onUpdateItemPrepStatus,
  onChangePriority,
  onPrintKot,
}: KitchenOrderCardProps) {
  const { getItemById } = useMenu();
  const statusClass = getStatusClass(order.status);
  const effectivePriority: KitchenPriority = order.priority ?? "normal";
  const elapsedMinutes = currentTimeMs
    ? Math.max(
        0,
        Math.floor(
          (currentTimeMs - new Date(order.createdAt).getTime()) / 60_000,
        ),
      )
    : null;

  const itemsForKitchen: PartitionedOrderItem[] =
    kitchenItems ??
    order.items.map((item, originalIndex) => ({ item, originalIndex }));

  const canModifyItems =
    !readOnly &&
    order.status !== "completed" &&
    order.status !== "cancelled";

  const activeAdditionalFoodBatches = (order.additionalBatches ?? [])
    .filter(
      (batch) =>
        batch.status !== "cancelled" &&
        (order.type !== "takeaway" ||
          batch.status !== "payment-pending" ||
          batch.isReplacement),
    )
    .map((batch) => ({
      batch,
      foodItems: batch.items
        .map((item, itemIndex) => ({ item, itemIndex }))
        .filter((entry) => !isStaffCounterItem(entry.item, getItemById)),
    }))
    .filter((entry) => entry.foodItems.length > 0);

  const hasReplacementBatch = activeAdditionalFoodBatches.some(
    (entry) => entry.batch.isReplacement,
  );
  const hasAdditionalBatch = activeAdditionalFoodBatches.some(
    (entry) => !entry.batch.isReplacement,
  );

  // Count kitchen food preparation progress
  const activeKitchenFoodEntries = [
    ...itemsForKitchen.map((e) => e.item),
    ...activeAdditionalFoodBatches.flatMap((b) =>
      b.foodItems.map((e) => e.item),
    ),
  ].filter((item) => !isItemUnavailableOrCancelled(item));

  const readyOrDoneCount = activeKitchenFoodEntries.filter(
    (item) =>
      item.prepStatus === "ready" || item.prepStatus === "completed",
  ).length;

  return (
    <article
      className={`kitchen-order-card priority-${effectivePriority}`}
    >
      <div className="kitchen-order-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <h3 style={{ margin: 0 }}>{order.id}</h3>

            <span className={`kitchen-priority-badge ${effectivePriority}`}>
              {effectivePriority === "rush" && <Flame size={12} />}
              {effectivePriority === "priority" && <AlertCircle size={12} />}
              {effectivePriority === "rush"
                ? "RUSH"
                : effectivePriority === "priority"
                  ? "PRIORITY"
                  : "Normal"}
            </span>

            {elapsedMinutes !== null && !readOnly && (
              <span
                className={`kitchen-wait-badge ${
                  elapsedMinutes >= 20 ? "overdue" : ""
                }`}
              >
                <Clock size={12} />
                {elapsedMinutes}m wait
              </span>
            )}
          </div>

          <p className="kitchen-order-time" style={{ marginTop: "6px" }}>
            <Clock size={15} />
            {new Date(order.createdAt).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
            {activeKitchenFoodEntries.length > 0 && (
              <span style={{ marginLeft: "10px", fontWeight: 700 }}>
                · Prep: {readyOrDoneCount}/{activeKitchenFoodEntries.length} Ready
              </span>
            )}
          </p>
        </div>

        <div className="kitchen-kds-badges">
          {canModifyItems && onChangePriority && (
            <div className="kitchen-priority-controls" aria-label="Order Priority">
              {(["normal", "priority", "rush"] as KitchenPriority[]).map((level) => (
                <button
                  key={level}
                  type="button"
                  className={`kitchen-priority-btn ${
                    effectivePriority === level ? `active ${level}` : ""
                  }`}
                  onClick={() => void onChangePriority(order.id, level)}
                >
                  {level.toUpperCase()}
                </button>
              ))}
            </div>
          )}

          <span className={`kitchen-order-status ${statusClass}`}>
            {getStatusLabel(order.status)}
          </span>

          {onPrintKot && (
            <button
              type="button"
              onClick={() => onPrintKot(order)}
              title="Print Kitchen KOT (Item & Quantity only)"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                padding: "5px 10px",
                borderRadius: "8px",
                border: "1px solid #0f766e",
                background: "#f0fdfa",
                color: "#0f766e",
                font: "inherit",
                fontSize: "12px",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              <Printer size={13} />
              KOT
            </button>
          )}
        </div>
      </div>

      <div className="kitchen-order-customer">
        {order.customer?.name && <strong>{order.customer.name}</strong>}

        <span>
          {order.type === "dine-in"
            ? `Dine-in${order.tableId ? ` • Table ${order.tableId}` : ""}`
            : order.type === "room-service"
              ? `Room Service${order.roomServiceName ? ` • ${order.roomServiceName}` : ""}`
              : order.type === "waiting-lounge"
                ? "Waiting Lounge"
                : "Takeaway"}
          {order.reservationId ? " • Reserved Guest" : ""}
        </span>
      </div>

      {activeAdditionalFoodBatches.length > 0 && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "6px",
            marginTop: "8px",
          }}
        >
          {activeAdditionalFoodBatches.map(({ batch }, idx) => (
            <span
              key={`summary-${batch.id}`}
              style={{
                fontSize: "11px",
                fontWeight: 700,
                padding: "3px 9px",
                borderRadius: "999px",
                background:
                  batch.serviceType === "takeaway" ? "#fef3c7" : "#e0f2fe",
                color:
                  batch.serviceType === "takeaway" ? "#92400e" : "#075985",
                border:
                  batch.serviceType === "takeaway"
                    ? "1px solid #f59e0b"
                    : "1px solid #7dd3fc",
              }}
            >
              Added Batch #{idx + 1}:{" "}
              {batch.serviceType === "takeaway"
                ? "TAKEAWAY PARCEL"
                : order.type === "dine-in"
                  ? "DINE-IN (SERVE AT TABLE)"
                  : "ADDED"}
            </span>
          ))}
        </div>
      )}

      {/* Replacement / Additional Item Alerts */}
      {hasReplacementBatch && (
        <div
          style={{
            marginTop: "10px",
            padding: "9px 12px",
            borderRadius: "10px",
            background: "rgba(124, 45, 18, 0.1)",
            border: "1px solid rgba(124, 45, 18, 0.35)",
            color: "#7c2d12",
            fontSize: "12px",
            fontWeight: 700,
            display: "flex",
            alignItems: "center",
            gap: "7px",
          }}
        >
          <RefreshCw size={14} />
          Customer Replacement Order Added — prioritize freshly requested replacement items below.
        </div>
      )}

      {hasAdditionalBatch && !hasReplacementBatch && (
        <div
          style={{
            marginTop: "10px",
            padding: "9px 12px",
            borderRadius: "10px",
            background: "rgba(37, 99, 235, 0.1)",
            border: "1px solid rgba(37, 99, 235, 0.3)",
            color: "#1e40af",
            fontSize: "12px",
            fontWeight: 700,
          }}
        >
          + New Additional Food Items Added — see highlighted batch below.
        </div>
      )}

      {(order.pendingItemActionCount ?? 0) > 0 && (
        <div
          style={{
            marginTop: "10px",
            padding: "9px 12px",
            borderRadius: "10px",
            background: "rgba(217, 119, 6, 0.14)",
            color: "#92400e",
            fontSize: "12px",
            fontWeight: 700,
          }}
        >
          {order.pendingItemActionCount} item(s) marked unavailable — customer
          notified to continue or replace.
        </div>
      )}

      {/* Order items (Kitchen items only) */}
      <div className="kitchen-order-items">
        <h4>
          <Utensils size={16} />
          Kitchen Items
        </h4>

        {itemsForKitchen.length === 0 ? (
          <p className="kitchen-items-empty-note">
            No kitchen food items in base order — check additional items batch.
          </p>
        ) : (
          itemsForKitchen.map(({ item, originalIndex }) => {
            const isUnavailableOrCancelled = isItemUnavailableOrCancelled(item);
            const isWaitingCustomer =
              item.itemStatus === "unavailable" && !item.customerAcknowledgedAt;
            const currentPrep: KitchenPrepStatus = item.prepStatus ?? "queued";

            return (
              <div
                className="kitchen-order-item"
                key={`${item.lineId ?? item.menuItemId}-${originalIndex}`}
                style={{
                  flexDirection: "column",
                  alignItems: "stretch",
                  gap: "8px",
                  ...(isUnavailableOrCancelled
                    ? {
                        opacity: 0.72,
                        background: "rgba(180, 35, 24, 0.04)",
                        padding: "10px",
                        borderRadius: "10px",
                      }
                    : {}),
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: "12px",
                  }}
                >
                  <div className="kitchen-order-item-left">
                    <OrderItemThumbnail item={item} size="md" />

                    <div>
                      <strong
                        style={
                          isUnavailableOrCancelled
                            ? { textDecoration: "line-through" }
                            : undefined
                        }
                      >
                        {item.quantity} × {item.name}
                      </strong>

                      {isUnavailableOrCancelled && (
                        <div
                          style={{
                            marginTop: "4px",
                            fontSize: "12px",
                            color: "#b42318",
                            fontWeight: 600,
                          }}
                        >
                          {isWaitingCustomer
                            ? "Marked Unavailable (Awaiting Customer)"
                            : "Cancelled"}
                          {item.cancellationReason
                            ? ` · Reason: ${item.cancellationReason}`
                            : ""}
                        </div>
                      )}

                      {item.customizations && item.customizations.length > 0 && (
                        <ul className="kitchen-customizations">
                          {item.customizations.map(
                            (customization, customizationIndex) => (
                              <li
                                key={`${customization.name}-${customizationIndex}`}
                              >
                                {customization.name}
                              </li>
                            ),
                          )}
                        </ul>
                      )}

                      {item.specialInstructions && (
                        <p className="kitchen-special-instructions">
                          Note: {item.specialInstructions}
                        </p>
                      )}
                    </div>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "flex-end",
                      gap: "6px",
                    }}
                  >
                    {!hideFinancials && (
                      <span
                        style={
                          isUnavailableOrCancelled
                            ? { textDecoration: "line-through" }
                            : undefined
                        }
                      >
                        {formatCurrency(item.unitPrice * item.quantity)}
                      </span>
                    )}

                    {canModifyItems && !isUnavailableOrCancelled && (
                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", justifyContent: "flex-end" }}>
                        {currentPrep === "queued" && onUpdateItemPrepStatus && (
                          <button
                            type="button"
                            onClick={() =>
                              void onUpdateItemPrepStatus({
                                orderId: order.id,
                                targetType: "original",
                                itemIndex: originalIndex,
                                prepStatus: "accepted",
                              })
                            }
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              padding: "5px 10px",
                              borderRadius: "8px",
                              border: "1px solid #0284c7",
                              background: "#e0f2fe",
                              color: "#0369a1",
                              font: "inherit",
                              fontSize: "12px",
                              fontWeight: 700,
                              cursor: "pointer",
                            }}
                          >
                            <Check size={13} />
                            Accept
                          </button>
                        )}

                        {onMarkItemUnavailable &&
                          order.status !== "preparing" &&
                          order.status !== "ready" &&
                          order.status !== "served" &&
                          (currentPrep === "queued" || currentPrep === "accepted") && (
                            <MarkItemUnavailableButton
                              itemName={item.name}
                              compact
                              buttonLabel="Cancel"
                              onConfirm={(reason) =>
                                onMarkItemUnavailable(
                                  order.id,
                                  originalIndex,
                                  reason,
                                  "original",
                                )
                              }
                            />
                          )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Item-level Strict Step-by-Step Preparation Controls */}
                {!isUnavailableOrCancelled && (
                  <div className="kitchen-prep-pills">
                    {(() => {
                      const currentIdx = PREP_FLOW_ORDER.indexOf(currentPrep);
                      const nextStep = getNextPrepStep(currentPrep);

                      return PREP_STEPS.map((step) => {
                        const stepIdx = PREP_FLOW_ORDER.indexOf(step.id);
                        const isPassedOrCurrent = stepIdx <= currentIdx;
                        const isNextAllowed = step.id === nextStep;

                        return (
                          <button
                            key={step.id}
                            type="button"
                            disabled={
                              !canModifyItems ||
                              !onUpdateItemPrepStatus ||
                              !isNextAllowed
                            }
                            className={`kitchen-prep-btn ${
                              currentPrep === step.id
                                ? `active-${step.id}`
                                : isPassedOrCurrent
                                  ? "done-step"
                                  : isNextAllowed
                                    ? "next-step"
                                    : "locked-step"
                            }`}
                            onClick={() =>
                              isNextAllowed &&
                              onUpdateItemPrepStatus &&
                              void onUpdateItemPrepStatus({
                                orderId: order.id,
                                targetType: "original",
                                itemIndex: originalIndex,
                                prepStatus: step.id,
                              })
                            }
                          >
                            {isPassedOrCurrent ? `✓ ${step.label}` : step.label}
                          </button>
                        );
                      });
                    })()}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Confirmed replacement / additional food batches */}
      {activeAdditionalFoodBatches.length > 0 && (
        <div
          style={{
            marginTop: "14px",
            padding: "12px",
            borderRadius: "10px",
            border: "1px solid rgba(37, 99, 235, 0.3)",
            background: "rgba(37, 99, 235, 0.06)",
            display: "grid",
            gap: "10px",
          }}
        >
          {activeAdditionalFoodBatches.map(({ batch, foodItems }) => (
            <div key={batch.id}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "8px",
                  marginBottom: "6px",
                }}
              >
                <strong style={{ fontSize: "13px", color: "#1e40af", display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                  <span>
                    {batch.isReplacement
                      ? `Replacement Items${
                          batch.replacesItemNames?.length
                            ? ` (for ${batch.replacesItemNames.join(", ")})`
                            : ""
                        }`
                      : "Added Food Batch"}
                  </span>
                  {batch.serviceType === "takeaway" ? (
                    <span
                      style={{
                        padding: "2px 7px",
                        borderRadius: "999px",
                        fontSize: "10px",
                        fontWeight: 800,
                        background: "#fef3c7",
                        color: "#92400e",
                        border: "1px solid #f59e0b",
                      }}
                    >
                      TAKEAWAY PARCEL
                    </span>
                  ) : order.type === "dine-in" ? (
                    <span
                      style={{
                        padding: "2px 7px",
                        borderRadius: "999px",
                        fontSize: "10px",
                        fontWeight: 800,
                        background: "#e0f2fe",
                        color: "#075985",
                      }}
                    >
                      TABLE SERVICE
                    </span>
                  ) : null}
                </strong>
                <span
                  style={{
                    padding: "2px 8px",
                    borderRadius: "999px",
                    fontSize: "11px",
                    fontWeight: 700,
                    background: "rgba(37, 99, 235, 0.14)",
                    color: "#1e40af",
                    textTransform: "capitalize",
                  }}
                >
                  {batch.status === "payment-pending"
                    ? "New Batch (Settle at Counter)"
                    : batch.status}
                </span>
              </div>

              <div style={{ display: "grid", gap: "8px" }}>
                {foodItems.map(({ item, itemIndex }) => {
                  const batchUnavailable = isItemUnavailableOrCancelled(item);
                  const batchItemPrep: KitchenPrepStatus =
                    item.prepStatus ?? "queued";

                  return (
                    <div
                      key={`${batch.id}-kitchen-${itemIndex}`}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "6px",
                        padding: "6px 8px",
                        background: "#ffffff",
                        borderRadius: "8px",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "10px",
                          flexWrap: "wrap",
                          fontSize: "13px",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                          <OrderItemThumbnail item={item} size="sm" />
                          <span
                            style={
                              batchUnavailable
                                ? { textDecoration: "line-through", opacity: 0.65 }
                                : undefined
                            }
                          >
                            {item.quantity} × {item.name}
                          </span>
                        </div>

                        {canModifyItems && !batchUnavailable && (
                          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                            {batchItemPrep === "queued" && onUpdateItemPrepStatus && (
                              <button
                                type="button"
                                onClick={() =>
                                  void onUpdateItemPrepStatus({
                                    orderId: order.id,
                                    targetType: "batch",
                                    batchId: batch.id,
                                    itemIndex,
                                    prepStatus: "accepted",
                                  })
                                }
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                  padding: "4px 9px",
                                  borderRadius: "8px",
                                  border: "1px solid #0284c7",
                                  background: "#e0f2fe",
                                  color: "#0369a1",
                                  font: "inherit",
                                  fontSize: "12px",
                                  fontWeight: 700,
                                  cursor: "pointer",
                                }}
                              >
                                <Check size={13} />
                                Accept
                              </button>
                            )}

                            {onMarkItemUnavailable &&
                              order.status !== "preparing" &&
                              order.status !== "ready" &&
                              order.status !== "served" &&
                              (batchItemPrep === "queued" || batchItemPrep === "accepted") && (
                                <MarkItemUnavailableButton
                                  itemName={item.name}
                                  compact
                                  buttonLabel="Cancel"
                                  onConfirm={(reason) =>
                                    onMarkItemUnavailable(
                                      order.id,
                                      itemIndex,
                                      reason,
                                      "batch",
                                      batch.id,
                                    )
                                  }
                                />
                              )}
                          </div>
                        )}
                      </div>

                      {!batchUnavailable && (
                        <div className="kitchen-prep-pills">
                          {(() => {
                            const currentIdx =
                              PREP_FLOW_ORDER.indexOf(batchItemPrep);
                            const nextStep = getNextPrepStep(batchItemPrep);

                            return PREP_STEPS.map((step) => {
                              const stepIdx = PREP_FLOW_ORDER.indexOf(step.id);
                              const isPassedOrCurrent = stepIdx <= currentIdx;
                              const isNextAllowed = step.id === nextStep;

                              return (
                                <button
                                  key={step.id}
                                  type="button"
                                  disabled={
                                    !canModifyItems ||
                                    !onUpdateItemPrepStatus ||
                                    !isNextAllowed
                                  }
                                  className={`kitchen-prep-btn ${
                                    batchItemPrep === step.id
                                      ? `active-${step.id}`
                                      : isPassedOrCurrent
                                        ? "done-step"
                                        : isNextAllowed
                                          ? "next-step"
                                          : "locked-step"
                                  }`}
                                  onClick={() =>
                                    isNextAllowed &&
                                    onUpdateItemPrepStatus &&
                                    void onUpdateItemPrepStatus({
                                      orderId: order.id,
                                      targetType: "batch",
                                      batchId: batch.id,
                                      itemIndex,
                                      prepStatus: step.id,
                                    })
                                  }
                                >
                                  {isPassedOrCurrent
                                    ? `✓ ${step.label}`
                                    : step.label}
                                </button>
                              );
                            });
                          })()}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Staff Counter notice */}
      {staffCounterItems.length > 0 && (
        <div className="kitchen-counter-drinks">
          <div className="kitchen-counter-drinks-header">
            <span className="kitchen-counter-drinks-title">
              <CupSoda size={15} />
              Cooldrinks &amp; Desserts (Not in Kitchen)
            </span>
            <span className="kitchen-counter-drinks-badge">
              Sent to Staff
            </span>
          </div>

          <ul className="kitchen-counter-drinks-list">
            {staffCounterItems.map((item, index) => (
              <li key={`${item.menuItemId}-staff-${index}`}>
                <span className="kitchen-counter-drink-left">
                  <OrderItemThumbnail item={item} size="sm" />
                  <span
                    style={
                      isItemUnavailableOrCancelled(item)
                        ? { textDecoration: "line-through", opacity: 0.7 }
                        : undefined
                    }
                  >
                    {item.quantity} × {item.name}
                  </span>
                </span>
                <span>
                  {isItemUnavailableOrCancelled(item)
                    ? "Unavailable"
                    : "Served by Staff"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!hideFinancials && (
        <div className="kitchen-order-total">
          <span>
            {(order.additionalBatches ?? []).some((b) => b.status !== "cancelled")
              ? "Combined Order Total (incl. added items)"
              : "Order Total"}
          </span>
          <strong>
            {formatCurrency(
              order.totalAmount +
                (order.additionalBatches ?? [])
                  .filter((b) => b.status !== "cancelled")
                  .reduce((sum, b) => sum + b.totalAmount, 0),
            )}
          </strong>
        </div>
      )}

      {!readOnly && (
        <div className="kitchen-order-actions">
          {order.status === "confirmed" && (
            <>
              <button
                type="button"
                className="kitchen-action primary"
                onClick={() => onAccept(order.id)}
              >
                <Check size={16} />
                Accept Order
              </button>

              {canCancelOrder && (
                <button
                  type="button"
                  className="kitchen-action danger"
                  onClick={() => onCancel(order.id)}
                >
                  <CircleX size={16} />
                  Cancel
                </button>
              )}
            </>
          )}

          {order.status === "accepted" && (
            <>
              <button
                type="button"
                className="kitchen-action primary"
                onClick={() => onStartPreparing(order.id)}
              >
                <Play size={16} />
                Start Preparing
              </button>

              {canCancelOrder && (
                <button
                  type="button"
                  className="kitchen-action danger"
                  onClick={() => onCancel(order.id)}
                >
                  <CircleX size={16} />
                  Cancel
                </button>
              )}
            </>
          )}

          {order.status === "preparing" && (
            <button
              type="button"
              className="kitchen-action primary"
              onClick={() => onMarkReady(order.id)}
            >
              <PackageCheck size={16} />
              Mark Ready
            </button>
          )}

          {order.status === "ready" && (
            <button
              type="button"
              className="kitchen-action primary"
              onClick={() => onMarkServed(order.id)}
            >
              <PackageCheck size={16} />
              Mark Served
            </button>
          )}

          {order.status === "served" && (
            <div className="kitchen-served-message">
              <Check size={17} />
              Served — Completion managed by Staff &amp; Admin
            </div>
          )}
        </div>
      )}
    </article>
  );
}
