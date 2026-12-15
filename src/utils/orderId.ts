import {
  doc,
  runTransaction,
  type Firestore,
} from "firebase/firestore";

/**
 * Unambiguous month codes for all 12 calendar months.
 * Unique single letters are kept (F, S, O, N, D -> e.g. Dec = "D" so Aroma + Dec = "ARD").
 * Colliding initials (Jan/Jun/Jul, Mar/May, Apr/Aug) use distinct 2-letter codes
 * so no two months in the same year ever produce the same order prefix.
 */
const MONTH_CODES = [
  "JA", // Jan
  "F",  // Feb
  "MR", // Mar
  "AP", // Apr
  "MY", // May
  "JN", // Jun
  "JL", // Jul
  "AU", // Aug
  "S",  // Sep
  "O",  // Oct
  "N",  // Nov
  "D",  // Dec
] as const;

export type OrderIdChannel =
  | "dine-in"
  | "takeaway"
  | "waiting-lounge"
  | "reservation"
  | "room-service"
  | "counter-bill";

const ORDER_COUNTERS_COLLECTION = "orderCounters";
const LOCAL_SERIAL_COUNTERS_KEY = "smart-cafe-monthly-serial-counters";

export function getMonthCode(date = new Date()): string {
  return MONTH_CODES[date.getMonth()] ?? "X";
}

export function getOrderTypeCode(channel: OrderIdChannel): string {
  switch (channel) {
    case "dine-in":
      return "D";
    case "takeaway":
      return "T";
    case "waiting-lounge":
      return "W";
    case "reservation":
      return "R";
    case "room-service":
      return "RM";
    case "counter-bill":
      return "C";
  }
}

/**
 * Builds the daily prefix: AR + <MonthCode> + <TypeCode> + <2-digit Day> + <2-digit Year>
 * Examples on 14 Dec 2026:
 * - Dine-In:      ARDD1426
 * - Takeaway:     ARDT1426
 * - Reservation:  ARDR1426
 * - Room Service: ARDRM1426
 * - Wait Lounge:  ARDW1426
 * - Counter Bill: ARDC1426
 * Automatically resets serial numbers to 1 each day (e.g. ARDD1426-1, ARDD1526-1).
 */
export function buildOrderIdPrefix(
  channel: OrderIdChannel,
  date = new Date(),
): string {
  const monthCode = getMonthCode(date);
  const typeCode = getOrderTypeCode(channel);
  const dayTwoDigit = String(date.getDate()).padStart(2, "0");
  const yearTwoDigit = String(date.getFullYear()).slice(-2);
  return `AR${monthCode}${typeCode}${dayTwoDigit}${yearTwoDigit}`;
}

function nextLocalSerial(prefix: string): number {
  try {
    const raw = localStorage.getItem(LOCAL_SERIAL_COUNTERS_KEY);
    const parsed: Record<string, number> = raw
      ? (JSON.parse(raw) as Record<string, number>)
      : {};
    const current = Number.isFinite(Number(parsed[prefix]))
      ? Math.max(0, Math.floor(Number(parsed[prefix])))
      : 0;
    const next = current + 1;
    parsed[prefix] = next;
    localStorage.setItem(LOCAL_SERIAL_COUNTERS_KEY, JSON.stringify(parsed));
    return next;
  } catch {
    return Date.now() % 100000;
  }
}

function buildCollisionSafeOfflineOrderId(prefix: string): string {
  const seq = nextLocalSerial(prefix);
  const shortRand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-OFF-${seq}-${shortRand}`;
}

/**
 * Synchronous fallback generator using the local daily serial counter
 * with an offline collision-safe suffix so it never collides with `-1`, `-2` docs.
 * Prefer `allocateSerialOrderId` whenever a Firestore instance is available.
 */
export function generateFormattedOrderId(
  channel: OrderIdChannel,
  date = new Date(),
): string {
  const prefix = buildOrderIdPrefix(channel, date);
  return buildCollisionSafeOfflineOrderId(prefix);
}

/**
 * Atomically allocates the next daily serial order/receipt ID in Firestore:
 * e.g. ARDT1426-1, ARDT1426-2, ARDD1426-1, ARDRM1426-1, ARDR1426-1, ARDC1426-1.
 * Resets to -1 automatically on each new day/month/year prefix.
 */
export async function allocateSerialOrderId(
  channel: OrderIdChannel,
  firestore?: Firestore,
  date = new Date(),
): Promise<string> {
  const prefix = buildOrderIdPrefix(channel, date);

  if (!firestore) {
    return buildCollisionSafeOfflineOrderId(prefix);
  }

  try {
    const counterRef = doc(firestore, ORDER_COUNTERS_COLLECTION, prefix);
    const nextSeq = await runTransaction(firestore, async (transaction) => {
      const snap = await transaction.get(counterRef);
      const currentSeq = snap.exists()
        ? Math.max(0, Math.floor(Number(snap.data().seq) || 0))
        : 0;
      const allocated = currentSeq + 1;
      transaction.set(counterRef, {
        prefix,
        seq: allocated,
        updatedAt: new Date().toISOString(),
      });
      return allocated;
    });

    return `${prefix}-${nextSeq}`;
  } catch (error) {
    console.warn(
      `Smart Cafe: Serial counter transaction fallback for ${prefix}:`,
      error,
    );
    return buildCollisionSafeOfflineOrderId(prefix);
  }
}
