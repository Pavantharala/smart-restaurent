import { Printer, X } from "lucide-react";
import type { Order } from "../../types/Order";
import type { CafeSettings } from "../../types/Settings";
import { isItemUnavailableOrCancelled } from "../../utils/orderCancellation";
import { formatCurrency } from "../../utils/formatCurrency";

interface OrderSlipModalProps {
  order: Order;
  settings: CafeSettings;
  tableNumber?: number | string;
  onClose: () => void;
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

  const lines: string[] = [
    (settings.restaurantName || "SMART CAFE").toUpperCase(),
    settings.restaurantAddress || "",
    settings.restaurantPhone ? `Tel: ${settings.restaurantPhone}` : "",
    "========================================",
    `ORDER SLIP : ${order.id}`,
    `TYPE       : ${
      order.type === "dine-in"
        ? `DINE-IN${tableNumber ? ` (TABLE ${tableNumber})` : order.tableId ? ` (${order.tableId})` : ""}`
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
    lines.push(
      ` ${item.quantity}x ${item.name}  -  ${formatCurrency(item.unitPrice * item.quantity)}`,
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
      lines.push(
        ` ${item.quantity}x ${item.name}  -  ${formatCurrency(item.unitPrice * item.quantity)}`,
      );
      if (item.specialInstructions) {
        lines.push(`    Note: ${item.specialInstructions}`);
      }
    }
  });

  lines.push("========================================");
  lines.push(`Subtotal         : ${formatCurrency(combinedSubtotal)}`);
  lines.push(`GST              : ${formatCurrency(combinedTax)}`);
  lines.push(`GRAND TOTAL      : ${formatCurrency(combinedTotal)}`);
  lines.push(
    `PAYMENT METHOD   : ${order.paymentMethod.toUpperCase()} (${order.paymentStatus.toUpperCase()})`,
  );
  if (order.orderNotes) {
    lines.push(`Order Note       : ${order.orderNotes}`);
  }
  lines.push("========================================");
  return lines.join("\n");
}

export default function OrderSlipModal({
  order,
  settings,
  tableNumber,
  onClose,
}: OrderSlipModalProps) {
  const slipText = buildOrderSlipText(order, settings, tableNumber);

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

    printWindow.document.write(
      `<!doctype html><html><head><title>Order Slip - ${order.id}</title><style>
        body { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; margin: 16px; color: #111; }
        pre { white-space: pre-wrap; font-size: 13px; line-height: 1.45; }
        @media print { @page { margin: 8mm; } }
      </style></head><body><pre>${escaped}</pre><script>window.onload = function(){ window.print(); };</script></body></html>`,
    );
    printWindow.document.close();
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
            Order Slip • {order.id}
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

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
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
            onClick={handlePrintSlip}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "7px",
              padding: "9px 16px",
              borderRadius: "10px",
              border: "none",
              background: "#7c2d12",
              color: "#ffffff",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            <Printer size={15} />
            Print Order Slip
          </button>
        </div>
      </div>
    </div>
  );
}
