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
      <div
        style={{
          minHeight: "70vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "32px 20px",
          background: "#f7f4ef",
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: "680px",
            padding: "36px 28px",
            borderRadius: "20px",
            background: "#fff",
            border: "1px solid #e8dfd3",
            boxShadow: "0 10px 28px rgba(56, 39, 25, 0.06)",
            textAlign: "center",
          }}
        >
          <p
            style={{
              margin: "0 0 8px",
              color: "#bd8b50",
              fontSize: "11px",
              fontWeight: 800,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
            }}
          >
            {settings.restaurantName} Gaming Zone
          </p>

          <h1 style={{ margin: "0 0 12px", color: "#493322" }}>
            {!gamingSession ? "Start a Gaming Session" : "Gaming Unavailable"}
          </h1>

          <p
            style={{
              margin: "0 auto 20px",
              maxWidth: "520px",
              color: "#6b5f54",
              lineHeight: 1.65,
            }}
          >
            {!gamingSession
              ? "Games are unlocked automatically when you place a Dine-In, Partner Lodge Room Service, or Waiting Lounge order. Open Gaming Lounge from your Order Confirmation or My Orders page."
              : error}
          </p>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: "12px",
              margin: "22px 0 26px",
              textAlign: "left",
            }}
          >
            {[...singlePlayerGames, ...multiplayerGames].map((game) => (
              <div
                key={game.id}
                style={{
                  padding: "14px",
                  borderRadius: "12px",
                  background: "#faf8f5",
                  border: "1px solid #eee6dd",
                }}
              >
                <strong style={{ display: "block", color: "#30251e", fontSize: "14px" }}>
                  {game.name}
                </strong>
                <small style={{ color: "#82766d", fontSize: "12px" }}>
                  {game.category === "single-player" ? "Single Player" : "Multiplayer"} — {game.description}
                </small>
              </div>
            ))}
          </div>

          <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: "12px" }}>
            <Link
              to="/menu"
              style={{
                padding: "11px 20px",
                borderRadius: "10px",
                background: "#493322",
                color: "#fff",
                fontWeight: 700,
                textDecoration: "none",
              }}
            >
              Order Food to Play
            </Link>

            <Link
              to="/orders"
              style={{
                padding: "11px 20px",
                borderRadius: "10px",
                background: "#fff",
                color: "#493322",
                border: "1px solid #dfd4c8",
                fontWeight: 700,
                textDecoration: "none",
              }}
            >
              View My Orders
            </Link>
          </div>
        </div>
      </div>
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

  // =========================================================
  // MAIN UI
  // =========================================================

  return (
    <div
      style={{
        minHeight: "100vh",
        padding: "24px",
        background: "#f5f5f5",
      }}
    >
      <div
        style={{
          maxWidth: "1100px",
          margin: "0 auto",
        }}
      >
        {/* ===================================================
            HEADER
            =================================================== */}

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "16px",
            flexWrap: "wrap",
            marginBottom: "28px",
          }}
        >
          <div>
            <h1
              style={{
                margin: 0,
              }}
            >
              {settings.restaurantName} Gaming
            </h1>

            <p
              style={{
                marginTop: "8px",
                color: "#666",
              }}
            >
              Choose a game and enjoy your session.
            </p>
          </div>

          {/* TIMER */}

          <div
            style={{
              padding: "12px 20px",
              borderRadius: "12px",
              background: isClosing
                ? "#fff3cd"
                : "#111",
              color: isClosing
                ? "#856404"
                : "#fff",
              fontWeight: 700,
              fontSize: "20px",
            }}
          >
            {isExpired
              ? "Ended"
              : isClosing
                ? `Closing: ${formattedTime}`
                : `Time: ${formattedTime}`}
          </div>
        </div>

        {/* ===================================================
            CLOSING MESSAGE
            =================================================== */}

        {isClosing && (
          <div
            style={{
              marginBottom: "24px",
              padding: "16px",
              borderRadius: "12px",
              background: "#fff3cd",
              border: "1px solid #ffe69c",
              textAlign: "center",
            }}
          >
            <strong>
              Final gaming countdown
            </strong>

            <p
              style={{
                margin: "6px 0 0",
              }}
            >
              Your session is ending soon.
              New games cannot be started.
            </p>
          </div>
        )}

        {/* ===================================================
            SINGLE PLAYER
            =================================================== */}

        <section>
          <h2>
            Single Player
          </h2>

          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(auto-fit, minmax(240px, 1fr))",
              gap: "16px",
              marginTop: "16px",
            }}
          >
            {singlePlayerGames.map(
              (game) => (
                <div
                  key={game.id}
                  style={{
                    padding: "22px",
                    borderRadius: "16px",
                    background: "#fff",
                    border: "1px solid #ddd",
                  }}
                >
                  <h3
                    style={{
                      margin: 0,
                    }}
                  >
                    {game.name}
                  </h3>

                  <p
                    style={{
                      marginTop: "10px",
                      color: "#666",
                    }}
                  >
                    {game.description}
                  </p>

                  <button
                    type="button"
                    disabled={
                      isClosing ||
                      isExpired ||
                      remainingSeconds <= 0
                    }
                    onClick={() =>
                      navigate(
                        `/games/single?session=${encodeURIComponent(
                          gamingSession.id
                        )}&game=${encodeURIComponent(
                          game.id
                        )}`
                      )
                    }
                    style={{
                      marginTop: "16px",
                      width: "100%",
                      padding: "11px",
                      borderRadius: "8px",
                      border: "none",
                      cursor:
                        isClosing ||
                        isExpired ||
                        remainingSeconds <= 0
                          ? "not-allowed"
                          : "pointer",
                    }}
                  >
                    Play
                  </button>
                </div>
              )
            )}
          </div>
        </section>

        {/* ===================================================
            MULTIPLAYER
            =================================================== */}

        <section
          style={{
            marginTop: "36px",
          }}
        >
          <h2>
            Multiplayer
          </h2>

          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(auto-fit, minmax(240px, 1fr))",
              gap: "16px",
              marginTop: "16px",
            }}
          >
            {multiplayerGames.length === 0 ? (
              <div
                style={{
                  padding: "22px",
                  borderRadius: "16px",
                  background: "#fff",
                  border: "1px solid #ddd",
                  color: "#666",
                }}
              >
                Multiplayer games are coming soon.
              </div>
            ) : (
              multiplayerGames.map(
                (game) => (
                  <div
                    key={game.id}
                    style={{
                      padding: "22px",
                      borderRadius: "16px",
                      background: "#fff",
                      border: "1px solid #ddd",
                    }}
                  >
                    <h3>
                      {game.name}
                    </h3>

                    <p
                      style={{
                        color: "#666",
                      }}
                    >
                      {game.description}
                    </p>

                    <button
                      type="button"
                      disabled={
                        isClosing ||
                        isExpired ||
                        remainingSeconds <= 0
                      }
                      onClick={() => {
                      const encodedSession = encodeURIComponent(
                        gamingSession.id
                      );

                      const encodedGame = encodeURIComponent(
                        game.id
                      );

                      navigate(
                        `/games/multiplayer?session=${encodedSession}&game=${encodedGame}`
                      );
                    }}
                      style={{
                        marginTop: "12px",
                        width: "100%",
                        padding: "11px",
                        borderRadius: "8px",
                        border: "none",
                        cursor:
                          isClosing ||
                          isExpired ||
                          remainingSeconds <= 0
                            ? "not-allowed"
                            : "pointer",
                      }}
                    >
                      Play
                    </button>
                  </div>
                )
              )
            )}
          </div>
        </section>

        {/* ===================================================
            EXIT
            =================================================== */}

        <div
          style={{
            marginTop: "32px",
          }}
        >
          <button
            type="button"
            onClick={() =>
              navigate("/")
            }
            style={{
              padding: "10px 18px",
              borderRadius: "8px",
              border: "1px solid #ccc",
              background: "#fff",
              cursor: "pointer",
            }}
          >
            Exit Gaming
          </button>
        </div>
      </div>
    </div>
  );
}