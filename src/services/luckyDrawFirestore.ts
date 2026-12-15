
import {
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type Firestore,
  type Timestamp,
  type Unsubscribe,
} from "firebase/firestore";

import { auth, customerAuth, customerDb, db } from "../firebase";
import type { OrderType } from "../types/Order";
import type { LuckyDrawConfig } from "../types/LuckyDraw";

const ORDERS_COLLECTION = "orders";
const SETTINGS_COLLECTION = "settings";
const ENTRIES_COLLECTION = "luckyDrawEntries";
const CAMPAIGNS_COLLECTION = "luckyDrawCampaigns";

const ALL_ORDER_TYPES: OrderType[] = [
  "dine-in",
  "waiting-lounge",
  "takeaway",
  "room-service",
];

function getConfiguredEligibleOrderTypes(config?: LuckyDrawConfig): OrderType[] {
  if (
    config &&
    Array.isArray(config.eligibleOrderTypes) &&
    config.eligibleOrderTypes.length > 0
  ) {
    const filtered = config.eligibleOrderTypes.filter((t): t is OrderType =>
      ALL_ORDER_TYPES.includes(t),
    );
    if (filtered.length > 0) {
      return filtered;
    }
  }
  return ALL_ORDER_TYPES;
}

export interface FirestoreLuckyDrawEntry {
  orderId: string;
  ownerUid: string;
  orderType: OrderType;
  subtotal: number;
  tickets: number;
  enteredAt: Timestamp | null;
}

// ============================================================
// CAMPAIGN CONFIGURATION VALIDATION
// ============================================================

function validateCampaignConfig(
  config: LuckyDrawConfig | undefined,
): asserts config is LuckyDrawConfig {
  if (!config || typeof config !== "object") {
    throw new Error("Lucky Draw configuration is unavailable.");
  }

  const numericValues = [
    config.ticketsPerEntry,
    config.minimumSubtotal,
    config.maximumSubtotal,
    config.minimumItemPrice,
    config.maximumItemPrice,
  ];

  if (
    !numericValues.every(
      (value) => Number.isFinite(Number(value)),
    )
  ) {
    throw new Error("Admin's Lucky Draw configuration contains invalid numbers.");
  }

  if (
    !Number.isSafeInteger(Number(config.ticketsPerEntry)) ||
    Number(config.ticketsPerEntry) < 1
  ) {
    throw new Error("Tickets per entry must be a positive whole number.");
  }

  if (
    Number(config.minimumSubtotal) < 0 ||
    Number(config.minimumItemPrice) < 0
  ) {
    throw new Error("Minimum eligibility values cannot be negative.");
  }

  if (
    Number(config.maximumSubtotal) <
      Number(config.minimumSubtotal) ||
    Number(config.maximumItemPrice) <
      Number(config.minimumItemPrice)
  ) {
    throw new Error("Admin's minimum and maximum values are invalid.");
  }
}

// ============================================================
// CAMPAIGN DATE VALIDATION
// ============================================================

function validateCampaignDates(config: LuckyDrawConfig): void {
  const now = new Date();

  const startDate = config.startDate?.trim();
  const endDate = config.endDate?.trim();

  if (startDate) {
    const start = new Date(`${startDate}T00:00:00`);

    if (
      Number.isNaN(start.getTime()) ||
      startDate !== start.toLocaleDateString("en-CA")
    ) {
      throw new Error("The campaign start date is invalid.");
    }

    if (now < start) {
      throw new Error("The Lucky Draw campaign has not started yet.");
    }
  }

  if (endDate) {
    const end = new Date(`${endDate}T23:59:59.999`);

    if (
      Number.isNaN(end.getTime()) ||
      endDate !== end.toLocaleDateString("en-CA")
    ) {
      throw new Error("The campaign end date is invalid.");
    }

    if (now > end) {
      throw new Error("The Lucky Draw campaign has ended.");
    }
  }

  if (startDate && endDate && startDate > endDate) {
    throw new Error("The campaign end date cannot be before its start date.");
  }
}

// ============================================================
// CREATE OFFICIAL ENTRY
// ============================================================

