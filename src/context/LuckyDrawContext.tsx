
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { onAuthStateChanged } from "firebase/auth";
import { customerAuth, customerDb, db } from "../firebase";
import { useSettings } from "./SettingsContext";
import { useAuth } from "./AuthContext";


import {
  createFirestoreLuckyDrawEntry,
  subscribeToAdminLuckyDrawEntries,
  subscribeToCustomerLuckyDrawEntries,
  type FirestoreLuckyDrawEntry,
} from "../services/luckyDrawFirestore";



import {
  saveLuckyDrawCampaign,
  subscribeToLuckyDrawCampaign,
} from "../services/luckyDrawCampaignFirestore";

import {
  clearFirestoreLuckyDrawWinner,
  saveFirestoreLuckyDrawWinner,
  subscribeToLuckyDrawWinner,
} from "../services/luckyDrawWinnerFirestore";

import {
  deleteLuckyDrawPrizeFromFirestore,
  saveLuckyDrawPrizeToFirestore,
  subscribeToLuckyDrawPrizes,
} from "../services/luckyDrawPrizeFirestore";

import type {
  LuckyDrawConfig,
  LuckyDrawEntry,
  LuckyDrawEntryResult,
  LuckyDrawPrize,
  LuckyDrawWinner,
} from "../types/LuckyDraw";
import type { OrderType } from "../types/Order";

const ALL_LUCKY_DRAW_ORDER_TYPES: OrderType[] = [
  "dine-in",
  "waiting-lounge",
  "takeaway",
  "room-service",
];

// =========================================================
// STORAGE KEYS
// =========================================================



const PRIZES_STORAGE_KEY = "smart-cafe-lucky-draw-prizes";

// =========================================================
// ELIGIBLE ORDER TYPES
// =========================================================



// =========================================================
// DEFAULT CONFIGURATION
// =========================================================

export const DEFAULT_LUCKY_DRAW_CONFIG: LuckyDrawConfig = {
  ticketsPerEntry: 1,
  minimumSubtotal: 500,
  maximumSubtotal: 100000,
  minimumItemPrice: 0,
  maximumItemPrice: 100000,
  startDate: "",
  endDate: "",
  winnerCount: 1,
  eligibleOrderTypes: [...ALL_LUCKY_DRAW_ORDER_TYPES],
};

// =========================================================
// SAFE STORAGE HELPERS
// =========================================================

// Read browser storage safely.
function readStorage<T>(key: string, fallback: T): T {
  try {
    const saved = localStorage.getItem(key);
    return saved ? (JSON.parse(saved) as T) : fallback;
  } catch (error) {
    console.error(
      `Smart Cafe: Could not read ${key}.`,
      error,
    );

    return fallback;
  }
}

// Save browser storage safely.
function writeStorage<T>(key: string, value: T): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.error(
      `Smart Cafe: Could not save ${key}.`,
      error,
    );

    return false;
  }
}


// =========================================================
// PRIZE VALIDATION
// =========================================================

// Migrate older prizes by adding a prize type.
function loadPrizes(): LuckyDrawPrize[] {
  const saved = readStorage<unknown>(
    PRIZES_STORAGE_KEY,
    [],
  );

  if (!Array.isArray(saved)) {
    return [];
  }

  return saved
    .filter((prize: unknown) => {
      if (!prize || typeof prize !== "object") {
        return false;
      }

      const item = prize as Record<string, unknown>;

      return (
        typeof item.id === "string" &&
        item.id.trim().length > 0 &&
        typeof item.name === "string" &&
        item.name.trim().length > 0
      );
    })
    .map((prize: unknown) => {
      const item = prize as Record<string, unknown>;

      const value = Number(item.value);
      const quantity = Number(item.quantity);

      return {
        ...item,

        prizeType:
          item.prizeType === "menu-product"
            ? "menu-product"
            : "custom",

        description:
          typeof item.description === "string"
            ? item.description
            : "",

        value:
          Number.isFinite(value) && value >= 0
            ? value
            : 0,

        quantity:
          Number.isFinite(quantity) && quantity >= 1
            ? Math.floor(quantity)
            : 1,

        imageUrl:
          typeof item.imageUrl === "string"
            ? item.imageUrl
            : "",

        active:
          typeof item.active === "boolean"
            ? item.active
            : true,

        ...(typeof item.menuItemId === "string"
          ? { menuItemId: item.menuItemId }
          : {}),
      };
    }) as LuckyDrawPrize[];
}

