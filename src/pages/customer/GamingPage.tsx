// =========================================================
// SMART CAFE - CUSTOMER GAMING PAGE
// =========================================================
//
// This page is responsible for:
// - Finding the customer's gaming session.
// - Showing available game categories.
// - Sending the selected game to the correct game page.
//
// Individual games are NOT implemented here.
//
// Game definitions come from:
// src/games/gameRegistry.ts
//
// =========================================================

import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Clock,
  Gamepad2,
  Play,
  Sparkles,
  Users,
} from "lucide-react";

import { useSettings } from "../../context/SettingsContext";

import {
  useGaming,
} from "../../context/GamingContext";

import {
  useOrder,
} from "../../context/OrderContext";

import {
  singlePlayerGames,
  multiplayerGames,
} from "../../games/gameRegistry";

import "./GamingPage.css";

// =========================================================
// COMPONENT
// =========================================================

export default function GamingPage() {
  const { settings } = useSettings();
  const navigate = useNavigate();

  const [searchParams] =
    useSearchParams();

  const {
    sessions,
    startGamingSession,
    getGamingSessionById,
    getGamingSessionByOrderId,
    getRemainingSeconds,
  } = useGaming();

  const {
    orders,
    getOrderById,
  } = useOrder();

  // =========================================================
  // URL PARAMETERS
  // =========================================================

  const orderId =
    searchParams.get("order");

  const sessionId =
    searchParams.get("session");

  // =========================================================
  // FIND SESSION & ORDER (INCLUDING ROOM-SERVICE & EXISTING ORDERS)
  // =========================================================

  const fallbackActiveOrder = !orderId && !sessionId
    ? orders.find(
        (candidate) =>
          (candidate.type === "dine-in" ||
            candidate.type === "room-service" ||
            candidate.type === "waiting-lounge") &&
          candidate.status !== "completed" &&
          candidate.status !== "cancelled",
      )
    : undefined;

  const fallbackActiveSession = !sessionId && !orderId
    ? sessions.find(
        (session) =>
          session.status === "active" || session.status === "closing",
      )
    : undefined;

  const gamingSession =
    sessionId
      ? getGamingSessionById(sessionId)
      : orderId
        ? getGamingSessionByOrderId(orderId)
        : fallbackActiveSession ??
          (fallbackActiveOrder
            ? getGamingSessionByOrderId(fallbackActiveOrder.id)
            : undefined);

  const requestedOrder = orderId
    ? getOrderById(orderId)
    : gamingSession
      ? getOrderById(gamingSession.orderId)
      : fallbackActiveOrder;

  // Auto-unlock gaming session for active dine-in / room-service / waiting-lounge orders
  useEffect(() => {
    if (gamingSession || !requestedOrder) return;
    if (
      requestedOrder.status === "completed" ||
      requestedOrder.status === "cancelled"
    ) {
      return;
    }
    if (
      requestedOrder.type !== "dine-in" &&
      requestedOrder.type !== "room-service" &&
      requestedOrder.type !== "waiting-lounge"
    ) {
      return;
    }
    try {
      startGamingSession({
        orderId: requestedOrder.id,
        customerId: requestedOrder.customerId,
        mode: "single-player",
      });
    } catch {
      // Ignore if session cannot be started
    }
  }, [gamingSession, requestedOrder, startGamingSession]);

  // =========================================================
  // FIND ORDER
  // =========================================================

  const order =
    gamingSession
      ? getOrderById(gamingSession.orderId)
      : requestedOrder;

  // =========================================================
  // PAGE STATE
  // =========================================================

  const [remainingSeconds, setRemainingSeconds] =
    useState(0);

  const error =
  !gamingSession
    ? "No active gaming session was found."
    : !order
      ? "The order connected to this gaming session was not found."
      : gamingSession.orderId !== order.id
        ? "Invalid gaming session and order relationship."
        : order.type !== "dine-in" &&
            order.type !== "room-service" &&
            order.type !== "waiting-lounge"
          ? "Gaming is not available for this order."
          : gamingSession.status === "cancelled"
            ? "This gaming session has been cancelled."
            : null;

  // =========================================================
  // TIMER
  // =========================================================

  useEffect(() => {
    if (!gamingSession) {
      return;
    }

    const updateTimer = () => {
      const seconds =
        getRemainingSeconds(
          gamingSession
        );

      setRemainingSeconds(
        Math.max(0, seconds)
      );
    };

    updateTimer();

    const timer =
      window.setInterval(
        updateTimer,
        1000
      );

    return () => {
      window.clearInterval(timer);
    };
  }, [
    gamingSession,
    getRemainingSeconds,
  ]);

  // =========================================================
  // TIMER FORMAT
  // =========================================================

  const minutes =
    Math.floor(
      remainingSeconds / 60
    );

  const seconds =
    remainingSeconds % 60;

  const formattedTime =
    `${String(minutes).padStart(2, "0")}:${String(
      seconds
    ).padStart(2, "0")}`;

  // =========================================================
  // ERROR SCREEN
  // =========================================================

  if (error) {
    return (
      <main className="gaming-page">
        <div className="gaming-empty-card">
          <div className="gaming-empty-icon" aria-hidden="true">
            <Gamepad2 size={28} />
          </div>

          <p className="gaming-empty-eyebrow">
            {settings.restaurantName} Gaming Zone
          </p>

          <h1>
            {!gamingSession ? "Start a Gaming Session" : "Gaming Unavailable"}
          </h1>

          <p className="gaming-empty-desc">
            {!gamingSession
              ? "Games are unlocked automatically when you place a Dine-In, Partner Lodge Room Service, or Waiting Lounge order. Open Gaming Lounge from your Order Confirmation or My Orders page."
              : error}
          </p>

          <div className="gaming-preview-grid">
            {[...singlePlayerGames, ...multiplayerGames].map((game) => (
              <div key={game.id} className="gaming-preview-tile">
                <strong>{game.name}</strong>
                <small>
                  {game.category === "single-player"
                    ? "Single Player"
                    : "Multiplayer"}{" "}
                  — {game.description}
                </small>
              </div>
            ))}
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "center",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <Link to="/menu" className="gaming-primary-link">
              Order Food to Play
              <ArrowRight size={16} />
            </Link>

            <Link to="/orders" className="gaming-secondary-btn">
              View My Orders
            </Link>
          </div>
        </div>
      </main>
    );
  }

  // =========================================================
  // SAFETY
  // =========================================================

  if (!gamingSession || !order) {
    return null;
  }

  // =========================================================
  // SESSION STATES
  // =========================================================

  const isClosing =
    gamingSession.status === "closing";

  const isExpired =
    gamingSession.status === "expired";

  const isDisabledPlay = isClosing || isExpired || remainingSeconds <= 0;

  // =========================================================
  // MAIN UI
  // =========================================================

  return (
    <main className="gaming-page">
      <div className="gaming-shell">
        {/* HERO / ACTIVE SESSION BANNER */}
        <section className="gaming-hero-card">
          <div className="gaming-hero-left">
            <div className="gaming-hero-emblem" aria-hidden="true">
              <Gamepad2 size={26} />
            </div>

            <div>
              <span className="gaming-hero-eyebrow">
                <Sparkles size={13} />
                {settings.restaurantName} Arcade Lounge
              </span>

              <h1>{settings.restaurantName} Gaming Zone</h1>

              <p className="gaming-hero-sub">
                Enjoy complimentary solo &amp; table multiplayer games while your
                fresh bakery &amp; kitchen order is prepared.
              </p>

              <div className="gaming-session-meta">
                <span className="gaming-session-chip">
                  Order #{order.id}
                </span>
                <span className="gaming-session-chip">
                  {order.type === "dine-in"
                    ? `Dine-In${order.tableId ? ` · Table ${order.tableId}` : ""}`
                    : order.type === "room-service"
                      ? `Room Service${order.roomServiceName ? ` · ${order.roomServiceName}` : ""}`
                      : "Waiting Lounge"}
                </span>
              </div>
            </div>
          </div>

          <div
            className={`gaming-timer-card ${
              isExpired ? "is-expired" : isClosing ? "is-closing" : ""
            }`}
          >
            <span className="gaming-timer-label">
              {isExpired
                ? "Session Ended"
                : isClosing
                  ? "Closing Countdown"
                  : "Session Time Left"}
            </span>
            <span className="gaming-timer-value">
              <Clock
                size={18}
                style={{
                  display: "inline",
                  marginRight: "6px",
                  verticalAlign: "-2px",
                }}
              />
              {isExpired ? "00:00" : formattedTime}
            </span>
          </div>
        </section>

        {/* CLOSING MESSAGE */}
        {isClosing && (
          <div className="gaming-alert warning" role="status">
            <AlertTriangle size={20} style={{ flexShrink: 0 }} />
            <div>
              <strong>Final Gaming Countdown:</strong> Your session is ending
              soon. Finish active rounds; new games cannot be started.
            </div>
          </div>
        )}

        {isExpired && (
          <div className="gaming-alert danger" role="status">
            <AlertTriangle size={20} style={{ flexShrink: 0 }} />
            <div>
              <strong>Gaming Session Ended:</strong> Place a new order or ask
              staff if you need assistance.
            </div>
          </div>
        )}

        {/* SINGLE PLAYER */}
        <section className="gaming-section">
          <div className="gaming-section-head">
            <h2>Single Player Challenges</h2>
            <span className="gaming-section-badge">
              <Gamepad2 size={13} />
              {singlePlayerGames.length} Solo Games
            </span>
          </div>

          <div className="gaming-grid">
            {singlePlayerGames.map((game) => (
              <article key={game.id} className="gaming-card">
                <div>
                  <div className="gaming-card-top">
                    <div className="gaming-card-icon" aria-hidden="true">
                      <Gamepad2 size={20} />
                    </div>
                    <span className="gaming-card-mode">Single Player</span>
                  </div>

                  <h3>{game.name}</h3>
                  <p>{game.description}</p>
                </div>

                <button
                  type="button"
                  className="gaming-play-btn"
                  disabled={isDisabledPlay}
                  onClick={() =>
                    navigate(
                      `/games/single?session=${encodeURIComponent(
                        gamingSession.id,
                      )}&game=${encodeURIComponent(game.id)}`,
                    )
                  }
                >
                  <Play size={15} />
                  Play Now
                </button>
              </article>
            ))}
          </div>
        </section>

        {/* MULTIPLAYER */}
        <section className="gaming-section">
          <div className="gaming-section-head">
            <h2>Multiplayer Table Games</h2>
            <span className="gaming-section-badge">
              <Users size={13} />
              {multiplayerGames.length} Group Games
            </span>
          </div>

          {multiplayerGames.length === 0 ? (
            <div className="gaming-card">
              <p>Multiplayer games are coming soon.</p>
            </div>
          ) : (
            <div className="gaming-grid">
              {multiplayerGames.map((game) => (
                <article key={game.id} className="gaming-card">
                  <div>
                    <div className="gaming-card-top">
                      <div className="gaming-card-icon" aria-hidden="true">
                        <Users size={20} />
                      </div>
                      <span className="gaming-card-mode">Multiplayer</span>
                    </div>

                    <h3>{game.name}</h3>
                    <p>{game.description}</p>
                  </div>

                  <button
                    type="button"
                    className="gaming-play-btn"
                    disabled={isDisabledPlay}
                    onClick={() => {
                      const encodedSession = encodeURIComponent(gamingSession.id);
                      const encodedGame = encodeURIComponent(game.id);
                      navigate(
                        `/games/multiplayer?session=${encodedSession}&game=${encodedGame}`,
                      );
                    }}
                  >
                    <Play size={15} />
                    Play Together
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* FOOTER NAVIGATION */}
        <div className="gaming-footer-actions">
          <Link
            to={`/orders/${encodeURIComponent(order.id)}`}
            className="gaming-secondary-btn"
          >
            <ArrowLeft size={15} />
            Back to Order #{order.id}
          </Link>

          <Link to="/menu" className="gaming-secondary-btn">
            Explore Menu
            <ArrowRight size={15} />
          </Link>
        </div>
      </div>
    </main>
  );
}