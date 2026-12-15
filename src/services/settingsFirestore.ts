
import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import type { CafeSettings } from "../types/Settings";

const SETTINGS_COLLECTION = "settings";
const SETTINGS_DOCUMENT = "public";

/** Recursively strip `undefined` fields so Firestore setDoc never rejects optional fields. */
function removeUndefinedFields<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((entry) => entry !== undefined)
      .map((entry) => removeUndefinedFields(entry)) as T;
  }

  if (
    value !== null &&
    typeof value === "object" &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  ) {
    const cleaned: Record<string, unknown> = {};
    Object.entries(value as Record<string, unknown>).forEach(([key, entry]) => {
      if (entry !== undefined) {
        cleaned[key] = removeUndefinedFields(entry);
      }
    });
    return cleaned as T;
  }

  return value;
}

export interface FirestoreSettingsDocument {
  settings: CafeSettings;
  updatedBy?: string;
}

// Listen for settings changes from Firestore.
export function subscribeToPublicSettings(
  onSettings: (settings: CafeSettings) => void,
  onMissing: () => void,
  onError: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  const settingsRef = doc(
    firestore,
    SETTINGS_COLLECTION,
    SETTINGS_DOCUMENT,
  );

  return onSnapshot(
    settingsRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onMissing();
        return;
      }

      const data = snapshot.data();

      if (
        !data.settings ||
        typeof data.settings !== "object"
      ) {
        onError(
          new Error("The Firestore settings document is invalid."),
        );
        return;
      }

      onSettings(data.settings as CafeSettings);
    },
    (error) => {
      onError(error);
    },
  );
}

// Save settings. Firestore security rules must verify Admin role.
export async function savePublicSettings(
  settings: CafeSettings,
  adminUid: string,
): Promise<void> {
  if (
    !auth.currentUser ||
    auth.currentUser.uid !== adminUid
  ) {
    throw new Error(
      "A verified Firebase Admin account is required.",
    );
  }

  const settingsRef = doc(
    db,
    SETTINGS_COLLECTION,
    SETTINGS_DOCUMENT,
  );

  await setDoc(settingsRef, {
    settings: removeUndefinedFields(settings),
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  });
}
