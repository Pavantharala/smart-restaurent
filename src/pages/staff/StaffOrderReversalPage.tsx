// ============================================================
// SMART CAFE - STAFF ORDER RETURN, REVERSAL & CANCELLED LEDGER
// ============================================================
//
// Lookup any Cafe Order ID (SCD/SCW/SCR) or POS Receipt # (POS-),
// reverse specific returned products or the full order/bill,
// optionally restock inventory, record refund, and redirect
// straight to the Reversed & Cancelled Orders ledger.
// ============================================================

import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Printer,
  RotateCcw,
  Search,
} from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import { useOrder, type ReturnReversalItemSelection } from "../../context/OrderContext";
import { usePos } from "../../context/PosContext";
import { useMenu } from "../../context/MenuContext";
import { useInventory } from "../../context/InventoryContext";
import {
  completeManualRefundInFirestore,
  createManualRefundRequestInFirestore,
  subscribeToRefunds,
} from "../../services/paymentFirestore";
import {
  recordSecurityAuditLog,
} from "../../services/securityFirestore";
import { db } from "../../firebase";
import { formatCurrency } from "../../utils/formatCurrency";
import { recordStaffHistoryEvent } from "../../utils/staffHistory";
import type { Order, OrderItem } from "../../types/Order";
import type { PosCartLine, PosTransaction } from "../../types/Pos";
import type { RefundMethod, RefundRecord } from "../../types/Financial";

import "./StaffOrderReversalPage.css";

interface UnifiedItemRow {
  key: string;
  targetType: "original" | "batch";
  batchId?: string;
  itemIndex: number;
  menuItemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  alreadyReversed: boolean;
  labelSuffix?: string;
}

const REASON_PRESETS = [
  "Customer Returned Product",
  "Wrong Item Served / Packed",
  "Customer Changed Mind",
  "Quality / Freshness Issue",
  "Duplicate Billing Reversal",
];

function getOrderCollectedTotal(order: Order): number {
  const explicitCollected = Number(order.collectedAmount ?? 0);
  if (explicitCollected > 0) return Math.round(explicitCollected * 100) / 100;
  let sum = order.paymentStatus === "paid" ? Number(order.totalAmount) || 0 : 0;
  for (const batch of order.additionalBatches ?? []) {
    if (batch.status !== "cancelled" && batch.paymentStatus === "paid") {
      sum += Number(batch.totalAmount) || 0;
    }
  }
  return Math.round(sum * 100) / 100;
}

