import { useEffect, useRef, useState } from "react";
import { ChefHat, Download, Printer, ReceiptText, X } from "lucide-react";
import type { Order, OrderItem } from "../../types/Order";
import type { CafeSettings } from "../../types/Settings";
import { isItemUnavailableOrCancelled } from "../../utils/orderCancellation";
import { formatCurrency } from "../../utils/formatCurrency";

interface OrderSlipModalProps {
  order: Order;
  settings: CafeSettings;
  tableNumber?: number | string;
  autoPrint?: boolean;
  defaultMode?: "bill" | "kot";
  kotBatchId?: string;
  hideBillTab?: boolean;
  onClose: () => void;
}

function getOriginalItemUnitPrice(item: OrderItem): number {
  const customTotal = (item.customizations ?? []).reduce(
    (sum, c) => sum + (Number(c.price) || 0),
    0,
  );
  const base = Number(item.basePrice);
  if (Number.isFinite(base) && base >= 0) {
    return base + customTotal;
  }
  return Number(item.unitPrice) || 0;
}

export function buildOrderSlipText(
  order: Order,
  settings: CafeSettings,
  tableNumber?: number | string,
): string {
  const activeBatches = (order.additionalBatches ?? []).filter(
    (b) => b.status !== "cancelled",
  );
  const batchesTotal = activeBatches.reduce((sum, b) => sum + b.totalAmount, 0);
  const combinedSubtotal =
    order.subtotal + activeBatches.reduce((sum, b) => sum + b.subtotal, 0);
  const combinedTax =
    order.taxAmount + activeBatches.reduce((sum, b) => sum + b.taxAmount, 0);
  const combinedTotal = order.totalAmount + batchesTotal;

  let originalItemsSubtotal = 0;
  let hasPriceDiff = false;

  const lines: string[] = [
    (settings.restaurantName || "SMART CAFE").toUpperCase(),
    settings.restaurantAddress || "",
    settings.restaurantPhone ? `Tel: ${settings.restaurantPhone}` : "",
    "========================================",
    `ORDER SLIP : ${order.id}`,
    `TYPE       : ${
      order.type === "dine-in"
        ? `DINE-IN${tableNumber ? ` (TABLE ${tableNumber})` : order.tableId ? ` (${order.tableId})` : ""}`
        : order.type === "room-service"
          ? `ROOM SERVICE${order.roomServiceName ? ` (${order.roomServiceName})` : ""}`
          : order.type.toUpperCase()
    }`,
    `GUEST      : ${order.customer?.name || "Walk-in Guest"}${
      order.customer?.phone ? ` (${order.customer.phone})` : ""
    }`,
    `DATE       : ${new Date(order.createdAt).toLocaleString()}`,
    `STATUS     : ${order.status.toUpperCase()}`,
    "========================================",
    "ORIGINAL ITEMS:",
  ].filter(Boolean);

  for (const item of order.items) {
    if (isItemUnavailableOrCancelled(item)) {
      lines.push(` [CANCELLED] ${item.quantity}x ${item.name}`);
      continue;
    }
    const origUnit = getOriginalItemUnitPrice(item);
    originalItemsSubtotal += origUnit * item.quantity;
    const isOverridden = Math.abs(origUnit - item.unitPrice) > 0.005;
    if (isOverridden) hasPriceDiff = true;

    lines.push(
      ` ${item.quantity}x ${item.name} (${formatCurrency(item.unitPrice)} ea)  -  ${formatCurrency(item.unitPrice * item.quantity)}${
        isOverridden ? ` [Orig: ${formatCurrency(origUnit)}]` : ""
      }`,
    );
    if (item.customizations?.length) {
      lines.push(`    + ${item.customizations.map((c) => c.name).join(", ")}`);
    }
    if (item.specialInstructions) {
      lines.push(`    Note: ${item.specialInstructions}`);
    }
  }

  activeBatches.forEach((batch, idx) => {
    const modeTag =
      batch.serviceType === "takeaway"
        ? "TAKEAWAY PARCEL"
        : order.type === "dine-in"
          ? "DINE-IN (SERVE AT TABLE)"
          : batch.serviceType
            ? batch.serviceType.toUpperCase()
            : order.type.toUpperCase();

    lines.push("----------------------------------------");
    lines.push(`ADDED BATCH #${idx + 1} [${modeTag}] (${batch.paymentStatus.toUpperCase()}):`);
    for (const item of batch.items) {
      if (isItemUnavailableOrCancelled(item)) {
        lines.push(` [CANCELLED] ${item.quantity}x ${item.name}`);
        continue;
      }
      const origUnit = getOriginalItemUnitPrice(item);
      originalItemsSubtotal += origUnit * item.quantity;
      const isOverridden = Math.abs(origUnit - item.unitPrice) > 0.005;
      if (isOverridden) hasPriceDiff = true;

      lines.push(
        ` ${item.quantity}x ${item.name} (${formatCurrency(item.unitPrice)} ea)  -  ${formatCurrency(item.unitPrice * item.quantity)}${
          isOverridden ? ` [Orig: ${formatCurrency(origUnit)}]` : ""
        }`,
      );
      if (item.specialInstructions) {
        lines.push(`    Note: ${item.specialInstructions}`);
      }
    }
  });

  const advanceCredit = Number(order.reservationCreditApplied ?? 0);
  const originalGrossTotal =
    Math.round(
      (originalItemsSubtotal * (1 + (Math.max(0, Number(order.gstRate) || 0) / 100))) *
        100,
    ) / 100;

  lines.push("========================================");
  if (hasPriceDiff || advanceCredit > 0) {
    lines.push(`Original Amount  : ${formatCurrency(originalGrossTotal)}`);
  }
  if (advanceCredit > 0) {
    lines.push(`Advance Credit   : -${formatCurrency(advanceCredit)}`);
  }
  lines.push(`Subtotal         : ${formatCurrency(combinedSubtotal)}`);
  lines.push(`GST              : ${formatCurrency(combinedTax)}`);
  lines.push(`GRAND TOTAL      : ${formatCurrency(combinedTotal)}`);
  lines.push(
    `PAYMENT METHOD   : ${
      order.isSplitPayment ? "SPLIT (CASH + UPI)" : order.paymentMethod.toUpperCase()
    } (${order.paymentStatus.toUpperCase()})`,
  );
  if (order.collectedAmount !== undefined && order.collectedAmount > 0) {
    lines.push(`AMOUNT COLLECTED : ${formatCurrency(order.collectedAmount)}`);
  }
  if (order.orderNotes) {
    lines.push(`Order Note       : ${order.orderNotes}`);
  }
  lines.push("========================================");
  return lines.join("\n");
}

