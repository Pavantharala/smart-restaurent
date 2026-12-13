
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import type { MenuItem } from "../types/Menu";

const MENU_COLLECTION = "menu";

// Remove undefined properties before sending data to Firestore.
// Firestore does not accept undefined values.
function removeUndefinedFields<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((entry) =>
      entry === undefined
        ? null
        : removeUndefinedFields(entry),
    ) as T;
  }

  if (
    value !== null &&
    typeof value === "object" &&
    (
      Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null
    )
  ) {
    const cleaned: Record<string, unknown> = {};

    Object.entries(value as Record<string, unknown>).forEach(
      ([key, entry]) => {
        if (entry !== undefined) {
          cleaned[key] = removeUndefinedFields(entry);
        }
      },
    );

    return cleaned as T;
  }

  return value;
}

// ============================================================
// TYPES
// ============================================================

interface FirestoreMenuItem extends MenuItem {
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface MenuMigrationResult {
  created: number;
  skipped: number;
}

// ============================================================
// FIRESTORE MENU SUBSCRIPTION
// ============================================================

/**
 * Listen for menu changes from Firestore.
 *
 * When an Admin changes a menu item, subscribed devices
 * receive the updated menu automatically.
 */
export function subscribeToMenu(
  onMenu: (items: MenuItem[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const menuRef = collection(db, MENU_COLLECTION);

  return onSnapshot(
    menuRef,
    (snapshot) => {
      const items: MenuItem[] = snapshot.docs.map((document) => {
        const data = document.data() as FirestoreMenuItem;

        const {
          updatedBy: _updatedBy,
          updatedAt: _updatedAt,
          ...menuItem
        } = data;

        return {
          ...menuItem,
          id: document.id,
        } as MenuItem;
      });

      onMenu(items);
    },
    (error) => {
      onError(error);
    },
  );
}

// ============================================================
// SAVE MENU ITEM
// ============================================================

/**
 * Save or update one menu item in Firestore.
 *
 * The Firestore security rules provide the final
 * Admin permission check.
 */
export async function saveMenuItemToFirestore(
  item: MenuItem,
  adminUid: string,
): Promise<void> {
  if (
    !auth.currentUser ||
    auth.currentUser.uid !== adminUid
  ) {
    throw new Error(
      "A verified Firebase account is required to save menu items.",
    );
  }

  if (!item.id.trim()) {
    throw new Error("A valid menu item ID is required.");
  }

  const itemRef = doc(
    db,
    MENU_COLLECTION,
    item.id,
  );

    const firestoreData = removeUndefinedFields({
    ...item,
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  });

  await setDoc(itemRef, firestoreData);
}

// ============================================================
// ONE-TIME LOCAL MENU MIGRATION
// ============================================================

/**
 * Upload local menu items to Firestore.
 *
 * SAFETY:
 * - Does not run automatically.
 * - Reads all existing Firestore documents first.
 * - Creates only missing documents.
 * - Never overwrites existing Firestore documents.
 * - Rejects invalid or duplicate IDs.
 *
 * Returns the number of created and skipped items.
 */
export async function migrateMenuItemsToFirestore(
  items: MenuItem[],
  adminUid: string,
): Promise<MenuMigrationResult> {
  if (
    !auth.currentUser ||
    auth.currentUser.uid !== adminUid
  ) {
    throw new Error(
      "A verified Firebase Admin account is required for migration.",
    );
  }

  if (!Array.isArray(items) || items.length === 0) {
    throw new Error(
      "No local menu items were provided for migration.",
    );
  }

  // Validate all menu item IDs before starting.
  const itemIds = items.map((item) =>
    typeof item.id === "string"
      ? item.id.trim()
      : "",
  );

  if (itemIds.some((id) => !id)) {
    throw new Error(
      "Every menu item must have a valid ID.",
    );
  }

  if (new Set(itemIds).size !== itemIds.length) {
    throw new Error(
      "Duplicate menu item IDs were found.",
    );
  }

  // Use normalized IDs for Firestore document references.
  const references = items.map((_, index) =>
    doc(db, MENU_COLLECTION, itemIds[index]),
  );

  return runTransaction(db, async (transaction) => {
    // Read every document before writing anything.
    const snapshots = await Promise.all(
      references.map((reference) =>
        transaction.get(reference),
      ),
    );

    let created = 0;
    let skipped = 0;

    // Create only documents that do not already exist.
    snapshots.forEach((snapshot, index) => {
      if (snapshot.exists()) {
        skipped++;
        return;
      }

      const item = items[index];

           const firestoreData = removeUndefinedFields({
        ...item,
        id: itemIds[index],
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });

      transaction.set(
        references[index],
        firestoreData,
      );
      created++;
    });

    return {
      created,
      skipped,
    };
  });
}

// ============================================================
// DELETE MENU ITEM
// ============================================================

/**
 * Delete one menu item from Firestore.
 */
export async function deleteMenuItemFromFirestore(
  itemId: string,
  adminUid: string,
): Promise<void> {
  if (
    !auth.currentUser ||
    auth.currentUser.uid !== adminUid
  ) {
    throw new Error(
      "A verified Firebase account is required to delete menu items.",
    );
  }

  if (!itemId.trim()) {
    throw new Error("A valid menu item ID is required.");
  }

  const itemRef = doc(
    db,
    MENU_COLLECTION,
    itemId,
  );

  await deleteDoc(itemRef);
}

// ============================================================
// REPLACE OLD CATALOG WITH CLEAN AROMA MENU & ENABLE ALL
// ============================================================

export async function replaceMenuCatalogInFirestore(
  cleanItems: MenuItem[],
  existingItems: MenuItem[],
  adminUid: string,
): Promise<void> {
  if (
    !auth.currentUser ||
    auth.currentUser.uid !== adminUid
  ) {
    throw new Error(
      "A verified Firebase Admin account is required to update the menu.",
    );
  }

  const cleanIds = new Set(cleanItems.map((item) => item.id));
  const idsToDelete = existingItems
    .map((item) => item.id)
    .filter((id) => !cleanIds.has(id));

  const ops: Array<
    | { type: "delete"; id: string }
    | { type: "set"; item: MenuItem }
  > = [
    ...idsToDelete.map((id) => ({ type: "delete" as const, id })),
    ...cleanItems.map((item) => ({
      type: "set" as const,
      item: { ...item, isAvailable: true },
    })),
  ];

  // Commit in chunks safely under Firestore's 500-operation batch limit.
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + CHUNK_SIZE);

    for (const op of slice) {
      const ref = doc(
        db,
        MENU_COLLECTION,
        op.type === "delete" ? op.id : op.item.id,
      );
      if (op.type === "delete") {
        batch.delete(ref);
      } else {
        batch.set(
          ref,
          removeUndefinedFields({
            ...op.item,
            updatedBy: adminUid,
            updatedAt: serverTimestamp(),
          }),
        );
      }
    }

    await batch.commit();
  }
}

export async function makeAllMenuItemsAvailableInFirestore(
  items: MenuItem[],
  adminUid: string,
): Promise<void> {
  if (
    !auth.currentUser ||
    auth.currentUser.uid !== adminUid
  ) {
    throw new Error(
      "A verified Firebase Admin account is required to update availability.",
    );
  }

  const targets = items.filter((item) => item.isAvailable !== true);
  if (targets.length === 0) {
    return;
  }

  const CHUNK_SIZE = 400;
  for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    for (const item of targets.slice(i, i + CHUNK_SIZE)) {
      const ref = doc(db, MENU_COLLECTION, item.id);
      batch.set(
        ref,
        removeUndefinedFields({
          ...item,
          isAvailable: true,
          updatedBy: adminUid,
          updatedAt: serverTimestamp(),
        }),
      );
    }
    await batch.commit();
  }
}
