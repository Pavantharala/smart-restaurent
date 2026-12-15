import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArchiveX,
  BarChart3,
  CheckCircle2,
  Download,
  History,
  Package,
  Plus,
  ReceiptText,
  Search,
  Settings2,
  SlidersHorizontal,
  UtensilsCrossed,
} from "lucide-react";

import { useMenu } from "../../context/MenuContext";
import { useInventory } from "../../context/InventoryContext";
import { useSettings } from "../../context/SettingsContext";
import {
  buildCustomCategoryInfo,
  CUSTOM_CATEGORY_OPTION,
  formatCategoryName,
  getAllMenuCategories,
  normalizeCategorySlug,
  supportsFoodTypeCategory,
} from "../../data/categories";
import { formatCurrency } from "../../utils/formatCurrency";
import type {
  InventoryItem,
  InventoryMovementType,
  InventoryUnit,
} from "../../types/Inventory";
import type { FoodType, MenuItem } from "../../types/Menu";

import "./AdminInventoryPage.css";

type InventoryTab = "catalogue" | "history" | "reports";
type StockFilter = "all" | "tracked" | "untracked" | "low" | "out";
type HistoryFilter =
  | "all"
  | InventoryMovementType;

type AdjustMode = "manual-add" | "manual-adjust" | "damaged" | "expired" | "restock";

const UNITS: InventoryUnit[] = [
  "pcs",
  "plates",
  "cups",
  "bottles",
  "packs",
  "kg",
];

