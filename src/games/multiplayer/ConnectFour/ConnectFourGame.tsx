import { useState } from "react";

type ConnectFourGameProps = {
  isPlayable: boolean;
};

type Disc = "R" | "G" | null;

const ROWS = 6;
const COLS = 7;

function createEmptyGrid(): Disc[][] {
  return Array.from({ length: ROWS }, () => Array<Disc>(COLS).fill(null));
}

function findWinningCells(
  grid: Disc[][],
): Array<[number, number]> | null {
  const directions: Array<[number, number]> = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];

  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const player = grid[r][c];
      if (!player) continue;

      for (const [dr, dc] of directions) {
        const line: Array<[number, number]> = [[r, c]];
        for (let step = 1; step < 4; step += 1) {
          const nr = r + dr * step;
          const nc = c + dc * step;
          if (
            nr >= 0 &&
            nr < ROWS &&
            nc >= 0 &&
            nc < COLS &&
            grid[nr][nc] === player
          ) {
            line.push([nr, nc]);
          } else {
            break;
          }
        }
        if (line.length === 4) {
          return line;
        }
      }
    }
  }

  return null;
}

export default function ConnectFourGame({ isPlayable }: ConnectFourGameProps) {
  const [grid, setGrid] = useState<Disc[][]>(() => createEmptyGrid());
  const [currentPlayer, setCurrentPlayer] = useState<"R" | "G">("R");
  const [winningCells, setWinningCells] = useState<Array<[number, number]>>([]);
  const [winner, setWinner] = useState<"R" | "G" | null>(null);
  const [isDraw, setIsDraw] = useState(false);
  const [scores, setScores] = useState({ R: 0, G: 0 });

  function handleColumnDrop(col: number) {
    if (!isPlayable || winner || isDraw) return;

    let targetRow = -1;
    for (let r = ROWS - 1; r >= 0; r -= 1) {
      if (!grid[r][col]) {
        targetRow = r;
        break;
      }
    }

    if (targetRow === -1) return;

    const nextGrid = grid.map((row) => [...row]);
    nextGrid[targetRow][col] = currentPlayer;
    setGrid(nextGrid);

    const winLine = findWinningCells(nextGrid);
    if (winLine) {
      setWinningCells(winLine);
      setWinner(currentPlayer);
      setScores((prev) => ({
        ...prev,
        [currentPlayer]: prev[currentPlayer] + 1,
      }));
      return;
    }

    const boardFull = nextGrid[0].every((cell) => cell !== null);
    if (boardFull) {
      setIsDraw(true);
      return;
    }

    setCurrentPlayer(currentPlayer === "R" ? "G" : "R");
  }

  function startNewRound() {
    setGrid(createEmptyGrid());
    setCurrentPlayer("R");
    setWinningCells([]);
    setWinner(null);
    setIsDraw(false);
  }

  function resetScores() {
    startNewRound();
    setScores({ R: 0, G: 0 });
  }

  const winningKeySet = new Set(winningCells.map(([r, c]) => `${r}-${c}`));

  return (
    <div
      style={{
        maxWidth: "520px",
        margin: "0 auto",
        padding: "22px",
        borderRadius: "18px",
        background: "#ffffff",
        border: "1px solid #e6ddd2",
        boxShadow: "0 10px 28px rgba(33, 26, 21, 0.06)",
      }}
    >
      {/* Scoreboard */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          marginBottom: "16px",
        }}
      >
        <div
          style={{
            flex: 1,
            padding: "10px 14px",
            borderRadius: "12px",
            background: "#fdecec",
            border: "1px solid #e58d8d",
            textAlign: "center",
          }}
        >
          <small style={{ display: "block", fontWeight: 700, color: "#9b2226" }}>
            Player 1 (Crimson)
          </small>
          <strong style={{ fontSize: "20px", color: "#211a15" }}>{scores.R}</strong>
        </div>

        <div
          style={{
            flex: 1,
            padding: "10px 14px",
            borderRadius: "12px",
            background: "#fef6df",
            border: "1px solid #e2be69",
            textAlign: "center",
          }}
        >
          <small style={{ display: "block", fontWeight: 700, color: "#9c6b08" }}>
            Player 2 (Gold)
          </small>
          <strong style={{ fontSize: "20px", color: "#211a15" }}>{scores.G}</strong>
        </div>
      </div>

      {/* Status */}
      <div
        style={{
          padding: "11px 14px",
          borderRadius: "10px",
          background: "#211a15",
          color: "#f3d7a8",
          fontWeight: 700,
          fontSize: "14px",
          textAlign: "center",
          marginBottom: "16px",
        }}
      >
        {winner
          ? `${winner === "R" ? "Player 1 (Crimson)" : "Player 2 (Gold)"} wins!`
          : isDraw
            ? "It's a draw!"
            : `${currentPlayer === "R" ? "Player 1 (Crimson)" : "Player 2 (Gold)"}'s turn — tap a column`}
      </div>

      {/* 7x6 Board */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))`,
          gap: "8px",
          padding: "12px",
          borderRadius: "16px",
          background: "#2b211a",
          border: "2px solid #d9b27c",
        }}
      >
        {grid.map((row, r) =>
          row.map((disc, c) => {
            const isWinCell = winningKeySet.has(`${r}-${c}`);
            const bg =
              disc === "R" ? "#d63b3b" : disc === "G" ? "#e4b23c" : "#f7f4ef";

            return (
              <button
                key={`${r}-${c}`}
                type="button"
                disabled={!isPlayable || Boolean(winner) || isDraw || Boolean(grid[0][c])}
                onClick={() => handleColumnDrop(c)}
                aria-label={`Drop disc in column ${c + 1}`}
                style={{
                  aspectRatio: "1 / 1",
                  width: "100%",
                  borderRadius: "50%",
                  background: bg,
                  border: isWinCell
                    ? "3px solid #ffffff"
                    : "2px solid rgba(0, 0, 0, 0.25)",
                  boxShadow: isWinCell ? "0 0 0 2px #f3d7a8" : "none",
                  cursor:
                    isPlayable && !winner && !isDraw && !grid[0][c]
                      ? "pointer"
                      : "default",
                }}
              />
            );
          }),
        )}
      </div>

      {/* Actions */}
      <div style={{ display: "flex", gap: "10px", marginTop: "16px" }}>
        <button
          type="button"
          onClick={startNewRound}
          style={{
            flex: 1,
            padding: "10px 14px",
            borderRadius: "10px",
            border: "none",
            background: "#211a15",
            color: "#f3d7a8",
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          New Round
        </button>

        <button
          type="button"
          onClick={resetScores}
          style={{
            flex: 1,
            padding: "10px 14px",
            borderRadius: "10px",
            border: "1px solid #d8cfc3",
            background: "#fff",
            color: "#493322",
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          Reset Scores
        </button>
      </div>
    </div>
  );
}
