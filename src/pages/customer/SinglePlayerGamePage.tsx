
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, AlertTriangle } from "lucide-react";

import { useGaming } from "../../context/GamingContext";
import { useOrder } from "../../context/OrderContext";

import { singlePlayerGames } from "../../games/gameRegistry";

import {
  Game2048,
  MemoryMatchGame,
  TargetTapGame,
} from "../../games/single-player";

import {
  GameHeader,
  GameTimer,
} from "../../games/shared";

import "./GamingPage.css";

export default function SinglePlayerGamePage() {
  // =======================================================
  // URL PARAMETERS
  // =======================================================

  const [searchParams] = useSearchParams();

  // =======================================================
  // GAMING CONTEXT
  // =======================================================

  const {
    getGamingSessionById,
    getGamingSessionByOrderId,
    getRemainingSeconds,
  } = useGaming();

  // =======================================================
  // ORDER CONTEXT
  // =======================================================

  const { getOrderById } = useOrder();

  // =======================================================
  // READ URL PARAMETERS
  // =======================================================

  const sessionId = searchParams.get("session");
  const orderId = searchParams.get("order");
  const gameId = searchParams.get("game");

  // =======================================================
  // FIND GAMING SESSION
  // =======================================================

  const gamingSession = sessionId
    ? getGamingSessionById(sessionId)
    : orderId
      ? getGamingSessionByOrderId(orderId)
      : undefined;

  // =======================================================
  // FIND RELATED ORDER
  // =======================================================

  const order = gamingSession
    ? getOrderById(gamingSession.orderId)
    : orderId
      ? getOrderById(orderId)
      : undefined;

  // =======================================================
  // FIND SELECTED GAME
  // =======================================================

  const selectedGame = singlePlayerGames.find(
    (game) => game.id === gameId,
  );

  // =======================================================
  // TIMER STATE
  // =======================================================
  //
  // Store the session ID together with its timer value.
  // This prevents a previous session's timer from being
  // displayed while a different session is initializing.
  //
  // =======================================================

  const [timerSnapshot, setTimerSnapshot] = useState<{
    sessionId: string;
    remainingSeconds: number;
  } | null>(null);

  // Only use timer data belonging to the current session.
  const remainingSeconds =
    gamingSession &&
    timerSnapshot?.sessionId === gamingSession.id
      ? timerSnapshot.remainingSeconds
      : null;

  // =======================================================
  // GAMING TIMER
  // =======================================================

  useEffect(() => {
    if (!gamingSession) {
      return;
    }

    const updateTimer = () => {
      setTimerSnapshot({
        sessionId: gamingSession.id,
        remainingSeconds: getRemainingSeconds(gamingSession),
      });
    };

    // Initialize immediately.
    updateTimer();

    // Continue updating every second.
    const interval = window.setInterval(
      updateTimer,
      1000,
    );

    return () => {
      window.clearInterval(interval);
    };
  }, [
    gamingSession,
    getRemainingSeconds,
  ]);

  // =======================================================
  // GAMING SESSION NOT FOUND
  // =======================================================

  if (!gamingSession) {
    return (
      <main className="gaming-play-page">
        <div className="gaming-empty-card">
          <h1>Gaming Session Not Found</h1>
          <p className="gaming-empty-desc">
            The gaming session could not be found or may no longer be available.
          </p>
          <Link to="/games" className="gaming-primary-link">
            Return to Gaming Zone
          </Link>
        </div>
      </main>
    );
  }

  // =======================================================
  // ORDER NOT FOUND
  // =======================================================

  if (!order) {
    return (
      <main className="gaming-play-page">
        <div className="gaming-empty-card">
          <h1>Order Not Found</h1>
          <p className="gaming-empty-desc">
            The order connected to this gaming session could not be found.
          </p>
          <Link to="/orders" className="gaming-primary-link">
            View My Orders
          </Link>
        </div>
      </main>
    );
  }

  // =======================================================
  // SESSION / ORDER VALIDATION
  // =======================================================

  if (gamingSession.orderId !== order.id) {
    return (
      <main className="gaming-play-page">
        <div className="gaming-empty-card">
          <h1>Invalid Gaming Session</h1>
          <p className="gaming-empty-desc">
            This gaming session does not belong to the selected order.
          </p>
          <Link to="/games" className="gaming-primary-link">
            Return to Gaming Zone
          </Link>
        </div>
      </main>
    );
  }

  // =======================================================
  // ORDER TYPE VALIDATION
  // =======================================================

  if (
    order.type !== "dine-in" &&
    order.type !== "room-service" &&
    order.type !== "waiting-lounge"
  ) {
    return (
      <main className="gaming-play-page">
        <div className="gaming-empty-card">
          <h1>Gaming Not Available</h1>
          <p className="gaming-empty-desc">
            Gaming is available only for dine-in, room-service, and
            waiting-lounge orders.
          </p>
          <Link to="/orders" className="gaming-primary-link">
            View My Orders
          </Link>
        </div>
      </main>
    );
  }

  // =======================================================
  // GAME VALIDATION
  // =======================================================

  if (!selectedGame) {
    return (
      <main className="gaming-play-page">
        <div className="gaming-empty-card">
          <h1>Game Not Available</h1>
          <p className="gaming-empty-desc">
            This single-player game could not be found in the game registry.
          </p>
          <Link
            to={`/games?session=${encodeURIComponent(gamingSession.id)}`}
            className="gaming-primary-link"
          >
            Back to Games
          </Link>
        </div>
      </main>
    );
  }

  // =======================================================
  // TIMER INITIALIZATION
  // =======================================================

  const timerInitialized = remainingSeconds !== null;

  // =======================================================
  // SESSION STATUS
  // =======================================================

  const isExpired =
    gamingSession.status === "expired" ||
    gamingSession.status === "cancelled" ||
    (timerInitialized && remainingSeconds <= 0);

  const isClosing = gamingSession.status === "closing";

  const isPlayable =
    gamingSession.status === "active" &&
    timerInitialized &&
    remainingSeconds > 0;

  // =======================================================
  // RENDER
  // =======================================================

  return (
    <main className="gaming-play-page">
      <div className="gaming-play-shell">
        <div className="gaming-play-topbar">
          <Link
            to={`/games?session=${encodeURIComponent(gamingSession.id)}`}
            className="gaming-secondary-btn"
          >
            <ArrowLeft size={15} />
            All Games
          </Link>

          <GameTimer remainingSeconds={remainingSeconds ?? 0} />
        </div>

        <GameHeader
          title={selectedGame.name}
          description={selectedGame.description}
          category="single-player"
        />

        {!timerInitialized && (
          <section className="gaming-play-stage">
            <p>Loading gaming timer...</p>
          </section>
        )}

        {timerInitialized && isExpired && (
          <section className="gaming-alert danger" role="status">
            <AlertTriangle size={20} style={{ flexShrink: 0 }} />
            <div>
              <strong>Gaming Session Ended:</strong> Your gaming session has ended.
            </div>
          </section>
        )}

        {timerInitialized && !isExpired && isClosing && (
          <section className="gaming-play-stage">
            <div className="gaming-alert warning" style={{ marginBottom: "18px" }}>
              <AlertTriangle size={20} style={{ flexShrink: 0 }} />
              <div>
                <strong>Final Countdown:</strong> Your gaming session is in its final closing period. New gameplay cannot be started.
              </div>
            </div>

            {selectedGame.id === "target-tap" && (
              <TargetTapGame isPlayable={false} />
            )}

            {selectedGame.id === "memory-match" && (
              <MemoryMatchGame isPlayable={false} />
            )}

            {selectedGame.id === "cafe-2048" && (
              <Game2048 isPlayable={false} />
            )}
          </section>
        )}

        {timerInitialized && !isExpired && !isClosing && (
          <section className="gaming-play-stage">
            {selectedGame.id === "target-tap" && (
              <TargetTapGame isPlayable={isPlayable} />
            )}

            {selectedGame.id === "memory-match" && (
              <MemoryMatchGame isPlayable={isPlayable} />
            )}

            {selectedGame.id === "cafe-2048" && (
              <Game2048 isPlayable={isPlayable} />
            )}
          </section>
        )}
      </div>
    </main>
  );
}