// =========================================================
// CONTEXT TYPE
// =========================================================

interface LuckyDrawContextType {
  entries: LuckyDrawEntry[];
  previousRoundEntries: LuckyDrawEntry[];

  config: LuckyDrawConfig;

  prizes: LuckyDrawPrize[];

  enterLuckyDraw: (
    orderId: string,
  ) => Promise<LuckyDrawEntryResult>;

  hasEntered: (orderId: string) => boolean;

  updateConfig: (
  nextConfig: LuckyDrawConfig,
) => Promise<boolean>;

  addPrize: (
    prize: Omit<LuckyDrawPrize, "id">,
  ) => boolean;

  updatePrize: (
    prize: LuckyDrawPrize,
  ) => boolean;

  deletePrize: (
    prizeId: string,
  ) => boolean;

  winner: LuckyDrawWinner | null;

  drawWinner: () => Promise<LuckyDrawEntryResult>;

  announceWinner: (
    orderIdsOrSingle?: string | string[],
    winnerCountOverride?: number,
  ) => Promise<LuckyDrawEntryResult>;

  clearWinner: () => Promise<LuckyDrawEntryResult>;
}

// =========================================================
// CONTEXT
// =========================================================

const LuckyDrawContext =
  createContext<LuckyDrawContextType | undefined>(
    undefined,
  );

// =========================================================
// PROVIDER
// =========================================================

