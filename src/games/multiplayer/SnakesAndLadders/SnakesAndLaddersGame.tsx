import { useMemo, useState } from "react";

type SnakesAndLaddersGameProps = {
  isPlayable: boolean;
};

const LADDERS: Record<number, number> = {
  4: 25,
  13: 46,
  33: 49,
  42: 63,
  50: 69,
  62: 81,
  74: 92,
};

const SNAKES: Record<number, number> = {
  27: 5,
  40: 3,
  43: 18,
  54: 31,
  66: 45,
  76: 58,
  89: 53,
  99: 41,
};

const PLAYERS = [
  { name: "Player 1", color: "#d63b3b" },
  { name: "Player 2", color: "#2b6cb0" },
  { name: "Player 3", color: "#278c4f" },
  { name: "Player 4", color: "#d49a1a" },
];

export default function SnakesAndLaddersGame({
  isPlayable,
}: SnakesAndLaddersGameProps) {
  const [playerCount, setPlayerCount] = useState<2 | 3 | 4>(2);
  const [positions, setPositions] = useState<number[]>([1, 1]);
  const [turn, setTurn] = useState(0);
  const [lastDice, setLastDice] = useState<number | null>(null);
  const [winnerIndex, setWinnerIndex] = useState<number | null>(null);
  const [message, setMessage] = useState("Player 1's turn — roll the dice!");

  // Build 10x10 serpentine board (top row 100..91, bottom row 1..10).
  const boardSquares = useMemo(() => {
    const cells: number[] = [];
    for (let rowFromTop = 0; rowFromTop < 10; rowFromTop += 1) {
      const rowFromBottom = 9 - rowFromTop;
      const base = rowFromBottom * 10;
      const leftToRight = rowFromBottom % 2 === 0;
      for (let col = 0; col < 10; col += 1) {
        cells.push(leftToRight ? base + col + 1 : base + (10 - col));
      }
    }
    return cells;
  }, []);

  function resetGame(nextCount: 2 | 3 | 4 = playerCount) {
    setPlayerCount(nextCount);
    setPositions(Array.from({ length: nextCount }, () => 1));
    setTurn(0);
    setLastDice(null);
    setWinnerIndex(null);
    setMessage("Player 1's turn — roll the dice!");
  }

  function handleRoll() {
    if (!isPlayable || winnerIndex !== null) return;

    const rolled = Math.floor(Math.random() * 6) + 1;
    setLastDice(rolled);

    const currentPos = positions[turn];
    let nextPos = currentPos + rolled;
    let note = `${PLAYERS[turn].name} rolled ${rolled}`;

    if (nextPos > 100) {
      nextPos = currentPos;
      note += " — needs exact number to finish!";
    } else if (LADDERS[nextPos]) {
      const climbedTo = LADDERS[nextPos];
      note += ` and climbed a ladder (${nextPos} → ${climbedTo})!`;
      nextPos = climbedTo;
    } else if (SNAKES[nextPos]) {
      const slidTo = SNAKES[nextPos];
      note += ` and slid down a snake (${nextPos} → ${slidTo})!`;
      nextPos = slidTo;
    } else {
      note += ` and moved to ${nextPos}.`;
    }

    const updatedPositions = positions.map((pos, idx) =>
      idx === turn ? nextPos : pos,
    );
    setPositions(updatedPositions);

    if (nextPos === 100) {
      setWinnerIndex(turn);
      setMessage(`${PLAYERS[turn].name} reached 100 and won!`);
      return;
    }

    const nextTurn = rolled === 6 ? turn : (turn + 1) % playerCount;
    setTurn(nextTurn);
    setMessage(
      rolled === 6
        ? `${note} Bonus roll for ${PLAYERS[turn].name}!`
        : `${note} ${PLAYERS[nextTurn].name}'s turn.`,
    );
  }

  return (
    <div
      style={{
        maxWidth: "700px",
        margin: "0 auto",
        padding: "20px",
        borderRadius: "18px",
        background: "#ffffff",
        border: "1px solid #e6ddd2",
        boxShadow: "0 10px 28px rgba(33, 26, 21, 0.06)",
      }}
    >
      {/* Controls */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
          marginBottom: "14px",
        }}
      >
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <strong style={{ fontSize: "13px", color: "#493322" }}>Players:</strong>
          {([2, 3, 4] as const).map((count) => (
            <button
              key={count}
              type="button"
              onClick={() => resetGame(count)}
              style={{
                padding: "6px 12px",
                borderRadius: "8px",
                border: "1px solid #d8cfc3",
                background: playerCount === count ? "#211a15" : "#faf7f2",
                color: playerCount === count ? "#f3d7a8" : "#493322",
                fontWeight: 700,
                fontSize: "12px",
                cursor: "pointer",
              }}
            >
              {count}P
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => resetGame(playerCount)}
          style={{
            padding: "7px 14px",
            borderRadius: "8px",
            border: "1px solid #d8cfc3",
            background: "#fff",
            color: "#493322",
            fontWeight: 700,
            fontSize: "12px",
            cursor: "pointer",
          }}
        >
          New Match
        </button>
      </div>

      {/* Turn & Roll */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "12px",
          padding: "13px 16px",
          borderRadius: "14px",
          background: "#211a15",
          color: "#ffffff",
          marginBottom: "14px",
        }}
      >
        <span style={{ fontSize: "13px", fontWeight: 700, color: "#f5efe6", flex: 1 }}>
          {message}
        </span>

        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <div
            style={{
              width: "40px",
              height: "40px",
              borderRadius: "10px",
              display: "grid",
              placeItems: "center",
              background: "#f8f5ef",
              color: "#211a15",
              fontSize: "17px",
              fontWeight: 800,
              border: "2px solid #d9b27c",
            }}
          >
            {lastDice ?? "-"}
          </div>

          <button
            type="button"
            disabled={!isPlayable || winnerIndex !== null}
            onClick={handleRoll}
            style={{
              padding: "10px 18px",
              borderRadius: "10px",
              border: "none",
              background: !isPlayable || winnerIndex !== null ? "#6b5d52" : "#d9b27c",
              color: "#211a15",
              fontWeight: 800,
              fontSize: "13px",
              cursor: !isPlayable || winnerIndex !== null ? "not-allowed" : "pointer",
            }}
          >
            {winnerIndex !== null ? `${PLAYERS[winnerIndex].name} Won!` : "Roll Dice"}
          </button>
        </div>
      </div>

      {/* 10x10 Board */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(10, minmax(0, 1fr))",
          border: "2px solid #211a15",
          borderRadius: "10px",
          overflow: "hidden",
        }}
      >
        {boardSquares.map((sq) => {
          const ladderDest = LADDERS[sq];
          const snakeDest = SNAKES[sq];
          const occupants = positions
            .map((pos, idx) => (pos === sq ? idx : -1))
            .filter((idx) => idx >= 0);

          const bg = ladderDest
            ? "#e8f6ed"
            : snakeDest
              ? "#fdeceb"
              : sq === 100
                ? "#f5e3be"
                : sq % 2 === 0
                  ? "#faf7f2"
                  : "#ffffff";

          return (
            <div
              key={sq}
              style={{
                minHeight: "44px",
                padding: "3px",
                background: bg,
                border: "1px solid #e6ddd2",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                fontSize: "10px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: "2px" }}>
                <strong style={{ color: "#493322" }}>{sq}</strong>
                {ladderDest && (
                  <span style={{ color: "#1d7a42", fontWeight: 800 }}>
                    ↑{ladderDest}
                  </span>
                )}
                {snakeDest && (
                  <span style={{ color: "#b42318", fontWeight: 800 }}>
                    ↓{snakeDest}
                  </span>
                )}
              </div>

              {occupants.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "2px" }}>
                  {occupants.map((playerIdx) => (
                    <span
                      key={playerIdx}
                      title={PLAYERS[playerIdx].name}
                      style={{
                        width: "12px",
                        height: "12px",
                        borderRadius: "50%",
                        background: PLAYERS[playerIdx].color,
                        border: "1.5px solid #ffffff",
                        boxShadow: "0 1px 2px rgba(0,0,0,0.3)",
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Player Legend */}
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          flexWrap: "wrap",
          gap: "10px",
          marginTop: "14px",
        }}
      >
        {PLAYERS.slice(0, playerCount).map((player, idx) => (
          <span
            key={player.name}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "6px 12px",
              borderRadius: "999px",
              background: turn === idx ? "#211a15" : "#faf7f2",
              color: turn === idx ? "#f3d7a8" : "#493322",
              border: "1px solid #d8cfc3",
              fontSize: "12px",
              fontWeight: 700,
            }}
          >
            <span
              style={{
                width: "10px",
                height: "10px",
                borderRadius: "50%",
                background: player.color,
              }}
            />
            {player.name}: #{positions[idx]}
          </span>
        ))}
      </div>
    </div>
  );
}
