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
import { useSettings } from "../../context/SettingsContext";

import {
  useCart,
} from "../../context/CartContext";

import {
  useMenu,
} from "../../context/MenuContext";

import "./MenuPage.css";

type CategoryFilter =
  | "all"
  | "food"
  | "drinks"
  | "snacks"
  | "desserts"
  | "specials";

type FoodTypeFilter =
  | "all"
  | "veg"
  | "non-veg";

export default function MenuPage() {
  const { menuItems } = useMenu();
  const { itemCount, subtotal } = useCart();
  const navigate = useNavigate();
  const { settings } = useSettings();

  // Preserve the existing order ID when the customer
  // is adding more items to an existing order.
  const [searchParams] = useSearchParams();
  const addToOrderId = searchParams.get("addToOrder");

  const cartUrl = addToOrderId
    ? `/cart?addToOrder=${encodeURIComponent(addToOrderId)}`
    : "/cart";

  const [search, setSearch] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);

  const [
    selectedCategory,
    setSelectedCategory,
  ] = useState<CategoryFilter>("all");

  const [
    selectedFoodType,
    setSelectedFoodType,
  ] = useState<FoodTypeFilter>("all");

  const [sortBy, setSortBy] = useState<
    "default" | "price-asc" | "price-desc"
  >("default");

  const showFoodTypeFilter =
  selectedCategory === "all" ||
  selectedCategory === "food" ||
  selectedCategory === "snacks";

  // Existing menu filtering logic.
  const filteredItems = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();

    const matching = menuItems.filter((item) => {
      if (!item.isAvailable) return false;

      const matchesCategory =
        selectedCategory === "all" ||
        item.category === selectedCategory;

      if (!matchesCategory) return false;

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
    menuItems,
    search,
    selectedCategory,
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

  const categories: {
    label: string;
    value: CategoryFilter;
  }[] = [
    { label: "All", value: "all" },
    { label: "Food", value: "food" },
    { label: "Drinks", value: "drinks" },
    { label: "Snacks", value: "snacks" },
    { label: "Desserts", value: "desserts" },
    { label: "Specials", value: "specials" },
  ];

  const foodTypes: {
    label: string;
    value: FoodTypeFilter;
  }[] = [
    { label: "All", value: "all" },
    { label: "🟢 Veg", value: "veg" },
    { label: "🔴 Non-Veg", value: "non-veg" },
  ];

  function handleCategoryChange(category: CategoryFilter) {
    setSelectedCategory(category);

    if (
      category !== "food" &&
      category !== "snacks"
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

    const productUrl = addToOrderId
      ? `/menu/${itemId}?addToOrder=${encodeURIComponent(addToOrderId)}`
      : `/menu/${itemId}`;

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
              Adding items to existing order:{" "}
              <strong>{addToOrderId}</strong>
            </p>
          )}
        </div>
      </div>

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
                        {item.category}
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
            <span>View your cart and checkout</span>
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