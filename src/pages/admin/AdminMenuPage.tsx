import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useMenu } from "../../context/MenuContext";
import { useInventory } from "../../context/InventoryContext";
import { useSettings } from "../../context/SettingsContext";
import {
  formatCategoryName,
  formatSubCategoryName,
  getAllMenuCategories,
  getSubCategoriesForCategory,
  inferSubCategory,
} from "../../data/categories";
import { resolveMenuItemImage } from "../../utils/menuImages";

import type {
  MenuCategory,
} from "../../types/Menu";

// ============================================================
// SMART CAFE - ADMIN MENU MANAGEMENT
// ============================================================
//
// Phase 16.3
//
// Admin menu dashboard.
//
// FEATURES:
// - View all menu items
// - Search menu items
// - Filter by category
// - Filter by availability
// - Show price
// - Show Veg / Non-Veg
// - Show preparation time
// - Enable / disable items
// - Edit items
// - Delete items
// - Navigate to Add Menu Item
//
// MenuContext remains the single source of truth.
//
// Admin Page
//      ↓
// useMenu()
//      ↓
// MenuContext
//      ↓
// menuItems
//
// ============================================================

type AvailabilityFilter =
  | "all"
  | "available"
  | "unavailable";

type CategoryFilter =
  | "all"
  | "__todays_special__"
  | "__least_stock__"
  | MenuCategory;

// ============================================================
// ADMIN MENU PAGE
// ============================================================

export default function AdminMenuPage() {
  // ----------------------------------------------------------
  // NAVIGATION
  // ----------------------------------------------------------

  const navigate = useNavigate();

  // ----------------------------------------------------------
  // MENU & SETTINGS CONTEXT
  // ----------------------------------------------------------

  const {
    menuItems,
    updateMenuItem,
    toggleMenuItemAvailability,
    toggleTodaysSpecial,
    deleteMenuItem,
    makeAllMenuItemsAvailable,
  } = useMenu();
  const { getInventoryForItem } = useInventory();
  const { settings, updateSettings } = useSettings();

  const [isMakingAllAvailable, setIsMakingAllAvailable] = useState(false);

  // Admin category manager state
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryIcon, setNewCategoryIcon] = useState("🍽️");
  const [newCategoryDesc, setNewCategoryDesc] = useState("");
  const [isSavingCategory, setIsSavingCategory] = useState(false);

  const allCategories = useMemo(
    () => getAllMenuCategories(settings.customCategories, menuItems),
    [settings.customCategories, menuItems],
  );

  // ----------------------------------------------------------
  // FILTER STATE
  // ----------------------------------------------------------

  const [searchTerm, setSearchTerm] =
    useState("");

  const [categoryFilter, setCategoryFilter] =
    useState<CategoryFilter>("all");

  const [subCategoryFilter, setSubCategoryFilter] =
    useState<string>("all");

  const [
    availabilityFilter,
    setAvailabilityFilter,
  ] =
    useState<AvailabilityFilter>("all");

  // ==========================================================
  // SUMMARY VALUES
  // ==========================================================

  const availableCount = menuItems.filter(
    (item) => item.isAvailable,
  ).length;

  const unavailableCount =
    menuItems.length - availableCount;

  // ==========================================================
  // FILTERED MENU
  // ==========================================================

  const todaysSpecialItems = useMemo(
    () =>
      menuItems.filter(
        (item) =>
          item.isTodaysSpecial === true || item.category === "specials",
      ),
    [menuItems],
  );

  const filteredMenuItems =
    useMemo(() => {
      const normalizedSearch =
        searchTerm
          .trim()
          .toLowerCase();

      return menuItems.filter(
        (item) => {
          // --------------------------------------------------
          // SEARCH
          // --------------------------------------------------

          const matchesSearch =
            !normalizedSearch ||
            item.name
              .toLowerCase()
              .includes(
                normalizedSearch,
              ) ||
            item.description
              ?.toLowerCase()
              .includes(
                normalizedSearch,
              ) ||
            item.tags?.some((tag) =>
              tag
                .toLowerCase()
                .includes(
                  normalizedSearch,
                ),
            );

          if (!matchesSearch) {
            return false;
          }

          // --------------------------------------------------
          // CATEGORY
          // --------------------------------------------------

          const inv = getInventoryForItem(item.id);
          const isLeastStock = Boolean(
            inv?.trackInventory && inv.stockQuantity <= inv.lowStockThreshold,
          );

          const matchesCategory =
            categoryFilter === "all"
              ? true
              : categoryFilter === "__todays_special__"
                ? item.isTodaysSpecial === true ||
                  item.category === "specials"
                : categoryFilter === "__least_stock__"
                  ? isLeastStock
                  : item.category === categoryFilter;

          if (!matchesCategory) {
            return false;
          }

          if (
            categoryFilter !== "all" &&
            categoryFilter !== "__todays_special__" &&
            categoryFilter !== "__least_stock__" &&
            subCategoryFilter !== "all" &&
            inferSubCategory(item) !== subCategoryFilter
          ) {
            return false;
          }

          // --------------------------------------------------
          // AVAILABILITY
          // --------------------------------------------------

          const matchesAvailability =
            availabilityFilter ===
              "all" ||
            (availabilityFilter ===
              "available" &&
              item.isAvailable) ||
            (availabilityFilter ===
              "unavailable" &&
              !item.isAvailable);

          return matchesAvailability;
        },
      );
    }, [
      menuItems,
      getInventoryForItem,
      searchTerm,
      categoryFilter,
      subCategoryFilter,
      availabilityFilter,
    ]);

  // ==========================================================
  // DELETE HANDLER
  // ==========================================================

  // ==========================================================