function escapeCsvCell(value: string | number | undefined): string {
  const str = String(value ?? "");
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(filename: string, rows: string[][]) {
  const csv = rows.map((row) => row.map(escapeCsvCell).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function formatMovementLabel(type: InventoryMovementType): string {
  switch (type) {
    case "initial":
      return "Initialized";
    case "manual-add":
      return "Stock Added";
    case "manual-adjust":
      return "Manual Adjustment";
    case "online-sale":
      return "Online Order Sale";
    case "pos-sale":
      return "Counter Billing Sale";
    case "damaged":
      return "Damaged Write-Off";
    case "expired":
      return "Expired Write-Off";
    case "restock":
      return "Restocked";
  }
}

export default function AdminInventoryPage() {
  const { menuItems, addMenuItem, updateMenuItem } = useMenu();
  const { settings, updateSettings } = useSettings();
  const {
    inventoryMap,
    inventoryLogs,
    reportSummary,
    isLoading,
    logsLoading,
    setItemTracking,
    adjustStock,
  } = useInventory();

  const [activeTab, setActiveTab] = useState<InventoryTab>("catalogue");
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("all");

  // Configure modal state
  const [configItem, setConfigItem] = useState<MenuItem | null>(null);
  const [configCategory, setConfigCategory] = useState("bakery");
  const [configCustomCategory, setConfigCustomCategory] = useState("");
  const [configTrack, setConfigTrack] = useState(true);
  const [configStockQty, setConfigStockQty] = useState("20");
  const [configThreshold, setConfigThreshold] = useState("5");
  const [configUnit, setConfigUnit] = useState<InventoryUnit>("pcs");
  const [configCostPrice, setConfigCostPrice] = useState("");
  const [configNotes, setConfigNotes] = useState("");
  const [configError, setConfigError] = useState("");
  const [configSaving, setConfigSaving] = useState(false);

  // Quick Add Product + Stock modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [newCategory, setNewCategory] = useState("bakery");
  const [newCustomCategory, setNewCustomCategory] = useState("");
  const [newFoodType, setNewFoodType] = useState<FoodType>("veg");
  const [newStockQty, setNewStockQty] = useState("25");
  const [newThreshold, setNewThreshold] = useState("5");
  const [newUnit, setNewUnit] = useState<InventoryUnit>("pcs");
  const [newCostPrice, setNewCostPrice] = useState("");
  const [addError, setAddError] = useState("");
  const [addSaving, setAddSaving] = useState(false);

  // Stock movement modal state
  const [adjustItem, setAdjustItem] = useState<MenuItem | null>(null);
  const [adjustMode, setAdjustMode] = useState<AdjustMode>("manual-add");
  const [adjustQtyInput, setAdjustQtyInput] = useState("10");
  const [adjustNotes, setAdjustNotes] = useState("");
  const [adjustError, setAdjustError] = useState("");
  const [adjustSaving, setAdjustSaving] = useState(false);

  const [bannerMessage, setBannerMessage] = useState("");

  const allCategories = useMemo(
    () => getAllMenuCategories(settings.customCategories, menuItems),
    [settings.customCategories, menuItems],
  );

  const categoriesList = useMemo(
    () => allCategories.map((c) => c.id),
    [allCategories],
  );

  const unifiedRows = useMemo(() => {
    const queryLower = searchTerm.trim().toLowerCase();

    return menuItems
      .map((menuItem) => {
        const inv: InventoryItem | undefined = inventoryMap.get(menuItem.id);
        const tracked = Boolean(inv?.trackInventory);
        const qty = tracked ? Math.max(0, inv?.stockQuantity ?? 0) : null;
        const threshold = inv?.lowStockThreshold ?? 5;
        const status: "untracked" | "healthy" | "low" | "out" = !tracked
          ? "untracked"
          : (qty ?? 0) <= 0
            ? "out"
            : (qty ?? 0) <= threshold
              ? "low"
              : "healthy";

        return { menuItem, inv, tracked, qty, threshold, status };
      })
      .filter((row) => {
        if (categoryFilter === "__least_stock__") {
          if (!row.tracked || (row.qty ?? 0) > row.threshold) {
            return false;
          }
        } else if (
          categoryFilter !== "all" &&
          row.menuItem.category !== categoryFilter
        ) {
          return false;
        }
        if (stockFilter !== "all" && row.status !== stockFilter) {
          return false;
        }
        if (queryLower) {
          const matchesName = row.menuItem.name.toLowerCase().includes(queryLower);
          const matchesId = row.menuItem.id.toLowerCase().includes(queryLower);
          const matchesCat = row.menuItem.category.toLowerCase().includes(queryLower);
          if (!matchesName && !matchesId && !matchesCat) return false;
        }
        return true;
      });
  }, [menuItems, inventoryMap, categoryFilter, stockFilter, searchTerm]);

  const filteredLogs = useMemo(() => {
    const queryLower = searchTerm.trim().toLowerCase();
    return inventoryLogs.filter((entry) => {
      if (historyFilter !== "all" && entry.movementType !== historyFilter) {
        return false;
      }
      if (queryLower) {
        return (
          entry.itemName.toLowerCase().includes(queryLower) ||
          (entry.orderId ?? "").toLowerCase().includes(queryLower) ||
          (entry.notes ?? "").toLowerCase().includes(queryLower) ||
          (entry.actorEmail ?? "").toLowerCase().includes(queryLower)
        );
      }
      return true;
    });
  }, [inventoryLogs, historyFilter, searchTerm]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        category: string;
        totalProducts: number;
        trackedProducts: number;
        totalUnits: number;
        lowOrOutCount: number;
        retailValue: number;
      }
    >();

    for (const item of menuItems) {
      const entry = map.get(item.category) ?? {
        category: item.category,
        totalProducts: 0,
        trackedProducts: 0,
        totalUnits: 0,
        lowOrOutCount: 0,
        retailValue: 0,
      };
      entry.totalProducts += 1;

      const inv = inventoryMap.get(item.id);
      if (inv?.trackInventory) {
        entry.trackedProducts += 1;
        entry.totalUnits += inv.stockQuantity;
        entry.retailValue += inv.stockQuantity * item.price;
        if (inv.stockQuantity <= inv.lowStockThreshold) {
          entry.lowOrOutCount += 1;
        }
      }
      map.set(item.category, entry);
    }

    return Array.from(map.values()).sort((a, b) =>
      a.category.localeCompare(b.category),
    );
  }, [menuItems, inventoryMap]);

  const reorderNeededRows = useMemo(
    () =>
      menuItems
        .map((menuItem) => ({
          menuItem,
          inv: inventoryMap.get(menuItem.id),
        }))
        .filter(
          (row): row is { menuItem: MenuItem; inv: InventoryItem } =>
            Boolean(
              row.inv &&
                row.inv.trackInventory &&
                row.inv.stockQuantity <= row.inv.lowStockThreshold,
            ),
        )
        .sort((a, b) => a.inv.stockQuantity - b.inv.stockQuantity),
    [menuItems, inventoryMap],
  );

  function openConfigModal(item: MenuItem) {
    const existing = inventoryMap.get(item.id);
    setConfigItem(item);
    setConfigCategory(item.category);
    setConfigCustomCategory("");
    setConfigTrack(existing ? existing.trackInventory : true);
    setConfigStockQty(String(existing ? existing.stockQuantity : 25));
    setConfigThreshold(String(existing ? existing.lowStockThreshold : 5));
    setConfigUnit(existing ? existing.unit : "pcs");
    setConfigCostPrice(
      existing?.costPrice !== undefined ? String(existing.costPrice) : "",
    );
    setConfigNotes("");
    setConfigError("");
  }

  function openAddProductModal() {
    setNewName("");
    setNewPrice("");
    setNewCategory(categoriesList[0] ?? "bakery");
    setNewCustomCategory("");
    setNewFoodType("veg");
    setNewStockQty("25");
    setNewThreshold("5");
    setNewUnit("pcs");
    setNewCostPrice("");
    setAddError("");
    setAddModalOpen(true);
  }

  async function registerCustomCategoryIfNeeded(
    selectedCat: string,
    customRawName: string,
  ): Promise<string> {
    if (selectedCat !== CUSTOM_CATEGORY_OPTION) {
      return selectedCat.trim();
    }
    const catInfo = buildCustomCategoryInfo(customRawName);
    if (!catInfo) {
      throw new Error("Please enter a valid custom category name.");
    }
    if (!allCategories.some((c) => c.id === catInfo.id)) {
      await updateSettings({
        customCategories: [...(settings.customCategories ?? []), catInfo],
      });
    }
    return catInfo.id;
  }

  async function handleSaveNewProduct(event: React.FormEvent) {
    event.preventDefault();
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setAddError("Product name is required.");
      return;
    }
    const priceNum = Number(newPrice);
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      setAddError("Selling price must be ₹0 or greater.");
      return;
    }
    const stockNum = Math.floor(Number(newStockQty));
    const thresholdNum = Math.floor(Number(newThreshold));
    const costNum = newCostPrice.trim() ? Number(newCostPrice) : undefined;
    if (!Number.isFinite(stockNum) || stockNum < 0) {
      setAddError("Initial stock quantity must be 0 or greater.");
      return;
    }
    if (!Number.isFinite(thresholdNum) || thresholdNum < 0) {
      setAddError("Low-stock threshold must be 0 or greater.");
      return;
    }
    if (costNum !== undefined && (!Number.isFinite(costNum) || costNum < 0)) {
      setAddError("Cost price cannot be negative.");
      return;
    }

    try {
      setAddSaving(true);
      setAddError("");
      const resolvedCategory = await registerCustomCategoryIfNeeded(
        newCategory,
        newCustomCategory,
      );
      const showFoodType = supportsFoodTypeCategory(resolvedCategory);
      const created = await addMenuItem({
        name: trimmedName,
        price: Math.round(priceNum * 100) / 100,
        category: resolvedCategory,
        ...(showFoodType ? { foodType: newFoodType } : {}),
        isAvailable: stockNum > 0,
        preparationTime: 10,
      });
      await setItemTracking({
        menuItem: created,
        trackInventory: true,
        stockQuantity: stockNum,
        lowStockThreshold: thresholdNum,
        unit: newUnit,
        costPrice: costNum,
        notes: "Initial stock created in Inventory",
      });
      setBannerMessage(
        `Added "${created.name}" (${formatCategoryName(resolvedCategory, settings.customCategories)}) with ${stockNum} ${newUnit} in stock.`,
      );
      setAddModalOpen(false);
    } catch (error) {
      setAddError(
        error instanceof Error
          ? error.message
          : "Could not add product to inventory.",
      );
    } finally {
      setAddSaving(false);
    }
  }

  function openAdjustModal(item: MenuItem, mode: AdjustMode) {
    const existing = inventoryMap.get(item.id);
    setAdjustItem(item);
    setAdjustMode(mode);
    setAdjustQtyInput(
      mode === "manual-adjust"
        ? String(existing?.stockQuantity ?? 0)
        : mode === "damaged" || mode === "expired"
          ? "1"
          : "10",
    );
    setAdjustNotes("");
    setAdjustError("");
  }

  async function handleSaveConfig(event: React.FormEvent) {
    event.preventDefault();
    if (!configItem) return;

    const stockNum = Math.floor(Number(configStockQty));
    const thresholdNum = Math.floor(Number(configThreshold));
    const costNum = configCostPrice.trim() ? Number(configCostPrice) : undefined;

    if (!Number.isFinite(stockNum) || stockNum < 0) {
      setConfigError("Stock quantity must be 0 or greater.");
      return;
    }
    if (!Number.isFinite(thresholdNum) || thresholdNum < 0) {
      setConfigError("Low-stock threshold must be 0 or greater.");
      return;
    }
    if (
      costNum !== undefined &&
      (!Number.isFinite(costNum) || costNum < 0)
    ) {
      setConfigError("Cost price cannot be negative.");
      return;
    }

    try {
      setConfigSaving(true);
      setConfigError("");
      const resolvedCategory = await registerCustomCategoryIfNeeded(
        configCategory,
        configCustomCategory,
      );

      let targetItem = configItem;
      if (resolvedCategory && resolvedCategory !== configItem.category) {
        await updateMenuItem(configItem.id, { category: resolvedCategory });
        targetItem = { ...configItem, category: resolvedCategory };
      }

      await setItemTracking({
        menuItem: targetItem,
        trackInventory: configTrack,
        stockQuantity: stockNum,
        lowStockThreshold: thresholdNum,
        unit: configUnit,
        costPrice: costNum,
        notes: configNotes,
      });
      setBannerMessage(
        `Saved inventory configuration for "${configItem.name}" (${formatCategoryName(resolvedCategory, settings.customCategories)}).`,
      );
      setConfigItem(null);
    } catch (error) {
      setConfigError(
        error instanceof Error
          ? error.message
          : "Could not save inventory settings.",
      );
    } finally {
      setConfigSaving(false);
    }
  }

  async function handleSaveAdjustment(event: React.FormEvent) {
    event.preventDefault();
    if (!adjustItem) return;

    const numericValue = Math.floor(Number(adjustQtyInput));
    if (!Number.isFinite(numericValue) || numericValue < 0) {
      setAdjustError("Please enter a valid whole number (0 or greater).");
      return;
    }

    if (
      (adjustMode === "damaged" || adjustMode === "expired") &&
      !adjustNotes.trim()
    ) {
      setAdjustError(
        `Please enter a reason note for this ${adjustMode} write-off.`,
      );
      return;
    }

    try {
      setAdjustSaving(true);
      setAdjustError("");
      const updated = await adjustStock({
        menuItem: adjustItem,
        movementType: adjustMode,
        quantity: numericValue,
        targetNewStock:
          adjustMode === "manual-adjust" ? numericValue : undefined,
        notes: adjustNotes.trim() || undefined,
      });
      setBannerMessage(
        `"${adjustItem.name}" updated to ${updated.stockQuantity} ${updated.unit}.`,
      );
      setAdjustItem(null);
    } catch (error) {
      setAdjustError(
        error instanceof Error
          ? error.message
          : "Stock update failed. Please check quantity.",
      );
    } finally {
      setAdjustSaving(false);
    }
  }

  function handleExportStockCsv() {
    const rows: string[][] = [
      [
        "Product ID",
        "Product Name",
        "Category",
        "Tracking Enabled",
        "Current Stock",
        "Low Stock Threshold",
        "Unit",
        "Menu Price",
        "Cost Price",
        "Status",
      ],
    ];

    for (const row of unifiedRows) {
      rows.push([
        row.menuItem.id,
        row.menuItem.name,
        row.menuItem.category,
        row.tracked ? "Yes" : "No",
        row.tracked ? String(row.qty ?? 0) : "Unlimited",
        row.tracked ? String(row.threshold) : "-",
        row.inv?.unit ?? "pcs",
        String(row.menuItem.price),
        row.inv?.costPrice !== undefined ? String(row.inv.costPrice) : "",
        row.status,
      ]);
    }

    downloadCsvFile(
      `smart-cafe-inventory-${new Date().toISOString().slice(0, 10)}.csv`,
      rows,
    );
  }

  function handleExportLogsCsv() {
    const rows: string[][] = [
      [
        "Timestamp",
        "Product ID",
        "Product Name",
        "Movement Type",
        "Previous Stock",
        "Delta",
        "New Stock",
        "Order Reference",
        "Actor Email",
        "Role",
        "Notes",
      ],
    ];

    for (const entry of filteredLogs) {
      rows.push([
        entry.createdAt,
        entry.menuItemId,
        entry.itemName,
        formatMovementLabel(entry.movementType),
        String(entry.previousStock),
        String(entry.delta),
        String(entry.newStock),
        entry.orderId ?? "",
        entry.actorEmail ?? entry.actorUid,
        entry.actorRole ?? "",
        entry.notes ?? "",
      ]);
    }

    downloadCsvFile(
      `smart-cafe-stock-movements-${new Date().toISOString().slice(0, 10)}.csv`,
      rows,
    );
  }

  const currentAdjustInv = adjustItem
    ? inventoryMap.get(adjustItem.id)
    : undefined;
  const currentAdjustStock = currentAdjustInv?.stockQuantity ?? 0;

  const previewNextStock = useMemo(() => {
    const parsed = Math.floor(Number(adjustQtyInput));
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    if (adjustMode === "manual-adjust") return parsed;
    if (adjustMode === "manual-add" || adjustMode === "restock") {
      return currentAdjustStock + parsed;
    }
    return currentAdjustStock - parsed;
  }, [adjustMode, adjustQtyInput, currentAdjustStock]);

  return (
    <div className="admin-inventory-page">
      <div className="admin-inventory-header">
        <div>
          <h1>Shared Inventory Management</h1>
          <p>
            Single live stock source shared across Customer Online Ordering &amp;
            Counter Billing. Prevents negative stock &amp; overselling atomically.
          </p>
        </div>

        <div className="admin-inventory-actions-row">
          <button
            type="button"
            className="inv-btn primary"
            onClick={openAddProductModal}
          >
            <Plus size={15} />
            Add Product &amp; Category
          </button>
          <Link to="/admin/billing" className="inv-btn" style={{ textDecoration: "none" }}>
            <ReceiptText size={15} />
            Counter Billing
          </Link>
          <Link to="/admin/menu" className="inv-btn" style={{ textDecoration: "none" }}>
            <UtensilsCrossed size={15} />
            Menu &amp; Barcodes
          </Link>
          <Link to="/admin/reports" className="inv-btn" style={{ textDecoration: "none" }}>
            <BarChart3 size={15} />
            Stock Reports
          </Link>
          <button
            type="button"
            className="inv-btn"
            onClick={
              activeTab === "history"
                ? handleExportLogsCsv
                : handleExportStockCsv
            }
          >
            <Download size={15} />
            Export CSV
          </button>
        </div>
      </div>

      {bannerMessage && (
        <div
          style={{
            background: "#dcfce7",
            border: "1px solid #86efac",
            color: "#166534",
            padding: "10px 14px",
            borderRadius: "10px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: "0.9rem",
            fontWeight: 600,
          }}
        >
          <span>{bannerMessage}</span>
          <button
            type="button"
            onClick={() => setBannerMessage("")}
            style={{
              background: "none",
              border: "none",
              color: "#166534",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <section className="admin-inventory-kpi-grid">
        <div className="admin-inventory-kpi-card">
          <span>Tracked Items</span>
          <strong>{reportSummary.trackedCount}</strong>
          <small>{reportSummary.untrackedCount} untracked (made to order)</small>
        </div>

        <div className="admin-inventory-kpi-card">
          <span>Units On Hand</span>
          <strong>{reportSummary.totalUnitsOnHand}</strong>
          <small>{reportSummary.healthyStockCount} healthy stock levels</small>
        </div>

        <div
          className={`admin-inventory-kpi-card ${
            reportSummary.lowStockCount > 0 ? "warn" : ""
          }`}
        >
          <span>Low-Stock Warnings</span>
          <strong>{reportSummary.lowStockCount}</strong>
          <small>At or below threshold</small>
        </div>

        <div
          className={`admin-inventory-kpi-card ${
            reportSummary.outOfStockCount > 0 ? "danger" : ""
          }`}
        >
          <span>Out of Stock</span>
          <strong>{reportSummary.outOfStockCount}</strong>
          <small>Blocked in menu &amp; checkout</small>
        </div>

        <div className="admin-inventory-kpi-card">
          <span>Retail Valuation</span>
          <strong>{formatCurrency(reportSummary.estimatedStockRetailValue)}</strong>
          <small>Tracked items at menu price</small>
        </div>

        <div className="admin-inventory-kpi-card">
          <span>Damaged / Expired</span>
          <strong>
            {reportSummary.damagedUnitsCount + reportSummary.expiredUnitsCount}
          </strong>
          <small>
            {reportSummary.damagedUnitsCount} damaged ·{" "}
            {reportSummary.expiredUnitsCount} expired
          </small>
        </div>
      </section>

      {/* Tabs */}
      <nav className="admin-inventory-tabs" aria-label="Inventory sections">
        <button
          type="button"
          className={`admin-inventory-tab ${
            activeTab === "catalogue" ? "active" : ""
          }`}
          onClick={() => setActiveTab("catalogue")}
        >
          <Package size={16} />
          Stock Catalogue ({menuItems.length})
        </button>

        <button
          type="button"
          className={`admin-inventory-tab ${
            activeTab === "history" ? "active" : ""
          }`}
          onClick={() => setActiveTab("history")}
        >
          <History size={16} />
          Stock Movement Audit ({inventoryLogs.length})
        </button>

        <button
          type="button"
          className={`admin-inventory-tab ${
            activeTab === "reports" ? "active" : ""
          }`}
          onClick={() => setActiveTab("reports")}
        >
          <BarChart3 size={16} />
          Inventory Reports
        </button>
      </nav>

      {/* Toolbar */}
      {activeTab !== "reports" && (
        <div className="admin-inventory-toolbar">
          <div className="admin-inventory-search">
            <Search size={16} color="#78716c" />
            <input
              type="search"
              placeholder={
                activeTab === "history"
                  ? "Search by product name, order ID, staff email, or note..."
                  : "Search products by name, category, or product ID..."
              }
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
            />
          </div>

          {activeTab === "catalogue" ? (
            <>
              <select
                className="admin-inventory-select"
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
              >
                <option value="all">All Categories</option>
                <option value="__least_stock__">⚠ Least Stock (At Limit)</option>
                {categoriesList.map((cat) => (
                  <option key={cat} value={cat}>
                    {formatCategoryName(cat, settings.customCategories)}
                  </option>
                ))}
              </select>

              <select
                className="admin-inventory-select"
                value={stockFilter}
                onChange={(event) =>
                  setStockFilter(event.target.value as StockFilter)
                }
              >
                <option value="all">All Stock States</option>
                <option value="tracked">Tracked Only</option>
                <option value="out">Out of Stock Only</option>
                <option value="low">Low Stock Warnings</option>
                <option value="untracked">Untracked Items</option>
              </select>
            </>
          ) : (
            <select
              className="admin-inventory-select"
              value={historyFilter}
              onChange={(event) =>
                setHistoryFilter(event.target.value as HistoryFilter)
              }
            >
              <option value="all">All Movement Types</option>
              <option value="online-sale">Online Order Sales</option>
              <option value="pos-sale">Counter Billing Sales</option>
              <option value="manual-add">Manual Stock Additions</option>
              <option value="manual-adjust">Manual Adjustments</option>
              <option value="damaged">Damaged Write-Offs</option>
              <option value="expired">Expired Write-Offs</option>
              <option value="restock">Restocks</option>
              <option value="initial">Initialized</option>
            </select>
          )}
        </div>
      )}

      {/* TAB 1: STOCK CATALOGUE */}
      {activeTab === "catalogue" && (
        <div className="admin-inventory-table-wrap">
          {isLoading ? (
            <p style={{ padding: "20px", color: "#57534e" }}>
              Loading live inventory...
            </p>
          ) : unifiedRows.length === 0 ? (
            <p style={{ padding: "20px", color: "#57534e" }}>
              No products match the active filter.
            </p>
          ) : (
            <table className="admin-inventory-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Category</th>
                  <th>Stock Level</th>
                  <th>Alert Threshold</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {unifiedRows.map(
                  ({ menuItem, inv, tracked, qty, threshold, status }) => (
                    <tr key={menuItem.id}>
                      <td>
                        <div className="admin-inventory-product-cell">
                          <strong>{menuItem.name}</strong>
                          <small>
                            ID: {menuItem.id} ·{" "}
                            {formatCurrency(menuItem.price)}
                          </small>
                        </div>
                      </td>

                      <td>
                        {formatCategoryName(
                          menuItem.category,
                          settings.customCategories,
                        )}
                      </td>

                      <td>
                        {tracked ? (
                          <strong>
                            {qty} {inv?.unit ?? "pcs"}
                          </strong>
                        ) : (
                          <span style={{ color: "#78716c" }}>Unlimited</span>
                        )}
                      </td>

                      <td>
                        {tracked ? `${threshold} ${inv?.unit ?? "pcs"}` : "—"}
                      </td>

                      <td>
                        {status === "out" && (
                          <span className="inventory-status-pill out">
                            <ArchiveX size={13} /> Out of Stock
                          </span>
                        )}
                        {status === "low" && (
                          <span className="inventory-status-pill low">
                            <AlertTriangle size={13} /> Low Stock
                          </span>
                        )}
                        {status === "healthy" && (
                          <span className="inventory-status-pill healthy">
                            <CheckCircle2 size={13} /> In Stock
                          </span>
                        )}
                        {status === "untracked" && (
                          <span className="inventory-status-pill untracked">
                            Untracked
                          </span>
                        )}
                      </td>

                      <td>
                        <div className="inventory-row-actions">
                          <button
                            type="button"
                            className="inv-btn primary"
                            onClick={() =>
                              openAdjustModal(menuItem, "manual-add")
                            }
                          >
                            <Plus size={14} /> Add Stock
                          </button>

                          <button
                            type="button"
                            className="inv-btn warn"
                            onClick={() =>
                              openAdjustModal(menuItem, "damaged")
                            }
                            disabled={!tracked || (qty ?? 0) <= 0}
                            title="Record damaged, expired, or manual count adjustment"
                          >
                            <SlidersHorizontal size={14} /> Adjust / Loss
                          </button>

                          <button
                            type="button"
                            className="inv-btn"
                            onClick={() => openConfigModal(menuItem)}
                          >
                            <Settings2 size={14} /> Configure
                          </button>
                        </div>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* TAB 2: AUDIT LOGS */}
      {activeTab === "history" && (
        <div className="admin-inventory-table-wrap">
          {logsLoading ? (
            <p style={{ padding: "20px", color: "#57534e" }}>
              Loading movement audit log...
            </p>
          ) : filteredLogs.length === 0 ? (
            <p style={{ padding: "20px", color: "#57534e" }}>
              No stock movement entries found yet.
            </p>
          ) : (
            <table className="admin-inventory-table">
              <thead>
                <tr>
                  <th>Date &amp; Time</th>
                  <th>Product</th>
                  <th>Movement</th>
                  <th>Change</th>
                  <th>Stock Balance</th>
                  <th>Updated By</th>
                  <th>Reference / Notes</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      {new Date(entry.createdAt).toLocaleString()}
                    </td>
                    <td>
                      <div className="admin-inventory-product-cell">
                        <strong>{entry.itemName}</strong>
                        <small>{entry.menuItemId}</small>
                      </div>
                    </td>
                    <td>{formatMovementLabel(entry.movementType)}</td>
                    <td>
                      <span
                        className={
                          entry.delta >= 0
                            ? "inventory-delta-positive"
                            : "inventory-delta-negative"
                        }
                      >
                        {entry.delta >= 0 ? `+${entry.delta}` : entry.delta}
                      </span>
                    </td>
                    <td>
                      {entry.previousStock} → <strong>{entry.newStock}</strong>
                    </td>
                    <td>
                      <div className="admin-inventory-product-cell">
                        <strong>{entry.actorEmail || entry.actorUid}</strong>
                        <small>{entry.actorRole || "system"}</small>
                      </div>
                    </td>
                    <td>
                      {entry.orderId ? <strong>{entry.orderId} · </strong> : null}
                      {entry.notes || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* TAB 3: INVENTORY REPORTS */}
      {activeTab === "reports" && (
        <div className="inventory-reports-grid">
          <div className="inventory-report-card">
            <h3>Reorder Alert List ({reorderNeededRows.length})</h3>
            {reorderNeededRows.length === 0 ? (
              <p style={{ color: "#15803d", fontSize: "0.9rem" }}>
                All tracked products are above their low-stock threshold.
              </p>
            ) : (
              <table className="admin-inventory-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Current</th>
                    <th>Min Alert</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {reorderNeededRows.map(({ menuItem, inv }) => (
                    <tr key={menuItem.id}>
                      <td>{menuItem.name}</td>
                      <td>
                        <strong
                          style={{
                            color:
                              inv.stockQuantity <= 0 ? "#b91c1c" : "#b45309",
                          }}
                        >
                          {inv.stockQuantity} {inv.unit}
                        </strong>
                      </td>
                      <td>
                        {inv.lowStockThreshold} {inv.unit}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="inv-btn primary"
                          onClick={() => openAdjustModal(menuItem, "manual-add")}
                        >
                          Restock
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="inventory-report-card">
            <h3>Stock by Category</h3>
            <table className="admin-inventory-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Tracked / Total</th>
                  <th>Units On Hand</th>
                  <th>Stock Value</th>
                </tr>
              </thead>
              <tbody>
                {categoryBreakdown.map((cat) => (
                  <tr key={cat.category}>
                    <td>
                      {formatCategoryName(
                        cat.category,
                        settings.customCategories,
                      )}
                    </td>
                    <td>
                      {cat.trackedProducts} / {cat.totalProducts}
                    </td>
                    <td>{cat.totalUnits}</td>
                    <td>{formatCurrency(cat.retailValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CONFIGURE TRACKING MODAL */}
      {configItem && (
        <div className="inventory-modal-backdrop" role="dialog" aria-modal="true">
          <form className="inventory-modal" onSubmit={handleSaveConfig}>
            <h2>Configure Inventory: {configItem.name}</h2>

            <div className="inventory-modal-field">
              <label>Product Category *</label>
              <select
                value={configCategory}
                onChange={(event) => {
                  setConfigCategory(event.target.value);
                  if (event.target.value !== CUSTOM_CATEGORY_OPTION) {
                    setConfigCustomCategory("");
                  }
                }}
              >
                {allCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
                <option value={CUSTOM_CATEGORY_OPTION}>
                  + Add New Category...
                </option>
              </select>
              {configCategory === CUSTOM_CATEGORY_OPTION && (
                <input
                  type="text"
                  required
                  style={{ marginTop: "6px" }}
                  placeholder="Enter new category name (e.g., Dry Fruits, Beverages)"
                  value={configCustomCategory}
                  onChange={(event) => setConfigCustomCategory(event.target.value)}
                />
              )}
            </div>

            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={configTrack}
                onChange={(event) => setConfigTrack(event.target.checked)}
              />
              Enable live stock deduction (Online Orders &amp; Billing)
            </label>

            <div className="inventory-modal-grid">
              <div className="inventory-modal-field">
                <label>Current Stock Quantity</label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={configStockQty}
                  onChange={(event) => setConfigStockQty(event.target.value)}
                  required
                />
              </div>

              <div className="inventory-modal-field">
                <label>Low-Stock Warning Level</label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={configThreshold}
                  onChange={(event) => setConfigThreshold(event.target.value)}
                  required
                />
              </div>
            </div>

            <div className="inventory-modal-grid">
              <div className="inventory-modal-field">
                <label>Unit</label>
                <select
                  value={configUnit}
                  onChange={(event) =>
                    setConfigUnit(event.target.value as InventoryUnit)
                  }
                >
                  {UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
              </div>

              <div className="inventory-modal-field">
                <label>Unit Cost Price (Optional ₹)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Optional cost"
                  value={configCostPrice}
                  onChange={(event) => setConfigCostPrice(event.target.value)}
                />
              </div>
            </div>

            <div className="inventory-modal-field">
              <label>Audit Note (Optional)</label>
              <input
                type="text"
                placeholder="e.g., Opening bakery counter batch"
                value={configNotes}
                onChange={(event) => setConfigNotes(event.target.value)}
              />
            </div>

            {configError && (
              <div className="inventory-modal-error" role="alert">
                {configError}
              </div>
            )}

            <div className="inventory-modal-footer">
              <button
                type="button"
                className="inv-btn"
                onClick={() => setConfigItem(null)}
                disabled={configSaving}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inv-btn primary"
                disabled={configSaving}
              >
                {configSaving ? "Saving..." : "Save Configuration"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADD NEW PRODUCT + CUSTOM CATEGORY MODAL */}
      {addModalOpen && (
        <div className="inventory-modal-backdrop" role="dialog" aria-modal="true">
          <form className="inventory-modal" onSubmit={handleSaveNewProduct}>
            <h2>Add New Product &amp; Category</h2>

            <div className="inventory-modal-grid">
              <div className="inventory-modal-field">
                <label>Product Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Badam Milk Bottle"
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                />
              </div>

              <div className="inventory-modal-field">
                <label>Selling Price (₹) *</label>
                <input
                  type="number"
                  required
                  min={0}
                  step="0.01"
                  placeholder="0.00"
                  value={newPrice}
                  onChange={(event) => setNewPrice(event.target.value)}
                />
              </div>
            </div>

            <div className="inventory-modal-grid">
              <div className="inventory-modal-field">
                <label>Category *</label>
                <select
                  value={newCategory}
                  onChange={(event) => {
                    setNewCategory(event.target.value);
                    if (event.target.value !== CUSTOM_CATEGORY_OPTION) {
                      setNewCustomCategory("");
                    }
                  }}
                >
                  {allCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                  <option value={CUSTOM_CATEGORY_OPTION}>
                    + Add New Category...
                  </option>
                </select>
                {newCategory === CUSTOM_CATEGORY_OPTION && (
                  <input
                    type="text"
                    required
                    style={{ marginTop: "6px" }}
                    placeholder="Enter new category (e.g., Juices, Packing Boxes)"
                    value={newCustomCategory}
                    onChange={(event) => setNewCustomCategory(event.target.value)}
                  />
                )}
              </div>

              {supportsFoodTypeCategory(
                newCategory === CUSTOM_CATEGORY_OPTION
                  ? normalizeCategorySlug(newCustomCategory)
                  : newCategory,
              ) && (
                <div className="inventory-modal-field">
                  <label>Food Type</label>
                  <select
                    value={newFoodType}
                    onChange={(event) =>
                      setNewFoodType(event.target.value as FoodType)
                    }
                  >
                    <option value="veg">Veg</option>
                    <option value="non-veg">Non-Veg</option>
                  </select>
                </div>
              )}
            </div>

            <div className="inventory-modal-grid">
              <div className="inventory-modal-field">
                <label>Initial Stock Quantity *</label>
                <input
                  type="number"
                  required
                  min={0}
                  step={1}
                  value={newStockQty}
                  onChange={(event) => setNewStockQty(event.target.value)}
                />
              </div>

              <div className="inventory-modal-field">
                <label>Low-Stock Warning Level *</label>
                <input
                  type="number"
                  required
                  min={0}
                  step={1}
                  value={newThreshold}
                  onChange={(event) => setNewThreshold(event.target.value)}
                />
              </div>
            </div>

            <div className="inventory-modal-grid">
              <div className="inventory-modal-field">
                <label>Unit</label>
                <select
                  value={newUnit}
                  onChange={(event) =>
                    setNewUnit(event.target.value as InventoryUnit)
                  }
                >
                  {UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
              </div>

              <div className="inventory-modal-field">
                <label>Unit Cost Price (Optional ₹)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Optional cost"
                  value={newCostPrice}
                  onChange={(event) => setNewCostPrice(event.target.value)}
                />
              </div>
            </div>

            {addError && (
              <div className="inventory-modal-error" role="alert">
                {addError}
              </div>
            )}

            <div className="inventory-modal-footer">
              <button
                type="button"
                className="inv-btn"
                onClick={() => setAddModalOpen(false)}
                disabled={addSaving}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inv-btn primary"
                disabled={addSaving}
              >
                {addSaving ? "Adding..." : "Save New Product"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADJUST / ADD / DAMAGED / EXPIRED MODAL */}
      {adjustItem && (
        <div className="inventory-modal-backdrop" role="dialog" aria-modal="true">
          <form className="inventory-modal" onSubmit={handleSaveAdjustment}>
            <h2>Stock Movement: {adjustItem.name}</h2>

            <p style={{ margin: 0, fontSize: "0.88rem", color: "#57534e" }}>
              Current Stock:{" "}
              <strong>
                {currentAdjustStock} {currentAdjustInv?.unit ?? "pcs"}
              </strong>
              {!currentAdjustInv?.trackInventory &&
                " (Untracked until saved — saving will enable tracking)"}
            </p>

            <div className="inventory-modal-field">
              <label>Movement Type</label>
              <select
                value={adjustMode}
                onChange={(event) =>
                  setAdjustMode(event.target.value as AdjustMode)
                }
              >
                <option value="manual-add">Manual Stock Addition (+)</option>
                <option value="restock">Purchase / Kitchen Restock (+)</option>
                <option value="manual-adjust">
                  Exact Stock Correction (Set New Count)
                </option>
                <option value="damaged">Damaged Product Write-Off (-)</option>
                <option value="expired">Expired Product Write-Off (-)</option>
              </select>
            </div>

            <div className="inventory-modal-field">
              <label>
                {adjustMode === "manual-adjust"
                  ? "New Exact Stock Count"
                  : adjustMode === "damaged" || adjustMode === "expired"
                    ? "Quantity to Write Off"
                    : "Quantity to Add"}
              </label>
              <input
                type="number"
                min={adjustMode === "manual-adjust" ? 0 : 1}
                step={1}
                value={adjustQtyInput}
                onChange={(event) => setAdjustQtyInput(event.target.value)}
                required
              />
              {previewNextStock !== null && (
                <small
                  style={{
                    color: previewNextStock < 0 ? "#b91c1c" : "#57534e",
                    fontWeight: 600,
                  }}
                >
                  Resulting balance: {previewNextStock}{" "}
                  {currentAdjustInv?.unit ?? "pcs"}
                  {previewNextStock < 0 ? " (Negative stock blocked)" : ""}
                </small>
              )}
            </div>

            <div className="inventory-modal-field">
              <label>
                Reason / Audit Note
                {adjustMode === "damaged" || adjustMode === "expired"
                  ? " (Required)"
                  : " (Optional)"}
              </label>
              <textarea
                rows={2}
                placeholder="e.g., Fresh batch baked, dropped tray, past shelf date..."
                value={adjustNotes}
                onChange={(event) => setAdjustNotes(event.target.value)}
              />
            </div>

            {adjustError && (
              <div className="inventory-modal-error" role="alert">
                {adjustError}
              </div>
            )}

            <div className="inventory-modal-footer">
              <button
                type="button"
                className="inv-btn"
                onClick={() => setAdjustItem(null)}
                disabled={adjustSaving}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inv-btn primary"
                disabled={
                  adjustSaving ||
                  previewNextStock === null ||
                  previewNextStock < 0
                }
              >
                {adjustSaving ? "Applying..." : "Confirm Stock Update"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
