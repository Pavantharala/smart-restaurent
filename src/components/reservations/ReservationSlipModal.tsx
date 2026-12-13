import { useState } from "react";
import { Check, Copy, Printer, ShieldCheck, X } from "lucide-react";

import type { CafeSettings } from "../../types/Settings";
import type { CafeTable, TableReservation } from "../../types/Table";
import { buildReservationSlipText } from "../../utils/reservationSlip";

interface ReservationSlipModalProps {
  reservation: TableReservation;
  settings: CafeSettings;
  table?: CafeTable;
  onClose: () => void;
}

/**
 * Modal displaying a printable and copyable Reservation Slip along with
 * an arrival verification notice to prevent unauthorized claims.
 */
export default function ReservationSlipModal({
  reservation,
  settings,
  table,
  onClose,
}: ReservationSlipModalProps) {
  const [copiedId, setCopiedId] = useState(false);
  const [copiedSlip, setCopiedSlip] = useState(false);

  const slipText = buildReservationSlipText(reservation, settings, table);

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(reservation.id);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      setCopiedId(false);
    }
  };

  const handleCopySlip = async () => {
    try {
      await navigator.clipboard.writeText(slipText);
      setCopiedSlip(true);
      window.setTimeout(() => setCopiedSlip(false), 2000);
    } catch {
      setCopiedSlip(false);
    }
  };

  const handlePrintSlip = () => {
    const printWindow = window.open("", "_blank", "width=480,height=700");
    if (!printWindow) {
      window.print();
      return;
    }

    const escaped = slipText
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

    printWindow.document.write(
      `<!doctype html><html><head><title>Reservation Slip - ${reservation.id}</title><style>
        body { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; margin: 18px; color: #111; }
        pre { white-space: pre-wrap; font-size: 13px; line-height: 1.5; }
        @media print { @page { margin: 8mm; } }
      </style></head><body><pre>${escaped}</pre><script>window.onload = function(){ window.print(); };</script></body></html>`,
    );
    printWindow.document.close();
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(17, 24, 39, 0.62)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        zIndex: 90,
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`Reservation slip for ${reservation.id}`}
    >
      <div
        style={{
          background: "#ffffff",
          color: "#1c1917",
          borderRadius: "18px",
          width: "100%",
          maxWidth: "490px",
          maxHeight: "90vh",
          overflowY: "auto",
          padding: "20px",
          display: "grid",
          gap: "14px",
          boxShadow: "0 24px 48px rgba(0, 0, 0, 0.24)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
          }}
        >
          <h2 style={{ margin: 0, fontSize: "1.1rem", color: "#493322" }}>
            Reservation Slip • {reservation.id}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reservation slip"
            style={{
              border: "1px solid #d6d3d1",
              background: "#ffffff",
              color: "#1c1917",
              borderRadius: "9px",
              padding: "6px 8px",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
            }}
          >
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: "10px",
            padding: "11px 13px",
            borderRadius: "12px",
            background: "#fffbeb",
            border: "1px solid #f59e0b",
            color: "#78350f",
            fontSize: "12.5px",
            lineHeight: 1.5,
          }}
        >
          <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: "2px" }} />
          <span>
            Please copy or print your Reservation Slip and keep your Reservation ID ready. Present it at the reception desk upon arrival so our staff can verify your booking and prevent unauthorized claims.
          </span>
        </div>

        <pre
          style={{
            margin: 0,
            padding: "14px",
            background: "#fafaf9",
            color: "#1c1917",
            border: "1px dashed #a8a29e",
            borderRadius: "12px",
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
            fontSize: "12.5px",
            lineHeight: 1.5,
            whiteSpace: "pre-wrap",
            overflowX: "auto",
          }}
        >
          {slipText}
        </pre>

        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: "8px",
            flexWrap: "wrap",
          }}
        >
          <button
            type="button"
            onClick={() => void handleCopyId()}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "9px 14px",
              borderRadius: "10px",
              border: "1px solid #d6d3d1",
              background: "#ffffff",
              color: "#1c1917",
              fontWeight: 700,
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            {copiedId ? <Check size={15} /> : <Copy size={15} />}
            {copiedId ? "Copied ID" : "Copy ID"}
          </button>

          <button
            type="button"
            onClick={() => void handleCopySlip()}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "9px 14px",
              borderRadius: "10px",
              border: "1px solid #7c2d12",
              background: "#fff7ed",
              color: "#7c2d12",
              fontWeight: 700,
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            {copiedSlip ? <Check size={15} /> : <Copy size={15} />}
            {copiedSlip ? "Copied Slip" : "Copy Slip"}
          </button>

          <button
            type="button"
            onClick={handlePrintSlip}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "9px 16px",
              borderRadius: "10px",
              border: "none",
              background: "#493322",
              color: "#ffffff",
              fontWeight: 700,
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            <Printer size={15} />
            Print Slip
          </button>
        </div>
      </div>
    </div>
  );
}