export default function StaffOrderReversalPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, role } = useAuth();
  const { orders, processOrderReturnReversal } = useOrder();
  const { posTransactions } = usePos();
  const { getItemById } = useMenu();
  const { inventoryMap, adjustStock } = useInventory();

  const activeTab: "reversal" | "cancelled" =
    searchParams.get("tab") === "cancelled" ? "cancelled" : "reversal";

  const requestedOrderId = searchParams.get("orderId") || "";
  const reversedHighlightId = searchParams.get("reversedId") || "";
  const reversedRefundId = searchParams.get("refundId") || "";

  const [lookupInput, setLookupInput] = useState(requestedOrderId);
  const [manualLookupQuery, setManualLookupQuery] = useState<string | null>(
    null,
  );
  const activeLookupQuery = manualLookupQuery ?? requestedOrderId;

  const [scope, setScope] = useState<"full-order" | "item">("item");
  const [selectedQtyMap, setSelectedQtyMap] = useState<Record<string, number>>(
    {},
  );
  const [reasonPreset, setReasonPreset] = useState("");
  const [customNotes, setCustomNotes] = useState("");
  const [staffName, setStaffName] = useState("");
  const [refundMethod, setRefundMethod] = useState<RefundMethod>("cash");
  const [payoutReference, setPayoutReference] = useState("");
  const [restockReturnedItems, setRestockReturnedItems] = useState(true);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [cancelledSearch, setCancelledSearch] = useState("");
  const [ledgerFilter, setLedgerFilter] = useState<
    "all" | "reversal" | "cancelled" | "partial"
  >("all");

  useEffect(() => {
    if (role !== "staff" && role !== "admin") {
      return undefined;
    }
    const unsubscribe = subscribeToRefunds(
      (loaded) => setRefunds(loaded),
      (err) => console.error("Smart Cafe: Refund ledger listener error:", err),
      db,
    );
    return () => {
      unsubscribe();
    };
  }, [role]);

  const normalizedQuery = activeLookupQuery.trim().replace(/^#/, "").toLowerCase();

  const matchedOrder = useMemo<Order | undefined>(() => {
    if (!normalizedQuery) return undefined;
    return (
      orders.find((o) => o.id.toLowerCase() === normalizedQuery) ||
      orders.find((o) => o.id.toLowerCase().endsWith(normalizedQuery)) ||
      orders.find((o) => o.id.toLowerCase().includes(normalizedQuery))
    );
  }, [orders, normalizedQuery]);

  const matchedPosTx = useMemo<PosTransaction | undefined>(() => {
    if (matchedOrder || !normalizedQuery) return undefined;
    return (
      posTransactions.find(
        (tx) =>
          tx.id.toLowerCase() === normalizedQuery ||
          tx.receiptNumber.toLowerCase() === normalizedQuery,
      ) ||
      posTransactions.find((tx) =>
        tx.receiptNumber.toLowerCase().endsWith(normalizedQuery),
      ) ||
      posTransactions.find((tx) =>
        tx.receiptNumber.toLowerCase().includes(normalizedQuery),
      )
    );
  }, [posTransactions, matchedOrder, normalizedQuery]);

  const itemRows: UnifiedItemRow[] = useMemo(() => {
    if (matchedOrder) {
      const rows: UnifiedItemRow[] = (matchedOrder.items ?? []).map(
        (item: OrderItem, idx: number) => ({
          key: `orig-${idx}`,
          targetType: "original",
          itemIndex: idx,
          menuItemId: item.menuItemId,
          name: item.name,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          alreadyReversed:
            item.itemStatus === "unavailable" ||
            item.itemStatus === "cancelled",
        }),
      );

      (matchedOrder.additionalBatches ?? []).forEach((batch, bIdx) => {
        if (batch.status === "cancelled") return;
        batch.items.forEach((item, idx) => {
          rows.push({
            key: `batch-${batch.id}-${idx}`,
            targetType: "batch",
            batchId: batch.id,
            itemIndex: idx,
            menuItemId: item.menuItemId,
            name: item.name,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            alreadyReversed:
              item.itemStatus === "unavailable" ||
              item.itemStatus === "cancelled",
            labelSuffix: `Added Batch #${bIdx + 1}`,
          });
        });
      });

      return rows;
    }

    if (matchedPosTx) {
      return matchedPosTx.items.map((line: PosCartLine, idx: number) => ({
        key: `pos-${idx}`,
        targetType: "original",
        itemIndex: idx,
        menuItemId: line.menuItemId,
        name: line.name,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        alreadyReversed: false,
      }));
    }

    return [];
  }, [matchedOrder, matchedPosTx]);

  const existingPosRefundsTotal = useMemo(() => {
    if (!matchedPosTx) return 0;
    return Math.round(
      refunds
        .filter(
          (r) =>
            r.posTransactionId === matchedPosTx.receiptNumber ||
            r.posTransactionId === matchedPosTx.id,
        )
        .reduce((sum, r) => sum + (Number(r.amount) || 0), 0) * 100,
    ) / 100;
  }, [refunds, matchedPosTx]);

  const activeRows = itemRows.filter((r) => !r.alreadyReversed);

  const collectedTotal = useMemo(() => {
    if (matchedOrder) return getOrderCollectedTotal(matchedOrder);
    if (matchedPosTx) return Number(matchedPosTx.totalAmount) || 0;
    return 0;
  }, [matchedOrder, matchedPosTx]);

  const alreadyRefunded = matchedOrder
    ? Math.round((Number(matchedOrder.refundedAmount ?? 0) || 0) * 100) / 100
    : existingPosRefundsTotal;

  const remainingRefundable = Math.max(
    0,
    Math.round((collectedTotal - alreadyRefunded) * 100) / 100,
  );

  const gstRate = matchedOrder
    ? Math.max(0, Number(matchedOrder.gstRate) || 0)
    : matchedPosTx
      ? Math.max(0, Number(matchedPosTx.gstRate) || 0)
      : 0;

  const selectedReversalPreTax = useMemo(() => {
    if (scope === "full-order") {
      return activeRows.reduce(
        (sum, row) => sum + row.unitPrice * row.quantity,
        0,
      );
    }
    return activeRows.reduce((sum, row) => {
      const qty = Math.min(row.quantity, Math.max(0, selectedQtyMap[row.key] ?? 0));
      return sum + row.unitPrice * qty;
    }, 0);
  }, [scope, activeRows, selectedQtyMap]);

  const estimatedReversalWithTax = useMemo(() => {
    if (matchedPosTx && matchedPosTx.subtotal > 0) {
      if (scope === "full-order") {
        return remainingRefundable;
      }
      const ratio = Math.min(1, selectedReversalPreTax / matchedPosTx.subtotal);
      return Math.min(
        remainingRefundable,
        Math.round(matchedPosTx.totalAmount * ratio * 100) / 100,
      );
    }
    const raw =
      Math.round(selectedReversalPreTax * (1 + gstRate / 100) * 100) / 100;
    if (collectedTotal > 0) {
      return Math.min(remainingRefundable, raw);
    }
    return raw;
  }, [
    matchedPosTx,
    scope,
    remainingRefundable,
    selectedReversalPreTax,
    gstRate,
    collectedTotal,
  ]);

  const recentOrderChips = useMemo(() => {
    const orderChips = orders
      .filter((o) => o.status !== "cancelled")
      .slice(0, 5)
      .map((o) => ({
        id: o.id,
        label: `#${o.id.slice(-8)} · ${o.customer.name}`,
      }));
    const posChips = posTransactions.slice(0, 4).map((tx) => ({
      id: tx.receiptNumber,
      label: `${tx.receiptNumber} · ${tx.customerName}`,
    }));
    return [...orderChips, ...posChips];
  }, [orders, posTransactions]);

  function handleLookupSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage("");
    setSelectedQtyMap({});
    setManualLookupQuery(lookupInput.trim());
    switchTab("reversal");
  }

  function handleSelectQuickChip(id: string) {
    setErrorMessage("");
    setLookupInput(id);
    setManualLookupQuery(id);
    setSelectedQtyMap({});
    switchTab("reversal");
  }

  function toggleRowSelection(row: UnifiedItemRow) {
    setSelectedQtyMap((prev) => {
      const current = prev[row.key] ?? 0;
      if (current > 0) {
        const next = { ...prev };
        delete next[row.key];
        return next;
      }
      return { ...prev, [row.key]: row.quantity };
    });
  }

  async function restockItemsIfTracked(
    returned: Array<{ menuItemId: string; name: string; quantity: number }>,
    referenceId: string,
  ) {
    if (!restockReturnedItems) return;
    for (const item of returned) {
      const inv = inventoryMap.get(item.menuItemId);
      const menuItem = getItemById(item.menuItemId);
      if (!inv || !inv.trackInventory || !menuItem) continue;
      try {
        await adjustStock({
          menuItem,
          movementType: "restock",
          quantity: item.quantity,
          orderId: referenceId,
          notes: `Returned & reversed (${reasonPreset})`,
        });
      } catch (err) {
        console.warn("Smart Cafe: Restock skipped for item:", item.name, err);
      }
    }
  }

  async function executeSubmitReversal() {
    if (!user?.uid || user.uid.startsWith("local-")) {
      setErrorMessage("A signed-in Staff or Admin Firebase account is required.");
      return;
    }

    const trimmedStaffName = staffName.trim();
    const resolvedReason =
      customNotes.trim() && reasonPreset
        ? `${reasonPreset} — ${customNotes.trim()}`
        : customNotes.trim() || reasonPreset.trim();

    if (trimmedStaffName.length < 2) {
      setErrorMessage("Staff Name is mandatory for accounting before submitting a reversal.");
      return;
    }

    if (resolvedReason.length < 3) {
      setErrorMessage("Please select or enter why this item / bill is being replaced or reversed.");
      return;
    }

    const selectedItemsList: Array<{
      row: UnifiedItemRow;
      returnQuantity: number;
    }> =
      scope === "full-order"
        ? activeRows.map((row) => ({ row, returnQuantity: row.quantity }))
        : activeRows
            .filter((row) => (selectedQtyMap[row.key] ?? 0) > 0)
            .map((row) => ({
              row,
              returnQuantity: Math.min(
                row.quantity,
                selectedQtyMap[row.key] ?? 0,
              ),
            }));

    if (selectedItemsList.length === 0) {
      setErrorMessage("Select at least one product to reverse.");
      return;
    }

    setIsSubmitting(true);
    try {
      const resolvedNote = `Staff: ${trimmedStaffName}${customNotes.trim() ? ` · ${customNotes.trim()}` : ""}`;

      if (matchedOrder) {
        const selections: ReturnReversalItemSelection[] = selectedItemsList.map(
          ({ row, returnQuantity }) => ({
            targetType: row.targetType,
            ...(row.batchId ? { batchId: row.batchId } : {}),
            itemIndex: row.itemIndex,
            returnQuantity,
          }),
        );

        const result = await processOrderReturnReversal({
          orderId: matchedOrder.id,
          scope,
          selectedItems: selections,
          reason: resolvedReason,
          staffName: trimmedStaffName,
          refundMethod,
          payoutReference: payoutReference.trim() || undefined,
          notes: resolvedNote,
        });

        await restockItemsIfTracked(result.returnedItems, matchedOrder.id);

        await recordSecurityAuditLog({
          actionType: "order-reversal",
          severity: "warning",
          summary: `Order reversal (${scope}) by ${trimmedStaffName} on #${matchedOrder.id}: ${result.returnedItems.map((i) => `${i.name} × ${i.quantity}`).join(", ")}`,
          reason: resolvedReason,
          orderId: matchedOrder.id,
          amountImpact: -(result.refundAmount || result.cancelledAmount),
          actorUid: user.uid,
          actorEmail: user.email ?? undefined,
          actorRole: role === "admin" ? "admin" : "staff",
          verifiedByAdmin: role === "admin",
          adminVerifierLabel: `Staff: ${trimmedStaffName}`,
        });

        setSelectedQtyMap({});
        navigate(
          `/staff/reversals?tab=cancelled&reversedId=${encodeURIComponent(
            result.orderId,
          )}${
            result.refundId
              ? `&refundId=${encodeURIComponent(result.refundId)}`
              : ""
          }`,
        );
        return;
      }

      if (matchedPosTx) {
        if (remainingRefundable <= 0 || estimatedReversalWithTax <= 0) {
          throw new Error(
            "This billing receipt has already been fully reversed / refunded.",
          );
        }

        const isFullPosReversal =
          scope === "full-order" ||
          (selectedItemsList.length === activeRows.length &&
            selectedItemsList.every(
              ({ row, returnQuantity }) => returnQuantity === row.quantity,
            ));

        const summaryNames = selectedItemsList
          .map(({ row, returnQuantity }) => `${row.name} × ${returnQuantity}`)
          .join(", ");

        const createdRefund = await createManualRefundRequestInFirestore(
          {
            posTransactionId: matchedPosTx.receiptNumber,
            scope: isFullPosReversal ? "full-order" : "pos",
            customerName: matchedPosTx.customerName || "Walk-in Customer",
            originalPaymentReference: matchedPosTx.upiReference,
            refundMethod,
            amount: estimatedReversalWithTax,
            reason: resolvedReason,
            notes: `Staff: ${trimmedStaffName} · ${summaryNames}${
              customNotes.trim() ? ` · ${customNotes.trim()}` : ""
            }`,
            actorUid: user.uid,
            actorEmail: user.email ?? undefined,
          },
          db,
        );

        await completeManualRefundInFirestore(
          {
            refundId: createdRefund.id,
            payoutReference: payoutReference.trim() || undefined,
            notes: resolvedNote || summaryNames,
            actorUid: user.uid,
            actorEmail: user.email ?? undefined,
          },
          db,
        );

        await restockItemsIfTracked(
          selectedItemsList.map(({ row, returnQuantity }) => ({
            menuItemId: row.menuItemId,
            name: row.name,
            quantity: returnQuantity,
          })),
          matchedPosTx.receiptNumber,
        );

        await recordSecurityAuditLog({
          actionType: "order-reversal",
          severity: "warning",
          summary: `Billing receipt reversal (${isFullPosReversal ? "full" : "partial"}) by ${trimmedStaffName} on ${matchedPosTx.receiptNumber}: ${summaryNames}`,
          reason: resolvedReason,
          orderId: matchedPosTx.receiptNumber,
          amountImpact: -estimatedReversalWithTax,
          actorUid: user.uid,
          actorEmail: user.email ?? undefined,
          actorRole: role === "admin" ? "admin" : "staff",
          verifiedByAdmin: role === "admin",
          adminVerifierLabel: `Staff: ${trimmedStaffName}`,
        });

        recordStaffHistoryEvent({
          dedupeKey: `pos-reversal-${matchedPosTx.receiptNumber}-${createdRefund.id}`,
          category: "order",
          title: isFullPosReversal
            ? "Billing Receipt Reversed"
            : "Billing Product Return Processed",
          description: `By ${trimmedStaffName} · ${matchedPosTx.receiptNumber}: ${summaryNames} (${resolvedReason}) · Refunded ${formatCurrency(
            estimatedReversalWithTax,
          )}.`,
          entityId: matchedPosTx.receiptNumber,
        });

        setSelectedQtyMap({});
        navigate(
          `/staff/reversals?tab=cancelled&reversedId=${encodeURIComponent(
            matchedPosTx.receiptNumber,
          )}&refundId=${encodeURIComponent(createdRefund.id)}`,
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not process reversal.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmitReversal() {
    setErrorMessage("");

    if (!user?.uid || user.uid.startsWith("local-")) {
      setErrorMessage("A signed-in Staff or Admin Firebase account is required.");
      return;
    }

    if (!matchedOrder && !matchedPosTx) {
      setErrorMessage("Enter a valid Order ID or Billing Receipt # first.");
      return;
    }

    const hasSelection =
      scope === "full-order"
        ? activeRows.length > 0
        : activeRows.some((row) => (selectedQtyMap[row.key] ?? 0) > 0);

    if (!hasSelection) {
      setErrorMessage("Select at least one product to reverse.");
      return;
    }

    await executeSubmitReversal();
  }

  // Build unified Reversed / Cancelled ledger rows
  const reversalLedgerRows = useMemo(() => {
    const q = cancelledSearch.trim().toLowerCase();
    const entries: Array<{
      id: string;
      sourceType: "order" | "pos";
      orderId?: string;
      refundId?: string;
      customerName: string;
      scopeLabel: string;
      statusLabel: string;
      statusTone: "is-cancelled" | "is-refunded" | "is-partial";
      reason: string;
      amount: number;
      methodLabel: string;
      timestamp: string;
    }> = [];

    const refundedOrderIds = new Set<string>();

    for (const r of refunds) {
      if (r.orderId) refundedOrderIds.add(r.orderId);
      const isFull = r.scope === "full-order";
      entries.push({
        id: r.id,
        sourceType: r.posTransactionId ? "pos" : "order",
        orderId: r.orderId || r.posTransactionId,
        refundId: r.id,
        customerName: r.customerName,
        scopeLabel: isFull
          ? "Full Reversal"
          : r.posTransactionId
            ? "Billing Product Return"
            : "Product Return",
        statusLabel: isFull ? "Reversed & Refunded" : "Partial Refund",
        statusTone: isFull ? "is-refunded" : "is-partial",
        reason: r.notes ? `${r.reason} · ${r.notes}` : r.reason,
        amount: r.amount,
        methodLabel: r.refundMethod.toUpperCase(),
        timestamp: r.completedAt || r.createdAt,
      });
    }

    for (const o of orders) {
      const hasItemCancels = (o.itemCancellations?.length ?? 0) > 0;
      const isCancelled = o.status === "cancelled";
      if (!isCancelled && !hasItemCancels) continue;
      if (refundedOrderIds.has(o.id) && isCancelled) continue;

      const reasonSummary =
        o.itemCancellations
          ?.map((c) => `${c.name} × ${c.quantity} (${c.reason})`)
          .join(", ") || o.orderNotes || "Cancelled Order";

      entries.push({
        id: `ord-${o.id}`,
        sourceType: "order",
        orderId: o.id,
        customerName: o.customer.name,
        scopeLabel: isCancelled ? "Full Cancelled" : "Product Cancelled",
        statusLabel: isCancelled ? "Cancelled" : "Partial Reversal",
        statusTone: isCancelled ? "is-cancelled" : "is-partial",
        reason: reasonSummary,
        amount: o.refundedAmount || o.totalAmount,
        methodLabel: o.paymentMethod.toUpperCase(),
        timestamp: o.updatedAt || o.createdAt,
      });
    }

    return entries
      .filter((row) => {
        if (!q) return true;
        return (
          (row.orderId ?? "").toLowerCase().includes(q) ||
          (row.refundId ?? "").toLowerCase().includes(q) ||
          row.customerName.toLowerCase().includes(q) ||
          row.reason.toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) =>
          new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      );
  }, [refunds, orders, cancelledSearch]);

  const filteredLedgerRows = useMemo(() => {
    if (ledgerFilter === "all") return reversalLedgerRows;
    if (ledgerFilter === "reversal") {
      return reversalLedgerRows.filter(
        (r) =>
          r.statusTone === "is-refunded" ||
          r.statusTone === "is-partial" ||
          Boolean(r.refundId),
      );
    }
    if (ledgerFilter === "cancelled") {
      return reversalLedgerRows.filter(
        (r) =>
          r.statusTone === "is-cancelled" ||
          r.scopeLabel.toLowerCase().includes("cancelled"),
      );
    }
    return reversalLedgerRows.filter((r) => r.statusTone === "is-partial");
  }, [reversalLedgerRows, ledgerFilter]);

  const reversalFilterCount = useMemo(
    () =>
      reversalLedgerRows.filter(
        (r) =>
          r.statusTone === "is-refunded" ||
          r.statusTone === "is-partial" ||
          Boolean(r.refundId),
      ).length,
    [reversalLedgerRows],
  );

  const cancelledOnlyCount = useMemo(
    () =>
      reversalLedgerRows.filter(
        (r) =>
          r.statusTone === "is-cancelled" ||
          r.scopeLabel.toLowerCase().includes("cancelled"),
      ).length,
    [reversalLedgerRows],
  );

  const partialReturnCount = useMemo(
    () =>
      reversalLedgerRows.filter((r) => r.statusTone === "is-partial").length,
    [reversalLedgerRows],
  );

  function switchTab(nextTab: "reversal" | "cancelled") {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("tab", nextTab);
      return next;
    });
  }

  return (
    <main className="srev-shell">
      <header className="srev-topbar">
        <div className="srev-title">
          <h1>Order Returns, Reversals &amp; Cancelled Bills</h1>
          <p>
            Look up any Order ID or Billing Receipt # to reverse full orders or
            returned products and inspect cancelled records.
          </p>
        </div>

        <div className="srev-tabs">
          <button
            type="button"
            className={`srev-tab-btn ${activeTab === "reversal" ? "active" : ""}`}
            onClick={() => switchTab("reversal")}
          >
            <RotateCcw size={15} />
            Product / Order Reversal
          </button>

          <button
            type="button"
            className={`srev-tab-btn ${activeTab === "cancelled" ? "active" : ""}`}
            onClick={() => switchTab("cancelled")}
          >
            <AlertTriangle size={15} />
            Reversed &amp; Cancelled ({reversalLedgerRows.length})
          </button>
        </div>
      </header>

      {activeTab === "reversal" ? (
        <>
          {/* ORDER / RECEIPT LOOKUP */}
          <section className="srev-card">
            <form className="srev-lookup-row" onSubmit={handleLookupSubmit}>
              <div className="srev-search-input">
                <Search size={17} color="#64748b" />
                <input
                  type="search"
                  placeholder="Enter Order ID (SCDD-..., SCDT-..., SCD-...) or Billing Receipt # (SCDP-..., SCP-...)"
                  value={lookupInput}
                  onChange={(e) => setLookupInput(e.target.value)}
                />
              </div>

              <button type="submit" className="srev-btn-primary">
                <Search size={15} />
                Find Order
              </button>

              <Link to="/staff/billing" className="srev-btn-secondary">
                <ArrowLeft size={15} />
                Back to Billing
              </Link>
            </form>

            {recentOrderChips.length > 0 && (
              <div className="srev-quick-chips">
                <span style={{ fontSize: "0.78rem", color: "#64748b", fontWeight: 700 }}>
                  Quick Select:
                </span>
                {recentOrderChips.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    className="srev-chip"
                    onClick={() => handleSelectQuickChip(chip.id)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            )}
          </section>

          {errorMessage && (
            <div className="srev-banner-error" role="alert">
              {errorMessage}
            </div>
          )}

          {normalizedQuery && !matchedOrder && !matchedPosTx && (
            <section className="srev-card">
              <p style={{ margin: 0, color: "#64748b" }}>
                No active or completed Cafe Order or Billing Receipt matched{" "}
                <strong>{activeLookupQuery}</strong>. Double-check the ID and try
                again.
              </p>
            </section>
          )}

          {(matchedOrder || matchedPosTx) && (
            <>
              {matchedOrder?.status === "cancelled" && (
                <div className="srev-banner-error" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                  <span>
                    Order #{matchedOrder.id} is already cancelled and cannot be reversed again.
                  </span>
                  <button
                    type="button"
                    className="srev-btn-secondary"
                    onClick={() => switchTab("cancelled")}
                  >
                    View in Cancelled Ledger
                  </button>
                </div>
              )}

              <div className="srev-grid-two">
                {/* LEFT: ORDER DETAILS + ITEMS SELECTION */}
                <section className="srev-card">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: "10px",
                      alignItems: "center",
                    }}
                  >
                    <div>
                      <h2 style={{ margin: 0, fontSize: "1.08rem" }}>
                        {matchedOrder
                          ? `Order #${matchedOrder.id}`
                          : `Billing Receipt #${matchedPosTx!.receiptNumber}`}
                      </h2>
                      <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "3px" }}>
                        {matchedOrder
                          ? `${matchedOrder.customer.name} · ${matchedOrder.type.toUpperCase()} · Status: ${matchedOrder.status.toUpperCase()}`
                          : `${matchedPosTx!.customerName} · Counter Billing · ${matchedPosTx!.paymentMode.toUpperCase()}`}
                      </div>
                    </div>

                    {matchedOrder && (
                      <Link
                        to={`/staff/orders/${encodeURIComponent(matchedOrder.id)}`}
                        className="srev-btn-secondary"
                      >
                        <ExternalLink size={14} />
                        Order Details
                      </Link>
                    )}
                  </div>

                  {/* REVERSAL SCOPE TOGGLE */}
                  <div className="srev-scope-row">
                    <button
                      type="button"
                      className={`srev-scope-card ${
                        scope === "item" ? "active" : ""
                      }`}
                      onClick={() => setScope("item")}
                    >
                      <span>Product-Level Return</span>
                      <small>Reverse only selected returned item(s)</small>
                    </button>

                    <button
                      type="button"
                      className={`srev-scope-card ${
                        scope === "full-order" ? "active" : ""
                      }`}
                      onClick={() => setScope("full-order")}
                    >
                      <span>Full Order Reversal</span>
                      <small>Cancel entire bill &amp; reverse full balance</small>
                    </button>
                  </div>

                  {/* PRODUCT LIST */}
                  <div className="srev-items-list">
                    {itemRows.map((row) => {
                      const selectedQty =
                        scope === "full-order" && !row.alreadyReversed
                          ? row.quantity
                          : selectedQtyMap[row.key] ?? 0;
                      const isSelected = !row.alreadyReversed && selectedQty > 0;

                      return (
                        <div
                          key={row.key}
                          className={`srev-item-row ${
                            row.alreadyReversed
                              ? "is-returned"
                              : isSelected
                                ? "is-selected"
                                : ""
                          }`}
                        >
                          <label
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "10px",
                              cursor:
                                row.alreadyReversed || scope === "full-order"
                                  ? "default"
                                  : "pointer",
                            }}
                          >
                            <input
                              type="checkbox"
                              disabled={
                                row.alreadyReversed || scope === "full-order"
                              }
                              checked={isSelected}
                              onChange={() => toggleRowSelection(row)}
                            />
                            <div>
                              <strong style={{ display: "block", fontSize: "0.9rem" }}>
                                {row.name} × {row.quantity}
                              </strong>
                              <small style={{ color: "#64748b" }}>
                                {formatCurrency(row.unitPrice)} each
                                {row.labelSuffix ? ` · ${row.labelSuffix}` : ""}
                                {row.alreadyReversed ? " · ALREADY REVERSED" : ""}
                              </small>
                            </div>
                          </label>

                          <div className="srev-qty-select">
                            {scope === "item" &&
                              isSelected &&
                              row.quantity > 1 && (
                                <label style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                                  <span>Return Qty:</span>
                                  <select
                                    className="srev-select"
                                    style={{ width: "68px", padding: "5px 8px" }}
                                    value={selectedQty}
                                    onChange={(e) =>
                                      setSelectedQtyMap((prev) => ({
                                        ...prev,
                                        [row.key]: Number(e.target.value),
                                      }))
                                    }
                                  >
                                    {Array.from(
                                      { length: row.quantity },
                                      (_, i) => i + 1,
                                    ).map((n) => (
                                      <option key={n} value={n}>
                                        {n}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              )}

                            <strong>
                              {formatCurrency(
                                row.unitPrice *
                                  (isSelected ? selectedQty : row.quantity),
                              )}
                            </strong>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* RIGHT: REFUND / REVERSAL SUBMISSION PANEL */}
                <aside className="srev-card">
                  <h3 style={{ margin: 0, fontSize: "1.02rem" }}>
                    Reversal &amp; Refund Details
                  </h3>

                  <label style={{ fontSize: "0.82rem", fontWeight: 700, display: "flex", flexDirection: "column", gap: "5px" }}>
                    Staff Name (Mandatory for Accounting) *
                    <input
                      type="text"
                      required
                      className="srev-input"
                      placeholder="Enter staff member full name"
                      value={staffName}
                      onChange={(e) => setStaffName(e.target.value)}
                    />
                  </label>

                  <label style={{ fontSize: "0.82rem", fontWeight: 700, display: "flex", flexDirection: "column", gap: "5px" }}>
                    Return / Replacement / Reversal Reason *
                    <select
                      className="srev-select"
                      value={reasonPreset}
                      onChange={(e) => setReasonPreset(e.target.value)}
                    >
                      <option value="">-- Select reason for replacement / reversal --</option>
                      {REASON_PRESETS.map((preset) => (
                        <option key={preset} value={preset}>
                          {preset}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label style={{ fontSize: "0.82rem", fontWeight: 700, display: "flex", flexDirection: "column", gap: "5px" }}>
                    Refund Method (if payment collected)
                    <select
                      className="srev-select"
                      value={refundMethod}
                      onChange={(e) =>
                        setRefundMethod(e.target.value as RefundMethod)
                      }
                    >
                      <option value="cash">Cash Refund at Counter</option>
                      <option value="upi">UPI Transfer / Reversal</option>
                    </select>
                  </label>

                  {refundMethod === "upi" && (
                    <input
                      type="text"
                      className="srev-input"
                      placeholder="UPI Refund Reference / UTR (optional)"
                      value={payoutReference}
                      onChange={(e) => setPayoutReference(e.target.value)}
                    />
                  )}

                  <input
                    type="text"
                    className="srev-input"
                    placeholder="Additional notes (optional)"
                    value={customNotes}
                    onChange={(e) => setCustomNotes(e.target.value)}
                  />

                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      fontSize: "0.83rem",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={restockReturnedItems}
                      onChange={(e) => setRestockReturnedItems(e.target.checked)}
                    />
                    Restock returned stock-tracked products to inventory
                  </label>

                  <div className="srev-summary-box">
                    <div className="srev-summary-line">
                      <span>Amount Collected</span>
                      <span>{formatCurrency(collectedTotal)}</span>
                    </div>
                    <div className="srev-summary-line">
                      <span>Already Refunded</span>
                      <span>{formatCurrency(alreadyRefunded)}</span>
                    </div>
                    <div className="srev-summary-total">
                      <span>
                        {collectedTotal > 0
                          ? "Refund / Reversal Due"
                          : "Cancelled Bill Value"}
                      </span>
                      <span>{formatCurrency(estimatedReversalWithTax)}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="srev-btn-danger"
                    disabled={
                      isSubmitting ||
                      matchedOrder?.status === "cancelled" ||
                      activeRows.length === 0 ||
                      (scope === "item" && selectedReversalPreTax <= 0) ||
                      Boolean(matchedPosTx && remainingRefundable <= 0)
                    }
                    onClick={() => void handleSubmitReversal()}
                  >
                    <RotateCcw size={16} />
                    {isSubmitting
                      ? "Processing Reversal..."
                      : scope === "full-order"
                        ? "Submit Full Order Reversal"
                        : "Submit Product Reversal"}
                  </button>
                </aside>
              </div>
            </>
          )}
        </>
      ) : (
        /* TAB 2: REVERSED & CANCELLED ORDERS LEDGER */
        <>
          {reversedHighlightId && (
            <div className="srev-banner-success" role="status">
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <CheckCircle2 size={18} />
                <span>
                  Reversal recorded for{" "}
                  <strong>#{reversedHighlightId}</strong>
                  {reversedRefundId ? ` (Refund #${reversedRefundId})` : ""}.
                </span>
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="srev-btn-secondary"
                  onClick={() => window.print()}
                >
                  <Printer size={14} />
                  Print Reversal Record
                </button>
                <button
                  type="button"
                  className="srev-btn-primary"
                  onClick={() => {
                    setLookupInput("");
                    setManualLookupQuery("");
                    switchTab("reversal");
                  }}
                >
                  <RotateCcw size={14} />
                  New Reversal
                </button>
              </div>
            </div>
          )}

          <section className="srev-card">
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "space-between",
                gap: "10px",
                alignItems: "center",
              }}
            >
              <div className="srev-search-input" style={{ maxWidth: "420px" }}>
                <Search size={16} color="#64748b" />
                <input
                  type="search"
                  placeholder="Search cancelled / reversed orders, refund #, or customer..."
                  value={cancelledSearch}
                  onChange={(e) => setCancelledSearch(e.target.value)}
                />
              </div>

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="srev-btn-primary"
                  onClick={() => switchTab("reversal")}
                >
                  <RotateCcw size={15} />
                  Process Return / Reversal
                </button>
                <Link to="/staff/billing" className="srev-btn-secondary">
                  <ArrowLeft size={15} />
                  Back to Billing
                </Link>
              </div>
            </div>

            <div className="srev-quick-chips">
              <button
                type="button"
                className={`srev-chip ${ledgerFilter === "all" ? "is-active" : ""}`}
                onClick={() => setLedgerFilter("all")}
              >
                All ({reversalLedgerRows.length})
              </button>
              <button
                type="button"
                className={`srev-chip ${ledgerFilter === "reversal" ? "is-active" : ""}`}
                onClick={() => setLedgerFilter("reversal")}
              >
                Reversals &amp; Refunds ({reversalFilterCount})
              </button>
              <button
                type="button"
                className={`srev-chip ${ledgerFilter === "cancelled" ? "is-active" : ""}`}
                onClick={() => setLedgerFilter("cancelled")}
              >
                Cancelled Only ({cancelledOnlyCount})
              </button>
              <button
                type="button"
                className={`srev-chip ${ledgerFilter === "partial" ? "is-active" : ""}`}
                onClick={() => setLedgerFilter("partial")}
              >
                Partial Returns ({partialReturnCount})
              </button>
            </div>

            <div className="srev-table-scroll">
              <table className="srev-table">
                <thead>
                  <tr>
                    <th>Order / Bill ID</th>
                    <th>Refund #</th>
                    <th>Customer</th>
                    <th>Scope</th>
                    <th>Status</th>
                    <th>Returned / Reason</th>
                    <th>Method</th>
                    <th>Amount</th>
                    <th>Date / Time</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLedgerRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={10}
                        style={{ textAlign: "center", color: "#64748b" }}
                      >
                        No reversed or cancelled orders match your filter.
                      </td>
                    </tr>
                  ) : (
                    filteredLedgerRows.map((row) => {
                      const isHighlighted =
                        Boolean(reversedHighlightId) &&
                        (row.orderId === reversedHighlightId ||
                          row.refundId === reversedRefundId);
                      return (
                        <tr
                          key={row.id}
                          className={isHighlighted ? "is-highlighted" : ""}
                        >
                          <td>
                            <strong>{row.orderId || "—"}</strong>
                          </td>
                          <td>{row.refundId || "—"}</td>
                          <td>{row.customerName}</td>
                          <td>{row.scopeLabel}</td>
                          <td>
                            <span className={`srev-pill ${row.statusTone}`}>
                              {row.statusLabel}
                            </span>
                          </td>
                          <td
                            style={{
                              maxWidth: "280px",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                            title={row.reason}
                          >
                            {row.reason}
                          </td>
                          <td>{row.methodLabel}</td>
                          <td>
                            <strong>{formatCurrency(row.amount)}</strong>
                          </td>
                          <td>
                            {new Date(row.timestamp).toLocaleString("en-IN")}
                          </td>
                          <td>
                            {row.sourceType === "order" && row.orderId ? (
                              <Link
                                to={`/staff/orders/${encodeURIComponent(
                                  row.orderId,
                                )}`}
                                className="srev-btn-secondary"
                                style={{ padding: "5px 10px", fontSize: "0.76rem" }}
                              >
                                <ExternalLink size={12} />
                                Details
                              </Link>
                            ) : (
                              <span style={{ fontSize: "0.76rem", color: "#64748b" }}>
                                Billing Ledger
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
