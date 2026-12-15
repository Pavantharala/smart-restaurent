import { expect, type Page } from "@playwright/test";

const AUTH_EMULATOR_URL = "http://127.0.0.1:9099";
const FIRESTORE_EMULATOR_URL =
  "http://127.0.0.1:8080/v1/projects/demo-smart-cafe/databases/(default)/documents";

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { arrayValue: { values: FirestoreValue[] } }
  | { mapValue: { fields: Record<string, FirestoreValue> } };

function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    return Number.isInteger(val)
      ? { integerValue: String(val) }
      : { doubleValue: val };
  }
  if (typeof val === "string") return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  if (typeof val === "object") {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export async function clearAllEmulators(): Promise<void> {
  await Promise.all([
    fetch(`${AUTH_EMULATOR_URL}/emulator/v1/projects/demo-smart-cafe/accounts`, {
      method: "DELETE",
    }),
    fetch(
      "http://127.0.0.1:8080/emulator/v1/projects/demo-smart-cafe/databases/(default)/documents",
      { method: "DELETE" },
    ),
  ]);
}

export async function upsertEmulatorDoc(
  collectionPath: string,
  docId: string,
  data: Record<string, unknown>,
): Promise<void> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }

  const res = await fetch(`${FIRESTORE_EMULATOR_URL}/${collectionPath}/${docId}`, {
    method: "PATCH",
    headers: {
      Authorization: "Bearer owner",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fields }),
  });

  if (!res.ok) {
    throw new Error(
      `Failed seeding ${collectionPath}/${docId}: ${res.status} ${await res.text()}`,
    );
  }
}

export async function seedEmulatorStaffUser(
  email: string,
  password: string,
  role: "admin" | "staff" | "kitchen",
): Promise<string> {
  const res = await fetch(
    `${AUTH_EMULATOR_URL}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password,
        returnSecureToken: true,
      }),
    },
  );
  const payload = (await res.json()) as { localId?: string; error?: { message?: string } };
  if (!res.ok || !payload.localId) {
    throw new Error(
      `Auth emulator signup failed for ${email}: ${payload.error?.message || res.status}`,
    );
  }

  await upsertEmulatorDoc("users", payload.localId, {
    uid: payload.localId,
    email,
    role,
    active: true,
    createdAt: new Date().toISOString(),
  });

  return payload.localId;
}

export async function seedBaseRestaurantData(): Promise<void> {
  await upsertEmulatorDoc("settings", "public", {
    settings: {
      restaurantName: "Aroma Bakery",
      restaurantPhone: "99514 94666",
      restaurantAddress: "#3-1-778, Opp: Court, Karimnagar",
      restaurantOpen: true,
      enforceOperatingHours: false,
      restaurantOpeningTime: "09:00",
      restaurantClosingTime: "23:59",
      taxRate: 5,
      upiPaymentsEnabled: true,
      upiId: "aromabakery@okicici",
      upiPayeeName: "Aroma Bakery",
      cashOnCounterEnabled: true,
      luckyDrawEnabled: true,
      waitingLoungeEnabled: true,
      gamingEnabled: true,
      takeawayEnabled: true,
      dineInEnabled: true,
      roomServiceEnabled: true,
      reservationsEnabled: true,
      promoBannersEnabled: true,
      promoBannerAutoSlide: false,
      promoBannerDefaultStyle: "editorial-split",
      promoBanners: [
        {
          id: "qa-promo-1",
          title: "Fresh Wood-Fired Pizza Combo",
          subtitle: "Order any signature pizza with chilled artisanal drinks.",
          badge: "Limited Offer",
          promoCode: "AROMA10",
          ctaLabel: "Order Now",
          ctaLink: "/menu",
          theme: "espresso",
          layoutStyle: "editorial-split",
          active: true,
          sortOrder: 1,
        },
        {
          id: "qa-promo-2",
          title: "Weekend Brownie Treat",
          subtitle: "Warm chocolate brownie served fresh from the bakery oven.",
          badge: "Bakery Special",
          ctaLabel: "Explore Desserts",
          ctaLink: "/menu",
          theme: "terracotta",
          layoutStyle: "full-bleed",
          active: true,
          sortOrder: 2,
        },
      ],
    },
  });

  await upsertEmulatorDoc("tables", "table-1", {
    id: "table-1",
    number: 1,
    capacity: 2,
    status: "available",
    qrToken: "qa-table-1-token",
    isActive: true,
  });

  await upsertEmulatorDoc("tables", "table-2", {
    id: "table-2",
    number: 2,
    capacity: 4,
    status: "available",
    qrToken: "qa-table-2-token",
    isActive: true,
  });

  await upsertEmulatorDoc("menu", "aroma-bakery-muska-bun", {
    id: "aroma-bakery-muska-bun",
    name: "Muska Bun",
    description: "Warm buttered bakery bun.",
    price: 50,
    category: "bakery",
    subCategory: "puffs-rolls",
    foodType: "veg",
    isAvailable: true,
    isTodaysSpecial: false,
    preparationTime: 5,
  });

  await upsertEmulatorDoc("menu", "aroma-pizza-aroma-special", {
    id: "aroma-pizza-aroma-special",
    name: "Aroma Special Pizza",
    description: "Signature Aroma Bakery overloaded veg gourmet pizza.",
    price: 299,
    category: "food",
    subCategory: "pizza",
    foodType: "veg",
    shortCode: "A201",
    isAvailable: true,
    isTodaysSpecial: true,
    preparationTime: 15,
    customizationGroups: [
      {
        id: "aroma-pizza-aroma-special-variant",
        name: "Size",
        selectionType: "single",
        required: true,
        minSelections: 1,
        maxSelections: 1,
        options: [
          { id: "opt-reg", name: "Regular", price: 0, isAvailable: true },
          { id: "opt-jumbo", name: "Jumbo", price: 61, isAvailable: true },
        ],
      },
    ],
  });

  await upsertEmulatorDoc("menu", "aroma-pastry-pinapple", {
    id: "aroma-pastry-pinapple",
    name: "Pinapple Pestry",
    description: "Fresh pineapple layered cream pastry.",
    price: 50,
    category: "pastries",
    subCategory: "pastries",
    isAvailable: true,
    isTodaysSpecial: false,
    preparationTime: 4,
  });
}

/** Dismiss or wait out the customer WelcomeSplash overlay so it cannot intercept clicks. */
export async function dismissWelcomeSplash(page: Page): Promise<void> {
  const splash = page.getByRole("dialog", { name: /Welcome/i });
  if (await splash.isVisible().catch(() => false)) {
    await splash.click({ force: true, timeout: 1_000 }).catch(() => {});
  }
  await splash.waitFor({ state: "hidden", timeout: 8_000 }).catch(() => {});
}

/** Add a specific menu card item to the cart, picking a required size radio if present. */
export async function addMenuItemToCart(page: Page, itemName: string): Promise<void> {
  const card = page.locator("article").filter({ hasText: itemName }).first();
  await expect(card).toBeVisible();

  const regularRadio = card.getByRole("radio", { name: /Regular/i }).first();
  if (await regularRadio.isVisible().catch(() => false)) {
    await regularRadio.check();
  }

  await card.getByRole("button", { name: /^add$/i }).click();
  await expect(
    card.getByRole("button", {
      name: new RegExp(`Increase quantity for ${itemName}`, "i"),
    }),
  ).toBeVisible();
}