// DELETE HANDLER
// ==========================================================
//
// Deleting is permanent from the current menu data.
// Therefore we ask for confirmation before calling
// deleteMenuItem().
//
// This is an important UI safety pattern:
// User clicks Delete
//       ↓
// Confirmation appears
//       ↓
// Cancel → nothing changes
//       ↓
// OK → MenuContext deletes the item
//
// ==========================================================

const handleDelete = async (
  id: string,
  name: string,
) => {
  const confirmed = window.confirm(
    `Delete "${name}" permanently?\n\n` +
      "This menu item will be removed from the admin menu " +
      "and cannot be restored automatically.\n\n" +
      "Click OK to delete or Cancel to keep it.",
  );

  if (!confirmed) {
    return;
  }

  try {
    await deleteMenuItem(id);
  } catch (error) {
    console.error("Failed to delete menu item:", error);

    window.alert(
      error instanceof Error
        ? error.message
        : "Unable to delete menu item. Please try again.",
    );
  }
};

// ==========================================================
// MAKE ALL MENU ITEMS AVAILABLE
// ==========================================================

const handleMakeAllAvailable = async () => {
  if (isMakingAllAvailable) return;

  setIsMakingAllAvailable(true);
  try {
    const updatedCount = await makeAllMenuItemsAvailable();
    window.alert(
      updatedCount > 0
        ? `${updatedCount} menu item(s) marked as Available.`
        : "All menu items are already Available.",
    );
  } catch (error) {
    console.error("Failed to mark all menu items available:", error);
    window.alert(
      error instanceof Error
        ? error.message
        : "Unable to update menu availability. Please try again.",
    );
  } finally {
    setIsMakingAllAvailable(false);
  }
};

const handleAddCategory = async () => {
  const name = newCategoryName.trim();
  if (!name) {
    window.alert("Please enter a category name.");
    return;
  }

  const id = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (!id) {
    window.alert("Please enter a valid category name.");
    return;
  }

  if (allCategories.some((cat) => cat.id === id)) {
    window.alert(`Category "${name}" already exists.`);
    return;
  }

  setIsSavingCategory(true);
  try {
    const nextCustom = [
      ...(settings.customCategories ?? []),
      {
        id,
        name,
        icon: newCategoryIcon.trim() || "🍽️",
        description: newCategoryDesc.trim(),
      },
    ];
    const saved = await updateSettings({ customCategories: nextCustom });
    if (!saved) {
      throw new Error("Could not save new category.");
    }
    setNewCategoryName("");
    setNewCategoryIcon("🍽️");
    setNewCategoryDesc("");
  } catch (error) {
    window.alert(
      error instanceof Error
        ? error.message
        : "Unable to save category.",
    );
  } finally {
    setIsSavingCategory(false);
  }
};

const handleRemoveCustomCategory = async (categoryId: string) => {
  const inUse = menuItems.some((item) => item.category === categoryId);
  if (inUse) {
    window.alert(
      "Cannot delete this category while menu items are still assigned to it.",
    );
    return;
  }

  const nextCustom = (settings.customCategories ?? []).filter(
    (cat) => cat.id !== categoryId,
  );
  await updateSettings({ customCategories: nextCustom });
};

