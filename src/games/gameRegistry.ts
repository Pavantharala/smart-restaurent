
import type { GameDefinition } from "./shared/gameTypes";

export const singlePlayerGames: GameDefinition[] = [
  {
    id: "target-tap",
    name: "Target Tap",
    description: "Tap the moving target as many times as possible.",
    category: "single-player",
  },
  {
    id: "memory-match",
    name: "Memory Match",
    description: "Find all matching pairs with as few moves as possible.",
    category: "single-player",
  },
  {
    id: "cafe-2048",
    name: "2048 Slide",
    description: "Merge matching number tiles to reach 2048.",
    category: "single-player",
  },
];

export const multiplayerGames: GameDefinition[] = [
  {
    id: "ludo",
    name: "Mini Ludo",
    description: "Classic 2 to 4 player pass-and-play table Ludo.",
    category: "multiplayer",
  },
  {
    id: "connect-four",
    name: "Connect Four",
    description: "Drop discs and connect four in a row against a friend.",
    category: "multiplayer",
  },
  {
    id: "snakes-and-ladders",
    name: "Snakes & Ladders",
    description: "Race to square 100 with 2 to 4 players at your table.",
    category: "multiplayer",
  },
  {
    id: "reaction-battle",
    name: "Reaction Battle",
    description: "Compete with another player in a fast reaction game.",
    category: "multiplayer",
  },
  {
    id: "tic-tac-toe",
    name: "Tic-Tac-Toe",
    description: "Play a classic two-player X and O game.",
    category: "multiplayer",
  },
];

export const allGames: GameDefinition[] = [
  ...singlePlayerGames,
  ...multiplayerGames,
];
