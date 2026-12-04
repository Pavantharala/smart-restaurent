import { useMemo, useState } from "react";

type LudoGameProps = {
  isPlayable: boolean;
};

type PlayerColor = "red" | "green" | "yellow" | "blue";

interface PlayerConfig {
  color: PlayerColor;
  label: string;
  hex: string;
  lightHex: string;
  startIndex: number;
  homeStretch: Array<[number, number]>;
  goalCell: [number, number];
  yardCells: Array<[number, number]>;
}

// 52-cell clockwise outer loop on a 15x15 Ludo board (0-indexed).
const MAIN_TRACK: Array<[number, number]> = [
  [6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7],
  [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14],
  [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7],
  [14, 6], [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0],
];

const SAFE_TRACK_INDICES = new Set([1, 9, 14, 22, 27, 35, 40, 48]);

const PLAYER_CONFIGS: Record<PlayerColor, PlayerConfig> = {
  red: {
    color: "red",
    label: "Red",
    hex: "#d63b3b",
    lightHex: "#fde8e8",
    startIndex: 1,
    homeStretch: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
    goalCell: [7, 6],
    yardCells: [[1, 1], [1, 3], [3, 1], [3, 3]],
  },
  green: {
    color: "green",
    label: "Green",
    hex: "#278c4f",
    lightHex: "#e6f6ec",
    startIndex: 14,
    homeStretch: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
    goalCell: [6, 7],
    yardCells: [[1, 11], [1, 13], [3, 11], [3, 13]],
  },
  yellow: {
    color: "yellow",
    label: "Yellow",
    hex: "#d49a1a",
    lightHex: "#fef7e0",
    startIndex: 27,
    homeStretch: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
    goalCell: [7, 8],
    yardCells: [[11, 11], [11, 13], [13, 11], [13, 13]],
  },
  blue: {
    color: "blue",
    label: "Blue",
    hex: "#2b6cb0",
    lightHex: "#e8f1fb",
    startIndex: 40,
    homeStretch: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
    goalCell: [8, 7],
    yardCells: [[11, 1], [11, 3], [13, 1], [13, 3]],
  },
};

const PLAYER_COUNT_ORDER: Record<2 | 3 | 4, PlayerColor[]> = {
  2: ["red", "yellow"],
  3: ["red", "green", "yellow"],
  4: ["red", "green", "yellow", "blue"],
};

const GOAL_STEP = 56;

function createInitialTokens(
  activeColors: PlayerColor[],
  tokensPerPlayer: number,
): Record<PlayerColor, number[]> {
  const state: Record<PlayerColor, number[]> = {
    red: [],
    green: [],
    yellow: [],
    blue: [],
  };

  for (const color of activeColors) {
    state[color] = Array.from({ length: tokensPerPlayer }, () => -1);
  }

  return state;
}

function getTrackIndex(color: PlayerColor, step: number): number | null {
  if (step < 0 || step > 50) return null;
  return (PLAYER_CONFIGS[color].startIndex + step) % 52;
}

function getTokenBoardCoord(
  color: PlayerColor,
  step: number,
  tokenIndex: number,
): [number, number] {
  const cfg = PLAYER_CONFIGS[color];
  if (step === -1) {
    return cfg.yardCells[tokenIndex] ?? cfg.yardCells[0];
  }
  if (step <= 50) {
    return MAIN_TRACK[(cfg.startIndex + step) % 52];
  }
  if (step <= 55) {
    return cfg.homeStretch[step - 51];
  }
  return cfg.goalCell;
}

function canTokenMove(step: number, diceValue: number): boolean {
  if (step === GOAL_STEP) return false;
  if (step === -1) return diceValue === 6;
  return step + diceValue <= GOAL_STEP;
}

function cellKey(row: number, col: number): string {
  return `${row}-${col}`;
}

