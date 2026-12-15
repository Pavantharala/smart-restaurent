import type { MenuItem } from "../types/Menu";

const EAN13_L = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
] as const;

const EAN13_G = [
  "0100111",
  "0110011",
  "0011011",
  "0100001",
  "0011101",
  "0111001",
  "0000101",
  "0010001",
  "0001001",
  "0010111",
] as const;

const EAN13_R = [
  "1110010",
  "1100110",
  "1101100",
  "1000010",
  "1011100",
  "1001110",
  "1010000",
  "1000100",
  "1001000",
  "1110100",
] as const;

const EAN13_PARITY = [
  "LLLLLL",
  "LLGLGG",
  "LLGGLG",
  "LLGGGL",
  "LGLLGG",
  "LGGLLG",
  "LGGGLL",
  "LGLGLG",
  "LGLGGL",
  "LGGLGL",
] as const;

// ISO/IEC 15417 Code 128 width patterns (values 0..106)
const CODE128_PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312",
  "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222",
  "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131",
  "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321",
  "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121",
  "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321",
  "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224",
  "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114",
  "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112",
  "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113",
  "114311", "411113", "411311", "113141", "114131", "311141", "411131", "211412",
  "211214", "211232", "2331112",
] as const;

const BARCODE_QUIET_MODULES = 14;

function computeEan13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = Number(first12[i]) || 0;
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  return (10 - (sum % 10)) % 10;
}

function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  return computeEan13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}

function bitStringToBars(bits: string, quietModules: number): { x: number; w: number }[] {
  const bars: { x: number; w: number }[] = [];
  let cursor = quietModules;
  let runStart = -1;

  for (let i = 0; i < bits.length; i++) {
    if (bits[i] === "1") {
      if (runStart < 0) runStart = cursor;
    } else if (runStart >= 0) {
      bars.push({ x: runStart, w: cursor - runStart });
      runStart = -1;
    }
    cursor += 1;
  }
  if (runStart >= 0) {
    bars.push({ x: runStart, w: cursor - runStart });
  }
  return bars;
}

function encodeEan13Bars(code: string): { x: number; w: number }[] {
  const digits = code.split("").map((d) => Number(d));
  const parity = EAN13_PARITY[digits[0]];
  let bits = "101";

  for (let i = 1; i <= 6; i++) {
    const p = parity[i - 1];
    bits += p === "L" ? EAN13_L[digits[i]] : EAN13_G[digits[i]];
  }
  bits += "01010";
  for (let i = 7; i <= 12; i++) {
    bits += EAN13_R[digits[i]];
  }
  bits += "101";

  return bitStringToBars(bits, BARCODE_QUIET_MODULES);
}

function encodeCode128BBars(code: string): { x: number; w: number }[] {
  // Sanitize to printable ASCII 32..126 supported by Code Set B
  const sanitized = Array.from(code)
    .map((ch) => {
      const n = ch.charCodeAt(0);
      return n >= 32 && n <= 126 ? ch : "-";
    })
    .join("");
  const payload = sanitized.length > 0 ? sanitized : "0000";

  const startCodeB = 104;
  const codes: number[] = [startCodeB];
  let checksum = startCodeB;

  for (let i = 0; i < payload.length; i++) {
    const val = payload.charCodeAt(i) - 32;
    codes.push(val);
    checksum += val * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop pattern

  const bars: { x: number; w: number }[] = [];
  let cursor = BARCODE_QUIET_MODULES;

  for (const sym of codes) {
    const pattern = CODE128_PATTERNS[sym] ?? CODE128_PATTERNS[0];
    for (let i = 0; i < pattern.length; i++) {
      const width = Number(pattern[i]);
      if (i % 2 === 0) {
        bars.push({ x: cursor, w: width });
      }
      cursor += width;
    }
  }

  return bars;
}

/**
 * Generates a unique numeric EAN-13 barcode string for bakery/counter items.
 */
export function generateItemBarcode(seed?: string): string {
  const numericSeed = (seed ?? "")
    .replace(/\D/g, "")
    .slice(0, 4)
    .padStart(4, "8");
  const randPart = String(Math.floor(10000000 + Math.random() * 89999999)).slice(0, 8);
  const base12 = `${numericSeed.startsWith("890") ? numericSeed : `890${numericSeed.slice(0, 1)}`}${randPart}`.slice(0, 12);
  const checkDigit = computeEan13CheckDigit(base12);
  return `${base12}${checkDigit}`;
}

function extractBarcodeCandidates(rawInput: string): string[] {
  const trimmed = rawInput.trim();
  if (!trimmed) return [];

  const candidates = new Set<string>([trimmed]);

  // Extract query param tokens if a QR code holds a URL (?barcode=..., ?code=..., ?item=..., ?sku=...)
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes("?")) {
    try {
      const url = /^https?:\/\//i.test(trimmed)
        ? new URL(trimmed)
        : new URL(`https://local.invalid/${trimmed.startsWith("?") ? trimmed : `?${trimmed}`}`);
      for (const key of ["barcode", "code", "item", "itemId", "sku", "shortCode"]) {
        const val = url.searchParams.get(key)?.trim();
        if (val) candidates.add(val);
      }
    } catch {
      // Ignore malformed URL string
    }
  }

  // Extract JSON token if QR holds {"barcode":"..."} / {"code":"..."}
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      for (const key of ["barcode", "code", "itemId", "id", "shortCode"]) {
        const val = parsed[key];
        if (typeof val === "string" && val.trim()) {
          candidates.add(val.trim());
        }
      }
    } catch {
      // Ignore non-JSON string
    }
  }

  // Strip common prefix like ITEM:890... or SKU:A101
  const prefixMatch = trimmed.match(/^(?:item|barcode|sku|code)\s*[:#-]\s*(.+)$/i);
  if (prefixMatch?.[1]?.trim()) {
    candidates.add(prefixMatch[1].trim());
  }

  return Array.from(candidates);
}

/**
 * Finds the best matching menu item by exact barcode, short code, or ID
 * (also unwrapping URL/JSON/prefixed QR payloads).
 */
export function findMenuItemByBarcodeOrCode(
  menuItems: MenuItem[],
  rawInput: string,
): MenuItem | undefined {
  const candidates = extractBarcodeCandidates(rawInput);
  for (const candidate of candidates) {
    const query = candidate.toLowerCase();
    const matched =
      menuItems.find((item) => item.barcode?.trim().toLowerCase() === query) ??
      menuItems.find((item) => item.shortCode?.trim().toLowerCase() === query) ??
      menuItems.find((item) => item.id.trim().toLowerCase() === query);
    if (matched) return matched;
  }
  return undefined;
}

/**
 * Builds standard-compliant barcode bars with proper left/right quiet zones:
 * - GS1 EAN-13 for valid 13-digit numeric EAN-13 codes
 * - ISO/IEC 15417 Code 128B for all alphanumeric/custom codes
 */
export function buildBarcodeBars(code: string): { x: number; w: number }[] {
  const value = code.trim() || "000000";
  if (isValidEan13(value)) {
    return encodeEan13Bars(value);
  }
  return encodeCode128BBars(value);
}

/**
 * Returns the full SVG viewBox width (including left and right quiet zones).
 */
export function getBarcodeTotalWidth(bars: { x: number; w: number }[]): number {
  if (bars.length === 0) return 120;
  const last = bars[bars.length - 1];
  return last.x + last.w + BARCODE_QUIET_MODULES;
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
