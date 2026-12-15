import { useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  Barcode,
  CheckSquare,
  Pencil,
  Plus,
  Printer,
  ReceiptText,
  Search,
  Sparkles,
  Square,
  X,
} from "lucide-react";

import { QRCodeSVG } from "qrcode.react";
import { useAuth } from "../../context/AuthContext";
import { useMenu } from "../../context/MenuContext";
import { useInventory } from "../../context/InventoryContext";
import { useSettings } from "../../context/SettingsContext";
import { recordSecurityAuditLog } from "../../services/securityFirestore";
import StaffReasonModal, {
  type StaffReasonResult,
} from "../../components/security/StaffReasonModal";
import {
  buildCustomCategoryInfo,
  CUSTOM_CATEGORY_OPTION,
  formatCategoryName,
  getAllMenuCategories,
  normalizeCategorySlug,
  supportsFoodTypeCategory,
} from "../../data/categories";
import {
  addDaysToDateInput,
  buildBarcodeBars,
  findMenuItemByBarcodeOrCode,
  formatValidityDate,
  formatValiditySummary,
  generateItemBarcode,
  generateUniqueItemBarcode,
  getBarcodeTotalWidth,
  getTodayDateInput,
  getValidityExpiryStatus,
} from "../../utils/barcode";
import { formatCurrency } from "../../utils/formatCurrency";
import type { FoodType, MenuItem } from "../../types/Menu";

import "./StaffPosPage.css";
import "./StaffItemsPage.css";

type AvailabilityFilter =
  | "all"
  | "available"
  | "unavailable"
  | "out-of-stock"
  | "least-stock"
  | "expiring";

interface ItemDraftForm {
  id: string | null;
  name: string;
  shortCode: string;
  barcode: string;
  firstGeneratedBarcode: string;
  validityTenure: string;
  validityFrom: string;
  validityExpiresOn: string;
  price: string;
  originalPrice: string;
  category: string;
  customCategoryName: string;
  subCategory: string;
  foodType: FoodType;
  description: string;
  isAvailable: boolean;
  trackInventory: boolean;
  stockQuantity: string;
  lowStockThreshold: string;
}

const EMPTY_DRAFT: ItemDraftForm = {
  id: null,
  name: "",
  shortCode: "",
  barcode: "",
  firstGeneratedBarcode: "",
  validityTenure: "",
  validityFrom: "",
  validityExpiresOn: "",
  price: "",
  originalPrice: "",
  category: "bakery",
  customCategoryName: "",
  subCategory: "",
  foodType: "veg",
  description: "",
  isAvailable: true,
  trackInventory: true,
  stockQuantity: "25",
  lowStockThreshold: "5",
};

const VALIDITY_PRESETS: Array<{ label: string; days: number }> = [
  { label: "Same Day", days: 0 },
  { label: "2 Days", days: 2 },
  { label: "3 Days", days: 3 },
  { label: "7 Days", days: 7 },
  { label: "30 Days", days: 30 },
];

function BarcodeVisual({ code }: { code: string }) {
  const bars = useMemo(() => buildBarcodeBars(code), [code]);
  const totalWidth = useMemo(() => getBarcodeTotalWidth(bars), [bars]);
  // Keep an exact integer module scale so Code 128 bar/space ratios never blur or distort.
  const moduleScale = totalWidth <= 170 ? 2 : 1;
  const svgWidth = totalWidth * moduleScale;
  const svgHeight = 56;

  return (
    <div style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", gap: "4px", maxWidth: "100%", overflowX: "auto" }}>
      <svg
        width={svgWidth}
        height={svgHeight}
        viewBox={`0 0 ${totalWidth} ${svgHeight}`}
        shapeRendering="crispEdges"
        style={{ display: "block", flexShrink: 0 }}
        aria-label={`Barcode ${code}`}
      >
        <rect x={0} y={0} width={totalWidth} height={svgHeight} fill="#ffffff" />
        {bars.map((bar, idx) => (
          <rect
            key={`${bar.x}-${idx}`}
            x={bar.x}
            y={4}
            width={bar.w}
            height={svgHeight - 8}
            fill="#000000"
          />
        ))}
      </svg>
      <span
        style={{
          fontSize: "0.72rem",
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          letterSpacing: "0.08em",
          color: "#334155",
          fontWeight: 700,
        }}
      >
        {code}
      </span>
    </div>
  );
}

function renderPrintableStickerHtml(params: {
  storeName: string;
  productName: string;
  price: number;
  code: string;
  validity?: string;
  validityFrom?: string;
  validityExpiresOn?: string;
}): string {
  const bars = buildBarcodeBars(params.code);
  const totalWidth = getBarcodeTotalWidth(bars);
  const moduleScale = totalWidth <= 170 ? 2 : 1;
  const svgWidth = totalWidth * moduleScale;
  const svgHeight = 56;
  const svgBars = bars
    .map((b) => `<rect x="${b.x}" y="4" width="${b.w}" height="${svgHeight - 8}" fill="#000"/>`)
    .join("");
  const escape = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const fromLabel = formatValidityDate(params.validityFrom);
  const expiresLabel = formatValidityDate(params.validityExpiresOn);
  const dateRangeLine =
    fromLabel && expiresLabel
      ? `From: ${fromLabel} | Exp: ${expiresLabel}`
      : expiresLabel
        ? `Expires On: ${expiresLabel}`
        : fromLabel
          ? `Valid From: ${fromLabel}`
          : "";

  return `
    <div class="sticker">
      <div class="store">${escape(params.storeName || "Aroma Bakery")}</div>
      <div class="product">${escape(params.productName)} - ${escape(formatCurrency(params.price))}</div>
      <svg width="${svgWidth}" height="${svgHeight}" viewBox="0 0 ${totalWidth} ${svgHeight}" shape-rendering="crispEdges" style="display:block;margin:0 auto;"><rect x="0" y="0" width="${totalWidth}" height="${svgHeight}" fill="#fff"/>${svgBars}</svg>
      <div class="code">${escape(params.code)}</div>
      ${
        dateRangeLine
          ? `<div class="validity">${escape(dateRangeLine)}</div>`
          : ""
      }
      ${
        params.validity?.trim()
          ? `<div class="validity">${escape(params.validity.trim())}</div>`
          : ""
      }
    </div>
  `;
}