const disabledCategoriesSet = useMemo(
  () =>
    new Set(
      (settings.disabledCategories ?? []).map((c) => c.trim().toLowerCase()),
    ),
  [settings.disabledCategories],
);

const handleToggleCategoryEnabled = async (
  categoryId: string,
  enable: boolean,
) => {
  setIsSavingCategory(true);
  try {
    const normalized = categoryId.trim().toLowerCase();
    const currentDisabled = (settings.disabledCategories ?? []).map((c) =>
      c.trim().toLowerCase(),
    );
    const nextDisabled = enable
      ? currentDisabled.filter((c) => c !== normalized)
      : Array.from(new Set([...currentDisabled, normalized]));

    await updateSettings({ disabledCategories: nextDisabled });

    for (const item of menuItems) {
      if (item.category.toLowerCase() === normalized && item.isAvailable !== enable) {
        await updateMenuItem(item.id, { isAvailable: enable });
      }
    }
  } catch (error) {
    window.alert(
      error instanceof Error
        ? error.message
        : "Unable to update category availability.",
    );
  } finally {
    setIsSavingCategory(false);
  }
};

  // ==========================================================
  // PAGE
  // ==========================================================

  return (
    <section
      style={{
        padding: "24px",
        maxWidth: "1280px",
        margin: "0 auto",
      }}
    >
      {/* ====================================================
          PAGE HEADER
      ==================================================== */}

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "16px",
          marginBottom: "24px",
          flexWrap: "wrap",
        }}
      >
        <div>
          <p
            style={{
              margin: 0,
              fontSize: "13px",
              fontWeight: 700,
              letterSpacing: "0.08em",
              opacity: 0.65,
            }}
          >
            ADMIN MENU
          </p>

          <h1
            style={{
              margin:
                "6px 0 0",
            }}
          >
            Menu Management
          </h1>

          <p
            style={{
              margin:
                "8px 0 0",
              opacity: 0.7,
            }}
          >
            Manage restaurant menu
            items without editing
            code.
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => navigate("/admin/menu/add")}
            style={{
              padding: "12px 18px",
              border: "none",
              borderRadius: "8px",
              cursor: "pointer",
              fontWeight: 700,
              background: "#6b1028",
              color: "#fff",
            }}
          >
            + Add Menu Item
          </button>

          <button
            type="button"
            onClick={() => setShowCategoryManager((prev) => !prev)}
            style={{
              padding: "12px 18px",
              border: "1px solid #d97706",
              borderRadius: "8px",
              cursor: "pointer",
              fontWeight: 700,
              background: showCategoryManager ? "#fef3c7" : "#fff",
              color: "#92400e",
            }}
          >
            {showCategoryManager ? "Close Categories" : "+ Manage Categories"}
          </button>

          <button
            type="button"
            onClick={() => setCategoryFilter("__todays_special__")}
            style={{
              padding: "12px 18px",
              border: "1px solid #b45309",
              borderRadius: "8px",
              cursor: "pointer",
              fontWeight: 700,
              background:
                categoryFilter === "__todays_special__" ? "#fef3c7" : "#fff",
              color: "#92400e",
            }}
          >
            ★ Today&apos;s Special ({todaysSpecialItems.length})
          </button>

          <button
            type="button"
            onClick={() => setCategoryFilter("__least_stock__")}
            style={{
              padding: "12px 18px",
              border: "1px solid #dc2626",
              borderRadius: "8px",
              cursor: "pointer",
              fontWeight: 700,
              background:
                categoryFilter === "__least_stock__" ? "#fee2e2" : "#fff",
              color: "#b91c1c",
            }}
          >
            ⚠ Least Stock (
            {
              menuItems.filter((item) => {
                const inv = getInventoryForItem(item.id);
                return Boolean(
                  inv?.trackInventory && inv.stockQuantity <= inv.lowStockThreshold,
                );
              }).length
            }
            )
          </button>

          <button
            type="button"
            onClick={() => void handleMakeAllAvailable()}
            disabled={isMakingAllAvailable || unavailableCount === 0}
            style={{
              padding: "12px 18px",
              border: "1px solid #16a34a",
              borderRadius: "8px",
              cursor:
                isMakingAllAvailable || unavailableCount === 0
                  ? "not-allowed"
                  : "pointer",
              fontWeight: 700,
              background: unavailableCount === 0 ? "#f0fdf4" : "#16a34a",
              color: unavailableCount === 0 ? "#166534" : "#fff",
              opacity: isMakingAllAvailable ? 0.65 : 1,
            }}
          >
            {isMakingAllAvailable
              ? "Updating..."
              : unavailableCount === 0
                ? "✓ All Items Available"
                : `✓ Make All Available (${unavailableCount})`}
          </button>
        </div>
      </div>

      {/* CATEGORY MANAGER PANEL */}
      {showCategoryManager && (
        <div
          style={{
            marginBottom: "22px",
            padding: "18px",
            border: "1px solid rgba(217, 119, 6, 0.35)",
            borderRadius: "12px",
            background: "#fffbeb",
          }}
        >
          <h2 style={{ margin: "0 0 8px", fontSize: "18px" }}>
            Manage Menu Categories ({allCategories.length})
          </h2>
          <p style={{ margin: "0 0 14px", fontSize: "13px", opacity: 0.78 }}>
            Add new categories cleanly; they appear immediately on customer Menu
            filters and Add/Edit Menu Item forms.
          </p>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "10px",
              marginBottom: "14px",
            }}
          >
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="Category name (e.g. Bakery Cakes)"
              style={{
                flex: "1 1 220px",
                padding: "10px 12px",
                borderRadius: "8px",
                border: "1px solid #ccc",
              }}
            />
            <input
              type="text"
              value={newCategoryIcon}
              onChange={(e) => setNewCategoryIcon(e.target.value)}
              placeholder="Emoji"
              style={{
                width: "80px",
                padding: "10px 12px",
                borderRadius: "8px",
                border: "1px solid #ccc",
                textAlign: "center",
              }}
            />
            <input
              type="text"
              value={newCategoryDesc}
              onChange={(e) => setNewCategoryDesc(e.target.value)}
              placeholder="Short description (optional)"
              style={{
                flex: "1 1 240px",
                padding: "10px 12px",
                borderRadius: "8px",
                border: "1px solid #ccc",
              }}
            />
            <button
              type="button"
              onClick={handleAddCategory}
              disabled={isSavingCategory}
              style={{
                padding: "10px 16px",
                borderRadius: "8px",
                border: "none",
                background: "#92400e",
                color: "#fff",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {isSavingCategory ? "Saving..." : "Save Category"}
            </button>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            {allCategories.map((cat) => {
              const isCustom = (settings.customCategories ?? []).some(
                (c) => c.id === cat.id,
              );
              const isDisabled = disabledCategoriesSet.has(cat.id.toLowerCase());
              return (
                <span
                  key={cat.id}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "5px 10px",
                    borderRadius: "999px",
                    border: isDisabled
                      ? "1px solid rgba(185, 28, 28, 0.35)"
                      : "1px solid rgba(22, 163, 74, 0.35)",
                    background: isDisabled ? "#fef2f2" : "#ffffff",
                    fontSize: "13px",
                    fontWeight: 600,
                  }}
                >
                  {cat.icon} {cat.name}
                  <button
                    type="button"
                    disabled={isSavingCategory}
                    onClick={() =>
                      void handleToggleCategoryEnabled(cat.id, isDisabled)
                    }
                    style={{
                      border: "none",
                      borderRadius: "999px",
                      padding: "2px 8px",
                      fontSize: "11px",
                      fontWeight: 700,
                      cursor: "pointer",
                      background: isDisabled ? "#16a34a" : "#dc2626",
                      color: "#fff",
                    }}
                  >
                    {isDisabled ? "Enable" : "Disable"}
                  </button>
                  {isCustom && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveCustomCategory(cat.id)}
                      title="Delete custom category"
                      style={{
                        border: "none",
                        background: "transparent",
                        color: "#b91c1c",
                        cursor: "pointer",
                        fontWeight: 700,
                      }}
                    >
                      ×
                    </button>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* ====================================================
          SUMMARY CARDS
      ==================================================== */}

      <div
        style={{
          display: "grid",
          gridTemplateColumns:
            "repeat(auto-fit, minmax(170px, 1fr))",
          gap: "14px",
          marginBottom: "24px",
        }}
      >
        {/* TOTAL */}

        <div
          style={{
            padding: "18px",
            border:
              "1px solid #ddd",
            borderRadius:
              "10px",
          }}
        >
          <p
            style={{
              margin: 0,
              opacity: 0.65,
            }}
          >
            Total Items
          </p>

          <h2
            style={{
              margin:
                "6px 0 0",
            }}
          >
            {menuItems.length}
          </h2>
        </div>

        {/* AVAILABLE */}

        <div
          style={{
            padding: "18px",
            border:
              "1px solid #ddd",
            borderRadius:
              "10px",
          }}
        >
          <p
            style={{
              margin: 0,
              opacity: 0.65,
            }}
          >
            Available
          </p>

          <h2
            style={{
              margin:
                "6px 0 0",
            }}
          >
            {availableCount}
          </h2>
        </div>

        {/* UNAVAILABLE */}

        <div
          style={{
            padding: "18px",
            border:
              "1px solid #ddd",
            borderRadius:
              "10px",
          }}
        >
          <p
            style={{
              margin: 0,
              opacity: 0.65,
            }}
          >
            Unavailable
          </p>

          <h2
            style={{
              margin:
                "6px 0 0",
            }}
          >
            {unavailableCount}
          </h2>
        </div>

        {/* TODAY'S SPECIAL */}

        <div
          style={{
            padding: "18px",
            border: "1px solid #d97706",
            borderRadius: "10px",
            background: "#fffbeb",
          }}
        >
          <p
            style={{
              margin: 0,
              color: "#92400e",
              fontWeight: 600,
            }}
          >
            ★ Today&apos;s Special
          </p>

          <h2
            style={{
              margin: "6px 0 0",
              color: "#92400e",
            }}
          >
            {todaysSpecialItems.length}
          </h2>
        </div>

        {/* CATEGORIES */}

        <div
          style={{
            padding: "18px",
            border: "1px solid #ddd",
            borderRadius: "10px",
          }}
        >
          <p
            style={{
              margin: 0,
              opacity: 0.65,
            }}
          >
            Categories
          </p>

          <h2
            style={{
              margin: "6px 0 0",
            }}
          >
            {allCategories.length}
          </h2>
        </div>
      </div>

      {/* ====================================================
          FILTER BAR
      ==================================================== */}

      <div
        style={{
          display: "grid",
          gridTemplateColumns:
            "minmax(220px, 2fr) minmax(160px, 1fr) minmax(160px, 1fr)",
          gap: "12px",
          marginBottom: "24px",
        }}
      >
        {/* SEARCH */}

        <input
          type="search"
          value={searchTerm}
          onChange={(event) =>
            setSearchTerm(
              event.target.value,
            )
          }
          placeholder="Search menu items..."
          style={{
            width: "100%",
            boxSizing: "border-box",
            padding:
              "12px 14px",
            border:
              "1px solid #ccc",
            borderRadius:
              "8px",
            fontSize: "14px",
          }}
        />

        {/* CATEGORY */}

        <select
          value={categoryFilter}
          onChange={(event) => {
            setCategoryFilter(
              event.target
                .value as CategoryFilter,
            );
            setSubCategoryFilter("all");
          }}
          style={{
            width: "100%",
            padding:
              "12px 14px",
            border:
              "1px solid #ccc",
            borderRadius:
              "8px",
            fontSize: "14px",
            background:
              "#fff",
          }}
        >
          <option value="all">All Categories</option>
          <option value="__todays_special__">★ Today&apos;s Special Only</option>
          <option value="__least_stock__">⚠ Least Stock (At Limit)</option>
          {allCategories.map(
            (cat) => (
              <option
                key={cat.id}
                value={cat.id}
              >
                {cat.icon} {cat.name}
              </option>
            ),
          )}
        </select>

        {categoryFilter !== "all" &&
          categoryFilter !== "__todays_special__" &&
          categoryFilter !== "__least_stock__" && (
            <select
              value={subCategoryFilter}
              onChange={(event) => setSubCategoryFilter(event.target.value)}
              style={{
                width: "100%",
                padding: "12px 14px",
                border: "1px solid #ccc",
                borderRadius: "8px",
                fontSize: "14px",
                background: "#fff",
              }}
            >
              <option value="all">All Subcategories</option>
              {getSubCategoriesForCategory(categoryFilter, menuItems, true).map(
                (sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.name}
                  </option>
                ),
              )}
            </select>
          )}

        {/* AVAILABILITY */}

        <select
          value={
            availabilityFilter
          }
          onChange={(event) =>
            setAvailabilityFilter(
              event.target
                .value as AvailabilityFilter,
            )
          }
          style={{
            width: "100%",
            padding:
              "12px 14px",
            border:
              "1px solid #ccc",
            borderRadius:
              "8px",
            fontSize: "14px",
            background:
              "#fff",
          }}
        >
          <option value="all">
            All Availability
          </option>

          <option value="available">
            Available
          </option>

          <option value="unavailable">
            Unavailable
          </option>
        </select>
      </div>

      {/* ====================================================
          RESULT COUNT
      ==================================================== */}

      <p
        style={{
          margin:
            "0 0 14px",
          fontSize: "14px",
          opacity: 0.65,
        }}
      >
        Showing{" "}
        {filteredMenuItems.length}{" "}
        of {menuItems.length} menu
        items
      </p>

      {/* ====================================================
          EMPTY STATE
      ==================================================== */}

      {menuItems.length === 0 ? (
        <div
          style={{
            padding:
              "40px 20px",
            textAlign: "center",
            border:
              "1px dashed #ccc",
            borderRadius:
              "10px",
          }}
        >
          <h2>
            No menu items found
          </h2>

          <p>
            Add your first menu
            item to start managing
            the restaurant menu.
          </p>

          <button
            type="button"
            onClick={() =>
              navigate(
                "/admin/menu/add",
              )
            }
            style={{
              padding:
                "12px 18px",
              marginTop: "12px",
              cursor: "pointer",
              fontWeight: 700,
            }}
          >
            + Add First Menu Item
          </button>
        </div>
      ) : filteredMenuItems.length ===
        0 ? (
        <div
          style={{
            padding:
              "40px 20px",
            textAlign: "center",
            border:
              "1px dashed #ccc",
            borderRadius:
              "10px",
          }}
        >
          <h2>
            No matching items
          </h2>

          <p>
            Try changing your
            search or filters.
          </p>
        </div>
      ) : (
        /* ==================================================
           MENU CARDS
        ================================================== */

        <div
          style={{
            display: "grid",
            gridTemplateColumns:
              "repeat(auto-fit, minmax(280px, 1fr))",
            gap: "20px",
          }}
        >
          {filteredMenuItems.map(
            (item) => (
              <article
                key={item.id}
                style={{
                  border:
                    "1px solid #ddd",
                  borderRadius:
                    "12px",
                  overflow:
                    "hidden",
                  background:
                    "#fff",
                }}
              >
                {/* ==========================================
                    IMAGE
                ========================================== */}

                <img
                  src={resolveMenuItemImage(item)}
                  alt={item.name}
                  loading="lazy"
                  style={{
                    width: "100%",
                    height: "180px",
                    objectFit: "cover",
                    display: "block",
                  }}
                />

                {/* ==========================================
                    INFORMATION
                ========================================== */}

                <div
                  style={{
                    padding: "18px",
                  }}
                >
                  {/* CATEGORY & SPECIAL BADGE */}

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "8px",
                      flexWrap: "wrap",
                    }}
                  >
                    <p
                      style={{
                        margin: 0,
                        fontSize: "12px",
                        fontWeight: 700,
                        textTransform: "uppercase",
                        letterSpacing: "0.06em",
                        opacity: 0.6,
                      }}
                    >
                      {formatCategoryName(
                        item.category,
                        settings.customCategories,
                      )}
                      {inferSubCategory(item)
                        ? ` • ${formatSubCategoryName(inferSubCategory(item))}`
                        : ""}
                    </p>

                    {(item.isTodaysSpecial || item.category === "specials") && (
                      <span
                        style={{
                          padding: "3px 9px",
                          borderRadius: "999px",
                          background: "#fef3c7",
                          color: "#92400e",
                          fontSize: "11px",
                          fontWeight: 800,
                        }}
                      >
                        ★ Today&apos;s Special
                      </span>
                    )}
                  </div>

                  {/* NAME */}

                  <h2
                    style={{
                      margin:
                        "6px 0",
                      fontSize:
                        "20px",
                    }}
                  >
                    {item.name}
                  </h2>

                  {/* FOOD TYPE */}

                  {item.foodType && (
                    <p
                      style={{
                        margin:
                          "6px 0",
                        fontSize:
                          "13px",
                        fontWeight:
                          600,
                      }}
                    >
                      {item.foodType ===
                      "veg"
                        ? "🟢 Veg"
                        : "🔴 Non-Veg"}
                    </p>
                  )}

                  {/* DESCRIPTION */}

                  <p
                    style={{
                      margin:
                        "8px 0",
                      opacity:
                        0.75,
                    }}
                  >
                    {item.description ||
                      "No description available."}
                  </p>

                  {/* PRICE */}

                  <p
                    style={{
                      margin:
                        "12px 0 4px",
                      fontSize:
                        "20px",
                      fontWeight:
                        700,
                    }}
                  >
                    ₹{item.price}
                  </p>

                  {/* ORIGINAL PRICE */}

                  {item.originalPrice !==
                    undefined && (
                    <p
                      style={{
                        margin:
                          "4px 0",
                        fontSize:
                          "14px",
                        textDecoration:
                          "line-through",
                        opacity:
                          0.6,
                      }}
                    >
                      Original: ₹
                      {
                        item.originalPrice
                      }
                    </p>
                  )}

                  {/* PREPARATION TIME */}

                  {item.preparationTime !==
                    undefined && (
                    <p
                      style={{
                        margin:
                          "4px 0",
                        fontSize:
                          "14px",
                        opacity:
                          0.7,
                      }}
                    >
                      Preparation:{" "}
                      {
                        item.preparationTime
                      }{" "}
                      minutes
                    </p>
                  )}

                  {/* AVAILABILITY */}

                  <p
                    style={{
                      margin:
                        "10px 0",
                      fontWeight:
                        600,
                    }}
                  >
                    Status:{" "}
                    {item.isAvailable
                      ? "Available"
                      : "Unavailable"}
                  </p>

                  {/* TAGS */}

                  {item.tags &&
                    item.tags.length >
                      0 && (
                      <div
                        style={{
                          display:
                            "flex",
                          flexWrap:
                            "wrap",
                          gap: "6px",
                          marginTop:
                            "10px",
                        }}
                      >
                        {item.tags.map(
                          (tag) => (
                            <span
                              key={
                                tag
                              }
                              style={{
                                padding:
                                  "4px 8px",
                                borderRadius:
                                  "999px",
                                background:
                                  "#f1f1f1",
                                fontSize:
                                  "12px",
                              }}
                            >
                              {tag}
                            </span>
                          ),
                        )}
                      </div>
                    )}

                  {/* ========================================
                      ACTIONS
                  ======================================== */}

                  <div
                    style={{
                      display:
                        "flex",
                      gap: "8px",
                      flexWrap:
                        "wrap",
                      marginTop:
                        "16px",
                    }}
                  >
                    {/* EDIT */}

                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          `/admin/menu/edit/${item.id}`,
                        )
                      }
                    >
                      Edit
                    </button>

                    {/* ENABLE / DISABLE */}

                    <button
                      type="button"
                     onClick={async () => {
  try {
    await toggleMenuItemAvailability(item.id);
  } catch (error) {
    console.error("Failed to update menu availability:", error);

    window.alert(
      error instanceof Error
        ? error.message
        : "Unable to update availability. Please try again.",
    );
  }
}}
                      
                    >
                      {item.isAvailable
                        ? "Disable"
                        : "Enable"}
                    </button>

                    {/* TODAY'S SPECIAL TOGGLE */}

                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await toggleTodaysSpecial(item.id);
                        } catch (error) {
                          window.alert(
                            error instanceof Error
                              ? error.message
                              : "Unable to update Today's Special.",
                          );
                        }
                      }}
                      style={{
                        background: item.isTodaysSpecial
                          ? "#fef3c7"
                          : "#fff",
                        color: item.isTodaysSpecial ? "#92400e" : "#374151",
                        border: "1px solid #d97706",
                        borderRadius: "6px",
                        padding: "6px 10px",
                        cursor: "pointer",
                        fontWeight: 700,
                      }}
                    >
                      {item.isTodaysSpecial
                        ? "★ Today's Special"
                        : "☆ Set Today's Special"}
                    </button>

                    {/* DELETE */}

                    <button
                      type="button"
                      onClick={() =>
                        handleDelete(
                          item.id,
                          item.name,
                        )
                      }
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            ),
          )}
        </div>
      )}
    </section>
  );
}