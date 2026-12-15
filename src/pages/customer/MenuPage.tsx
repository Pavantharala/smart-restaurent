// SMART CAFE - CUSTOMER MENU PAGE
// PHASE 31.3.1 - LIVE SEARCH SUGGESTIONS
// PHASE 36 - PRESERVE ORIGINAL ORDER ID WHEN ORDERING MORE

import {
  Search,
  ArrowUpRight,
} from "lucide-react";

import {
  useMemo,
  useState,
} from "react";

import {
  Link,
  useNavigate,
  useSearchParams,
} from "react-router-dom";

import MenuCard from "../../components/customer/MenuCard";
import PromoBannerCarousel from "../../components/customer/PromoBannerCarousel";
import StoreClosedBanner from "../../components/customer/StoreClosedBanner";
import { useSettings } from "../../context/SettingsContext";
import { getStoreAvailabilityStatus } from "../../utils/storeHours";
import { useRoomQrSession } from "../../utils/roomQrSession";
import {
  buildOrderMoreUrl,
  readReplacementParams,
} from "../../utils/addToOrderUrl";

import {
  useCart,
} from "../../context/CartContext";

import {
  useMenu,
} from "../../context/MenuContext";
import { useInventory } from "../../context/InventoryContext";
import {
  formatCategoryName,
  getAllMenuCategories,
  getSubCategoriesForCategory,
  inferSubCategory,
  supportsFoodTypeCategory,
} from "../../data/categories";

import "./MenuPage.css";

type CategoryFilter = string;

type FoodTypeFilter =
  | "all"
  | "veg"
  | "non-veg";

