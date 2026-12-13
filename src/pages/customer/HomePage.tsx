
/* =========================================================
   SMART CAFE - CUSTOMER HOME PAGE
   PHASE 31.2 - PREMIUM CUSTOMER HOMEPAGE

   Uses existing MenuContext and TableContext.
   Does not modify order, table or gaming business logic.
========================================================= */

import { useState } from "react";
import { Link } from "react-router-dom";

import {
  ArrowRight,
  Armchair,
  BedDouble,
  CalendarDays,
  Clock3,
  Coffee,
  Gamepad2,
  ShoppingBag,
  Sparkles,
  Trophy,
  UtensilsCrossed,
} from "lucide-react";

import { useMenu } from "../../context/MenuContext";
import { useInventory } from "../../context/InventoryContext";
// Read the restaurant name configured by the admin.
import { useSettings } from "../../context/SettingsContext";
import { useLuckyDraw } from "../../context/LuckyDrawContext";
import { useOrder } from "../../context/OrderContext";
import ProductReviewsSection from "../../components/reviews/ProductReviewsSection";
import StoreClosedBanner from "../../components/customer/StoreClosedBanner";
import { formatCategoryName } from "../../data/categories";
import { useLuckyDrawWinnerVisibility } from "../../utils/luckyDrawVisibility";
import { resolveMenuItemImage } from "../../utils/menuImages";
import { getStoreAvailabilityStatus } from "../../utils/storeHours";
import { useRoomQrSession } from "../../utils/roomQrSession";

import "./HomePage.css";