/**
 * Builds a clean Kitchen Order Ticket (KOT) slip for Kitchen Staff.
 * Contains ONLY item names, quantities, customizations, and prep notes — NO amounts or prices.
 */
export function buildKitchenKotText(
  order: Order,
  settings: CafeSettings,
  tableNumber?: number | string,
  batchId?: string,
): string {
  const activeBatches = (order.additionalBatches ?? []).filter(
    (b) => b.status !== "cancelled",
  );
  const targetBatch = batchId
    ? activeBatches.find((b) => b.id === batchId)
    : undefined;

  const lines: string[] = [
    (settings.restaurantName || "SMART CAFE").toUpperCase(),
    "*** KITCHEN ORDER TICKET (KOT) ***",
    "========================================",
    `ORDER #    : ${order.id}`,
    `SERVICE    : ${
      order.type === "dine-in"
        ? `DINE-IN${tableNumber ? ` (TABLE ${tableNumber})` : order.tableId ? ` (${order.tableId})` : ""}`
        : order.type === "room-service"
          ? `ROOM SERVICE${order.roomServiceName ? ` (${order.roomServiceName})` : ""}`
          : order.type === "takeaway"
            ? "PICK UP / TAKEAWAY"
            : "WAITING LOUNGE"
    }`,
    order.priority && order.priority !== "normal"
      ? `PRIORITY   : ${order.priority.toUpperCase()}`
      : "",
    `GUEST      : ${order.customer?.name || "Walk-in Guest"}`,
    `TIME       : ${new Date(targetBatch?.createdAt ?? order.createdAt).toLocaleString()}`,
    "========================================",
    "QTY   ITEM",
    "----------------------------------------",
  ].filter(Boolean);

  const appendItems = (items: OrderItem[]) => {
    let totalQty = 0;
    for (const item of items) {
      if (isItemUnavailableOrCancelled(item)) {
        lines.push(`[CANCELLED] ${String(item.quantity).padStart(2, " ")}x  ${item.name}`);
        continue;
      }
      totalQty += item.quantity;
      lines.push(` ${String(item.quantity).padStart(2, " ")}x   ${item.name}`);
      if (item.customizations?.length) {
        lines.push(`       + ${item.customizations.map((c) => c.name).join(", ")}`);
      }
      if (item.specialInstructions) {
        lines.push(`       Note: ${item.specialInstructions}`);
      }
    }
    return totalQty;
  };

  let grandItemCount = 0;
  if (targetBatch) {
    lines.push(
      `[NEW KOT BATCH - ${
        targetBatch.serviceType === "takeaway"
          ? "TAKEAWAY PARCEL"
          : order.type === "dine-in"
            ? "SERVE AT TABLE"
            : "ADDED"
      }]`,
    );
    grandItemCount += appendItems(targetBatch.items);
  } else {
    grandItemCount += appendItems(order.items);
    activeBatches.forEach((batch, idx) => {
      const modeTag =
        batch.serviceType === "takeaway"
          ? "TAKEAWAY PARCEL"
          : order.type === "dine-in"
            ? "SERVE AT TABLE"
            : "ADDED";
      lines.push("----------------------------------------");
      lines.push(`ADDED KOT #${idx + 1} [${modeTag}]:`);
      grandItemCount += appendItems(batch.items);
    });
  }

  lines.push("----------------------------------------");
  lines.push(`TOTAL ITEMS : ${grandItemCount}`);
  if (order.orderNotes) {
    lines.push(`KITCHEN NOTE: ${order.orderNotes}`);
  }
  lines.push("========================================");
  return lines.join("\n");
}