export async function createFirestoreLuckyDrawEntry(
  orderId: string,
  ownerUid: string,
  firestore: Firestore = customerDb,
): Promise<number> {
  const rawTrimmed = orderId.trim();
  const normalizedOrderId = /^(ar|sc)/i.test(rawTrimmed)
    ? rawTrimmed.toUpperCase()
    : rawTrimmed;

  if (!normalizedOrderId || !ownerUid) {
    throw new Error("Order ID and account are required.");
  }

  const activeUser =
    firestore === customerDb
      ? customerAuth.currentUser
      : auth.currentUser;

  if (
    !activeUser ||
    activeUser.uid !== ownerUid
  ) {
    throw new Error("Your account could not be verified.");
  }

  const orderRef = doc(
    firestore,
    ORDERS_COLLECTION,
    normalizedOrderId,
  );

  const settingsRef = doc(
    firestore,
    SETTINGS_COLLECTION,
    "public",
  );

  const campaignRef = doc(
    firestore,
    CAMPAIGNS_COLLECTION,
    "active",
  );

  // The order ID is also the entry ID.
  // This prevents duplicate entries for the same order.
  const entryRef = doc(
    firestore,
    ENTRIES_COLLECTION,
    normalizedOrderId,
  );

  return runTransaction(firestore, async (transaction) => {
    // Read all documents before writing.
      // Temporary Lucky Draw permission diagnostics.

    const orderSnapshot = await transaction.get(orderRef);

    const settingsSnapshot = await transaction.get(settingsRef);


    const campaignSnapshot = await transaction.get(campaignRef);

    const entrySnapshot = await transaction.get(entryRef);

    if (!orderSnapshot.exists()) {
      throw new Error("Order not found.");
    }

    if (!settingsSnapshot.exists()) {
      throw new Error("Restaurant settings are unavailable.");
    }

    if (!campaignSnapshot.exists()) {
      throw new Error(
        "Lucky Draw campaign has not been configured by Admin.",
      );
    }

    if (entrySnapshot.exists()) {
      throw new Error(
        "This order has already entered the Lucky Draw.",
      );
    }

    const order = orderSnapshot.data();
    const settings = settingsSnapshot.data();
    const campaign = campaignSnapshot.data();

    if (settings.settings?.luckyDrawEnabled !== true) {
      throw new Error("Lucky Draw is currently disabled.");
    }

    if (order.ownerUid !== ownerUid) {
      let authorizedByReservation = false;

      if (
        typeof order.reservationId === "string" &&
        order.reservationId.trim()
      ) {
        const reservationRef = doc(
          firestore,
          "reservations",
          order.reservationId.trim(),
        );
        const reservationSnap = await transaction.get(reservationRef);
        if (
          reservationSnap.exists() &&
          reservationSnap.data().ownerUid === ownerUid
        ) {
          authorizedByReservation = true;
        }
      }

      // Allow counter POS receipts (ownerUid belongs to staff/admin) through to server rule validation
      if (!authorizedByReservation && order.type !== "takeaway" && order.type !== "dine-in" && order.type !== "waiting-lounge" && order.type !== "room-service") {
        throw new Error(
          "This order does not belong to your account.",
        );
      }
    }

    if (
      !ALL_ORDER_TYPES.includes(
        order.type as OrderType,
      )
    ) {
      throw new Error("This order type is not eligible.");
    }

    if (order.status !== "completed") {
      throw new Error(
        "Your order must be completed before entering.",
      );
    }

    if (order.paymentStatus !== "paid") {
      throw new Error(
        "Your original order payment must be verified before entering.",
      );
    }

    const config = campaign.config as LuckyDrawConfig | undefined;

    validateCampaignConfig(config);
    const configuredOrderTypes = getConfiguredEligibleOrderTypes(config);
    if (!configuredOrderTypes.includes(order.type as OrderType)) {
      throw new Error(
        `Order type "${String(order.type).replace(/-/g, " ")}" is not currently enabled by Admin for this Lucky Draw campaign.`,
      );
    }
    validateCampaignDates(config);

    const roundStartedAt =
      typeof config.roundStartedAt === "string"
        ? config.roundStartedAt.trim()
        : "";
    const orderCreatedIso =
      typeof order.createdAt === "string"
        ? order.createdAt
        : order.createdAt &&
            typeof (order.createdAt as { toDate?: () => Date }).toDate ===
              "function"
          ? (order.createdAt as { toDate: () => Date }).toDate().toISOString()
          : "";

    if (roundStartedAt) {
      if (!orderCreatedIso || orderCreatedIso < roundStartedAt) {
        throw new Error(
          "This order was placed before the previous Lucky Draw winner announcement. Only orders placed after the previous announcement can enroll in the new draw.",
        );
      }
    }

    const startDateStr =
      typeof config.startDate === "string" ? config.startDate.trim() : "";
    if (startDateStr && orderCreatedIso) {
      const startMs = new Date(`${startDateStr}T00:00:00`).getTime();
      const orderMs = new Date(orderCreatedIso).getTime();
      if (Number.isFinite(startMs) && Number.isFinite(orderMs) && orderMs < startMs) {
        throw new Error(
          `This order was placed before the Lucky Draw campaign start date (${startDateStr}).`,
        );
      }
    }

    const originalSubtotal = Number(order.subtotal);

if (
  !Number.isFinite(originalSubtotal) ||
  originalSubtotal < 0
) {
  throw new Error("The original order subtotal is invalid.");
}

// Include only additional batches that are fully paid
// and have not been cancelled.
const eligibleBatches = (
  Array.isArray(order.additionalBatches)
    ? order.additionalBatches
    : []
).filter(
  (batch: {
    paymentStatus?: string;
    status?: string;
  }) =>
    batch.paymentStatus === "paid" &&
    batch.status !== "cancelled",
);

// Calculate the expected subtotal from the original order
// and qualifying additional batches.
let calculatedEligibleSubtotal = originalSubtotal;

for (const batch of eligibleBatches) {
  const batchSubtotal = Number(batch.subtotal);

  if (
    !Number.isFinite(batchSubtotal) ||
    batchSubtotal < 0
  ) {
    throw new Error(
      "An additional batch has an invalid subtotal.",
    );
  }

  calculatedEligibleSubtotal += batchSubtotal;
}

// Use the Staff/Admin-maintained subtotal.
// Older orders without additional paid batches can still
// use their original subtotal.
let eligibleSubtotal: number;

if (
  Object.prototype.hasOwnProperty.call(
    order,
    "luckyDrawEligibleSubtotal",
  )
) {
  const storedSubtotal = order.luckyDrawEligibleSubtotal;

  if (
    typeof storedSubtotal !== "number" ||
    !Number.isFinite(storedSubtotal) ||
    storedSubtotal < 0
  ) {
    throw new Error(
      "The Lucky Draw eligible subtotal is invalid.",
    );
  }

  // Compare to the nearest paisa to avoid floating-point
  // decimal precision differences.
  if (
    Math.round(storedSubtotal * 100) !==
    Math.round(calculatedEligibleSubtotal * 100)
  ) {
    throw new Error(
      "The order's Lucky Draw subtotal does not match its payment records. Please contact staff.",
    );
  }

  eligibleSubtotal = storedSubtotal;
} else {
  // Legacy orders are supported only when no paid,
  // non-cancelled additional batches need to be included.
  if (eligibleBatches.length > 0) {
    throw new Error(
      "This order's additional payment records need staff verification before Lucky Draw enrollment.",
    );
  }

  eligibleSubtotal = originalSubtotal;
}

    // Check the Admin-configured total order value.
    if (
      eligibleSubtotal < Number(config.minimumSubtotal) ||
      eligibleSubtotal > Number(config.maximumSubtotal)
    ) {
      throw new Error(
        `Your eligible order value must be between ${Number(config.minimumSubtotal).toFixed(2)} and ${Number(config.maximumSubtotal).toFixed(2)}.`,
      );
    }

    // Original items plus items from qualifying paid batches.
    // Do not use additionalItems here because it duplicates
    // the items already stored in additionalBatches.
    const originalItems = Array.isArray(order.items)
      ? order.items
      : [];

    const eligibleItems = [
      ...originalItems,
      ...eligibleBatches.flatMap(
        (batch: { items?: unknown[] }) =>
          Array.isArray(batch.items) ? batch.items : [],
      ),
    ];

    if (eligibleItems.length === 0) {
      throw new Error("No eligible order items were found.");
    }

    // At least one eligible item must fall inside
    // the Admin-configured item-price range.
    const hasEligibleItem = eligibleItems.some(
      (item: { unitPrice?: unknown }) => {
        const unitPrice = Number(item.unitPrice);

        return (
          Number.isFinite(unitPrice) &&
          unitPrice >= Number(config.minimumItemPrice) &&
          unitPrice <= Number(config.maximumItemPrice)
        );
      },
    );

    if (!hasEligibleItem) {
      throw new Error(
        `At least one item must have a price between ${Number(config.minimumItemPrice).toFixed(2)} and ${Number(config.maximumItemPrice).toFixed(2)}.`,
      );
    }

    const tickets = Number(config.ticketsPerEntry);


    // Store only the Order ID and eligibility information.
    // Customer names, phone numbers and email addresses
    // are deliberately excluded.
    transaction.set(entryRef, {
      orderId: normalizedOrderId,
      ownerUid,
      orderType: order.type,
      subtotal: eligibleSubtotal,
      tickets,
      enteredAt: serverTimestamp(),
    });

    return tickets;
  });
}

