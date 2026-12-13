import type { CafeSettings } from "../types/Settings";

export interface StoreAvailabilityStatus {
  isOpen: boolean;
  reason: "open" | "manual-closed" | "outside-hours";
  message: string;
  openingTimeLabel: string;
  closingTimeLabel: string;
}

export function parseTimeToMinutes(value?: string): number | null {
  if (typeof value !== "string") return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatTime12h(value?: string): string {
  const mins = parseTimeToMinutes(value);
  if (mins === null) return value || "";
  const hours24 = Math.floor(mins / 60);
  const minutes = mins % 60;
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(minutes).padStart(2, "0")} ${period}`;
}

export function getStoreAvailabilityStatus(
  settings: Pick<
    CafeSettings,
    | "restaurantName"
    | "restaurantOpen"
    | "restaurantOpeningTime"
    | "restaurantClosingTime"
    | "enforceOperatingHours"
  >,
  now = new Date(),
): StoreAvailabilityStatus {
  const name = settings.restaurantName?.trim() || "Our Restaurant";
  const openingTimeLabel = formatTime12h(settings.restaurantOpeningTime || "09:00");
  const closingTimeLabel = formatTime12h(settings.restaurantClosingTime || "22:00");

  if (!settings.restaurantOpen) {
    return {
      isOpen: false,
      reason: "manual-closed",
      message: `Sorry, currently ${name} is closed. We are not accepting online or room service orders right now.`,
      openingTimeLabel,
      closingTimeLabel,
    };
  }

  if (settings.enforceOperatingHours !== false) {
    const openMin = parseTimeToMinutes(settings.restaurantOpeningTime);
    const closeMin = parseTimeToMinutes(settings.restaurantClosingTime);

    if (openMin !== null && closeMin !== null && openMin !== closeMin) {
      const nowMin = now.getHours() * 60 + now.getMinutes();
      const withinHours =
        openMin < closeMin
          ? nowMin >= openMin && nowMin < closeMin
          : nowMin >= openMin || nowMin < closeMin;

      if (!withinHours) {
        return {
          isOpen: false,
          reason: "outside-hours",
          message: `Sorry, currently ${name} is closed. Ordering hours are ${openingTimeLabel} to ${closingTimeLabel}.`,
          openingTimeLabel,
          closingTimeLabel,
        };
      }
    }
  }

  return {
    isOpen: true,
    reason: "open",
    message: `${name} is open until ${closingTimeLabel}.`,
    openingTimeLabel,
    closingTimeLabel,
  };
}