export function LuckyDrawProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { user, role, loading, continueAsGuest } = useAuth();

  const { settings } = useSettings();

    // =======================================================
  // STATE
  // =======================================================

  const [allEntries, setAllEntries] =
    useState<LuckyDrawEntry[]>([]);

  const [customerUid, setCustomerUid] = useState<string | null>(
    () => customerAuth.currentUser?.uid ?? null,
  );

  const [config, setConfig] =
  useState<LuckyDrawConfig>(DEFAULT_LUCKY_DRAW_CONFIG);

  const roundStartedAt =
    typeof config.roundStartedAt === "string"
      ? config.roundStartedAt.trim()
      : "";

  const effectiveRoundFloorMs = useMemo(() => {
    let floorMs = 0;
    if (roundStartedAt) {
      const roundMs = new Date(roundStartedAt).getTime();
      if (Number.isFinite(roundMs)) {
        floorMs = Math.max(floorMs, roundMs);
      }
    }
    const startDateStr =
      typeof config.startDate === "string" ? config.startDate.trim() : "";
    if (startDateStr) {
      const startMs = new Date(`${startDateStr}T00:00:00`).getTime();
      if (Number.isFinite(startMs)) {
        floorMs = Math.max(floorMs, startMs);
      }
    }
    return floorMs > 0 ? floorMs : null;
  }, [roundStartedAt, config.startDate]);

  const entries = useMemo(() => {
    if (effectiveRoundFloorMs === null) return allEntries;
    return allEntries.filter((entry) => {
      if (!entry.enteredAt) return false;
      const enteredMs = new Date(entry.enteredAt).getTime();
      return Number.isFinite(enteredMs) && enteredMs >= effectiveRoundFloorMs;
    });
  }, [allEntries, effectiveRoundFloorMs]);

  const previousRoundEntries = useMemo(() => {
    if (effectiveRoundFloorMs === null) return [];
    return allEntries.filter((entry) => {
      if (!entry.enteredAt) return false;
      const enteredMs = new Date(entry.enteredAt).getTime();
      return Number.isFinite(enteredMs) && enteredMs < effectiveRoundFloorMs;
    });
  }, [allEntries, effectiveRoundFloorMs]);

  const [prizes, setPrizes] =
    useState<LuckyDrawPrize[]>(loadPrizes);

  const [winner, setWinner] =
  useState<LuckyDrawWinner | null>(null);

  // Monitor the separate customer Firebase session.
  useEffect(() => {
    return onAuthStateChanged(customerAuth, (customerUser) => {
      setCustomerUid(customerUser?.uid ?? null);
    });
  }, []);

  // Convert shared Firestore records to the existing UI type.
  const mapFirestoreEntries = useCallback(
    (records: FirestoreLuckyDrawEntry[]): LuckyDrawEntry[] =>
      records.map((entry) => ({
        id: entry.orderId,
        orderId: entry.orderId,
        orderType: entry.orderType,
        subtotal: entry.subtotal,
        customerName: "Private",
        enteredAt:
          entry.enteredAt?.toDate().toISOString() ?? "",
        tickets: entry.tickets,
      })),
    [],
  );

    // Subscribe to the active Lucky Draw campaign.
  useEffect(() => {
    if (loading || user?.uid.startsWith("local-")) {
      return;
    }

    if (!user && !customerUid) {
      return;
    }

    const targetDb = user ? db : customerDb;

    const handleCampaignError = (error: Error) => {
      console.error(
        "[Smart Cafe] Lucky Draw campaign subscription failed:",
        error,
      );
    };

    return subscribeToLuckyDrawCampaign(
      setConfig,
      () => setConfig(DEFAULT_LUCKY_DRAW_CONFIG),
      handleCampaignError,
      targetDb,
    );
  }, [user, customerUid, loading]);

  // Subscribe to the correct shared entry list.
  useEffect(() => {
    if (loading || user?.uid.startsWith("local-")) {
      return;
    }

    const handleEntries = (
      records: FirestoreLuckyDrawEntry[],
    ) => {
      setAllEntries(mapFirestoreEntries(records));
    };

    const handleError = (error: Error) => {
      console.error(
        "[Smart Cafe] Lucky Draw entries subscription failed:",
        error,
      );
    };

    try {
      if (role === "admin" && user?.uid) {
        return subscribeToAdminLuckyDrawEntries(
          handleEntries,
          handleError,
        );
      }

      if (!customerUid) {
        return;
      }

      return subscribeToCustomerLuckyDrawEntries(
        customerUid,
        handleEntries,
        handleError,
        customerDb,
      );
    } catch (error) {
      handleError(
        error instanceof Error
          ? error
          : new Error("Unable to load Lucky Draw entries."),
      );
    }
  }, [user, customerUid, role, loading, mapFirestoreEntries]);

  // Subscribe to the official public winner announcement.
