import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { useGaming } from "../../context/GamingContext";
import { useOrder } from "../../context/OrderContext";
import { multiplayerGames } from "../../games/gameRegistry";
import {
  ConnectFourGame,
  LudoGame,
  ReactionBattleGame,
  SnakesAndLaddersGame,
  TicTacToeGame,
} from "../../games/multiplayer";
import { GameHeader, GameTimer } from "../../games/shared";

import "./GamingPage.css";


export default function MultiplayerGamePage() {
  const [searchParams] = useSearchParams();

  const {
    getGamingSessionById,
    getGamingSessionByOrderId,
    getRemainingSeconds,
  } = useGaming();

  const { getOrderById } = useOrder();

  const sessionId = searchParams.get("session");
  const orderId = searchParams.get("order");
  const gameId = searchParams.get("game");

  const [remainingSeconds, setRemainingSeconds] = useState(0);

  const gamingSession = sessionId
    ? getGamingSessionById(sessionId)
    : orderId
      ? getGamingSessionByOrderId(orderId)
      : undefined;

  const order = gamingSession
    ? getOrderById(gamingSession.orderId)
    : orderId
      ? getOrderById(orderId)
      : undefined;

  const selectedGame = multiplayerGames.find(
    (game) => game.id === gameId,
  );

  useEffect(() => {
    if (!gamingSession) {
      return;
    }

    const updateTimer = () => {
      setRemainingSeconds(getRemainingSeconds(gamingSession));
    };

    updateTimer();

    const interval = window.setInterval(updateTimer, 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, [gamingSession, getRemainingSeconds]);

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

  if (!selectedGame) {
    return (
      <main className="gaming-play-page">
        <div className="gaming-empty-card">
          <h1>Game Not Available</h1>
          <p className="gaming-empty-desc">
            This multiplayer game could not be found in the game registry.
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

  const isExpired =
    gamingSession.status === "expired" ||
    gamingSession.status === "cancelled" ||
    remainingSeconds <= 0;

  const isClosing = gamingSession.status === "closing";

  const isPlayable =
    gamingSession.status === "active" &&
    remainingSeconds > 0;

  const renderMultiplayerGame = (playable: boolean) => {
    switch (selectedGame.id) {
      case "ludo":
        return <LudoGame isPlayable={playable} />;
      case "connect-four":
        return <ConnectFourGame isPlayable={playable} />;
      case "snakes-and-ladders":
        return <SnakesAndLaddersGame isPlayable={playable} />;
      case "reaction-battle":
        return <ReactionBattleGame isPlayable={playable} />;
      case "tic-tac-toe":
        return <TicTacToeGame isPlayable={playable} />;
      default:
        return null;
    }
  };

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

          <GameTimer remainingSeconds={remainingSeconds} />
        </div>

        <GameHeader
          title={selectedGame.name}
          description={selectedGame.description}
          category="multiplayer"
        />

        {isExpired ? (
          <section className="gaming-alert danger" role="status">
            <AlertTriangle size={20} style={{ flexShrink: 0 }} />
            <div>
              <strong>Gaming Session Ended:</strong> Your gaming session has ended.
            </div>
          </section>
        ) : isClosing ? (
          <section className="gaming-play-stage">
            <div className="gaming-alert warning" style={{ marginBottom: "18px" }}>
              <AlertTriangle size={20} style={{ flexShrink: 0 }} />
              <div>
                <strong>Final Countdown:</strong> Your gaming session is in its final closing period. You can finish your current round, but new gameplay should not be started.
              </div>
            </div>

            {renderMultiplayerGame(false)}
          </section>
        ) : (
          <section className="gaming-play-stage">
            {renderMultiplayerGame(isPlayable)}
          </section>
        )}
      </div>
    </main>
  );
}