
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { useOrder } from "./OrderContext";
import { useSettings } from "./SettingsContext";

import type {
  LuckyDrawConfig,
  LuckyDrawEntry,
  LuckyDrawEntryResult,
  LuckyDrawPrize,
} from "../types/LuckyDraw";

import type { OrderType } from "../types/Order";

// =========================================================
// STORAGE KEYS
// =========================================================

const ENTRIES_STORAGE_KEY = "smart-cafe-lucky-draw-entries";
const CONFIG_STORAGE_KEY = "smart-cafe-lucky-draw-config";
const PRIZES_STORAGE_KEY = "smart-cafe-lucky-draw-prizes";

// =========================================================
// ELIGIBLE ORDER TYPES
// =========================================================

const ELIGIBLE_ORDER_TYPES: OrderType[] = [
  "dine-in",
  "waiting-lounge",
  "takeaway",
];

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
// CONFIGURATION VALIDATION
// =========================================================

function loadConfig(): LuckyDrawConfig {
  const savedValue = readStorage<unknown>(
    CONFIG_STORAGE_KEY,
    {},
  );

  // Accept only an object.
  const saved: Partial<LuckyDrawConfig> =
    savedValue !== null &&
    typeof savedValue === "object" &&
    !Array.isArray(savedValue)
      ? savedValue as Partial<LuckyDrawConfig>
      : {};

  const defaults = DEFAULT_LUCKY_DRAW_CONFIG;

  // Validate and normalize numeric values.
  function getNonNegativeNumber(
    value: unknown,
    fallback: number,
  ): number {
    if (
      value === undefined ||
      value === null ||
      value === ""
    ) {
      return fallback;
    }

    const number = Number(value);

    return Number.isFinite(number) && number >= 0
      ? number
      : fallback;
  }

  const ticketsPerEntry = Math.min(
    100,
    Math.max(
      1,
      Math.floor(
        getNonNegativeNumber(
          saved.ticketsPerEntry,
          defaults.ticketsPerEntry,
        ),
      ),
    ),
  );

  const minimumSubtotal = getNonNegativeNumber(
    saved.minimumSubtotal,
    defaults.minimumSubtotal,
  );

  const maximumSubtotal = Math.max(
    minimumSubtotal,
    getNonNegativeNumber(
      saved.maximumSubtotal,
      defaults.maximumSubtotal,
    ),
  );

  const minimumItemPrice = getNonNegativeNumber(
    saved.minimumItemPrice,
    defaults.minimumItemPrice,
  );

  const maximumItemPrice = Math.max(
    minimumItemPrice,
    getNonNegativeNumber(
      saved.maximumItemPrice,
      defaults.maximumItemPrice,
    ),
  );

  const startDate =
    typeof saved.startDate === "string"
      ? saved.startDate
      : defaults.startDate;

  let endDate =
    typeof saved.endDate === "string"
      ? saved.endDate
      : defaults.endDate;

  // Repair an invalid campaign date range.
  if (
    startDate &&
    endDate &&
    endDate < startDate
  ) {
    endDate = "";
  }

  return {
    ticketsPerEntry,
    minimumSubtotal,
    maximumSubtotal,
    minimumItemPrice,
    maximumItemPrice,
    startDate,
    endDate,
  };
}

// =========================================================
// ENTRY VALIDATION
// =========================================================

