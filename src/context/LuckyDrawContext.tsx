
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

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
  saveFirestoreLuckyDrawWinner,
  subscribeToLuckyDrawWinner,
} from "../services/luckyDrawWinnerFirestore";

import type {
  LuckyDrawConfig,
  LuckyDrawEntry,
  LuckyDrawEntryResult,
  LuckyDrawPrize,
  LuckyDrawWinner,
} from "../types/LuckyDraw";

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

  const [entries, setEntries] =
    useState<LuckyDrawEntry[]>([]);

  const [config, setConfig] =
  useState<LuckyDrawConfig>(DEFAULT_LUCKY_DRAW_CONFIG);

  const [prizes, setPrizes] =
    useState<LuckyDrawPrize[]>(loadPrizes);

  const [winner, setWinner] =
  useState<LuckyDrawWinner | null>(null);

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
    if (loading || !user?.uid) {
  return;
}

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
    );
  }, [user?.uid, loading]);

  // Subscribe to the correct shared entry list.
  useEffect(() => {
    if (loading || !user?.uid) {
  setEntries([]);
  return;
}

    const handleEntries = (
      records: FirestoreLuckyDrawEntry[],
    ) => {
      setEntries(mapFirestoreEntries(records));
    };

    const handleError = (error: Error) => {
      console.error(
        "[Smart Cafe] Lucky Draw entries subscription failed:",
        error,
      );
    };

    try {
      if (role === "admin") {
        return subscribeToAdminLuckyDrawEntries(
          handleEntries,
          handleError,
        );
      }

      return subscribeToCustomerLuckyDrawEntries(
        user.uid,
        handleEntries,
        handleError,
      );
    } catch (error) {
      handleError(
        error instanceof Error
          ? error
          : new Error("Unable to load Lucky Draw entries."),
      );
    }
  }, [user?.uid, role, loading, mapFirestoreEntries]);

  // Subscribe to the official public winner announcement.
useEffect(() => {
  if (loading || !user?.uid) {
  setWinner(null);
  return;
}

  return subscribeToLuckyDrawWinner(
    setWinner,
    (error) => {
      console.error(
        "[Smart Cafe] Winner subscription failed:",
        error,
      );
    },
  );
}, [user?.uid, loading]);
  // =======================================================
  // CHECK EXISTING LEGACY ENTRY
  // =======================================================

  const hasEntered = useCallback(
    (orderId: string) => {
      const id = orderId.trim();

      return (
        Boolean(id) &&
        entries.some((entry) => entry.orderId === id)
      );
    },
    [entries],
  );

  // =======================================================
  // UPDATE CONFIGURATION
  // =======================================================

  const updateConfig = useCallback(
  async (next: LuckyDrawConfig): Promise<boolean> => {
    if (role !== "admin" || !user?.uid) {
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
  [role, user?.uid],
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

      return true;
    },
    [prizes],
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

      setPrizes(updated);

      return true;
    },
    [prizes],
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

      return true;
    },
    [prizes],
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

      const normalizedId = orderId.trim();

      if (!normalizedId) {
        return {
          success: false,
          message: "Please enter your order ID.",
        };
      }

      try {
        // Reuse the current Firebase account.
        // If no account exists, create an anonymous
        // Firebase customer account.
        let ownerUid = user?.uid;

        if (!ownerUid) {
          ownerUid = await continueAsGuest();
        }

        // Firestore checks the real order and its owner.
        // New official entries do not store customer names.

const tickets = await createFirestoreLuckyDrawEntry(
  normalizedId,
  ownerUid,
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

        return {
          success: false,
          message:
            error instanceof Error
              ? error.message
              : "Could not record your entry. Please try again.",
        };
      }
    },
    [
      settings.luckyDrawEnabled,
      user,
      loading,
      continueAsGuest,
    ],
  );

  // =======================================================
// ADMIN-ONLY WEIGHTED WINNER DRAW
// =======================================================

const drawWinner = useCallback(
  async (): Promise<LuckyDrawEntryResult> => {
    if (role !== "admin" || !user?.uid) {
      return {
        success: false,
        message: "Only an Admin can draw the winner.",
      };
    }

    if (winner) {
      return {
        success: false,
        message: "An official winner has already been announced.",
      };
    }

    if (entries.length === 0) {
      return {
        success: false,
        message: "There are no eligible entries yet.",
      };
    }

    // Validate ticket counts before calculating chances.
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

    const totalTickets = validEntries.reduce(
      (total, entry) => total + entry.tickets,
      0,
    );

    if (
      !Number.isSafeInteger(totalTickets) ||
      totalTickets <= 0
    ) {
      return {
        success: false,
        message: "The total ticket count is invalid.",
      };
    }

    // Every ticket gets one chance in the draw.
    let randomTicket = Math.floor(
      Math.random() * totalTickets,
    );

    const selectedEntry = validEntries.find((entry) => {
      if (randomTicket < entry.tickets) {
        return true;
      }

      randomTicket -= entry.tickets;
      return false;
    });

    if (!selectedEntry) {
      return {
        success: false,
        message: "Could not select a winner. Please try again.",
      };
    }

    try {
      await saveFirestoreLuckyDrawWinner(
        selectedEntry.orderId,
        user.uid,
      );

      return {
        success: true,
        message: `Winner selected successfully: ${selectedEntry.orderId}`,
      };
    } catch (error) {
      console.error(
        "[Smart Cafe] Winner draw failed:",
        error,
      );

      return {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Could not save the winner.",
      };
    }
  },
  [role, user?.uid, winner, entries],
);

  // =======================================================
  // CONTEXT VALUE
  // =======================================================

  const value = useMemo(
  () => ({
    entries,
    config,
    prizes,
    winner,
    enterLuckyDraw,
    hasEntered,
    drawWinner,
    updateConfig,
    addPrize,
    updatePrize,
    deletePrize,
  }),
  [
    entries,
    config,
    prizes,
    winner,
    enterLuckyDraw,
    hasEntered,
    drawWinner,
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
