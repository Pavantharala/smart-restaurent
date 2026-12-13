import { useState, type FormEvent } from "react";
import { ClipboardCheck, UserCheck, X } from "lucide-react";

export interface StaffReasonResult {
  staffName: string;
  reason: string;
}

interface StaffReasonModalProps {
  title: string;
  actionSummary: string;
  defaultStaffName?: string;
  defaultReason?: string;
  confirmLabel?: string;
  onConfirm: (result: StaffReasonResult) => void;
  onCancel: () => void;
}

const QUICK_REASONS = [
  "Customer changed order",
  "Wrong item tapped by staff",
  "Replaced with another item",
  "Takeaway / bill reversal",
];

export default function StaffReasonModal({
  title,
  actionSummary,
  defaultStaffName = "",
  defaultReason = "",
  confirmLabel = "Confirm & Log for Accounting",
  onConfirm,
  onCancel,
}: StaffReasonModalProps) {
  const [staffName, setStaffName] = useState(defaultStaffName);
  const [reason, setReason] = useState(defaultReason);
  const [error, setError] = useState("");

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedStaff = staffName.trim();
    const trimmedReason = reason.trim();

    if (trimmedStaff.length < 2) {
      setError("Please enter the Staff Name (mandatory for admin accounting).");
      return;
    }

    if (trimmedReason.length < 3) {
      setError("Please enter why this billed item is being edited or reversed.");
      return;
    }

    setError("");
    onConfirm({
      staffName: trimmedStaff,
      reason: trimmedReason,
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1300,
        background: "rgba(15, 23, 42, 0.58)",
        display: "grid",
        placeItems: "center",
        padding: "16px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "460px",
          background: "#ffffff",
          borderRadius: "16px",
          boxShadow: "0 20px 50px rgba(15, 23, 42, 0.28)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "16px 20px",
            background: "#fff7ed",
            borderBottom: "1px solid #fed7aa",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "#9a3412" }}>
            <ClipboardCheck size={19} />
            <strong style={{ fontSize: "1rem" }}>{title}</strong>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close modal"
            style={{
              border: "none",
              background: "transparent",
              cursor: "pointer",
              color: "#64748b",
              padding: "4px",
            }}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: "18px 20px", display: "grid", gap: "14px" }}>
          <div
            style={{
              padding: "10px 12px",
              borderRadius: "10px",
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              fontSize: "0.86rem",
              color: "#334155",
              fontWeight: 600,
            }}
          >
            {actionSummary}
          </div>

          <label style={{ display: "grid", gap: "6px", fontSize: "0.85rem", fontWeight: 700, color: "#1e293b" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <UserCheck size={15} />
              Staff Name *
            </span>
            <input
              type="text"
              required
              autoFocus
              value={staffName}
              onChange={(e) => {
                setStaffName(e.target.value);
                setError("");
              }}
              placeholder="Enter staff name responsible for this change"
              style={{
                padding: "9px 11px",
                borderRadius: "9px",
                border: "1px solid #cbd5e1",
                font: "inherit",
              }}
            />
          </label>

          <div style={{ display: "grid", gap: "6px" }}>
            <label
              htmlFor="staff-reason-input"
              style={{ fontSize: "0.85rem", fontWeight: 700, color: "#1e293b" }}
            >
              Reason for Replacement / Reversal *
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              {QUICK_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setReason(preset);
                    setError("");
                  }}
                  style={{
                    fontSize: "0.75rem",
                    padding: "4px 9px",
                    borderRadius: "999px",
                    border: reason === preset ? "1px solid #ea580c" : "1px solid #cbd5e1",
                    background: reason === preset ? "#fff7ed" : "#f8fafc",
                    color: reason === preset ? "#c2410c" : "#334155",
                    cursor: "pointer",
                    fontWeight: 600,
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>
            <textarea
              id="staff-reason-input"
              rows={2}
              required
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setError("");
              }}
              placeholder="Explain why this item is being edited, replaced, or reversed..."
              style={{
                padding: "9px 11px",
                borderRadius: "9px",
                border: "1px solid #cbd5e1",
                font: "inherit",
                resize: "vertical",
              }}
            />
          </div>

          {error && (
            <p role="alert" style={{ margin: 0, color: "#b91c1c", fontSize: "0.83rem", fontWeight: 600 }}>
              {error}
            </p>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "4px" }}>
            <button
              type="button"
              onClick={onCancel}
              style={{
                padding: "9px 14px",
                borderRadius: "9px",
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#334155",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              style={{
                padding: "9px 16px",
                borderRadius: "9px",
                border: "none",
                background: "#c2410c",
                color: "#ffffff",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