export default function StaffItemsPage() {
  const { user, role } = useAuth();
  const {
    menuItems,
    addMenuItem,
    updateMenuItem,
    toggleMenuItemAvailability,
  } = useMenu();
  const { getInventoryForItem, setItemTracking, adjustStock } = useInventory();
  const { settings, updateSettings } = useSettings();

  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [availabilityFilter, setAvailabilityFilter] =
    useState<AvailabilityFilter>("all");
  const [nameQuery, setNameQuery] = useState("");
  const [codeQuery, setCodeQuery] = useState("");

  // Multi-selection & bulk tools
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkStockInput, setBulkStockInput] = useState("25");
  const [isBulkWorking, setIsBulkWorking] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState<ItemDraftForm>(EMPTY_DRAFT);
  const [barcodeLockNotice, setBarcodeLockNotice] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [togglingCat, setTogglingCat] = useState<string | null>(null);
  const [pendingStockReason, setPendingStockReason] = useState<{
    title: string;
    actionSummary: string;
    defaultReason?: string;
    onApprove: (res: StaffReasonResult) => Promise<void> | void;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const disabledCategorySet = useMemo(
    () =>
      new Set(
        (settings.disabledCategories ?? []).map((c) => c.trim().toLowerCase()),
      ),
    [settings.disabledCategories],
  );

  const categories = useMemo(
    () => getAllMenuCategories(settings.customCategories, menuItems),
    [settings.customCategories, menuItems],
  );

  const categoryStats = useMemo(() => {
    const map = new Map<string, { total: number; available: number }>();
    for (const item of menuItems) {
      const current = map.get(item.category) ?? { total: 0, available: 0 };
      current.total += 1;
      const inv = getInventoryForItem(item.id);
      const outOfStock = inv?.trackInventory && inv.stockQuantity <= 0;
      if (item.isAvailable && !outOfStock) current.available += 1;
      map.set(item.category, current);
    }
    return map;
  }, [menuItems, getInventoryForItem]);

  const leastStockCount = useMemo(
    () =>
      menuItems.filter((item) => {
        const inv = getInventoryForItem(item.id);
        return Boolean(inv?.trackInventory && inv.stockQuantity <= inv.lowStockThreshold);
      }).length,
    [menuItems, getInventoryForItem],
  );

  const expiringCount = useMemo(
    () =>
      menuItems.filter((item) => {
        const status = getValidityExpiryStatus(item.validityExpiresOn);
        return status === "expired" || status === "expiring-today";
      }).length,
    [menuItems],
  );

  const filteredItems = useMemo(() => {
    const qName = nameQuery.trim().toLowerCase();
    const qCode = codeQuery.trim().toLowerCase();

    return menuItems.filter((item) => {
      const inv = getInventoryForItem(item.id);
      const isTrackedOut = Boolean(inv?.trackInventory && inv.stockQuantity <= 0);
      const isLeastStock = Boolean(
        inv?.trackInventory && inv.stockQuantity <= inv.lowStockThreshold,
      );
      const expiryStatus = getValidityExpiryStatus(item.validityExpiresOn);
      const isExpiring = expiryStatus === "expired" || expiryStatus === "expiring-today";
      const effectiveAvailable = item.isAvailable && !isTrackedOut;

      if (selectedCategory === "__least_stock__") {
        if (!isLeastStock) return false;
      } else if (selectedCategory === "__expiring_soon__") {
        if (!isExpiring) return false;
      } else if (selectedCategory !== "all" && item.category !== selectedCategory) {
        return false;
      }
      if (availabilityFilter === "available" && !effectiveAvailable) {
        return false;
      }
      if (availabilityFilter === "unavailable" && effectiveAvailable) {
        return false;
      }
      if (availabilityFilter === "out-of-stock" && !isTrackedOut) {
        return false;
      }
      if (availabilityFilter === "least-stock" && !isLeastStock) {
        return false;
      }
      if (availabilityFilter === "expiring" && !isExpiring) {
        return false;
      }
      if (qName) {
        const matchMain =
          item.name.toLowerCase().includes(qName) ||
          (item.description ?? "").toLowerCase().includes(qName) ||
          (item.barcode ?? "").toLowerCase().includes(qName) ||
          (item.shortCode ?? "").toLowerCase().includes(qName);
        if (!matchMain) return false;
      }
      if (qCode) {
        const matchesBarcode = (item.barcode ?? "").toLowerCase().includes(qCode);
        const matchesShort = (item.shortCode ?? "").toLowerCase().includes(qCode);
        const matchesId = item.id.toLowerCase().includes(qCode);
        if (!matchesBarcode && !matchesShort && !matchesId) {
          return false;
        }
      }
      return true;
    });
  }, [
    menuItems,
    selectedCategory,
    availabilityFilter,
    nameQuery,
    codeQuery,
    getInventoryForItem,
  ]);

  const selectedItemsList = useMemo(
    () => menuItems.filter((item) => selectedIds.has(item.id)),
    [menuItems, selectedIds],
  );

  function toggleItemSelection(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllVisible() {
    setSelectedIds(new Set(filteredItems.map((i) => i.id)));
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  function openAddModal() {
    setErrorMsg("");
    setBarcodeLockNotice("");
    const initialBarcode = generateUniqueItemBarcode(menuItems);
    setDraft({
      ...EMPTY_DRAFT,
      category:
        selectedCategory !== "all" ? selectedCategory : categories[0]?.id || "food",
      barcode: initialBarcode,
      firstGeneratedBarcode: initialBarcode,
      validityFrom: getTodayDateInput(),
      validityExpiresOn: "",
    });
    setModalOpen(true);
  }

  function openEditModal(item: MenuItem) {
    setErrorMsg("");
    setBarcodeLockNotice("");
    const inv = getInventoryForItem(item.id);
    const existingBarcode = item.barcode?.trim() ?? "";
    setDraft({
      id: item.id,
      name: item.name,
      shortCode: item.shortCode ?? "",
      barcode: existingBarcode,
      firstGeneratedBarcode: existingBarcode,
      validityTenure: item.validityTenure ?? "",
      validityFrom: item.validityFrom ?? "",
      validityExpiresOn: item.validityExpiresOn ?? "",
      price: String(item.price),
      originalPrice:
        item.originalPrice !== undefined ? String(item.originalPrice) : "",
      category: item.category,
      customCategoryName: "",
      subCategory: item.subCategory ?? "",
      foodType: item.foodType === "non-veg" ? "non-veg" : "veg",
      description: item.description ?? "",
      isAvailable: item.isAvailable,
      trackInventory: inv ? inv.trackInventory : false,
      stockQuantity: inv ? String(inv.stockQuantity) : "25",
      lowStockThreshold: String(inv?.lowStockThreshold ?? 5),
    });
    setModalOpen(true);
  }

  function handleBarcodeLookupEnter(e: FormEvent) {
    e.preventDefault();
    const match = findMenuItemByBarcodeOrCode(menuItems, codeQuery);
    if (match) {
      openEditModal(match);
    } else if (codeQuery.trim()) {
      setErrorMsg(`No item matched barcode / short code "${codeQuery.trim()}".`);
    }
  }

  async function handleToggleCategory(categoryId: string, nextAvailable: boolean) {
    const targets = menuItems.filter((item) => item.category === categoryId);
    if (targets.length === 0) return;

    setTogglingCat(categoryId);
    setErrorMsg("");
    try {
      let updatedCount = 0;
      for (const item of targets) {
        const inv = getInventoryForItem(item.id);
        const isOut = Boolean(inv?.trackInventory && inv.stockQuantity <= 0);
        const resolvedNext = nextAvailable ? !isOut : false;
        if (item.isAvailable !== resolvedNext) {
          await updateMenuItem(item.id, { isAvailable: resolvedNext });
          updatedCount += 1;
        }
      }
      setNotice(
        `${formatCategoryName(categoryId, settings.customCategories)}: ${updatedCount} item(s) marked ${
          nextAvailable ? "Enabled (in-stock items)" : "Disabled"
        }.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not update category availability.",
      );
    } finally {
      setTogglingCat(null);
    }
  }

  async function handleToggleSingleItem(item: MenuItem) {
    const inv = getInventoryForItem(item.id);
    if (!item.isAvailable && inv?.trackInventory && inv.stockQuantity <= 0) {
      setErrorMsg(
        `"${item.name}" has 0 stock left. Increase No. of Items (Stock) above 0 to enable it.`,
      );
      openEditModal(item);
      return;
    }

    setTogglingId(item.id);
    setErrorMsg("");
    try {
      await toggleMenuItemAvailability(item.id);
      setNotice(
        `"${item.name}" marked ${item.isAvailable ? "Unavailable" : "Available"}.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not toggle availability.",
      );
    } finally {
      setTogglingId(null);
    }
  }

  function printBarcodeStickers(
    stickers: Array<{
      productName: string;
      price: number;
      code: string;
      validity?: string;
      validityFrom?: string;
      validityExpiresOn?: string;
    }>,
  ) {
    if (stickers.length === 0) {
      setErrorMsg("No barcode available to print.");
      return;
    }

    const htmlBody = stickers
      .map((s) =>
        renderPrintableStickerHtml({
          storeName: settings.restaurantName,
          productName: s.productName,
          price: s.price,
          code: s.code,
          validity: s.validity,
          validityFrom: s.validityFrom,
          validityExpiresOn: s.validityExpiresOn,
        }),
      )
      .join("");

    const win = window.open("", "_blank", "width=420,height=640");
    if (!win) {
      window.print();
      return;
    }

    win.document.write(
      `<!doctype html><html><head><title>Barcode Labels</title><style>
        body { font-family: system-ui, -apple-system, sans-serif; padding: 10px; display: flex; flex-wrap: wrap; gap: 12px; justify-content: flex-start; }
        .sticker { border: 1px dashed #64748b; border-radius: 6px; padding: 10px 14px; min-width: 220px; width: auto; text-align: center; page-break-inside: avoid; }
        .store { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: #0f172a; margin-bottom: 3px; }
        .product { font-size: 13px; font-weight: 700; color: #0f172a; margin-bottom: 6px; }
        .code { font-family: ui-monospace, monospace; font-size: 11px; font-weight: 700; letter-spacing: 1px; margin-top: 2px; }
        .validity { font-size: 10.5px; font-weight: 600; color: #334155; margin-top: 4px; }
        @media print { @page { margin: 6mm; } }
      </style></head><body>${htmlBody}<script>window.onload=function(){window.print();};</script></body></html>`,
    );
    win.document.close();
  }

  function handlePrintBarcodeLabel() {
    const code = draft.barcode.trim() || draft.shortCode.trim();
    if (!code) {
      setErrorMsg("Enter or generate a barcode before printing a label.");
      return;
    }

    printBarcodeStickers([
      {
        productName: draft.name.trim() || "Item",
        price: Number(draft.price) || 0,
        code,
        validity: draft.validityTenure.trim() || undefined,
        validityFrom: draft.validityFrom.trim() || undefined,
        validityExpiresOn: draft.validityExpiresOn.trim() || undefined,
      },
    ]);
  }

  async function handleBulkGenerateBarcodes() {
    if (selectedItemsList.length === 0) return;

    setIsBulkWorking(true);
    setErrorMsg("");
    try {
      let generatedCount = 0;
      const usedCodes = new Set(
        menuItems
          .map((m) => m.barcode?.trim().toLowerCase())
          .filter((b): b is string => Boolean(b)),
      );

      for (const item of selectedItemsList) {
        if (item.barcode?.trim()) continue;
        let nextCode = generateItemBarcode(item.shortCode);
        while (usedCodes.has(nextCode.toLowerCase())) {
          nextCode = generateItemBarcode(item.shortCode);
        }
        usedCodes.add(nextCode.toLowerCase());
        await updateMenuItem(item.id, { barcode: nextCode });
        generatedCount += 1;
      }

      setNotice(
        generatedCount > 0
          ? `Generated barcodes for ${generatedCount} selected item(s).`
          : "All selected items already have barcodes assigned.",
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Bulk barcode generation failed.",
      );
    } finally {
      setIsBulkWorking(false);
    }
  }

  function handleBulkPrintBarcodes() {
    const stickers = selectedItemsList
      .filter((item) => Boolean(item.barcode?.trim() || item.shortCode?.trim()))
      .map((item) => ({
        productName: item.name,
        price: item.price,
        code: (item.barcode?.trim() || item.shortCode?.trim()) as string,
        validity: item.validityTenure,
        validityFrom: item.validityFrom,
        validityExpiresOn: item.validityExpiresOn,
      }));

    if (stickers.length === 0) {
      setErrorMsg(
        "Selected items have no barcodes yet. Click Generate Barcodes first.",
      );
      return;
    }

    printBarcodeStickers(stickers);
  }

  function handleWriteOffExpiredItem(item: MenuItem, currentStock: number) {
    if (currentStock <= 0) return;
    setPendingStockReason({
      title: "Write Off Expired Stock",
      actionSummary: `Write off all ${currentStock} unit(s) of "${item.name}" as Expired & pause item for end-of-day wastage accounting.`,
      defaultReason: "Expired / end-of-day wastage write-off",
      onApprove: async (staffLog) => {
        setErrorMsg("");
        try {
          await adjustStock({
            menuItem: item,
            movementType: "expired",
            quantity: currentStock,
            notes: `Staff: ${staffLog.staffName} — ${staffLog.reason}`,
          });
          if (item.isAvailable) {
            await updateMenuItem(item.id, { isAvailable: false });
          }
          if (user?.uid) {
            await recordSecurityAuditLog({
              actionType: "inventory-stock-decrease",
              severity: "warning",
              summary: `Expired stock write-off on "${item.name}" (${currentStock} → 0) by ${staffLog.staffName}`,
              reason: staffLog.reason,
              beforeSnapshot: `${currentStock}`,
              afterSnapshot: "0 (Expired)",
              actorUid: user.uid,
              actorEmail: user.email,
              actorRole: role === "admin" ? "admin" : "staff",
              verifiedByAdmin: role === "admin",
              adminVerifierLabel: `Staff: ${staffLog.staffName}`,
            });
          }
          setNotice(
            `Wrote off ${currentStock} expired unit(s) of "${item.name}" (logged by ${staffLog.staffName}).`,
          );
        } catch (err) {
          setErrorMsg(
            err instanceof Error ? err.message : "Could not write off expired stock.",
          );
        }
      },
    });
  }

  async function executeBulkApplyStock(
    qty: number,
    staffLog?: StaffReasonResult,
  ) {
    setIsBulkWorking(true);
    setErrorMsg("");
    try {
      const shouldEnable = qty > 0;
      const decreasedDetails: string[] = [];
      for (const item of selectedItemsList) {
        const existingInv = getInventoryForItem(item.id);
        const prevQty = existingInv?.stockQuantity ?? 0;
        const isDecrease = Boolean(existingInv?.trackInventory && qty < prevQty);
        if (isDecrease) {
          decreasedDetails.push(`${item.name}: ${prevQty}→${qty}`);
        }
        await setItemTracking({
          menuItem: item,
          trackInventory: true,
          stockQuantity: qty,
          lowStockThreshold: existingInv?.lowStockThreshold ?? 5,
          unit: existingInv?.unit || "pcs",
          costPrice: existingInv?.costPrice,
          notes: staffLog
            ? `Bulk stock update to ${qty} by ${staffLog.staffName} — Reason: ${staffLog.reason}`
            : `Bulk stock update to ${qty} by Staff`,
        });
        if (item.isAvailable !== shouldEnable) {
          await updateMenuItem(item.id, { isAvailable: shouldEnable });
        }
      }

      if (staffLog && decreasedDetails.length > 0 && user?.uid) {
        await recordSecurityAuditLog({
          actionType: "inventory-stock-decrease",
          severity: "warning",
          summary: `Bulk stock decreased by ${staffLog.staffName}: ${decreasedDetails.join(", ")}`,
          reason: staffLog.reason,
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: role === "admin" ? "admin" : "staff",
          verifiedByAdmin: role === "admin",
          adminVerifierLabel: `Staff: ${staffLog.staffName}`,
        });
      }

      setNotice(
        `Updated stock to ${qty} on ${selectedItemsList.length} selected item(s)${
          qty === 0 ? " (automatically disabled/hidden)" : " (enabled)"
        }${staffLog ? ` (logged by ${staffLog.staffName})` : ""}.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Bulk stock update failed.",
      );
    } finally {
      setIsBulkWorking(false);
    }
  }

  async function handleBulkApplyStock() {
    if (selectedItemsList.length === 0) return;

    const qty = Math.floor(Number(bulkStockInput));
    if (!Number.isFinite(qty) || qty < 0) {
      setErrorMsg("Enter a valid No. of Items (0 or greater).");
      return;
    }

    if (role !== "admin") {
      const decreasedItems = selectedItemsList.filter((item) => {
        const existingInv = getInventoryForItem(item.id);
        return existingInv?.trackInventory && qty < existingInv.stockQuantity;
      });
      if (decreasedItems.length > 0) {
        const previewList = decreasedItems
          .slice(0, 3)
          .map((item) => {
            const cur = getInventoryForItem(item.id)?.stockQuantity ?? 0;
            return `${item.name} (${cur} → ${qty})`;
          })
          .join(", ");
        setPendingStockReason({
          title: "Reason Required to Decrease Stock",
          actionSummary: `Decreasing stock for ${decreasedItems.length} item(s): ${previewList}${decreasedItems.length > 3 ? "…" : ""}`,
          onApprove: async (staffLog) => {
            await executeBulkApplyStock(qty, staffLog);
          },
        });
        return;
      }
    }

    await executeBulkApplyStock(qty);
  }

  async function handleBulkSetAvailability(enable: boolean) {
    if (selectedItemsList.length === 0) return;

    setIsBulkWorking(true);
    setErrorMsg("");
    try {
      let updated = 0;
      let skippedOutOfStock = 0;
      for (const item of selectedItemsList) {
        const inv = getInventoryForItem(item.id);
        if (enable && inv?.trackInventory && inv.stockQuantity <= 0) {
          skippedOutOfStock += 1;
          continue;
        }
        if (item.isAvailable !== enable) {
          await updateMenuItem(item.id, { isAvailable: enable });
          updated += 1;
        }
      }
      setNotice(
        `${updated} item(s) ${enable ? "enabled" : "disabled"}.${
          skippedOutOfStock > 0
            ? ` ${skippedOutOfStock} out-of-stock item(s) stayed disabled.`
            : ""
        }`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not update selected items.",
      );
    } finally {
      setIsBulkWorking(false);
    }
  }

  async function handleSaveItem(e: FormEvent) {
    e.preventDefault();
    setErrorMsg("");

    const trimmedName = draft.name.trim();
    if (!trimmedName) {
      setErrorMsg("Item Name is required.");
      return;
    }

    const parsedPrice = Number(draft.price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setErrorMsg("Enter a valid Base Price (₹0 or greater).");
      return;
    }

    const parsedOriginal =
      draft.originalPrice.trim() !== "" ? Number(draft.originalPrice) : undefined;
    if (
      parsedOriginal !== undefined &&
      (!Number.isFinite(parsedOriginal) || parsedOriginal < 0)
    ) {
      setErrorMsg("Original price must be 0 or greater.");
      return;
    }

    const trimmedBarcode = draft.barcode.trim() || undefined;
    const trimmedShortCode = draft.shortCode.trim() || undefined;
    const trimmedValidity = draft.validityTenure.trim() || undefined;
    const trimmedValidityFrom = draft.validityFrom.trim() || undefined;
    const trimmedValidityExpiresOn = draft.validityExpiresOn.trim() || undefined;

    if (
      trimmedValidityFrom &&
      trimmedValidityExpiresOn &&
      trimmedValidityExpiresOn < trimmedValidityFrom
    ) {
      setErrorMsg("Expires On date cannot be earlier than Valid From date.");
      return;
    }

    if (trimmedBarcode) {
      const dupBarcode = menuItems.find(
        (m) =>
          m.id !== draft.id &&
          m.barcode?.trim().toLowerCase() === trimmedBarcode.toLowerCase(),
      );
      if (dupBarcode) {
        setErrorMsg(
          `Barcode "${trimmedBarcode}" is already assigned to "${dupBarcode.name}".`,
        );
        return;
      }
    }

    const resolvedCategory =
      draft.category === CUSTOM_CATEGORY_OPTION
        ? normalizeCategorySlug(draft.customCategoryName)
        : draft.category.trim();
    if (!resolvedCategory) {
      setErrorMsg("Enter a new category name or choose an existing category.");
      return;
    }

    const parsedStock = Math.max(0, Math.floor(Number(draft.stockQuantity) || 0));
    const prevInvForCheck = draft.id ? getInventoryForItem(draft.id) : undefined;
    const isStaffDecreasingStock = Boolean(
      draft.id &&
        role !== "admin" &&
        prevInvForCheck?.trackInventory &&
        parsedStock < prevInvForCheck.stockQuantity,
    );

    const runSaveItem = async (staffLog?: StaffReasonResult) => {
      // Auto-disable when tracked stock reaches 0; auto-enable when stock > 0
      const resolvedAvailability = draft.trackInventory
        ? parsedStock > 0 && draft.isAvailable
        : draft.isAvailable;

      setIsSaving(true);
      try {
        if (draft.category === CUSTOM_CATEGORY_OPTION && role === "admin") {
          const newCat = buildCustomCategoryInfo(draft.customCategoryName);
          if (newCat && !categories.some((c) => c.id === newCat.id)) {
            await updateSettings({
              customCategories: [...(settings.customCategories ?? []), newCat],
            });
          }
        }

        let savedItem: MenuItem;
        const showFoodType = supportsFoodTypeCategory(resolvedCategory);

        if (draft.id) {
          await updateMenuItem(draft.id, {
            name: trimmedName,
            shortCode: trimmedShortCode,
            barcode: trimmedBarcode,
            validityTenure: trimmedValidity,
            validityFrom: trimmedValidityFrom,
            validityExpiresOn: trimmedValidityExpiresOn,
            price: Math.round(parsedPrice * 100) / 100,
            originalPrice:
              parsedOriginal !== undefined
                ? Math.round(parsedOriginal * 100) / 100
                : undefined,
            category: resolvedCategory,
            subCategory: draft.subCategory.trim() || undefined,
            ...(showFoodType ? { foodType: draft.foodType } : {}),
            description: draft.description.trim() || undefined,
            isAvailable: resolvedAvailability,
          });
          savedItem = {
            ...(menuItems.find((m) => m.id === draft.id) as MenuItem),
            id: draft.id,
            name: trimmedName,
            shortCode: trimmedShortCode,
            barcode: trimmedBarcode,
            validityTenure: trimmedValidity,
            validityFrom: trimmedValidityFrom,
            validityExpiresOn: trimmedValidityExpiresOn,
            price: Math.round(parsedPrice * 100) / 100,
            category: resolvedCategory,
            isAvailable: resolvedAvailability,
          };
        } else {
          savedItem = await addMenuItem({
            name: trimmedName,
            shortCode: trimmedShortCode,
            barcode: trimmedBarcode,
            validityTenure: trimmedValidity,
            validityFrom: trimmedValidityFrom,
            validityExpiresOn: trimmedValidityExpiresOn,
            price: Math.round(parsedPrice * 100) / 100,
            originalPrice:
              parsedOriginal !== undefined
                ? Math.round(parsedOriginal * 100) / 100
                : undefined,
            category: resolvedCategory,
            subCategory: draft.subCategory.trim() || undefined,
            ...(showFoodType ? { foodType: draft.foodType } : {}),
            description: draft.description.trim() || undefined,
            isAvailable: resolvedAvailability,
            preparationTime: 10,
          });
        }

        const existingInv = getInventoryForItem(savedItem.id);
        const prevStockQty = existingInv?.stockQuantity ?? 0;
        if (draft.trackInventory || existingInv) {
          await setItemTracking({
            menuItem: savedItem,
            trackInventory: draft.trackInventory,
            stockQuantity: parsedStock,
            lowStockThreshold: Math.max(
              0,
              Math.floor(Number(draft.lowStockThreshold) || 0),
            ),
            unit: existingInv?.unit || "pcs",
            costPrice: existingInv?.costPrice,
            notes: staffLog
              ? `Stock decreased ${prevStockQty} → ${parsedStock} by ${staffLog.staffName} — Reason: ${staffLog.reason}`
              : draft.id
                ? `Updated by ${role === "admin" ? "Admin" : "Staff"} (Stock: ${parsedStock})`
                : `Initial No. of Items: ${parsedStock}`,
          });
        }

        if (staffLog && user?.uid && draft.id) {
          await recordSecurityAuditLog({
            actionType: "inventory-stock-decrease",
            severity: "warning",
            summary: `Stock decreased on "${trimmedName}" (${prevStockQty} → ${parsedStock}) by ${staffLog.staffName}`,
            reason: staffLog.reason,
            beforeSnapshot: `${prevStockQty}`,
            afterSnapshot: `${parsedStock}`,
            actorUid: user.uid,
            actorEmail: user.email,
            actorRole: role === "admin" ? "admin" : "staff",
            verifiedByAdmin: role === "admin",
            adminVerifierLabel: `Staff: ${staffLog.staffName}`,
          });
        }

        setModalOpen(false);
        setNotice(
          draft.trackInventory && parsedStock === 0
            ? `"${trimmedName}" saved with 0 items in stock and automatically disabled.`
            : draft.id
              ? `Updated "${trimmedName}" successfully${staffLog ? ` (stock decrease logged by ${staffLog.staffName})` : ""}.`
              : `Added "${trimmedName}" to live catalog.`,
        );
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Could not save item changes.",
        );
      } finally {
        setIsSaving(false);
      }
    };

    if (isStaffDecreasingStock && prevInvForCheck) {
      setPendingStockReason({
        title: "Reason Required to Decrease Stock",
        actionSummary: `Decreasing "${trimmedName}" stock from ${prevInvForCheck.stockQuantity} to ${parsedStock}. Staff Name & Reason are required for Admin accounting.`,
        onApprove: async (staffLog) => {
          await runSaveItem(staffLog);
        },
      });
      return;
    }

    await runSaveItem();
  }

  return (
    <div className="sitems-shell">
      <header className="sitems-topbar">
        <div className="sitems-title">
          <h1>
            {role === "admin"
              ? "Shared Inventory, Items & Barcodes"
              : "Items Management & Barcodes"}
          </h1>
          <p>
            Manage No. of Items (auto-disables at 0 stock), search by Barcode /
            Short Code, generate store barcode labels, and bulk-edit selected items.
          </p>
        </div>

        <div className="sitems-toolbar">
          <div className="sitems-search-box">
            <Search size={15} color="#64748b" />
            <input
              type="search"
              placeholder="Search Name, Barcode, or Short Code..."
              value={nameQuery}
              onChange={(e) => setNameQuery(e.target.value)}
            />
          </div>

          <form className="sitems-search-box" onSubmit={handleBarcodeLookupEnter}>
            <Barcode size={15} color="#0f766e" />
            <input
              type="search"
              placeholder="Search / Scan Barcode or Short Code..."
              value={codeQuery}
              onChange={(e) => setCodeQuery(e.target.value)}
            />
          </form>

          <select
            className="sitems-select"
            value={availabilityFilter}
            onChange={(e) =>
              setAvailabilityFilter(e.target.value as AvailabilityFilter)
            }
          >
            <option value="all">All Status ({menuItems.length})</option>
            <option value="available">Available / In Stock</option>
            <option value="unavailable">Paused / Unavailable</option>
            <option value="out-of-stock">Out of Stock (0 Left)</option>
            <option value="least-stock">Least Stock ({leastStockCount})</option>
            <option value="expiring">Expiring Soon / Expired ({expiringCount})</option>
          </select>

          <button
            type="button"
            className="sitems-btn-secondary"
            onClick={
              selectedIds.size === filteredItems.length && filteredItems.length > 0
                ? clearSelection
                : selectAllVisible
            }
          >
            {selectedIds.size === filteredItems.length && filteredItems.length > 0 ? (
              <CheckSquare size={15} />
            ) : (
              <Square size={15} />
            )}
            {selectedIds.size === filteredItems.length && filteredItems.length > 0
              ? "Unselect All"
              : "Select Visible"}
          </button>

          <button
            type="button"
            className="sitems-btn-primary"
            onClick={openAddModal}
          >
            <Plus size={16} />
            Add Item
          </button>

          <Link
            to={role === "admin" ? "/admin/billing" : "/staff/billing"}
            className="sitems-btn-secondary"
            style={{ textDecoration: "none" }}
          >
            <ReceiptText size={15} />
            Go to Billing
          </Link>
        </div>
      </header>

      {/* BULK ACTIONS FOR SELECTED ITEMS */}
      {selectedItemsList.length > 0 && (
        <section className="sitems-bulk-bar" aria-label="Selected items bulk actions">
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <strong style={{ color: "#0f766e", fontSize: "0.9rem" }}>
              {selectedItemsList.length} item(s) selected
            </strong>
            <button
              type="button"
              className="sitems-btn-secondary"
              disabled={isBulkWorking}
              onClick={() => void handleBulkGenerateBarcodes()}
            >
              <Sparkles size={14} />
              Generate Barcodes
            </button>
            <button
              type="button"
              className="sitems-btn-secondary"
              disabled={isBulkWorking}
              onClick={handleBulkPrintBarcodes}
            >
              <Printer size={14} />
              Print Selected Labels
            </button>
            <button
              type="button"
              className="sitems-btn-secondary"
              disabled={isBulkWorking}
              onClick={() => void handleBulkSetAvailability(true)}
            >
              Enable Selected
            </button>
            <button
              type="button"
              className="sitems-btn-secondary"
              disabled={isBulkWorking}
              onClick={() => void handleBulkSetAvailability(false)}
            >
              Disable Selected
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
            <label style={{ fontSize: "0.8rem", fontWeight: 700, color: "#334155" }}>
              No. of Items:
            </label>
            <input
              type="number"
              min={0}
              step={1}
              className="spos-input"
              style={{ width: "84px", padding: "6px 8px" }}
              value={bulkStockInput}
              onChange={(e) => setBulkStockInput(e.target.value)}
            />
            <button
              type="button"
              className="sitems-btn-primary"
              style={{ padding: "8px 12px" }}
              disabled={isBulkWorking}
              onClick={() => void handleBulkApplyStock()}
            >
              Set Stock
            </button>
            <button
              type="button"
              className="sitems-btn-secondary"
              onClick={clearSelection}
            >
              Clear
            </button>
          </div>
        </section>
      )}

      {notice && (
        <div className="spos-banner-notice" role="status">
          <span>{notice}</span>
          <button
            type="button"
            style={{ border: "none", background: "transparent", cursor: "pointer" }}
            onClick={() => setNotice("")}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {errorMsg && !modalOpen && (
        <div className="spos-banner-error" role="alert">
          {errorMsg}
        </div>
      )}

      <div className="sitems-workspace">
        {/* LEFT CATEGORY RAIL (Admin Categories + Enable/Disable toggles) */}
        <aside className="sitems-cat-rail" aria-label="Categories">
          <div
            className={`sitems-cat-row ${selectedCategory === "all" ? "active" : ""}`}
          >
            <button
              type="button"
              className="sitems-cat-pick"
              onClick={() => setSelectedCategory("all")}
            >
              All Items ({menuItems.length})
            </button>
          </div>

          <div
            className={`sitems-cat-row ${
              selectedCategory === "__least_stock__" ? "active" : ""
            }`}
          >
            <button
              type="button"
              className="sitems-cat-pick"
              style={{ color: leastStockCount > 0 ? "#b91c1c" : undefined }}
              onClick={() => setSelectedCategory("__least_stock__")}
            >
              Least Stock ({leastStockCount})
            </button>
          </div>

          <div
            className={`sitems-cat-row ${
              selectedCategory === "__expiring_soon__" ? "active" : ""
            }`}
          >
            <button
              type="button"
              className="sitems-cat-pick"
              style={{ color: expiringCount > 0 ? "#c2410c" : undefined }}
              onClick={() => setSelectedCategory("__expiring_soon__")}
            >
              Expiring / Expired ({expiringCount})
            </button>
          </div>

          {categories.map((cat) => {
            const stat = categoryStats.get(cat.id) ?? { total: 0, available: 0 };
            const isAdminDisabled = disabledCategorySet.has(cat.id.toLowerCase());
            const allEnabled = !isAdminDisabled && stat.total > 0 && stat.available > 0;
            return (
              <div
                key={cat.id}
                className={`sitems-cat-row ${
                  selectedCategory === cat.id ? "active" : ""
                }`}
              >
                <button
                  type="button"
                  className="sitems-cat-pick"
                  onClick={() => setSelectedCategory(cat.id)}
                >
                  {formatCategoryName(cat.id, settings.customCategories)} ({stat.available}/{stat.total})
                  {isAdminDisabled && (
                    <small
                      style={{
                        display: "block",
                        fontSize: "0.68rem",
                        color: "#dc2626",
                      }}
                    >
                      Disabled by Admin
                    </small>
                  )}
                </button>
                <label
                  className="sitems-switch"
                  title={
                    isAdminDisabled
                      ? "Category disabled by Admin"
                      : allEnabled
                        ? `Disable all ${cat.name} items`
                        : `Enable all in-stock ${cat.name} items`
                  }
                >
                  <input
                    type="checkbox"
                    checked={allEnabled}
                    disabled={isAdminDisabled || togglingCat === cat.id || stat.total === 0}
                    onChange={(e) =>
                      void handleToggleCategory(cat.id, e.target.checked)
                    }
                  />
                  <span className="sitems-switch-slider" />
                </label>
              </div>
            );
          })}
        </aside>

        {/* ITEM CARDS GRID */}
        <section>
          {filteredItems.length === 0 ? (
            <div
              style={{
                background: "#ffffff",
                border: "1px solid #e2e8f0",
                borderRadius: "14px",
                padding: "32px",
                textAlign: "center",
                color: "#64748b",
              }}
            >
              No items matched your search. Click <strong>+ Add Item</strong> to
              create one.
            </div>
          ) : (
            <div className="sitems-grid">
              {filteredItems.map((item) => {
                const inv = getInventoryForItem(item.id);
                const isTrackedOut = Boolean(inv?.trackInventory && inv.stockQuantity <= 0);
                const isSelected = selectedIds.has(item.id);
                const effectiveActive = item.isAvailable && !isTrackedOut;

                return (
                  <article
                    key={item.id}
                    className={`sitems-card ${!effectiveActive ? "is-paused" : ""} ${
                      isSelected ? "is-selected" : ""
                    }`}
                  >
                    <div>
                      <div className="sitems-card-top">
                        <div style={{ display: "flex", gap: "8px", alignItems: "flex-start" }}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            aria-label={`Select ${item.name}`}
                            style={{ marginTop: "3px", cursor: "pointer" }}
                            onChange={() => toggleItemSelection(item.id)}
                          />
                          <div>
                            <h3 className="sitems-card-name">{item.name}</h3>
                            <div className="sitems-card-meta">
                              <span className="sitems-pill">
                                {formatCategoryName(
                                  item.category,
                                  settings.customCategories,
                                )}
                              </span>
                              {item.shortCode && (
                                <span className="sitems-pill">
                                  Code: {item.shortCode}
                                </span>
                              )}
                              {item.barcode && (
                                <span className="sitems-pill is-barcode">
                                  {item.barcode}
                                </span>
                              )}
                              {(item.validityFrom ||
                                item.validityExpiresOn ||
                                item.validityTenure) && (() => {
                                const expiryStatus = getValidityExpiryStatus(
                                  item.validityExpiresOn,
                                );
                                const summary = formatValiditySummary({
                                  validityFrom: item.validityFrom,
                                  validityExpiresOn: item.validityExpiresOn,
                                  validityTenure: item.validityTenure,
                                });
                                return (
                                  <span
                                    className="sitems-pill"
                                    style={
                                      expiryStatus === "expired"
                                        ? {
                                            background: "#fee2e2",
                                            color: "#b91c1c",
                                            borderColor: "#fca5a5",
                                          }
                                        : expiryStatus === "expiring-today"
                                          ? {
                                              background: "#fef3c7",
                                              color: "#92400e",
                                              borderColor: "#fcd34d",
                                            }
                                          : undefined
                                    }
                                  >
                                    {expiryStatus === "expired" ? "EXPIRED · " : ""}
                                    {summary}
                                  </span>
                                );
                              })()}
                              {inv?.trackInventory && (
                                <span
                                  className="sitems-pill"
                                  style={
                                    inv.stockQuantity <= 0
                                      ? {
                                          background: "#fee2e2",
                                          color: "#b91c1c",
                                          borderColor: "#fca5a5",
                                        }
                                      : inv.stockQuantity <= inv.lowStockThreshold
                                        ? {
                                            background: "#fef3c7",
                                            color: "#92400e",
                                            borderColor: "#fcd34d",
                                          }
                                        : undefined
                                  }
                                >
                                  Stock: {inv.stockQuantity} {inv.unit}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          className="spos-qty-btn"
                          title="Edit item, stock, validity & barcode"
                          onClick={() => openEditModal(item)}
                        >
                          <Pencil size={13} />
                        </button>
                      </div>
                    </div>

                    <div className="sitems-card-foot">
                      <span className="sitems-price">
                        {formatCurrency(item.price)}
                      </span>

                      {(() => {
                        const expirySt = getValidityExpiryStatus(item.validityExpiresOn);
                        if (
                          (expirySt === "expired" || expirySt === "expiring-today") &&
                          inv?.trackInventory &&
                          inv.stockQuantity > 0
                        ) {
                          return (
                            <button
                              type="button"
                              onClick={() =>
                                handleWriteOffExpiredItem(item, inv.stockQuantity)
                              }
                              style={{
                                fontSize: "0.72rem",
                                fontWeight: 700,
                                padding: "4px 8px",
                                borderRadius: "7px",
                                border: "1px solid #fecaca",
                                background: "#fef2f2",
                                color: "#b91c1c",
                                cursor: "pointer",
                              }}
                              title="Zero out expired stock & record wastage"
                            >
                              Write Off Expired
                            </button>
                          );
                        }
                        return null;
                      })()}

                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                        }}
                      >
                        <span
                          style={{
                            fontSize: "0.74rem",
                            fontWeight: 700,
                            color: isTrackedOut
                              ? "#dc2626"
                              : effectiveActive
                                ? "#0f766e"
                                : "#64748b",
                          }}
                        >
                          {isTrackedOut
                            ? "Out of Stock"
                            : effectiveActive
                              ? "Active"
                              : "Paused"}
                        </span>
                        <label
                          className="sitems-switch"
                          title={
                            isTrackedOut
                              ? "Out of stock — increase No. of Items to enable"
                              : item.isAvailable
                                ? "Mark Unavailable"
                                : "Mark Available"
                          }
                        >
                          <input
                            type="checkbox"
                            checked={effectiveActive}
                            disabled={togglingId === item.id}
                            onChange={() => void handleToggleSingleItem(item)}
                          />
                          <span className="sitems-switch-slider" />
                        </label>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* ADD / UPDATE ITEM MODAL */}
      {modalOpen && (
        <div
          className="spos-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={draft.id ? "Update Item" : "Add Item"}
        >
          <form className="spos-modal-card" onSubmit={handleSaveItem}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <h2 style={{ margin: 0, fontSize: "1.14rem" }}>
                {draft.id ? "Update Item" : "Add New Item"}
              </h2>
              <button
                type="button"
                className="spos-qty-btn"
                onClick={() => setModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            {errorMsg && (
              <div className="spos-banner-error" role="alert">
                {errorMsg}
              </div>
            )}

            <div className="sitems-form-grid">
              <label className="sitems-field">
                <span>Item Name *</span>
                <input
                  type="text"
                  required
                  className="spos-input"
                  placeholder="e.g., Paneer Puff"
                  value={draft.name}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, name: e.target.value }))
                  }
                />
              </label>

              <label className="sitems-field">
                <span>Short Code (Optional)</span>
                <input
                  type="text"
                  className="spos-input"
                  placeholder="e.g., A101 or 15"
                  value={draft.shortCode}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, shortCode: e.target.value }))
                  }
                />
              </label>

              <label className="sitems-field">
                <span>Base Item Price (₹) *</span>
                <input
                  type="number"
                  required
                  min={0}
                  step="0.01"
                  className="spos-input"
                  placeholder="0.00"
                  value={draft.price}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, price: e.target.value }))
                  }
                />
              </label>

              <label className="sitems-field">
                <span>No. of Items (Stock Count)</span>
                {(() => {
                  const existingEditInv = draft.id
                    ? getInventoryForItem(draft.id)
                    : undefined;
                  return (
                    <>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        className="spos-input"
                        placeholder="e.g., 25 (0 = Unavailable)"
                        value={draft.stockQuantity}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const num = Math.max(0, Math.floor(Number(raw) || 0));
                          setDraft((prev) => ({
                            ...prev,
                            trackInventory: true,
                            stockQuantity: raw,
                            isAvailable: num > 0,
                          }));
                        }}
                      />
                      {existingEditInv?.trackInventory && role !== "admin" && (
                        <small style={{ color: "#92400e", fontSize: "0.75rem" }}>
                          Current: {existingEditInv.stockQuantity} — Staff can increase freely, or decrease with mandatory Staff Name &amp; Reason.
                        </small>
                      )}
                    </>
                  );
                })()}
              </label>

              <label className="sitems-field">
                <span>Category *</span>
                <select
                  className="spos-input"
                  value={draft.category}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      category: e.target.value,
                      ...(e.target.value !== CUSTOM_CATEGORY_OPTION
                        ? { customCategoryName: "" }
                        : {}),
                    }))
                  }
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                  <option value={CUSTOM_CATEGORY_OPTION}>
                    + Add New Category...
                  </option>
                </select>
                {draft.category === CUSTOM_CATEGORY_OPTION && (
                  <input
                    type="text"
                    required
                    className="spos-input"
                    style={{ marginTop: "6px" }}
                    placeholder="Enter new category (e.g., Dry Fruits, Beverages)"
                    value={draft.customCategoryName}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        customCategoryName: e.target.value,
                      }))
                    }
                  />
                )}
              </label>

              {supportsFoodTypeCategory(draft.category) ? (
                <label className="sitems-field">
                  <span>Food Type</span>
                  <select
                    className="spos-input"
                    value={draft.foodType}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        foodType: e.target.value as FoodType,
                      }))
                    }
                  >
                    <option value="veg">Veg</option>
                    <option value="non-veg">Non-Veg</option>
                  </select>
                </label>
              ) : (
                <label className="sitems-field">
                  <span>MRP / Original Price (₹ Optional)</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className="spos-input"
                    placeholder="Optional"
                    value={draft.originalPrice}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        originalPrice: e.target.value,
                      }))
                    }
                  />
                </label>
              )}
            </div>

            {/* PRODUCT VALIDITY / FROM & EXPIRES ON */}
            <div className="sitems-field">
              <span>Product Validity (From &amp; Expires On — shown on Barcode Label)</span>
              <div className="sitems-form-grid">
                <label className="sitems-field">
                  <span style={{ fontSize: "0.75rem", color: "#475569" }}>
                    Valid From
                  </span>
                  <input
                    type="date"
                    className="spos-input"
                    value={draft.validityFrom}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        validityFrom: e.target.value,
                      }))
                    }
                  />
                </label>

                <label className="sitems-field">
                  <span style={{ fontSize: "0.75rem", color: "#475569" }}>
                    Expires On
                  </span>
                  <input
                    type="date"
                    className="spos-input"
                    min={draft.validityFrom || undefined}
                    value={draft.validityExpiresOn}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        validityExpiresOn: e.target.value,
                      }))
                    }
                  />
                </label>
              </div>

              <input
                type="text"
                className="spos-input"
                placeholder="Optional note (e.g., Best before 3 days or Refrigerate)"
                value={draft.validityTenure}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    validityTenure: e.target.value,
                  }))
                }
              />
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
                {VALIDITY_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className="spos-chip-btn"
                    style={{ padding: "4px 9px", fontSize: "0.72rem" }}
                    onClick={() => {
                      const fromDate = draft.validityFrom.trim() || getTodayDateInput();
                      const expiresDate = addDaysToDateInput(fromDate, preset.days);
                      setDraft((prev) => ({
                        ...prev,
                        validityFrom: fromDate,
                        validityExpiresOn: expiresDate,
                        validityTenure: `Best before ${preset.label}`,
                      }));
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* BARCODE INPUT + GENERATOR + STORE LABEL PREVIEW */}
            <div className="sitems-field">
              <span>Barcode (Scan USB barcode or generate once)</span>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <input
                  type="text"
                  className="spos-input"
                  style={{ flex: 1, minWidth: "180px" }}
                  placeholder="Scan or type barcode..."
                  value={draft.barcode}
                  onChange={(e) => {
                    setBarcodeLockNotice("");
                    setDraft((prev) => ({ ...prev, barcode: e.target.value }));
                  }}
                />
                <button
                  type="button"
                  className="sitems-btn-secondary"
                  title={
                    draft.firstGeneratedBarcode
                      ? "Locked to first generated barcode"
                      : "Generate unique store barcode"
                  }
                  onClick={() => {
                    if (draft.firstGeneratedBarcode) {
                      setDraft((prev) => ({
                        ...prev,
                        barcode: prev.firstGeneratedBarcode,
                      }));
                      setBarcodeLockNotice(
                        `Barcode already generated (${draft.firstGeneratedBarcode}) — keeping the first generated barcode.`,
                      );
                      return;
                    }
                    const nextCode = generateUniqueItemBarcode(
                      menuItems,
                      draft.shortCode,
                      draft.id,
                    );
                    setBarcodeLockNotice(
                      `Generated & locked barcode ${nextCode} for this item.`,
                    );
                    setDraft((prev) => ({
                      ...prev,
                      barcode: nextCode,
                      firstGeneratedBarcode: nextCode,
                    }));
                  }}
                >
                  <Sparkles size={14} />
                  {draft.firstGeneratedBarcode ? "Show Generated" : "Generate"}
                </button>
                <button
                  type="button"
                  className="sitems-btn-secondary"
                  disabled={!draft.barcode.trim() && !draft.shortCode.trim()}
                  onClick={handlePrintBarcodeLabel}
                >
                  <Printer size={14} />
                  Print Label
                </button>
              </div>

              {barcodeLockNotice && (
                <small style={{ color: "#0f766e", fontWeight: 600 }}>
                  {barcodeLockNotice}
                </small>
              )}

              {(draft.barcode.trim() || draft.shortCode.trim()) && (
                <div className="sitems-barcode-label-card" style={{ marginTop: "8px" }}>
                  <div className="sitems-barcode-store">
                    {settings.restaurantName}
                  </div>
                  <div className="sitems-barcode-product">
                    {draft.name.trim() || "Product Name"} -{" "}
                    {formatCurrency(Number(draft.price) || 0)}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexWrap: "wrap",
                      gap: "12px",
                    }}
                  >
                    <BarcodeVisual
                      code={draft.barcode.trim() || draft.shortCode.trim()}
                    />
                    <QRCodeSVG
                      value={draft.barcode.trim() || draft.shortCode.trim()}
                      size={56}
                      level="M"
                      includeMargin
                      title={`QR code for ${draft.name.trim() || "item"}`}
                    />
                  </div>
                  {(draft.validityFrom.trim() || draft.validityExpiresOn.trim()) && (
                    <div className="sitems-barcode-validity">
                      {formatValiditySummary({
                        validityFrom: draft.validityFrom,
                        validityExpiresOn: draft.validityExpiresOn,
                      })}
                    </div>
                  )}
                  {draft.validityTenure.trim() && (
                    <div className="sitems-barcode-validity">
                      {draft.validityTenure.trim()}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* STOCK TRACKING & AVAILABILITY */}
            <div
              style={{
                padding: "10px 12px",
                borderRadius: "11px",
                border: "1px solid #e2e8f0",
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
                  flexWrap: "wrap",
                  gap: "12px",
                }}
              >
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                    fontSize: "0.84rem",
                    fontWeight: 700,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={
                      draft.trackInventory
                        ? (Number(draft.stockQuantity) || 0) > 0 && draft.isAvailable
                        : draft.isAvailable
                    }
                    disabled={
                      draft.trackInventory &&
                      (Math.floor(Number(draft.stockQuantity) || 0) <= 0)
                    }
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        isAvailable: e.target.checked,
                      }))
                    }
                  />
                  Item Active (Auto-disables at 0 items)
                </label>

                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                    fontSize: "0.84rem",
                    fontWeight: 700,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={draft.trackInventory}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        trackInventory: e.target.checked,
                      }))
                    }
                  />
                  Track Stock Count
                </label>
              </div>

              {draft.trackInventory && (
                <div className="sitems-form-grid">
                  <label className="sitems-field">
                    <span>Low Stock Alert At</span>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      className="spos-input"
                      value={draft.lowStockThreshold}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          lowStockThreshold: e.target.value,
                        }))
                      }
                    />
                  </label>

                  <label className="sitems-field">
                    <span>Description (Optional)</span>
                    <input
                      type="text"
                      className="spos-input"
                      placeholder="Short item note..."
                      value={draft.description}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          description: e.target.value,
                        }))
                      }
                    />
                  </label>
                </div>
              )}
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: "10px",
                flexWrap: "wrap",
              }}
            >
              <button
                type="button"
                className="sitems-btn-secondary"
                onClick={() => setModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="sitems-btn-primary"
                disabled={isSaving}
              >
                {isSaving
                  ? "Saving..."
                  : draft.id
                    ? "Save Item Changes"
                    : "Create Item"}
              </button>
            </div>
          </form>
        </div>
      )}

      {pendingStockReason && (
        <StaffReasonModal
          title={pendingStockReason.title}
          actionSummary={pendingStockReason.actionSummary}
          defaultReason={pendingStockReason.defaultReason || ""}
          confirmLabel="Confirm Stock Update & Log"
          onCancel={() => setPendingStockReason(null)}
          onConfirm={(result) => {
            const action = pendingStockReason;
            setPendingStockReason(null);
            void action.onApprove(result);
          }}
        />
      )}
    </div>
  );
}