useEffect(() => {
  if (loading || user?.uid.startsWith("local-")) {
    return;
  }

  const targetDb = user ? db : customerDb;

  return subscribeToLuckyDrawWinner(
    setWinner,
    (error) => {
      console.error(
        "[Smart Cafe] Winner subscription failed:",
        error,
      );
    },
    targetDb,
  );
}, [user, loading]);

  // Subscribe to shared Lucky Draw prizes.
  useEffect(() => {
    if (loading || user?.uid.startsWith("local-")) {
      return;
    }

    if (!user && !customerUid) {
      return;
    }

    const targetDb = user ? db : customerDb;

    return subscribeToLuckyDrawPrizes(
      (remotePrizes) => {
        if (remotePrizes.length === 0) return;

        writeStorage(PRIZES_STORAGE_KEY, remotePrizes);
        setPrizes(remotePrizes);
      },
      (error) => {
        console.error(
          "[Smart Cafe] Lucky Draw prizes subscription failed:",
          error,
        );
      },
      targetDb,
    );
  }, [user, customerUid, loading]);
  // =======================================================
  // CHECK EXISTING LEGACY ENTRY
  // =======================================================

  const hasEntered = useCallback(
    (orderId: string) => {
      const id = orderId.trim();

      return (
        Boolean(id) &&
        allEntries.some((entry) => entry.orderId === id)
      );
    },
    [allEntries],
  );

  // =======================================================
  // UPDATE CONFIGURATION
  // =======================================================

  const updateConfig = useCallback(
  async (next: LuckyDrawConfig): Promise<boolean> => {
    if (role !== "admin" || !user?.uid) {
      return false;
    }

    const rawWinnerCount = Number(next.winnerCount ?? 1);
    const normalizedWinnerCount =
      Number.isSafeInteger(rawWinnerCount) && rawWinnerCount >= 1
        ? Math.min(50, rawWinnerCount)
        : 1;

    const normalizedOrderTypes = Array.isArray(next.eligibleOrderTypes)
      ? Array.from(
          new Set(
            next.eligibleOrderTypes.filter((t): t is OrderType =>
              ALL_LUCKY_DRAW_ORDER_TYPES.includes(t),
            ),
          ),
        )
      : [...ALL_LUCKY_DRAW_ORDER_TYPES];

    if (normalizedOrderTypes.length === 0) {
      return false;
    }

    const normalized: LuckyDrawConfig = {
      ticketsPerEntry: Number(next.ticketsPerEntry),
      minimumSubtotal: Number(next.minimumSubtotal),
      maximumSubtotal: Number(next.maximumSubtotal),
      minimumItemPrice: Number(next.minimumItemPrice),
      maximumItemPrice: Number(next.maximumItemPrice),
      startDate:
        typeof next.startDate === "string"
          ? next.startDate
          : "",
      endDate:
        typeof next.endDate === "string"
          ? next.endDate
          : "",
      winnerCount: normalizedWinnerCount,
      eligibleOrderTypes: normalizedOrderTypes,
      roundStartedAt:
        typeof next.roundStartedAt === "string"
          ? next.roundStartedAt
          : config.roundStartedAt ?? "",
    };

    const numbers = [
      normalized.minimumSubtotal,
      normalized.maximumSubtotal,
      normalized.minimumItemPrice,
      normalized.maximumItemPrice,
    ];

    if (
      !Number.isSafeInteger(normalized.ticketsPerEntry) ||
      normalized.ticketsPerEntry < 1 ||
      numbers.some(
        (number) =>
          !Number.isFinite(number) || number < 0,
      ) ||
      normalized.maximumSubtotal <
        normalized.minimumSubtotal ||
      normalized.maximumItemPrice <
        normalized.minimumItemPrice
    ) {
      return false;
    }

    if (
      normalized.startDate &&
      normalized.endDate &&
      normalized.endDate < normalized.startDate
    ) {
      return false;
    }

    try {
      await saveLuckyDrawCampaign(normalized, user.uid);

      setConfig(normalized);

      return true;
    } catch (error) {
      console.error(
        "[Smart Cafe] Could not save Lucky Draw campaign:",
        error,
      );

      return false;
    }
  },
  [role, user, config.roundStartedAt],
);

  // =======================================================
  // ADD PRIZE
  // =======================================================

  const addPrize = useCallback(
    (
      prize: Omit<LuckyDrawPrize, "id">,
    ): boolean => {
      const name = prize.name.trim();

      if (
        !name ||
        !Number.isFinite(prize.quantity) ||
        prize.quantity < 1 ||
        !Number.isFinite(prize.value) ||
        prize.value < 0
      ) {
        return false;
      }

      const newPrize: LuckyDrawPrize = {
        ...prize,

        id: `prize-${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 8)}`,

        name,

        description: prize.description.trim(),

        value: Math.max(
          0,
          Number(prize.value) || 0,
        ),

        quantity: Math.floor(prize.quantity),

        imageUrl: prize.imageUrl.trim(),
      };

      const updated = [...prizes, newPrize];

      if (
        !writeStorage(
          PRIZES_STORAGE_KEY,
          updated,
        )
      ) {
        return false;
      }

      setPrizes(updated);

      if (role === "admin" && user?.uid && !user.uid.startsWith("local-")) {
        void saveLuckyDrawPrizeToFirestore(newPrize, user.uid).catch(
          (error) => {
            console.error(
              "[Smart Cafe] Failed to save Lucky Draw prize to Firestore:",
              error,
            );
          },
        );
      }

      return true;
    },
    [prizes, role, user],
  );

  // =======================================================
  // UPDATE PRIZE
  // =======================================================

  const updatePrize = useCallback(
    (prize: LuckyDrawPrize): boolean => {
      if (
        !prize.name.trim() ||
        !Number.isFinite(prize.quantity) ||
        prize.quantity < 1 ||
        !Number.isFinite(prize.value) ||
        prize.value < 0
      ) {
        return false;
      }

      const existingPrize = prizes.find(
        (item) => item.id === prize.id,
      );

      if (!existingPrize) {
        return false;
      }

      const updated = prizes.map((existing) =>
        existing.id === prize.id
          ? {
              ...prize,

              name: prize.name.trim(),

              description: prize.description.trim(),

              value: Math.max(
                0,
                Number(prize.value) || 0,
              ),

              quantity: Math.floor(prize.quantity),

              imageUrl: prize.imageUrl.trim(),
            }
          : existing,
      );

      if (
        !writeStorage(
          PRIZES_STORAGE_KEY,
          updated,
        )
      ) {
        return false;
      }

      const updatedPrize = updated.find((item) => item.id === prize.id);

      setPrizes(updated);

      if (
        updatedPrize &&
        role === "admin" &&
        user?.uid &&
        !user.uid.startsWith("local-")
      ) {
        void saveLuckyDrawPrizeToFirestore(updatedPrize, user.uid).catch(
          (error) => {
            console.error(
              "[Smart Cafe] Failed to update Lucky Draw prize in Firestore:",
              error,
            );
          },
        );
      }

      return true;
    },
    [prizes, role, user],
  );

  // =======================================================
  // DELETE PRIZE
  // =======================================================

  const deletePrize = useCallback(
    (prizeId: string): boolean => {
      const updated = prizes.filter(
        (prize) => prize.id !== prizeId,
      );

      if (updated.length === prizes.length) {
        return false;
      }

      if (
        !writeStorage(
          PRIZES_STORAGE_KEY,
          updated,
        )
      ) {
        return false;
      }

      setPrizes(updated);

      if (role === "admin" && user?.uid && !user.uid.startsWith("local-")) {
        void deleteLuckyDrawPrizeFromFirestore(prizeId, user.uid).catch(
          (error) => {
            console.error(
              "[Smart Cafe] Failed to delete Lucky Draw prize from Firestore:",
              error,
            );
          },
        );
      }

      return true;
    },
    [prizes, role, user],
  );

  // =======================================================
  // ENTER OFFICIAL FIRESTORE LUCKY DRAW
  // =======================================================

  const enterLuckyDraw = useCallback(
    async (
      orderId: string,
    ): Promise<LuckyDrawEntryResult> => {
      if (loading) {
  return {
    success: false,
    message:
      "Authentication is still loading. Please wait a moment and try again.",
  };
}
      if (!settings.luckyDrawEnabled) {
        return {
          success: false,
          message: "Lucky Draw is currently disabled.",
        };
      }

      const rawTrimmed = orderId.trim();
      const normalizedId = /^(ar|sc)/i.test(rawTrimmed)
        ? rawTrimmed.toUpperCase()
        : rawTrimmed;

      if (!normalizedId) {
        return {
          success: false,
          message: "Please enter your order ID.",
        };
      }

      try {
        // Use the separate customer Firebase session for customer enrollment,
        // or the admin session only if an admin is testing their own order.
        const isStaffOrAdmin =
          role === "admin" || role === "staff" || role === "kitchen";

        let ownerUid = isStaffOrAdmin
          ? user?.uid
          : customerUid ?? customerAuth.currentUser?.uid;

        let targetDb = isStaffOrAdmin ? db : customerDb;

        if (!ownerUid) {
          ownerUid = await continueAsGuest();
          targetDb = customerDb;
        }

        // Firestore checks the real order and its owner.
        // New official entries do not store customer names.

        const tickets = await createFirestoreLuckyDrawEntry(
          normalizedId,
          ownerUid,
          targetDb,
        );

return {
  success: true,
  message:
    `Your Lucky Draw entry was recorded successfully! You received ${tickets} ${tickets === 1 ? "ticket" : "tickets"}.`,
};
      } catch (error) {
        console.error(
          "[Smart Cafe] Lucky Draw entry failed:",
          error,
        );

        const rawMsg =
          error instanceof Error
            ? error.message
            : "Could not record your entry. Please try again.";
        const friendlyMsg = rawMsg.toLowerCase().includes("missing or insufficient permissions")
          ? "Permission denied: Verify this order is Completed & Paid under your account (or POS counter receipt), and ensure latest Firestore rules are deployed."
          : rawMsg;

        return {
          success: false,
          message: friendlyMsg,
        };
      }
    },
    [
      settings.luckyDrawEnabled,
      role,
      user,
      customerUid,
      loading,
      continueAsGuest,
    ],
  );

  // =======================================================
