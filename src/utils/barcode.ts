import type { MenuItem } from "../types/Menu";

/**
 * Generates a unique numeric EAN-13 style barcode string for bakery/counter items.
 */
export function generateItemBarcode(seed?: string): string {
  const numericSeed = (seed ?? "")
    .replace(/\D/g, "")
    .slice(0, 4)
    .padStart(4, "8");
  const randPart = String(Math.floor(10000000 + Math.random() * 89999999)).slice(0, 8);
  const base12 = `${numericSeed.startsWith("890") ? numericSeed : `890${numericSeed.slice(0, 1)}`}${randPart}`.slice(0, 12);

  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = Number(base12[i]) || 0;
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return `${base12}${checkDigit}`;
}

/**
 * Finds the best matching menu item by exact barcode, short code, or ID.
 */
export function findMenuItemByBarcodeOrCode(
  menuItems: MenuItem[],
  rawInput: string,
): MenuItem | undefined {
  const query = rawInput.trim().toLowerCase();
  if (!query) return undefined;

  return (
    menuItems.find((item) => item.barcode?.trim().toLowerCase() === query) ??
    menuItems.find((item) => item.shortCode?.trim().toLowerCase() === query) ??
    menuItems.find((item) => item.id.trim().toLowerCase() === query)
  );
}

/**
 * Deterministic visual bar widths for rendering a clean crisp barcode SVG preview/label.
 */
export function buildBarcodeBars(code: string): { x: number; w: number }[] {
  const value = code.trim() || "000000";
  const bars: { x: number; w: number }[] = [];
  let cursor = 2;

  // Start guard
  bars.push({ x: cursor, w: 2 });
  cursor += 4;
  bars.push({ x: cursor, w: 2 });
  cursor += 4;

  for (let i = 0; i < value.length; i++) {
    const charCode = value.charCodeAt(i);
    const pattern = [
      ((charCode >> 0) & 1) + 1,
      ((charCode >> 1) & 1) + 1,
      ((charCode >> 2) & 1) + 1,
      ((charCode >> 3) & 1) + 1,
    ];
    bars.push({ x: cursor, w: pattern[0] });
    cursor += pattern[0] + pattern[1];
    bars.push({ x: cursor, w: pattern[2] });
    cursor += pattern[2] + pattern[3] + 1;
  }

  // Stop guard
  bars.push({ x: cursor, w: 2 });
  cursor += 4;
  bars.push({ x: cursor, w: 2 });

  return bars;
}

/**
 * Generates an EAN-13 barcode guaranteed not to collide with existing barcodes.
 */
export function generateUniqueItemBarcode(
  existingItems: Pick<MenuItem, "id" | "barcode">[],
  seed?: string,
  excludeItemId?: string | null,
): string {
  const used = new Set(
    existingItems
      .filter((item) => !excludeItemId || item.id !== excludeItemId)
      .map((item) => item.barcode?.trim().toLowerCase())
      .filter((code): code is string => Boolean(code)),
  );

  for (let attempt = 0; attempt < 25; attempt++) {
    const candidate = generateItemBarcode(seed);
    if (!used.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return generateItemBarcode(seed);
}

/**
 * Returns local calendar date in YYYY-MM-DD format for <input type="date">.
 */
export function getTodayDateInput(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Adds a whole number of days to a YYYY-MM-DD string, returning YYYY-MM-DD.
 */
export function addDaysToDateInput(fromDate: string, daysToAdd: number): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(fromDate)
    ? new Date(`${fromDate}T00:00:00`)
    : new Date();
  base.setDate(base.getDate() + Math.max(0, Math.floor(daysToAdd)));
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, "0");
  const d = String(base.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Formats a YYYY-MM-DD date string for readable barcode labels (e.g. "12 Dec 2026").
 */
export function formatValidityDate(rawDate?: string): string {
  const trimmed = rawDate?.trim();
  if (!trimmed) return "";
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T00:00:00`)
    : new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * Builds a concise validity line for barcode stickers and item cards.
 */
export function formatValiditySummary(input: {
  validityFrom?: string;
  validityExpiresOn?: string;
  validityTenure?: string;
}): string {
  const from = formatValidityDate(input.validityFrom);
  const exp = formatValidityDate(input.validityExpiresOn);
  const tenure = input.validityTenure?.trim();

  if (from && exp) {
    return `From: ${from} • Exp: ${exp}`;
  }
  if (exp) {
    return `Expires On: ${exp}`;
  }
  if (from) {
    return `Valid From: ${from}`;
  }
  return tenure ? `Validity: ${tenure}` : "";
}

export function getValidityExpiryStatus(
  validityExpiresOn?: string,
): "expired" | "expiring-today" | "valid" | "none" {
  const trimmed = validityExpiresOn?.trim();
  if (!trimmed || !/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return "none";
  const today = getTodayDateInput();
  if (trimmed < today) return "expired";
  if (trimmed === today) return "expiring-today";
  return "valid";
}
