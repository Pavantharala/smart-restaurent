
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  writeBatch,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";

import { db } from "../firebase";
import type { CafeTable } from "../types/Table";

const TABLES_COLLECTION = "tables";
const PRIVATE_TABLES_COLLECTION = "tablePrivate";
const TABLES_METADATA_DOCUMENT = "_meta";

export type TableUpdater = (
  currentTable: CafeTable,
) => CafeTable;

interface PrivateTableData {
  orderId?: string;
  gamingStationId?: string;
}

function cleanTable(
  table: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(table).filter(
      ([, value]) => value !== undefined,
    ),
  );
}

function splitTableData(table: CafeTable): {
  publicData: Record<string, unknown>;
  privateData: PrivateTableData;
} {
  const {
    orderId,
    gamingStationId,
    ...publicData
  } = table;

  return {
    publicData: cleanTable(publicData),
    privateData: {
      ...(orderId ? { orderId } : {}),
      ...(gamingStationId ? { gamingStationId } : {}),
    },
  };
}

function isValidTable(value: unknown): value is CafeTable {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const table = value as Record<string, unknown>;

  return (
    typeof table.id === "string" &&
    table.id.trim().length > 0 &&
    typeof table.number === "number" &&
    Number.isInteger(table.number) &&
    table.number > 0 &&
    typeof table.capacity === "number" &&
    Number.isInteger(table.capacity) &&
    table.capacity > 0 &&
    typeof table.qrToken === "string" &&
    table.qrToken.trim().length > 0 &&
    ["available", "occupied", "reserved", "cleaning"].includes(
      String(table.status),
    )
  );
}

function readPrivateTableData(
  value: Record<string, unknown>,
): PrivateTableData {
  return {
    ...(typeof value.orderId === "string"
      ? { orderId: value.orderId }
      : {}),
    ...(typeof value.gamingStationId === "string"
      ? { gamingStationId: value.gamingStationId }
      : {}),
  };
}

// Subscribe to public table information.
// Private ownership information is included only for staff/admin.
export function subscribeToTables(
  onTables: (tables: CafeTable[]) => void,
  onError: (error: Error) => void,
  includePrivate = false,
  firestore: Firestore = db,
): Unsubscribe {
  const publicTables = new Map<string, CafeTable>();
  const privateTables = new Map<string, PrivateTableData>();

  let publicReady = false;
  let privateReady = !includePrivate;

  const publishTables = () => {
    // Staff/admin must receive both snapshots before publishing.
    if (!publicReady || !privateReady) {
      return;
    }

    const result = Array.from(publicTables.entries()).map(
      ([id, table]) => ({
        ...table,
        ...(includePrivate
          ? privateTables.get(id)
          : {}),
      }),
    );

    result.sort((a, b) => a.number - b.number);
    onTables(result);
  };

  const unsubscribePublic = onSnapshot(
    collection(firestore, TABLES_COLLECTION),
    (snapshot) => {
      publicTables.clear();

      snapshot.docs
        .filter(
          (item) => item.id !== TABLES_METADATA_DOCUMENT,
        )
        .forEach((item) => {
          const data = item.data();

          const table: CafeTable = {
            id: item.id,
            number: data.number,
            capacity: data.capacity,
            status: data.status,
            qrToken: data.qrToken,
            ...(typeof data.isEnabled === "boolean"
              ? { isEnabled: data.isEnabled }
              : {}),
            ...(typeof data.cleaningStartedAt === "string"
              ? { cleaningStartedAt: data.cleaningStartedAt }
              : {}),
          };

          if (isValidTable(table)) {
            publicTables.set(item.id, table);
          }
        });

      publicReady = true;
      publishTables();
    },
    onError,
  );

  let unsubscribePrivate: Unsubscribe = () => {};

  if (includePrivate) {
    unsubscribePrivate = onSnapshot(
      collection(firestore, PRIVATE_TABLES_COLLECTION),
      (snapshot) => {
        privateTables.clear();

        snapshot.docs.forEach((item) => {
          privateTables.set(
            item.id,
            readPrivateTableData(item.data()),
          );
        });

        privateReady = true;
        publishTables();
      },
      onError,
    );
  }

  return () => {
    unsubscribePublic();
    unsubscribePrivate();
  };
}

