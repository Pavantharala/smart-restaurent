import { useState } from "react";
import { AlertTriangle, X } from "lucide-react";

const QUICK_REASONS = [
  "Out of stock",
  "Ingredient finished",
  "Preparation unavailable",
];

interface MarkItemUnavailableButtonProps {
  itemName: string;
  compact?: boolean;
  onConfirm: (reason: string) => Promise<void> | void;
}

export default function MarkItemUnavailableButton({
  itemName,
  compact = false,
  onConfirm,
}: MarkItemUnavailableButtonProps) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(QUICK_REASONS[0]);
  const [submitting, setSubmitting] = useState(false);

  async function handleConfirm() {
    const trimmed = reason.trim();
    if (!trimmed || submitting) return;

    setSubmitting(true);
    try {
      await onConfirm(trimmed);
      setOpen(false);
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "5px",
          padding: compact ? "4px 9px" : "6px 10px",
          borderRadius: "8px",
          border: "1px solid rgba(180, 35, 24, 0.35)",
          background: "rgba(180, 35, 24, 0.08)",
          color: "#b42318",
          font: "inherit",
          fontSize: "12px",
          fontWeight: 600,
          cursor: "pointer",
          whiteSpace: "nowrap",
        }}
        title={`Mark ${itemName} as unavailable`}
      >
        <AlertTriangle size={13} />
        Mark Unavailable
      </button>
    );
  }

  return (
    <div
      style={{
        marginTop: "8px",
        padding: "10px",
        borderRadius: "10px",
        border: "1px solid rgba(180, 35, 24, 0.3)",
        background: "#fff5f5",
        display: "grid",
        gap: "8px",
        width: "100%",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "8px",
          fontSize: "12px",
          fontWeight: 700,
          color: "#991b1b",
        }}
      >
        <span>Cancel unavailable item: {itemName}</span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close unavailable item form"
          style={{
            border: "none",
            background: "transparent",
            color: "#6b7280",
            cursor: "pointer",
            padding: "2px",
          }}
        >
          <X size={14} />
        </button>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
        {QUICK_REASONS.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => setReason(preset)}
            style={{
              padding: "4px 9px",
              borderRadius: "999px",
              border:
                reason === preset
                  ? "1px solid #b42318"
                  : "1px solid #d1d5db",
              background: reason === preset ? "#b42318" : "#ffffff",
              color: reason === preset ? "#ffffff" : "#374151",
              font: "inherit",
              fontSize: "11px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {preset}
          </button>
        ))}
      </div>

      <input
        type="text"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        placeholder="Reason for marking item unavailable"
        maxLength={120}
        style={{
          padding: "7px 10px",
          borderRadius: "8px",
          border: "1px solid #d1d5db",
          font: "inherit",
          fontSize: "12px",
          background: "#ffffff",
          color: "#111827",
        }}
      />

      <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={submitting}
          style={{
            padding: "6px 11px",
            borderRadius: "8px",
            border: "1px solid #d1d5db",
            background: "#ffffff",
            color: "#374151",
            font: "inherit",
            fontSize: "12px",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Back
        </button>

        <button
          type="button"
          onClick={() => void handleConfirm()}
          disabled={submitting || !reason.trim()}
          style={{
            padding: "6px 12px",
            borderRadius: "8px",
            border: "none",
            background: "#b42318",
            color: "#ffffff",
            font: "inherit",
            fontSize: "12px",
            fontWeight: 600,
            cursor: submitting ? "not-allowed" : "pointer",
          }}
        >
          {submitting ? "Updating..." : "Confirm Unavailable"}
        </button>
      </div>
    </div>
  );
}
