import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  History,
  MessageCircle,
  Minus,
  Plus,
  Printer,
  ReceiptText,
  Search,
  Share2,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { useMenu } from "../../context/MenuContext";
import { useInventory } from "../../context/InventoryContext";
import { useSettings } from "../../context/SettingsContext";
import { usePos } from "../../context/PosContext";
import { formatCategoryName } from "../../data/categories";
import {
  computePosTotals,
  formatPosReceiptText,
} from "../../services/posFirestore";
import { formatCurrency } from "../../utils/formatCurrency";
import { buildPosWhatsAppUrl } from "../../utils/whatsappOrderShare";
import type {
  PosCartLine,
  PosDiscountType,
  PosPaymentMode,
  PosTransaction,
} from "../../types/Pos";
import type { MenuItem } from "../../types/Menu";

import "./AdminPosPage.css";

type PosTab = "billing" | "history";

function escapeCsvCell(value: string | number | undefined): string {
  const str = String(value ?? "");
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadTextOrCsv(
  filename: string,
  content: string,
  mimeType: string,
) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function AdminPosPage() {
  const { menuItems } = useMenu();
  const { getInventoryForItem } = useInventory();
  const { settings } = useSettings();
  const { posTransactions, isLoading, createPosSale } = usePos();

  const [activeTab, setActiveTab] = useState<PosTab>("billing");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  // POS Cart & customer state
  const [cartLines, setCartLines] = useState<PosCartLine[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [salesChannel, setSalesChannel] = useState("Direct Counter");
  const [externalOrderRef, setExternalOrderRef] = useState("");
  const [billNotes, setBillNotes] = useState("");

  // Discount state
  const [discountType, setDiscountType] = useState<PosDiscountType>("none");
  const [discountInput, setDiscountInput] = useState("");
  const [discountReason, setDiscountReason] = useState("");

  // Payment state
  const [paymentMode, setPaymentMode] = useState<PosPaymentMode>("cash");
  const [cashTenderedInput, setCashTenderedInput] = useState("");
  const [splitCashInput, setSplitCashInput] = useState("");
  const [upiReferenceInput, setUpiReferenceInput] = useState("");
  const [upiConfirmed, setUpiConfirmed] = useState(false);

  // Submission & Receipt state
  const [submitError, setSubmitError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<PosTransaction | null>(
    null,
  );
  const [shareFeedback, setShareFeedback] = useState("");
  const [historySearch, setHistorySearch] = useState("");

  const categories = useMemo(() => {
    const seen = new Set<string>();
    for (const item of menuItems) {
      seen.add(item.category);
    }
    return Array.from(seen).sort();
  }, [menuItems]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (selectedCategory !== "all" && item.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.subCategory ?? "").toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q)
      );
    });
  }, [menuItems, selectedCategory, searchQuery]);

  const parsedDiscountValue = Math.max(0, Number(discountInput) || 0);

  const billTotals = useMemo(
    () =>
      computePosTotals({
        items: cartLines,
        discountType,
        discountValue: parsedDiscountValue,
        gstRate: settings.gstRate,
      }),
    [cartLines, discountType, parsedDiscountValue, settings.gstRate],
  );

  // Compute live cash / upi amounts according to mode
  const paymentBreakdown = useMemo(() => {
    const grandTotal = billTotals.totalAmount;
    if (paymentMode === "cash") {
      return { cashAmount: grandTotal, upiAmount: 0 };
    }
    if (paymentMode === "upi") {
      return { cashAmount: 0, upiAmount: grandTotal };
    }
    const rawSplitCash = Math.max(0, Number(splitCashInput) || 0);
    const boundedCash = Math.min(grandTotal, Math.round(rawSplitCash * 100) / 100);
    const remainingUpi = Math.max(
      0,
      Math.round((grandTotal - boundedCash) * 100) / 100,
    );
    return { cashAmount: boundedCash, upiAmount: remainingUpi };
  }, [billTotals.totalAmount, paymentMode, splitCashInput]);

  const cashTenderedNum = Math.max(0, Number(cashTenderedInput) || 0);
  const changeReturnAmount =
    paymentMode === "cash" && cashTenderedNum > paymentBreakdown.cashAmount
      ? Math.round((cashTenderedNum - paymentBreakdown.cashAmount) * 100) / 100
      : 0;

  const upiUri = useMemo(() => {
    if (!settings.upiId || paymentBreakdown.upiAmount <= 0) return "";
    const params = new URLSearchParams({
      pa: settings.upiId,
      pn: settings.upiPayeeName || settings.restaurantName || "Smart Cafe",
      am: paymentBreakdown.upiAmount.toFixed(2),
      cu: "INR",
      tn: `${settings.restaurantName} Counter Billing`,
    });
    return `upi://pay?${params.toString()}`;
  }, [
    settings.upiId,
    settings.upiPayeeName,
    settings.restaurantName,
    paymentBreakdown.upiAmount,
  ]);

  function addTileToCart(item: MenuItem) {
    setSubmitError("");
    if (!item.isAvailable) return;

    const inv = getInventoryForItem(item.id);
    const trackedStock = inv?.trackInventory
      ? Math.max(0, inv.stockQuantity)
      : null;

    setCartLines((previous) => {
      const existingQtyForMenu = previous.reduce(
        (sum, line) =>
          line.menuItemId === item.id ? sum + line.quantity : sum,
        0,
      );

      if (trackedStock !== null && existingQtyForMenu >= trackedStock) {
        setSubmitError(
          trackedStock <= 0
            ? `"${item.name}" is out of stock.`
            : `Only ${trackedStock} ${inv?.unit || "pcs"} of "${item.name}" available in stock.`,
        );
        return previous;
      }

      const existingIdx = previous.findIndex(
        (line) => line.menuItemId === item.id,
      );
      if (existingIdx >= 0) {
        return previous.map((line, index) =>
          index === existingIdx
            ? { ...line, quantity: line.quantity + 1 }
            : line,
        );
      }

      return [
        ...previous,
        {
          lineId: item.id,
          menuItemId: item.id,
          name: item.name,
          category: item.category,
          subCategory: item.subCategory,
          unitPrice: item.price,
          quantity: 1,
        },
      ];
    });
  }

  function updateLineQty(lineId: string, nextQty: number) {
    setSubmitError("");
    if (nextQty <= 0) {
      setCartLines((prev) => prev.filter((line) => line.lineId !== lineId));
      return;
    }

    const lineTarget = cartLines.find((entry) => entry.lineId === lineId);
    if (!lineTarget) return;

    const inv = getInventoryForItem(lineTarget.menuItemId);
    const trackedStock = inv?.trackInventory
      ? Math.max(0, inv.stockQuantity)
      : null;
    if (trackedStock !== null && nextQty > trackedStock) {
      setSubmitError(
        `Only ${trackedStock} ${inv?.unit || "pcs"} of "${lineTarget.name}" available in stock.`,
      );
      return;
    }

    setCartLines((prev) =>
      prev.map((line) =>
        line.lineId === lineId ? { ...line, quantity: nextQty } : line,
      ),
    );
  }

  function resetPosForm() {
    setCartLines([]);
    setCustomerName("");
    setCustomerPhone("");
    setSalesChannel("Direct Counter");
    setExternalOrderRef("");
    setBillNotes("");
    setDiscountType("none");
    setDiscountInput("");
    setDiscountReason("");
    setCashTenderedInput("");
    setSplitCashInput("");
    setUpiReferenceInput("");
    setUpiConfirmed(false);
    setSubmitError("");
  }

  async function handleCompleteSale() {
    setSubmitError("");
    if (cartLines.length === 0) {
      setSubmitError("Add at least one item to generate a bill.");
      return;
    }

    if (
      paymentBreakdown.upiAmount > 0 &&
      !upiConfirmed
    ) {
      setSubmitError(
        "Confirm in the checkbox that you verified the UPI payment in your restaurant UPI app.",
      );
      return;
    }

    try {
      setIsSubmitting(true);
      const completedTx = await createPosSale({
        customerName: customerName.trim() || "Walk-in Customer",
        customerPhone: customerPhone.trim() || undefined,
        salesChannel,
        externalOrderRef: externalOrderRef.trim() || undefined,
        items: cartLines,
        discountType,
        discountValue: parsedDiscountValue,
        discountReason: discountReason.trim() || undefined,
        gstRate: settings.gstRate,
        paymentMode,
        cashReceived: paymentBreakdown.cashAmount,
        cashTendered:
          paymentMode === "cash" && cashTenderedNum > 0
            ? Math.max(cashTenderedNum, paymentBreakdown.cashAmount)
            : undefined,
        upiReceived: paymentBreakdown.upiAmount,
        upiReference: upiReferenceInput.trim() || undefined,
        upiConfirmedByStaff:
          paymentBreakdown.upiAmount <= 0 ? true : upiConfirmed,
        notes: billNotes.trim() || undefined,
      });

      resetPosForm();
      setActiveReceipt(completedTx);
      setShareFeedback("");
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : "Counter billing could not be completed. Please try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return posTransactions;
    return posTransactions.filter(
      (tx) =>
        tx.receiptNumber.toLowerCase().includes(q) ||
        tx.customerName.toLowerCase().includes(q) ||
        (tx.cashierEmail ?? "").toLowerCase().includes(q) ||
        (tx.upiReference ?? "").toLowerCase().includes(q),
    );
  }, [posTransactions, historySearch]);

  const todayPosStats = useMemo(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    let salesTotal = 0;
    let count = 0;
    let cashTotal = 0;
    let upiTotal = 0;

    for (const tx of posTransactions) {
      if (tx.status !== "completed") continue;
      if (tx.createdAt.slice(0, 10) !== todayKey) continue;
      count += 1;
      salesTotal += tx.totalAmount;
      cashTotal += tx.cashReceived;
      upiTotal += tx.upiReceived;
    }

    return {
      count,
      salesTotal: Math.round(salesTotal * 100) / 100,
      cashTotal: Math.round(cashTotal * 100) / 100,
      upiTotal: Math.round(upiTotal * 100) / 100,
    };
  }, [posTransactions]);

  function handleExportHistoryCsv() {
    const rows: string[][] = [
      [
        "Receipt Number",
        "Date",
        "Customer",
        "Items Count",
        "Subtotal",
        "Discount",
        "GST",
        "Total Paid",
        "Payment Mode",
        "Cash",
        "UPI",
        "UPI Reference",
        "Cashier",
      ],
    ];

    for (const tx of filteredHistory) {
      rows.push([
        tx.receiptNumber,
        tx.createdAt,
        tx.customerName,
        String(tx.items.reduce((s, i) => s + i.quantity, 0)),
        tx.subtotal.toFixed(2),
        tx.discountAmount.toFixed(2),
        tx.taxAmount.toFixed(2),
        tx.totalAmount.toFixed(2),
        tx.paymentMode,
        tx.cashReceived.toFixed(2),
        tx.upiReceived.toFixed(2),
        tx.upiReference ?? "",
        tx.cashierEmail ?? tx.cashierUid,
      ]);
    }

    const csv = rows.map((r) => r.map(escapeCsvCell).join(",")).join("\n");
    downloadTextOrCsv(
      `smart-cafe-pos-receipts-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      "text/csv;charset=utf-8;",
    );
  }

  async function handleShareReceipt(tx: PosTransaction) {
    const receiptText = formatPosReceiptText(tx, settings);
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${settings.restaurantName} Receipt ${tx.receiptNumber}`,
          text: receiptText,
        });
        setShareFeedback("Shared receipt cleanly.");
        return;
      }
      await navigator.clipboard.writeText(receiptText);
      setShareFeedback("Copied receipt text to clipboard.");
    } catch {
      setShareFeedback("Download the receipt text file to share.");
    }
  }

  return (
    <div className="pos-page">
      <div className="pos-header">
        <div>
          <h1>Counter Quick Billing</h1>
          <p>
            Today: <strong>{todayPosStats.count}</strong> receipts ·{" "}
            <strong>{formatCurrency(todayPosStats.salesTotal)}</strong> (Cash:{" "}
            {formatCurrency(todayPosStats.cashTotal)} · UPI:{" "}
            {formatCurrency(todayPosStats.upiTotal)})
          </p>
        </div>

        <div className="pos-mode-tabs">
          <button
            type="button"
            className={`pos-mode-tab ${activeTab === "billing" ? "active" : ""}`}
            onClick={() => setActiveTab("billing")}
          >
            <ShoppingCart size={16} />
            Counter Billing
          </button>

          <button
            type="button"
            className={`pos-mode-tab ${activeTab === "history" ? "active" : ""}`}
            onClick={() => setActiveTab("history")}
          >
            <History size={16} />
            Receipt History ({posTransactions.length})
          </button>
        </div>
      </div>

      {activeTab === "billing" && (
        <div className="pos-workspace">
          {/* LEFT: PRODUCT TILES (SEARCH BY NAME & CATEGORY, NO BARCODES) */}
          <section className="pos-catalog-panel">
            <div className="pos-search-bar">
              <Search size={17} color="#78716c" />
              <input
                type="search"
                placeholder="Search products by name, category, or product ID..."
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
              />
            </div>

            <div className="pos-category-chips" role="tablist">
              <button
                type="button"
                className={`pos-cat-chip ${
                  selectedCategory === "all" ? "active" : ""
                }`}
                onClick={() => setSelectedCategory("all")}
              >
                All ({menuItems.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`pos-cat-chip ${
                    selectedCategory === cat ? "active" : ""
                  }`}
                  onClick={() => setSelectedCategory(cat)}
                >
                  {formatCategoryName(cat, settings.customCategories)}
                </button>
              ))}
            </div>

            <div className="pos-tiles-grid">
              {filteredProducts.map((item) => {
                const inv = getInventoryForItem(item.id);
                const tracked = Boolean(inv?.trackInventory);
                const stockQty = tracked ? Math.max(0, inv?.stockQuantity ?? 0) : null;
                const isOut = !item.isAvailable || (stockQty !== null && stockQty <= 0);
                const isLow =
                  tracked &&
                  stockQty !== null &&
                  stockQty > 0 &&
                  stockQty <= (inv?.lowStockThreshold ?? 5);

                return (
                  <button
                    key={item.id}
                    type="button"
                    className="pos-tile"
                    onClick={() => addTileToCart(item)}
                    disabled={isOut}
                  >
                    <div>
                      <div className="pos-tile-top">
                        <span className="pos-tile-cat">
                          {item.subCategory || item.category}
                        </span>
                        {tracked && stockQty !== null && (
                          <span
                            className={`pos-stock-tag ${
                              stockQty <= 0 ? "out" : isLow ? "low" : "ok"
                            }`}
                          >
                            {stockQty <= 0 ? "Out" : `${stockQty} left`}
                          </span>
                        )}
                      </div>
                      <div className="pos-tile-name">{item.name}</div>
                    </div>

                    <div className="pos-tile-bottom">
                      <span className="pos-tile-price">
                        {formatCurrency(item.price)}
                      </span>
                      <span style={{ fontSize: "0.74rem", color: "#78716c" }}>
                        {item.isAvailable ? "+ Add" : "Paused"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* RIGHT: BILLING CART, DISCOUNT, GST & MANUAL PAYMENT */}
          <aside className="pos-cart-panel">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <strong style={{ fontSize: "1.02rem" }}>
                Current Counter Bill ({cartLines.reduce((s, l) => s + l.quantity, 0)})
              </strong>
              {cartLines.length > 0 && (
                <button
                  type="button"
                  onClick={resetPosForm}
                  style={{
                    border: "none",
                    background: "none",
                    color: "#b91c1c",
                    fontSize: "0.82rem",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Clear Bill
                </button>
              )}
            </div>

            <div className="pos-customer-row">
              <input
                type="text"
                className="pos-input"
                placeholder="Guest name (Walk-in Customer)"
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
              />
              <input
                type="tel"
                className="pos-input"
                placeholder="Phone (optional)"
                value={customerPhone}
                onChange={(event) => setCustomerPhone(event.target.value)}
              />
            </div>

            {(settings.customOrderChannels ?? []).length > 0 && (
              <div className="pos-customer-row" style={{ marginTop: "8px" }}>
                <select
                  className="pos-input"
                  value={salesChannel}
                  onChange={(event) => setSalesChannel(event.target.value)}
                  aria-label="Order sales channel"
                >
                  <option value="Direct Counter">Source: Direct Counter</option>
                  {(settings.customOrderChannels ?? []).map((channelName) => (
                    <option key={channelName} value={channelName}>
                      Source: {channelName}
                    </option>
                  ))}
                </select>
                {salesChannel !== "Direct Counter" && (
                  <input
                    type="text"
                    className="pos-input"
                    placeholder={`${salesChannel} Order ID (optional)`}
                    value={externalOrderRef}
                    onChange={(event) => setExternalOrderRef(event.target.value)}
                  />
                )}
              </div>
            )}

            <div className="pos-cart-list">
              {cartLines.length === 0 ? (
                <p style={{ color: "#78716c", fontSize: "0.86rem", margin: "12px 0" }}>
                  Tap product tiles on the left to add bakery, snack, drink, or kitchen items.
                </p>
              ) : (
                cartLines.map((line) => (
                  <div key={line.lineId} className="pos-cart-row">
                    <div className="pos-cart-row-info">
                      <strong>{line.name}</strong>
                      <small>
                        {formatCurrency(line.unitPrice)} × {line.quantity} ={" "}
                        {formatCurrency(line.unitPrice * line.quantity)}
                      </small>
                    </div>

                    <div className="pos-qty-box">
                      <button
                        type="button"
                        className="pos-qty-btn"
                        aria-label={`Decrease ${line.name}`}
                        onClick={() =>
                          updateLineQty(line.lineId, line.quantity - 1)
                        }
                      >
                        <Minus size={13} />
                      </button>
                      <strong style={{ minWidth: "20px", textAlign: "center" }}>
                        {line.quantity}
                      </strong>
                      <button
                        type="button"
                        className="pos-qty-btn"
                        aria-label={`Increase ${line.name}`}
                        onClick={() =>
                          updateLineQty(line.lineId, line.quantity + 1)
                        }
                      >
                        <Plus size={13} />
                      </button>
                      <button
                        type="button"
                        className="pos-qty-btn"
                        aria-label={`Remove ${line.name}`}
                        onClick={() => updateLineQty(line.lineId, 0)}
                      >
                        <Trash2 size={13} color="#b91c1c" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Discount */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
              <select
                className="pos-input"
                value={discountType}
                onChange={(event) =>
                  setDiscountType(event.target.value as PosDiscountType)
                }
              >
                <option value="none">No Discount</option>
                <option value="percentage">Discount (%)</option>
                <option value="fixed">Flat Discount (₹)</option>
              </select>

              {discountType !== "none" && (
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="pos-input"
                  placeholder={discountType === "percentage" ? "e.g., 10%" : "e.g., ₹50"}
                  value={discountInput}
                  onChange={(event) => setDiscountInput(event.target.value)}
                />
              )}
            </div>

            {discountType !== "none" && (
              <input
                type="text"
                className="pos-input"
                placeholder="Authorized discount reason (optional)"
                value={discountReason}
                onChange={(event) => setDiscountReason(event.target.value)}
              />
            )}

            {/* Bill totals */}
            <div className="pos-summary-box">
              <div className="pos-summary-line">
                <span>Subtotal</span>
                <span>{formatCurrency(billTotals.subtotal)}</span>
              </div>
              {billTotals.discountAmount > 0 && (
                <div className="pos-summary-line">
                  <span>Discount</span>
                  <span style={{ color: "#15803d" }}>
                    -{formatCurrency(billTotals.discountAmount)}
                  </span>
                </div>
              )}
              <div className="pos-summary-line">
                <span>GST ({billTotals.gstRate}%)</span>
                <span>{formatCurrency(billTotals.taxAmount)}</span>
              </div>
              <div className="pos-summary-line total">
                <span>Grand Total</span>
                <span>{formatCurrency(billTotals.totalAmount)}</span>
              </div>
            </div>

            {/* Payment Method */}
            <div className="pos-payment-tabs">
              <button
                type="button"
                className={`pos-pay-btn ${paymentMode === "cash" ? "active" : ""}`}
                onClick={() => {
                  setPaymentMode("cash");
                  setUpiConfirmed(false);
                }}
              >
                Cash
              </button>
              <button
                type="button"
                className={`pos-pay-btn ${paymentMode === "upi" ? "active" : ""}`}
                onClick={() => setPaymentMode("upi")}
              >
                Manual UPI
              </button>
              <button
                type="button"
                className={`pos-pay-btn ${paymentMode === "split" ? "active" : ""}`}
                onClick={() => {
                  setPaymentMode("split");
                  setSplitCashInput(
                    String(Math.round((billTotals.totalAmount / 2) * 100) / 100),
                  );
                }}
              >
                Split (Cash+UPI)
              </button>
            </div>

            {paymentMode === "cash" && (
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="pos-input"
                  placeholder="Cash tendered (optional, for change calculation)"
                  value={cashTenderedInput}
                  onChange={(event) => setCashTenderedInput(event.target.value)}
                />
                {changeReturnAmount > 0 && (
                  <small style={{ color: "#15803d", fontWeight: 700 }}>
                    Return Change to Guest: {formatCurrency(changeReturnAmount)}
                  </small>
                )}
              </div>
            )}

            {paymentMode === "split" && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                <div>
                  <label style={{ fontSize: "0.76rem", fontWeight: 600 }}>
                    Cash Collected (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={billTotals.totalAmount}
                    step="0.01"
                    className="pos-input"
                    value={splitCashInput}
                    onChange={(event) => setSplitCashInput(event.target.value)}
                  />
                </div>
                <div>
                  <label style={{ fontSize: "0.76rem", fontWeight: 600 }}>
                    Remaining via UPI (₹)
                  </label>
                  <input
                    type="text"
                    readOnly
                    className="pos-input"
                    value={paymentBreakdown.upiAmount.toFixed(2)}
                  />
                </div>
              </div>
            )}

            {paymentBreakdown.upiAmount > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {(upiUri || settings.upiQrImage) && (
                  <div className="pos-upi-qr-box">
                    {upiUri ? (
                      <QRCodeSVG value={upiUri} size={84} />
                    ) : settings.upiQrImage ? (
                      <img
                        src={settings.upiQrImage}
                        alt="Cafe UPI QR"
                        style={{ width: "84px", height: "84px", objectFit: "contain" }}
                      />
                    ) : null}
                    <div style={{ fontSize: "0.82rem", color: "#44403c" }}>
                      <strong>
                        UPI Due: {formatCurrency(paymentBreakdown.upiAmount)}
                      </strong>
                      <div>{settings.upiId || "Scan restaurant UPI QR"}</div>
                    </div>
                  </div>
                )}

                <input
                  type="text"
                  className="pos-input"
                  placeholder="UPI UTR / Transaction Reference (recommended)"
                  value={upiReferenceInput}
                  onChange={(event) => setUpiReferenceInput(event.target.value)}
                />

                <label className="pos-verify-check">
                  <input
                    type="checkbox"
                    checked={upiConfirmed}
                    onChange={(event) => setUpiConfirmed(event.target.checked)}
                  />
                  I confirmed {formatCurrency(paymentBreakdown.upiAmount)} was
                  received in the restaurant UPI app
                </label>
              </div>
            )}

            {submitError && (
              <div className="pos-error-box" role="alert">
                {submitError}
              </div>
            )}

            <button
              type="button"
              className="pos-checkout-btn"
              onClick={() => void handleCompleteSale()}
              disabled={isSubmitting || cartLines.length === 0}
            >
              <CheckCircle2 size={18} />
              {isSubmitting
                ? "Processing Sale..."
                : `Confirm Payment & Print Receipt (${formatCurrency(
                    billTotals.totalAmount,
                  )})`}
            </button>
          </aside>
        </div>
      )}

      {/* RECEIPT HISTORY TAB */}
      {activeTab === "history" && (
        <section className="pos-catalog-panel">
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "10px",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <div className="pos-search-bar" style={{ flex: "1 1 260px" }}>
              <Search size={16} color="#78716c" />
              <input
                type="search"
                placeholder="Search receipt ID (SCP-...), guest, UTR, or cashier..."
                value={historySearch}
                onChange={(event) => setHistorySearch(event.target.value)}
              />
            </div>

            <button
              type="button"
              className="pos-mode-tab"
              onClick={handleExportHistoryCsv}
            >
              <Download size={15} />
              Export CSV
            </button>
          </div>

          {isLoading ? (
            <p style={{ color: "#57534e" }}>Loading billing receipt history...</p>
          ) : filteredHistory.length === 0 ? (
            <p style={{ color: "#57534e" }}>No counter receipts recorded yet.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="admin-inventory-table">
                <thead>
                  <tr>
                    <th>Receipt #</th>
                    <th>Date &amp; Time</th>
                    <th>Guest</th>
                    <th>Items</th>
                    <th>Total Paid</th>
                    <th>Payment</th>
                    <th>Cashier</th>
                    <th>Receipt</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHistory.map((tx) => (
                    <tr key={tx.id}>
                      <td>
                        <strong>{tx.receiptNumber}</strong>
                      </td>
                      <td>{new Date(tx.createdAt).toLocaleString()}</td>
                      <td>{tx.customerName}</td>
                      <td>
                        {tx.items.reduce((s, item) => s + item.quantity, 0)} items
                      </td>
                      <td>
                        <strong>{formatCurrency(tx.totalAmount)}</strong>
                      </td>
                      <td>
                        {tx.paymentMode.toUpperCase()}
                        {tx.paymentMode === "split"
                          ? ` (${formatCurrency(tx.cashReceived)} Cash + ${formatCurrency(tx.upiReceived)} UPI)`
                          : ""}
                      </td>
                      <td>{tx.cashierEmail || tx.cashierUid}</td>
                      <td>
                        <button
                          type="button"
                          className="pos-cat-chip"
                          onClick={() => {
                            setActiveReceipt(tx);
                            setShareFeedback("");
                          }}
                        >
                          <ReceiptText size={13} /> View / Print
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* PRINTABLE / SHAREABLE RECEIPT MODAL */}
      {activeReceipt && (
        <div className="pos-receipt-backdrop" role="dialog" aria-modal="true">
          <div className="pos-receipt-modal">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <h2 style={{ margin: 0, fontSize: "1.15rem" }}>
                Receipt {activeReceipt.receiptNumber}
              </h2>
              <button
                type="button"
                className="pos-cat-chip"
                onClick={() => setActiveReceipt(null)}
              >
                Close
              </button>
            </div>

            <pre className="pos-receipt-sheet">
              {formatPosReceiptText(activeReceipt, settings)}
            </pre>

            {shareFeedback && (
              <small style={{ color: "#15803d", fontWeight: 600 }}>
                {shareFeedback}
              </small>
            )}

            <div className="pos-receipt-actions">
              <button
                type="button"
                className="pos-cat-chip"
                onClick={() => void handleShareReceipt(activeReceipt)}
              >
                <Share2 size={14} /> Share / Copy
              </button>

              <a
                href={buildPosWhatsAppUrl(activeReceipt, settings.restaurantName)}
                target="_blank"
                rel="noopener noreferrer"
                className="pos-cat-chip"
                style={{
                  background: "#15803d",
                  color: "#ffffff",
                  borderColor: "#15803d",
                  textDecoration: "none",
                }}
              >
                <MessageCircle size={14} /> WhatsApp
              </a>

              <button
                type="button"
                className="pos-cat-chip"
                onClick={() =>
                  downloadTextOrCsv(
                    `${activeReceipt.receiptNumber}.txt`,
                    formatPosReceiptText(activeReceipt, settings),
                    "text/plain;charset=utf-8;",
                  )
                }
              >
                <Download size={14} /> Download
              </button>

              <button
                type="button"
                className="pos-mode-tab active"
                onClick={() => window.print()}
              >
                <Printer size={14} /> Print Receipt
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
