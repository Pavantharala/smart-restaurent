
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
import PromoBannerCarousel from "../../components/customer/PromoBannerCarousel";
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
  const { winner, prizes, config } = useLuckyDraw();
  const { orders } = useOrder();
  const roomSession = useRoomQrSession();
  const storeAvailability = getStoreAvailabilityStatus(settings);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const { isVisible: showWinnerBanner } = useLuckyDrawWinnerVisibility(
    winner,
    settings,
  );

  const winningOrderIds = winner
    ? winner.orderIds && winner.orderIds.length > 0
      ? winner.orderIds
      : [winner.orderId]
    : [];

  const isMyWinningOrder = Boolean(
    winner && orders.some((order) => winningOrderIds.includes(order.id)),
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
    ...(settings.waitingLoungeEnabled !== false
      ? [
          {
            title: "Waiting Lounge",
            description: "Relax comfortably while waiting for your table.",
            link: "/waiting-lounge",
            icon: Armchair,
            label: "RELAX",
          },
        ]
      : []),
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
            Freshly baked breads, pastries, custom cakes, handcrafted sweets,
            sizzling starters, and table games. Everything you love at Aroma
            Sweets &amp; Bakery, brought together in one place.
          </p>

          <div className="home-v2-hero-actions">

            <Link to="/menu" className="home-v2-primary-btn">
              Explore Menu
              <ArrowRight size={18} />
            </Link>

            <Link to="/reserve-table" className="home-v2-outline-btn">
              Reserve a Table
            </Link>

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
          SLIDING PROMOTIONAL BANNERS (ADMIN-MANAGED)
      ===================================================== */}

      {(settings.promoBannersEnabled ?? true) &&
        (settings.promoBanners ?? []).some((b) => b.active) && (
          <section
            className="home-v2-promo-section"
            aria-label="Promotional Offers"
          >
            <PromoBannerCarousel
              banners={settings.promoBanners ?? []}
              enabled={settings.promoBannersEnabled ?? true}
              autoSlide={settings.promoBannerAutoSlide ?? true}
              intervalSeconds={settings.promoBannerIntervalSeconds ?? 5}
              defaultLayoutStyle={settings.promoBannerDefaultStyle}
              transitionStyle={settings.promoBannerTransition}
            />
          </section>
        )}

      {/* =====================================================
          LUCKY DRAW ANNOUNCEMENT & WINNER SHOWCASE
      ===================================================== */}

      {showWinnerBanner && winner ? (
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
                  : winningOrderIds.length > 1
                    ? `Congratulations to Our ${winningOrderIds.length} ${settings.restaurantName} Lucky Draw Winners!`
                    : `Congratulations to Our ${settings.restaurantName} Lucky Draw Winner!`}
              </h2>

              {settings.luckyDrawAnnouncementMessage && (
                <p style={{ margin: "6px 0 0", opacity: 0.92 }}>
                  {settings.luckyDrawAnnouncementMessage}
                </p>
              )}

              <div className="home-v2-winner-meta">
                <div className="home-v2-winner-ticket">
                  <span>
                    {winningOrderIds.length > 1
                      ? `Winning Order IDs (${winningOrderIds.length})`
                      : "Winning Order ID"}
                  </span>
                  <strong>
                    {winningOrderIds.length > 1
                      ? winningOrderIds.map((id, i) => `#${i + 1} ${id}`).join(" • ")
                      : winner.orderId}
                  </strong>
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
      ) : settings.luckyDrawEnabled ? (
        <section
          className="home-v2-winner-section"
          aria-label="Lucky Draw Announcement"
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
                  LUCKY DRAW ANNOUNCEMENT •{" "}
                  {settings.restaurantName.toUpperCase()}
                </span>
                <span className="home-v2-winner-yours-tag">Live Now</span>
              </div>

              <h2>
                {settings.luckyDrawAnnouncementTitle?.trim() ||
                  (featuredPrize
                    ? `Win ${featuredPrize.name} in Our Lucky Draw!`
                    : `Join the ${settings.restaurantName} Lucky Draw!`)}
              </h2>

              <p style={{ margin: "6px 0 0", opacity: 0.92 }}>
                {settings.luckyDrawAnnouncementMessage?.trim() ||
                  `Place an eligible ₹${config.minimumSubtotal.toLocaleString("en-IN")}+ order and enter your Order ID after completion for a chance to win exciting prizes.`}
              </p>

              <div className="home-v2-winner-meta">
                <div className="home-v2-winner-ticket">
                  <span>Minimum Order</span>
                  <strong>
                    ₹{config.minimumSubtotal.toLocaleString("en-IN")}+
                  </strong>
                </div>

                {featuredPrize && (
                  <div className="home-v2-winner-detail">
                    <span>Grand Prize</span>
                    <strong>{featuredPrize.name}</strong>
                  </div>
                )}

                <div className="home-v2-winner-detail">
                  <span>Entries</span>
                  <strong>
                    {config.endDate
                      ? `Open till ${config.endDate}`
                      : "Open Now"}
                  </strong>
                </div>
              </div>
            </div>

            <Link to="/lucky-draw" className="home-v2-winner-cta">
              Enter Lucky Draw
              <ArrowRight size={17} />
            </Link>
          </div>
        </section>
      ) : null}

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

      {settings.googleReviewEnabled !== false && (
        <ProductReviewsSection
          scope="restaurant"
          googleVerifiedOnly
          googleReviewUrl={settings.googleReviewUrl}
          title={`Google Reviews for ${settings.restaurantName}`}
          subtitle="Verified customer reviews approved by Admin for our Google Review showcase."
          limitCount={6}
        />
      )}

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
