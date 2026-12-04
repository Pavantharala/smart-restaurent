import { useCallback, useEffect, useState } from "react";

type Game2048Props = {
  isPlayable: boolean;
};

type Grid = number[][];
type Direction = "up" | "down" | "left" | "right";

function spawnTile(grid: Grid): Grid {
  const emptyCells: Array<[number, number]> = [];
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      if (grid[r][c] === 0) emptyCells.push([r, c]);
    }
  }
  if (emptyCells.length === 0) return grid;

  const [r, c] = emptyCells[Math.floor(Math.random() * emptyCells.length)];
  const next = grid.map((row) => [...row]);
  next[r][c] = Math.random() < 0.9 ? 2 : 4;
  return next;
}

function createInitialGrid(): Grid {
  const empty = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  return spawnTile(spawnTile(empty));
}

function slideRowLeft(row: number[]): { nextRow: number[]; gained: number; moved: boolean } {
  const compact = row.filter((v) => v !== 0);
  const merged: number[] = [];
  let gained = 0;

  for (let i = 0; i < compact.length; i += 1) {
    if (compact[i] === compact[i + 1]) {
      const sum = compact[i] * 2;
      merged.push(sum);
      gained += sum;
      i += 1;
    } else {
      merged.push(compact[i]);
    }
  }

  while (merged.length < 4) merged.push(0);
  const moved = merged.some((v, idx) => v !== row[idx]);
  return { nextRow: merged, gained, moved };
}

function rotateClockwise(grid: Grid): Grid {
  return grid[0].map((_, c) => grid.map((row) => row[c]).reverse());
}

function moveGrid(
  grid: Grid,
  direction: Direction,
): { nextGrid: Grid; gained: number; moved: boolean } {
  let rotated = grid.map((r) => [...r]);
  const rotationsNeeded: Record<Direction, number> = {
    left: 0,
    down: 1,
    right: 2,
    up: 3,
  };

  for (let i = 0; i < rotationsNeeded[direction]; i += 1) {
    rotated = rotateClockwise(rotated);
  }

  let totalGained = 0;
  let anyMoved = false;
  const slid = rotated.map((row) => {
    const { nextRow, gained, moved } = slideRowLeft(row);
    totalGained += gained;
    if (moved) anyMoved = true;
    return nextRow;
  });

  let restored = slid;
  for (let i = 0; i < (4 - rotationsNeeded[direction]) % 4; i += 1) {
    restored = rotateClockwise(restored);
  }

  return { nextGrid: restored, gained: totalGained, moved: anyMoved };
}

function hasAnyMove(grid: Grid): boolean {
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      if (grid[r][c] === 0) return true;
      if (r < 3 && grid[r][c] === grid[r + 1][c]) return true;
      if (c < 3 && grid[r][c] === grid[r][c + 1]) return true;
    }
  }
  return false;
}

const TILE_COLORS: Record<number, { bg: string; fg: string }> = {
  0: { bg: "#ebe4da", fg: "transparent" },
  2: { bg: "#f8f5ef", fg: "#211a15" },
  4: { bg: "#f0e5d1", fg: "#211a15" },
  8: { bg: "#e4bd84", fg: "#211a15" },
  16: { bg: "#d99b52", fg: "#ffffff" },
  32: { bg: "#c9743b", fg: "#ffffff" },
  64: { bg: "#b84f2c", fg: "#ffffff" },
  128: { bg: "#9e7c2f", fg: "#ffffff" },
  256: { bg: "#87631f", fg: "#ffffff" },
  512: { bg: "#6c4b14", fg: "#ffffff" },
  1024: { bg: "#493322", fg: "#f3d7a8" },
  2048: { bg: "#211a15", fg: "#f5d9a8" },
};