export default function MenuPage() {
  const { menuItems } = useMenu();
  const { isItemOrderable } = useInventory();
  const { itemCount, subtotal } = useCart();
  const navigate = useNavigate();
  const { settings } = useSettings();
  const roomSession = useRoomQrSession();
  const storeAvailability = getStoreAvailabilityStatus(settings);

  // Preserve the existing order ID and replacement metadata when adding items.
  const [searchParams] = useSearchParams();
  const replacementParams = readReplacementParams(searchParams);
  const addToOrderId = replacementParams.addToOrderId;

  const cartUrl = buildOrderMoreUrl("/cart", replacementParams);

  const [search, setSearch] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);

  const [
    selectedCategory,
    setSelectedCategory,
  ] = useState<CategoryFilter>("all");

  const [selectedSubCategory, setSelectedSubCategory] =
    useState<string>("all");

  const [
    selectedFoodType,
    setSelectedFoodType,
  ] = useState<FoodTypeFilter>("all");

  const [sortBy, setSortBy] = useState<
    "default" | "price-asc" | "price-desc"
  >("default");

  const disabledCategoriesSet = useMemo(
    () =>
      new Set(
        (settings.disabledCategories ?? []).map((c) => c.trim().toLowerCase()),
      ),
    [settings.disabledCategories],
  );

  const availableMenuItems = useMemo(
    () =>
      menuItems.filter(
        (item) =>
          isItemOrderable(item) &&
          !disabledCategoriesSet.has(item.category.trim().toLowerCase()),
      ),
    [menuItems, isItemOrderable, disabledCategoriesSet],
  );

  const showFoodTypeFilter =
    selectedCategory === "all" ||
    supportsFoodTypeCategory(selectedCategory);

  // Existing menu filtering logic.
  const filteredItems = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();

    const matching = availableMenuItems.filter((item) => {
      const matchesCategory =
        selectedCategory === "all" ||
        item.category === selectedCategory;

      if (!matchesCategory) return false;

      if (
        selectedCategory !== "all" &&
        selectedSubCategory !== "all" &&
        inferSubCategory(item) !== selectedSubCategory
      ) {
        return false;
      }

      const matchesSearch =
        normalizedSearch.length === 0 ||
        item.name.toLowerCase().includes(normalizedSearch) ||
        item.description?.toLowerCase().includes(normalizedSearch) ||
        item.tags?.some((tag) =>
          tag.toLowerCase().includes(normalizedSearch),
        );

      if (!matchesSearch) return false;

      if (
        showFoodTypeFilter &&
        selectedFoodType !== "all"
      ) {
        return item.foodType === selectedFoodType;
      }

      return true;
    });

    if (sortBy === "price-asc") {
      return [...matching].sort((a, b) => a.price - b.price);
    }

    if (sortBy === "price-desc") {
      return [...matching].sort((a, b) => b.price - a.price);
    }

    return matching;
  }, [
    availableMenuItems,
    search,
    selectedCategory,
    selectedSubCategory,
    selectedFoodType,
    showFoodTypeFilter,
    sortBy,
  ]);

  // Search suggestions use all available menu items,
  // independently of the currently selected category.
  const suggestions = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return [];

    return menuItems
      .filter((item) => {
        if (!item.isAvailable) return false;

        return (
          item.name.toLowerCase().includes(query) ||
          item.description?.toLowerCase().includes(query) ||
          item.tags?.some((tag) =>
            tag.toLowerCase().includes(query),
          )
        );
      })
      .slice(0, 6);
  }, [menuItems, search]);

  const categories = useMemo(() => {
    const allCats = getAllMenuCategories(
      settings.customCategories,
      availableMenuItems,
    );
    const activeCatIds = new Set(availableMenuItems.map((i) => i.category));

    const pills: { label: string; value: CategoryFilter }[] = [
      { label: "All", value: "all" },
    ];

    for (const cat of allCats) {
      if (disabledCategoriesSet.has(cat.id.trim().toLowerCase())) continue;
      if (activeCatIds.has(cat.id) || ["food", "drinks", "desserts", "snacks"].includes(cat.id)) {
        pills.push({
          label: `${cat.icon} ${cat.name}`,
          value: cat.id,
        });
      }
    }

    return pills;
  }, [settings.customCategories, availableMenuItems, disabledCategoriesSet]);

  const foodTypes: {
    label: string;
    value: FoodTypeFilter;
  }[] = [
    { label: "All", value: "all" },
    { label: "🟢 Veg", value: "veg" },
    { label: "🔴 Non-Veg", value: "non-veg" },
  ];

  const subCategories = useMemo(() => {
    // Kitchen & Food uses only All / Veg / Non-Veg pills without dense subcategory pills
    if (selectedCategory === "all" || selectedCategory === "food") return [];
    const list = getSubCategoriesForCategory(
      selectedCategory,
      availableMenuItems,
    );
    if (list.length === 0) return [];
    return [
      { id: "all", name: `All ${formatCategoryName(selectedCategory, settings.customCategories)}` },
      ...list,
    ];
  }, [selectedCategory, availableMenuItems, settings.customCategories]);

  function handleCategoryChange(category: CategoryFilter) {
    setSelectedCategory(category);
    setSelectedSubCategory("all");

    if (
      category !== "all" &&
      !supportsFoodTypeCategory(category)
    ) {
      setSelectedFoodType("all");
    }
  }

  function handleSearchChange(value: string) {
    setSearch(value);
    setShowSuggestions(true);
    setActiveSuggestion(-1);
  }

  function selectSuggestion(itemId: string) {
    setShowSuggestions(false);
    setActiveSuggestion(-1);

    const productUrl = buildOrderMoreUrl(`/menu/${itemId}`, replacementParams);

    navigate(productUrl);
  }

  function handleSearchKeyDown(
    event: React.KeyboardEvent<HTMLInputElement>,
  ) {
    if (!showSuggestions || suggestions.length === 0) {
      if (event.key === "Escape") {
        setShowSuggestions(false);
      }
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveSuggestion((current) =>
        current >= suggestions.length - 1
          ? 0
          : current + 1,
      );
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveSuggestion((current) =>
        current <= 0
          ? suggestions.length - 1
          : current - 1,
      );
    }

    if (event.key === "Enter" && activeSuggestion >= 0) {
      event.preventDefault();
      selectSuggestion(suggestions[activeSuggestion].id);
    }

    if (event.key === "Escape") {
      setShowSuggestions(false);
      setActiveSuggestion(-1);
    }
  }

  function clearFilters() {
    setSearch("");
    setSelectedCategory("all");
    setSelectedSubCategory("all");
    setSelectedFoodType("all");
    setShowSuggestions(false);
    setActiveSuggestion(-1);
  }

  return (
    <section
      className={`customer-page menu-page menu-v2${itemCount > 0 ? " has-sticky-cart" : ""}`}
    >

      {/* PAGE HEADER */}
      <div className="menu-page-header">
        <div>
          <p className="section-eyebrow">
            {settings.restaurantName.toUpperCase()} MENU
          </p>

          <h1>Explore Our Menu</h1>

          <p>
            Fresh food, drinks, snacks and
            desserts made for every customer.
          </p>

          {addToOrderId && (
            <p>
              {replacementParams.replaceName ? (
                <>
                  Choosing replacement for{" "}
                  <strong>{replacementParams.replaceName}</strong> on order:{" "}
                  <strong>{addToOrderId}</strong>
                </>
              ) : (
                <>
                  Adding items to existing order:{" "}
                  <strong>{addToOrderId}</strong>
                </>
              )}
            </p>
          )}
          {roomSession && !addToOrderId && (
            <p
              style={{
                display: "inline-block",
                marginTop: "8px",
                padding: "6px 12px",
                borderRadius: "999px",
                background: "#eef2ff",
                color: "#3730a3",
                fontWeight: 700,
                fontSize: "0.86rem",
              }}
            >
              Room Service Active: {roomSession.roomServiceName}
            </p>
          )}
        </div>
      </div>

      {!storeAvailability.isOpen && (
        <StoreClosedBanner
          restaurantName={settings.restaurantName}
          status={storeAvailability}
          roomServiceName={roomSession?.roomServiceName}
        />
      )}

      {(settings.promoBannersEnabled ?? true) &&
        (settings.promoBanners ?? []).some((b) => b.active) && (
          <div className="menu-promo-strip">
            <PromoBannerCarousel
              banners={settings.promoBanners ?? []}
              enabled={settings.promoBannersEnabled ?? true}
              autoSlide={settings.promoBannerAutoSlide ?? true}
              intervalSeconds={settings.promoBannerIntervalSeconds ?? 5}
              defaultLayoutStyle={settings.promoBannerDefaultStyle}
              transitionStyle={settings.promoBannerTransition}
              compactMode
            />
          </div>
        )}

      {/* SEARCH WITH LIVE SUGGESTIONS */}
      <div className="menu-search-area">
        <div className="menu-search-wrapper">
          <Search size={20} />

          <input
            type="text"
            placeholder="Search food, drinks, snacks..."
            value={search}
            onChange={(event) =>
              handleSearchChange(event.target.value)
            }
            onFocus={() => {
              if (search.trim()) {
                setShowSuggestions(true);
              }
            }}
            onBlur={() => {
              // Delay closing so a suggestion click can complete.
              window.setTimeout(() => {
                setShowSuggestions(false);
              }, 150);
            }}
            onKeyDown={handleSearchKeyDown}
            aria-label="Search menu items"
            aria-autocomplete="list"
            aria-expanded={
              showSuggestions && suggestions.length > 0
            }
            aria-controls="menu-search-suggestions"
          />
        </div>

        {showSuggestions && search.trim() && (
          <div
            className="menu-search-suggestions"
            id="menu-search-suggestions"
            role="listbox"
            aria-label="Menu search suggestions"
          >
            {suggestions.length > 0 ? (
              <>
                <p className="menu-suggestion-heading">
                  SUGGESTED MENU ITEMS
                </p>

                {suggestions.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={activeSuggestion === index}
                    className={
                      activeSuggestion === index
                        ? "menu-suggestion-item active"
                        : "menu-suggestion-item"
                    }
                    onMouseDown={(event) =>
                      event.preventDefault()
                    }
                    onClick={() =>
                      selectSuggestion(item.id)
                    }
                  >
                    <span className="menu-suggestion-icon">
                      <Search size={16} />
                    </span>

                    <span className="menu-suggestion-details">
                      <strong>{item.name}</strong>
                      <small>
                        {formatCategoryName(
                          item.category,
                          settings.customCategories,
                        )}
                      </small>
                    </span>

                    <ArrowUpRight
                      size={17}
                      className="menu-suggestion-arrow"
                    />
                  </button>
                ))}
              </>
            ) : (
              <p className="menu-suggestion-empty">
                No matching menu items found.
              </p>
            )}
          </div>
        )}
      </div>

      {/* CATEGORY FILTERS */}
      <div className="menu-filter-section">
        <h3>Category</h3>

        <div className="menu-filter-buttons">
          {categories.map((category) => (
            <button
              key={category.value}
              type="button"
              className={
                selectedCategory === category.value
                  ? "menu-filter-button active"
                  : "menu-filter-button"
              }
              onClick={() =>
                handleCategoryChange(category.value)
              }
            >
              {category.label}
            </button>
          ))}
        </div>
      </div>

      {/* SUBCATEGORY FILTERS */}
      {subCategories.length > 0 && (
        <div className="menu-filter-section">
          <h3>Subcategory</h3>

          <div className="menu-filter-buttons">
            {subCategories.map((sub) => (
              <button
                key={sub.id}
                type="button"
                className={
                  selectedSubCategory === sub.id
                    ? "menu-filter-button active"
                    : "menu-filter-button"
                }
                onClick={() => setSelectedSubCategory(sub.id)}
              >
                {sub.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* FOOD TYPE FILTERS */}
      {showFoodTypeFilter && (
        <div className="menu-filter-section">
          <div className="menu-filter-buttons">
            {foodTypes.map((foodType) => (
              <button
                key={foodType.value}
                type="button"
                className={
                  selectedFoodType === foodType.value
                    ? "menu-filter-button active"
                    : "menu-filter-button"
                }
                onClick={() =>
                  setSelectedFoodType(foodType.value)
                }
              >
                {foodType.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* RESULTS COUNT & SORT */}
      <div className="menu-results-header">
        <p>
          Showing{" "}
          <strong>{filteredItems.length}</strong>{" "}
          item{filteredItems.length !== 1 ? "s" : ""}
        </p>

        <div className="menu-sort-control">
          <label htmlFor="menu-sort-select">Sort by</label>
          <select
            id="menu-sort-select"
            value={sortBy}
            onChange={(event) =>
              setSortBy(
                event.target.value as
                  | "default"
                  | "price-asc"
                  | "price-desc",
              )
            }
          >
            <option value="default">Featured</option>
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
          </select>
        </div>
      </div>

      {/* MENU CARDS */}
      {filteredItems.length > 0 ? (
        <div className="menu-grid">
          {filteredItems.map((item) => (
            <MenuCard
              key={item.id}
              item={item}
            />
          ))}
        </div>
      ) : (
        <div className="menu-empty-state">
          <h2>No menu items found</h2>

          <p>
            Try another search or change your filters.
          </p>

          <button
            type="button"
            className="primary-button"
            onClick={clearFilters}
          >
            Clear Filters
          </button>
        </div>
      )}

      {/* STICKY CART BAR */}
      {itemCount > 0 && (
        <Link to={cartUrl} className="menu-sticky-cart">
          <div className="menu-sticky-cart-info">
            <strong>
              {itemCount} {itemCount === 1 ? "item" : "items"} in your cart
            </strong>
          </div>

          <div className="menu-sticky-cart-total">
            <strong>₹{subtotal.toFixed(2)}</strong>
            <span>View Cart →</span>
          </div>
        </Link>
      )}
    </section>
  );
}