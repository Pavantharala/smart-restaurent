import { useState } from "react";
import { CheckCircle2, ShieldAlert } from "lucide-react";
import type { ManualPaymentConfirmationInput } from "../../context/OrderContext";
import type { ManualSplitPaymentInput } from "../../types/Financial";
import { formatCurrency } from "../../utils/formatCurrency";

interface ManualPaymentVerifyPanelProps {
  orderId: string;
  method: "upi" | "counter" | "card";
  expectedAmount: number;
  customerReference?: string;
  verificationStatus?: string;
  buttonLabel?: string;
  onConfirm: (details: ManualPaymentConfirmationInput) => Promise<boolean>;
  onConfirmSplit?: (split: ManualSplitPaymentInput) => Promise<boolean>;
}

export default function ManualPaymentVerifyPanel({
  orderId,
  method,
  expectedAmount,
  customerReference,
  verificationStatus,
  buttonLabel = "Confirm Payment Received",
  onConfirm,
  onConfirmSplit,
}: ManualPaymentVerifyPanelProps) {
  const [splitMode, setSplitMode] = useState(false);
  const [amountInput, setAmountInput] = useState(() =>
    expectedAmount.toFixed(2),
  );
  const [splitCashInput, setSplitCashInput] = useState(() =>
    (Math.round((expectedAmount / 2) * 100) / 100).toFixed(2),
  );
  const [referenceInput, setReferenceInput] = useState(
    () => customerReference ?? "",
  );
  const [notesInput, setNotesInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmStep, setConfirmStep] = useState(false);
  const [panelError, setPanelError] = useState("");

  if (method === "card" && !onConfirmSplit) {
    return (
      <p style={{ color: "#b45309", fontSize: "13px", margin: "8px 0 0" }}>
        Card payment requires a live payment gateway integration and cannot be
        manually confirmed.
      </p>
    );
  }

  const parsedSplitCash = Math.max(0, Number(splitCashInput) || 0);
  const derivedSplitUpi = Math.max(
    0,
    Math.round((expectedAmount - parsedSplitCash) * 100) / 100,
  );

  function handleRequestConfirm() {
    setPanelError("");
    if (splitMode && onConfirmSplit) {
      if (parsedSplitCash <= 0 || derivedSplitUpi <= 0) {
        setPanelError(
          "For split payment, both Cash and UPI amounts must be greater than ₹0 and sum to the order total.",
        );
        return;
      }

      if (
        referenceInput.trim().length > 0 &&
        referenceInput.trim().length < 4
      ) {
        setPanelError(
          "UPI transaction reference should be at least 4 characters.",
        );
        return;
      }
      setConfirmStep(true);
      return;
    }

    const parsedAmount = Number(amountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setPanelError("Please enter the actual received amount (> ₹0).");
      return;
    }

    if (
      method === "upi" &&
      referenceInput.trim().length > 0 &&
      referenceInput.trim().length < 4
    ) {
      setPanelError(
        "UPI transaction reference should be at least 4 characters.",
      );
      return;
    }

    setConfirmStep(true);
  }

  async function handleConfirm() {
    setPanelError("");
    if (splitMode && onConfirmSplit) {
      setSubmitting(true);
      try {
        const ok = await onConfirmSplit({
          cashAmount: parsedSplitCash,
          upiAmount: derivedSplitUpi,
          upiReference: referenceInput.trim() || undefined,
          notes: notesInput.trim() || undefined,
        });
        if (!ok) {
          setPanelError("Could not record split payment. Please refresh and check permissions.");
        }
      } catch (error) {
        setPanelError(
          error instanceof Error ? error.message : "Failed to record split payment.",
        );
      } finally {
        setSubmitting(false);
        setConfirmStep(false);
      }
      return;
    }

    const parsedAmount = Number(amountInput);
    setSubmitting(true);
    try {
      const ok = await onConfirm({
        amountReceived: parsedAmount,
        transactionReference: referenceInput.trim() || undefined,
        notes: notesInput.trim() || undefined,
      });
      if (!ok) {
        setPanelError(
          "Could not verify payment. Please refresh and check permissions.",
        );
      }
    } catch (error) {
      setPanelError(
        error instanceof Error ? error.message : "Failed to confirm payment.",
      );
    } finally {
      setSubmitting(false);
      setConfirmStep(false);
    }
  }

  return (
    <div
      style={{
        marginTop: "12px",
        padding: "14px",
        borderRadius: "10px",
        border: "1px solid #cbd5e1",
        background: "#f8fafc",
        display: "grid",
        gap: "10px",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "8px",
          flexWrap: "wrap",
          fontSize: "13px",
          fontWeight: 700,
          color: "#1e293b",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <ShieldAlert size={16} color="#b45309" />
          <span>
            {splitMode
              ? "Split Payment Verification (Cash + UPI)"
              : method === "upi"
                ? "Manual UPI Verification (Check Restaurant UPI App First)"
                : "Manual Cash Counter Verification"}
          </span>
        </div>

        {onConfirmSplit && (
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              fontSize: "12px",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={splitMode}
              onChange={(event) => setSplitMode(event.target.checked)}
            />
            Record Split (Cash + UPI)
          </label>
        )}
      </div>

      {method === "upi" && verificationStatus && !splitMode && (
        <div style={{ fontSize: "12px", color: "#475569" }}>
          Customer Submission Status:{" "}
          <strong>{verificationStatus.replace(/-/g, " ")}</strong>
        </div>
      )}

      {splitMode ? (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
            gap: "10px",
          }}
        >
          <label style={{ display: "grid", gap: "4px", fontSize: "12px" }}>
            <span>Cash Received (₹)</span>
            <input
              type="number"
              min="0.01"
              max={expectedAmount}
              step="0.01"
              value={splitCashInput}
              onChange={(event) => setSplitCashInput(event.target.value)}
              style={{
                padding: "8px 10px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                font: "inherit",
              }}
            />
          </label>

          <label style={{ display: "grid", gap: "4px", fontSize: "12px" }}>
            <span>UPI Received (₹)</span>
            <input
              type="text"
              readOnly
              value={derivedSplitUpi.toFixed(2)}
              style={{
                padding: "8px 10px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                background: "#f1f5f9",
                font: "inherit",
              }}
            />
          </label>

          <label style={{ display: "grid", gap: "4px", fontSize: "12px" }}>
            <span>UPI UTR / Ref (optional)</span>
            <input
              type="text"
              value={referenceInput}
              onChange={(event) => setReferenceInput(event.target.value)}
              placeholder="e.g., 432198765432"
              maxLength={80}
              style={{
                padding: "8px 10px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                font: "inherit",
              }}
            />
          </label>
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: "10px",
          }}
        >
          <label style={{ display: "grid", gap: "4px", fontSize: "12px" }}>
            <span>Actual Amount Received (Expected: {formatCurrency(expectedAmount)})</span>
            <input
              type="number"
              min="1"
              step="0.01"
              value={amountInput}
              onChange={(event) => setAmountInput(event.target.value)}
              style={{
                padding: "8px 10px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                font: "inherit",
              }}
            />
          </label>

          {method === "upi" && (
            <label style={{ display: "grid", gap: "4px", fontSize: "12px" }}>
              <span>UPI UTR / Reference No.</span>
              <input
                type="text"
                value={referenceInput}
                onChange={(event) => setReferenceInput(event.target.value)}
                placeholder="e.g., 432198765432"
                maxLength={80}
                style={{
                  padding: "8px 10px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  font: "inherit",
                }}
              />
            </label>
          )}

          <label style={{ display: "grid", gap: "4px", fontSize: "12px" }}>
            <span>Staff Verification Note (optional)</span>
            <input
              type="text"
              value={notesInput}
              onChange={(event) => setNotesInput(event.target.value)}
              placeholder="e.g., Checked Google Pay / Counter drawer"
              maxLength={120}
              style={{
                padding: "8px 10px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                font: "inherit",
              }}
            />
          </label>
        </div>
      )}

      {panelError && (
        <div
          role="alert"
          style={{
            padding: "8px 12px",
            borderRadius: "8px",
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#b91c1c",
            fontSize: "12px",
            fontWeight: 600,
          }}
        >
          {panelError}
        </div>
      )}

      {confirmStep ? (
        <div
          style={{
            padding: "10px 12px",
            borderRadius: "8px",
            background: "#f0fdf4",
            border: "1px solid #86efac",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
          }}
        >
          <span style={{ fontSize: "12px", color: "#166534", fontWeight: 600 }}>
            {splitMode
              ? `Confirm SPLIT receipt for ${orderId}: Cash ${formatCurrency(parsedSplitCash)} + UPI ${formatCurrency(derivedSplitUpi)}?`
              : `Confirm ${method === "upi" ? "UPI" : "Cash / Counter"} receipt of ${formatCurrency(Number(amountInput) || 0)} for ${orderId}?`}
          </span>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmStep(false)}
              style={{
                padding: "7px 12px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#334155",
                fontWeight: 600,
                fontSize: "12px",
                cursor: submitting ? "not-allowed" : "pointer",
              }}
            >
              Back
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleConfirm()}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 14px",
                borderRadius: "8px",
                border: "none",
                background: "#15803d",
                color: "#ffffff",
                fontWeight: 700,
                fontSize: "12px",
                cursor: submitting ? "not-allowed" : "pointer",
              }}
            >
              <CheckCircle2 size={14} />
              {submitting ? "Verifying..." : "Yes, Confirm Payment"}
            </button>
          </div>
        </div>
      ) : (
        <div>
          <button
            type="button"
            disabled={submitting}
            onClick={handleRequestConfirm}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "9px 14px",
              borderRadius: "8px",
              border: "none",
              background: "#15803d",
              color: "#ffffff",
              fontWeight: 600,
              fontSize: "13px",
              cursor: submitting ? "not-allowed" : "pointer",
            }}
          >
            <CheckCircle2 size={15} />
            {submitting
              ? "Verifying..."
              : splitMode
                ? "Confirm Split Payment (Cash + UPI)"
                : buttonLabel}
          </button>
        </div>
      )}
    </div>
  );
}
