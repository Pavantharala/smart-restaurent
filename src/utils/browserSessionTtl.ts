export const CUSTOMER_BROWSER_DATA_TTL_MS = 60 * 60 * 1000; // 1 hour

/** Returns true when a timestamp falls within the last 1-hour customer browser window. */
export function isWithinCustomerBrowserWindow(
  timestampIso?: string | null,
  nowMs: number = Date.now(),
): boolean {
  if (!timestampIso || typeof timestampIso !== "string") {
    return false;
  }

  const parsedMs = new Date(timestampIso).getTime();
  if (!Number.isFinite(parsedMs)) {
    return false;
  }

  return nowMs - parsedMs <= CUSTOMER_BROWSER_DATA_TTL_MS;
}

/** Parses a plain string or `{ value, expiresAt }` cache entry and purges it if expired. */
export function readExpiringBrowserValue(
  storageKey: string,
  nowMs: number = Date.now(),
): string | null {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) {
      return null;
    }

    if (raw.startsWith("{")) {
      const parsed = JSON.parse(raw) as {
        value?: unknown;
        expiresAt?: unknown;
      };
      if (
        typeof parsed.value === "string" &&
        typeof parsed.expiresAt === "number" &&
        nowMs <= parsed.expiresAt
      ) {
        return parsed.value;
      }
      localStorage.removeItem(storageKey);
      return null;
    }

    // Legacy untimestamped entries have no verifiable age — clear them so old data never lingers.
    localStorage.removeItem(storageKey);
    return null;
  } catch {
    return null;
  }
}

export function writeExpiringBrowserValue(
  storageKey: string,
  value: string,
  ttlMs: number = CUSTOMER_BROWSER_DATA_TTL_MS,
): void {
  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify({
        value,
        expiresAt: Date.now() + ttlMs,
      }),
    );
  } catch {
    // Ignore storage write failures.
  }
}