export default function Game2048({ isPlayable }: Game2048Props) {
  const [grid, setGrid] = useState<Grid>(() => createInitialGrid());
  const [score, setScore] = useState(0);
  const [bestScore, setBestScore] = useState(0);
  const [gameOver, setGameOver] = useState(false);

  const handleMove = useCallback(
    (direction: Direction) => {
      if (!isPlayable || gameOver) return;

      const { nextGrid, gained, moved } = moveGrid(grid, direction);
      if (!moved) return;

      const spawned = spawnTile(nextGrid);
      const nextScore = score + gained;

      setGrid(spawned);
      setScore(nextScore);
      setBestScore((prev) => Math.max(prev, nextScore));

      if (!hasAnyMove(spawned)) {
        setGameOver(true);
      }
    },
    [isPlayable, gameOver, grid, score],
  );

  useEffect(() => {
    if (!isPlayable) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const keyMap: Record<string, Direction> = {
        ArrowUp: "up",
        w: "up",
        W: "up",
        ArrowDown: "down",
        s: "down",
        S: "down",
        ArrowLeft: "left",
        a: "left",
        A: "left",
        ArrowRight: "right",
        d: "right",
        D: "right",
      };

      const direction = keyMap[event.key];
      if (!direction) return;

      event.preventDefault();
      handleMove(direction);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isPlayable, handleMove]);

  function reset() {
    setGrid(createInitialGrid());
    setScore(0);
    setGameOver(false);
  }

  return (
    <div
      style={{
        maxWidth: "420px",
        margin: "0 auto",
        padding: "22px",
        borderRadius: "18px",
        background: "#ffffff",
        border: "1px solid #e6ddd2",
        boxShadow: "0 10px 28px rgba(33, 26, 21, 0.06)",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "10px",
          marginBottom: "16px",
        }}
      >
        <div style={{ display: "flex", gap: "10px" }}>
          <div
            style={{
              padding: "8px 14px",
              borderRadius: "10px",
              background: "#211a15",
              color: "#ffffff",
              textAlign: "center",
            }}
          >
            <small style={{ display: "block", fontSize: "10px", color: "#d9b27c" }}>
              SCORE
            </small>
            <strong style={{ fontSize: "17px" }}>{score}</strong>
          </div>

          <div
            style={{
              padding: "8px 14px",
              borderRadius: "10px",
              background: "#faf7f2",
              border: "1px solid #dfd4c8",
              color: "#211a15",
              textAlign: "center",
            }}
          >
            <small style={{ display: "block", fontSize: "10px", color: "#776b5d" }}>
              BEST
            </small>
            <strong style={{ fontSize: "17px" }}>{bestScore}</strong>
          </div>
        </div>

        <button
          type="button"
          onClick={reset}
          style={{
            padding: "10px 14px",
            borderRadius: "10px",
            border: "1px solid #d8cfc3",
            background: "#fff",
            color: "#493322",
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          New Game
        </button>
      </div>

      {gameOver && (
        <div
          style={{
            marginBottom: "12px",
            padding: "10px",
            borderRadius: "10px",
            background: "#fdecec",
            color: "#9b2226",
            fontWeight: 700,
            textAlign: "center",
          }}
        >
          No more moves! Final score: {score}
        </div>
      )}

      {/* 4x4 Grid */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
          gap: "10px",
          padding: "12px",
          borderRadius: "14px",
          background: "#b8aa99",
        }}
      >
        {grid.map((row, r) =>
          row.map((val, c) => {
            const palette = TILE_COLORS[val] ?? {
              bg: "#211a15",
              fg: "#f5d9a8",
            };

            return (
              <div
                key={`${r}-${c}`}
                style={{
                  aspectRatio: "1 / 1",
                  borderRadius: "10px",
                  display: "grid",
                  placeItems: "center",
                  background: palette.bg,
                  color: palette.fg,
                  fontSize: val >= 1000 ? "18px" : "22px",
                  fontWeight: 800,
                }}
              >
                {val > 0 ? val : ""}
              </div>
            );
          }),
        )}
      </div>

      {/* Mobile / Touch Directional Pad */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 64px)",
          justifyContent: "center",
          gap: "8px",
          marginTop: "16px",
        }}
      >
        <div />
        <button
          type="button"
          disabled={!isPlayable || gameOver}
          onClick={() => handleMove("up")}
          style={{
            padding: "10px",
            borderRadius: "10px",
            border: "1px solid #d8cfc3",
            background: "#faf7f2",
            fontWeight: 800,
            cursor: "pointer",
          }}
        >
          ↑
        </button>
        <div />
        <button
          type="button"
          disabled={!isPlayable || gameOver}
          onClick={() => handleMove("left")}
          style={{
            padding: "10px",
            borderRadius: "10px",
            border: "1px solid #d8cfc3",
            background: "#faf7f2",
            fontWeight: 800,
            cursor: "pointer",
          }}
        >
          ←
        </button>
        <button
          type="button"
          disabled={!isPlayable || gameOver}
          onClick={() => handleMove("down")}
          style={{
            padding: "10px",
            borderRadius: "10px",
            border: "1px solid #d8cfc3",
            background: "#faf7f2",
            fontWeight: 800,
            cursor: "pointer",
          }}
        >
          ↓
        </button>
        <button
          type="button"
          disabled={!isPlayable || gameOver}
          onClick={() => handleMove("right")}
          style={{
            padding: "10px",
            borderRadius: "10px",
            border: "1px solid #d8cfc3",
            background: "#faf7f2",
            fontWeight: 800,
            cursor: "pointer",
          }}
        >
          →
        </button>
      </div>
    </div>
  );
}