// Initialize public tables and private assignments once.
// Existing Firestore table data is never intentionally overwritten.
export async function initializeTablesIfEmpty(
  tables: CafeTable[],
  updatedBy: string,
): Promise<boolean> {
  if (!updatedBy.trim()) {
    throw new Error("A valid Firebase user is required.");
  }

  if (tables.length === 0) {
    throw new Error("Cannot initialize an empty table list.");
  }

  const seenIds = new Set<string>();
  const seenNumbers = new Set<number>();
  const seenQrTokens = new Set<string>();

  for (const table of tables) {
    if (!isValidTable(table)) {
      throw new Error(
        "Invalid table data supplied for initialization.",
      );
    }

    if (
      seenIds.has(table.id) ||
      seenNumbers.has(table.number) ||
      seenQrTokens.has(table.qrToken)
    ) {
      throw new Error(
        "Duplicate table IDs, numbers, or QR tokens found.",
      );
    }

    seenIds.add(table.id);
    seenNumbers.add(table.number);
    seenQrTokens.add(table.qrToken);
  }

  const metadataRef = doc(
    db,
    TABLES_COLLECTION,
    TABLES_METADATA_DOCUMENT,
  );

  const publicCollection = collection(
    db,
    TABLES_COLLECTION,
  );

  const privateCollection = collection(
    db,
    PRIVATE_TABLES_COLLECTION,
  );

  const publicRefs = tables.map((table) =>
    doc(db, TABLES_COLLECTION, table.id),
  );

  const privateRefs = tables.map((table) =>
    doc(db, PRIVATE_TABLES_COLLECTION, table.id),
  );

  // Collection queries are performed outside the transaction.
  // They are not supported by transaction.get() in this SDK.
  const [existingPublic, existingPrivate] = await Promise.all([
    getDocs(publicCollection),
    getDocs(privateCollection),
  ]);

  const hasExistingPublic = existingPublic.docs.some(
    (item) => item.id !== TABLES_METADATA_DOCUMENT,
  );

  if (hasExistingPublic || !existingPrivate.empty) {
    console.warn(
      "Smart Cafe: Existing Firestore table data found. Initialization skipped.",
    );

    return false;
  }

  return runTransaction(db, async (transaction) => {
    const metadata = await transaction.get(metadataRef);

    if (metadata.exists()) {
      return false;
    }

    // Recheck every target document inside the transaction.
    // This protects against overwriting documents created after
    // the initial collection check.
    const existingPublicTables = [];

    for (const tableRef of publicRefs) {
      existingPublicTables.push(
        await transaction.get(tableRef),
      );
    }

    const existingPrivateTables = [];

    for (const tableRef of privateRefs) {
      existingPrivateTables.push(
        await transaction.get(tableRef),
      );
    }

    if (
      existingPublicTables.some((snapshot) => snapshot.exists()) ||
      existingPrivateTables.some((snapshot) => snapshot.exists())
    ) {
      console.warn(
        "Smart Cafe: Table documents already exist. Initialization skipped.",
      );

      return false;
    }

    // All transaction reads are complete before writing.
    for (let index = 0; index < tables.length; index += 1) {
      const { publicData, privateData } =
        splitTableData(tables[index]);

      transaction.set(publicRefs[index], {
        ...publicData,
        updatedBy,
        updatedAt: serverTimestamp(),
      });

      transaction.set(privateRefs[index], {
        ...privateData,
        updatedBy,
        updatedAt: serverTimestamp(),
      });
    }

    transaction.set(metadataRef, {
      initialized: true,
      updatedBy,
      updatedAt: serverTimestamp(),
    });

    return true;
  });
}