export default function OrderSlipModal({
  order,
  settings,
  tableNumber,
  autoPrint = false,
  defaultMode = "bill",
  kotBatchId,
  hideBillTab = false,
  onClose,
}: OrderSlipModalProps) {
  const [slipMode, setSlipMode] = useState<"bill" | "kot">(
    hideBillTab ? "kot" : defaultMode,
  );
  const effectiveMode = hideBillTab ? "kot" : slipMode;
  const slipText =
    effectiveMode === "kot"
      ? buildKitchenKotText(order, settings, tableNumber, kotBatchId)
      : buildOrderSlipText(order, settings, tableNumber);
  const autoPrintedRef = useRef(false);

  function handlePrintSlip() {
    const printWindow = window.open("", "_blank", "width=460,height=680");
    if (!printWindow) {
      window.print();
      return;
    }

    const escaped = slipText
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

    const title =
      effectiveMode === "kot"
        ? `Kitchen KOT - ${order.id}`
        : `Order Slip - ${order.id}`;

    printWindow.document.write(
      `<!doctype html><html><head><title>${title}</title><style>
        body { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; margin: 16px; color: #111; }
        pre { white-space: pre-wrap; font-size: 13px; line-height: 1.45; }
        @media print { @page { margin: 8mm; } }
      </style></head><body><pre>${escaped}</pre><script>window.onload = function(){ window.print(); };</script></body></html>`,
    );
    printWindow.document.close();
  }

  useEffect(() => {
    if (autoPrint && !autoPrintedRef.current) {
      autoPrintedRef.current = true;
      const timer = window.setTimeout(() => {
        handlePrintSlip();
      }, 200);
      return () => window.clearTimeout(timer);
    }
  });

  function handleDownloadSlip() {
    const blob = new Blob([slipText], { type: "text/plain;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute(
      "download",
      effectiveMode === "kot" ? `${order.id}-kitchen-kot.txt` : `${order.id}-bill-slip.txt`,
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(17, 24, 39, 0.58)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        zIndex: 80,
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        style={{
          background: "#ffffff",
          borderRadius: "16px",
          width: "100%",
          maxWidth: "460px",
          maxHeight: "90vh",
          overflowY: "auto",
          padding: "20px",
          display: "grid",
          gap: "12px",
          boxShadow: "0 24px 48px rgba(0, 0, 0, 0.2)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <h2 style={{ margin: 0, fontSize: "1.1rem" }}>
            {effectiveMode === "kot" ? "Kitchen KOT Slip" : "Order Slip"} • {order.id}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order slip"
            style={{
              border: "1px solid #d1d5db",
              background: "#fff",
              borderRadius: "8px",
              padding: "5px 8px",
              cursor: "pointer",
            }}
          >
            <X size={16} />
          </button>
        </div>

        {!hideBillTab && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
            <button
              type="button"
              onClick={() => setSlipMode("kot")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
                padding: "8px 10px",
                borderRadius: "10px",
                border:
                  effectiveMode === "kot"
                    ? "1.5px solid #0f766e"
                    : "1px solid #d1d5db",
                background: effectiveMode === "kot" ? "#f0fdfa" : "#fff",
                color: effectiveMode === "kot" ? "#0f766e" : "#374151",
                fontWeight: 700,
                fontSize: "0.82rem",
                cursor: "pointer",
              }}
            >
              <ChefHat size={15} />
              Kitchen KOT (No Amount)
            </button>

            <button
              type="button"
              onClick={() => setSlipMode("bill")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
                padding: "8px 10px",
                borderRadius: "10px",
                border:
                  effectiveMode === "bill"
                    ? "1.5px solid #7c2d12"
                    : "1px solid #d1d5db",
                background: effectiveMode === "bill" ? "#fef2f2" : "#fff",
                color: effectiveMode === "bill" ? "#7c2d12" : "#374151",
                fontWeight: 700,
                fontSize: "0.82rem",
                cursor: "pointer",
              }}
            >
              <ReceiptText size={15} />
              Customer Bill Slip
            </button>
          </div>
        )}

        <pre
          style={{
            margin: 0,
            padding: "14px",
            background: "#fafaf9",
            border: "1px dashed #a8a29e",
            borderRadius: "10px",
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
            fontSize: "12.5px",
            lineHeight: 1.5,
            whiteSpace: "pre-wrap",
          }}
        >
          {slipText}
        </pre>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: "9px 14px",
              borderRadius: "10px",
              border: "1px solid #d1d5db",
              background: "#fff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleDownloadSlip}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "7px",
              padding: "9px 14px",
              borderRadius: "10px",
              border: "1px solid #0f766e",
              background: "#f0fdfa",
              color: "#0f766e",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            <Download size={15} />
            {effectiveMode === "kot" ? "Download KOT" : "Download Bill"}
          </button>
          <button
            type="button"
            onClick={handlePrintSlip}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "7px",
              padding: "9px 16px",
              borderRadius: "10px",
              border: "none",
              background: effectiveMode === "kot" ? "#0f766e" : "#7c2d12",
              color: "#ffffff",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            <Printer size={15} />
            {effectiveMode === "kot" ? "Print Kitchen KOT" : "Print Order Slip"}
          </button>
        </div>
      </div>
    </div>
  );
}