export default function LudoGame({ isPlayable }: LudoGameProps) {
  const [playerCount, setPlayerCount] = useState<2 | 3 | 4>(2);
  const [tokensPerPlayer, setTokensPerPlayer] = useState<2 | 4>(2);
  const activeColors = PLAYER_COUNT_ORDER[playerCount];

  const [tokens, setTokens] = useState<Record<PlayerColor, number[]>>(() =>
    createInitialTokens(PLAYER_COUNT_ORDER[2], 2),
  );
  const [turnIndex, setTurnIndex] = useState(0);
  const [diceValue, setDiceValue] = useState<number | null>(null);
  const [hasRolled, setHasRolled] = useState(false);
  const [winner, setWinner] = useState<PlayerColor | null>(null);
  const [statusText, setStatusText] = useState("Red's turn — roll the dice!");

  const currentColor = activeColors[turnIndex % activeColors.length];
  const currentConfig = PLAYER_CONFIGS[currentColor];

  const playableTokenIndices = useMemo(() => {
    if (!hasRolled || diceValue === null || winner) return [];
    return (tokens[currentColor] ?? [])
      .map((step, index) => (canTokenMove(step, diceValue) ? index : -1))
      .filter((index) => index >= 0);
  }, [hasRolled, diceValue, winner, tokens, currentColor]);

  // Precompute cell coordinates for fast board rendering.
  const coordMetadata = useMemo(() => {
    const trackCoordMap = new Map<string, number>();
    MAIN_TRACK.forEach(([r, c], idx) => {
      trackCoordMap.set(cellKey(r, c), idx);
    });

    const homeStretchMap = new Map<string, PlayerColor>();
    (Object.keys(PLAYER_CONFIGS) as PlayerColor[]).forEach((color) => {
      PLAYER_CONFIGS[color].homeStretch.forEach(([r, c]) => {
        homeStretchMap.set(cellKey(r, c), color);
      });
    });

    return { trackCoordMap, homeStretchMap };
  }, []);

  const tokensAtCoord = useMemo(() => {
    const map = new Map<
      string,
      Array<{ color: PlayerColor; tokenIndex: number; step: number }>
    >();

    for (const color of activeColors) {
      const list = tokens[color] ?? [];
      list.forEach((step, tokenIndex) => {
        const [r, c] = getTokenBoardCoord(color, step, tokenIndex);
        const key = cellKey(r, c);
        const existing = map.get(key) ?? [];
        existing.push({ color, tokenIndex, step });
        map.set(key, existing);
      });
    }

    return map;
  }, [activeColors, tokens]);

  function resetGame(
    nextPlayerCount: 2 | 3 | 4 = playerCount,
    nextTokensPerPlayer: 2 | 4 = tokensPerPlayer,
  ) {
    const colors = PLAYER_COUNT_ORDER[nextPlayerCount];
    setPlayerCount(nextPlayerCount);
    setTokensPerPlayer(nextTokensPerPlayer);
    setTokens(createInitialTokens(colors, nextTokensPerPlayer));
    setTurnIndex(0);
    setDiceValue(null);
    setHasRolled(false);
    setWinner(null);
    setStatusText(`${PLAYER_CONFIGS[colors[0]].label}'s turn — roll the dice!`);
  }

  function advanceTurn(extraTurn: boolean, nextMessagePrefix: string) {
    setDiceValue(null);
    setHasRolled(false);

    if (extraTurn) {
      setStatusText(`${nextMessagePrefix} Bonus turn for ${currentConfig.label}!`);
      return;
    }

    const nextIdx = (turnIndex + 1) % activeColors.length;
    const nextColor = activeColors[nextIdx];
    setTurnIndex(nextIdx);
    setStatusText(
      `${nextMessagePrefix} ${PLAYER_CONFIGS[nextColor].label}'s turn — roll the dice!`,
    );
  }

  function handleRollDice() {
    if (!isPlayable || hasRolled || winner) return;

    const rolled = Math.floor(Math.random() * 6) + 1;
    setDiceValue(rolled);
    setHasRolled(true);

    const movable = (tokens[currentColor] ?? []).filter((step) =>
      canTokenMove(step, rolled),
    );

    if (movable.length === 0) {
      const nextIdx = (turnIndex + 1) % activeColors.length;
      const nextColor = activeColors[nextIdx];
      window.setTimeout(() => {
        setDiceValue(null);
        setHasRolled(false);
        setTurnIndex(nextIdx);
        setStatusText(
          `${currentConfig.label} rolled ${rolled} (no valid move). ${PLAYER_CONFIGS[nextColor].label}'s turn!`,
        );
      }, 650);
      return;
    }

    setStatusText(
      `${currentConfig.label} rolled ${rolled}! Tap a highlighted token to move.`,
    );
  }

  function handleTokenMove(color: PlayerColor, tokenIndex: number) {
    if (
      !isPlayable ||
      winner ||
      !hasRolled ||
      diceValue === null ||
      color !== currentColor
    ) {
      return;
    }

    const currentStep = tokens[color]?.[tokenIndex];
    if (currentStep === undefined || !canTokenMove(currentStep, diceValue)) {
      return;
    }

    const nextStep = currentStep === -1 ? 0 : currentStep + diceValue;
    const nextTokens: Record<PlayerColor, number[]> = {
      red: [...tokens.red],
      green: [...tokens.green],
      yellow: [...tokens.yellow],
      blue: [...tokens.blue],
    };
    nextTokens[color][tokenIndex] = nextStep;

    let captured = false;
    const targetTrackIndex = getTrackIndex(color, nextStep);

    if (
      targetTrackIndex !== null &&
      !SAFE_TRACK_INDICES.has(targetTrackIndex)
    ) {
      for (const opponent of activeColors) {
        if (opponent === color) continue;

        nextTokens[opponent] = nextTokens[opponent].map((oppStep) => {
          const oppTrack = getTrackIndex(opponent, oppStep);
          if (oppTrack === targetTrackIndex) {
            captured = true;
            return -1;
          }
          return oppStep;
        });
      }
    }

    setTokens(nextTokens);

    const hasWon = nextTokens[color].every((step) => step === GOAL_STEP);
    if (hasWon) {
      setWinner(color);
      setDiceValue(null);
      setHasRolled(false);
      setStatusText(`${currentConfig.label} wins the match!`);
      return;
    }

    const reachedHome = nextStep === GOAL_STEP;
    const extraTurn = diceValue === 6 || captured || reachedHome;
    const actionNote = captured
      ? `${currentConfig.label} captured an opponent!`
      : reachedHome
        ? `${currentConfig.label} brought a token home!`
        : `${currentConfig.label} moved ${currentStep === -1 ? "out of base" : `${diceValue} steps`}.`;

    advanceTurn(extraTurn, actionNote);
  }

  function getCellStyle(row: number, col: number): {
    bg: string;
    border: string;
    isSafe: boolean;
    yardColor?: PlayerColor;
  } {
    // 4 Corner Yards (6x6)
    if (row < 6 && col < 6) {
      const inner = row >= 1 && row <= 4 && col >= 1 && col <= 4;
      return {
        bg: inner ? "#ffffff" : PLAYER_CONFIGS.red.hex,
        border: inner ? "1px solid #f2c2c2" : "1px solid transparent",
        isSafe: false,
        yardColor: "red",
      };
    }
    if (row < 6 && col > 8) {
      const inner = row >= 1 && row <= 4 && col >= 10 && col <= 13;
      return {
        bg: inner ? "#ffffff" : PLAYER_CONFIGS.green.hex,
        border: inner ? "1px solid #bce2cb" : "1px solid transparent",
        isSafe: false,
        yardColor: "green",
      };
    }
    if (row > 8 && col > 8) {
      const inner = row >= 10 && row <= 13 && col >= 10 && col <= 13;
      return {
        bg: inner ? "#ffffff" : PLAYER_CONFIGS.yellow.hex,
        border: inner ? "1px solid #f4df9e" : "1px solid transparent",
        isSafe: false,
        yardColor: "yellow",
      };
    }
    if (row > 8 && col < 6) {
      const inner = row >= 10 && row <= 13 && col >= 1 && col <= 4;
      return {
        bg: inner ? "#ffffff" : PLAYER_CONFIGS.blue.hex,
        border: inner ? "1px solid #bfd7f2" : "1px solid transparent",
        isSafe: false,
        yardColor: "blue",
      };
    }

    // Center 3x3 Home Goal
    if (row >= 6 && row <= 8 && col >= 6 && col <= 8) {
      if (row === 7 && col === 6) {
        return { bg: PLAYER_CONFIGS.red.hex, border: "1px solid #fff", isSafe: false };
      }
      if (row === 6 && col === 7) {
        return { bg: PLAYER_CONFIGS.green.hex, border: "1px solid #fff", isSafe: false };
      }
      if (row === 7 && col === 8) {
        return { bg: PLAYER_CONFIGS.yellow.hex, border: "1px solid #fff", isSafe: false };
      }
      if (row === 8 && col === 7) {
        return { bg: PLAYER_CONFIGS.blue.hex, border: "1px solid #fff", isSafe: false };
      }
      return { bg: "#292019", border: "1px solid #d9b27c", isSafe: false };
    }

    const key = cellKey(row, col);
    const stretchColor = coordMetadata.homeStretchMap.get(key);
    if (stretchColor) {
      return {
        bg: PLAYER_CONFIGS[stretchColor].lightHex,
        border: `1px solid ${PLAYER_CONFIGS[stretchColor].hex}`,
        isSafe: true,
      };
    }

    const trackIdx = coordMetadata.trackCoordMap.get(key);
    if (trackIdx === 1) {
      return { bg: PLAYER_CONFIGS.red.lightHex, border: "1px solid #d8d0c6", isSafe: true };
    }
    if (trackIdx === 14) {
      return { bg: PLAYER_CONFIGS.green.lightHex, border: "1px solid #d8d0c6", isSafe: true };
    }
    if (trackIdx === 27) {
      return { bg: PLAYER_CONFIGS.yellow.lightHex, border: "1px solid #d8d0c6", isSafe: true };
    }
    if (trackIdx === 40) {
      return { bg: PLAYER_CONFIGS.blue.lightHex, border: "1px solid #d8d0c6", isSafe: true };
    }

    const isSafe = trackIdx !== undefined && SAFE_TRACK_INDICES.has(trackIdx);
    return {
      bg: isSafe ? "#f5efe6" : "#ffffff",
      border: "1px solid #e2d9ce",
      isSafe,
    };
  }

  return (
    <div
      style={{
        maxWidth: "760px",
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
          gap: "12px",
          marginBottom: "16px",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
          <strong style={{ fontSize: "13px", color: "#493322" }}>Players:</strong>
          {([2, 3, 4] as const).map((count) => (
            <button
              key={count}
              type="button"
              onClick={() => resetGame(count, tokensPerPlayer)}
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

          <strong style={{ fontSize: "13px", color: "#493322", marginLeft: "6px" }}>Mode:</strong>
          {([2, 4] as const).map((modeTokens) => (
            <button
              key={modeTokens}
              type="button"
              onClick={() => resetGame(playerCount, modeTokens)}
              style={{
                padding: "6px 12px",
                borderRadius: "8px",
                border: "1px solid #d8cfc3",
                background: tokensPerPlayer === modeTokens ? "#211a15" : "#faf7f2",
                color: tokensPerPlayer === modeTokens ? "#f3d7a8" : "#493322",
                fontWeight: 700,
                fontSize: "12px",
                cursor: "pointer",
              }}
            >
              {modeTokens === 2 ? "Quick (2 Tokens)" : "Classic (4 Tokens)"}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => resetGame(playerCount, tokensPerPlayer)}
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

      {/* Turn & Dice Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "12px",
          padding: "14px 16px",
          borderRadius: "14px",
          background: "#211a15",
          color: "#ffffff",
          marginBottom: "16px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 }}>
          <span
            style={{
              width: "14px",
              height: "14px",
              borderRadius: "50%",
              background: currentConfig.hex,
              border: "2px solid #ffffff",
              flexShrink: 0,
            }}
          />
          <span style={{ fontSize: "13px", fontWeight: 700, color: "#f5efe6" }}>
            {statusText}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <div
            style={{
              width: "42px",
              height: "42px",
              borderRadius: "10px",
              display: "grid",
              placeItems: "center",
              background: "#f8f5ef",
              color: "#211a15",
              fontSize: "18px",
              fontWeight: 800,
              border: "2px solid #d9b27c",
            }}
          >
            {diceValue ?? "-"}
          </div>

          <button
            type="button"
            disabled={!isPlayable || hasRolled || Boolean(winner)}
            onClick={handleRollDice}
            style={{
              padding: "10px 18px",
              borderRadius: "10px",
              border: "none",
              background: !isPlayable || hasRolled || winner ? "#6b5d52" : "#d9b27c",
              color: "#211a15",
              fontWeight: 800,
              fontSize: "13px",
              cursor: !isPlayable || hasRolled || winner ? "not-allowed" : "pointer",
            }}
          >
            {winner ? `${PLAYER_CONFIGS[winner].label} Won!` : "Roll Dice"}
          </button>
        </div>
      </div>

      {/* 15x15 Ludo Board */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(15, minmax(0, 1fr))",
          aspectRatio: "1 / 1",
          width: "100%",
          maxWidth: "540px",
          margin: "0 auto",
          border: "2px solid #211a15",
          borderRadius: "10px",
          overflow: "hidden",
          background: "#fff",
        }}
      >
        {Array.from({ length: 15 }, (_, row) =>
          Array.from({ length: 15 }, (_, col) => {
            const key = cellKey(row, col);
            const cellStyle = getCellStyle(row, col);
            const cellTokens = tokensAtCoord.get(key) ?? [];

            return (
              <div
                key={key}
                style={{
                  position: "relative",
                  background: cellStyle.bg,
                  border: cellStyle.border,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexWrap: "wrap",
                  gap: "1px",
                  padding: "1px",
                  boxSizing: "border-box",
                }}
              >
                {cellStyle.isSafe && cellTokens.length === 0 && (
                  <span style={{ fontSize: "9px", color: "#9c8770", lineHeight: 1 }}>
                    ★
                  </span>
                )}

                {cellTokens.map(({ color, tokenIndex }) => {
                  const cfg = PLAYER_CONFIGS[color];
                  const isMovable =
                    color === currentColor &&
                    playableTokenIndices.includes(tokenIndex);

                  return (
                    <button
                      key={`${color}-${tokenIndex}`}
                      type="button"
                      onClick={() => handleTokenMove(color, tokenIndex)}
                      disabled={!isMovable}
                      title={`${cfg.label} token ${tokenIndex + 1}`}
                      style={{
                        width: cellTokens.length > 1 ? "44%" : "74%",
                        height: cellTokens.length > 1 ? "44%" : "74%",
                        minWidth: "10px",
                        minHeight: "10px",
                        padding: 0,
                        borderRadius: "50%",
                        background: cfg.hex,
                        border: isMovable
                          ? "2px solid #111111"
                          : "1.5px solid #ffffff",
                        boxShadow: isMovable
                          ? "0 0 0 2px #f3d7a8"
                          : "0 1px 2px rgba(0,0,0,0.35)",
                        cursor: isMovable ? "pointer" : "default",
                        transform: isMovable ? "scale(1.12)" : "scale(1)",
                      }}
                    />
                  );
                })}
              </div>
            );
          }),
        )}
      </div>

      {/* Finished Counts */}
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          flexWrap: "wrap",
          gap: "10px",
          marginTop: "14px",
        }}
      >
        {activeColors.map((color) => {
          const cfg = PLAYER_CONFIGS[color];
          const homeCount = (tokens[color] ?? []).filter(
            (step) => step === GOAL_STEP,
          ).length;

          return (
            <div
              key={color}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "6px 12px",
                borderRadius: "999px",
                background: cfg.lightHex,
                border: `1px solid ${cfg.hex}`,
                fontSize: "12px",
                fontWeight: 700,
                color: "#211a15",
              }}
            >
              <span
                style={{
                  width: "10px",
                  height: "10px",
                  borderRadius: "50%",
                  background: cfg.hex,
                }}
              />
              {cfg.label}: {homeCount}/{tokensPerPlayer} Home
            </div>
          );
        })}
      </div>
    </div>
  );
}