// Backfill any newly added default tables (e.g. Table 8) that do not exist yet in Firestore.
export async function syncMissingInitialTables(
  defaultTables: CafeTable[],
  existingTables: CafeTable[],
  updatedBy: string,
): Promise<void> {
  if (!updatedBy.trim() || defaultTables.length === 0) return;

  const existingIds = new Set(existingTables.map((t) => t.id));
  const existingNumbers = new Set(existingTables.map((t) => t.number));
  const missing = defaultTables.filter(
    (t) =>
      isValidTable(t) &&
      !existingIds.has(t.id) &&
      !existingNumbers.has(t.number),
  );

  if (missing.length === 0) return;

  const batch = writeBatch(db);
  for (const table of missing) {
    const { publicData, privateData } = splitTableData(table);
    batch.set(doc(db, TABLES_COLLECTION, table.id), {
      ...publicData,
      updatedBy,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, PRIVATE_TABLES_COLLECTION, table.id), {
      ...privateData,
      updatedBy,
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

// Create a new public table and private ownership document atomically.
export async function createTableInFirestore(
  table: CafeTable,
  updatedBy: string,
  firestore: Firestore = db,
): Promise<void> {
  if (!isValidTable(table) || !updatedBy.trim()) {
    throw new Error("Valid table data and user are required.");
  }

  const tableRef = doc(firestore, TABLES_COLLECTION, table.id);
  const privateRef = doc(firestore, PRIVATE_TABLES_COLLECTION, table.id);

  await runTransaction(firestore, async (transaction) => {
    const existingPublic = await transaction.get(tableRef);

    if (existingPublic.exists()) {
      throw new Error("Table already exists in Firestore.");
    }

    const { publicData, privateData } = splitTableData(table);

    transaction.set(tableRef, {
      ...publicData,
      updatedBy,
      updatedAt: serverTimestamp(),
    });

    transaction.set(privateRef, {
      ...privateData,
      updatedBy,
      updatedAt: serverTimestamp(),
    });
  });
}

// Allow a customer order to occupy an available (or reservation-linked) table without reading tablePrivate.
export async function occupyTableForCustomer(
  tableId: string,
  orderId: string,
  customerUid: string,
  firestore: Firestore = db,
  allowReserved = false,
): Promise<void> {
  if (!tableId.trim() || !orderId.trim() || !customerUid.trim()) {
    throw new Error("Valid table ID, order ID, and customer UID are required.");
  }

  const tableRef = doc(firestore, TABLES_COLLECTION, tableId);
  const privateRef = doc(firestore, PRIVATE_TABLES_COLLECTION, tableId);

  await runTransaction(firestore, async (transaction) => {
    const publicSnapshot = await transaction.get(tableRef);

    if (!publicSnapshot.exists()) {
      throw new Error("The selected table does not exist.");
    }

    const currentPublic = publicSnapshot.data();

    const canOccupyStatus =
      currentPublic.status === "available" ||
      (allowReserved && currentPublic.status === "reserved");

    if (currentPublic.isEnabled === false || !canOccupyStatus) {
      throw new Error("Table is no longer available.");
    }

    const nextTable: CafeTable = {
      id: publicSnapshot.id,
      number: currentPublic.number,
      capacity: currentPublic.capacity,
      status: "occupied",
      qrToken: currentPublic.qrToken,
      ...(typeof currentPublic.isEnabled === "boolean"
        ? { isEnabled: currentPublic.isEnabled }
        : {}),
    };

    const { publicData } = splitTableData(nextTable);

    transaction.set(tableRef, {
      ...publicData,
      updatedBy: customerUid,
      updatedAt: serverTimestamp(),
    });

    transaction.set(privateRef, {
      orderId,
      updatedBy: customerUid,
      updatedAt: serverTimestamp(),
    });
  });
}

// Update public table data and private ownership atomically.
export async function updateTableInTransaction(
  tableId: string,
  updatedBy: string,
  updater: TableUpdater,
  firestore: Firestore = db,
): Promise<CafeTable> {
  if (!tableId.trim() || !updatedBy.trim()) {
    throw new Error(
      "A valid table ID and Firebase user are required.",
    );
  }

  const tableRef = doc(
    firestore,
    TABLES_COLLECTION,
    tableId,
  );

  const privateRef = doc(
    firestore,
    PRIVATE_TABLES_COLLECTION,
    tableId,
  );

  return runTransaction(firestore, async (transaction) => {
    const publicSnapshot = await transaction.get(tableRef);
    const privateSnapshot = await transaction.get(privateRef);

    if (!publicSnapshot.exists()) {
      throw new Error(
        "The selected table does not exist.",
      );
    }

    const publicData = publicSnapshot.data();

    const privateData = privateSnapshot.exists()
      ? readPrivateTableData(privateSnapshot.data())
      : {};

    const currentTable: CafeTable = {
      ...publicData,
      id: publicSnapshot.id,
      ...privateData,
    } as CafeTable;

    if (!isValidTable(currentTable)) {
      throw new Error(
        "The Firestore table document is invalid.",
      );
    }

    const updatedTable = updater(currentTable);

    if (
      updatedTable.id !== currentTable.id ||
      updatedTable.number !== currentTable.number ||
      updatedTable.qrToken !== currentTable.qrToken
    ) {
      throw new Error(
        "A table update cannot change its identity, number, or QR token.",
      );
    }

    if (!isValidTable(updatedTable)) {
      throw new Error(
        "The updated table data is invalid.",
      );
    }

    const {
      publicData: nextPublicData,
      privateData: nextPrivateData,
    } = splitTableData(updatedTable);

    transaction.set(tableRef, {
      ...nextPublicData,
      updatedBy,
      updatedAt: serverTimestamp(),
    });

    transaction.set(privateRef, {
      ...nextPrivateData,
      updatedBy,
      updatedAt: serverTimestamp(),
    });

    return updatedTable;
  });
}
