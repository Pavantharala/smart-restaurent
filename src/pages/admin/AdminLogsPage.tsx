import { useEffect, useMemo, useState } from "react";
import { Download, Search, ShieldAlert, ShieldCheck } from "lucide-react";

import { subscribeToSecurityAuditLogs } from "../../services/securityFirestore";
import type {
  SecurityAuditActionType,
  SecurityAuditLog,
} from "../../types/Security";
import { formatCurrency } from "../../utils/formatCurrency";
import StaffHistoryPage from "../staff/StaffHistoryPage";

type ActionFilter = "all" | SecurityAuditActionType;

const ACTION_LABELS: Record<SecurityAuditActionType, string> = {
  "submitted-bill-edit": "Submitted Bill Edit",
  "submitted-bill-item-remove": "Submitted Item Removed",
  "price-override": "Price Override",
  "pos-discount": "POS Discount",
  "order-reversal": "Return / Reversal",
  "held-bill-discard": "Held Bill Discarded",
  "cash-drawer-close": "Cash Drawer Closed",
  "inventory-stock-decrease": "Stock Decreased by Staff",
  "pin-verification-failed": "Failed PIN Alert",
  "security-config-updated": "Security Config Changed",
};

function escapeCsvCell(value: string | number | boolean | undefined): string {
  const str = String(value ?? "");
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export default function AdminLogsPage() {
  const [auditLogs, setAuditLogs] = useState<SecurityAuditLog[]>([]);
  const [actionFilter, setActionFilter] = useState<ActionFilter>("all");
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    const unsub = subscribeToSecurityAuditLogs((logs) => {
      setAuditLogs(logs);
    });
    return unsub;
  }, []);

  const filteredLogs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (actionFilter !== "all" && log.actionType !== actionFilter) {
        return false;
      }
      if (!q) return true;
      return (
        log.summary.toLowerCase().includes(q) ||
        (log.reason ?? "").toLowerCase().includes(q) ||
        (log.orderId ?? "").toLowerCase().includes(q) ||
        (log.actorEmail ?? "").toLowerCase().includes(q) ||
        (log.adminVerifierLabel ?? "").toLowerCase().includes(q)
      );
    });
  }, [auditLogs, actionFilter, searchTerm]);

  const metrics = useMemo(() => {
    const failedPins = auditLogs.filter(
      (l) => l.actionType === "pin-verification-failed",
    ).length;
    const billEditsOrRemovals = auditLogs.filter(
      (l) =>
        l.actionType === "submitted-bill-edit" ||
        l.actionType === "submitted-bill-item-remove" ||
        l.actionType === "order-reversal",
    ).length;
    const cashCloses = auditLogs.filter(
      (l) => l.actionType === "cash-drawer-close",
    ).length;
    const totalNegativeImpact = auditLogs
      .filter((l) => typeof l.amountImpact === "number" && l.amountImpact < 0)
      .reduce((sum, l) => sum + Math.abs(l.amountImpact ?? 0), 0);

    return {
      total: auditLogs.length,
      failedPins,
      billEditsOrRemovals,
      cashCloses,
      totalNegativeImpact: Math.round(totalNegativeImpact * 100) / 100,
    };
  }, [auditLogs]);

  function handleExportCsv() {
    const headers = [
      "ID",
      "Timestamp",
      "Action",
      "Severity",
      "Order/Ref",
      "Summary",
      "Reason",
      "Amount Impact",
      "Staff Email",
      "Role",
      "Admin Verified",
      "Verifier",
    ];
    const rows = filteredLogs.map((l) => [
      l.id,
      l.createdAt,
      ACTION_LABELS[l.actionType] ?? l.actionType,
      l.severity,
      l.orderId ?? "",
      l.summary,
      l.reason ?? "",
      l.amountImpact ?? "",
      l.actorEmail ?? l.actorUid,
      l.actorRole,
      l.verifiedByAdmin ? "Yes" : "No",
      l.adminVerifierLabel ?? "",
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map(escapeCsvCell).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `aroma-security-audit-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <section
        style={{
          maxWidth: "1360px",
          margin: "20px auto 0",
          padding: "0 24px",
          display: "grid",
          gap: "14px",
        }}
      >
        <div
          style={{
            background: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "14px",
            padding: "18px 20px",
            display: "grid",
            gap: "14px",
            boxShadow: "0 2px 8px rgba(15, 23, 42, 0.04)",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  fontSize: "1.12rem",
                  fontWeight: 800,
                  color: "#0f172a",
                }}
              >
                <ShieldCheck size={20} color="#0f766e" />
                Staff Security &amp; Accounting Audit Trail (Immutable)
              </div>
              <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#64748b" }}>
                Tracks submitted bill edits, removals, price overrides, discounts,
                reversals, discarded held bills, blind cash drawer closes, and failed Admin PIN attempts.
              </p>
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "9px 14px",
                borderRadius: "10px",
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#0f172a",
                fontWeight: 700,
                fontSize: "13px",
                cursor: "pointer",
              }}
            >
              <Download size={14} />
              Export Audit CSV
            </button>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
              gap: "10px",
            }}
          >
            <div style={{ padding: "12px", borderRadius: "10px", background: "#f8fafc", border: "1px solid #e2e8f0" }}>
              <span style={{ fontSize: "11px", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>
                Total Security Events
              </span>
              <strong style={{ display: "block", fontSize: "1.35rem", marginTop: "4px" }}>
                {metrics.total}
              </strong>
            </div>

            <div style={{ padding: "12px", borderRadius: "10px", background: "#fffbeb", border: "1px solid #fcd34d" }}>
              <span style={{ fontSize: "11px", fontWeight: 700, color: "#92400e", textTransform: "uppercase" }}>
                Edits / Voids / Reversals
              </span>
              <strong style={{ display: "block", fontSize: "1.35rem", marginTop: "4px", color: "#92400e" }}>
                {metrics.billEditsOrRemovals}
              </strong>
            </div>

            <div
              style={{
                padding: "12px",
                borderRadius: "10px",
                background: metrics.failedPins > 0 ? "#fef2f2" : "#f8fafc",
                border: metrics.failedPins > 0 ? "1px solid #fca5a5" : "1px solid #e2e8f0",
              }}
            >
              <span
                style={{
                  fontSize: "11px",
                  fontWeight: 700,
                  color: metrics.failedPins > 0 ? "#b91c1c" : "#64748b",
                  textTransform: "uppercase",
                }}
              >
                Failed PIN Alerts
              </span>
              <strong
                style={{
                  display: "block",
                  fontSize: "1.35rem",
                  marginTop: "4px",
                  color: metrics.failedPins > 0 ? "#b91c1c" : "#0f172a",
                }}
              >
                {metrics.failedPins}
              </strong>
            </div>

            <div style={{ padding: "12px", borderRadius: "10px", background: "#f0fdfa", border: "1px solid #99f6e4" }}>
              <span style={{ fontSize: "11px", fontWeight: 700, color: "#0f766e", textTransform: "uppercase" }}>
                Shift Cash Closes
              </span>
              <strong style={{ display: "block", fontSize: "1.35rem", marginTop: "4px", color: "#0f766e" }}>
                {metrics.cashCloses}
              </strong>
            </div>

            <div style={{ padding: "12px", borderRadius: "10px", background: "#f8fafc", border: "1px solid #e2e8f0" }}>
              <span style={{ fontSize: "11px", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>
                Downward Adjustments
              </span>
              <strong style={{ display: "block", fontSize: "1.35rem", marginTop: "4px" }}>
                {formatCurrency(metrics.totalNegativeImpact)}
              </strong>
            </div>
          </div>

          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 12px",
                borderRadius: "9px",
                border: "1px solid #cbd5e1",
                background: "#f8fafc",
                flex: "1 1 240px",
              }}
            >
              <Search size={15} color="#64748b" />
              <input
                type="search"
                placeholder="Search order #, staff email, reason, or summary..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                style={{ border: "none", outline: "none", background: "transparent", width: "100%", fontSize: "13px" }}
              />
            </div>

            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value as ActionFilter)}
              style={{
                padding: "9px 12px",
                borderRadius: "9px",
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                fontSize: "13px",
                fontWeight: 600,
              }}
            >
              <option value="all">All Security Events ({auditLogs.length})</option>
              {(Object.keys(ACTION_LABELS) as SecurityAuditActionType[]).map((key) => (
                <option key={key} value={key}>
                  {ACTION_LABELS[key]}
                </option>
              ))}
            </select>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <thead>
                <tr style={{ background: "#f8fafc", textAlign: "left", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "10px" }}>Time</th>
                  <th style={{ padding: "10px" }}>Event</th>
                  <th style={{ padding: "10px" }}>Order / Ref</th>
                  <th style={{ padding: "10px" }}>Summary &amp; Reason</th>
                  <th style={{ padding: "10px" }}>Impact</th>
                  <th style={{ padding: "10px" }}>Staff Actor</th>
                  <th style={{ padding: "10px" }}>Admin Check</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: "20px", textAlign: "center", color: "#64748b" }}>
                      No staff security audit events recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => (
                    <tr key={log.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ padding: "10px", whiteSpace: "nowrap", color: "#475569" }}>
                        {new Date(log.createdAt).toLocaleString("en-IN")}
                      </td>
                      <td style={{ padding: "10px", whiteSpace: "nowrap" }}>
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            padding: "3px 8px",
                            borderRadius: "999px",
                            fontSize: "11px",
                            fontWeight: 700,
                            background:
                              log.severity === "critical"
                                ? "#fee2e2"
                                : log.severity === "warning"
                                  ? "#fef3c7"
                                  : "#e0f2fe",
                            color:
                              log.severity === "critical"
                                ? "#b91c1c"
                                : log.severity === "warning"
                                  ? "#92400e"
                                  : "#0369a1",
                          }}
                        >
                          {log.severity === "critical" && <ShieldAlert size={11} />}
                          {ACTION_LABELS[log.actionType] ?? log.actionType}
                        </span>
                      </td>
                      <td style={{ padding: "10px", fontWeight: 700 }}>
                        {log.orderId || "—"}
                      </td>
                      <td style={{ padding: "10px", maxWidth: "340px" }}>
                        <div style={{ fontWeight: 600, color: "#0f172a" }}>{log.summary}</div>
                        {log.reason && (
                          <div style={{ fontSize: "12px", color: "#64748b", marginTop: "2px" }}>
                            Reason: {log.reason}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: "10px", whiteSpace: "nowrap", fontWeight: 700 }}>
                        {typeof log.amountImpact === "number"
                          ? `${log.amountImpact < 0 ? "-" : log.amountImpact > 0 ? "+" : ""}${formatCurrency(Math.abs(log.amountImpact))}`
                          : "—"}
                      </td>
                      <td style={{ padding: "10px" }}>
                        <div>{log.actorEmail || log.actorUid}</div>
                        <small style={{ color: "#64748b", textTransform: "uppercase" }}>
                          {log.actorRole}
                        </small>
                      </td>
                      <td style={{ padding: "10px", whiteSpace: "nowrap" }}>
                        {log.verifiedByAdmin ? (
                          <span style={{ color: "#0f766e", fontWeight: 700 }}>
                            ✓ {log.adminVerifierLabel || "Admin Verified"}
                          </span>
                        ) : (
                          <span style={{ color: "#b91c1c", fontWeight: 700 }}>
                            Not Verified
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <StaffHistoryPage />
    </div>
  );
}
