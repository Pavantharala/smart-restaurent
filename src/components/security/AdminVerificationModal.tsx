import { useState, type FormEvent } from "react";
import { ShieldAlert, ShieldCheck, X } from "lucide-react";

import type { UserRole } from "../../context/AuthContext";
import {
  recordSecurityAuditLog,
  verifyAdminPin,
} from "../../services/securityFirestore";
import type { AdminSecurityConfig } from "../../types/Security";
import { formatCurrency } from "../../utils/formatCurrency";

export interface AdminVerificationResult {
  verifiedByAdmin: boolean;
  adminVerifierLabel: string;
  reason: string;
}

interface AdminVerificationModalProps {
  isOpen: boolean;
  title: string;
  actionSummary: string;
  orderId?: string;
  amountImpact?: number;
  defaultReason?: string;
  requireReason?: boolean;
  securityConfig: AdminSecurityConfig;
  currentRole: UserRole;
  actor: {
    uid: string;
    email?: string;
    role: "admin" | "staff" | "kitchen";
  };
  onCancel: () => void;
  onVerified: (result: AdminVerificationResult) => void | Promise<void>;
}

export default function AdminVerificationModal({
  isOpen,
  title,
  actionSummary,
  orderId,
  amountImpact,
  defaultReason = "",
  requireReason = true,
  securityConfig,
  currentRole,
  actor,
  onCancel,
  onVerified,
}: AdminVerificationModalProps) {
  const [pinInput, setPinInput] = useState("");
  const [verifierName, setVerifierName] = useState(
    currentRole === "admin" ? actor.email || "Admin" : "",
  );
  const [reason, setReason] = useState(defaultReason);
  const [errorMsg, setErrorMsg] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);

  if (!isOpen) return null;

  const isAlreadyAdmin = currentRole === "admin";

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg("");

    const trimmedReason = reason.trim();
    if (requireReason && !trimmedReason) {
      setErrorMsg("Please enter a reason for this accounting change.");
      return;
    }

    if (!isAlreadyAdmin) {
      if (!pinInput.trim()) {
        setErrorMsg("Admin Approval PIN is required.");
        return;
      }

      setIsVerifying(true);
      try {
        const ok = await verifyAdminPin(pinInput, securityConfig);
        if (!ok) {
          void recordSecurityAuditLog({
            actionType: "pin-verification-failed",
            severity: "critical",
            summary: `Failed Admin PIN attempt for: ${title}`,
            reason: `${actionSummary}${trimmedReason ? ` · Staff note: ${trimmedReason}` : ""}`,
            orderId,
            amountImpact,
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: actor.role,
            verifiedByAdmin: false,
          });
          setErrorMsg(
            "Invalid Admin PIN. Ask an Admin to enter their approval PIN.",
          );
          setIsVerifying(false);
          return;
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "PIN verification failed.",
        );
        setIsVerifying(false);
        return;
      }
    }

    setIsVerifying(true);
    try {
      const label = isAlreadyAdmin
        ? actor.email || "Admin"
        : verifierName.trim() || "Admin (PIN Verified)";

      await onVerified({
        verifiedByAdmin: true,
        adminVerifierLabel: label,
        reason: trimmedReason || "Admin verified",
      });
      setPinInput("");
      setReason("");
      setErrorMsg("");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not complete verified action.",
      );
    } finally {
      setIsVerifying(false);
    }
  }

  return (
    <div
      className="spos-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{ zIndex: 95 }}
    >
      <form
        className="spos-modal-card"
        style={{ maxWidth: "460px" }}
        onSubmit={(e) => void handleSubmit(e)}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            {isAlreadyAdmin ? (
              <ShieldCheck size={20} color="#0f766e" />
            ) : (
              <ShieldAlert size={20} color="#b45309" />
            )}
            <h2 style={{ margin: 0, fontSize: "1.08rem", color: "#0f172a" }}>
              {title}
            </h2>
          </div>

          <button
            type="button"
            className="spos-qty-btn"
            onClick={onCancel}
            disabled={isVerifying}
            aria-label="Close verification"
          >
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            padding: "10px 12px",
            borderRadius: "10px",
            background: "#fffbeb",
            border: "1px solid #fcd34d",
            color: "#92400e",
            fontSize: "0.84rem",
            lineHeight: 1.45,
          }}
        >
          <strong>Admin Approval Required:</strong> {actionSummary}
          {amountImpact !== undefined && amountImpact !== 0 && (
            <div style={{ marginTop: "4px", fontWeight: 700 }}>
              Accounting Impact: {formatCurrency(Math.abs(amountImpact))}
            </div>
          )}
        </div>

        {!isAlreadyAdmin && (
          <>
            <label
              style={{
                display: "grid",
                gap: "5px",
                fontSize: "0.83rem",
                fontWeight: 700,
                color: "#334155",
              }}
            >
              <span>Admin Approval PIN *</span>
              <input
                type="password"
                inputMode="numeric"
                autoFocus
                className="spos-input"
                placeholder="Enter 4–8 digit Admin PIN"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
              />
              {!securityConfig.pinConfigured && (
                <small style={{ color: "#64748b", fontWeight: 500 }}>
                  Default PIN is <code>1234</code> until Admin sets a custom PIN in Admin Settings.
                </small>
              )}
            </label>

            <label
              style={{
                display: "grid",
                gap: "5px",
                fontSize: "0.83rem",
                fontWeight: 700,
                color: "#334155",
              }}
            >
              <span>Approving Admin Name (Optional)</span>
              <input
                type="text"
                className="spos-input"
                placeholder="e.g., Manager / Owner"
                value={verifierName}
                onChange={(e) => setVerifierName(e.target.value)}
              />
            </label>
          </>
        )}

        <label
          style={{
            display: "grid",
            gap: "5px",
            fontSize: "0.83rem",
            fontWeight: 700,
            color: "#334155",
          }}
        >
          <span>Reason for Edit / Audit Note {requireReason ? "*" : "(Optional)"}</span>
          <input
            type="text"
            className="spos-input"
            autoFocus={isAlreadyAdmin}
            placeholder="e.g., Customer cancelled item, wrong entry, approved discount"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>

        {errorMsg && (
          <div className="spos-banner-error" role="alert">
            {errorMsg}
          </div>
        )}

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
            className="spos-btn-secondary"
            onClick={onCancel}
            disabled={isVerifying}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="spos-btn-primary is-green"
            disabled={isVerifying}
          >
            {isVerifying
              ? "Verifying..."
              : isAlreadyAdmin
                ? "Confirm as Admin"
                : "Verify PIN & Proceed"}
          </button>
        </div>
      </form>
    </div>
  );
}