// ADMIN-ONLY WEIGHTED WINNER DRAW
// =======================================================

const announceWinner = useCallback(
  async (
    explicitOrderIdsOrSingle?: string | string[],
    winnerCountOverride?: number,
  ): Promise<LuckyDrawEntryResult> => {
    if (role !== "admin" || !user?.uid) {
      return {
        success: false,
        message: "Only an Admin can announce the winner.",
      };
    }

    if (entries.length === 0) {
      return {
        success: false,
        message: "There are no eligible entries yet.",
      };
    }

    const rawExplicitList = Array.isArray(explicitOrderIdsOrSingle)
      ? explicitOrderIdsOrSingle
      : explicitOrderIdsOrSingle
        ? [explicitOrderIdsOrSingle]
        : [];
    const cleanedExplicitList = Array.from(
      new Set(rawExplicitList.map((id) => id.trim()).filter(Boolean)),
    );

    const requestedCount = Math.max(
      1,
      Math.min(50, Math.floor(Number(winnerCountOverride ?? config.winnerCount ?? 1) || 1)),
    );

    let chosenOrderIds: string[] = [];

    if (cleanedExplicitList.length > 0) {
      for (const id of cleanedExplicitList) {
        const matchingEntry = entries.find((entry) => entry.orderId === id);
        if (!matchingEntry) {
          return {
            success: false,
            message: `Selected order "${id}" is not in the Lucky Draw entries list.`,
          };
        }
      }
      chosenOrderIds = cleanedExplicitList;
    } else {
      const validEntries = entries.filter(
        (entry) =>
          Number.isSafeInteger(entry.tickets) &&
          entry.tickets > 0,
      );

      if (validEntries.length !== entries.length) {
        return {
          success: false,
          message: "Invalid ticket data. Please review the entries.",
        };
      }

      if (validEntries.length < requestedCount) {
        return {
          success: false,
          message: `Cannot draw ${requestedCount} unique winners because only ${validEntries.length} eligible order(s) have entered.`,
        };
      }

      const pool = [...validEntries];
      for (let round = 0; round < requestedCount; round += 1) {
        const poolTickets = pool.reduce((sum, e) => sum + e.tickets, 0);
        if (!Number.isSafeInteger(poolTickets) || poolTickets <= 0) {
          return {
            success: false,
            message: "The total ticket count is invalid.",
          };
        }
        let randomTicket = Math.floor(Math.random() * poolTickets);
        const pickedIdx = pool.findIndex((entry) => {
          if (randomTicket < entry.tickets) {
            return true;
          }
          randomTicket -= entry.tickets;
          return false;
        });
        if (pickedIdx < 0) {
          return {
            success: false,
            message: "Could not select winner(s). Please try again.",
          };
        }
        const [picked] = pool.splice(pickedIdx, 1);
        chosenOrderIds.push(picked.orderId);
      }
    }

    try {
      await saveFirestoreLuckyDrawWinner(
        chosenOrderIds,
        user.uid,
      );

      // Start a fresh Lucky Draw round so previous entries do not carry over
      // and pre-announcement orders cannot enroll into the upcoming draw.
      const nextRoundStartedAt = new Date().toISOString();
      const nextCampaignConfig: LuckyDrawConfig = {
        ticketsPerEntry: Number.isSafeInteger(Number(config.ticketsPerEntry)) && Number(config.ticketsPerEntry) > 0
          ? Number(config.ticketsPerEntry)
          : 1,
        minimumSubtotal: Math.max(0, Number(config.minimumSubtotal) || 0),
        maximumSubtotal: Math.max(
          Math.max(0, Number(config.minimumSubtotal) || 0),
          Number(config.maximumSubtotal) || 0,
        ),
        minimumItemPrice: Math.max(0, Number(config.minimumItemPrice) || 0),
        maximumItemPrice: Math.max(
          Math.max(0, Number(config.minimumItemPrice) || 0),
          Number(config.maximumItemPrice) || 0,
        ),
        startDate: typeof config.startDate === "string" ? config.startDate : "",
        endDate: typeof config.endDate === "string" ? config.endDate : "",
        winnerCount: requestedCount,
        eligibleOrderTypes:
          Array.isArray(config.eligibleOrderTypes) &&
          config.eligibleOrderTypes.length > 0
            ? config.eligibleOrderTypes
            : [...ALL_LUCKY_DRAW_ORDER_TYPES],
        roundStartedAt: nextRoundStartedAt,
      };
      await saveLuckyDrawCampaign(nextCampaignConfig, user.uid);
      setConfig(nextCampaignConfig);

      return {
        success: true,
        message:
          chosenOrderIds.length === 1
            ? `Winner announced successfully: ${chosenOrderIds[0]}. A new round has started for upcoming orders.`
            : `${chosenOrderIds.length} prize winners announced: ${chosenOrderIds.join(", ")}. A new round has started for upcoming orders.`,
      };
    } catch (error) {
      console.error(
        "[Smart Cafe] Winner announcement failed:",
        error,
      );

      return {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Could not announce the winner(s).",
      };
    }
  },
  [role, user, entries, config],
);