function loadEntries(): LuckyDrawEntry[] {
  const saved = readStorage<unknown>(
    ENTRIES_STORAGE_KEY,
    [],
  );

  if (!Array.isArray(saved)) {
    return [];
  }

  return saved
    .filter((entry: unknown) => {
      if (!entry || typeof entry !== "object") {
        return false;
      }

      const item = entry as Record<string, unknown>;

      return (
        typeof item.id === "string" &&
        item.id.trim().length > 0 &&
        typeof item.orderId === "string" &&
        item.orderId.trim().length > 0 &&
        typeof item.orderType === "string" &&
        ELIGIBLE_ORDER_TYPES.includes(
          item.orderType as OrderType,
        ) &&
        typeof item.subtotal === "number" &&
        Number.isFinite(item.subtotal) &&
        item.subtotal >= 0 &&
        typeof item.customerName === "string" &&
        typeof item.enteredAt === "string"
      );
    })
    .map((entry: unknown) => {
      const item = entry as Record<string, unknown>;

      const tickets =
        typeof item.tickets === "number" &&
        Number.isFinite(item.tickets)
          ? Math.floor(item.tickets)
          : 1;

      return {
        ...item,
        tickets: Math.min(100, Math.max(1, tickets)),
      };
    }) as LuckyDrawEntry[];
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
  ) => LuckyDrawEntryResult;

  hasEntered: (orderId: string) => boolean;

  updateConfig: (
    nextConfig: LuckyDrawConfig,
  ) => boolean;

  addPrize: (
    prize: Omit<LuckyDrawPrize, "id">,
  ) => boolean;

  updatePrize: (
    prize: LuckyDrawPrize,
  ) => boolean;

  deletePrize: (
    prizeId: string,
  ) => boolean;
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
  const { getOrderById } = useOrder();

  const { settings } = useSettings();

  // =======================================================
  // STATE
  // =======================================================

  const [entries, setEntries] =
    useState<LuckyDrawEntry[]>(loadEntries);

  const [config, setConfig] =
    useState<LuckyDrawConfig>(loadConfig);

  const [prizes, setPrizes] =
    useState<LuckyDrawPrize[]>(loadPrizes);

  // =======================================================
  // CHECK EXISTING ENTRY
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
    (next: LuckyDrawConfig): boolean => {
      const normalized: LuckyDrawConfig = {
        ticketsPerEntry: Math.min(
          100,
          Math.max(
            1,
            Math.floor(Number(next.ticketsPerEntry) || 1),
          ),
        ),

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

      if (
        !writeStorage(
          CONFIG_STORAGE_KEY,
          normalized,
        )
      ) {
        return false;
      }

      setConfig(normalized);

      return true;
    },
    [],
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
  // ENTER LUCKY DRAW
  // =======================================================

  const enterLuckyDraw = useCallback(
    (orderId: string): LuckyDrawEntryResult => {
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

      const order = getOrderById(normalizedId);

      if (!order) {
        return {
          success: false,
          message: "Order not found. Please check the order ID.",
        };
      }

      if (!ELIGIBLE_ORDER_TYPES.includes(order.type)) {
        return {
          success: false,
          message: "This order type is not eligible.",
        };
      }

      if (order.status !== "completed") {
        return {
          success: false,
          message: "Your order must be completed before entering.",
        };
      }

      // Build today's local date in YYYY-MM-DD format.
      const now = new Date();

      const today = [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, "0"),
        String(now.getDate()).padStart(2, "0"),
      ].join("-");

      if (config.startDate && today < config.startDate) {
        return {
          success: false,
          message: `The Lucky Draw starts on ${config.startDate}.`,
        };
      }

      if (config.endDate && today > config.endDate) {
        return {
          success: false,
          message: "The Lucky Draw campaign has ended.",
        };
      }

      const subtotal = Number(order.subtotal);

      if (
        !Number.isFinite(subtotal) ||
        subtotal < config.minimumSubtotal ||
        subtotal > config.maximumSubtotal
      ) {
        return {
          success: false,
          message: `Order subtotal must be between ₹${config.minimumSubtotal} and ₹${config.maximumSubtotal}.`,
        };
      }

      // Use saved order prices, not current menu prices.
      const hasQualifyingItem = order.items.some(
        (item) => {
          const price = Number(item.unitPrice);

          return (
            Number.isFinite(price) &&
            price >= config.minimumItemPrice &&
            price <= config.maximumItemPrice
          );
        },
      );

      if (!hasQualifyingItem) {
        return {
          success: false,
          message: `At least one item must be priced between ₹${config.minimumItemPrice} and ₹${config.maximumItemPrice}.`,
        };
      }

      if (
        entries.some(
          (entry) => entry.orderId === order.id,
        )
      ) {
        return {
          success: false,
          message: "This order has already entered the Lucky Draw.",
        };
      }

      const newEntry: LuckyDrawEntry = {
        id: order.id,

        orderId: order.id,

        orderType: order.type,

        subtotal,

        customerName: order.customer.name,

        enteredAt: new Date().toISOString(),

        tickets: config.ticketsPerEntry,
      };

      const updated = [...entries, newEntry];

      if (
        !writeStorage(
          ENTRIES_STORAGE_KEY,
          updated,
        )
      ) {
        return {
          success: false,
          message: "The entry could not be saved. Please try again.",
        };
      }

      setEntries(updated);

      return {
        success: true,
        message: `Entry recorded successfully! You received ${newEntry.tickets} ticket(s).`,
      };
    },
    [
      config,
      entries,
      getOrderById,
      settings.luckyDrawEnabled,
    ],
  );

  // =======================================================
  // CONTEXT VALUE
  // =======================================================

  const value = useMemo(
    () => ({
      entries,
      config,
      prizes,
      enterLuckyDraw,
      hasEntered,
      updateConfig,
      addPrize,
      updatePrize,
      deletePrize,
    }),
    [
      entries,
      config,
      prizes,
      enterLuckyDraw,
      hasEntered,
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