export default function HomePage() {
  // Read existing menu, lucky draw, and restaurant settings.
  const { menuItems } = useMenu();
  const { isItemOrderable } = useInventory();
  const { settings } = useSettings();
  const { winner, prizes } = useLuckyDraw();
  const { orders } = useOrder();
  const roomSession = useRoomQrSession();
  const storeAvailability = getStoreAvailabilityStatus(settings);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const { isVisible: showWinnerBanner } = useLuckyDrawWinnerVisibility(
    winner,
    settings,
  );

  const isMyWinningOrder = Boolean(
    winner && orders.some((order) => order.id === winner.orderId),
  );

  const featuredPrize = prizes.find((prize) => prize.active);

  const formattedWinnerDate = winner?.drawnAt
    ? new Date(winner.drawnAt).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  const disabledCategoriesSet = new Set(
    (settings.disabledCategories ?? []).map((c) => c.trim().toLowerCase()),
  );

  const todaysSpecialItems = menuItems.filter(
    (item) =>
      isItemOrderable(item) &&
      !disabledCategoriesSet.has(item.category.trim().toLowerCase()) &&
      (item.isTodaysSpecial === true || item.category === "specials"),
  );

  // Display up to four available menu items.
  const featuredItems = menuItems
    .filter(
      (item) =>
        isItemOrderable(item) &&
        !disabledCategoriesSet.has(item.category.trim().toLowerCase()),
    )
    .slice(0, 4);

  // Customer homepage navigation shortcuts.
  const quickActions = [
    {
      title: "Explore Menu",
      description: "Discover delicious food and refreshing drinks.",
      link: "/menu",
      icon: UtensilsCrossed,
      label: "ORDER FOOD",
    },
    {
      title: "Reserve a Table",
      description: "Plan your visit and reserve your favourite table.",
      link: "/reserve-table",
      icon: CalendarDays,
      label: "BOOK A TABLE",
    },
    {
      title: "Gaming Zone",
      description: "Enjoy exciting games during your cafe visit.",
      link: "/games",
      icon: Gamepad2,
      label: "PLAY GAMES",
    },
    {
      title: "Waiting Lounge",
      description: "Relax comfortably while waiting for your table.",
      link: "/waiting-lounge",
      icon: Armchair,
      label: "RELAX",
    },
  ];

  return (
    <main className="home-v2">
      {!storeAvailability.isOpen && (
        <div style={{ maxWidth: "1200px", margin: "0 auto 18px", padding: "0 16px" }}>
          <StoreClosedBanner
            restaurantName={settings.restaurantName}
            status={storeAvailability}
            roomServiceName={roomSession?.roomServiceName}
          />
        </div>
      )}

      {roomSession && (
        <div
          style={{
            maxWidth: "1200px",
            margin: "0 auto 18px",
            padding: "0 16px",
          }}
        >
          <section
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              padding: "16px 20px",
              borderRadius: "16px",
              background: "linear-gradient(135deg, #eef2ff 0%, #e0e7ff 100%)",
              border: "1px solid #818cf8",
              color: "#1e1b4b",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <div
                style={{
                  width: "44px",
                  height: "44px",
                  borderRadius: "12px",
                  background: "#4338ca",
                  color: "#ffffff",
                  display: "grid",
                  placeItems: "center",
                  flexShrink: 0,
                }}
              >
                <BedDouble size={22} />
              </div>
              <div>
                <div style={{ fontSize: "0.75rem", fontWeight: 800, letterSpacing: "0.08em", color: "#4338ca", textTransform: "uppercase" }}>
                  Partner Lodge Room Service Active
                </div>
                <strong style={{ fontSize: "1.1rem", display: "block" }}>
                  {roomSession.lodgeName
                    ? `${roomSession.lodgeName} • Room ${roomSession.roomNumber || ""}`
                    : roomSession.roomServiceName}
                </strong>
                <span style={{ fontSize: "0.84rem", color: "#312e81" }}>
                  Your order goes directly to this room — no table selection needed. Staff will call to verify.
                </span>
              </div>
            </div>

            <Link
              to="/menu"
              className="home-v2-primary-btn"
              style={{ whiteSpace: "nowrap" }}
            >
              Order to Room
              <ArrowRight size={17} />
            </Link>
          </section>
        </div>
      )}

      {/* =====================================================
          1. HERO SECTION
      ===================================================== */}

      <section className="home-v2-hero">

        <div className="home-v2-hero-content">

          <div className="home-v2-eyebrow">
            <Sparkles size={15} />
            <span>WELCOME TO {settings.restaurantName.toUpperCase()}</span>
          </div>

          <h1>
            Good food.
            <br />
            Great moments.
            <br />
            <span>One smart experience.</span>
          </h1>

          <p className="home-v2-hero-description">
            Freshly baked sweets, sizzling starters, milkshakes, pizzas and
            exciting games. Everything you love at Aroma Sweets &amp; Bakery,
            brought together in one place.
          </p>

          <div className="home-v2-hero-actions">

            <Link to="/menu" className="home-v2-primary-btn">
              {roomSession ? "Order Room Service Menu" : "Explore Menu"}
              <ArrowRight size={18} />
            </Link>

            {!roomSession && (
              <Link to="/reserve-table" className="home-v2-outline-btn">
                Reserve a Table
              </Link>
            )}

          </div>

          <div className="home-v2-hero-note">
            <span className="home-v2-status-dot" />
            <span>
              Food, fun and comfort — all in one place
            </span>
          </div>

        </div>

        {/* Hero visual */}

        <div className="home-v2-hero-visual">

          <div className="home-v2-visual-glow" />

          <div className="home-v2-coffee-art">

            <div className="home-v2-coffee-circle">
              <Coffee size={92} strokeWidth={1.1} />
            </div>

            <span>YOUR HAPPY PLACE</span>

          </div>

          <div className="home-v2-floating-card home-v2-floating-top">

            <UtensilsCrossed size={19} />

            <div>
              <strong>Fresh & Delicious</strong>
              <small>Made for your moments</small>
            </div>

          </div>

          <div className="home-v2-floating-card home-v2-floating-bottom">

            <Gamepad2 size={20} />

              <div>
              <strong>Eat. Play. Enjoy.</strong>
              <small>Aroma Sweets &amp; Bakery</small>
            </div>

          </div>

        </div>

      </section>

      {/* =====================================================
          LUCKY DRAW WINNER ANNOUNCEMENT
      ===================================================== */}

      {showWinnerBanner && winner && (
        <section
          className="home-v2-winner-section"
          aria-label="Official Lucky Draw Winner"
        >
          <div className="home-v2-winner-card">
            <div className="home-v2-winner-glow" aria-hidden="true" />

            <div className="home-v2-winner-medallion" aria-hidden="true">
              <Trophy size={30} strokeWidth={1.8} />
            </div>

            <div className="home-v2-winner-body">
              <div className="home-v2-winner-eyebrow">
                <Sparkles size={13} />
                <span>
                  {(settings.luckyDrawAnnouncementTitle ||
                    "OFFICIAL LUCKY DRAW WINNER"
                  ).toUpperCase()}
                </span>
                {isMyWinningOrder && (
                  <span className="home-v2-winner-yours-tag">
                    Your Order Won!
                  </span>
                )}
              </div>

              <h2>
                {isMyWinningOrder
                  ? "Congratulations! You Won the Lucky Draw!"
                  : `Congratulations to Our ${settings.restaurantName} Lucky Draw Winner!`}
              </h2>

              {settings.luckyDrawAnnouncementMessage && (
                <p style={{ margin: "6px 0 0", opacity: 0.92 }}>
                  {settings.luckyDrawAnnouncementMessage}
                </p>
              )}

              <div className="home-v2-winner-meta">
                <div className="home-v2-winner-ticket">
                  <span>Winning Order ID</span>
                  <strong>{winner.orderId}</strong>
                </div>

                {formattedWinnerDate && (
                  <div className="home-v2-winner-detail">
                    <span>Announced</span>
                    <strong>{formattedWinnerDate}</strong>
                  </div>
                )}

                {featuredPrize && (
                  <div className="home-v2-winner-detail">
                    <span>Featured Prize</span>
                    <strong>{featuredPrize.name}</strong>
                  </div>
                )}
              </div>
            </div>

            <Link to="/lucky-draw" className="home-v2-winner-cta">
              View Lucky Draw
              <ArrowRight size={17} />
            </Link>
          </div>
        </section>
      )}

      {/* =====================================================
          TODAY'S SPECIAL (ADMIN-MANAGED)
      ===================================================== */}

      {todaysSpecialItems.length > 0 && (
        <section
          className="home-v2-specials-section"
          aria-label="Today's Special"
        >
          <div className="home-v2-section-heading home-v2-heading-row">
            <div>
              <span className="home-v2-section-label">
                CHEF&apos;S PICK • {settings.restaurantName.toUpperCase()}
              </span>
              <h2>Today&apos;s Special</h2>
              <p>
                Handpicked daily specials curated by {settings.restaurantName}.
              </p>
            </div>

            <Link to="/menu" className="home-v2-view-all">
              Order Special
              <ArrowRight size={17} />
            </Link>
          </div>

          <div className="home-v2-food-grid">
            {todaysSpecialItems.map((item) => {
              const itemImage = resolveMenuItemImage(item);
              const specialKey = `special-${item.id}`;
              return (
                <Link
                  key={specialKey}
                  to={`/menu/${item.id}`}
                  className="home-v2-food-card home-v2-special-card"
                >
                  <div className="home-v2-food-image">
                    {itemImage && !failedImages[specialKey] ? (
                      <img
                        src={itemImage}
                        alt={item.name}
                        loading="lazy"
                        onError={() =>
                          setFailedImages((prev) => ({
                            ...prev,
                            [specialKey]: true,
                          }))
                        }
                      />
                    ) : (
                      <div className="home-v2-food-placeholder">
                        <Sparkles size={42} />
                      </div>
                    )}

                    <span className="home-v2-special-tag">
                      ★ Today&apos;s Special
                    </span>
                  </div>

                  <div className="home-v2-food-content">
                    <span className="home-v2-food-category">
                      {formatCategoryName(
                        item.category,
                        settings.customCategories,
                      )}
                    </span>

                    <h3>{item.name}</h3>

                    <p>
                      {item.description ||
                        "Freshly prepared daily special."}
                    </p>

                    <div className="home-v2-food-bottom">
                      <strong>₹{item.price}</strong>

                      <span>
                        Order Now
                        <ArrowRight size={15} />
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* =====================================================
          2. CUSTOMER QUICK ACTIONS
      ===================================================== */}

      <section className="home-v2-section">

        <div className="home-v2-section-heading">

          <div>
            <span className="home-v2-section-label">
              EXPLORE {settings.restaurantName.toUpperCase()}
            </span>

            <h2>
              What are you in the mood for?
            </h2>

            <p>
              Everything you need for a great cafe experience.
            </p>
          </div>

        </div>

        <div className="home-v2-action-grid">

          {quickActions.map((action) => {
            const ActionIcon = action.icon;

            return (
              <Link
                key={action.title}
                to={action.link}
                className="home-v2-action-card"
              >

                <div className="home-v2-action-icon">
                  <ActionIcon size={25} strokeWidth={1.8} />
                </div>

                <span className="home-v2-action-label">
                  {action.label}
                </span>

                <h3>
                  {action.title}
                </h3>

                <p>
                  {action.description}
                </p>

                <span className="home-v2-card-arrow">
                  <ArrowRight size={18} />
                </span>

              </Link>
            );
          })}

        </div>

      </section>

      {/* =====================================================
          4. FEATURED FOOD ITEMS
      ===================================================== */}

      <section className="home-v2-featured-section">

        <div className="home-v2-section-heading home-v2-heading-row">

          <div>

            <span className="home-v2-section-label">
              MADE WITH CARE
            </span>

            <h2>
              Discover our menu
            </h2>

            <p>
              Take a look at some of our available favourites.
            </p>

          </div>

          <Link to="/menu" className="home-v2-view-all">
            View Full Menu
            <ArrowRight size={17} />
          </Link>

        </div>

        {featuredItems.length > 0 ? (

          <div className="home-v2-food-grid">

            {featuredItems.map((item) => {
              const itemImage = resolveMenuItemImage(item);
              return (
              <Link
                key={item.id}
                to={`/menu/${item.id}`}
                className="home-v2-food-card"
              >

                <div className="home-v2-food-image">

                  {itemImage && !failedImages[item.id] ? (

                    <img
                      src={itemImage}
                      alt={item.name}
                      loading="lazy"
                      onError={() =>
                        setFailedImages((prev) => ({
                          ...prev,
                          [item.id]: true,
                        }))
                      }
                    />

                  ) : (

                    <div className="home-v2-food-placeholder">
                      <Coffee size={42} />
                    </div>

                  )}

                  <span className="home-v2-available-tag">
                    Available
                  </span>

                </div>

                <div className="home-v2-food-content">

                  <span className="home-v2-food-category">
                    {formatCategoryName(
                      item.category,
                      settings.customCategories,
                    )}
                  </span>

                  <h3>
                    {item.name}
                  </h3>

                  <p>
                    {item.description ||
                      "Deliciously prepared just for you."}
                  </p>

                  <div className="home-v2-food-bottom">

                    <strong>
                      ₹{item.price}
                    </strong>

                    <span>
                      View Item
                      <ArrowRight size={15} />
                    </span>

                  </div>

                </div>

              </Link>
              );
            })}

          </div>

        ) : (

          <div className="home-v2-empty-menu">

            <Coffee size={35} />

            <h3>
              Our menu is being prepared
            </h3>

            <p>
              Please check back soon for delicious options.
            </p>

          </div>

        )}

      </section>

      {/* =====================================================
          VERIFIED CUSTOMER REVIEWS
      ===================================================== */}

      <ProductReviewsSection
        scope="restaurant"
        title={`Guest Ratings for ${settings.restaurantName}`}
        subtitle="Reviews from verified completed cafe visits."
        limitCount={4}
      />

      {/* =====================================================
          5. CUSTOMER ACTIVITIES
      ===================================================== */}

      <section className="home-v2-activities">

        <div>

          <span className="home-v2-section-label">
            YOUR BAKERY EXPERIENCE
          </span>

          <h2>
            Everything in one place.
          </h2>

          <p>
            Keep track of your orders, enjoy your gaming sessions
            and make your next visit special.
          </p>

        </div>

        <div className="home-v2-activity-links">

          <Link to="/orders">
            <ShoppingBag size={20} />
            <span>My Orders</span>
            <ArrowRight size={17} />
          </Link>

          <Link to="/reservations">
            <CalendarDays size={20} />
            <span>My Reservations</span>
            <ArrowRight size={17} />
          </Link>

          <Link to="/games">
            <Gamepad2 size={20} />
            <span>Gaming Zone</span>
            <ArrowRight size={17} />
          </Link>

          <Link to="/waiting-lounge">
            <Clock3 size={20} />
            <span>Waiting Lounge</span>
            <ArrowRight size={17} />
          </Link>

        </div>

      </section>

    </main>
  );
}