// ============================================================
// CUSTOMER ENTRY SUBSCRIPTION
// ============================================================

export function subscribeToCustomerLuckyDrawEntries(
  ownerUid: string,
  onEntries: (entries: FirestoreLuckyDrawEntry[]) => void,
  onError: (error: Error) => void,
  firestore: Firestore = customerDb,
): Unsubscribe {
  const activeUser =
    firestore === customerDb
      ? customerAuth.currentUser
      : auth.currentUser;

  if (
    !activeUser ||
    activeUser.uid !== ownerUid
  ) {
    throw new Error("A verified customer account is required.");
  }

  const entriesQuery = query(
    collection(firestore, ENTRIES_COLLECTION),
    where("ownerUid", "==", ownerUid),
  );

  return onSnapshot(
    entriesQuery,
    (snapshot) => {
      onEntries(
        snapshot.docs.map(
          (entryDocument) =>
            entryDocument.data() as FirestoreLuckyDrawEntry,
        ),
      );
    },
    onError,
  );
}

// ============================================================
// ADMIN ENTRY SUBSCRIPTION
// ============================================================

export function subscribeToAdminLuckyDrawEntries(
  onEntries: (entries: FirestoreLuckyDrawEntry[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    collection(db, ENTRIES_COLLECTION),
    (snapshot) => {
      onEntries(
        snapshot.docs.map(
          (entryDocument) =>
            entryDocument.data() as FirestoreLuckyDrawEntry,
        ),
      );
    },
    onError,
  );
}