const drawWinner = useCallback(
  async (): Promise<LuckyDrawEntryResult> => {
    if (winner) {
      return {
        success: false,
        message: "An official winner has already been announced.",
      };
    }

    return announceWinner();
  },
  [winner, announceWinner],
);

const clearWinner = useCallback(
  async (): Promise<LuckyDrawEntryResult> => {
    if (role !== "admin" || !user?.uid) {
      return {
        success: false,
        message: "Only an Admin can clear the winner banner.",
      };
    }

    try {
      await clearFirestoreLuckyDrawWinner(user.uid);
      return {
        success: true,
        message: "Winner announcement cleared from customer pages.",
      };
    } catch (error) {
      console.error(
        "[Smart Cafe] Clear winner failed:",
        error,
      );

      return {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Could not clear the winner.",
      };
    }
  },
  [role, user, config.roundStartedAt],
);

  // =======================================================
  // CONTEXT VALUE
  // =======================================================

  const value = useMemo(
  () => ({
    entries,
    previousRoundEntries,
    config,
    prizes,
    winner,
    enterLuckyDraw,
    hasEntered,
    drawWinner,
    announceWinner,
    clearWinner,
    updateConfig,
    addPrize,
    updatePrize,
    deletePrize,
  }),
  [
    entries,
    previousRoundEntries,
    config,
    prizes,
    winner,
    enterLuckyDraw,
    hasEntered,
    drawWinner,
    announceWinner,
    clearWinner,
    updateConfig,
    addPrize,
    updatePrize,
    deletePrize,
  ],
);

  // =======================================================
  // PROVIDER OUTPUT
  // =======================================================

  return (
    <LuckyDrawContext.Provider value={value}>
      {children}
    </LuckyDrawContext.Provider>
  );
}

// =========================================================
// CUSTOM HOOK
// =========================================================

export function useLuckyDraw(): LuckyDrawContextType {
  const context = useContext(LuckyDrawContext);

  if (!context) {
    throw new Error(
      "useLuckyDraw must be used inside LuckyDrawProvider.",
    );
  }

  return context;
}
